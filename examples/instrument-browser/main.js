import * as amplitude from '@amplitude/analytics-browser'

const apiKey = __AMPLITUDE_API_KEY__
const region = (__AMPLITUDE_REGION__ || 'us').toLowerCase()
const runId = __AMPLITUDE_RUN_ID__ || crypto.randomUUID()
const userId =
  __AMPLITUDE_USER_ID__ || `builder-examples-instrument-browser-${runId}`

const status = document.querySelector('#status')
const user = document.querySelector('#user')
user.textContent = `User id: ${userId}`

if (!apiKey) {
  status.textContent = 'Missing BUILDER_EXAMPLES_AMPLITUDE_API_KEY.'
} else {
  const initResult = amplitude.init(apiKey, userId, {
    serverZone: region === 'eu' ? 'EU' : 'US',
    autocapture: true,
  })
  if (initResult?.promise) await initResult.promise

  const button = document.querySelector('#track')
  button.disabled = false
  button.addEventListener('click', async () => {
    const tracked = amplitude.track('Builder Example Checked', {
      example_id: 'instrument-browser',
      run_id: runId,
    })
    const result = tracked?.promise ? await tracked.promise : tracked
    status.textContent =
      result?.code === 200
        ? 'Tracked'
        : `Failed (${result?.code ?? 'no response'}): ${result?.message ?? ''}`.trim()
  })
}
