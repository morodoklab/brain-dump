import test from 'node:test'
import assert from 'node:assert/strict'
import { CHUNK_SIZE, chunkToBase64, splitChunks } from '../shared/chunk.ts'

test('chunkToBase64 matches Buffer base64 for different lengths', () => {
  for (let length = 0; length <= 12; length += 1) {
    const bytes = new Uint8Array(length)
    for (let index = 0; index < length; index += 1) {
      bytes[index] = (index * 37 + 11) & 0xff
    }
    assert.equal(
      chunkToBase64(bytes),
      Buffer.from(bytes).toString('base64'),
      'length ' + length
    )
  }
  const binary = new Uint8Array(256)
  for (let index = 0; index < 256; index += 1) binary[index] = index
  assert.equal(chunkToBase64(binary), Buffer.from(binary).toString('base64'))
  assert.equal(chunkToBase64(new Uint8Array(0)), '')
})

test('splitChunks splits at 3072 bytes and keeps all bytes', () => {
  const empty = splitChunks(new Uint8Array(0))
  assert.equal(empty.length, 0)

  const small = new Uint8Array([1, 2, 3, 4, 5])
  const parts = splitChunks(small, 2)
  assert.deepEqual(parts.map((part) => part.length), [2, 2, 1])
  const rejoined = new Uint8Array(small.length)
  let offset = 0
  parts.forEach((part) => {
    rejoined.set(part, offset)
    offset += part.length
  })
  assert.deepEqual(Array.from(rejoined), Array.from(small))

  const exact = new Uint8Array(CHUNK_SIZE).fill(7)
  assert.equal(splitChunks(exact).length, 1)
  const over = new Uint8Array(CHUNK_SIZE + 1).fill(7)
  assert.deepEqual(splitChunks(over).map((part) => part.length), [CHUNK_SIZE, 1])
})
