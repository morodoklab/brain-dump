import test from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app.js'

test('GET /health returns ok', async () => {
  const app = buildApp({ config: { port: 0 } })
  try {
    const res = await app.inject({ method: 'GET', url: '/health' })
    assert.equal(res.statusCode, 200)
    assert.deepEqual(res.json(), { ok: true })
  } finally {
    await app.close()
  }
})
