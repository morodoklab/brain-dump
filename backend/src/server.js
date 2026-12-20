import { loadConfig } from './config.js'
import { buildApp } from './app.js'

const config = loadConfig()
const app = buildApp({ config })

try {
  await app.listen({ port: config.port, host: config.host })
  console.log(`brain-dump backend listening on ${config.host}:${config.port}`)
} catch (err) {
  console.error(err)
  process.exit(1)
}
