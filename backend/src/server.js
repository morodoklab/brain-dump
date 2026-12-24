import { pathToFileURL } from 'node:url'
import { loadConfig } from './config.js'
import { buildApp } from './app.js'
import { createStore } from './store.js'
import { createGroqClient } from './groq.js'
import { recoverTempAudio } from './startup.js'

const HOST = '127.0.0.1'

export async function startServer({ config = loadConfig(), logger } = {}) {
  const store = createStore({ dbPath: config.dbPath })
  const resetCount = store.resetStaleProcessing()
  const recoveredCount = recoverTempAudio({ dataDir: config.dataDir })
  const groq = createGroqClient({ model: config.groqLlmModel })
  const app = buildApp({
    config,
    store,
    groq,
    logger: logger ?? { level: 'info' },
  })

  try {
    await app.listen({ port: config.port, host: HOST })
  } catch (err) {
    app.log.error(
      { errorCode: err.code || 'STARTUP_FAILED' },
      'failed to start brain-dump backend',
    )
    store.close()
    throw err
  }

  if (resetCount > 0) {
    app.log.warn(
      { resetStaleProcessing: resetCount },
      'marked stale processing notes as failed',
    )
  }
  if (recoveredCount > 0) {
    app.log.warn(
      { recoveredTempAudio: recoveredCount },
      'moved leftover temp audio to failed',
    )
  }
  app.log.info({ host: HOST, port: config.port }, 'brain-dump backend ready')
  return { app, store, config }
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href

if (isMain) {
  try {
    await startServer()
  } catch {
    process.exit(1)
  }
}
