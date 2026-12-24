export const CHUNK_SIZE = 3072

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export function splitChunks(
  bytes: Uint8Array,
  chunkSize: number = CHUNK_SIZE
): Uint8Array[] {
  if (!bytes || typeof bytes.length !== 'number' || bytes.length <= 0) return []
  const size =
    typeof chunkSize === 'number' && chunkSize > 0 ? Math.floor(chunkSize) : CHUNK_SIZE
  const chunks: Uint8Array[] = []
  for (let offset = 0; offset < bytes.length; offset += size) {
    const end = Math.min(offset + size, bytes.length)
    chunks.push(bytes.subarray(offset, end))
  }
  return chunks
}

export function chunkToBase64(chunk: Uint8Array): string {
  if (!chunk || typeof chunk.length !== 'number' || chunk.length <= 0) return ''
  let out = ''
  const length = chunk.length
  for (let index = 0; index < length; index += 3) {
    const remaining = length - index
    const b0 = chunk[index] & 0xff
    const b1 = remaining > 1 ? chunk[index + 1] & 0xff : 0
    const b2 = remaining > 2 ? chunk[index + 2] & 0xff : 0
    out += BASE64_ALPHABET.charAt(b0 >> 2)
    out += BASE64_ALPHABET.charAt(((b0 & 0x03) << 4) | (b1 >> 4))
    out += remaining > 1 ? BASE64_ALPHABET.charAt(((b1 & 0x0f) << 2) | (b2 >> 6)) : '='
    out += remaining > 2 ? BASE64_ALPHABET.charAt(b2 & 0x3f) : '='
  }
  return out
}
