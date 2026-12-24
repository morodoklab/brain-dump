import test from 'node:test'
import assert from 'node:assert/strict'
import { formatElapsed, formatNoteTime } from '../utils/format.ts'

test('formatElapsed renders mm:ss', () => {
  assert.equal(formatElapsed(0), '00:00')
  assert.equal(formatElapsed(9), '00:09')
  assert.equal(formatElapsed(60), '01:00')
  assert.equal(formatElapsed(125), '02:05')
  assert.equal(formatElapsed(-3), '00:00')
  assert.equal(formatElapsed(Number.NaN), '00:00')
})

test('formatNoteTime renders short month, day, and 24h time', () => {
  const local = new Date(2026, 11, 20, 21, 40, 0)
  assert.equal(formatNoteTime(local.toISOString()), 'Dec 20, 21:40')
  const morning = new Date(2026, 0, 5, 7, 3, 0)
  assert.equal(formatNoteTime(morning.toISOString()), 'Jan 5, 07:03')
  assert.equal(formatNoteTime('not a date'), '')
  assert.equal(formatNoteTime(''), '')
})
