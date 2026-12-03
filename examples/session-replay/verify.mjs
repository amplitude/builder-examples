import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertIngested } from '../../runner/assert-ingested.mjs'
import { clickTrackedPage } from '../../runner/browser-check.mjs'
import { loadEnv, newRun, requireEnv } from '../../runner/env.mjs'

const exampleDir = path.dirname(fileURLToPath(import.meta.url))
loadEnv(exampleDir)
requireEnv('BUILDER_EXAMPLES_AMPLITUDE_API_KEY')
requireEnv('BUILDER_EXAMPLES_AMPLITUDE_SECRET_KEY')

const { runId, userId } = newRun('session-replay')

try {
  await clickTrackedPage({
    exampleDir,
    port: 4174,
    userId,
    runId,
    buttonName: 'Track event',
  })
} catch (error) {
  console.error(error.message)
  process.exit(1)
}

await assertIngested({
  userId,
  events: [
    {
      eventType: 'Builder Example Checked',
      exampleId: 'session-replay',
      runId,
      property: '[Amplitude] Session Replay ID',
    },
  ],
  timeoutMs: 180000,
})
console.log(`Ingested Builder Example Checked with a Session Replay ID for ${userId}`)
