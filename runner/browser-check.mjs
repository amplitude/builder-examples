import { execFileSync, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'

export async function clickTrackedPage({ exampleDir, port, userId, runId, buttonName }) {
  execFileSync(process.execPath, ['node_modules/playwright/cli.js', 'install', 'chromium'], {
    cwd: exampleDir,
    stdio: 'inherit',
  })

  const viteBin = path.join(exampleDir, 'node_modules', 'vite', 'bin', 'vite.js')
  const server = spawn(
    process.execPath,
    [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    {
      cwd: exampleDir,
      env: {
        ...process.env,
        EXAMPLE_PORT: String(port),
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
  const stopServer = () => {
    if (!server.killed) server.kill('SIGTERM')
  }

  try {
    const deadline = Date.now() + 30000
    while (Date.now() < deadline) {
      if (server.exitCode != null) {
        throw new Error(`Vite exited before it was ready (${server.exitCode}). ${serverLog.trim()}`)
      }
      try {
        const response = await fetch(`http://127.0.0.1:${port}`)
        if (response.ok) break
      } catch {
        // The server is not accepting connections yet.
      }
      if (Date.now() + 250 >= deadline) {
        throw new Error(`Vite did not start. ${serverLog.trim()}`)
      }
      await new Promise((resolve) => setTimeout(resolve, 250))
    }

    const { chromium } = createRequire(path.join(exampleDir, 'package.json'))('playwright')
    const browser = await chromium.launch({ headless: true })
    try {
      const page = await browser.newPage()
      const pageLog = []
      page.on('console', (message) => pageLog.push(`${message.type()}: ${message.text()}`))
      page.on('pageerror', (error) => pageLog.push(`pageerror: ${error.message}`))
      await page.goto(`http://127.0.0.1:${port}`)
      await page.getByRole('button', { name: buttonName }).click()
      try {
        await page.waitForFunction(
          () => document.querySelector('#status')?.textContent?.trim(),
          undefined,
          { timeout: 20000 },
        )
      } catch {
        throw new Error(
          `Page never reported a status after clicking ${buttonName}. Browser log:\n${pageLog.join('\n') || '(empty)'}`,
        )
      }
      const status = (await page.locator('#status').textContent())?.trim()
      if (status !== 'Tracked') {
        throw new Error(`Page reported "${status}" after clicking ${buttonName}.`)
      }
    } finally {
      await browser.close()
    }
  } finally {
    stopServer()
  }
}
