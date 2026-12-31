// No-account check: every *.amplitude.com request is answered locally, so nothing reaches Amplitude.
import { execFileSync, spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { chromium } from 'playwright'

const exampleDir = path.dirname(fileURLToPath(import.meta.url))
const port = 3216
const origin = `http://localhost:${port}`
const nextBin = path.join(exampleDir, 'node_modules', 'next', 'dist', 'bin', 'next')
const experimentKey = 'checkout-cta-copy'

// What Experiment answers for a user in each variant (the live shape), and for one the experiment does not include.
const assigned = (key, label) =>
  JSON.stringify({
    [experimentKey]: { key, value: key, payload: { label }, metadata: { evaluationId: 'check-local', experimentKey: 'exp-1', segmentName: 'All Other Users' } },
  })
const answers = {
  control: assigned('control', 'Checkout'),
  treatment: assigned('treatment', 'Buy now'),
  empty: JSON.stringify({}),
}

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

async function startApp(apiKey) {
  // The synthetic key, or none, always replaces whatever the shell or .env.local has.
  const appEnv = { ...process.env, NEXT_PUBLIC_AMPLITUDE_API_KEY: apiKey, NEXT_PUBLIC_AMPLITUDE_REGION: 'us' }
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
async function newContext(browser, assignment) {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const seen = { amplitude: [], fulfilled: new Set(), escaped: [], hosts: new Set(), events: [], variantFetches: 0 }
  context.on('request', (request) => {
    if (isAmplitude(new URL(request.url()).hostname)) seen.amplitude.push(request)
  })
  await context.route('**/*', async (route) => {
    const request = route.request()
    const { hostname, pathname } = new URL(request.url())
    if (hostname === '127.0.0.1' || hostname === 'localhost') return route.continue()
    if (!isAmplitude(hostname)) {
      seen.escaped.push(request.url())
      return route.abort()
    }
    seen.hosts.add(`${hostname}${pathname.startsWith('/sdk/') ? pathname : ''}`)
    let body = '{}'
    if (request.method() === 'POST' && pathname.startsWith('/2/httpapi')) {
      const batch = readEvents(request)
      seen.events.push(...batch)
      body = JSON.stringify({
        code: 200,
        events_ingested: batch.length,
        payload_size_bytes: request.postDataBuffer()?.length ?? 0,
        server_upload_time: Date.now(),
      })
    } else if (pathname.startsWith('/sdk/v2/vardata')) {
      seen.variantFetches += 1
      body = answers[assignment]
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

const exposures = (events) =>
  events.filter((event) => event.event_type === '$exposure' && event.event_properties?.flag_key === experimentKey)
const orders = (events) => events.filter((event) => event.event_type === 'Order Completed')
const pageView = (events, pagePath) =>
  events.find(
    (event) => event.event_type === '[Amplitude] Page Viewed' && event.event_properties?.['[Amplitude] Page Path'] === pagePath,
  )

// Opens the cart, waits for the variant to settle, and returns the checkout link's label.
async function openCart(page) {
  await page.goto(`${origin}/`)
  await page.getByRole('link', { name: 'Go to your cart' }).click()
  await page.waitForURL('**/cart')
  await page.locator('[aria-busy="false"]').waitFor({ timeout: 20000 })
  return (await page.locator('[aria-busy="false"] a').textContent())?.trim()
}

async function placeOrder(page, label) {
  await page.getByRole('link', { name: label, exact: true }).click()
  await page.waitForURL('**/checkout')
  await page.getByRole('button', { name: 'Place order' }).click()
  await page.getByRole('status').waitFor()
}

// expected: the variant the stub assigns and the label it should produce; variant is undefined for no assignment.
async function checkAssignment(browser, assignment, expected) {
  const name = assignment === 'empty' ? 'not in the experiment' : assignment
  const { context, seen } = await newContext(browser, assignment)
  try {
    const page = await context.newPage()
    const label = await openCart(page)
    if (label !== expected.label) throw new Error(`${name}: the checkout link reads "${label}", expected "${expected.label}"`)
    if (expected.variant) await waitFor(page, () => exposures(seen.events).length)
    else await waitFor(page, () => pageView(seen.events, '/cart'))
    const exposedOnCart = exposures(seen.events).length

    await placeOrder(page, label)
    await waitFor(page, () => orders(seen.events).length && pageView(seen.events, '/checkout'))
    await page.waitForTimeout(1000)

    const exposure = exposures(seen.events)
    const order = orders(seen.events)
    const deviceIds = new Set(seen.events.map((event) => event.device_id))
    if (seen.variantFetches !== 1) throw new Error(`${name}: expected one variant fetch, saw ${seen.variantFetches}`)
    if (expected.variant) {
      if (exposure.length !== 1) throw new Error(`${name}: expected one $exposure for ${experimentKey}, saw ${exposure.length}`)
      if (exposedOnCart !== 1) throw new Error(`${name}: the $exposure was not sent while the cart was open`)
      if (exposure[0].event_properties.variant !== expected.variant) {
        throw new Error(`${name}: $exposure variant is ${exposure[0].event_properties.variant}, expected ${expected.variant}`)
      }
    } else if (exposure.length) {
      // With no variant at all, the SDK falls back and sends no exposure.
      throw new Error(`${name}: expected no $exposure, saw ${JSON.stringify(exposure.map((event) => event.event_properties))}`)
    }
    if (order.length !== 1) throw new Error(`${name}: expected one Order Completed, saw ${order.length}`)
    if (order[0].event_properties?.order_total !== 12) {
      throw new Error(`${name}: Order Completed order_total is ${JSON.stringify(order[0].event_properties?.order_total)}, expected the number 12`)
    }
    if (deviceIds.size !== 1 || [...deviceIds][0] == null) {
      throw new Error(`${name}: expected one device_id across analytics and exposure, saw ${[...deviceIds].join(', ')}`)
    }
    const left = leftTheMachine(seen)
    if (left.length) throw new Error(`requests left the machine: ${left.join(', ')}`)
    return { seen, label, exposure: exposure[0], deviceId: [...deviceIds][0] }
  } finally {
    await context.close()
  }
}

async function checkMissingKey(browser) {
  const { context, seen } = await newContext(browser, 'treatment')
  const warnings = []
  try {
    const page = await context.newPage()
    page.on('console', (message) => {
      if (message.type() === 'warning' && message.text().includes('Amplitude is off')) warnings.push(message.text())
    })
    const label = await openCart(page)
    if (label !== 'Checkout') throw new Error(`with no key, the checkout link reads "${label}", expected "Checkout"`)
    await placeOrder(page, label)
    await page.waitForTimeout(1000)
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
  const control = await checkAssignment(browser, 'control', { variant: 'control', label: 'Checkout' })
  const treatment = await checkAssignment(browser, 'treatment', { variant: 'treatment', label: 'Buy now' })
  const empty = await checkAssignment(browser, 'empty', { label: 'Checkout' })
  stop(server)

  server = await startApp('')
  await checkMissingKey(browser)

  console.log('check:local passed')
  for (const [name, run] of [
    ['control', control],
    ['treatment', treatment],
  ]) {
    console.log(
      `  ${name}: link reads "${run.label}", one $exposure on /cart (flag_key ${run.exposure.event_properties.flag_key}, variant ${run.exposure.event_properties.variant}), then Order Completed (order_total 12) on device ${run.deviceId}`,
    )
  }
  console.log(`  not in the experiment: link reads "${empty.label}", no $exposure, Order Completed still sent`)
  console.log(`  treatment events: ${[...new Set(treatment.seen.events.map((event) => event.event_type))].join(', ')}`)
  const hosts = new Set([...control.seen.hosts, ...treatment.seen.hosts, ...empty.seen.hosts])
  console.log(`  Amplitude hosts answered locally: ${[...hosts].sort().join(', ')}; 0 escaped`)
  console.log('  with no key: one "Amplitude is off" warning, no Amplitude requests, link reads "Checkout", the order still goes through')
} catch (error) {
  console.error(`check:local failed: ${error.message}`)
  process.exitCode = 1
} finally {
  await browser?.close()
  stop(server)
}
