import type { CachedNote, Note } from './note.js'

export const MAX_NOTES = 100
export const MAX_CACHED_NOTES = 50
export const MAX_AUDIO_BYTES = 3 * 1024 * 1024

export const ERROR_MESSAGES = {
  configMissing: 'Add Groq API key in Zepp app settings',
  configInvalid: 'Groq API key rejected. Check settings',
  backendUrl: 'Backend URL must use HTTPS. Check the app build.',
  rateLimited: 'Too many notes right now. Try again later',
  retryable: 'Could not reach the backend. Try again.',
  tooLarge: 'Recording is too large. Discard it.',
  undecodable: 'Recording could not be transcribed. Discard it.',
  invalidBody: 'Recording was rejected. Discard it.',
  permanent: 'Recording cannot be sent. Discard it.'
}

export const OFFLINE_MESSAGE = 'Saved. Will send when phone is near'

export type ErrorKind = 'config' | 'retryable' | 'permanent'

export interface ClassifiedError {
  kind: ErrorKind
  code: string
  message: string
}

export interface Config {
  groqApiKey: string
}

export function backendUrlError(): ClassifiedError {
  return {
    kind: 'config',
    code: 'INSECURE_BACKEND_URL',
    message: ERROR_MESSAGES.backendUrl
  }
}

export function formatSyncProgress(
  noteIndex: number,
  noteTotal: number,
  phase: string,
  sent: number,
  total: number
): string {
  const prefix = 'Sending ' + noteIndex + ' of ' + noteTotal
  if (phase === 'sending') {
    return prefix + ', chunk ' + sent + '/' + total
  }
  if (phase === 'transcribing') {
    return prefix + ', transcribing...'
  }
  return prefix
}

export function parseConfig(raw: unknown): Config | null {
  let value = raw
  if (typeof value === 'string') {
    if (!value.trim()) return null
    try {
      value = JSON.parse(value)
    } catch (error) {
      return null
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const key = (value as Record<string, unknown>).groqApiKey
  if (typeof key !== 'string') return null
  const trimmed = key.trim()
  if (!trimmed) return null
  return { groqApiKey: trimmed }
}

export function parseNote(raw: unknown): Note | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.clientNoteId !== 'string' || !obj.clientNoteId) return null
  if (typeof obj.recordedAt !== 'string') return null
  if (typeof obj.title !== 'string' || typeof obj.summary !== 'string') return null
  const note: Note = {
    clientNoteId: obj.clientNoteId,
    recordedAt: obj.recordedAt,
    title: obj.title,
    summary: obj.summary
  }
  if (typeof obj.id === 'string') note.id = obj.id
  if (typeof obj.createdAt === 'string') note.createdAt = obj.createdAt
  if (typeof obj.transcript === 'string') note.transcript = obj.transcript
  if (typeof obj.language === 'string') note.language = obj.language
  if (typeof obj.status === 'string') note.status = obj.status
  return note
}

export function parseNotes(raw: unknown, limit = MAX_NOTES): Note[] {
  let value = raw
  if (typeof value === 'string') {
    if (!value.trim()) return []
    try {
      value = JSON.parse(value)
    } catch (error) {
      return []
    }
  }
  if (!Array.isArray(value)) return []
  const notes: Note[] = []
  for (let index = 0; index < value.length; index += 1) {
    const note = parseNote(value[index])
    if (note) notes.push(note)
  }
  const safeLimit = typeof limit === 'number' && limit >= 0 ? Math.floor(limit) : notes.length
  return notes.slice(0, safeLimit)
}

export function toCacheNote(note: Note): CachedNote {
  const cached: CachedNote = {
    clientNoteId: note.clientNoteId,
    recordedAt: note.recordedAt,
    title: note.title,
    summary: note.summary
  }
  if (note.id) cached.id = note.id
  return cached
}

export function toStoredNote(note: Note): Note {
  const stored: Note = toCacheNote(note)
  if (note.id) stored.id = note.id
  if (note.createdAt) stored.createdAt = note.createdAt
  return stored
}

export function mergeNote<T extends { clientNoteId: string }>(
  list: T[],
  note: T,
  limit: number
): T[] {
  const source = Array.isArray(list) ? list : []
  const rest = source.filter(
    (item) => item && item.clientNoteId !== note.clientNoteId
  )
  const merged = [note].concat(rest)
  const safeLimit = typeof limit === 'number' && limit >= 0 ? Math.floor(limit) : merged.length
  return merged.slice(0, safeLimit)
}

export function mergeNoteLists<T extends { clientNoteId: string; recordedAt: string }>(
  local: T[],
  remote: T[],
  limit: number = MAX_CACHED_NOTES
): T[] {
  const safeLocal = Array.isArray(local) ? local : []
  const safeRemote = Array.isArray(remote) ? remote : []
  const combined: T[] = []
  const indexById: Record<string, number> = {}
  const append = (list: T[]) => {
    for (let index = 0; index < list.length; index += 1) {
      const note = list[index]
      if (!note || typeof note.clientNoteId !== 'string' || !note.clientNoteId) {
        continue
      }
      const key = note.clientNoteId
      if (Object.prototype.hasOwnProperty.call(indexById, key)) {
        combined[indexById[key]] = note
      } else {
        indexById[key] = combined.length
        combined.push(note)
      }
    }
  }
  append(safeLocal)
  append(safeRemote)
  const sorted = sortNotesNewestFirst(combined)
  const safeLimit =
    typeof limit === 'number' && limit >= 0 ? Math.floor(limit) : sorted.length
  return sorted.slice(0, safeLimit)
}

export function sortNotesNewestFirst<T extends { recordedAt: string }>(
  list: T[]
): T[] {
  const decorated = list.map((note, index) => ({
    note,
    index,
    time: Date.parse(note.recordedAt)
  }))
  decorated.sort((a, b) => {
    const aTime = a.time !== a.time ? -Infinity : a.time
    const bTime = b.time !== b.time ? -Infinity : b.time
    if (bTime !== aTime) return bTime - aTime
    return a.index - b.index
  })
  return decorated.map((item) => item.note)
}

export function classifyError(
  status?: number | null,
  code?: string | null
): ClassifiedError {
  const normalizedCode = typeof code === 'string' ? code.trim().toUpperCase() : ''
  const numericStatus = typeof status === 'number' ? status : 0

  if (normalizedCode === 'GROQ_KEY_MISSING' || numericStatus === 428) {
    return {
      kind: 'config',
      code: 'GROQ_KEY_MISSING',
      message: ERROR_MESSAGES.configMissing
    }
  }
  if (normalizedCode === 'GROQ_KEY_INVALID' || numericStatus === 401) {
    return {
      kind: 'config',
      code: 'GROQ_KEY_INVALID',
      message: ERROR_MESSAGES.configInvalid
    }
  }
  if (normalizedCode === 'RATE_LIMITED' || numericStatus === 429) {
    return {
      kind: 'retryable',
      code: 'RATE_LIMITED',
      message: ERROR_MESSAGES.rateLimited
    }
  }
  if (normalizedCode === 'INVALID_BODY' || numericStatus === 400) {
    return {
      kind: 'permanent',
      code: 'INVALID_BODY',
      message: ERROR_MESSAGES.invalidBody
    }
  }
  if (normalizedCode === 'TOO_LARGE' || numericStatus === 413) {
    return {
      kind: 'permanent',
      code: 'TOO_LARGE',
      message: ERROR_MESSAGES.tooLarge
    }
  }
  if (normalizedCode === 'UNDECODABLE_AUDIO' || numericStatus === 422) {
    return {
      kind: 'permanent',
      code: 'UNDECODABLE_AUDIO',
      message: ERROR_MESSAGES.undecodable
    }
  }

  let fallbackCode = normalizedCode
  if (!fallbackCode) {
    if (numericStatus > 0) {
      fallbackCode = 'HTTP_' + numericStatus
    } else {
      fallbackCode = 'NETWORK'
    }
  }
  return {
    kind: 'retryable',
    code: fallbackCode,
    message: ERROR_MESSAGES.retryable
  }
}

export function isHttpsUrl(url: string, allowDev = false): boolean {
  if (typeof url !== 'string') return false
  const trimmed = url.trim()
  if (/^https:\/\/[^\s/]+/i.test(trimmed)) return true
  if (
    allowDev &&
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(trimmed)
  ) {
    return true
  }
  return false
}

export function isAllowedBackendUrl(url: string, isDevBuild: boolean): boolean {
  if (typeof url !== 'string') return false
  const trimmed = url.trim()
  if (/^https:\/\/[^\s/]+/i.test(trimmed)) return true
  if (isDevBuild && /^http:\/\/[^\s/]+/i.test(trimmed)) return true
  return false
}
