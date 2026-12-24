import { BaseSideService, settingsLib } from '@zeppos/zml/base-side'
import { BACKEND_URL, IS_DEV_BUILD, NOTES_TOKEN } from '../shared/config.js'
import { CALL_TYPES, METHODS } from '../shared/messages.js'
import type { Note } from '../shared/note.js'
import type { ClassifiedError } from '../shared/notes.js'
import {
  MAX_AUDIO_BYTES,
  MAX_NOTES,
  backendUrlError,
  classifyError,
  isAllowedBackendUrl,
  mergeNote,
  parseConfig,
  parseNote,
  parseNotes,
  toCacheNote,
  toStoredNote
} from '../shared/notes.js'

const STALE_MS = 5 * 60 * 1000
const MAX_CHUNK_BYTES = 3072
const MAX_CHUNKS = 2048

interface PendingUpload {
  total: number
  received: number
  chunks: Array<BufferLike | null>
  bytes: number
  lastActivity: number
}

const pending: Record<string, PendingUpload> = {}

function pruneStale(now: number): void {
  const keys = Object.keys(pending)
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index]
    if (now - pending[key].lastActivity > STALE_MS) {
      delete pending[key]
    }
  }
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

function normalizeBody(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
      return {}
    } catch (error) {
      return {}
    }
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>
  }
  return {}
}

function clientError(code: string, message: string): ClassifiedError {
  return { kind: 'retryable', code: code, message: message }
}

function bodyErrorCode(body: Record<string, unknown>): string | null {
  const error = body.error
  if (error && typeof error === 'object' && !Array.isArray(error)) {
    const code = (error as Record<string, unknown>).code
    if (typeof code === 'string' && code) return code
  }
  return null
}

function replyDoneError(res: (error: any, data: any) => void, error: ClassifiedError): void {
  res(null, { error: error })
}

function replyChunkError(res: (error: any, data: any) => void, error: ClassifiedError): void {
  res(null, { ok: false, error: error })
}

function readStoredNotes(): Note[] {
  const raw = settingsLib.getItem('notes')
  return parseNotes(raw, MAX_NOTES)
}

function pushNoteReady(service: unknown, note: Note): void {
  try {
    const caller = service as { call?: (data: unknown) => void }
    if (caller && typeof caller.call === 'function') {
      caller.call({ type: CALL_TYPES.NOTE_READY, note: toCacheNote(note) })
    }
  } catch (error) {
    // The watch may not be open; the note is still stored in settingsStorage.
  }
}

AppSideService(
  BaseSideService({
    onInit() {},

    onRequest(req, res) {
      const now = Date.now()
      pruneStale(now)
      const method = req.method
      const params = req.params || {}

      if (method === METHODS.AUDIO_CHUNK) {
        const clientNoteId = params.clientNoteId
        const seq = params.seq
        const total = params.total
        const data = params.data

        if (typeof clientNoteId !== 'string' || !clientNoteId) {
          replyChunkError(res, clientError('INVALID_CHUNK', 'Missing note id. Try again.'))
          return
        }
        if (!isInteger(total) || total <= 0 || total > MAX_CHUNKS) {
          replyChunkError(res, clientError('INVALID_CHUNK', 'Invalid upload size. Try again.'))
          return
        }
        if (!isInteger(seq) || seq < 0 || seq >= total) {
          replyChunkError(res, clientError('INVALID_CHUNK', 'Invalid chunk index. Try again.'))
          return
        }
        if (
          typeof data !== 'string' ||
          data.length === 0 ||
          data.length % 4 !== 0 ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
        ) {
          replyChunkError(res, clientError('INVALID_CHUNK', 'Invalid chunk data. Try again.'))
          return
        }

        let chunk: BufferLike
        try {
          chunk = Buffer.from(data, 'base64')
          if (!chunk || chunk.length <= 0 || chunk.length > MAX_CHUNK_BYTES) {
            throw new Error('bad chunk length')
          }
        } catch (error) {
          replyChunkError(res, clientError('INVALID_CHUNK', 'Invalid chunk data. Try again.'))
          return
        }

        let entry = pending[clientNoteId]
        if (seq === 0) {
          entry = {
            total: total,
            received: 0,
            chunks: new Array<BufferLike | null>(total).fill(null),
            bytes: 0,
            lastActivity: now
          }
          pending[clientNoteId] = entry
        } else if (!entry) {
          replyChunkError(
            res,
            clientError('NO_UPLOAD', 'No upload in progress. Try again.')
          )
          return
        }
        if (entry.total !== total) {
          replyChunkError(
            res,
            clientError('TOTAL_MISMATCH', 'Upload total changed. Try again.')
          )
          return
        }

        const previous = entry.chunks[seq]
        if (previous) {
          entry.bytes -= previous.length
        } else {
          entry.received += 1
        }
        entry.chunks[seq] = chunk
        entry.bytes += chunk.length
        entry.lastActivity = now

        if (entry.bytes > MAX_AUDIO_BYTES) {
          delete pending[clientNoteId]
          replyChunkError(res, classifyError(413, 'TOO_LARGE'))
          return
        }

        res(null, { ok: true })
        return
      }

      if (method === METHODS.AUDIO_DONE) {
        const clientNoteId = params.clientNoteId
        const recordedAt = params.recordedAt
        const total = params.total

        if (typeof clientNoteId !== 'string' || !clientNoteId) {
          replyDoneError(res, clientError('INVALID_DONE', 'Missing note id. Try again.'))
          return
        }
        if (!isInteger(total) || total <= 0) {
          replyDoneError(res, clientError('INVALID_DONE', 'Invalid upload size. Try again.'))
          return
        }
        if (typeof recordedAt !== 'string' || !recordedAt) {
          replyDoneError(res, clientError('INVALID_DONE', 'Missing recording time. Try again.'))
          return
        }

        const config = parseConfig(settingsLib.getItem('config'))
        const entry = pending[clientNoteId]
        delete pending[clientNoteId]

        if (!isAllowedBackendUrl(BACKEND_URL, IS_DEV_BUILD)) {
          replyDoneError(res, backendUrlError())
          return
        }
        if (!config) {
          replyDoneError(res, classifyError(428, 'GROQ_KEY_MISSING'))
          return
        }
        if (!entry) {
          replyDoneError(res, clientError('NO_AUDIO', 'Upload not found. Try again.'))
          return
        }
        if (entry.total !== total) {
          replyDoneError(res, clientError('TOTAL_MISMATCH', 'Upload total changed. Try again.'))
          return
        }
        if (entry.received !== entry.total) {
          replyDoneError(
            res,
            clientError(
              'INCOMPLETE_AUDIO',
              'Received ' + entry.received + ' of ' + entry.total + ' chunks. Try again.'
            )
          )
          return
        }
        if (entry.bytes > MAX_AUDIO_BYTES) {
          replyDoneError(res, classifyError(413, 'TOO_LARGE'))
          return
        }

        const parts: BufferLike[] = []
        for (let index = 0; index < entry.total; index += 1) {
          const part = entry.chunks[index]
          if (!part) {
            replyDoneError(res, clientError('MISSING_CHUNK', 'Missing chunk ' + index + '. Try again.'))
            return
          }
          parts.push(part)
        }

        let audioBase64 = ''
        try {
          audioBase64 = Buffer.concat(parts).toString('base64')
        } catch (error) {
          replyDoneError(res, clientError('ASSEMBLE_FAILED', 'Could not assemble audio. Try again.'))
          return
        }

        const body = JSON.stringify({
          clientNoteId: clientNoteId,
          recordedAt: recordedAt,
          audioBase64: audioBase64
        })

        fetch({
          url: BACKEND_URL + '/notes',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Groq-Key': config.groqApiKey
          },
          body: body
        }).then(
          (response) => {
            const status =
              response && typeof response.status === 'number' ? response.status : 200
            const replyBody = normalizeBody(response ? response.body : undefined)

            if ((status === 200 || status === 201) && replyBody.note) {
              const parsed = parseNote(replyBody.note)
              if (!parsed) {
                replyDoneError(
                  res,
                  clientError('BAD_REPLY', 'Unexpected reply from backend. Try again.')
                )
                return
              }
              const stored = toStoredNote(parsed)
              const existing = readStoredNotes()
              settingsLib.setItem(
                'notes',
                JSON.stringify(mergeNote(existing, stored, MAX_NOTES))
              )
              pushNoteReady(this, parsed)
              res(null, { note: toCacheNote(parsed) })
              return
            }

            replyDoneError(res, classifyError(status, bodyErrorCode(replyBody)))
          },
          () => {
            replyDoneError(res, classifyError(null, 'NETWORK'))
          }
        )
        return
      }

      if (method === METHODS.GET_NOTES) {
        res(null, { notes: readStoredNotes() })
        return
      }

      res({ message: 'unknown method: ' + String(method) }, null)
    },

    onCall() {},

    onRun() {
      pruneStale(Date.now())
      if (!isAllowedBackendUrl(BACKEND_URL, IS_DEV_BUILD)) return
      try {
        fetch({
          url: BACKEND_URL + '/notes?limit=100',
          headers: { 'X-Notes-Token': NOTES_TOKEN }
        }).then(
          (response) => {
            const status =
              response && typeof response.status === 'number' ? response.status : 200
            if (status < 200 || status >= 300) return
            const body = normalizeBody(response ? response.body : undefined)
            if (!Array.isArray(body.notes)) return
            const notes = parseNotes(body.notes, MAX_NOTES).map((note) => toStoredNote(note))
            settingsLib.setItem('notes', JSON.stringify(notes))
          },
          () => {
            // Offline: keep the existing mirror.
          }
        )
      } catch (error) {
        // Keep the existing mirror if fetch is unavailable.
      }
    },

    onDestroy() {
      const keys = Object.keys(pending)
      for (let index = 0; index < keys.length; index += 1) {
        delete pending[keys[index]]
      }
    }
  })
)
