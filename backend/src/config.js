function parseInteger(raw, fallback, name, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (raw === undefined || raw === '') {
    return fallback
  }
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(
      `Invalid ${name}: expected an integer between ${min} and ${max}`,
    )
  }
  return value
}

export function loadConfig(env = process.env) {
  const port = parseInteger(env.PORT, 3000, 'PORT', { min: 0, max: 65535 })
  const host = env.HOST || '127.0.0.1'
  const dataDir = env.DATA_DIR || './data'
  const dbPath = env.DB_PATH || `${dataDir}/brain-dump.db`
  const groqLlmModel = env.GROQ_LLM_MODEL || 'llama-3.3-70b-versatile'
  const rateLimitPerHour = parseInteger(
    env.RATE_LIMIT_PER_HOUR,
    20,
    'RATE_LIMIT_PER_HOUR',
    { min: 0 },
  )

  return {
    port,
    host,
    dataDir,
    dbPath,
    groqLlmModel,
    rateLimitPerHour,
  }
}
