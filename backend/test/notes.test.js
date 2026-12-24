import test from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildApp } from '../src/app.js'
import { createStore } from '../src/store.js'
import { decodeToWav } from '../src/audio.js'
import {
  GroqError,
  GroqAuthError,
  NoSpeechError,
  InvalidSummaryError,
} from '../src/groq.js'

const fixturePath = new URL('./fixtures/sample.opus', import.meta.url)
const fixtureBytes = readFileSync(fixturePath)
const fixtureBase64 = fixtureBytes.toString('base64')
const decodedFixture = decodeToWav(fixtureBytes)
const KEY = 'gsk_route_secret_abc123'
const DEFAULT_NOW = '2026-12-20T10:00:00.000Z'
const DEFAULT_CLIENT_ID = 'note-1700000000000-ab12'

function setup(t, options = {}) {
  const {
    transcribe,
    summarize,
    rateLimitPerHour = 20,
    logger = false,
    config: configOverrides = {},
  } = options

  const dir = mkdtempSync(join(tmpdir(), 'brain-dump-notes-'))
  const dataDir = join(dir, 'data')
  const dbPath = join(dataDir, 'brain-dump.db')
  const store = createStore({ dbPath })
  let now = DEFAULT_NOW
  const calls = { transcribe: [], summarize: [] }

  const groq = {
    async transcribe(wav, apiKey) {
      calls.transcribe.push({ wav, apiKey })
      if (transcribe) {
        return transcribe(wav, apiKey, calls)
      }
      return 'the transcript text'
    },
    async summarize(transcript, apiKey) {
      calls.summarize.push({ transcript, apiKey })
      if (summarize) {
        return summarize(transcript, apiKey, calls)
      }
      return { title: 'Mock title', summary: 'First sentence. Second sentence.' }
    },
  }

  const config = {
    port: 0,
    host: '127.0.0.1',
    dataDir,
    dbPath,
    groqLlmModel: 'test-chat-model',
    rateLimitPerHour,
    ...configOverrides,
  }

  const app = buildApp({
    config,
    store,
    groq,
    clock: () => now,
    logger,
  })

  t.after(async () => {
    await app.close()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })

  return {
    app,
    store,
    calls,
    config,
    dataDir,
    dir,
    setNow(value) {
      now = value
    },
  }
}

function validBody(overrides = {}) {
  return {
    clientNoteId: DEFAULT_CLIENT_ID,
    recordedAt: '2026-12-20T09:59:00.000Z',
    audioBase64: fixtureBase64,
    ...overrides,
  }
}

function postNotes(app, payload, options = {}) {
  const { headers = {}, ...injectOptions } = options
  const key = Object.prototype.hasOwnProperty.call(options, 'key')
    ? options.key
    : KEY
  const mergedHeaders = { ...headers }
  if (key !== undefined) {
    mergedHeaders['x-groq-key'] = key
  }
  return app.inject({
    method: 'POST',
    url: '/notes',
    payload,
    headers: mergedHeaders,
    ...injectOptions,
  })
}

function failedAudioPath(dataDir, clientNoteId) {
  return join(dataDir, 'failed', `${clientNoteId}.opus`)
}

function tmpAudioFiles(dataDir) {
  const tmpDir = join(dataDir, 'tmp')
  return existsSync(tmpDir) ? readdirSync(tmpDir) : []
}

function assertErrorShape(res, status, code) {
  assert.equal(res.statusCode, status)
  const body = res.json()
  assert.deepEqual(Object.keys(body), ['error'])
  assert.deepEqual(Object.keys(body.error).sort(), ['code', 'message'])
  assert.equal(body.error.code, code)
  assert.equal(typeof body.error.message, 'string')
  assert.ok(body.error.message.length > 0)
  return body.error
}

function insertReadyNote(store, { clientNoteId, title, createdAt, recordedAt }) {
  store.insertProcessing({ clientNoteId, recordedAt, createdAt })
  return store.markReady(clientNoteId, {
    title,
    summary: 'First sentence. Second sentence.',
    transcript: `${title} transcript`,
    language: 'en',
    createdAt,
  })
}

test('POST /notes processes a real fixture and returns 201 with a ready note', async (t) => {
  const { app, store, calls, dataDir } = setup(t)

  const res = await postNotes(app, validBody())

  assert.equal(res.statusCode, 201)
  const { note } = res.json()
  assert.equal(typeof note.id, 'string')
  assert.ok(note.id.length > 0)
  assert.equal(note.clientNoteId, DEFAULT_CLIENT_ID)
  assert.equal(note.recordedAt, '2026-12-20T09:59:00.000Z')
  assert.equal(note.createdAt, DEFAULT_NOW)
  assert.equal(note.title, 'Mock title')
  assert.equal(note.summary, 'First sentence. Second sentence.')
  assert.equal(note.transcript, 'the transcript text')
  assert.equal(note.language, 'en')
  assert.equal(note.status, 'ready')
  assert.deepEqual(store.findByClientNoteId(DEFAULT_CLIENT_ID), note)

  assert.equal(calls.transcribe.length, 1)
  assert.equal(calls.transcribe[0].apiKey, KEY)
  assert.deepEqual(calls.transcribe[0].wav, decodedFixture.wav)
  assert.equal(calls.summarize.length, 1)
  assert.equal(calls.summarize[0].apiKey, KEY)
  assert.equal(calls.summarize[0].transcript, 'the transcript text')

  assert.equal(existsSync(failedAudioPath(dataDir, DEFAULT_CLIENT_ID)), false)
  assert.deepEqual(tmpAudioFiles(dataDir), [])
})

test('duplicate clientNoteId returns 200 and the same note without Groq calls', async (t) => {
  const { app, calls, setNow, dataDir } = setup(t)

  const first = await postNotes(app, validBody())
  assert.equal(first.statusCode, 201)
  const firstNote = first.json().note
  setNow('2026-12-20T10:05:00.000Z')

  const second = await postNotes(app, validBody())

  assert.equal(second.statusCode, 200)
  assert.deepEqual(second.json().note, firstNote)
  assert.equal(calls.transcribe.length, 1)
  assert.equal(calls.summarize.length, 1)
  assert.equal(existsSync(failedAudioPath(dataDir, DEFAULT_CLIENT_ID)), false)
})

test('concurrent duplicate waits for the in-flight note and makes one Groq call total', async (t) => {
  let markEntered
  const entered = new Promise((resolve) => {
    markEntered = resolve
  })
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })

  const { app, calls, dataDir } = setup(t, {
    transcribe: async () => {
      markEntered()
      await gate
      return 'concurrent transcript'
    },
  })

  const leader = postNotes(app, validBody())
  await entered
  const duplicate = postNotes(app, validBody())
  await new Promise((resolve) => setImmediate(resolve))
  release()

  const [leaderRes, duplicateRes] = await Promise.all([leader, duplicate])

  assert.equal(leaderRes.statusCode, 201)
  assert.equal(duplicateRes.statusCode, 200)
  assert.deepEqual(duplicateRes.json().note, leaderRes.json().note)
  assert.equal(calls.transcribe.length, 1)
  assert.equal(calls.summarize.length, 1)
  assert.equal(existsSync(failedAudioPath(dataDir, DEFAULT_CLIENT_ID)), false)
  assert.deepEqual(tmpAudioFiles(dataDir), [])
})

test('concurrent duplicate whose leader fails gets the same error with one Groq call', async (t) => {
  let markEntered
  const entered = new Promise((resolve) => {
    markEntered = resolve
  })
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })

  const { app, store, calls, dataDir } = setup(t, {
    transcribe: async () => {
      markEntered()
      await gate
      throw new GroqError('Groq request failed with status 503')
    },
  })

  let requestCount = 0
  let markDuplicateEntered
  const duplicateEntered = new Promise((resolve) => {
    markDuplicateEntered = resolve
  })
  app.addHook('preHandler', async () => {
    requestCount += 1
    if (requestCount === 2) {
      markDuplicateEntered()
    }
  })

  const leader = postNotes(app, validBody())
  await entered
  const duplicate = postNotes(app, validBody())
  await duplicateEntered
  await new Promise((resolve) => setImmediate(resolve))
  release()

  const [leaderRes, duplicateRes] = await Promise.all([leader, duplicate])

  assertErrorShape(leaderRes, 502, 'GROQ_FAILED')
  assert.deepEqual(duplicateRes.json(), leaderRes.json())
  assert.equal(duplicateRes.statusCode, 502)
  assert.equal(calls.transcribe.length, 1)
  assert.equal(calls.summarize.length, 0)
  assert.equal(store.findByClientNoteId(DEFAULT_CLIENT_ID).status, 'failed')
  assert.equal(
    existsSync(failedAudioPath(dataDir, DEFAULT_CLIENT_ID)),
    true,
  )
  assert.deepEqual(tmpAudioFiles(dataDir), [])
})

test('failed row is kept with audio and reprocessed on retry with the same clientNoteId', async (t) => {
  const clientNoteId = 'note-1700000000001-bcde'
  let attempt = 0
  const { app, store, calls, dataDir } = setup(t, {
    transcribe: async () => {
      attempt += 1
      if (attempt === 1) {
        throw new GroqError('Groq request failed with status 500')
      }
      return 'retried transcript'
    },
  })
  const body = validBody({ clientNoteId })

  const first = await postNotes(app, body)
  assertErrorShape(first, 502, 'GROQ_FAILED')
  const failedRow = store.findByClientNoteId(clientNoteId)
  assert.equal(failedRow.status, 'failed')
  const failedPath = failedAudioPath(dataDir, clientNoteId)
  assert.equal(existsSync(failedPath), true)
  assert.deepEqual(readFileSync(failedPath), fixtureBytes)
  assert.deepEqual(tmpAudioFiles(dataDir), [])

  const second = await postNotes(app, body)
  assert.equal(second.statusCode, 201)
  const note = second.json().note
  assert.equal(note.id, failedRow.id)
  assert.equal(note.clientNoteId, clientNoteId)
  assert.equal(note.status, 'ready')
  assert.equal(note.transcript, 'retried transcript')
  assert.equal(calls.transcribe.length, 2)
  assert.equal(calls.summarize.length, 1)
  assert.equal(existsSync(failedPath), false)
  assert.deepEqual(tmpAudioFiles(dataDir), [])
})

test('missing or empty X-Groq-Key returns 428 GROQ_KEY_MISSING before anything else', async (t) => {
  const { app, store, calls } = setup(t)

  for (const key of [undefined, '', '   ']) {
    const res = await postNotes(app, validBody(), { key })
    assertErrorShape(res, 428, 'GROQ_KEY_MISSING')
  }

  const missingKeyBadBody = await postNotes(
    app,
    { clientNoteId: 'not-valid' },
    { key: undefined },
  )
  assertErrorShape(missingKeyBadBody, 428, 'GROQ_KEY_MISSING')

  assert.equal(calls.transcribe.length, 0)
  assert.equal(calls.summarize.length, 0)
  assert.deepEqual(store.list({ status: null }), [])
})

test('Groq 401 maps to 401 GROQ_KEY_INVALID and keeps failed audio', async (t) => {
  for (const failingCall of ['transcribe', 'summarize']) {
    const clientNoteId =
      failingCall === 'transcribe'
        ? 'note-1700000000002-cdef'
        : 'note-1700000000003-def0'
    const { app, store, dataDir } = setup(t, {
      transcribe:
        failingCall === 'transcribe'
          ? async () => {
              throw new GroqAuthError()
            }
          : undefined,
      summarize:
        failingCall === 'summarize'
          ? async () => {
              throw new GroqAuthError()
            }
          : undefined,
    })

    const res = await postNotes(app, validBody({ clientNoteId }))

    assertErrorShape(res, 401, 'GROQ_KEY_INVALID')
    assert.equal(store.findByClientNoteId(clientNoteId).status, 'failed')
    assert.deepEqual(
      readFileSync(failedAudioPath(dataDir, clientNoteId)),
      fixtureBytes,
    )
  }
})

test('exhausted Groq errors and invalid summaries map to 502 GROQ_FAILED', async (t) => {
  const cases = [
    {
      clientNoteId: 'note-1700000000004-ef01',
      transcribe: async () => {
        throw new GroqError('Groq request failed with status 503')
      },
    },
    {
      clientNoteId: 'note-1700000000005-f012',
      summarize: async () => {
        throw new InvalidSummaryError('invalid summary')
      },
    },
  ]

  for (const testCase of cases) {
    const { app, store, dataDir } = setup(t, {
      transcribe: testCase.transcribe,
      summarize: testCase.summarize,
    })
    const res = await postNotes(
      app,
      validBody({ clientNoteId: testCase.clientNoteId }),
    )

    assertErrorShape(res, 502, 'GROQ_FAILED')
    assert.equal(store.findByClientNoteId(testCase.clientNoteId).status, 'failed')
    assert.equal(
      existsSync(failedAudioPath(dataDir, testCase.clientNoteId)),
      true,
    )
  }
})

test('empty transcript maps to 422 UNDECODABLE_AUDIO and saves failed audio', async (t) => {
  const clientNoteId = 'note-1700000000006-aa22'
  const { app, store, calls, dataDir } = setup(t, {
    transcribe: async () => {
      throw new NoSpeechError()
    },
  })

  const res = await postNotes(app, validBody({ clientNoteId }))

  assertErrorShape(res, 422, 'UNDECODABLE_AUDIO')
  assert.equal(store.findByClientNoteId(clientNoteId).status, 'failed')
  assert.deepEqual(readFileSync(failedAudioPath(dataDir, clientNoteId)), fixtureBytes)
  assert.equal(calls.summarize.length, 0)
})

test('malformed bodies return 400 INVALID_BODY without creating rows', async (t) => {
  const { app, store, calls } = setup(t, { rateLimitPerHour: 1000 })

  const badBodies = [
    {},
    { clientNoteId: DEFAULT_CLIENT_ID, recordedAt: '2026-12-20T09:59:00.000Z' },
    {
      recordedAt: '2026-12-20T09:59:00.000Z',
      audioBase64: fixtureBase64,
    },
    validBody({ clientNoteId: 'bad-id' }),
    validBody({ clientNoteId: 'note-abc-ab12' }),
    validBody({ clientNoteId: 'note-1700000000000-xyz1' }),
    validBody({ clientNoteId: '../note-1700000000000-ab12' }),
    validBody({ recordedAt: 'yesterday' }),
    validBody({ recordedAt: 1700000000000 }),
    validBody({ audioBase64: '' }),
    validBody({ audioBase64: '!!!not-base64!!!' }),
    validBody({ audioBase64: 'abc' }),
    validBody({ audioBase64: 12345 }),
    [],
  ]

  for (const body of badBodies) {
    const res = await postNotes(app, body)
    assertErrorShape(res, 400, 'INVALID_BODY')
  }

  const invalidJson = await postNotes(app, '{"clientNoteId":', {
    headers: { 'content-type': 'application/json' },
  })
  assertErrorShape(invalidJson, 400, 'INVALID_BODY')

  assert.equal(calls.transcribe.length, 0)
  assert.equal(calls.summarize.length, 0)
  assert.deepEqual(store.list({ status: null }), [])
})

test('overlong clientNoteId returns 400 INVALID_BODY without creating a row', async (t) => {
  const { app, store, calls } = setup(t)
  const longId = `note-${'1'.repeat(17)}-ab12`

  const res = await postNotes(app, validBody({ clientNoteId: longId }))

  assertErrorShape(res, 400, 'INVALID_BODY')
  assert.equal(calls.transcribe.length, 0)
  assert.equal(calls.summarize.length, 0)
  assert.deepEqual(store.list({ status: null }), [])
})

test('decoded audio over 3 MB returns 413 TOO_LARGE without decoding', async (t) => {
  const { app, store, calls } = setup(t)
  const tooLarge = Buffer.alloc(3 * 1024 * 1024 + 1, 0)

  const res = await postNotes(
    app,
    validBody({ audioBase64: tooLarge.toString('base64') }),
  )

  assertErrorShape(res, 413, 'TOO_LARGE')
  assert.equal(calls.transcribe.length, 0)
  assert.deepEqual(store.list({ status: null }), [])
})

test('request body over 5 MB returns 413 TOO_LARGE in the standard error shape', async (t) => {
  const { app, calls } = setup(t)
  const huge = 'A'.repeat(5 * 1024 * 1024 + 1024)

  const res = await postNotes(app, validBody({ audioBase64: huge }))

  assertErrorShape(res, 413, 'TOO_LARGE')
  assert.equal(calls.transcribe.length, 0)
})

test('invalid audio container returns 422 UNDECODABLE_AUDIO and saves the upload', async (t) => {
  const clientNoteId = 'note-1700000000007-bb33'
  const garbage = Buffer.from('this is not an opus container')
  const { app, store, calls, dataDir } = setup(t)

  const res = await postNotes(
    app,
    validBody({
      clientNoteId,
      audioBase64: garbage.toString('base64'),
    }),
  )

  assertErrorShape(res, 422, 'UNDECODABLE_AUDIO')
  assert.equal(store.findByClientNoteId(clientNoteId).status, 'failed')
  assert.deepEqual(readFileSync(failedAudioPath(dataDir, clientNoteId)), garbage)
  assert.equal(calls.transcribe.length, 0)
  assert.equal(calls.summarize.length, 0)
})

test('per-IP rate limit returns 429 after the configured count and resets after an hour', async (t) => {
  const { app, store, calls, setNow } = setup(t, { rateLimitPerHour: 2 })

  const first = await postNotes(app, { bad: 1 })
  assertErrorShape(first, 400, 'INVALID_BODY')
  const second = await postNotes(app, { bad: 1 })
  assertErrorShape(second, 400, 'INVALID_BODY')

  const limited = await postNotes(app, validBody())
  assertErrorShape(limited, 429, 'RATE_LIMITED')
  assert.equal(calls.transcribe.length, 0)
  assert.deepEqual(store.list({ status: null }), [])

  const missingKey = await postNotes(app, validBody(), { key: undefined })
  assertErrorShape(missingKey, 428, 'GROQ_KEY_MISSING')

  const otherIp = await postNotes(
    app,
    validBody({ clientNoteId: 'note-1700000000008-cc44' }),
    { headers: { 'x-forwarded-for': '203.0.113.9' } },
  )
  assert.equal(otherIp.statusCode, 201)

  setNow('2026-12-20T11:00:00.000Z')
  const afterWindow = await postNotes(
    app,
    validBody({ clientNoteId: 'note-1700000000009-dd55' }),
  )
  assert.equal(afterWindow.statusCode, 201)
})

test('spoofed X-Forwarded-For prefix does not create a fresh rate-limit bucket', async (t) => {
  const { app } = setup(t, { rateLimitPerHour: 2 })
  const realIp = '203.0.113.7'

  const first = await postNotes(
    app,
    { bad: 1 },
    { headers: { 'x-forwarded-for': `198.51.100.1, ${realIp}` } },
  )
  assertErrorShape(first, 400, 'INVALID_BODY')

  const second = await postNotes(
    app,
    { bad: 1 },
    { headers: { 'x-forwarded-for': `198.51.100.2, ${realIp}` } },
  )
  assertErrorShape(second, 400, 'INVALID_BODY')

  const third = await postNotes(
    app,
    { bad: 1 },
    { headers: { 'x-forwarded-for': `198.51.100.3, ${realIp}` } },
  )
  assertErrorShape(third, 429, 'RATE_LIMITED')
})

test('GET /notes returns an empty list without auth', async (t) => {
  const { app } = setup(t)
  const res = await app.inject({ method: 'GET', url: '/notes' })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.json(), { notes: [] })
})

test('GET /notes returns ready notes newest first with limit and cap', async (t) => {
  const { app, store } = setup(t)
  const clientNoteIds = [
    'note-1700000000010-ee66',
    'note-1700000000011-ff77',
    'note-1700000000012-aa88',
  ]
  insertReadyNote(store, {
    clientNoteId: clientNoteIds[0],
    title: 'Oldest',
    createdAt: '2026-12-20T10:00:00.000Z',
    recordedAt: '2026-12-20T09:59:00.000Z',
  })
  insertReadyNote(store, {
    clientNoteId: clientNoteIds[1],
    title: 'Newest',
    createdAt: '2026-12-20T10:02:00.000Z',
    recordedAt: '2026-12-20T09:59:00.000Z',
  })
  insertReadyNote(store, {
    clientNoteId: clientNoteIds[2],
    title: 'Middle',
    createdAt: '2026-12-20T10:01:00.000Z',
    recordedAt: '2026-12-20T09:59:00.000Z',
  })
  store.insertProcessing({
    clientNoteId: 'note-1700000000013-bb99',
    recordedAt: '2026-12-20T09:59:00.000Z',
    createdAt: '2026-12-20T10:03:00.000Z',
  })

  const all = await app.inject({ method: 'GET', url: '/notes?limit=100' })
  assert.equal(all.statusCode, 200)
  assert.deepEqual(
    all.json().notes.map((note) => note.title),
    ['Newest', 'Middle', 'Oldest'],
  )
  for (const note of all.json().notes) {
    assert.equal(note.status, 'ready')
    assert.equal(typeof note.clientNoteId, 'string')
    assert.equal(typeof note.recordedAt, 'string')
  }

  const limited = await app.inject({ method: 'GET', url: '/notes?limit=2' })
  assert.deepEqual(
    limited.json().notes.map((note) => note.title),
    ['Newest', 'Middle'],
  )

  for (const limit of ['abc', '0', '-1', '1.5', '']) {
    const bad = await app.inject({
      method: 'GET',
      url: `/notes?limit=${encodeURIComponent(limit)}`,
    })
    assertErrorShape(bad, 400, 'INVALID_BODY')
  }
})

test('GET /notes caps limit at 100', async (t) => {
  const { app, store } = setup(t)
  for (let i = 0; i < 105; i += 1) {
    const clientNoteId = `note-17000000${String(i).padStart(5, '0')}-c${String(i).padStart(3, '0')}`
    const createdAt = new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString()
    insertReadyNote(store, {
      clientNoteId,
      title: `Note ${i}`,
      createdAt,
      recordedAt: createdAt,
    })
  }

  const res = await app.inject({ method: 'GET', url: '/notes?limit=500' })

  assert.equal(res.statusCode, 200)
  assert.equal(res.json().notes.length, 100)
})

test('GET /notes requires the configured notes token', async (t) => {
  const { app, store } = setup(t, { config: { notesToken: 'secret-token-123' } })
  insertReadyNote(store, {
    clientNoteId: 'note-1700000000030-aa12',
    title: 'Protected',
    createdAt: '2026-12-20T10:00:00.000Z',
    recordedAt: '2026-12-20T09:59:00.000Z',
  })

  const missing = await app.inject({ method: 'GET', url: '/notes' })
  assertErrorShape(missing, 401, 'UNAUTHORIZED')

  const wrong = await app.inject({ method: 'GET', url: '/notes?token=wrong' })
  assertErrorShape(wrong, 401, 'UNAUTHORIZED')

  const wrongHeader = await app.inject({
    method: 'GET',
    url: '/notes',
    headers: { 'x-notes-token': 'wrong' },
  })
  assertErrorShape(wrongHeader, 401, 'UNAUTHORIZED')

  const viaQuery = await app.inject({
    method: 'GET',
    url: '/notes?token=secret-token-123',
  })
  assert.equal(viaQuery.statusCode, 200)
  assert.equal(viaQuery.json().notes[0].title, 'Protected')

  const viaHeader = await app.inject({
    method: 'GET',
    url: '/notes?limit=10',
    headers: { 'x-notes-token': 'secret-token-123' },
  })
  assert.equal(viaHeader.statusCode, 200)
  assert.equal(viaHeader.json().notes[0].title, 'Protected')
})

test('GET / and HTML GET /notes serve the mobile notes page without note data', async (t) => {
  const { app, store } = setup(t, { config: { notesToken: 'secret-token-123' } })
  insertReadyNote(store, {
    clientNoteId: 'note-1700000000031-bb13',
    title: 'Hidden Title',
    createdAt: '2026-12-20T10:00:00.000Z',
    recordedAt: '2026-12-20T09:59:00.000Z',
  })

  for (const [url, headers] of [
    ['/', {}],
    ['/notes', { accept: 'text/html' }],
  ]) {
    const res = await app.inject({ method: 'GET', url, headers })
    assert.equal(res.statusCode, 200)
    assert.match(res.headers['content-type'], /text\/html/)
    assert.match(res.body, /Brain Dump Notes/)
    assert.ok(!res.body.includes('Hidden Title'))
  }
})

test('notes token never appears in logs', async (t) => {
  const logChunks = []
  const stream = {
    write(chunk) {
      logChunks.push(chunk.toString())
    },
  }
  const token = 'super_secret_notes_token_xyz'
  const { app } = setup(t, {
    logger: { level: 'debug', stream },
    config: { notesToken: token },
  })

  const res = await app.inject({
    method: 'GET',
    url: `/notes?token=${token}`,
    headers: { 'x-notes-token': token },
  })
  assert.equal(res.statusCode, 200)

  const logs = logChunks.join('')
  assert.ok(logs.length > 0)
  assert.ok(!logs.includes(token), 'notes token leaked into logs')
  assert.ok(logs.includes('[REDACTED]'))
})

test('X-Groq-Key never appears in logs and transcript is not logged', async (t) => {
  const logChunks = []
  const stream = {
    write(chunk) {
      logChunks.push(chunk.toString())
    },
  }
  const secretTranscript = 'confidential transcript text for log test'
  let callCount = 0
  const { app } = setup(t, {
    logger: { level: 'debug', stream },
    transcribe: async () => {
      callCount += 1
      if (callCount === 1) {
        return secretTranscript
      }
      throw new GroqError('Groq request failed with status 503')
    },
    summarize: async () => ({
      title: 'Secret Title Should Not Log',
      summary: 'First sentence. Second sentence.',
    }),
  })

  app.addHook('onRequest', async (request) => {
    request.log.info({ headers: request.headers }, 'redaction probe')
  })

  const success = await postNotes(app, validBody())
  assert.equal(success.statusCode, 201)
  const failure = await postNotes(
    app,
    validBody({ clientNoteId: 'note-1700000000020-aa11' }),
  )
  assertErrorShape(failure, 502, 'GROQ_FAILED')

  const logs = logChunks.join('')
  assert.ok(logs.length > 0, 'expected Fastify to emit request logs')
  assert.ok(logs.includes('[REDACTED]'), 'expected logged headers to be redacted')
  assert.ok(!logs.includes(KEY), 'X-Groq-Key value leaked into logs')
  assert.ok(
    !logs.includes(secretTranscript),
    'transcript text leaked into logs',
  )
  assert.ok(!logs.includes('Secret Title Should Not Log'))
  assert.ok(!logs.includes(fixtureBase64))
})
