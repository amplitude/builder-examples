import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertIngested } from '../../runner/assert-ingested.mjs'
import { clickTrackedPage } from '../../runner/browser-check.mjs'
import { loadEnv, newRun, requireEnv } from '../../runner/env.mjs'

const exampleDir = path.dirname(fileURLToPath(import.meta.url))
loadEnv(exampleDir)
requireEnv('BUILDER_EXAMPLES_AMPLITUDE_API_KEY')
requireEnv('BUILDER_EXAMPLES_AMPLITUDE_SECRET_KEY')

const { runId, userId } = newRun('signup-funnel')

try {
  await clickTrackedPage({
    exampleDir,
    port: 4175,
    userId,
    runId,
    buttonName: 'Complete signup',
  })
} catch (error) {
  console.error(error.message)
  process.exit(1)
}

await assertIngested({
  userId,
  inOrder: true,
  events: [
    { eventType: 'Signup Started', exampleId: 'signup-funnel', runId },
    { eventType: 'Signup Completed', exampleId: 'signup-funnel', runId },
  ],
  timeoutMs: 180000,
})
console.log(`Ingested Signup Started then Signup Completed for ${userId}`)
