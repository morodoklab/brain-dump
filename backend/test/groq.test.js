import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createGroqClient,
  GroqError,
  GroqAuthError,
  NoSpeechError,
  InvalidSummaryError,
} from '../src/groq.js'

const API_KEY = 'gsk_test_secret_value_123456'
const WAV = Buffer.from('RIFF-fake-wav-bytes')

function response(body, { status = 200 } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return JSON.parse(text)
    },
    async text() {
      return text
    },
  }
}

function chatResponse(content) {
  return response({
    choices: [{ message: { content } }],
  })
}

function recordingFetch(handler) {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    return handler(url, init, calls.length)
  }
  return { calls, fetchImpl }
}

test('transcribe posts multipart to Groq Whisper with the user key', async () => {
  const { calls, fetchImpl } = recordingFetch(() =>
    response({ text: '  hello from the watch  ' }),
  )
  const client = createGroqClient({ fetchImpl, sleep: async () => {} })

  const transcript = await client.transcribe(WAV, API_KEY)

  assert.equal(transcript, 'hello from the watch')
  assert.equal(calls.length, 1)
  const { url, init } = calls[0]
  assert.equal(url, 'https://api.groq.com/openai/v1/audio/transcriptions')
  assert.equal(init.method, 'POST')
  assert.equal(init.headers.Authorization, `Bearer ${API_KEY}`)
  assert.ok(init.signal instanceof AbortSignal)
  assert.ok(init.body instanceof FormData)
  assert.equal(init.body.get('model'), 'whisper-large-v3')
  assert.equal(init.body.get('language'), 'en')
  const file = init.body.get('file')
  assert.ok(file instanceof Blob)
  assert.equal(file.size, WAV.length)
  assert.equal(file.type, 'audio/wav')
})

test('transcribe returns GroqAuthError on 401 without retrying or leaking the key', async () => {
  const sleeps = []
  const { calls, fetchImpl } = recordingFetch(() =>
    response({ error: { message: 'Invalid API Key' } }, { status: 401 }),
  )
  const client = createGroqClient({
    fetchImpl,
    sleep: async (ms) => {
      sleeps.push(ms)
    },
  })

  await assert.rejects(
    () => client.transcribe(WAV, API_KEY),
    (err) => {
      assert.ok(err instanceof GroqAuthError)
      assert.ok(!err.message.includes(API_KEY))
      return true
    },
  )
  assert.equal(calls.length, 1)
  assert.deepEqual(sleeps, [])
})

test('transcribe retries 429 and 5xx with 500 ms then 1500 ms backoff', async () => {
  const responses = [
    response({}, { status: 429 }),
    response({}, { status: 503 }),
    response({ text: 'third time lucky' }),
  ]
  const sleeps = []
  const { calls, fetchImpl } = recordingFetch(() => responses.shift())
  const client = createGroqClient({
    fetchImpl,
    sleep: async (ms) => {
      sleeps.push(ms)
    },
  })

  const transcript = await client.transcribe(WAV, API_KEY)

  assert.equal(transcript, 'third time lucky')
  assert.equal(calls.length, 3)
  assert.deepEqual(sleeps, [500, 1500])
})

test('transcribe retries network errors and throws GroqError when exhausted', async () => {
  const sleeps = []
  let attempts = 0
  const successFetch = async () => {
    attempts += 1
    if (attempts < 3) {
      throw new TypeError('fetch failed')
    }
    return response({ text: 'recovered' })
  }
  const client = createGroqClient({
    fetchImpl: successFetch,
    sleep: async (ms) => {
      sleeps.push(ms)
    },
  })
  assert.equal(await client.transcribe(WAV, API_KEY), 'recovered')
  assert.equal(attempts, 3)
  assert.deepEqual(sleeps, [500, 1500])

  const exhaustSleeps = []
  let exhaustedAttempts = 0
  const failingFetch = async () => {
    exhaustedAttempts += 1
    throw new TypeError('fetch failed')
  }
  const failingClient = createGroqClient({
    fetchImpl: failingFetch,
    sleep: async (ms) => {
      exhaustSleeps.push(ms)
    },
  })
  await assert.rejects(
    () => failingClient.transcribe(WAV, API_KEY),
    (err) => {
      assert.ok(err instanceof GroqError)
      assert.ok(!(err instanceof GroqAuthError))
      assert.ok(!err.message.includes(API_KEY))
      return true
    },
  )
  assert.equal(exhaustedAttempts, 3)
  assert.deepEqual(exhaustSleeps, [500, 1500])
})

test('transcribe maps exhausted 5xx to GroqError and does not retry 400', async () => {
  const sleeps = []
  const { calls, fetchImpl } = recordingFetch(() =>
    response({}, { status: 500 }),
  )
  const client = createGroqClient({
    fetchImpl,
    sleep: async (ms) => {
      sleeps.push(ms)
    },
  })
  await assert.rejects(() => client.transcribe(WAV, API_KEY), GroqError)
  assert.equal(calls.length, 3)
  assert.deepEqual(sleeps, [500, 1500])

  const bad = recordingFetch(() => response({}, { status: 400 }))
  const badClient = createGroqClient({
    fetchImpl: bad.fetchImpl,
    sleep: async () => {},
  })
  await assert.rejects(() => badClient.transcribe(WAV, API_KEY), GroqError)
  assert.equal(bad.calls.length, 1)
})

test('transcribe throws NoSpeechError for empty or missing text', async () => {
  for (const body of [{ text: '   ' }, {}, { text: null }]) {
    const { calls, fetchImpl } = recordingFetch(() => response(body))
    const client = createGroqClient({ fetchImpl, sleep: async () => {} })
    await assert.rejects(
      () => client.transcribe(WAV, API_KEY),
      NoSpeechError,
    )
    assert.equal(calls.length, 1)
  }
})

test('summarize calls the chat endpoint with strict JSON prompt and validates output', async () => {
  const valid = {
    title: 'Short title',
    summary: 'First sentence. Second sentence.',
  }
  const { calls, fetchImpl } = recordingFetch(() =>
    chatResponse(JSON.stringify(valid)),
  )
  const client = createGroqClient({
    fetchImpl,
    model: 'test-chat-model',
    sleep: async () => {},
  })

  const result = await client.summarize('Hello transcript text.', API_KEY)

  assert.deepEqual(result, valid)
  assert.equal(calls.length, 1)
  const { url, init } = calls[0]
  assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions')
  assert.equal(init.method, 'POST')
  assert.equal(init.headers.Authorization, `Bearer ${API_KEY}`)
  assert.equal(init.headers['Content-Type'], 'application/json')
  assert.ok(init.signal instanceof AbortSignal)
  const body = JSON.parse(init.body)
  assert.equal(body.model, 'test-chat-model')
  assert.deepEqual(body.response_format, { type: 'json_object' })
  assert.equal(body.temperature, 0.2)
  const prompt = body.messages.map((message) => message.content).join('\n')
  assert.match(prompt, /Hello transcript text\./)
  assert.match(prompt, /title/i)
  assert.match(prompt, /summary/i)
  assert.match(prompt, /8 words/)
  assert.match(prompt, /60 characters/)
  assert.match(prompt, /1 to 2 short sentences/)
  assert.match(prompt, /30 words/)
  assert.match(prompt, /infer feelings/)
  assert.match(prompt, /English only/)
  assert.match(prompt, /invented facts/)
  assert.match(prompt, /json/i)
})

test('summarize uses the default chat model when none is provided', async () => {
  const { calls, fetchImpl } = recordingFetch(() =>
    chatResponse(
      JSON.stringify({ title: 'T', summary: 'One. Two.' }),
    ),
  )
  const client = createGroqClient({ fetchImpl, sleep: async () => {} })
  await client.summarize('transcript', API_KEY)
  assert.equal(JSON.parse(calls[0].init.body).model, 'openai/gpt-oss-20b')
})

test('summarize retries once on invalid JSON then succeeds', async () => {
  const outcomes = [
    chatResponse('not valid json'),
    chatResponse(JSON.stringify({ title: 'Good', summary: 'One. Two.' })),
  ]
  const sleeps = []
  const { calls, fetchImpl } = recordingFetch(() => outcomes.shift())
  const client = createGroqClient({
    fetchImpl,
    sleep: async (ms) => {
      sleeps.push(ms)
    },
  })

  const result = await client.summarize('transcript', API_KEY)

  assert.deepEqual(result, { title: 'Good', summary: 'One. Two.' })
  assert.equal(calls.length, 2)
  assert.deepEqual(sleeps, [])
})

test('summarize retries once on validation failures', async () => {
  const invalidOutputs = [
    { title: 'one two three four five six seven eight nine', summary: 'One. Two.' },
    { title: 'a'.repeat(61), summary: 'One. Two.' },
    { title: 'Title', summary: 'One. Two. Three.' },
    { title: 'Title', summary: `${'word '.repeat(30)}end. Second.` },
    { title: 'Title', summary: '' },
    { title: '', summary: 'One. Two.' },
    { title: 'Title' },
    { title: 5, summary: 'One. Two.' },
  ]

  for (const invalid of invalidOutputs) {
    let callCount = 0
    const fetchImpl = async () => {
      callCount += 1
      if (callCount === 1) {
        return chatResponse(JSON.stringify(invalid))
      }
      return chatResponse(
        JSON.stringify({ title: 'Valid title', summary: 'One sentence. Two sentence.' }),
      )
    }
    const client = createGroqClient({ fetchImpl, sleep: async () => {} })
    const result = await client.summarize('transcript', API_KEY)
    assert.deepEqual(result, {
      title: 'Valid title',
      summary: 'One sentence. Two sentence.',
    })
    assert.equal(callCount, 2, `expected retry for ${JSON.stringify(invalid)}`)
  }
})

test('summarize throws InvalidSummaryError after two invalid outputs', async () => {
  const { calls, fetchImpl } = recordingFetch(() =>
    chatResponse(JSON.stringify({ title: 'x '.repeat(10), summary: 'One.' })),
  )
  const client = createGroqClient({ fetchImpl, sleep: async () => {} })

  await assert.rejects(
    () => client.summarize('transcript', API_KEY),
    (err) => {
      assert.ok(err instanceof InvalidSummaryError)
      assert.ok(!err.message.includes(API_KEY))
      return true
    },
  )
  assert.equal(calls.length, 2)
})

test('summarize maps 401 to GroqAuthError and retries 5xx', async () => {
  const unauthorized = recordingFetch(() => response({}, { status: 401 }))
  const unauthorizedClient = createGroqClient({
    fetchImpl: unauthorized.fetchImpl,
    sleep: async () => {},
  })
  await assert.rejects(
    () => unauthorizedClient.summarize('transcript', API_KEY),
    GroqAuthError,
  )
  assert.equal(unauthorized.calls.length, 1)

  const responses = [
    response({}, { status: 502 }),
    chatResponse(JSON.stringify({ title: 'Title', summary: 'One. Two.' })),
  ]
  const sleeps = []
  const retry = recordingFetch(() => responses.shift())
  const retryClient = createGroqClient({
    fetchImpl: retry.fetchImpl,
    sleep: async (ms) => {
      sleeps.push(ms)
    },
  })
  const result = await retryClient.summarize('transcript', API_KEY)
  assert.equal(result.title, 'Title')
  assert.equal(retry.calls.length, 2)
  assert.deepEqual(sleeps, [500])
})
