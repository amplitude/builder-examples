// No-account check: every *.amplitude.com request is answered locally, so nothing reaches Amplitude.
import { execFileSync, spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { chromium } from 'playwright'

const exampleDir = path.dirname(fileURLToPath(import.meta.url))
const port = 3210
const origin = `http://127.0.0.1:${port}`
const nextBin = path.join(exampleDir, 'node_modules', 'next', 'dist', 'bin', 'next')
const appEnv = { ...process.env, NEXT_PUBLIC_AMPLITUDE_API_KEY: 'check-local-placeholder-key' }

execFileSync(process.execPath, ['node_modules/playwright/cli.js', 'install', 'chromium'], {
  cwd: exampleDir,
  stdio: 'inherit',
})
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

const events = []
const amplitudeRequests = []
const fulfilled = new Set()
const escaped = []

function isAmplitude(hostname) {
  return hostname === 'amplitude.com' || hostname.endsWith('.amplitude.com')
}

function readEvents(request) {
  const buffer = request.postDataBuffer()
  if (!buffer) return []
  const encoding = request.headers()['content-encoding'] ?? ''
  const text = encoding.includes('gzip') ? gunzipSync(buffer).toString() : buffer.toString()
  try {
    return JSON.parse(text).events ?? []
  } catch {
    return []
  }
}

function fail(message) {
  console.error(`check:local failed: ${message}`)
  console.error(`Events seen:\n${JSON.stringify(events, null, 2)}`)
  if (escaped.length) console.error(`Escaped requests:\n${escaped.join('\n')}`)
  process.exitCode = 1
}

try {
  const deadline = Date.now() + 30000
  while (true) {
    if (server.exitCode != null) {
      throw new Error(`next start exited before it was ready (${server.exitCode}). ${serverLog.trim()}`)
    }
    try {
      if ((await fetch(origin)).ok) break
    } catch {
      // The server is not accepting connections yet.
    }
    if (Date.now() > deadline) throw new Error(`next start did not start. ${serverLog.trim()}`)
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  const browser = await chromium.launch({ headless: true })
  try {
    const context = await browser.newContext()
    context.on('request', (request) => {
      if (isAmplitude(new URL(request.url()).hostname)) amplitudeRequests.push(request)
    })
    await context.route('**/*', async (route) => {
      const request = route.request()
      const { hostname, pathname } = new URL(request.url())
      if (hostname === '127.0.0.1' || hostname === 'localhost') return route.continue()
      if (!isAmplitude(hostname)) {
        escaped.push(request.url())
        return route.abort()
      }
      let body = '{}'
      if (request.method() === 'POST' && pathname.startsWith('/2/httpapi')) {
        const batch = readEvents(request)
        events.push(...batch)
        body = JSON.stringify({
          code: 200,
          events_ingested: batch.length,
          payload_size_bytes: request.postDataBuffer()?.length ?? 0,
          server_upload_time: Date.now(),
        })
      }
      fulfilled.add(request)
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body,
      })
    })

    const page = await context.newPage()
    await page.goto(`${origin}/`)
    await page.getByRole('link', { name: 'Open the campaign link' }).click()
    await page.waitForURL('**/landing**')
    const landingUrl = new URL(page.url())

    const pageView = (pagePath) =>
      events.find(
        (event) =>
          event.event_type === '[Amplitude] Page Viewed' &&
          event.event_properties?.['[Amplitude] Page Path'] === pagePath,
      )
    const waitUntil = Date.now() + 20000
    while (!(pageView('/') && pageView('/landing')) && Date.now() < waitUntil) {
      await page.waitForTimeout(250)
    }
    await context.close()

    const home = pageView('/')
    const landing = pageView('/landing')
    const sessionStart = events.find((event) => event.event_type === 'session_start')
    const deviceIds = new Set(events.map((event) => event.device_id))
    const sessionIds = new Set(events.map((event) => event.session_id))
    const notFulfilled = amplitudeRequests.filter((request) => !fulfilled.has(request))

    if (landingUrl.searchParams.get('utm_source') !== 'newsletter') {
      fail(`proxy.ts dropped the query string: landed on ${landingUrl.href}`)
    } else if (!home) {
      fail('no [Amplitude] Page Viewed for /')
    } else if (!landing) {
      fail('no [Amplitude] Page Viewed for /landing')
    } else if (!sessionStart) {
      fail('no session start event')
    } else if (
      landing.event_properties.utm_source !== 'newsletter' ||
      landing.event_properties.utm_medium !== 'email' ||
      landing.event_properties.utm_campaign !== 'launch'
    ) {
      fail('UTM attribution missing from the /landing page view')
    } else if (deviceIds.size !== 1 || [...deviceIds][0] == null) {
      fail(`expected one device_id, saw ${[...deviceIds].join(', ')}`)
    } else if (sessionIds.size !== 1 || [...sessionIds][0] == null) {
      fail(`expected one session_id, saw ${[...sessionIds].join(', ')}`)
    } else if (!([...sessionIds][0] > 0)) {
      fail(`session_id is ${[...sessionIds][0]}, so the events are out of session; expected a positive number`)
    } else if (escaped.length || notFulfilled.length) {
      fail(
        `requests left the machine: ${[...escaped, ...notFulfilled.map((request) => request.url())].join(', ')}`,
      )
    } else {
      console.log('check:local passed')
      console.log(`  ${events.length} events: ${[...new Set(events.map((event) => event.event_type))].join(', ')}`)
      console.log('  [Amplitude] Page Viewed for / and /landing, plus session_start')
      console.log(`  /landing page view carries utm_source=newsletter, utm_medium=email, utm_campaign=launch`)
      console.log(`  one device_id (${[...deviceIds][0]}) and one session_id (${[...sessionIds][0]})`)
      console.log(`  ${fulfilled.size} *.amplitude.com requests answered locally, 0 escaped`)
    }
  } finally {
    await browser.close()
  }
} catch (error) {
  fail(error.message)
} finally {
  if (!server.killed) server.kill('SIGTERM')
}
