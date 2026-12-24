import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/config.js'

test('loadConfig applies defaults with no secret or token settings', () => {
  const config = loadConfig({})
  assert.deepEqual(config, {
    port: 3000,
    host: '127.0.0.1',
    dataDir: './data',
    dbPath: './data/brain-dump.db',
    groqLlmModel: 'openai/gpt-oss-20b',
    notesToken: '',
    rateLimitPerHour: 20,
  })
  assert.equal('groqApiKey' in config, false)
  assert.equal('apiToken' in config, false)
})

test('loadConfig reads overrides and derives DB_PATH from DATA_DIR', () => {
  const config = loadConfig({
    PORT: '8080',
    HOST: '0.0.0.0',
    DATA_DIR: '/var/lib/brain-dump',
    GROQ_LLM_MODEL: 'custom-model',
    RATE_LIMIT_PER_HOUR: '50',
  })
  assert.deepEqual(config, {
    port: 8080,
    host: '0.0.0.0',
    dataDir: '/var/lib/brain-dump',
    dbPath: '/var/lib/brain-dump/brain-dump.db',
    groqLlmModel: 'custom-model',
    notesToken: '',
    rateLimitPerHour: 50,
  })
})

test('loadConfig ignores GROQ_API_KEY and API_TOKEN environment variables', () => {
  const config = loadConfig({
    GROQ_API_KEY: 'gsk_should_never_be_read',
    API_TOKEN: 'token_should_never_be_read',
    DB_PATH: '/tmp/notes.db',
  })
  assert.deepEqual(config, {
    port: 3000,
    host: '127.0.0.1',
    dataDir: './data',
    dbPath: '/tmp/notes.db',
    groqLlmModel: 'openai/gpt-oss-20b',
    notesToken: '',
    rateLimitPerHour: 20,
  })
  assert.ok(!JSON.stringify(config).includes('gsk_should_never_be_read'))
  assert.ok(!JSON.stringify(config).includes('token_should_never_be_read'))
})

test('loadConfig reads and trims NOTES_TOKEN', () => {
  const config = loadConfig({ NOTES_TOKEN: '  secret-notes-token  ' })
  assert.equal(config.notesToken, 'secret-notes-token')
})

test('loadConfig rejects invalid numeric settings', () => {
  assert.throws(() => loadConfig({ PORT: 'not-a-port' }), /Invalid PORT/)
  assert.throws(() => loadConfig({ PORT: '70000' }), /Invalid PORT/)
  assert.throws(
    () => loadConfig({ RATE_LIMIT_PER_HOUR: '-1' }),
    /Invalid RATE_LIMIT_PER_HOUR/,
  )
})
