// No-account check: all Amplitude requests are answered locally before they can leave.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { chromium } from 'playwright'

const exampleDir = path.dirname(fileURLToPath(import.meta.url))
const port = 3220
const origin = `http://127.0.0.1:${port}`
const viteBin = path.join(exampleDir, 'node_modules/vite/bin/vite.js')
const isAmplitude = (hostname) => hostname === 'amplitude.com' || hostname.endsWith('.amplitude.com')
const pageViews = (events, pathname) => events.filter((event) => event.event_type === '[Amplitude] Page Viewed' && event.event_properties?.['[Amplitude] Page Path'] === pathname)

function readEvents(request) {
  const buffer = request.postDataBuffer()
  if (!buffer) return []
  const text = (request.headers()['content-encoding'] ?? '').includes('gzip') ? gunzipSync(buffer).toString() : buffer.toString()
  try { return JSON.parse(text).events ?? [] } catch { return [] }
}

execFileSync(process.execPath, ['node_modules/playwright/cli.js', 'install', 'chromium'], { cwd: exampleDir, stdio: 'inherit' })
const browser = await chromium.launch({ headless: true })

async function check(withKey) {
  // An explicit empty value overrides any real Vite key in local env files.
  const env = { ...process.env, VITE_AMPLITUDE_API_KEY: withKey ? 'check-local-placeholder-key' : '', VITE_AMPLITUDE_REGION: 'us' }
  execFileSync('npm', ['run', 'build'], { cwd: exampleDir, env, stdio: 'inherit' })
  const server = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: exampleDir, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let serverLog = ''
  const capture = (chunk) => { serverLog = `${serverLog}${chunk}`.slice(-2000) }
  server.stdout.on('data', capture)
  server.stderr.on('data', capture)
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const events = []
  const requests = []
  const fulfilled = new Set()
  const unexpected = []
  const warnings = []
  try {
    const deadline = Date.now() + 30000
    while (true) {
      if (server.exitCode != null) throw new Error(`vite preview exited: ${serverLog}`)
      try { if ((await fetch(origin)).ok) break } catch {}
      if (Date.now() > deadline) throw new Error(`vite preview did not start: ${serverLog}`)
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
    context.on('request', (request) => { if (isAmplitude(new URL(request.url()).hostname)) requests.push(request) })
    await context.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === origin) return route.continue()
      if (!isAmplitude(url.hostname)) {
        unexpected.push(url.hostname)
        return route.abort()
      }
      let body = '{}'
      if (request.method() === 'POST' && url.pathname.startsWith('/2/httpapi')) {
        const batch = readEvents(request)
        events.push(...batch)
        body = JSON.stringify({ code: 200, events_ingested: batch.length, payload_size_bytes: request.postDataBuffer()?.length ?? 0, server_upload_time: Date.now() })
      }
      fulfilled.add(request)
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body })
    })
    const page = await context.newPage()
    page.on('console', (message) => { if (message.type() === 'warning' && message.text().startsWith('Amplitude is off:')) warnings.push(message.text()) })
    await page.goto(origin)
    if (withKey) {
      await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'React web analytics')
      const until = Date.now() + 20000
      while (!pageViews(events, '/').length && Date.now() < until) await page.waitForTimeout(100)
      assert.equal(pageViews(events, '/').length, 1, 'home page view uploaded')
    }
    await page.getByRole('link', { name: 'Open the campaign link' }).click()
    await page.waitForURL('**/landing**')
    assert.equal(new URL(page.url()).searchParams.get('utm_source'), 'newsletter')
    if (withKey) {
      const until = Date.now() + 20000
      while (!pageViews(events, '/landing').length && Date.now() < until) await page.waitForTimeout(100)
      assert.equal(pageViews(events, '/landing').length, 1, 'landing page view uploaded')
      const campaign = pageViews(events, '/landing')[0].event_properties
      for (const [name, value] of Object.entries({ utm_source: 'newsletter', utm_medium: 'email', utm_campaign: 'launch' })) assert.equal(campaign[name], value)
      await page.getByRole('link', { name: 'Change the sort order' }).click()
      await page.waitForURL('**sort=recent')
      // Longer than the SDK flush interval: query changes must not queue another view.
      await page.waitForTimeout(2000)
      assert.equal(pageViews(events, '/landing').length, 1, 'query-only changes do not add page views')
      assert.ok(events.some((event) => event.event_type === 'session_start'), 'session start')
      assert.equal(new Set(events.map((event) => event.device_id)).size, 1, 'one device id')
      assert.ok(events.every((event) => typeof event.device_id === 'string' && event.device_id.length >= 5))
      assert.equal(new Set(events.map((event) => event.session_id)).size, 1, 'one session id')
      assert.ok(events.every((event) => event.session_id > 0), 'positive session id')
      assert.ok(events.every((event) => !event.user_id), 'anonymous app never sets a user id')
      console.log(`  ${events.length} events: ${[...new Set(events.map((event) => event.event_type))].join(', ')}`)
      console.log('  page views for / and /landing, session_start, campaign UTMs, one device_id and positive session_id')
      console.log('  query-only navigation adds 0 page views')
    } else {
      await page.getByRole('link', { name: 'Back home' }).click()
      await page.goto(`${origin}/go?utm_source=newsletter&noncampaign=discard#discard`)
      await page.waitForURL('**/landing**')
      const redirected = new URL(page.url())
      assert.equal(redirected.searchParams.get('utm_source'), 'newsletter')
      assert.equal(redirected.searchParams.has('noncampaign'), false, 'unrelated query is dropped')
      assert.equal(redirected.hash, '', 'hash is dropped')
      await page.waitForTimeout(1500)
      assert.equal(warnings.length, 2, 'one missing-key warning per page load')
      assert.equal(requests.length, 0, 'no requests without a key')
      console.log('  no key: app navigates, one warning per load, 0 Amplitude requests; redirect drops unrelated query and hash')
    }
    await context.close()
    assert.deepEqual(unexpected, [], 'no unexpected external hosts')
    assert.equal(requests.filter((request) => !fulfilled.has(request)).length, 0, 'every Amplitude request answered locally')
    console.log(`  ${fulfilled.size} *.amplitude.com requests answered locally, 0 escaped`)
  } finally {
    await context.close()
    const exited = new Promise((resolve) => server.once('exit', resolve))
    if (server.exitCode == null) { server.kill('SIGTERM'); await exited }
  }
}

try {
  await check(true)
  await check(false)
  console.log('check:local passed')
} finally {
  await browser.close()
}
