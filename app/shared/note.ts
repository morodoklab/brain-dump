export interface Note {
  id?: string
  clientNoteId: string
  recordedAt: string
  createdAt?: string
  title: string
  summary: string
  transcript?: string
  language?: string
  status?: string
}

export interface CachedNote {
  id?: string
  clientNoteId: string
  recordedAt: string
  title: string
  summary: string
}
