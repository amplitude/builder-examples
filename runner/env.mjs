import fs from 'node:fs'
import path from 'node:path'

// Fill missing variables from .env. Values already in the environment win,
// so a bot's secrets are not replaced by a file in the checkout.
export function loadEnv(exampleDir) {
  const files = [
    path.join(exampleDir, '.env'),
    path.resolve(exampleDir, '../..', '.env'),
  ]
  for (const file of files) {
    if (!fs.existsSync(file)) continue
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq === -1) continue
      const key = trimmed.slice(0, eq).trim()
      let value = trimmed.slice(eq + 1).trim()
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1)
      }
      if (process.env[key] === undefined || process.env[key] === '') {
        process.env[key] = value
      }
    }
  }
}

export function requireEnv(name) {
  const value = process.env[name]
  if (!value) {
    throw new Error(
      `Missing ${name}. Copy .env.example to .env for a local run, or set ${name} in the environment.`,
    )
  }
  return value
}

export function region() {
  const value = (process.env.BUILDER_EXAMPLES_AMPLITUDE_REGION || 'us').toLowerCase()
  if (value !== 'us' && value !== 'eu') {
    throw new Error('BUILDER_EXAMPLES_AMPLITUDE_REGION must be "us" or "eu".')
  }
  return value
}

export function newRun(exampleId) {
  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  return {
    runId,
    userId: `builder-examples-${exampleId}-${runId}`,
  }
}
