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
// Fresh devices to try, stopping early once both variants have been seen. Capped so a lopsided split can't run forever.
const runs = Number(process.env.VERIFY_RUNS || 1)
if (!Number.isInteger(runs) || runs < 1 || runs > 8) {
  console.error('VERIFY_RUNS must be a whole number from 1 to 8.')
  process.exit(1)
}

const { runId } = newRun('nextjs-experiment')
const experimentKey = 'checkout-cta-copy'
// The payloads the sandbox experiment serves. A mismatch means the experiment changed, not the app.
const labels = { control: 'Checkout', treatment: 'Buy now' }
const port = 3217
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

const isExposure = (event) => event.event_type === '$exposure' && event.event_properties?.flag_key === experimentKey
const isOrder = (event) => event.event_type === 'Order Completed'

// One fresh browser context is one new device: open the cart, read the assigned variant, check out, place the order.
async function runOnce(browser) {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  try {
    const page = await context.newPage()
    const pageLog = []
    const sent = []
    // Each upload, with the events it carried and the status Amplitude answered it with.
    const batches = []
    const variantAnswers = []
    page.on('console', (message) => pageLog.push(`${message.type()}: ${message.text()}`))
    page.on('pageerror', (error) => pageLog.push(`pageerror: ${error.message}`))
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname.startsWith('/2/httpapi')) {
        const events = readEvents(request)
        sent.push(...events)
        batches.push({ request, events, status: null })
      }
    })
    page.on('response', async (response) => {
      const { pathname } = new URL(response.url())
      if (pathname.startsWith('/sdk/v2/vardata')) {
        const answer = { status: response.status(), body: undefined }
        variantAnswers.push(answer)
        answer.body = await response.json().catch(() => null)
      }
      if (!pathname.startsWith('/2/httpapi')) return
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
    if (!variantAnswers.length) throw new Error(`The app never fetched variants. Browser log:\n${browserLog()}`)
    const answer = variantAnswers[0]
    // The body is read asynchronously; give it a moment if the page settled first.
    for (let waited = 0; answer.body === undefined && waited < 5000; waited += 100) await page.waitForTimeout(100)
    if (answer.status !== 200) {
      throw new Error(`The variant fetch returned ${answer.status}. Check the experiment is attached to the project API key.`)
    }
    const assigned = answer.body?.[experimentKey]
    const variant = assigned?.key
    if (!(variant in labels)) {
      throw new Error(
        `The variant fetch assigned no control or treatment for ${experimentKey}: ${JSON.stringify(answer.body)}. Check the experiment is running, attached to the project API key and allocated to 100%.`,
      )
    }
    if (assigned.payload?.label !== labels[variant]) {
      throw new Error(`The ${variant} payload is ${JSON.stringify(assigned.payload)}, expected {"label":"${labels[variant]}"}. Did the sandbox experiment change?`)
    }
    const label = (await page.locator('[aria-busy="false"] a').textContent())?.trim()
    if (label !== labels[variant]) throw new Error(`The SDK returned ${variant} but the checkout link reads "${label}".`)
    await waitForAccepted(`the ${experimentKey} exposure`, isExposure)

    await page.getByRole('link', { name: label, exact: true }).click()
    await page.waitForURL('**/checkout')
    await page.getByRole('button', { name: 'Place order' }).click()
    await page.getByRole('status').waitFor()
    await waitForAccepted('Order Completed', isOrder)

    const rejected = batches.filter((batch) => batch.status != null && batch.status !== 200).map((batch) => batch.status)
    if (rejected.length) {
      throw new Error(`Amplitude ingestion returned ${rejected.join(', ')}. Check BUILDER_EXAMPLES_AMPLITUDE_API_KEY.`)
    }
    const exposures = sent.filter(isExposure).map((event) => event.event_properties)
    if (exposures.length !== 1 || exposures[0].variant !== variant) {
      throw new Error(`Expected one ${experimentKey} exposure with variant ${variant}, the app sent ${JSON.stringify(exposures)}`)
    }
    const deviceId = sent.find((event) => event.device_id)?.device_id
    if (!deviceId) throw new Error('No device_id on the events the app sent.')
    console.log(`Browser: device ${deviceId} got ${variant}, the link read "${label}", sent the exposure and Order Completed`)
    return { deviceId, variant }
  } finally {
    await context.close()
  }
}

const devices = []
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
  for (let attempt = 0; attempt < runs; attempt += 1) {
    devices.push(await runOnce(browser))
    if (new Set(devices.map((device) => device.variant)).size === 2) break
  }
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
  (props(event)['[Experiment] Flag Key'] ?? props(event).flag_key) === experimentKey
const variantOf = (event) => props(event)['[Experiment] Variant'] ?? props(event).variant

// The app has no login, so each run is found by its browser's device id (usersearch accepts one).
const pending = new Map(devices.map((device) => [device.deviceId, { ...device, saw: [] }]))
const deadline = Date.now() + 180000
while (pending.size && Date.now() < deadline) {
  for (const device of pending.values()) {
    const search = await getJson(`/api/2/usersearch?user=${encodeURIComponent(device.deviceId)}`)
    const amplitudeId = search?.matches?.[0]?.amplitude_id
    const activity =
      amplitudeId != null && (await getJson(`/api/2/useractivity?user=${encodeURIComponent(amplitudeId)}&limit=200`))
    if (!activity) continue
    const found = (activity.events ?? []).filter((event) => event.device_id === device.deviceId)
    device.saw = [...new Set(found.map((event) => event.event_type))]
    const exposure = found.filter(ingestedExposure)
    const wrong = exposure.filter((event) => variantOf(event) !== device.variant)
    if (wrong.length) {
      console.error(
        `Device ${device.deviceId} got ${device.variant} in the browser, but Amplitude ingested ${wrong.map((event) => `${event.event_type} variant ${variantOf(event) ?? 'none'}`).join(', ')}.`,
      )
      process.exit(1)
    }
    if (exposure.length && found.some(isOrder)) {
      console.log(`Run ${runId}: ingested ${exposure[0].event_type} (${experimentKey}, variant ${device.variant}) and Order Completed`)
      console.log(`Device id: ${device.deviceId}, variant: ${device.variant}`)
      pending.delete(device.deviceId)
    }
  }
  if (pending.size) await new Promise((resolve) => setTimeout(resolve, pollDelay))
}
if (!pending.size) {
  const seen = [...new Set(devices.map((device) => device.variant))].sort()
  if (runs > 1 && seen.length < 2) console.log(`Saw only ${seen.join(', ')} in ${devices.length} runs; rerun to see both variants.`)
  process.exit(0)
}
if (!responded) {
  console.error(
    `Amplitude Dashboard REST API did not respond (timed out ${timeouts} times); ingestion may still be fine, rerun later.`,
  )
  process.exit(1)
}
for (const device of pending.values()) {
  console.error(
    `Timed out waiting for the ${device.variant} exposure and Order Completed on device ${device.deviceId}. Saw: ${device.saw.length ? device.saw.join(', ') : 'no events yet'}.${rateLimited ? ' Amplitude rate limited the lookups (429).' : ''}`,
  )
}
process.exit(1)
