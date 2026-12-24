import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { decodeToWav } from '../src/audio.js'
import { createGroqClient } from '../src/groq.js'

const liveEnabled =
  process.env.LIVE_GROQ === '1' && Boolean(process.env.TEST_GROQ_API_KEY)

test(
  'live Groq transcription and summary with the device fixture',
  { skip: !liveEnabled },
  async () => {
    const apiKey = process.env.TEST_GROQ_API_KEY
    const container = readFileSync(
      new URL('./fixtures/sample.opus', import.meta.url),
    )
    const { wav } = decodeToWav(container)
    const client = createGroqClient({
      model: process.env.GROQ_LLM_MODEL || 'llama-3.3-70b-versatile',
    })

    const transcript = await client.transcribe(wav, apiKey)
    assert.equal(typeof transcript, 'string')
    assert.ok(transcript.length > 0)

    const summary = await client.summarize(transcript, apiKey)
    assert.equal(typeof summary.title, 'string')
    assert.ok(summary.title.length > 0)
    assert.equal(typeof summary.summary, 'string')
    assert.ok(summary.summary.length > 0)
  },
)
