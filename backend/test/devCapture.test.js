// TEMPORARY tests for the Task 3 dev capture route. Removed at the end of Task 3.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildApp } from '../src/app.js'

test('POST /dev/capture writes audio bytes when dev capture is enabled', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'brain-dump-capture-'))
  const capturePath = join(dir, 'nested', 'sample.opus')
  const app = buildApp({
    config: { port: 0, devCapture: true, devCapturePath: capturePath },
  })
  try {
    const audio = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8])
    const res = await app.inject({
      method: 'POST',
      url: '/dev/capture',
      payload: { audioBase64: audio.toString('base64') },
    })

    assert.equal(res.statusCode, 200)
    assert.deepEqual(res.json(), { bytes: audio.length })
    assert.ok(existsSync(capturePath))
    assert.deepEqual(readFileSync(capturePath), audio)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('POST /dev/capture accepts a flat fixture path', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'brain-dump-capture-'))
  const capturePath = join(dir, 'sample.opus')
  const app = buildApp({
    config: { port: 0, devCapture: true, devCapturePath: capturePath },
  })
  try {
    const audio = Buffer.from('opus-bytes')
    const res = await app.inject({
      method: 'POST',
      url: '/dev/capture',
      payload: { audioBase64: audio.toString('base64') },
    })

    assert.equal(res.statusCode, 200)
    assert.deepEqual(res.json(), { bytes: audio.length })
    assert.deepEqual(readFileSync(capturePath), audio)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('POST /dev/capture is not registered when dev capture is disabled', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'brain-dump-capture-'))
  const capturePath = join(dir, 'sample.opus')
  const app = buildApp({
    config: { port: 0, devCapture: false, devCapturePath: capturePath },
  })
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/dev/capture',
      payload: { audioBase64: Buffer.from([1, 2, 3]).toString('base64') },
    })

    assert.equal(res.statusCode, 404)
    assert.equal(existsSync(capturePath), false)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('POST /dev/capture rejects a missing audioBase64 body', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'brain-dump-capture-'))
  const capturePath = join(dir, 'sample.opus')
  const app = buildApp({
    config: { port: 0, devCapture: true, devCapturePath: capturePath },
  })
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/dev/capture',
      payload: {},
    })

    assert.equal(res.statusCode, 400)
    assert.equal(existsSync(capturePath), false)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
