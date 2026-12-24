import { existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'

export function recoverTempAudio({ dataDir }) {
  const tmpDir = join(dataDir, 'tmp')
  if (!existsSync(tmpDir)) {
    return 0
  }
  const audioFiles = readdirSync(tmpDir).filter((name) => name.endsWith('.opus'))
  if (audioFiles.length === 0) {
    return 0
  }
  const failedDir = join(dataDir, 'failed')
  mkdirSync(failedDir, { recursive: true })
  let moved = 0
  for (const name of audioFiles) {
    try {
      renameSync(join(tmpDir, name), join(failedDir, name))
      moved += 1
    } catch {
      // Best effort: a leftover temp file is less important than startup.
    }
  }
  return moved
}
