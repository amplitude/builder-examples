import { region, requireEnv } from './env.mjs'

const HOSTS = {
  us: 'https://amplitude.com',
  eu: 'https://analytics.eu.amplitude.com',
}

function authHeader() {
  const apiKey = requireEnv('BUILDER_EXAMPLES_AMPLITUDE_API_KEY')
  const secretKey = requireEnv('BUILDER_EXAMPLES_AMPLITUDE_SECRET_KEY')
  return `Basic ${Buffer.from(`${apiKey}:${secretKey}`).toString('base64')}`
}

async function getJson(pathnameAndQuery) {
  const response = await fetch(`${HOSTS[region()]}${pathnameAndQuery}`, {
    headers: { Authorization: authHeader() },
  })
  if (response.status === 401 || response.status === 403) {
    throw new Error(
      `Amplitude rejected BUILDER_EXAMPLES_AMPLITUDE_API_KEY or BUILDER_EXAMPLES_AMPLITUDE_SECRET_KEY (${response.status}).`,
    )
  }
  if (!response.ok) {
    throw new Error(`Amplitude ${pathnameAndQuery.split('?')[0]} returned ${response.status}.`)
  }
  return response.json()
}

function eventMatches(event, expected) {
  if (event.event_type !== expected.eventType) return false
  if (!expected.exampleId && !expected.runId) return true
  const properties = event.event_properties ?? {}
  if (expected.exampleId && properties.example_id !== expected.exampleId) return false
  if (expected.runId && properties.run_id !== expected.runId) return false
  return true
}

// Polls User Search, then User Activity, until every expected event is present.
export async function assertIngested({ userId, events, timeoutMs = 150000 }) {
  const deadline = Date.now() + timeoutMs
  let saw = []

  while (Date.now() < deadline) {
    const search = await getJson(`/api/2/usersearch?user=${encodeURIComponent(userId)}`)
    const match = (search.matches ?? []).find((entry) => entry.user_id === userId)
    if (match?.amplitude_id != null) {
      const activity = await getJson(
        `/api/2/useractivity?user=${encodeURIComponent(match.amplitude_id)}&limit=200`,
      )
      const found = activity.events ?? []
      saw = [...new Set(found.map((event) => event.event_type))]
      const missing = events.filter(
        (expected) => !found.some((event) => eventMatches(event, expected)),
      )
      if (missing.length === 0) return
    }
    await new Promise((resolve) => setTimeout(resolve, 5000))
  }

  const wanted = events.map((event) => event.eventType).join(', ')
  const seen = saw.length > 0 ? saw.join(', ') : 'no events yet'
  throw new Error(
    `Timed out waiting for [${wanted}] on user ${userId}. Saw: ${seen}.`,
  )
}
