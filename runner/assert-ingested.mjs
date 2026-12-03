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

function eventProperties(event) {
  return event.event_properties ?? {}
}

function eventMatches(event, expected) {
  if (event.event_type !== expected.eventType) return false
  const properties = eventProperties(event)
  if (expected.exampleId && properties.example_id !== expected.exampleId) return false
  if (expected.runId && properties.run_id !== expected.runId) return false
  if (expected.property && (properties[expected.property] == null || properties[expected.property] === '')) {
    return false
  }
  return true
}

function eventTime(event) {
  const raw = String(event.event_time ?? '')
  const normalized = raw.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1')
  if (!normalized) return 0
  const parsed = Date.parse(normalized.endsWith('Z') ? normalized : `${normalized}Z`)
  return Number.isNaN(parsed) ? 0 : parsed
}

function eventsAreInOrder(found, expected) {
  let previous = 0
  const used = new Set()
  for (const want of expected) {
    const index = found.findIndex((event, eventIndex) => !used.has(eventIndex) && eventMatches(event, want))
    if (index === -1) return false
    used.add(index)
    const time = eventTime(found[index])
    if (time <= 0 || time < previous) return false
    previous = time
  }
  return true
}

// Polls User Search, then User Activity, until every expected event is present.
export async function assertIngested({ userId, events, timeoutMs = 150000, inOrder = false }) {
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
      if (missing.length === 0) {
        if (inOrder && !eventsAreInOrder(found, events)) {
          throw new Error(`Events arrived out of order for user ${userId}: ${events.map((event) => event.eventType).join(' then ')}.`)
        }
        return
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 5000))
  }

  const wanted = events
    .map((event) => (event.property ? `${event.eventType} with ${event.property}` : event.eventType))
    .join(', ')
  const seen = saw.length > 0 ? saw.join(', ') : 'no events yet'
  throw new Error(
    `Timed out waiting for [${wanted}] on user ${userId}. Saw: ${seen}.`,
  )
}
