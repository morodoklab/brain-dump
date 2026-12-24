import { readFileSync, rmSync, statSync } from '@zos/fs'
import { CHUNK_SIZE, chunkToBase64, splitChunks } from '../shared/chunk.js'
import { METHODS } from '../shared/messages.js'
import type { AudioChunkReply, AudioDoneReply } from '../shared/messages.js'
import type { Note } from '../shared/note.js'
import type { ClassifiedError } from '../shared/notes.js'
import {
  MAX_CACHED_NOTES,
  OFFLINE_MESSAGE,
  classifyError,
  formatSyncProgress,
  mergeNote,
  parseNote,
  toCacheNote
} from '../shared/notes.js'
import type { PendingNote } from '../shared/pending.js'
import {
  removePending,
  setPendingStatus
} from '../shared/pending.js'
import {
  loadNotesCache,
  loadPending,
  saveNotesCache,
  savePending
} from './storage.js'

export interface RequestOptions {
  timeout?: number
}

export interface RequestPage {
  request<T>(
    data: { method: string; params: Record<string, any> },
    options?: RequestOptions
  ): Promise<T>
}

export interface SendProgress {
  phase: 'reading' | 'sending' | 'transcribing'
  sent: number
  total: number
  message: string
}

export interface SyncProgress extends SendProgress {
  noteIndex: number
  noteTotal: number
}

export type SendOutcome =
  | { kind: 'success'; note: Note }
  | { kind: 'offline'; message: string }
  | { kind: 'error'; error: ClassifiedError }
  | { kind: 'cancelled' }

export interface SendCallbacks {
  onProgress?: (progress: SendProgress) => void
  onSuccess?: (note: Note) => void
}

export interface SyncCallbacks {
  onProgress?: (progress: SyncProgress) => void
  onBanner?: (text: string) => void
  onNoteSynced?: (note: Note) => void
  onNoteFailed?: (entry: PendingNote, error: ClassifiedError) => void
  shouldContinue?: () => boolean
}

export interface SyncSummary {
  started: boolean
  sent: number
  failed: number
  stopped: string | null
}

export function deleteRecordingFile(path: string): void {
  if (!path) return
  try {
    const stat = statSync({ path })
    if (stat) rmSync({ path })
  } catch (error) {
    // Missing files are already gone.
  }
}

function asErrorInfo(raw: unknown): ClassifiedError {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>
    const kind = obj.kind
    if (
      (kind === 'config' || kind === 'retryable' || kind === 'permanent') &&
      typeof obj.message === 'string'
    ) {
      return {
        kind: kind,
        code: typeof obj.code === 'string' && obj.code ? obj.code : 'ERROR',
        message: obj.message
      }
    }
    if (typeof obj.code === 'string' && obj.code) {
      const classified = classifyError(null, obj.code)
      if (typeof obj.message === 'string' && obj.message) {
        return {
          kind: classified.kind,
          code: obj.code,
          message: obj.message
        }
      }
      return classified
    }
  }
  return classifyError(null, 'UNKNOWN')
}

function readRecording(
  path: string
): { ok: true; chunks: Uint8Array[] } | { ok: false; error: ClassifiedError } {
  try {
    const stat = statSync({ path })
    if (!stat) {
      return {
        ok: false,
        error: {
          kind: 'permanent',
          code: 'LOCAL_FILE_MISSING',
          message: 'Recording file is missing. Discard it.'
        }
      }
    }
    if (stat.size <= 0) {
      return {
        ok: false,
        error: {
          kind: 'permanent',
          code: 'LOCAL_FILE_EMPTY',
          message: 'Recording is empty. Discard it.'
        }
      }
    }
    const raw = readFileSync({ path })
    if (!raw || typeof raw === 'string') {
      return {
        ok: false,
        error: {
          kind: 'permanent',
          code: 'LOCAL_READ_FAILED',
          message: 'Recording could not be read. Discard it.'
        }
      }
    }
    const bytes = new Uint8Array(raw as ArrayBuffer)
    if (bytes.length <= 0) {
      return {
        ok: false,
        error: {
          kind: 'permanent',
          code: 'LOCAL_FILE_EMPTY',
          message: 'Recording is empty. Discard it.'
        }
      }
    }
    const chunks = splitChunks(bytes, CHUNK_SIZE)
    if (chunks.length === 0) {
      return {
        ok: false,
        error: {
          kind: 'permanent',
          code: 'LOCAL_FILE_EMPTY',
          message: 'Recording is empty. Discard it.'
        }
      }
    }
    return { ok: true, chunks }
  } catch (error) {
    return {
      ok: false,
      error: {
        kind: 'permanent',
        code: 'LOCAL_READ_FAILED',
        message: 'Recording could not be read. Discard it.'
      }
    }
  }
}

export function applyNoteReady(note: Note): void {
  const pending = loadPending()
  const matching = pending.filter((item) => item.clientNoteId === note.clientNoteId)
  if (matching.length > 0) {
    savePending(removePending(pending, note.clientNoteId))
    matching.forEach((item) => deleteRecordingFile(item.path))
  }
  const cache = loadNotesCache()
  const cached = toCacheNote(note)
  saveNotesCache(mergeNote(cache, cached, MAX_CACHED_NOTES))
}

export function sendSingleNote(
  page: RequestPage,
  entry: PendingNote,
  callbacks: SendCallbacks = {},
  shouldContinue?: () => boolean
): Promise<SendOutcome> {
  const keepGoing = typeof shouldContinue === 'function' ? shouldContinue : () => true
  const report = (progress: SendProgress) => {
    if (callbacks.onProgress) callbacks.onProgress(progress)
  }

  const reading = readRecording(entry.path)
  if (!reading.ok) {
    return Promise.resolve({ kind: 'error', error: reading.error })
  }
  const chunks = reading.chunks
  const total = chunks.length
  report({ phase: 'reading', sent: 0, total: total, message: 'Reading recording...' })

  const finishSuccess = (rawNote: unknown): SendOutcome => {
    const note = parseNote(rawNote)
    if (!note) {
      return {
        kind: 'error',
        error: {
          kind: 'retryable',
          code: 'BAD_REPLY',
          message: 'Unexpected reply from backend. Try again.'
        }
      }
    }
    applyNoteReady(note)
    if (callbacks.onSuccess) callbacks.onSuccess(note)
    return { kind: 'success', note: note }
  }

  const sendDone = (): Promise<SendOutcome> => {
    if (!keepGoing()) return Promise.resolve({ kind: 'cancelled' })
    report({ phase: 'transcribing', sent: total, total: total, message: 'Transcribing...' })
    return page
      .request<AudioDoneReply>(
        {
          method: METHODS.AUDIO_DONE,
          params: {
            clientNoteId: entry.clientNoteId,
            recordedAt: entry.recordedAt,
            total: total
          }
        },
        { timeout: 120000 }
      )
      .then(
        (reply): SendOutcome => {
          const data = reply || {}
          if (data.error) return { kind: 'error', error: asErrorInfo(data.error) }
          if (!data.note) {
            return {
              kind: 'error',
              error: {
                kind: 'retryable',
                code: 'BAD_REPLY',
                message: 'Unexpected reply from side service. Try again.'
              }
            }
          }
          return finishSuccess(data.note)
        },
        (): SendOutcome => ({ kind: 'offline', message: OFFLINE_MESSAGE })
      )
  }

  const sendChunk = (seq: number): Promise<SendOutcome> => {
    if (seq >= total) return sendDone()
    if (!keepGoing()) return Promise.resolve({ kind: 'cancelled' })
    const data = chunkToBase64(chunks[seq])
    return page
      .request<AudioChunkReply>({
        method: METHODS.AUDIO_CHUNK,
        params: {
          clientNoteId: entry.clientNoteId,
          seq: seq,
          total: total,
          data: data
        }
      })
      .then(
        (reply): SendOutcome | Promise<SendOutcome> => {
          const response = reply || {}
          if (response.error) {
            return { kind: 'error', error: asErrorInfo(response.error) }
          }
          if (response.ok === false) {
            return { kind: 'error', error: asErrorInfo(undefined) }
          }
          report({
            phase: 'sending',
            sent: seq + 1,
            total: total,
            message: 'Sending ' + (seq + 1) + ' / ' + total
          })
          return sendChunk(seq + 1)
        },
        (): SendOutcome => ({ kind: 'offline', message: OFFLINE_MESSAGE })
      )
  }

  return sendChunk(0)
}

let syncRunning = false

export function isSyncRunning(): boolean {
  return syncRunning
}

export function syncPending(
  page: RequestPage,
  callbacks: SyncCallbacks = {}
): Promise<SyncSummary> {
  if (syncRunning) {
    return Promise.resolve({ started: false, sent: 0, failed: 0, stopped: 'already' })
  }
  const keepGoing = typeof callbacks.shouldContinue === 'function' ? callbacks.shouldContinue : () => true
  const banner = (text: string) => {
    if (callbacks.onBanner) callbacks.onBanner(text)
  }
  const pending = loadPending().filter((item) => item.status === 'pending')
  if (pending.length === 0 || !keepGoing()) {
    return Promise.resolve({ started: false, sent: 0, failed: 0, stopped: null })
  }

  syncRunning = true
  let sent = 0
  let failed = 0
  let stopped: string | null = null
  let index = 0

  const finish = (): SyncSummary => {
    syncRunning = false
    return { started: true, sent: sent, failed: failed, stopped: stopped }
  }

  const next = (): Promise<SyncSummary> => {
    if (!keepGoing()) {
      stopped = 'cancelled'
      banner('')
      return Promise.resolve(finish())
    }
    if (index >= pending.length) {
      banner('')
      return Promise.resolve(finish())
    }
    const entry = pending[index]
    const noteIndex = index + 1
    const noteTotal = pending.length
    banner(formatSyncProgress(noteIndex, noteTotal, 'reading', 0, 0))
    return sendSingleNote(
      page,
      entry,
      {
        onProgress: (progress) => {
          if (!callbacks.onProgress) return
          callbacks.onProgress({
            phase: progress.phase,
            sent: progress.sent,
            total: progress.total,
            message: progress.message,
            noteIndex: noteIndex,
            noteTotal: noteTotal
          })
        },
        onSuccess: callbacks.onNoteSynced
      },
      keepGoing
    )
      .then((outcome): SyncSummary | Promise<SyncSummary> => {
        if (outcome.kind === 'success') {
          sent += 1
          index += 1
          return next()
        }
        if (outcome.kind === 'cancelled') {
          stopped = 'cancelled'
          banner('')
          return finish()
        }
        if (outcome.kind === 'offline') {
          stopped = 'offline'
          banner('Waiting for phone')
          return finish()
        }
        const error = outcome.error
        if (callbacks.onNoteFailed) callbacks.onNoteFailed(entry, error)
        if (error.kind === 'permanent') {
          const fresh = loadPending()
          savePending(setPendingStatus(fresh, entry.clientNoteId, 'failed'))
          failed += 1
          index += 1
          return next()
        }
        stopped = error.kind === 'config' ? 'config' : 'retryable'
        banner(error.message)
        return finish()
      })
      .catch((): SyncSummary => {
        stopped = 'offline'
        banner('Waiting for phone')
        return finish()
      })
  }

  return next()
}
