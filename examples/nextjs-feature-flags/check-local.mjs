// No-account check: every *.amplitude.com request is answered locally, so nothing reaches Amplitude.
import { execFileSync, spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { chromium } from 'playwright'

const exampleDir = path.dirname(fileURLToPath(import.meta.url))
const port = 3214
const origin = `http://localhost:${port}`
const nextBin = path.join(exampleDir, 'node_modules', 'next', 'dist', 'bin', 'next')
const flagKey = 'new-checkout-flow'

// What Experiment answers: the assigned variant for an on user. At a 0% rollout the live endpoint answers the
// default off variant; an empty answer is what a flag missing from the deployment looks like.
const variants = {
  on: JSON.stringify({ [flagKey]: { key: 'on', value: 'on' } }),
  offDefault: JSON.stringify({ [flagKey]: { key: 'off', metadata: { default: true, segmentName: 'All Other Users' } } }),
  empty: JSON.stringify({}),
}
// The flag configuration endpoint, in the shape Amplitude serves for a remote flag.
const flagConfigs = JSON.stringify([
  {
    key: flagKey,
    metadata: { deployed: true, evaluationMode: 'remote', flagType: 'release', flagVersion: 1 },
    segments: [{ metadata: { segmentName: 'default' }, variant: 'off' }],
    variants: { off: { key: 'off', metadata: { default: true } }, on: { key: 'on', value: 'on' } },
  },
])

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
      body = variants[assignment]
    } else if (pathname.startsWith('/sdk/v2/flags')) {
      body = flagConfigs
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
  events.filter((event) => event.event_type === '$exposure' && event.event_properties?.flag_key === flagKey)
const clicked = (events) => events.filter((event) => event.event_type === 'Express Checkout Clicked')
const pageView = (events, pagePath) =>
  events.find(
    (event) => event.event_type === '[Amplitude] Page Viewed' && event.event_properties?.['[Amplitude] Page Path'] === pagePath,
  )

// Opens the cart and waits until the flag has settled (the button row stops being busy).
async function openCart(page) {
  await page.goto(`${origin}/`)
  await page.getByRole('link', { name: 'Go to your cart' }).click()
  await page.waitForURL('**/cart')
  await page.locator('[aria-busy="false"]').waitFor({ timeout: 20000 })
}

async function checkOn(browser) {
  const { context, seen } = await newContext(browser, 'on')
  try {
    const page = await context.newPage()
    await openCart(page)
    const express = page.getByRole('button', { name: 'Express checkout' })
    if (!(await express.isVisible())) throw new Error('flag on: the Express checkout button did not render')
    await express.click()
    await page.getByRole('status').waitFor()
    await waitFor(page, () => exposures(seen.events).length && clicked(seen.events).length && pageView(seen.events, '/cart'))

    const exposure = exposures(seen.events)
    const click = clicked(seen.events)
    const deviceIds = new Set(seen.events.map((event) => event.device_id))
    if (seen.variantFetches !== 1) throw new Error(`flag on: expected one variant fetch, saw ${seen.variantFetches}`)
    if (exposure.length !== 1) throw new Error(`flag on: expected one $exposure for ${flagKey}, saw ${exposure.length}`)
    if (exposure[0].event_properties.variant !== 'on') {
      throw new Error(`flag on: $exposure variant is ${exposure[0].event_properties.variant}, expected on`)
    }
    if (click.length !== 1) throw new Error(`flag on: expected one Express Checkout Clicked, saw ${click.length}`)
    if (deviceIds.size !== 1 || [...deviceIds][0] == null) {
      throw new Error(`flag on: expected one device_id across analytics and exposure, saw ${[...deviceIds].join(', ')}`)
    }
    const left = leftTheMachine(seen)
    if (left.length) throw new Error(`requests left the machine: ${left.join(', ')}`)
    return { seen, exposure: exposure[0], deviceId: [...deviceIds][0] }
  } finally {
    await context.close()
  }
}

async function checkOff(browser, assignment) {
  const { context, seen } = await newContext(browser, assignment)
  try {
    const page = await context.newPage()
    await openCart(page)
    if (await page.getByRole('button', { name: 'Express checkout' }).count()) {
      throw new Error('flag off: the Express checkout button rendered')
    }
    await page.getByRole('button', { name: 'Checkout', exact: true }).click()
    await page.getByRole('status').waitFor()
    await waitFor(page, () => pageView(seen.events, '/cart'))
    await page.waitForTimeout(1000)

    if (seen.variantFetches !== 1) throw new Error(`flag off: expected one variant fetch, saw ${seen.variantFetches}`)
    if (clicked(seen.events).length) throw new Error('flag off: Express Checkout Clicked was sent')
    const sent = exposures(seen.events)
    if (assignment === 'empty' && sent.length) {
      // With no variant at all, the SDK falls back and sends no exposure.
      throw new Error(`flag off (empty): expected no $exposure, saw ${JSON.stringify(sent.map((event) => event.event_properties))}`)
    }
    // The default off variant sends one exposure with no variant, which Amplitude does not count as an exposure.
    if (assignment === 'offDefault' && (sent.length !== 1 || 'variant' in sent[0].event_properties)) {
      throw new Error(`flag off (default): expected one $exposure with no variant, saw ${JSON.stringify(sent.map((event) => event.event_properties))}`)
    }
    const left = leftTheMachine(seen)
    if (left.length) throw new Error(`requests left the machine: ${left.join(', ')}`)
    return { seen }
  } finally {
    await context.close()
  }
}

async function checkMissingKey(browser) {
  const { context, seen } = await newContext(browser, 'on')
  const warnings = []
  try {
    const page = await context.newPage()
    page.on('console', (message) => {
      if (message.type() === 'warning' && message.text().includes('Amplitude is off')) warnings.push(message.text())
    })
    await openCart(page)
    if (await page.getByRole('button', { name: 'Express checkout' }).count()) {
      throw new Error('with no key, the Express checkout button rendered')
    }
    await page.getByRole('button', { name: 'Checkout', exact: true }).click()
    await page.getByRole('status').waitFor()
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
  const on = await checkOn(browser)
  const offDefault = await checkOff(browser, 'offDefault')
  const off = await checkOff(browser, 'empty')
  stop(server)

  server = await startApp('')
  await checkMissingKey(browser)

  console.log('check:local passed')
  console.log(
    `  flag on: Express checkout rendered, one $exposure (flag_key ${on.exposure.event_properties.flag_key}, variant ${on.exposure.event_properties.variant}) and one Express Checkout Clicked on device ${on.deviceId}`,
  )
  console.log(`  flag on events: ${[...new Set(on.seen.events.map((event) => event.event_type))].join(', ')}`)
  console.log(
    `  flag off (default off variant, as at a 0% rollout): no Express checkout button, no Express Checkout Clicked, one $exposure with no variant ${JSON.stringify(exposures(offDefault.seen.events)[0].event_properties.metadata)}`,
  )
  console.log('  flag off (empty answer): no Express checkout button, no Express Checkout Clicked, no $exposure')
  console.log(`  flag off events: ${[...new Set(off.seen.events.map((event) => event.event_type))].join(', ')}`)
  console.log(`  Amplitude hosts answered locally: ${[...new Set([...on.seen.hosts, ...offDefault.seen.hosts, ...off.seen.hosts])].sort().join(', ')}; 0 escaped`)
  console.log('  with no key: one "Amplitude is off" warning, no Amplitude requests, standard checkout works')
} catch (error) {
  console.error(`check:local failed: ${error.message}`)
  process.exitCode = 1
} finally {
  await browser?.close()
  stop(server)
}
