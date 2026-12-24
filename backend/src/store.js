import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'

const CREATE_SCHEMA = `
CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  client_note_id TEXT NOT NULL UNIQUE,
  recorded_at TEXT NOT NULL,
  created_at TEXT,
  title TEXT,
  summary TEXT,
  transcript TEXT,
  language TEXT,
  status TEXT NOT NULL
)
`

const MAX_LIST_LIMIT = 100

function mapRow(row) {
  if (!row) {
    return null
  }
  return {
    id: row.id,
    clientNoteId: row.client_note_id,
    recordedAt: row.recorded_at,
    createdAt: row.created_at,
    title: row.title,
    summary: row.summary,
    transcript: row.transcript,
    language: row.language,
    status: row.status,
  }
}

function normalizeLimit(limit) {
  const value = Number(limit)
  if (!Number.isFinite(value)) {
    return MAX_LIST_LIMIT
  }
  const truncated = Math.trunc(value)
  if (truncated < 1) {
    return 1
  }
  return Math.min(truncated, MAX_LIST_LIMIT)
}

export function createStore({ dbPath }) {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true })
  }

  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.exec(CREATE_SCHEMA)

  const stmts = {
    insert: db.prepare(`
      INSERT INTO notes (id, client_note_id, recorded_at, created_at, status)
      VALUES (@id, @clientNoteId, @recordedAt, @createdAt, 'processing')
    `),
    findByClientNoteId: db.prepare(
      'SELECT * FROM notes WHERE client_note_id = ?',
    ),
    restartProcessing: db.prepare(`
      UPDATE notes
      SET status = 'processing',
          recorded_at = @recordedAt,
          created_at = @createdAt,
          title = NULL,
          summary = NULL,
          transcript = NULL,
          language = NULL
      WHERE client_note_id = @clientNoteId AND status != 'ready'
    `),
    markReady: db.prepare(`
      UPDATE notes
      SET status = 'ready',
          title = @title,
          summary = @summary,
          transcript = @transcript,
          language = @language,
          created_at = @createdAt
      WHERE client_note_id = @clientNoteId
    `),
    markFailed: db.prepare(`
      UPDATE notes
      SET status = 'failed'
      WHERE client_note_id = ?
    `),
    resetStaleProcessing: db.prepare(`
      UPDATE notes
      SET status = 'failed'
      WHERE status = 'processing'
    `),
  }

  function findByClientNoteId(clientNoteId) {
    return mapRow(stmts.findByClientNoteId.get(clientNoteId))
  }

  function insertProcessing({
    id = randomUUID(),
    clientNoteId,
    recordedAt,
    createdAt = new Date().toISOString(),
  }) {
    stmts.insert.run({ id, clientNoteId, recordedAt, createdAt })
    return findByClientNoteId(clientNoteId)
  }

  function restartProcessing(
    clientNoteId,
    { recordedAt, createdAt = new Date().toISOString() },
  ) {
    const info = stmts.restartProcessing.run({
      clientNoteId,
      recordedAt,
      createdAt,
    })
    if (info.changes === 0) {
      return null
    }
    return findByClientNoteId(clientNoteId)
  }

  function markReady(
    clientNoteId,
    { title, summary, transcript, language = 'en', createdAt = new Date().toISOString() },
  ) {
    stmts.markReady.run({
      clientNoteId,
      title,
      summary,
      transcript,
      language,
      createdAt,
    })
    return findByClientNoteId(clientNoteId)
  }

  function markFailed(clientNoteId) {
    stmts.markFailed.run(clientNoteId)
    return findByClientNoteId(clientNoteId)
  }

  function list({ limit = MAX_LIST_LIMIT, status = 'ready' } = {}) {
    const safeLimit = normalizeLimit(limit)
    if (status === undefined || status === null) {
      const rows = db
        .prepare(
          'SELECT * FROM notes ORDER BY created_at DESC, rowid DESC LIMIT ?',
        )
        .all(safeLimit)
      return rows.map(mapRow)
    }
    const rows = db
      .prepare(
        'SELECT * FROM notes WHERE status = ? ORDER BY created_at DESC, rowid DESC LIMIT ?',
      )
      .all(status, safeLimit)
    return rows.map(mapRow)
  }

  function resetStaleProcessing() {
    return stmts.resetStaleProcessing.run().changes
  }

  function close() {
    db.close()
  }

  return {
    insertProcessing,
    findByClientNoteId,
    restartProcessing,
    markReady,
    markFailed,
    list,
    resetStaleProcessing,
    close,
  }
}
