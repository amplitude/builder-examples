import { execFileSync, spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { assertIngested } from '../../runner/assert-ingested.mjs'
import { loadEnv, newRun, requireEnv } from '../../runner/env.mjs'

const exampleDir = path.dirname(fileURLToPath(import.meta.url))
loadEnv(exampleDir)
requireEnv('BUILDER_EXAMPLES_AMPLITUDE_API_KEY')
requireEnv('BUILDER_EXAMPLES_AMPLITUDE_SECRET_KEY')

const { runId, userId } = newRun('instrument-browser')

execFileSync(process.execPath, ['node_modules/playwright/cli.js', 'install', 'chromium'], {
  cwd: exampleDir,
  stdio: 'inherit',
})

const viteBin = path.join(exampleDir, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(
  process.execPath,
  [viteBin, '--host', '127.0.0.1', '--port', '4173', '--strictPort'],
  {
    cwd: exampleDir,
    env: {
      ...process.env,
      AMPLITUDE_USER_ID: userId,
      AMPLITUDE_RUN_ID: runId,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
)

let serverLog = ''
const capture = (chunk) => {
  serverLog = `${serverLog}${chunk.toString()}`.slice(-2000)
}
server.stdout.on('data', capture)
server.stderr.on('data', capture)
function stopServer() {
  if (!server.killed) server.kill('SIGTERM')
}

try {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    if (server.exitCode != null) {
      throw new Error(`Vite exited before it was ready (${server.exitCode}). ${serverLog.trim()}`)
    }
    try {
      const response = await fetch('http://127.0.0.1:4173')
      if (response.ok) break
    } catch {
      // The server is not accepting connections yet.
    }
    if (Date.now() + 250 >= deadline) {
      throw new Error(`Vite did not start. ${serverLog.trim()}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    const pageLog = []
    page.on('console', (message) => pageLog.push(`${message.type()}: ${message.text()}`))
    page.on('pageerror', (error) => pageLog.push(`pageerror: ${error.message}`))
    await page.goto('http://127.0.0.1:4173')
    await page.getByRole('button', { name: 'Track event' }).click()
    try {
      await page.waitForFunction(
        () => document.querySelector('#status')?.textContent?.trim(),
        undefined,
        { timeout: 20000 },
      )
    } catch {
      throw new Error(
        `Page never reported a status after clicking Track event. Browser log:\n${pageLog.join('\n') || '(empty)'}`,
      )
    }
    const status = (await page.locator('#status').textContent())?.trim()
    if (status !== 'Tracked') {
      throw new Error(`Page reported "${status}" after clicking Track event.`)
    }
  } finally {
    await browser.close()
  }
} catch (error) {
  stopServer()
  console.error(error.message)
  process.exit(1)
}

stopServer()

await assertIngested({
  userId,
  events: [
    { eventType: '[Amplitude] Page Viewed' },
    {
      eventType: 'Builder Example Checked',
      exampleId: 'instrument-browser',
      runId,
    },
  ],
  timeoutMs: 180000,
})
console.log(`Ingested page view and Builder Example Checked for ${userId}`)
