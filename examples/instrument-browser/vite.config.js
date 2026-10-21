import { defineConfig, loadEnv } from 'vite'

// Only the public API key is injected into the page. The secret key stays in
// the verify process.
export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '')
  const pick = (name) => process.env[name] || fileEnv[name] || ''
  return {
    define: {
      __AMPLITUDE_API_KEY__: JSON.stringify(pick('BUILDER_EXAMPLES_AMPLITUDE_API_KEY')),
      __AMPLITUDE_USER_ID__: JSON.stringify(pick('AMPLITUDE_USER_ID')),
      __AMPLITUDE_RUN_ID__: JSON.stringify(pick('AMPLITUDE_RUN_ID')),
      __AMPLITUDE_REGION__: JSON.stringify(pick('BUILDER_EXAMPLES_AMPLITUDE_REGION') || 'us'),
    },
    server: {
      host: '127.0.0.1',
      port: 4173,
      strictPort: true,
    },
  }
})
