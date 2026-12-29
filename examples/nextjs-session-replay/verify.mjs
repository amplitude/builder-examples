import { execFileSync, spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import { loadEnv, newRun, region, requireEnv } from '../../runner/env.mjs'

const exampleDir = path.dirname(fileURLToPath(import.meta.url))
loadEnv(exampleDir)
if (!process.env.BUILDER_EXAMPLES_AMPLITUDE_API_KEY || !process.env.BUILDER_EXAMPLES_AMPLITUDE_SECRET_KEY) {
  console.error(
    'npm run verify is the maintainers\' ingestion check. It needs BUILDER_EXAMPLES_AMPLITUDE_API_KEY and BUILDER_EXAMPLES_AMPLITUDE_SECRET_KEY (see .env.example). To check this example with no Amplitude account, run: npm run check:local',
  )
  process.exit(1)
}
const apiKey = requireEnv('BUILDER_EXAMPLES_AMPLITUDE_API_KEY')
const secretKey = requireEnv('BUILDER_EXAMPLES_AMPLITUDE_SECRET_KEY')

const { runId } = newRun('nextjs-session-replay')
const port = 3213
// localhost, not 127.0.0.1, so the replay shows the URL the README tells people to open.
const origin = `http://localhost:${port}`
const nextBin = path.join(exampleDir, 'node_modules', 'next', 'dist', 'bin', 'next')
// The app only knows its own env name; the harness key is mapped onto it here.
const appEnv = { ...process.env, NEXT_PUBLIC_AMPLITUDE_API_KEY: apiKey, NEXT_PUBLIC_AMPLITUDE_REGION: region() }
// The replay endpoint answers 2xx with this header when it drops the upload (throttled or capture disabled).
const skippedHeader = 'x-session-replay-event-skipped'

execFileSync(process.execPath, ['node_modules/playwright/cli.js', 'install', 'chromium'], {
  cwd: exampleDir,
  stdio: 'inherit',
})
execFileSync(process.execPath, [nextBin, 'build'], { cwd: exampleDir, env: appEnv, stdio: 'inherit' })

const server = spawn(process.execPath, [nextBin, 'start', '-H', 'localhost', '-p', String(port)], {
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
function stopServer() {
  if (!server.killed) server.kill('SIGTERM')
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

// Replay uploads carry rrweb events as JSON strings.
function readRecording(request) {
  return readEvents(request).map((event) => {
    try {
      return JSON.parse(event)
    } catch {
      return {}
    }
  })
}

const isReplayUpload = (url) => url.pathname.startsWith('/sessions/')

let deviceId
let sessionId
let replayId
let replayUploads
let replayEvents
let browser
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

  browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const page = await context.newPage()
  const pageLog = []
  const sent = []
  const uploads = []
  const replays = []
  // Per page path: the uploads carrying its page view, and the statuses Amplitude answered them with.
  const viewUploads = { '/': { requests: new Set(), statuses: [] }, '/profile': { requests: new Set(), statuses: [] } }
  page.on('console', (message) => pageLog.push(`${message.type()}: ${message.text()}`))
  page.on('pageerror', (error) => pageLog.push(`pageerror: ${error.message}`))
  page.on('requestfailed', (request) => {
    const replay = replays.find((entry) => entry.request === request)
    if (replay) replay.status = `failed (${request.failure()?.errorText ?? 'unknown'})`
  })
  page.on('request', (request) => {
    const requestUrl = new URL(request.url())
    if (request.method() === 'POST' && isReplayUpload(requestUrl)) {
      replays.push({
        request,
        host: requestUrl.hostname,
        deviceId: requestUrl.searchParams.get('device_id'),
        sessionId: requestUrl.searchParams.get('session_id'),
        recording: readRecording(request),
        status: null,
        skipped: null,
      })
      return
    }
    if (request.method() === 'POST' && requestUrl.pathname.startsWith('/2/httpapi')) {
      const events = readEvents(request)
      sent.push(...events)
      for (const event of events) {
        const path = event.event_properties?.['[Amplitude] Page Path']
        if (event.event_type === '[Amplitude] Page Viewed' && viewUploads[path]) viewUploads[path].requests.add(request)
      }
    }
  })
  page.on('response', (response) => {
    const url = new URL(response.url())
    if (response.request().method() === 'POST' && isReplayUpload(url)) {
      const replay = replays.find((entry) => entry.request === response.request())
      if (replay) {
        replay.status = response.status()
        replay.skipped = response.headers()[skippedHeader] ?? null
      }
      return
    }
    if (!url.pathname.startsWith('/2/httpapi')) return
    uploads.push(response.status())
    for (const upload of Object.values(viewUploads)) {
      if (upload.requests.has(response.request())) upload.statuses.push(response.status())
    }
  })

  // A page view still in the SDK's queue is lost when the page unloads, so wait for each one to be accepted.
  async function waitForAcceptedView(path) {
    const { requests, statuses } = viewUploads[path]
    const waitUntil = Date.now() + 20000
    while (!statuses.includes(200) && Date.now() < waitUntil) {
      await page.waitForTimeout(250)
    }
    if (!requests.size) {
      throw new Error(`The app never sent a page view for ${path}. Browser log:\n${pageLog.join('\n') || '(empty)'}`)
    }
    if (!statuses.includes(200)) {
      throw new Error(
        statuses.length
          ? `Amplitude answered the ${path} page view upload with ${statuses.join(', ')}, not 200.`
          : `The upload carrying the ${path} page view got no response within 20 seconds.`,
      )
    }
  }

  await page.goto(`${origin}/`)
  await waitForAcceptedView('/')
  await page.getByRole('link', { name: 'Edit your profile' }).click()
  await page.waitForURL('**/profile')
  await page.getByLabel('Name').pressSequentially('Verify Name')
  await page.getByLabel('Email').pressSequentially('verify@example.com')
  await page.getByRole('button', { name: 'Save profile' }).click()
  await page.getByRole('status').waitFor()
  await waitForAcceptedView('/profile')

  deviceId = sent.find((event) => event.device_id)?.device_id
  sessionId = sent.find((event) => event.session_id > 0)?.session_id
  if (!deviceId || !sessionId) throw new Error('No device_id or positive session_id on the events the app sent.')
  replayId = `${deviceId}/${sessionId}`
  const profileView = sent.find(
    (event) =>
      event.event_type === '[Amplitude] Page Viewed' && event.event_properties?.['[Amplitude] Page Path'] === '/profile',
  )
  if (profileView?.event_properties?.['[Amplitude] Session Replay ID'] !== replayId) {
    throw new Error(
      `The /profile page view carried Session Replay ID ${profileView?.event_properties?.['[Amplitude] Session Replay ID'] ?? 'none'}, expected ${replayId}. Browser log:\n${pageLog.join('\n') || '(empty)'}`,
    )
  }

  // A hidden tab makes the replay SDK upload what it has buffered, so the check does not wait for the 10 s flush.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const ours = () => replays.filter((replay) => replay.deviceId === deviceId && replay.sessionId === `${sessionId}`)
  const isAccepted = (replay) => replay.status >= 200 && replay.status < 300 && !replay.skipped
  // rrweb incremental snapshot (3) from an input (source 5), and full snapshot (2).
  const isInput = (event) => event?.type === 3 && event.data?.source === 5
  const hasInput = () => ours().some((replay) => replay.recording.some(isInput))
  const pending = () => ours().filter((replay) => replay.status == null)
  // Wait for the upload with the form input and for every upload of this session to be answered, before the browser closes.
  const replayWait = Date.now() + 30000
  while ((!hasInput() || pending().length) && Date.now() < replayWait) await page.waitForTimeout(250)
  const describe = (replay) => `${replay.status ?? 'no response'}${replay.skipped ? ` skipped ${replay.skipped}` : ''}`
  if (!ours().length) {
    throw new Error(`No replay upload for this session within 30 seconds. Browser log:\n${pageLog.join('\n') || '(empty)'}`)
  }
  if (!ours().every(isAccepted)) {
    throw new Error(
      `Amplitude did not accept every replay upload: ${ours().map(describe).join(', ')}. A 4005 skip means replay capture is off for the project.`,
    )
  }
  replayUploads = ours().length
  const recording = ours().flatMap((replay) => replay.recording)
  replayEvents = recording.length
  const inputs = recording.filter(isInput)
  if (!recording.some((event) => event?.type === 2)) throw new Error('The accepted replay uploads hold no full page snapshot.')
  if (!inputs.some((event) => /\*/.test(event.data.text ?? ''))) {
    throw new Error(`The accepted replay uploads hold no masked form input (${replayEvents} rrweb events in ${replayUploads} uploads).`)
  }
  if (inputs.some((event) => /[^*\s]/.test(event.data.text ?? ''))) {
    throw new Error('An input event in the accepted replay uploads is not masked to asterisks.')
  }

  const rejected = uploads.filter((status) => status !== 200)
  if (rejected.length) {
    throw new Error(`Amplitude ingestion returned ${rejected.join(', ')}. Check BUILDER_EXAMPLES_AMPLITUDE_API_KEY.`)
  }
  console.log(`${replayUploads} replay uploads accepted by ${ours()[0].host} (${ours().map(describe).join(', ')}), ${replayEvents} rrweb events, ${inputs.length} masked input events`)
  await context.close()
} catch (error) {
  await browser?.close()
  stopServer()
  console.error(error.message)
  process.exit(1)
}

await browser.close()
stopServer()

const hosts = { us: 'https://amplitude.com', eu: 'https://analytics.eu.amplitude.com' }
const authorization = `Basic ${Buffer.from(`${apiKey}:${secretKey}`).toString('base64')}`
let timeouts = 0
let responded = false
let pollDelay = 5000
let rateLimited = false
// Returns null when the request timed out or was rate limited, so the next poll retries it.
async function getJson(pathnameAndQuery) {
  let response
  try {
    response = await fetch(`${hosts[region()]}${pathnameAndQuery}`, {
      headers: { Authorization: authorization },
      signal: AbortSignal.timeout(20000),
    })
  } catch (error) {
    if (error.name !== 'TimeoutError') throw error
    timeouts += 1
    return null
  }
  responded = true
  if (response.status === 429) {
    if (!rateLimited) {
      console.warn('Amplitude returned 429: usersearch and useractivity share 360 requests an hour per project. Polling every 15 s.')
    }
    rateLimited = true
    pollDelay = 15000
    return null
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error(
      `Amplitude rejected BUILDER_EXAMPLES_AMPLITUDE_API_KEY or BUILDER_EXAMPLES_AMPLITUDE_SECRET_KEY (${response.status}).`,
    )
  }
  if (!response.ok) throw new Error(`Amplitude ${pathnameAndQuery.split('?')[0]} returned ${response.status}.`)
  return response.json()
}

// The app has no login, so the run is found by the browser's device id (usersearch accepts one).
const replayIdOf = (event) => event.event_properties?.['[Amplitude] Session Replay ID']
const profileViewed = (event) =>
  event.event_type === '[Amplitude] Page Viewed' && event.event_properties?.['[Amplitude] Page Path'] === '/profile'
const deadline = Date.now() + 180000
let saw = []
let replayIds = []
while (Date.now() < deadline) {
  const search = await getJson(`/api/2/usersearch?user=${encodeURIComponent(deviceId)}`)
  const amplitudeId = search?.matches?.[0]?.amplitude_id
  const activity =
    amplitudeId != null && (await getJson(`/api/2/useractivity?user=${encodeURIComponent(amplitudeId)}&limit=200`))
  if (activity) {
    const found = (activity.events ?? []).filter((event) => event.device_id === deviceId)
    saw = [...new Set(found.map((event) => event.event_type))]
    replayIds = [...new Set(found.map(replayIdOf).filter(Boolean))]
    if (found.some((event) => profileViewed(event) && replayIdOf(event) === replayId)) {
      console.log(`Run ${runId}: ingested the /profile page view with [Amplitude] Session Replay ID ${replayId}`)
      console.log(`Device id: ${deviceId}`)
      console.log(`Session id: ${sessionId}`)
      console.log(`Replay: ${replayUploads} uploads, ${replayEvents} rrweb events`)
      process.exit(0)
    }
  }
  await new Promise((resolve) => setTimeout(resolve, pollDelay))
}
if (!responded) {
  console.error(
    `Amplitude Dashboard REST API did not respond (timed out ${timeouts} times); ingestion may still be fine, rerun later.`,
  )
  process.exit(1)
}
console.error(
  `Timed out waiting for a /profile page view with [Amplitude] Session Replay ID ${replayId} on device ${deviceId}. Saw: ${saw.length ? saw.join(', ') : 'no events yet'}. Session Replay IDs: ${replayIds.length ? replayIds.join(', ') : 'none'}.${rateLimited ? ' Amplitude rate limited the lookups (429).' : ''}`,
)
process.exit(1)
