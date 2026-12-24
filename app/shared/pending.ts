export const MAX_PENDING_NOTES = 20

export type PendingStatus = 'pending' | 'failed'

export interface PendingNote {
  clientNoteId: string
  path: string
  recordedAt: string
  status: PendingStatus
}

export function newClientNoteId(now: number, randomHex4: string): string {
  let hex = typeof randomHex4 === 'string' ? randomHex4.toLowerCase() : ''
  if (!/^[0-9a-f]{1,4}$/.test(hex)) hex = '0000'
  hex = ('0000' + hex).slice(-4)
  return 'note-' + Math.floor(now) + '-' + hex
}

export function generateClientNoteId(now: number = Date.now()): string {
  const hex = Math.floor(Math.random() * 0x10000).toString(16)
  return newClientNoteId(now, ('0000' + hex).slice(-4))
}

export function parsePendingList(raw: unknown): PendingNote[] {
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
  const list: PendingNote[] = []
  for (let index = 0; index < value.length; index += 1) {
    const item = value[index]
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const obj = item as Record<string, unknown>
    if (typeof obj.clientNoteId !== 'string' || !obj.clientNoteId) continue
    if (typeof obj.path !== 'string' || !obj.path) continue
    if (typeof obj.recordedAt !== 'string' || !obj.recordedAt) continue
    const status: PendingStatus = obj.status === 'failed' ? 'failed' : 'pending'
    list.push({
      clientNoteId: obj.clientNoteId,
      path: obj.path,
      recordedAt: obj.recordedAt,
      status
    })
  }
  return list
}

export function addPending(
  list: PendingNote[],
  entry: PendingNote,
  cap: number = MAX_PENDING_NOTES
): PendingNote[] {
  const source = Array.isArray(list) ? list : []
  const safeCap = typeof cap === 'number' && cap > 0 ? Math.floor(cap) : MAX_PENDING_NOTES
  let found = false
  const next = source.map((item) => {
    if (item.clientNoteId === entry.clientNoteId) {
      found = true
      return entry
    }
    return item
  })
  if (found) return next
  if (next.length >= safeCap) return next.slice()
  return next.concat([entry])
}

export function removePending(list: PendingNote[], clientNoteId: string): PendingNote[] {
  const source = Array.isArray(list) ? list : []
  return source.filter((item) => item.clientNoteId !== clientNoteId)
}

export function setPendingStatus(
  list: PendingNote[],
  clientNoteId: string,
  status: PendingStatus
): PendingNote[] {
  const source = Array.isArray(list) ? list : []
  return source.map((item) => {
    if (item.clientNoteId !== clientNoteId) return item
    return {
      clientNoteId: item.clientNoteId,
      path: item.path,
      recordedAt: item.recordedAt,
      status
    }
  })
}

export function pendingCount(list: PendingNote[]): number {
  return Array.isArray(list) ? list.length : 0
}
