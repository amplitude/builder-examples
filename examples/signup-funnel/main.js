import * as amplitude from '@amplitude/analytics-browser'

const apiKey = __AMPLITUDE_API_KEY__
const region = (__AMPLITUDE_REGION__ || 'us').toLowerCase()
const runId = __AMPLITUDE_RUN_ID__ || crypto.randomUUID()
const userId = __AMPLITUDE_USER_ID__ || `builder-examples-signup-funnel-${runId}`

const status = document.querySelector('#status')
const user = document.querySelector('#user')
user.textContent = `User id: ${userId}`

async function track(eventType) {
  const tracked = amplitude.track(eventType, {
    example_id: 'signup-funnel',
    run_id: runId,
  })
  const result = tracked?.promise ? await tracked.promise : tracked
  if (result?.code !== 200) {
    throw new Error(`${eventType} was rejected (${result?.code ?? 'no response'}): ${result?.message ?? ''}`.trim())
  }
}

if (!apiKey) {
  status.textContent = 'Missing BUILDER_EXAMPLES_AMPLITUDE_API_KEY.'
} else {
  const initResult = amplitude.init(apiKey, userId, {
    serverZone: region === 'eu' ? 'EU' : 'US',
    autocapture: { pageViews: false, sessions: false, elementInteractions: false },
  })
  if (initResult?.promise) await initResult.promise

  const button = document.querySelector('#track')
  button.disabled = false
  button.addEventListener('click', async () => {
    try {
      await track('Signup Started')
      await track('Signup Completed')
      status.textContent = 'Tracked'
    } catch (error) {
      status.textContent = error.message
    }
  })
}
