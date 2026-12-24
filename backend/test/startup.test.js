import test from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStore } from '../src/store.js'
import { recoverTempAudio } from '../src/startup.js'
import { startServer } from '../src/server.js'

test('recoverTempAudio moves leftover temp .opus files to failed', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'brain-dump-startup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const tmpDir = join(dir, 'tmp')
  mkdirSync(tmpDir, { recursive: true })
  writeFileSync(join(tmpDir, 'note-1700000000100-ab12.opus'), Buffer.from('crashed audio'))
  writeFileSync(join(tmpDir, 'note-1700000000101-cd34.opus'), Buffer.from('other audio'))
  writeFileSync(join(tmpDir, 'keep.txt'), 'not audio')

  const moved = recoverTempAudio({ dataDir: dir })

  assert.equal(moved, 2)
  const failedDir = join(dir, 'failed')
  assert.deepEqual(readdirSync(failedDir).sort(), [
    'note-1700000000100-ab12.opus',
    'note-1700000000101-cd34.opus',
  ])
  assert.deepEqual(
    readFileSync(join(failedDir, 'note-1700000000100-ab12.opus')),
    Buffer.from('crashed audio'),
  )
  assert.deepEqual(readdirSync(tmpDir), ['keep.txt'])
})

test('recoverTempAudio is a no-op when tmp does not exist', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'brain-dump-startup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  assert.equal(recoverTempAudio({ dataDir: dir }), 0)
  assert.equal(existsSync(join(dir, 'failed')), false)
})

test('startServer marks stale processing rows failed, recovers tmp audio, and logs warnings', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'brain-dump-startup-'))
  const dataDir = join(dir, 'data')
  const dbPath = join(dataDir, 'brain-dump.db')
  const clientNoteId = 'note-1700000000100-ab12'
  mkdirSync(join(dataDir, 'tmp'), { recursive: true })
  writeFileSync(
    join(dataDir, 'tmp', `${clientNoteId}.opus`),
    Buffer.from('partial audio'),
  )

  const seedStore = createStore({ dbPath })
  seedStore.insertProcessing({
    clientNoteId,
    recordedAt: '2026-12-20T09:59:00.000Z',
    createdAt: '2026-12-20T10:00:00.000Z',
  })
  seedStore.close()

  const logChunks = []
  const logger = {
    level: 'info',
    stream: {
      write(chunk) {
        logChunks.push(chunk.toString())
      },
    },
  }
  const config = {
    port: 0,
    dataDir,
    dbPath,
    groqLlmModel: 'test-chat-model',
    rateLimitPerHour: 20,
  }

  const server = await startServer({ config, logger })
  t.after(async () => {
    await server.app.close()
    server.store.close()
    rmSync(dir, { recursive: true, force: true })
  })

  const row = server.store.findByClientNoteId(clientNoteId)
  assert.equal(row.status, 'failed')
  assert.deepEqual(
    readFileSync(join(dataDir, 'failed', `${clientNoteId}.opus`)),
    Buffer.from('partial audio'),
  )
  assert.deepEqual(readdirSync(join(dataDir, 'tmp')), [])

  const logs = logChunks.join('')
  assert.ok(
    logs.includes('marked stale processing notes as failed'),
    'expected stale processing warning',
  )
  assert.ok(
    logs.includes('moved leftover temp audio to failed'),
    'expected temp audio recovery warning',
  )
})
