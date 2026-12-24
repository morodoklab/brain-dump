import { LocalStorage } from '@zos/storage'
import type { Note } from '../shared/note.js'
import type { PendingNote } from '../shared/pending.js'
import { parsePendingList } from '../shared/pending.js'
import { MAX_CACHED_NOTES, parseNotes, toCacheNote } from '../shared/notes.js'

const PENDING_KEY = 'pendingNotes'
const CACHE_KEY = 'notesCache'

let storageInstance: LocalStorage | null = null
let storageUnavailable = false

function getStorage(): LocalStorage | null {
  if (storageInstance) return storageInstance
  if (storageUnavailable) return null
  try {
    storageInstance = new LocalStorage()
    return storageInstance
  } catch (error) {
    storageUnavailable = true
    return null
  }
}

function readValue(key: string, fallback: unknown): unknown {
  const storage = getStorage()
  if (!storage) return fallback
  try {
    const reader = storage as unknown as {
      getItem(name: string, defaultValue?: unknown): unknown
    }
    const value = reader.getItem(key, fallback)
    if (value === undefined || value === null) return fallback
    return value
  } catch (error) {
    return fallback
  }
}

function writeValue(key: string, value: unknown): void {
  const storage = getStorage()
  if (!storage) return
  try {
    storage.setItem(key, value)
  } catch (error) {
    // Storage write failures should not crash the page.
  }
}

export function loadPending(): PendingNote[] {
  return parsePendingList(readValue(PENDING_KEY, []))
}

export function savePending(list: PendingNote[]): void {
  writeValue(PENDING_KEY, Array.isArray(list) ? list : [])
}

export function loadNotesCache(): Note[] {
  const raw = readValue(CACHE_KEY, [])
  return parseNotes(raw, MAX_CACHED_NOTES).map((note) => toCacheNote(note))
}

export function saveNotesCache(list: Note[]): void {
  const source = Array.isArray(list) ? list : []
  const compact = source.slice(0, MAX_CACHED_NOTES).map((note) => toCacheNote(note))
  writeValue(CACHE_KEY, compact)
}
