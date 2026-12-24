import type { Note } from './note.js'
import type { ClassifiedError } from './notes.js'

export const METHODS = {
  AUDIO_CHUNK: 'AUDIO_CHUNK',
  AUDIO_DONE: 'AUDIO_DONE',
  GET_NOTES: 'GET_NOTES'
}

export const CALL_TYPES = {
  NOTE_READY: 'NOTE_READY'
}

export interface AudioChunkParams {
  clientNoteId: string
  seq: number
  total: number
  data: string
}

export interface AudioDoneParams {
  clientNoteId: string
  recordedAt: string
  total: number
}

export interface AudioChunkReply {
  ok?: boolean
  error?: ClassifiedError
}

export interface AudioDoneReply {
  note?: Note
  error?: ClassifiedError
}

export interface GetNotesReply {
  notes: Note[]
}

export interface NoteReadyMessage {
  type: string
  note: Note
}

export interface ProcessingParams {
  clientNoteId: string
  path: string
  recordedAt: string
  queueIndex?: number
  queueTotal?: number
}

export interface NotePageParams {
  mode: string
  note: Note
}
