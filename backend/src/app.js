import Fastify from 'fastify'

export function buildApp({ config } = {}) {
  const app = Fastify({ logger: false })

  app.get('/health', async () => ({ ok: true }))

  return app
}
