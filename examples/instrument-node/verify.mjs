import { assertIngested } from '../../runner/assert-ingested.mjs'
import { trackNodeEvent } from './track.mjs'

const { runId, userId } = await trackNodeEvent()
await assertIngested({
  userId,
  events: [
    {
      eventType: 'Builder Example Checked',
      exampleId: 'instrument-node',
      runId,
    },
  ],
})
console.log(`Ingested Builder Example Checked for ${userId}`)
