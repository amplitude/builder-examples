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
if (region() !== 'us') {
  throw new Error("lib/amplitude.ts sends to serverZone 'US'. Use a US project, or change serverZone to 'EU' first.")
}

const { runId } = newRun('nextjs-web-analytics')
const port = 3211
const origin = `http://127.0.0.1:${port}`
const nextBin = path.join(exampleDir, 'node_modules', 'next', 'dist', 'bin', 'next')
// The app only knows its own env name; the harness key is mapped onto it here.
const appEnv = { ...process.env, NEXT_PUBLIC_AMPLITUDE_API_KEY: apiKey }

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

let deviceId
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
    const page = await browser.newPage()
    const pageLog = []
    const sent = []
    const uploads = []
    // Per page path: the uploads carrying its page view, and the statuses Amplitude answered them with.
    const viewUploads = { '/': { requests: new Set(), statuses: [] }, '/landing': { requests: new Set(), statuses: [] } }
    page.on('console', (message) => pageLog.push(`${message.type()}: ${message.text()}`))
    page.on('pageerror', (error) => pageLog.push(`pageerror: ${error.message}`))
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname.startsWith('/2/httpapi')) {
        const events = readEvents(request)
        sent.push(...events)
        for (const event of events) {
          const path = event.event_properties?.['[Amplitude] Page Path']
          if (event.event_type === '[Amplitude] Page Viewed' && viewUploads[path]) viewUploads[path].requests.add(request)
        }
      }
    })
    page.on('response', (response) => {
      if (!new URL(response.url()).pathname.startsWith('/2/httpapi')) return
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
    await page.getByRole('link', { name: 'Open the campaign link' }).click()
    await page.waitForURL('**/landing**')
    await waitForAcceptedView('/landing')

    const rejected = uploads.filter((status) => status !== 200)
    if (rejected.length) {
      throw new Error(`Amplitude ingestion returned ${rejected.join(', ')}. Check BUILDER_EXAMPLES_AMPLITUDE_API_KEY.`)
    }
    deviceId = sent.find((event) => event.device_id)?.device_id
    if (!deviceId) throw new Error('No device_id on the events the app sent.')
  } finally {
    await browser.close()
  }
} catch (error) {
  stopServer()
  console.error(error.message)
  process.exit(1)
}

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
const pagePath = (event) => event.event_properties?.['[Amplitude] Page Path']
const viewed = (events, path, check = () => true) =>
  events.some((event) => event.event_type === '[Amplitude] Page Viewed' && pagePath(event) === path && check(event))
// Attribution copies the landing URL's UTMs onto the event properties.
const fromCampaign = (event) => event.event_properties?.utm_source === 'newsletter'
const sessionStarted = (events) =>
  events.some((event) => ['session_start', '[Amplitude] Start Session'].includes(event.event_type))
// Amplitude stores out-of-session events with session_id -1.
const outOfSession = (events) =>
  events.filter(
    (event) => event.session_id === -1 && (event.event_type === '[Amplitude] Page Viewed' || sessionStarted([event])),
  )
const deadline = Date.now() + 180000
let saw = []
let paths = []
while (Date.now() < deadline) {
  const search = await getJson(`/api/2/usersearch?user=${encodeURIComponent(deviceId)}`)
  const amplitudeId = search?.matches?.[0]?.amplitude_id
  const activity =
    amplitudeId != null && (await getJson(`/api/2/useractivity?user=${encodeURIComponent(amplitudeId)}&limit=200`))
  if (activity) {
    const found = (activity.events ?? []).filter((event) => event.device_id === deviceId)
    saw = [...new Set(found.map((event) => event.event_type))]
    paths = [...new Set(found.filter((event) => event.event_type === '[Amplitude] Page Viewed').map(pagePath))]
    const stray = outOfSession(found)
    if (stray.length) {
      console.error(`${stray.map((event) => event.event_type).join(', ')} ingested with session_id -1 on device ${deviceId}.`)
      process.exit(1)
    }
    if (viewed(found, '/') && viewed(found, '/landing', fromCampaign) && sessionStarted(found)) {
      console.log(`Run ${runId}: ingested page views for / and /landing (utm_source newsletter) and a session start for device ${deviceId}`)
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
  `Timed out waiting for page views on / and /landing (with utm_source newsletter) and a session start on device ${deviceId}. Saw: ${saw.length ? saw.join(', ') : 'no events yet'}. Page Paths: ${paths.length ? paths.join(', ') : 'none'}.${rateLimited ? ' Amplitude rate limited the lookups (429).' : ''}`,
)
process.exit(1)
