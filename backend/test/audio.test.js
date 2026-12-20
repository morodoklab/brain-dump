import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import OpusScript from 'opusscript'
import { parseContainer, decodeToWav, AudioFormatError } from '../src/audio.js'

const fixturePath = new URL('./fixtures/sample.opus', import.meta.url)

function encodeSinePackets({ packets = 5, frameMs = 20, sampleRate = 16000 } = {}) {
  const encoder = new OpusScript(sampleRate, 1, OpusScript.Application.AUDIO)
  try {
    const samplesPerFrame = (sampleRate * frameMs) / 1000
    const encoded = []
    for (let p = 0; p < packets; p += 1) {
      const pcm = Buffer.alloc(samplesPerFrame * 2)
      for (let i = 0; i < samplesPerFrame; i += 1) {
        const t = (p * samplesPerFrame + i) / sampleRate
        const sample = Math.round(Math.sin(2 * Math.PI * 440 * t) * 8000)
        pcm.writeInt16LE(sample, i * 2)
      }
      encoded.push(encoder.encode(pcm, samplesPerFrame))
    }
    return encoded
  } finally {
    encoder.delete()
  }
}

function buildContainer(payloads) {
  const parts = []
  for (const payload of payloads) {
    const header = Buffer.alloc(8)
    header.writeUInt32BE(payload.length, 0)
    // Bytes 4 to 7 are the per-packet 4-byte header, left as zeros.
    parts.push(header, payload)
  }
  return Buffer.concat(parts)
}

test('parseContainer extracts payloads from the custom container', () => {
  const payloads = encodeSinePackets({ packets: 3 })
  const container = buildContainer(payloads)

  const parsed = parseContainer(container)

  assert.equal(parsed.length, 3)
  for (let i = 0; i < payloads.length; i += 1) {
    assert.ok(Buffer.isBuffer(parsed[i]))
    assert.deepEqual(parsed[i], payloads[i])
  }
})

test('parseContainer rejects truncated input', () => {
  const payloads = encodeSinePackets({ packets: 2 })
  const container = buildContainer(payloads)

  assert.throws(() => parseContainer(container.subarray(0, 5)), AudioFormatError)
  assert.throws(() => parseContainer(container.subarray(0, 8 + payloads[0].length + 4)), AudioFormatError)
  assert.throws(
    () => parseContainer(container.subarray(0, container.length - 1)),
    AudioFormatError,
  )
})

test('parseContainer rejects zero-length packets', () => {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(0, 0)
  assert.throws(() => parseContainer(header), AudioFormatError)
})

test('parseContainer rejects garbage input', () => {
  assert.throws(() => parseContainer(Buffer.from('not an opus container')), AudioFormatError)
  assert.throws(() => parseContainer(Buffer.alloc(0)), AudioFormatError)
})

test('decodeToWav decodes packets into 16 kHz mono WAV', () => {
  const frameMs = 20
  const packets = 5
  const payloads = encodeSinePackets({ packets, frameMs })
  const container = buildContainer(payloads)

  const result = decodeToWav(container)

  assert.ok(Buffer.isBuffer(result.wav))
  assert.equal(typeof result.pcmBytes, 'number')
  assert.ok(result.pcmBytes > 0)
  assert.equal(result.wav.length, 44 + result.pcmBytes)
  assert.equal(result.wav.toString('ascii', 0, 4), 'RIFF')
  assert.equal(result.wav.readUInt32LE(4), 36 + result.pcmBytes)
  assert.equal(result.wav.toString('ascii', 8, 12), 'WAVE')
  assert.equal(result.wav.toString('ascii', 12, 16), 'fmt ')
  assert.equal(result.wav.readUInt16LE(20), 1, 'PCM format')
  assert.equal(result.wav.readUInt16LE(22), 1, 'mono')
  assert.equal(result.wav.readUInt32LE(24), 16000, 'sample rate')
  assert.equal(result.wav.readUInt32LE(28), 32000, 'byte rate')
  assert.equal(result.wav.readUInt16LE(32), 2, 'block align')
  assert.equal(result.wav.readUInt16LE(34), 16, 'bits per sample')
  assert.equal(result.wav.toString('ascii', 36, 40), 'data')
  assert.equal(result.wav.readUInt32LE(40), result.pcmBytes)

  const expectedDuration = (packets * frameMs) / 1000
  assert.ok(
    Math.abs(result.durationSec - expectedDuration) < 0.05,
    `duration ${result.durationSec} should be close to ${expectedDuration}`,
  )
})

test('decodeToWav rejects garbage container and invalid opus payload', () => {
  assert.throws(() => decodeToWav(Buffer.from('garbage bytes here')), AudioFormatError)

  const validContainerWithGarbagePayload = buildContainer([Buffer.from([0xff, 0xff, 0xff, 0xff])])
  assert.throws(() => decodeToWav(validContainerWithGarbagePayload), AudioFormatError)
})

test('decodeToWav decodes the real device fixture when present', (t) => {
  if (!existsSync(fixturePath)) {
    t.skip('test/fixtures/sample.opus is missing (captured later from the real Bip 6 watch)')
    return
  }

  const container = readFileSync(fixturePath)
  const result = decodeToWav(container)

  assert.ok(result.pcmBytes > 0)
  assert.equal(result.wav.length, 44 + result.pcmBytes)
  assert.ok(
    result.durationSec >= 3 && result.durationSec <= 15,
    `fixture duration ${result.durationSec}s should be between 3 and 15 seconds`,
  )
})
