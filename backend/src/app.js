import Fastify from 'fastify'
import { timingSafeEqual } from 'node:crypto'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeToWav, AudioFormatError } from './audio.js'
import { renderNotesPage } from './notes-page.js'
import {
  GroqError,
  GroqAuthError,
  NoSpeechError,
  InvalidSummaryError,
} from './groq.js'

const MAX_AUDIO_BYTES = 3 * 1024 * 1024
const MAX_BODY_BYTES = 5 * 1024 * 1024
const MAX_LIST_LIMIT = 100
const RATE_WINDOW_MS = 60 * 60 * 1000
const DEFAULT_RATE_LIMIT_PER_HOUR = 20
const CLIENT_NOTE_ID_PATTERN = /^note-\d{1,16}-[0-9a-fA-F]{4}$/
const ISO_8601_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/

const REDACT_PATHS = [
  'req.headers["x-groq-key"]',
  'req.headers["X-Groq-Key"]',
  'req.headers["x-notes-token"]',
  'req.headers["X-Notes-Token"]',
  'headers["x-groq-key"]',
  'headers["X-Groq-Key"]',
  'headers["x-notes-token"]',
  'headers["X-Notes-Token"]',
]

class HttpError extends Error {
  constructor(statusCode, code, message) {
    super(message)
    this.name = 'HttpError'
    this.statusCode = statusCode
    this.code = code
  }
}

function redactTokenQuery(url) {
  if (typeof url !== 'string') {
    return url
  }
  return url.replace(/([?&]token=)[^&#]*/gi, '$1[REDACTED]')
}

function redactRequestSerializer(request) {
  const headers = request && request.headers ? request.headers : {}
  const socket = request && request.socket ? request.socket : undefined
  return {
    method: request && request.method,
    url: redactTokenQuery(request && request.url),
    host: headers.host,
    remoteAddress: request && request.ip,
    remotePort: socket ? socket.remotePort : undefined,
  }
}

function normalizeLogger(logger) {
  if (!logger) {
    return false
  }
  if (logger === true) {
    return {
      level: 'info',
      redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
      serializers: { req: redactRequestSerializer },
    }
  }
  if (typeof logger !== 'object') {
    return false
  }
  const existing = logger.redact
  const serializers = { ...(logger.serializers || {}), req: redactRequestSerializer }
  if (Array.isArray(existing)) {
    return {
      ...logger,
      serializers,
      redact: {
        paths: [...new Set([...REDACT_PATHS, ...existing])],
        censor: '[REDACTED]',
      },
    }
  }
  if (existing && typeof existing === 'object') {
    const existingPaths = Array.isArray(existing.paths) ? existing.paths : []
    return {
      ...logger,
      serializers,
      redact: {
        ...existing,
        paths: [...new Set([...REDACT_PATHS, ...existingPaths])],
        censor: existing.censor || '[REDACTED]',
      },
    }
  }
  return {
    ...logger,
    serializers,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
  }
}

function buildClock(clock) {
  if (clock && typeof clock.now === 'function') {
    return () => {
      const value = clock.now()
      return value instanceof Date ? value : new Date(value)
    }
  }
  if (typeof clock === 'function') {
    return () => {
      const value = clock()
      return value instanceof Date ? value : new Date(value)
    }
  }
  return () => new Date()
}

export function createRateLimiter({ limit, windowMs, getNow }) {
  const buckets = new Map()
  let lastPruneAt = getNow().getTime()

  function prune(nowMs) {
    if (nowMs - lastPruneAt < windowMs) {
      return
    }
    for (const [key, bucket] of buckets) {
      if (nowMs - bucket.windowStart >= windowMs) {
        buckets.delete(key)
      }
    }
    lastPruneAt = nowMs
  }

  function allow(ip) {
    if (!Number.isFinite(limit) || limit <= 0) {
      return true
    }
    const key = ip || 'unknown'
    const nowMs = getNow().getTime()
    prune(nowMs)
    const bucket = buckets.get(key)
    if (!bucket || nowMs - bucket.windowStart >= windowMs) {
      buckets.set(key, { windowStart: nowMs, count: 1 })
      return true
    }
    if (bucket.count >= limit) {
      return false
    }
    bucket.count += 1
    return true
  }

  return {
    allow,
    bucketCount: () => buckets.size,
  }
}

function sendError(reply, statusCode, code, message) {
  return reply.code(statusCode).send({ error: { code, message } })
}

function decodeBase64Audio(value) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length % 4 !== 0 ||
    !BASE64_PATTERN.test(value)
  ) {
    return null
  }
  return Buffer.from(value, 'base64')
}

function validateCreateBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Body must be a JSON object' }
  }
  const { clientNoteId, recordedAt, audioBase64 } = body
  if (
    typeof clientNoteId !== 'string' ||
    !CLIENT_NOTE_ID_PATTERN.test(clientNoteId)
  ) {
    return { error: 'clientNoteId must match note-<epochMs>-<4 hex chars>' }
  }
  if (
    typeof recordedAt !== 'string' ||
    !ISO_8601_PATTERN.test(recordedAt) ||
    Number.isNaN(Date.parse(recordedAt))
  ) {
    return { error: 'recordedAt must be an ISO 8601 timestamp' }
  }
  const audio = decodeBase64Audio(audioBase64)
  if (!audio) {
    return { error: 'audioBase64 must be valid base64 audio' }
  }
  return { value: { clientNoteId, recordedAt, audio } }
}

function mapProcessingError(err) {
  if (err instanceof HttpError) {
    return {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
    }
  }
  if (err instanceof GroqAuthError) {
    return {
      statusCode: 401,
      code: 'GROQ_KEY_INVALID',
      message: 'Groq API key was rejected',
    }
  }
  if (err instanceof NoSpeechError) {
    return {
      statusCode: 422,
      code: 'UNDECODABLE_AUDIO',
      message: 'No speech transcript could be produced',
    }
  }
  if (err instanceof AudioFormatError) {
    return {
      statusCode: 422,
      code: 'UNDECODABLE_AUDIO',
      message: 'Could not decode audio',
    }
  }
  if (err instanceof InvalidSummaryError || err instanceof GroqError) {
    return {
      statusCode: 502,
      code: 'GROQ_FAILED',
      message: 'Groq request failed after retries',
    }
  }
  return {
    statusCode: 500,
    code: 'INTERNAL',
    message: 'Internal server error',
  }
}

function sendOutcome(reply, outcome, successStatusCode) {
  if (outcome && outcome.ok) {
    return reply.code(successStatusCode).send({ note: outcome.note })
  }
  const statusCode = outcome?.statusCode ?? 500
  const error = outcome?.error ?? {
    code: 'INTERNAL',
    message: 'Internal server error',
  }
  return sendError(reply, statusCode, error.code, error.message)
}

export function buildApp({
  config = {},
  store,
  groq,
  clock,
  logger,
} = {}) {
  const app = Fastify({
    logger: normalizeLogger(logger),
    trustProxy: '127.0.0.1',
    bodyLimit: MAX_BODY_BYTES,
  })

  const getNow = buildClock(clock)
  const notesToken =
    typeof config.notesToken === 'string' ? config.notesToken.trim() : ''
  const dataDir = config.dataDir || './data'
  const renderPage = () => renderNotesPage()

  function isNotesAuthorized(request) {
    if (!notesToken) return true
    const header = request.headers['x-notes-token']
    const query = request.query ? request.query.token : undefined
    const supplied =
      typeof header === 'string' && header.trim()
        ? header.trim()
        : typeof query === 'string' && query.trim()
          ? query.trim()
          : ''
    if (!supplied) return false
    const left = Buffer.from(supplied)
    const right = Buffer.from(notesToken)
    if (left.length !== right.length) return false
    return timingSafeEqual(left, right)
  }
  const rateLimitPerHour = config.rateLimitPerHour ?? DEFAULT_RATE_LIMIT_PER_HOUR
  const rateLimiter = createRateLimiter({
    limit: rateLimitPerHour,
    windowMs: RATE_WINDOW_MS,
    getNow,
  })
  const inFlight = new Map()

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof HttpError) {
      return sendError(reply, err.statusCode, err.code, err.message)
    }
    const statusCode =
      typeof err.statusCode === 'number' ? err.statusCode : 500
    if (statusCode === 413) {
      return sendError(reply, 413, 'TOO_LARGE', 'Request payload is too large')
    }
    if (statusCode === 400 || statusCode === 415) {
      return sendError(reply, 400, 'INVALID_BODY', 'Malformed request body')
    }
    request.log.error(
      { errorCode: err.code || 'INTERNAL', statusCode },
      'unexpected request error',
    )
    return sendError(reply, 500, 'INTERNAL', 'Internal server error')
  })

  app.setNotFoundHandler((request, reply) => {
    return sendError(reply, 404, 'NOT_FOUND', 'Route not found')
  })

  app.get('/health', async () => ({ ok: true }))

  app.get('/', async (request, reply) => {
    return reply.type('text/html; charset=utf-8').send(renderPage())
  })

  app.get('/notes', async (request, reply) => {
    const accept =
      typeof request.headers.accept === 'string' ? request.headers.accept : ''
    if (accept.includes('text/html')) {
      return reply.type('text/html; charset=utf-8').send(renderPage())
    }
    if (!isNotesAuthorized(request)) {
      return sendError(reply, 401, 'UNAUTHORIZED', 'A valid notes token is required')
    }
    let limit = MAX_LIST_LIMIT
    const rawLimit = request.query ? request.query.limit : undefined
    if (rawLimit !== undefined) {
      if (typeof rawLimit !== 'string' || !/^[1-9]\d*$/.test(rawLimit)) {
        return sendError(
          reply,
          400,
          'INVALID_BODY',
          'limit must be a positive integer',
        )
      }
      const parsed = Number(rawLimit)
      if (!Number.isSafeInteger(parsed) || parsed < 1) {
        return sendError(
          reply,
          400,
          'INVALID_BODY',
          'limit must be a positive integer',
        )
      }
      limit = Math.min(parsed, MAX_LIST_LIMIT)
    }
    const notes = store.list({ limit, status: 'ready' })
    return reply.code(200).send({ notes })
  })

  async function processNote({
    clientNoteId,
    audio,
    apiKey,
    createdAt,
    log,
  }) {
    const startedAt = Date.now()
    const tmpDir = join(dataDir, 'tmp')
    const failedDir = join(dataDir, 'failed')
    const tmpPath = join(tmpDir, `${clientNoteId}.opus`)
    const failedPath = join(failedDir, `${clientNoteId}.opus`)

    try {
      mkdirSync(tmpDir, { recursive: true })
      writeFileSync(tmpPath, audio)

      let decoded
      try {
        decoded = decodeToWav(audio)
      } catch (err) {
        if (err instanceof AudioFormatError) {
          throw err
        }
        throw new AudioFormatError('Could not decode audio')
      }
      if (decoded.pcmBytes <= 0) {
        throw new AudioFormatError('No audio samples decoded')
      }

      const transcript = await groq.transcribe(decoded.wav, apiKey)
      const { title, summary } = await groq.summarize(transcript, apiKey)
      const note = store.markReady(clientNoteId, {
        title,
        summary,
        transcript,
        language: 'en',
        createdAt,
      })
      if (!note) {
        throw new Error('Note row disappeared during processing')
      }
      try {
        rmSync(failedPath, { force: true })
      } catch {
        // Keeping a stale failed file is not worth failing a ready note.
      }
      log.info(
        {
          clientNoteId,
          durationMs: Date.now() - startedAt,
          status: 'ready',
        },
        'note ready',
      )
      return { ok: true, note }
    } catch (err) {
      const mapped = mapProcessingError(err)
      try {
        store.markFailed(clientNoteId)
      } catch {
        // Best effort status update.
      }
      try {
        mkdirSync(failedDir, { recursive: true })
        try {
          renameSync(tmpPath, failedPath)
        } catch {
          writeFileSync(failedPath, audio)
        }
      } catch {
        // Best effort audio retention.
      }
      log.warn(
        {
          clientNoteId,
          durationMs: Date.now() - startedAt,
          statusCode: mapped.statusCode,
          code: mapped.code,
        },
        'note failed',
      )
      return {
        ok: false,
        statusCode: mapped.statusCode,
        error: { code: mapped.code, message: mapped.message },
      }
    } finally {
      rmSync(tmpPath, { force: true })
    }
  }

  app.post('/notes', async (request, reply) => {
    const rawKey = request.headers['x-groq-key']
    const apiKey = typeof rawKey === 'string' ? rawKey.trim() : ''
    if (!apiKey) {
      return sendError(
        reply,
        428,
        'GROQ_KEY_MISSING',
        'The X-Groq-Key header is required',
      )
    }
    if (!rateLimiter.allow(request.ip)) {
      return sendError(
        reply,
        429,
        'RATE_LIMITED',
        'Too many notes from this IP, try again later',
      )
    }

    const validation = validateCreateBody(request.body)
    if (validation.error) {
      return sendError(reply, 400, 'INVALID_BODY', validation.error)
    }
    const { clientNoteId, recordedAt, audio } = validation.value
    if (audio.length > MAX_AUDIO_BYTES) {
      return sendError(
        reply,
        413,
        'TOO_LARGE',
        'Decoded audio exceeds the 3 MB limit',
      )
    }

    const existing = store.findByClientNoteId(clientNoteId)
    if (existing && existing.status === 'ready') {
      request.log.info(
        { clientNoteId, status: 'duplicate-ready' },
        'duplicate note',
      )
      return reply.code(200).send({ note: existing })
    }

    const active = inFlight.get(clientNoteId)
    if (active) {
      request.log.info(
        { clientNoteId, status: 'duplicate-waiting' },
        'duplicate note waiting',
      )
      const outcome = await active
      return sendOutcome(reply, outcome, 200)
    }

    const createdAt = getNow().toISOString()
    if (existing) {
      const restarted = store.restartProcessing(clientNoteId, {
        recordedAt,
        createdAt,
      })
      if (!restarted) {
        const current = store.findByClientNoteId(clientNoteId)
        if (current && current.status === 'ready') {
          return reply.code(200).send({ note: current })
        }
        return sendError(
          reply,
          500,
          'INTERNAL',
          'Could not restart note processing',
        )
      }
    } else {
      try {
        store.insertProcessing({ clientNoteId, recordedAt, createdAt })
      } catch (err) {
        const raced = store.findByClientNoteId(clientNoteId)
        if (raced && raced.status === 'ready') {
          return reply.code(200).send({ note: raced })
        }
        if (!raced || !store.restartProcessing(clientNoteId, { recordedAt, createdAt })) {
          return sendError(reply, 500, 'INTERNAL', 'Could not create note')
        }
      }
    }

    let settle
    const outcomePromise = new Promise((resolve) => {
      settle = resolve
    })
    inFlight.set(clientNoteId, outcomePromise)

    let outcome
    try {
      outcome = await processNote({
        clientNoteId,
        audio,
        apiKey,
        createdAt,
        log: request.log,
      })
    } catch (err) {
      const mapped = mapProcessingError(err)
      try {
        store.markFailed(clientNoteId)
      } catch {
        // Best effort status update.
      }
      outcome = {
        ok: false,
        statusCode: mapped.statusCode,
        error: { code: mapped.code, message: mapped.message },
      }
    } finally {
      inFlight.delete(clientNoteId)
      if (outcome) {
        settle(outcome)
      } else {
        settle({
          ok: false,
          statusCode: 500,
          error: { code: 'INTERNAL', message: 'Internal server error' },
        })
      }
    }

    return sendOutcome(reply, outcome, 201)
  })

  return app
}
