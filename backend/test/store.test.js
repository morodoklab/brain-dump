import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { createStore } from '../src/store.js'

function withTempStore(t, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'brain-dump-store-'))
  const dbPath = join(dir, 'nested', 'brain-dump.db')
  const store = createStore({ dbPath })
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return fn({ store, dbPath, dir })
}

test('createStore creates the notes schema and WAL mode', (t) => {
  withTempStore(t, ({ dbPath }) => {
    const db = new Database(dbPath, { readonly: true })
    try {
      const columns = db.prepare('PRAGMA table_info(notes)').all()
      const names = columns.map((column) => column.name)
      assert.deepEqual(names, [
        'id',
        'client_note_id',
        'recorded_at',
        'created_at',
        'title',
        'summary',
        'transcript',
        'language',
        'status',
      ])
      const clientId = columns.find((column) => column.name === 'client_note_id')
      assert.equal(clientId.notnull, 1)
      const journal = db.prepare('PRAGMA journal_mode').get()
      assert.equal(journal.journal_mode, 'wal')
    } finally {
      db.close()
    }
  })
})

test('insertProcessing creates a processing row and enforces unique client_note_id', (t) => {
  withTempStore(t, ({ store }) => {
    const inserted = store.insertProcessing({
      id: 'server-uuid-1',
      clientNoteId: 'note-1700000000000-ab12',
      recordedAt: '2026-12-20T09:59:00.000Z',
      createdAt: '2026-12-20T10:00:00.000Z',
    })

    assert.deepEqual(inserted, {
      id: 'server-uuid-1',
      clientNoteId: 'note-1700000000000-ab12',
      recordedAt: '2026-12-20T09:59:00.000Z',
      createdAt: '2026-12-20T10:00:00.000Z',
      title: null,
      summary: null,
      transcript: null,
      language: null,
      status: 'processing',
    })

    assert.deepEqual(store.findByClientNoteId('note-1700000000000-ab12'), inserted)
    assert.equal(store.findByClientNoteId('note-1700000000000-ffff'), null)

    assert.throws(
      () =>
        store.insertProcessing({
          id: 'server-uuid-2',
          clientNoteId: 'note-1700000000000-ab12',
          recordedAt: '2026-12-20T09:59:00.000Z',
          createdAt: '2026-12-20T10:01:00.000Z',
        }),
      /UNIQUE constraint failed/,
    )
  })
})

test('insertProcessing generates an id and createdAt when omitted', (t) => {
  withTempStore(t, ({ store }) => {
    const note = store.insertProcessing({
      clientNoteId: 'note-1700000000000-0001',
      recordedAt: '2026-12-20T09:59:00.000Z',
    })
    assert.equal(typeof note.id, 'string')
    assert.ok(note.id.length > 0)
    assert.ok(!Number.isNaN(Date.parse(note.createdAt)))
    assert.equal(note.status, 'processing')
  })
})

test('markReady and markFailed update the row and return mapped notes', (t) => {
  withTempStore(t, ({ store }) => {
    store.insertProcessing({
      id: 'server-uuid-1',
      clientNoteId: 'note-1700000000000-ab12',
      recordedAt: '2026-12-20T09:59:00.000Z',
      createdAt: '2026-12-20T10:00:00.000Z',
    })

    const ready = store.markReady('note-1700000000000-ab12', {
      title: 'A short title',
      summary: 'First sentence. Second sentence.',
      transcript: 'The transcript.',
      language: 'en',
      createdAt: '2026-12-20T10:00:05.000Z',
    })

    assert.equal(ready.status, 'ready')
    assert.equal(ready.title, 'A short title')
    assert.equal(ready.summary, 'First sentence. Second sentence.')
    assert.equal(ready.transcript, 'The transcript.')
    assert.equal(ready.language, 'en')
    assert.equal(ready.createdAt, '2026-12-20T10:00:05.000Z')
    assert.equal(ready.clientNoteId, 'note-1700000000000-ab12')
    assert.equal(ready.recordedAt, '2026-12-20T09:59:00.000Z')
    assert.deepEqual(store.findByClientNoteId('note-1700000000000-ab12'), ready)

    store.insertProcessing({
      id: 'server-uuid-2',
      clientNoteId: 'note-1700000000000-cd34',
      recordedAt: '2026-12-20T09:59:00.000Z',
      createdAt: '2026-12-20T10:00:00.000Z',
    })
    const failed = store.markFailed('note-1700000000000-cd34')
    assert.equal(failed.status, 'failed')
    assert.equal(failed.id, 'server-uuid-2')
    assert.equal(store.findByClientNoteId('note-1700000000000-cd34').status, 'failed')
  })
})

test('restartProcessing moves a failed row back to processing and clears ready fields', (t) => {
  withTempStore(t, ({ store }) => {
    store.insertProcessing({
      id: 'server-uuid-1',
      clientNoteId: 'note-1700000000000-ab12',
      recordedAt: '2026-12-20T09:59:00.000Z',
      createdAt: '2026-12-20T10:00:00.000Z',
    })
    store.markFailed('note-1700000000000-ab12')

    const restarted = store.restartProcessing('note-1700000000000-ab12', {
      recordedAt: '2026-12-20T10:05:00.000Z',
      createdAt: '2026-12-20T10:06:00.000Z',
    })

    assert.equal(restarted.id, 'server-uuid-1')
    assert.equal(restarted.status, 'processing')
    assert.equal(restarted.recordedAt, '2026-12-20T10:05:00.000Z')
    assert.equal(restarted.createdAt, '2026-12-20T10:06:00.000Z')
    assert.equal(restarted.title, null)
    assert.equal(restarted.summary, null)
    assert.equal(restarted.transcript, null)
    assert.equal(restarted.language, null)
    assert.equal(store.restartProcessing('note-missing-0000', { recordedAt: 'x', createdAt: 'y' }), null)
  })
})

test('list returns ready notes newest first and respects limit and cap', (t) => {
  withTempStore(t, ({ store }) => {
    store.insertProcessing({
      clientNoteId: 'note-1700000000000-aaaa',
      recordedAt: '2026-12-20T09:59:00.000Z',
      createdAt: '2026-12-20T10:00:00.000Z',
    })
    store.markReady('note-1700000000000-aaaa', {
      title: 'Oldest',
      summary: 'One. Two.',
      transcript: 't',
      createdAt: '2026-12-20T10:00:00.000Z',
    })
    store.insertProcessing({
      clientNoteId: 'note-1700000000001-bbbb',
      recordedAt: '2026-12-20T09:59:00.000Z',
      createdAt: '2026-12-20T10:02:00.000Z',
    })
    store.markReady('note-1700000000001-bbbb', {
      title: 'Newest',
      summary: 'One. Two.',
      transcript: 't',
      createdAt: '2026-12-20T10:02:00.000Z',
    })
    store.insertProcessing({
      clientNoteId: 'note-1700000000002-cccc',
      recordedAt: '2026-12-20T09:59:00.000Z',
      createdAt: '2026-12-20T10:01:00.000Z',
    })
    store.markReady('note-1700000000002-cccc', {
      title: 'Middle',
      summary: 'One. Two.',
      transcript: 't',
      createdAt: '2026-12-20T10:01:00.000Z',
    })
    store.insertProcessing({
      clientNoteId: 'note-1700000000003-dddd',
      recordedAt: '2026-12-20T09:59:00.000Z',
      createdAt: '2026-12-20T10:03:00.000Z',
    })
    // Left processing on purpose.

    const all = store.list({ limit: 100 })
    assert.deepEqual(
      all.map((note) => note.title),
      ['Newest', 'Middle', 'Oldest'],
    )
    assert.ok(all.every((note) => note.status === 'ready'))

    const topTwo = store.list({ limit: 2 })
    assert.deepEqual(
      topTwo.map((note) => note.title),
      ['Newest', 'Middle'],
    )

    for (let i = 0; i < 105; i += 1) {
      const id = `note-17000000${String(i).padStart(5, '0')}-e${String(i).padStart(3, '0')}`
      const createdAt = new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString()
      store.insertProcessing({ clientNoteId: id, recordedAt: createdAt, createdAt })
      store.markReady(id, {
        title: `Note ${i}`,
        summary: 'One. Two.',
        transcript: 't',
        createdAt,
      })
    }
    const capped = store.list({ limit: 500 })
    assert.equal(capped.length, 100)
  })
})

test('resetStaleProcessing turns leftover processing rows into failed', (t) => {
  withTempStore(t, ({ store }) => {
    store.insertProcessing({
      id: 'server-uuid-1',
      clientNoteId: 'note-1700000000000-ab12',
      recordedAt: '2026-12-20T09:59:00.000Z',
      createdAt: '2026-12-20T10:00:00.000Z',
    })
    store.insertProcessing({
      id: 'server-uuid-2',
      clientNoteId: 'note-1700000000000-cd34',
      recordedAt: '2026-12-20T09:59:00.000Z',
      createdAt: '2026-12-20T10:00:00.000Z',
    })
    store.markReady('note-1700000000000-cd34', {
      title: 'Done',
      summary: 'One. Two.',
      transcript: 't',
      createdAt: '2026-12-20T10:00:05.000Z',
    })
    store.insertProcessing({
      id: 'server-uuid-3',
      clientNoteId: 'note-1700000000000-ef56',
      recordedAt: '2026-12-20T09:59:00.000Z',
      createdAt: '2026-12-20T10:00:00.000Z',
    })

    const changed = store.resetStaleProcessing()

    assert.equal(changed, 2)
    assert.equal(store.findByClientNoteId('note-1700000000000-ab12').status, 'failed')
    assert.equal(store.findByClientNoteId('note-1700000000000-cd34').status, 'ready')
    assert.equal(store.findByClientNoteId('note-1700000000000-ef56').status, 'failed')
    assert.equal(store.resetStaleProcessing(), 0)
  })
})
