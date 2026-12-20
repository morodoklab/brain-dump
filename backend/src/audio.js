import OpusScript from 'opusscript'

export const SAMPLE_RATE = 16000
export const CHANNELS = 1
export const BITS_PER_SAMPLE = 16

export class AudioFormatError extends Error {
  constructor(message) {
    super(message)
    this.name = 'AudioFormatError'
  }
}

export function parseContainer(buffer) {
  if (!Buffer.isBuffer(buffer) && !(buffer instanceof Uint8Array)) {
    throw new AudioFormatError('Audio input must be a Buffer')
  }
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  if (bytes.length === 0) {
    throw new AudioFormatError('Audio input is empty')
  }

  const payloads = []
  let pos = 0
  while (pos < bytes.length) {
    if (bytes.length - pos < 8) {
      throw new AudioFormatError('Truncated packet header')
    }
    const payloadLength = bytes.readUInt32BE(pos)
    if (payloadLength === 0) {
      throw new AudioFormatError('Zero-length packet')
    }
    const payloadStart = pos + 8
    const payloadEnd = payloadStart + payloadLength
    if (payloadEnd > bytes.length) {
      throw new AudioFormatError('Truncated packet payload')
    }
    payloads.push(bytes.subarray(payloadStart, payloadEnd))
    pos = payloadEnd
  }

  return payloads
}

function writeWavHeader(dataLength) {
  const header = Buffer.alloc(44)
  const byteRate = SAMPLE_RATE * CHANNELS * (BITS_PER_SAMPLE / 8)
  const blockAlign = CHANNELS * (BITS_PER_SAMPLE / 8)

  header.write('RIFF', 0, 'ascii')
  header.writeUInt32LE(36 + dataLength, 4)
  header.write('WAVE', 8, 'ascii')
  header.write('fmt ', 12, 'ascii')
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(CHANNELS, 22)
  header.writeUInt32LE(SAMPLE_RATE, 24)
  header.writeUInt32LE(byteRate, 28)
  header.writeUInt16LE(blockAlign, 32)
  header.writeUInt16LE(BITS_PER_SAMPLE, 34)
  header.write('data', 36, 'ascii')
  header.writeUInt32LE(dataLength, 40)

  return header
}

export function decodeToWav(buffer) {
  const packets = parseContainer(buffer)
  const decoder = new OpusScript(SAMPLE_RATE, CHANNELS, OpusScript.Application.AUDIO)
  const chunks = []
  try {
    for (const packet of packets) {
      let pcm
      try {
        pcm = decoder.decode(packet)
      } catch (err) {
        throw new AudioFormatError(`Invalid Opus packet: ${err.message}`)
      }
      chunks.push(pcm)
    }
  } finally {
    decoder.delete()
  }

  const pcm = Buffer.concat(chunks)
  const wav = Buffer.concat([writeWavHeader(pcm.length), pcm])
  const durationSec = pcm.length / (SAMPLE_RATE * CHANNELS * (BITS_PER_SAMPLE / 8))

  return { wav, pcmBytes: pcm.length, durationSec }
}
