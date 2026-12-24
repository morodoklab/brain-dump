import { codec, create, id } from '@zos/media'
import { queryPermission, requestPermission } from '@zos/app'

export const MIC_PERMISSION = 'device:os.mic'

export interface RecorderHandlers {
  onStart(ok: boolean): void
  onStop(): void
}

export interface RecorderController {
  start(path: string): void
  stop(): void
  getStatus(): number
}

export function micPermissionStatus(): number | null {
  try {
    const status = queryPermission({ permissions: [MIC_PERMISSION] })
    if (!status || typeof status[0] !== 'number') return null
    return status[0]
  } catch (error) {
    return null
  }
}

export function isMicAuthorized(): boolean {
  return micPermissionStatus() === 2
}

function isGrantedResult(result: unknown): boolean {
  if (Array.isArray(result)) return result[0] === 2
  return result === 2 || result === true
}

export function requestMicPermission(callback: (granted: boolean) => void): void {
  try {
    const result = requestPermission({
      permissions: [MIC_PERMISSION],
      callback: (values: Array<number>) => {
        callback(isGrantedResult(values) || isMicAuthorized())
      }
    })
    if (result === 1) {
      callback(false)
    } else if (result === 2) {
      callback(true)
    }
  } catch (error) {
    callback(false)
  }
}

export function createRecorderController(
  handlers: RecorderHandlers
): RecorderController | null {
  try {
    const recorder = create(id.RECORDER)
    recorder.addEventListener(recorder.event.START, (result?: boolean) => {
      handlers.onStart(!!result)
    })
    recorder.addEventListener(recorder.event.STOP, () => {
      handlers.onStop()
    })
    return {
      start(path: string) {
        recorder.setFormat(codec.OPUS, { target_file: path })
        recorder.start()
      },
      stop() {
        recorder.stop()
      },
      getStatus() {
        return recorder.getStatus()
      }
    }
  } catch (error) {
    return null
  }
}
