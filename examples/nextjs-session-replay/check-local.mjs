// No-account check: every *.amplitude.com request is answered locally, so nothing reaches Amplitude.
import { execFileSync, spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { chromium } from 'playwright'

const exampleDir = path.dirname(fileURLToPath(import.meta.url))
const port = 3212
const origin = `http://127.0.0.1:${port}`
const nextBin = path.join(exampleDir, 'node_modules', 'next', 'dist', 'bin', 'next')
// What the check types into the form. Neither value may appear in a replay upload.
const typedName = 'Maskcheck Name'
const typedEmail = 'maskcheck@example.com'

function isAmplitude(hostname) {
  return hostname === 'amplitude.com' || hostname.endsWith('.amplitude.com')
}

function readBody(request) {
  const buffer = request.postDataBuffer()
  if (!buffer) return ''
  const encoding = request.headers()['content-encoding'] ?? ''
  return encoding.includes('gzip') ? gunzipSync(buffer).toString() : buffer.toString()
}

function parse(text) {
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

// The replay SDK records nothing until remote config answers, so the check answers with a project that has no overrides.
const replayConfig = JSON.stringify({ configs: { sessionReplay: { sr_sampling_config: { capture_enabled: true } } } })

async function startApp(apiKey) {
  // The synthetic key, or none, always replaces whatever the shell or .env.local has.
  const appEnv = { ...process.env, NEXT_PUBLIC_AMPLITUDE_API_KEY: apiKey, NEXT_PUBLIC_AMPLITUDE_REGION: 'us' }
  execFileSync(process.execPath, [nextBin, 'build'], { cwd: exampleDir, env: appEnv, stdio: 'inherit' })
  const server = spawn(process.execPath, [nextBin, 'start', '-H', '127.0.0.1', '-p', String(port)], {
    cwd: exampleDir,
    env: appEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let serverLog = ''
  const capture = (chunk) => {
    serverLog = `${serverLog}${chunk.toString()}`.slice(-2000)
  }
  server.stdout.on('data', capture)
  server.stderr.on('data', capture)
  const deadline = Date.now() + 30000
  while (true) {
    if (server.exitCode != null) {
      throw new Error(`next start exited before it was ready (${server.exitCode}). ${serverLog.trim()}`)
    }
    try {
      if ((await fetch(origin)).ok) return server
    } catch {
      // The server is not accepting connections yet.
    }
    if (Date.now() > deadline) {
      server.kill('SIGTERM')
      throw new Error(`next start did not start. ${serverLog.trim()}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

function stop(server) {
  if (server && server.exitCode == null && !server.killed) server.kill('SIGTERM')
}

// Every nonlocal request is intercepted before the page loads: Amplitude is answered here, anything else is aborted.
async function newContext(browser, { onEvents, onReplay }) {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const seen = { amplitude: [], fulfilled: new Set(), escaped: [], hosts: new Set() }
  context.on('request', (request) => {
    const { hostname } = new URL(request.url())
    if (isAmplitude(hostname)) seen.amplitude.push(request)
  })
  await context.route('**/*', async (route) => {
    const request = route.request()
    const { hostname, pathname } = new URL(request.url())
    if (hostname === '127.0.0.1' || hostname === 'localhost') return route.continue()
    if (!isAmplitude(hostname)) {
      seen.escaped.push(request.url())
      return route.abort()
    }
    seen.hosts.add(hostname)
    let body = '{}'
    if (request.method() === 'POST' && pathname.startsWith('/2/httpapi')) {
      const batch = parse(readBody(request)).events ?? []
      onEvents?.(batch)
      body = JSON.stringify({
        code: 200,
        events_ingested: batch.length,
        payload_size_bytes: request.postDataBuffer()?.length ?? 0,
        server_upload_time: Date.now(),
      })
    } else if (request.method() === 'POST' && pathname.startsWith('/sessions/')) {
      onReplay?.(request)
    } else if (request.method() === 'GET' && pathname.startsWith('/config')) {
      body = replayConfig
    }
    seen.fulfilled.add(request)
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body,
    })
  })
  return { context, seen }
}

function leftTheMachine(seen) {
  const notFulfilled = seen.amplitude.filter((request) => !seen.fulfilled.has(request))
  return [...seen.escaped, ...notFulfilled.map((request) => request.url())]
}

async function waitFor(page, condition, ms = 20000) {
  const until = Date.now() + ms
  while (!condition() && Date.now() < until) await page.waitForTimeout(250)
  return condition()
}

async function checkRecording(browser) {
  const events = []
  const uploads = []
  const { context, seen } = await newContext(browser, {
    onEvents: (batch) => events.push(...batch),
    onReplay: (request) => {
      const url = new URL(request.url())
      const text = readBody(request)
      uploads.push({
        deviceId: url.searchParams.get('device_id'),
        sessionId: url.searchParams.get('session_id'),
        text,
        events: (parse(text).events ?? []).map((event) => parse(event)),
      })
    },
  })
  try {
    const page = await context.newPage()
    const pageView = (pagePath) =>
      events.find(
        (event) =>
          event.event_type === '[Amplitude] Page Viewed' && event.event_properties?.['[Amplitude] Page Path'] === pagePath,
      )

    await page.goto(`${origin}/`)
    if (!(await waitFor(page, () => pageView('/')))) throw new Error('no [Amplitude] Page Viewed for /')
    await page.getByRole('link', { name: 'Edit your profile' }).click()
    await page.waitForURL('**/profile')
    await page.getByLabel('Name').pressSequentially(typedName)
    await page.getByLabel('Email').pressSequentially(typedEmail)
    await page.getByRole('button', { name: 'Save profile' }).click()
    await page.getByRole('status').waitFor()
    if (!(await waitFor(page, () => pageView('/profile')))) throw new Error('no [Amplitude] Page Viewed for /profile')

    // A hidden tab makes the replay SDK upload what it has buffered, so the check does not wait for the 10 s flush.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    // rrweb incremental snapshot (3) from an input (source 5).
    const isInput = (event) => event?.type === 3 && event.data?.source === 5
    await waitFor(page, () => uploads.some((upload) => upload.events.some(isInput)))
    await context.close()

    const deviceIds = new Set(events.map((event) => event.device_id))
    const sessionIds = new Set(events.map((event) => event.session_id))
    const deviceId = [...deviceIds][0]
    const sessionId = [...sessionIds][0]
    const replayId = `${deviceId}/${sessionId}`
    const replayIdOf = (event) => event.event_properties?.['[Amplitude] Session Replay ID']
    // Events sent while replay is still starting (it waits on remote config) carry no id, so the first page view may not.
    const wrong = events.filter((event) => replayIdOf(event) != null && replayIdOf(event) !== replayId)
    const onProfile = events.filter((event) => event.event_properties?.['[Amplitude] Page Path'] === '/profile')
    const untagged = onProfile.filter((event) => replayIdOf(event) !== replayId)
    const tagged = events.filter((event) => replayIdOf(event) === replayId)
    const sessionUploads = uploads.filter((upload) => upload.deviceId === deviceId && upload.sessionId === `${sessionId}`)
    const recorded = sessionUploads.flatMap((upload) => upload.events)
    const inputs = recorded.filter(isInput)
    const leaked = uploads.filter((upload) => upload.text.includes(typedName) || upload.text.includes(typedEmail))
    const left = leftTheMachine(seen)

    if (deviceIds.size !== 1 || deviceId == null) throw new Error(`expected one device_id, saw ${[...deviceIds].join(', ')}`)
    if (sessionIds.size !== 1 || !(sessionId > 0)) {
      throw new Error(`expected one positive session_id, saw ${[...sessionIds].join(', ')}`)
    }
    if (wrong.length) {
      throw new Error(`events carry a Session Replay ID other than ${replayId}: ${wrong.map((event) => event.event_type).join(', ')}`)
    }
    if (untagged.length) {
      throw new Error(`events on /profile without [Amplitude] Session Replay ID ${replayId}: ${untagged.map((event) => event.event_type).join(', ')}`)
    }
    if (!sessionUploads.length) {
      throw new Error(`no replay upload for device ${deviceId} session ${sessionId}; uploads seen: ${uploads.length}`)
    }
    // rrweb full snapshot (2): the recorded page itself.
    if (!recorded.some((event) => event?.type === 2)) throw new Error('the replay upload has no full page snapshot')
    // Masking turns each character into an asterisk and keeps spaces.
    if (!inputs.some((event) => /\*/.test(event.data.text ?? ''))) {
      throw new Error('the replay upload has no masked input events from the form')
    }
    if (inputs.some((event) => /[^*\s]/.test(event.data.text ?? ''))) {
      throw new Error('an input event in the replay is not masked to asterisks')
    }
    if (leaked.length) throw new Error('a typed form value appears in a replay upload')
    if (left.length) throw new Error(`requests left the machine: ${left.join(', ')}`)

    return { events, tagged, deviceId, sessionId, replayId, sessionUploads, recorded, inputs, seen }
  } finally {
    await context.close().catch(() => {})
  }
}

async function checkMissingKey(browser) {
  const { context, seen } = await newContext(browser, {})
  const warnings = []
  try {
    const page = await context.newPage()
    page.on('console', (message) => {
      if (message.type() === 'warning' && message.text().includes('Amplitude is off')) warnings.push(message.text())
    })
    await page.goto(`${origin}/`)
    await page.getByRole('link', { name: 'Edit your profile' }).click()
    await page.waitForURL('**/profile')
    await page.getByRole('heading', { name: 'Your profile' }).waitFor()
    await page.waitForTimeout(2000)
    if (warnings.length !== 1) throw new Error(`with no key, expected one "Amplitude is off" warning, saw ${warnings.length}`)
    if (seen.amplitude.length) {
      throw new Error(`with no key, the app still called Amplitude: ${seen.amplitude.map((request) => request.url()).join(', ')}`)
    }
    if (seen.escaped.length) throw new Error(`requests left the machine: ${seen.escaped.join(', ')}`)
  } finally {
    await context.close()
  }
}

let server
let browser
try {
  execFileSync(process.execPath, ['node_modules/playwright/cli.js', 'install', 'chromium'], {
    cwd: exampleDir,
    stdio: 'inherit',
  })
  browser = await chromium.launch({ headless: true })

  server = await startApp('check-local-placeholder-key')
  const result = await checkRecording(browser)
  stop(server)

  server = await startApp('')
  await checkMissingKey(browser)

  console.log('check:local passed')
  console.log(`  ${result.events.length} events: ${[...new Set(result.events.map((event) => event.event_type))].join(', ')}`)
  console.log(
    `  ${result.tagged.length} events carry [Amplitude] Session Replay ID ${result.replayId}, including every /profile event; ${result.events.length - result.tagged.length} sent before replay started carry none`,
  )
  console.log(
    `  ${result.sessionUploads.length} replay upload(s) for that session, ${result.recorded.length} recorded events, ${result.inputs.length} masked input events`,
  )
  console.log('  the typed name and email appear in no replay upload')
  console.log(`  Amplitude hosts answered locally: ${[...result.seen.hosts].sort().join(', ')}; 0 escaped`)
  console.log('  with no key: one "Amplitude is off" warning, no Amplitude requests, navigation works')
} catch (error) {
  console.error(`check:local failed: ${error.message}`)
  process.exitCode = 1
} finally {
  await browser?.close()
  stop(server)
}
