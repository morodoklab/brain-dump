import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_CACHED_NOTES,
  backendUrlError,
  classifyError,
  formatSyncProgress,
  isAllowedBackendUrl,
  isHttpsUrl,
  mergeNote,
  mergeNoteLists,
  parseConfig,
  parseNote,
  parseNotes,
  sortNotesNewestFirst,
  toCacheNote,
  toStoredNote,
  ERROR_MESSAGES
} from '../shared/notes.ts'

test('parseConfig accepts a JSON config with a trimmed key', () => {
  assert.deepEqual(parseConfig('{"groqApiKey":"  gsk_abc  "}'), { groqApiKey: 'gsk_abc' })
  assert.deepEqual(parseConfig({ groqApiKey: 'gsk_obj' }), { groqApiKey: 'gsk_obj' })
})

test('parseConfig returns null for missing, empty, or invalid config', () => {
  assert.equal(parseConfig(undefined), null)
  assert.equal(parseConfig(null), null)
  assert.equal(parseConfig(''), null)
  assert.equal(parseConfig('not json'), null)
  assert.equal(parseConfig('{}'), null)
  assert.equal(parseConfig('{"groqApiKey":""}'), null)
  assert.equal(parseConfig('{"groqApiKey":"   "}'), null)
  assert.equal(parseConfig('{"groqApiKey":42}'), null)
  assert.equal(parseConfig([]), null)
})

test('mergeNote replaces by clientNoteId, prepends new notes, and trims', () => {
  const a = { clientNoteId: 'a', title: 'A' }
  const b = { clientNoteId: 'b', title: 'B' }
  const c = { clientNoteId: 'c', title: 'C' }
  const list = [a, b]
  const replaced = mergeNote(list, { clientNoteId: 'b', title: 'B2' }, 100)
  assert.deepEqual(replaced.map((item) => item.title), ['B2', 'A'])
  assert.deepEqual(list.map((item) => item.title), ['A', 'B'])

  const prepended = mergeNote(list, c, 100)
  assert.deepEqual(prepended.map((item) => item.clientNoteId), ['c', 'a', 'b'])

  assert.deepEqual(mergeNote(list, c, 2).map((item) => item.clientNoteId), ['c', 'a'])
  assert.deepEqual(mergeNote(list, c, 0), [])
})

test('mergeNoteLists keeps the newest 50 when given 60 remote notes', () => {
  const remote = []
  for (let index = 0; index < 60; index += 1) {
    remote.push({
      clientNoteId: 'remote-' + index,
      recordedAt: new Date(
        Date.UTC(2026, 11, 20, 12, 0, 0) - index * 60000
      ).toISOString(),
      title: 'Remote ' + index,
      summary: ''
    })
  }
  const merged = mergeNoteLists([], remote, MAX_CACHED_NOTES)
  assert.equal(merged.length, MAX_CACHED_NOTES)
  assert.equal(merged[0].clientNoteId, 'remote-0')
  assert.equal(merged[49].clientNoteId, 'remote-49')
  assert.equal(
    merged.some((item) => item.clientNoteId === 'remote-59'),
    false
  )
  assert.deepEqual(
    merged.map((item) => item.clientNoteId),
    remote.slice(0, MAX_CACHED_NOTES).map((item) => item.clientNoteId)
  )
})

test('mergeNoteLists dedupes by clientNoteId and prefers remote notes', () => {
  const local = [
    {
      clientNoteId: 'dup',
      recordedAt: '2026-12-20T12:00:00.000Z',
      title: 'Local dup',
      summary: ''
    },
    {
      clientNoteId: 'local-only',
      recordedAt: '2026-12-20T11:00:00.000Z',
      title: 'Local only',
      summary: ''
    }
  ]
  const remote = [
    {
      clientNoteId: 'dup',
      recordedAt: '2026-12-20T12:00:00.000Z',
      title: 'Remote dup',
      summary: ''
    },
    {
      clientNoteId: 'remote-only',
      recordedAt: '2026-12-20T13:00:00.000Z',
      title: 'Remote only',
      summary: ''
    }
  ]
  const merged = mergeNoteLists(local, remote, 50)
  assert.deepEqual(
    merged.map((item) => item.clientNoteId),
    ['remote-only', 'dup', 'local-only']
  )
  assert.equal(merged[1].title, 'Remote dup')
})

test('classifyError maps status and code to config, retryable, and permanent', () => {
  const missing = classifyError(428, 'GROQ_KEY_MISSING')
  assert.equal(missing.kind, 'config')
  assert.equal(missing.code, 'GROQ_KEY_MISSING')
  assert.equal(missing.message, ERROR_MESSAGES.configMissing)

  const invalid = classifyError(401, 'GROQ_KEY_INVALID')
  assert.equal(invalid.kind, 'config')
  assert.equal(invalid.message, ERROR_MESSAGES.configInvalid)

  const limited = classifyError(429, 'RATE_LIMITED')
  assert.equal(limited.kind, 'retryable')
  assert.equal(limited.message, ERROR_MESSAGES.rateLimited)

  const network = classifyError(null, null)
  assert.equal(network.kind, 'retryable')
  assert.equal(network.message, ERROR_MESSAGES.retryable)

  const timeout = classifyError(408)
  assert.equal(timeout.kind, 'retryable')

  const server = classifyError(502, 'GROQ_FAILED')
  assert.equal(server.kind, 'retryable')
  assert.equal(server.code, 'GROQ_FAILED')

  const badBody = classifyError(400, 'INVALID_BODY')
  assert.equal(badBody.kind, 'permanent')

  const tooLarge = classifyError(413)
  assert.equal(tooLarge.kind, 'permanent')
  assert.equal(tooLarge.message, ERROR_MESSAGES.tooLarge)

  const undecodable = classifyError(422, 'UNDECODABLE_AUDIO')
  assert.equal(undecodable.kind, 'permanent')
})

test('isAllowedBackendUrl allows https always and http only in dev builds', () => {
  assert.equal(isAllowedBackendUrl('https://brain.example.com', false), true)
  assert.equal(isAllowedBackendUrl('https://brain.example.com/notes', true), true)
  assert.equal(isAllowedBackendUrl('http://brain.example.com', false), false)
  assert.equal(isAllowedBackendUrl('http://localhost:3000', false), false)
  assert.equal(isAllowedBackendUrl('http://localhost:3000', true), true)
  assert.equal(isAllowedBackendUrl('http://192.168.0.100:3000', true), true)
  assert.equal(isAllowedBackendUrl('http://192.168.0.100:3000', false), false)
  assert.equal(isAllowedBackendUrl('ftp://brain.example.com', true), false)
  assert.equal(isAllowedBackendUrl('https://', true), false)
  assert.equal(isAllowedBackendUrl('http://', true), false)
  assert.equal(isAllowedBackendUrl('', true), false)
})

test('backendUrlError is a config error telling the user to check the build', () => {
  const error = backendUrlError()
  assert.equal(error.kind, 'config')
  assert.equal(error.code, 'INSECURE_BACKEND_URL')
  assert.equal(error.message, ERROR_MESSAGES.backendUrl)
  assert.match(error.message, /HTTPS/)
})

test('formatSyncProgress builds queue and chunk banners', () => {
  assert.equal(formatSyncProgress(1, 3, 'reading', 0, 0), 'Sending 1 of 3')
  assert.equal(
    formatSyncProgress(1, 3, 'sending', 12, 55),
    'Sending 1 of 3, chunk 12/55'
  )
  assert.equal(
    formatSyncProgress(2, 3, 'transcribing', 55, 55),
    'Sending 2 of 3, transcribing...'
  )
})

test('isHttpsUrl requires https and allows localhost only in dev mode', () => {
  assert.equal(isHttpsUrl('https://brain.example.com'), true)
  assert.equal(isHttpsUrl('https://brain.example.com:8443/notes'), true)
  assert.equal(isHttpsUrl('http://brain.example.com'), false)
  assert.equal(isHttpsUrl('http://localhost:3000'), false)
  assert.equal(isHttpsUrl('http://localhost:3000', true), true)
  assert.equal(isHttpsUrl('http://127.0.0.1:3000', true), true)
  assert.equal(isHttpsUrl('http://192.168.0.100:3000', true), false)
  assert.equal(isHttpsUrl('https://'), false)
  assert.equal(isHttpsUrl('ftp://example.com'), false)
  assert.equal(isHttpsUrl(''), false)
})

test('parseNote and parseNotes validate and preserve note fields', () => {
  const note = parseNote({
    id: 'n1',
    clientNoteId: 'c1',
    recordedAt: '2026-12-20T21:40:00.000Z',
    title: 'Title',
    summary: 'Summary',
    transcript: 'Words',
    language: 'en',
    status: 'ready'
  })
  assert.ok(note)
  assert.equal(note.id, 'n1')
  assert.equal(note.transcript, 'Words')
  assert.equal(parseNote({ title: 'no id' }), null)
  assert.equal(parseNote(null), null)

  const parsed = parseNotes(
    JSON.stringify([
      { clientNoteId: 'c1', recordedAt: '2026-12-20T21:40:00.000Z', title: 'One', summary: 'S1' },
      { clientNoteId: '', recordedAt: 'x', title: 'Bad', summary: 'S' },
      { clientNoteId: 'c2', recordedAt: '2026-12-21T21:40:00.000Z', title: 'Two', summary: 'S2' }
    ])
  )
  assert.deepEqual(parsed.map((item) => item.clientNoteId), ['c1', 'c2'])
  assert.equal(parseNotes('not json').length, 0)
  assert.equal(parseNotes(null).length, 0)
  assert.equal(parseNotes([], 10).length, 0)
  assert.equal(
    parseNotes(
      [
        { clientNoteId: 'c1', recordedAt: 'x', title: 'One', summary: 'S1' },
        { clientNoteId: 'c2', recordedAt: 'y', title: 'Two', summary: 'S2' }
      ],
      1
    ).length,
    1
  )
})

test('toCacheNote and toStoredNote keep only the needed fields', () => {
  const note = {
    id: 'n1',
    clientNoteId: 'c1',
    recordedAt: '2026-12-20T21:40:00.000Z',
    createdAt: '2026-12-20T21:41:00.000Z',
    title: 'Title',
    summary: 'Summary',
    transcript: 'Long words'
  }
  assert.deepEqual(toCacheNote(note), {
    id: 'n1',
    clientNoteId: 'c1',
    recordedAt: '2026-12-20T21:40:00.000Z',
    title: 'Title',
    summary: 'Summary'
  })
  const stored = toStoredNote(note)
  assert.equal(stored.createdAt, '2026-12-20T21:41:00.000Z')
  assert.equal(stored.transcript, undefined)
})

test('sortNotesNewestFirst orders by recordedAt descending and keeps invalid last', () => {
  const notes = [
    { clientNoteId: 'old', recordedAt: '2026-12-20T10:00:00.000Z', title: 'Old', summary: '' },
    { clientNoteId: 'bad', recordedAt: 'not a date', title: 'Bad', summary: '' },
    { clientNoteId: 'new', recordedAt: '2026-12-21T10:00:00.000Z', title: 'New', summary: '' }
  ]
  assert.deepEqual(
    sortNotesNewestFirst(notes).map((item) => item.clientNoteId),
    ['new', 'old', 'bad']
  )
})
