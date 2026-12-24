import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyError,
  isHttpsUrl,
  mergeNote,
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
