import Fastify from 'fastify'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// TEMPORARY: default fixture path for the Task 3 device capture route.
const defaultCapturePath = fileURLToPath(
  new URL('../test/fixtures/sample.opus', import.meta.url),
)

export function buildApp({ config } = {}) {
  const app = Fastify({ logger: false })

  app.get('/health', async () => ({ ok: true }))

  // TEMPORARY: Task 3 device capture route. Only registered when DEV_CAPTURE=1.
  // Removed at the end of Task 3.
  if (config?.devCapture === true) {
    const capturePath = config.devCapturePath || defaultCapturePath
    app.post('/dev/capture', async (request, reply) => {
      const { audioBase64 } = request.body ?? {}
      if (typeof audioBase64 !== 'string' || audioBase64.length === 0) {
        return reply.code(400).send({
          error: {
            code: 'INVALID_BODY',
            message: 'audioBase64 must be a non-empty base64 string',
          },
        })
      }
      const bytes = Buffer.from(audioBase64, 'base64')
      if (bytes.length === 0) {
        return reply.code(400).send({
          error: {
            code: 'INVALID_BODY',
            message: 'audioBase64 did not decode to any bytes',
          },
        })
      }
      await mkdir(dirname(capturePath), { recursive: true })
      await writeFile(capturePath, bytes)
      return { bytes: bytes.length }
    })
  }

  return app
}
