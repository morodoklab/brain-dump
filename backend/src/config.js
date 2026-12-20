function parseNonNegativeInt(raw, fallback, name) {
  if (raw === undefined || raw === '') {
    return fallback
  }
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Invalid ${name}: expected a non-negative integer`)
  }
  return value
}

export function loadConfig(env = process.env) {
  const port = parseNonNegativeInt(env.PORT, 3000, 'PORT')
  const host = env.HOST || '127.0.0.1'
  const dataDir = env.DATA_DIR || './data'
  const dbPath = env.DB_PATH || `${dataDir}/brain-dump.db`
  const groqLlmModel = env.GROQ_LLM_MODEL || 'llama-3.3-70b-versatile'
  const rateLimitPerHour = parseNonNegativeInt(
    env.RATE_LIMIT_PER_HOUR,
    20,
    'RATE_LIMIT_PER_HOUR',
  )

  return {
    port,
    host,
    dataDir,
    dbPath,
    groqLlmModel,
    rateLimitPerHour,
    // TEMPORARY: Task 3 device capture toggle, removed at the end of Task 3.
    devCapture: env.DEV_CAPTURE === '1',
  }
}
