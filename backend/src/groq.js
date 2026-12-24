const GROQ_API_BASE = 'https://api.groq.com/openai/v1'
const TRANSCRIBE_URL = `${GROQ_API_BASE}/audio/transcriptions`
const CHAT_URL = `${GROQ_API_BASE}/chat/completions`
const WHISPER_MODEL = 'whisper-large-v3'
const DEFAULT_CHAT_MODEL = 'openai/gpt-oss-20b'
const REQUEST_TIMEOUT_MS = 30000
const RETRY_DELAYS_MS = [500, 1500]
const MAX_HTTP_ATTEMPTS = 3
const MAX_SUMMARY_ATTEMPTS = 2

const SYSTEM_PROMPT = [
  'You summarize short voice notes.',
  'Return ONLY strict JSON with exactly two string fields: {"title": string, "summary": string}.',
  'The title must be at most 8 words and at most 60 characters.',
  'The summary must be 1 to 2 short sentences and at most 30 words.',
  'Restate only what was said, in plain direct wording.',
  'Never infer feelings, motives, opinions, or next steps that are not stated.',
  'Do not repeat the title or add filler phrases.',
  'Write in English only.',
  'Do not include invented facts that are not in the transcript.',
].join(' ')

export class GroqError extends Error {
  constructor(message, { status } = {}) {
    super(message)
    this.name = 'GroqError'
    this.status = status
  }
}

export class GroqAuthError extends GroqError {
  constructor(message = 'Groq API key was rejected') {
    super(message, { status: 401 })
    this.name = 'GroqAuthError'
  }
}

export class NoSpeechError extends Error {
  constructor(message = 'No speech found in audio') {
    super(message)
    this.name = 'NoSpeechError'
  }
}

export class InvalidSummaryError extends Error {
  constructor(message = 'Groq returned an invalid summary') {
    super(message)
    this.name = 'InvalidSummaryError'
  }
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function statusOf(response) {
  if (typeof response.status === 'number') {
    return response.status
  }
  return response.ok ? 200 : 500
}

function isOk(response, status) {
  if (typeof response.ok === 'boolean') {
    return response.ok
  }
  return status >= 200 && status < 300
}

function countWords(text) {
  return text.split(/\s+/).filter(Boolean).length
}

function countSentences(text) {
  return text.split(/[.!?]+/).filter((part) => part.trim().length > 0).length
}

function validateSummary(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  const title = typeof value.title === 'string' ? value.title.trim() : ''
  const summary = typeof value.summary === 'string' ? value.summary.trim() : ''
  if (!title || !summary) {
    return null
  }
  if (title.length > 60 || countWords(title) > 8) {
    return null
  }
  const sentences = countSentences(summary)
  if (sentences < 1 || sentences > 2 || countWords(summary) > 30) {
    return null
  }
  return { title, summary }
}

export function createGroqClient({
  fetchImpl = fetch,
  model = DEFAULT_CHAT_MODEL,
  sleep = defaultSleep,
} = {}) {
  async function fetchWithRetries(url, makeInit) {
    for (let attempt = 0; attempt < MAX_HTTP_ATTEMPTS; attempt += 1) {
      let response
      try {
        response = await fetchImpl(url, makeInit())
      } catch {
        if (attempt < MAX_HTTP_ATTEMPTS - 1) {
          await sleep(RETRY_DELAYS_MS[attempt])
          continue
        }
        throw new GroqError('Groq request failed due to a network error')
      }

      const status = statusOf(response)
      if (status === 401) {
        throw new GroqAuthError()
      }
      if (status === 429 || status >= 500) {
        if (attempt < MAX_HTTP_ATTEMPTS - 1) {
          await sleep(RETRY_DELAYS_MS[attempt])
          continue
        }
        throw new GroqError(`Groq request failed with status ${status}`, { status })
      }
      if (!isOk(response, status)) {
        throw new GroqError(`Groq request failed with status ${status}`, { status })
      }
      return response
    }
    throw new GroqError('Groq request failed')
  }

  function transcribeRequestInit(wav, apiKey) {
    return () => {
      const form = new FormData()
      form.append('model', WHISPER_MODEL)
      form.append('language', 'en')
      form.append('file', new Blob([wav], { type: 'audio/wav' }), 'note.wav')
      return {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: form,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }
    }
  }

  async function transcribe(wav, apiKey) {
    const response = await fetchWithRetries(
      TRANSCRIBE_URL,
      transcribeRequestInit(wav, apiKey),
    )
    let data
    try {
      data = await response.json()
    } catch {
      throw new GroqError('Groq returned an invalid transcription response')
    }
    const text = typeof data?.text === 'string' ? data.text.trim() : ''
    if (!text) {
      throw new NoSpeechError()
    }
    return text
  }

  function summarizeRequestInit(transcript, apiKey) {
    return () => ({
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: `Transcript:\n${transcript}` },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  }

  async function summarize(transcript, apiKey) {
    for (let attempt = 0; attempt < MAX_SUMMARY_ATTEMPTS; attempt += 1) {
      const response = await fetchWithRetries(
        CHAT_URL,
        summarizeRequestInit(transcript, apiKey),
      )
      let data
      try {
        data = await response.json()
      } catch {
        continue
      }
      const content = data?.choices?.[0]?.message?.content
      if (typeof content !== 'string') {
        continue
      }
      let parsed
      try {
        parsed = JSON.parse(content)
      } catch {
        continue
      }
      const valid = validateSummary(parsed)
      if (valid) {
        return valid
      }
    }
    throw new InvalidSummaryError()
  }

  return { transcribe, summarize }
}
