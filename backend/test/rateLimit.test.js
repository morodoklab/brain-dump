import test from 'node:test'
import assert from 'node:assert/strict'
import { createRateLimiter } from '../src/app.js'

test('createRateLimiter prunes expired buckets so the map stays bounded', () => {
  const windowMs = 60 * 60 * 1000
  let now = new Date('2026-12-20T10:00:00.000Z')
  const limiter = createRateLimiter({
    limit: 2,
    windowMs,
    getNow: () => now,
  })

  for (let i = 0; i < 50; i += 1) {
    assert.equal(limiter.allow(`10.0.0.${i}`), true)
  }
  assert.equal(limiter.bucketCount(), 50)

  now = new Date(now.getTime() + windowMs)
  assert.equal(limiter.allow('10.0.0.99'), true)
  assert.equal(limiter.bucketCount(), 1)

  assert.equal(limiter.allow('10.0.0.99'), true)
  assert.equal(limiter.allow('10.0.0.99'), false)
  assert.equal(limiter.bucketCount(), 1)
})
