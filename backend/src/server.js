import { loadConfig } from './config.js'
import { buildApp } from './app.js'
import { createStore } from './store.js'
import { createGroqClient } from './groq.js'

const HOST = '127.0.0.1'

const config = loadConfig()
const store = createStore({ dbPath: config.dbPath })
const resetCount = store.resetStaleProcessing()
const groq = createGroqClient({ model: config.groqLlmModel })
const app = buildApp({
  config,
  store,
  groq,
  logger: { level: 'info' },
})

try {
  await app.listen({ port: config.port, host: HOST })
  if (resetCount > 0) {
    app.log.warn(
      { resetStaleProcessing: resetCount },
      'marked stale processing notes as failed',
    )
  }
  app.log.info({ host: HOST, port: config.port }, 'brain-dump backend ready')
} catch (err) {
  app.log.error(
    { errorCode: err.code || 'STARTUP_FAILED' },
    'failed to start brain-dump backend',
  )
  store.close()
  process.exit(1)
}
