import * as amplitude from '@amplitude/analytics-node'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { loadEnv, newRun, region, requireEnv } from '../../runner/env.mjs'

const EXAMPLE_ID = 'instrument-node'

export async function trackNodeEvent() {
  loadEnv(path.dirname(fileURLToPath(import.meta.url)))
  const apiKey = requireEnv('AMPLITUDE_API_KEY')
  const { runId, userId } = newRun(EXAMPLE_ID)
  const client = amplitude.createInstance()

  const initResult = client.init(apiKey, {
    serverZone: region() === 'eu' ? 'EU' : 'US',
    flushIntervalMillis: 1000,
    flushQueueSize: 1,
  })
  if (initResult?.promise) await initResult.promise

  client.setUserId(userId)
  const tracked = client.track('Builder Example Checked', {
    example_id: EXAMPLE_ID,
    run_id: runId,
  })
  if (tracked?.promise) await tracked.promise

  const flushed = client.flush()
  const result = flushed?.promise ? await flushed.promise : flushed
  if (result?.code && result.code !== 200) {
    throw new Error(`Amplitude flush returned ${result.code}.`)
  }

  return { runId, userId }
}

const invokedDirectly =
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href

if (invokedDirectly) {
  trackNodeEvent()
    .then(({ userId }) => {
      console.log(`Sent Builder Example Checked for ${userId}`)
    })
    .catch((error) => {
      console.error(error.message)
      process.exitCode = 1
    })
}
