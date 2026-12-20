import { loadConfig } from './config.js'
import { buildApp } from './app.js'

const config = loadConfig()
const app = buildApp({ config })

try {
  await app.listen({ port: config.port, host: '127.0.0.1' })
  console.log(`brain-dump backend listening on 127.0.0.1:${config.port}`)
} catch (err) {
  console.error(err)
  process.exit(1)
}
