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
// on (default): the sandbox flag is rolled out to everyone. off: its rollout is 0%.
const expected = (process.env.EXPECT_VARIANT || 'on').toLowerCase()
if (expected !== 'on' && expected !== 'off') {
  console.error('EXPECT_VARIANT must be "on" or "off".')
  process.exit(1)
}

const { runId } = newRun('nextjs-feature-flags')
const flagKey = 'new-checkout-flow'
const port = 3215
// localhost, not 127.0.0.1, which Next.js 16 treats as another origin in dev.
const origin = `http://localhost:${port}`
const nextBin = path.join(exampleDir, 'node_modules', 'next', 'dist', 'bin', 'next')
// The app only knows its own env name; the harness key is mapped onto it here.
const appEnv = { ...process.env, NEXT_PUBLIC_AMPLITUDE_API_KEY: apiKey, NEXT_PUBLIC_AMPLITUDE_REGION: region() }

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

const isExposure = (event) => event.event_type === '$exposure' && event.event_properties?.flag_key === flagKey
const isClick = (event) => event.event_type === 'Express Checkout Clicked'
const isCartView = (event) =>
  event.event_type === '[Amplitude] Page Viewed' && event.event_properties?.['[Amplitude] Page Path'] === '/cart'

let deviceId
let sentExposures = []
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
  const statuses = []
  // Each upload, with the events it carried and the status Amplitude answered it with.
  const batches = []
  const variantStatuses = []
  page.on('console', (message) => pageLog.push(`${message.type()}: ${message.text()}`))
  page.on('pageerror', (error) => pageLog.push(`pageerror: ${error.message}`))
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.startsWith('/2/httpapi')) {
      const events = readEvents(request)
      sent.push(...events)
      batches.push({ request, events, status: null })
    }
  })
  page.on('response', (response) => {
    const { pathname } = new URL(response.url())
    if (pathname.startsWith('/sdk/v2/vardata')) variantStatuses.push(response.status())
    if (!pathname.startsWith('/2/httpapi')) return
    statuses.push(response.status())
    const batch = batches.find((entry) => entry.request === response.request())
    if (batch) batch.status = response.status()
  })
  const browserLog = () => pageLog.join('\n') || '(empty)'

  // An event still in the SDK's queue is lost when the page closes, so wait until Amplitude accepted the upload carrying it.
  async function waitForAccepted(label, match) {
    const waitUntil = Date.now() + 20000
    const carrying = () => batches.filter((batch) => batch.events.some(match))
    while (!carrying().some((batch) => batch.status === 200) && Date.now() < waitUntil) {
      await page.waitForTimeout(250)
    }
    if (!carrying().length) throw new Error(`The app never sent ${label}. Browser log:\n${browserLog()}`)
    if (!carrying().some((batch) => batch.status === 200)) {
      const seen = carrying().map((batch) => batch.status ?? 'no response')
      throw new Error(`Amplitude answered the upload carrying ${label} with ${seen.join(', ')}, not 200.`)
    }
  }

  await page.goto(`${origin}/`)
  await page.getByRole('link', { name: 'Go to your cart' }).click()
  await page.waitForURL('**/cart')
  await page.locator('[aria-busy="false"]').waitFor({ timeout: 20000 })
  if (!variantStatuses.length) throw new Error(`The app never fetched variants. Browser log:\n${browserLog()}`)
  if (!variantStatuses.every((status) => status === 200)) {
    throw new Error(`The variant fetch returned ${variantStatuses.join(', ')}. Check the flag is attached to the project API key.`)
  }

  const express = page.getByRole('button', { name: 'Express checkout' })
  if (expected === 'on') {
    if (!(await express.isVisible())) {
      throw new Error(`Express checkout did not render, so ${flagKey} did not return on. Check the flag is active and rolled out to 100%.`)
    }
    await express.click()
    await page.getByRole('status').waitFor()
    await waitForAccepted(`the ${flagKey} exposure`, isExposure)
    await waitForAccepted('Express Checkout Clicked', isClick)
  } else {
    if (await express.count()) throw new Error(`Express checkout rendered, so ${flagKey} is still on for this user.`)
    await page.getByRole('button', { name: 'Checkout', exact: true }).click()
    await page.getByRole('status').waitFor()
    await waitForAccepted('the /cart page view', isCartView)
    await page.waitForTimeout(1000)
    if (sent.some(isClick)) throw new Error('Express Checkout Clicked was sent with the flag off.')
  }
  await waitForAccepted('the /cart page view', isCartView)

  const rejected = statuses.filter((status) => status !== 200)
  if (rejected.length) {
    throw new Error(`Amplitude ingestion returned ${rejected.join(', ')}. Check BUILDER_EXAMPLES_AMPLITUDE_API_KEY.`)
  }
  sentExposures = sent.filter(isExposure).map((event) => event.event_properties)
  if (expected === 'on' && !sentExposures.some((exposure) => exposure.variant === 'on')) {
    throw new Error(`The app sent no ${flagKey} exposure with variant on: ${JSON.stringify(sentExposures)}`)
  }
  // At 0% the SDK gets the default off variant and sends at most one exposure, with no variant.
  if (expected === 'off' && (sentExposures.length > 1 || sentExposures.some((exposure) => 'variant' in exposure))) {
    throw new Error(`With the flag off, expected at most one ${flagKey} exposure with no variant, saw ${JSON.stringify(sentExposures)}`)
  }
  deviceId = sent.find((event) => event.device_id)?.device_id
  if (!deviceId) throw new Error('No device_id on the events the app sent.')
  console.log(
    `Browser (expect ${expected}): sent ${sentExposures.length} ${flagKey} exposure(s) ${JSON.stringify(sentExposures)}, Express Checkout Clicked ${sent.some(isClick) ? 'sent' : 'not sent'}`,
  )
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

// Amplitude ingests $exposure as [Experiment] Exposure with [Experiment] Flag Key and [Experiment] Variant.
const props = (event) => event.event_properties ?? {}
const ingestedExposure = (event) =>
  ['$exposure', '[Experiment] Exposure'].includes(event.event_type) &&
  (props(event)['[Experiment] Flag Key'] ?? props(event).flag_key) === flagKey
const variantOf = (event) => props(event)['[Experiment] Variant'] ?? props(event).variant
// The app has no login, so the run is found by the browser's device id (usersearch accepts one).
const deadline = Date.now() + 180000
let saw = []
while (Date.now() < deadline) {
  const search = await getJson(`/api/2/usersearch?user=${encodeURIComponent(deviceId)}`)
  const amplitudeId = search?.matches?.[0]?.amplitude_id
  const activity =
    amplitudeId != null && (await getJson(`/api/2/useractivity?user=${encodeURIComponent(amplitudeId)}&limit=200`))
  if (activity) {
    const found = (activity.events ?? []).filter((event) => event.device_id === deviceId)
    saw = [...new Set(found.map((event) => event.event_type))]
    const exposure = found.filter(ingestedExposure)
    const exposureSummary = exposure.map((event) => `${event.event_type} variant ${variantOf(event) ?? 'none'}`).join(', ') || 'none'
    if (expected === 'on') {
      const on = exposure.find((event) => variantOf(event) === 'on')
      if (on && found.some(isClick)) {
        console.log(`Run ${runId}: ingested ${on.event_type} (flag ${flagKey}, variant on) and Express Checkout Clicked`)
        console.log(`Device id: ${deviceId}`)
        process.exit(0)
      }
    } else if (found.some(isCartView)) {
      if (found.some(isClick)) {
        console.error(`Express Checkout Clicked was ingested for device ${deviceId} with the flag off.`)
        process.exit(1)
      }
      // Amplitude does not record a variantless exposure, so nothing is ingested for the flag.
      if (exposure.length) {
        console.error(`Expected no ingested exposure for device ${deviceId} with the flag off, saw: ${exposureSummary}`)
        process.exit(1)
      }
      console.log(`Run ${runId}: flag off. Ingested the /cart page view, no Express Checkout Clicked. Exposures: ${exposureSummary}`)
      console.log(`Device id: ${deviceId}`)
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
  `Timed out waiting for the expected ${expected} events on device ${deviceId}. Saw: ${saw.length ? saw.join(', ') : 'no events yet'}.${rateLimited ? ' Amplitude rate limited the lookups (429).' : ''}`,
)
process.exit(1)
