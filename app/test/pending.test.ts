import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_PENDING_NOTES,
  addPending,
  generateClientNoteId,
  newClientNoteId,
  parsePendingList,
  pendingCount,
  removePending,
  setPendingStatus
} from '../shared/pending.ts'

function entry(clientNoteId: string) {
  return {
    clientNoteId,
    path: 'data://' + clientNoteId + '.opus',
    recordedAt: '2026-12-20T21:40:00.000Z',
    status: 'pending' as const
  }
}

test('newClientNoteId builds note-<epochMs>-<4 hex>', () => {
  assert.equal(newClientNoteId(1700000000000, 'ab12'), 'note-1700000000000-ab12')
  assert.equal(newClientNoteId(1700000000000, 'A1'), 'note-1700000000000-00a1')
  assert.equal(newClientNoteId(1700000000000, 'zz'), 'note-1700000000000-0000')
})

test('generateClientNoteId uses the expected format', () => {
  const id = generateClientNoteId(1700000000000)
  assert.match(id, /^note-1700000000000-[0-9a-f]{4}$/)
})

test('addPending appends, replaces in place, and respects the cap', () => {
  const list = addPending([], entry('a'))
  assert.equal(list.length, 1)
  assert.equal(list[0].clientNoteId, 'a')

  const appended = addPending(list, entry('b'))
  assert.deepEqual(appended.map((item) => item.clientNoteId), ['a', 'b'])

  const replaced = addPending(appended, { ...entry('a'), status: 'failed' })
  assert.deepEqual(replaced.map((item) => item.clientNoteId), ['a', 'b'])
  assert.equal(replaced[0].status, 'failed')

  const full = []
  for (let index = 0; index < MAX_PENDING_NOTES; index += 1) {
    full.push(entry('n' + index))
  }
  const capped = addPending(full, entry('overflow'))
  assert.equal(capped.length, MAX_PENDING_NOTES)
  assert.equal(capped.some((item) => item.clientNoteId === 'overflow'), false)
  assert.equal(pendingCount(capped), MAX_PENDING_NOTES)
})

test('removePending and setPendingStatus update by clientNoteId without mutation', () => {
  const list = [entry('a'), entry('b')]
  const removed = removePending(list, 'a')
  assert.deepEqual(removed.map((item) => item.clientNoteId), ['b'])
  assert.equal(list.length, 2)

  const failed = setPendingStatus(list, 'b', 'failed')
  assert.equal(failed[1].status, 'failed')
  assert.equal(list[1].status, 'pending')
  assert.equal(setPendingStatus(list, 'missing', 'failed')[1].status, 'pending')
})

test('parsePendingList accepts arrays and JSON strings and drops invalid entries', () => {
  const good = entry('a')
  assert.deepEqual(parsePendingList([good]), [good])
  assert.deepEqual(parsePendingList(JSON.stringify([good])), [good])
  assert.deepEqual(parsePendingList(JSON.stringify([{ ...good, status: 'weird' }])), [good])
  assert.deepEqual(
    parsePendingList([
      { clientNoteId: '', path: 'p', recordedAt: 'r' },
      { clientNoteId: 'x', path: '', recordedAt: 'r' },
      { clientNoteId: 'y', path: 'p', recordedAt: '' },
      null
    ]),
    []
  )
  assert.deepEqual(parsePendingList('not json'), [])
  assert.deepEqual(parsePendingList(undefined), [])
})
