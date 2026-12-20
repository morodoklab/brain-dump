import { BaseSideService } from '@zeppos/zml/base-side'
import { BACKEND_URL } from '../shared/config.js'

// TEMPORARY Task 3 probe handler.
// Reassembles AUDIO_CHUNK data and posts it to POST /dev/capture, replying with
// { bytes }. Replaced in Task 8 by the real /notes upload and BYOK flow.
interface PendingEntry {
  total: number
  received: number
  chunks: Array<BufferLike | null>
}

const pending: Record<string, PendingEntry> = {}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

function normalizeBody(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>
      return {}
    } catch (error) {
      return {}
    }
  }
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>
  return {}
}

function replyErrorBody(body: Record<string, unknown>, fallback: string): string {
  const error = body.error
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message)
  }
  if (typeof error === 'string') return error
  return fallback
}

function doneError(res: (error: any, data: any) => void, code: string, message: string) {
  res(null, { error: { kind: 'probe', code, message } })
}

function postCapture(audioBase64: string): Promise<Record<string, unknown>> {
  return fetch({
    url: BACKEND_URL + '/dev/capture',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioBase64 })
  }).then((response) => {
    const body = normalizeBody(response ? response.body : undefined)
    const status = response && typeof response.status === 'number' ? response.status : 200
    if (status < 200 || status >= 300) {
      const message = replyErrorBody(body, 'Backend returned HTTP ' + status)
      throw new Error(message + ' (HTTP ' + status + ')')
    }
    if (body.error) {
      throw new Error(replyErrorBody(body, 'Backend rejected the capture'))
    }
    return body
  })
}

AppSideService(
  BaseSideService({
    onInit() {},

    onRequest(req, res) {
      const method = req.method
      const params = req.params || {}

      if (method === 'AUDIO_CHUNK') {
        const clientNoteId = params.clientNoteId
        const seq = params.seq
        const total = params.total
        const data = params.data

        if (typeof clientNoteId !== 'string' || clientNoteId.length === 0) {
          res({ message: 'clientNoteId is required' }, null)
          return
        }
        if (!isInteger(total) || total <= 0) {
          res({ message: 'total must be a positive integer' }, null)
          return
        }
        if (!isInteger(seq) || seq < 0 || seq >= total) {
          res({ message: 'seq must be an integer in [0, total)' }, null)
          return
        }
        if (typeof data !== 'string' || data.length === 0) {
          res({ message: 'chunk data is required' }, null)
          return
        }
        if (data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
          res({ message: 'chunk data is not valid base64' }, null)
          return
        }

        let chunk: BufferLike
        try {
          chunk = Buffer.from(data, 'base64')
          if (!chunk || chunk.length === 0) throw new Error('empty chunk')
        } catch (error) {
          res({ message: 'chunk data did not decode' }, null)
          return
        }

        let entry = pending[clientNoteId]
        if (seq === 0) {
          entry = {
            total,
            received: 0,
            chunks: new Array<BufferLike | null>(total).fill(null)
          }
          pending[clientNoteId] = entry
        } else if (!entry) {
          res({ message: 'no upload in progress for clientNoteId' }, null)
          return
        }
        if (entry.total !== total) {
          res({ message: 'total does not match upload in progress' }, null)
          return
        }
        if (entry.chunks[seq] === null) {
          entry.received += 1
        }
        entry.chunks[seq] = chunk
        res(null, { ok: true })
        return
      }

      if (method === 'AUDIO_DONE') {
        const clientNoteId = params.clientNoteId
        const total = params.total

        if (typeof clientNoteId !== 'string' || clientNoteId.length === 0) {
          doneError(res, 'INVALID_DONE', 'clientNoteId is required')
          return
        }
        if (!isInteger(total) || total <= 0) {
          doneError(res, 'INVALID_DONE', 'total must be a positive integer')
          return
        }

        const entry = pending[clientNoteId]
        delete pending[clientNoteId]
        if (!entry) {
          doneError(res, 'NO_AUDIO', 'No audio chunks received for ' + clientNoteId)
          return
        }
        if (entry.total !== total) {
          doneError(res, 'TOTAL_MISMATCH', 'total does not match received chunks')
          return
        }
        if (entry.received !== entry.total) {
          doneError(
            res,
            'INCOMPLETE_AUDIO',
            'Received ' + entry.received + ' of ' + entry.total + ' chunks'
          )
          return
        }

        const parts: BufferLike[] = []
        for (let index = 0; index < entry.total; index += 1) {
          const chunk = entry.chunks[index]
          if (!chunk) {
            doneError(res, 'MISSING_CHUNK', 'Missing chunk ' + index)
            return
          }
          parts.push(chunk)
        }

        const audio = Buffer.concat(parts)
        const audioBase64 = audio.toString('base64')
        postCapture(audioBase64)
          .then((body) => {
            const bytes = body.bytes
            if (typeof bytes === 'number') {
              res(null, { bytes })
              return
            }
            doneError(res, 'BAD_REPLY', 'Backend reply did not include bytes')
          })
          .catch((error) => {
            const message = error && error.message ? String(error.message) : String(error)
            doneError(res, 'CAPTURE_FAILED', message)
          })
        return
      }

      res('unknown method: ' + String(method), null)
    },

    onCall() {},
    onRun() {},
    onDestroy() {
      Object.keys(pending).forEach((key) => {
        delete pending[key]
      })
    }
  })
)
