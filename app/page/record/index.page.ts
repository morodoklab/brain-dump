import * as hmUI from '@zos/ui'
import { px } from '@zos/utils'
import { BasePage } from '@zeppos/zml/base-page'
import { codec, create, id } from '@zos/media'
import { readFileSync, statSync } from '@zos/fs'
import { LAYOUT } from 'zosLoader:./index.page.[pf].layout.js'

// TEMPORARY Task 3 probe: records one note, streams it in base64 chunks, and
// shows the backend capture byte count. Replaced by the real Record page in Task 10.
const CHUNK_SIZE = 3072
const MAX_SECONDS = 60

type Phase = 'idle' | 'starting' | 'recording' | 'stopping' | 'sending' | 'done' | 'error'

interface RecordModel {
  phase: Phase
  path: string | null
  clientNoteId: string | null
  recordedAt: string | null
  destroyRequested: boolean
  startAt: number
  intervalId: number | null
  timerText: string
  message: string
  sentChunks: number
  totalChunks: number
}

interface RecordUi {
  timer: { setProperty(prop: unknown, value: unknown): boolean }
  message: { setProperty(prop: unknown, value: unknown): boolean }
  recDot: { setProperty(prop: unknown, value: unknown): boolean }
  button: { setProperty(prop: unknown, value: unknown): boolean }
}

interface DoneReply {
  bytes?: number
  error?: { kind?: string; code?: string; message?: string }
}

function errorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message)
  }
  return String(error)
}

function formatElapsed(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return (minutes < 10 ? '0' : '') + minutes + ':' + (seconds < 10 ? '0' : '') + seconds
}

function newClientNoteId(now: number): string {
  const hex = Math.floor(Math.random() * 0x10000).toString(16)
  return 'note-' + now + '-' + ('0000' + hex).slice(-4)
}

function buttonLabel(phase: Phase): string {
  if (phase === 'starting') return 'Starting...'
  if (phase === 'recording') return 'Stop'
  if (phase === 'stopping') return 'Saving...'
  if (phase === 'sending') return 'Sending...'
  if (phase === 'done') return 'Record again'
  if (phase === 'error') return 'Try again'
  return 'Start'
}

Page(
  BasePage({
    state: {
      model: null as RecordModel | null,
      recorder: null as ReturnType<typeof create> | null,
      widgets: null as RecordUi | null
    },

    onInit() {
      const model: RecordModel = {
        phase: 'idle',
        path: null,
        clientNoteId: null,
        recordedAt: null,
        destroyRequested: false,
        startAt: 0,
        intervalId: null,
        timerText: '00:00',
        message: 'Tap Start to record',
        sentChunks: 0,
        totalChunks: 0
      }
      this.state.model = model
      this.initRecorder()
    },

    initRecorder() {
      const model = this.state.model
      if (!model) return
      try {
        const recorder = create(id.RECORDER)
        recorder.addEventListener(recorder.event.START, (result?: boolean) => {
          this.onRecorderStart(!!result)
        })
        recorder.addEventListener(recorder.event.STOP, () => {
          this.onRecorderStop()
        })
        this.state.recorder = recorder
      } catch (error) {
        if (model) {
          model.phase = 'error'
          model.message = 'Recorder unavailable: ' + errorMessage(error)
        }
      }
    },

    build() {
      try {
        if (!this.state.model) {
          this.state.model = {
            phase: 'idle',
            path: null,
            clientNoteId: null,
            recordedAt: null,
            destroyRequested: false,
            startAt: 0,
            intervalId: null,
            timerText: '00:00',
            message: 'Tap Start to record',
            sentChunks: 0,
            totalChunks: 0
          }
        }
        this.draw()
        this.sync()
      } catch (error) {
        this.showError(error)
      }
    },

    draw() {
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        ...LAYOUT.screen,
        color: 0x000000
      })
      hmUI.createWidget(hmUI.widget.TEXT, {
        ...LAYOUT.title,
        color: 0xffffff,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.NONE,
        text: 'Record'
      })
      const recDot = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        ...LAYOUT.recDot,
        color: 0x000000
      })
      const timer = hmUI.createWidget(hmUI.widget.TEXT, {
        ...LAYOUT.timer,
        color: 0xffffff,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.NONE,
        text: '00:00'
      })
      hmUI.createWidget(hmUI.widget.TEXT, {
        ...LAYOUT.hint,
        color: 0x8e8e93,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.NONE,
        text: 'Auto-stops at 1:00'
      })
      const message = hmUI.createWidget(hmUI.widget.TEXT, {
        ...LAYOUT.message,
        color: 0xffffff,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: 'Tap Start to record'
      })
      const button = hmUI.createWidget(hmUI.widget.BUTTON, {
        ...LAYOUT.button,
        text: 'Start',
        color: 0xffffff,
        text_size: LAYOUT.button.text_size,
        normal_color: 0x0a84ff,
        press_color: 0x0060df,
        click_func: () => {
          this.onPrimaryTap()
        }
      })
      this.state.widgets = {
        timer,
        message,
        recDot,
        button
      }
    },

    showError(error: unknown) {
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        ...LAYOUT.screen,
        color: 0x000000
      })
      hmUI.createWidget(hmUI.widget.TEXT, {
        x: Math.round(px(16)),
        y: Math.round(px(120)),
        w: Math.round(px(358)),
        h: Math.round(px(210)),
        color: 0xff6b6b,
        text_size: Math.round(px(22)),
        text_style: hmUI.text_style.WRAP,
        text: 'Record error: ' + errorMessage(error)
      })
    },

    sync() {
      const model = this.state.model
      const ui = this.state.widgets
      if (!model || !ui || model.destroyRequested) return
      ui.timer.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.timer,
        color: 0xffffff,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.NONE,
        text: model.timerText
      })
      ui.message.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.message,
        color: 0xffffff,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: model.message
      })
      const active =
        model.phase === 'starting' || model.phase === 'recording' || model.phase === 'stopping'
      ui.recDot.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.recDot,
        color: active ? 0xff3b30 : 0x000000
      })
      ui.button.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.button,
        color: 0xffffff,
        text_size: LAYOUT.button.text_size,
        normal_color: 0x0a84ff,
        press_color: 0x0060df,
        text: buttonLabel(model.phase)
      })
    },

    fail(message: string) {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      model.phase = 'error'
      model.message = message
      this.sync()
    },

    onPrimaryTap() {
      const model = this.state.model
      if (!model) return
      if (model.phase === 'idle' || model.phase === 'done' || model.phase === 'error') {
        this.startRecording()
        return
      }
      if (model.phase === 'recording') {
        this.stopRecording()
      }
    },

    startRecording() {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (!this.state.recorder) {
        this.fail('Recorder unavailable')
        return
      }
      const now = Date.now()
      const path = 'data://note-' + now + '.opus'
      model.path = path
      model.clientNoteId = null
      model.recordedAt = null
      model.phase = 'starting'
      model.startAt = now
      model.timerText = '00:00'
      model.sentChunks = 0
      model.totalChunks = 0
      model.message = 'Starting recorder...'
      this.sync()
      try {
        this.state.recorder.setFormat(codec.OPUS, { target_file: path })
        this.state.recorder.start()
      } catch (error) {
        this.fail('Start failed: ' + errorMessage(error))
        return
      }
      setTimeout(() => {
        if (model.phase === 'starting' && !model.destroyRequested) {
          let status = 'unknown'
          try {
            status = String(this.state.recorder ? this.state.recorder.getStatus() : 'no recorder')
          } catch (error) {
            status = 'status error: ' + errorMessage(error)
          }
          this.fail('Recorder did not start (status ' + status + ')')
        }
      }, 2500)
    },

    onRecorderStart(ok: boolean) {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (!ok) {
        this.fail('Recorder failed to start')
        return
      }
      if (model.phase !== 'starting') return
      model.phase = 'recording'
      model.startAt = Date.now()
      model.timerText = '00:00'
      model.message = 'Recording... tap Stop when done'
      model.intervalId = setInterval(() => {
        this.tick()
      }, 1000)
      this.sync()
    },

    tick() {
      const model = this.state.model
      if (!model || model.destroyRequested || model.phase !== 'recording') return
      const elapsed = Math.floor((Date.now() - model.startAt) / 1000)
      if (elapsed >= MAX_SECONDS) {
        model.timerText = formatElapsed(MAX_SECONDS)
        this.sync()
        this.stopRecording()
        return
      }
      model.timerText = formatElapsed(elapsed)
      this.sync()
    },

    stopRecording() {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (model.phase !== 'recording') return
      if (model.intervalId !== null) {
        clearInterval(model.intervalId)
        model.intervalId = null
      }
      model.phase = 'stopping'
      model.message = 'Stopping recorder...'
      this.sync()
      try {
        if (!this.state.recorder) throw new Error('Recorder unavailable')
        this.state.recorder.stop()
      } catch (error) {
        this.fail('Stop failed: ' + errorMessage(error))
      }
    },

    onRecorderStop() {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (model.phase !== 'stopping') return
      const path = model.path
      if (!path) {
        this.fail('Recording path missing')
        return
      }
      const now = Date.now()
      model.recordedAt = new Date(now).toISOString()
      model.clientNoteId = newClientNoteId(now)
      this.sendRecording(path, model.clientNoteId, model.recordedAt)
    },

    sendRecording(path: string, clientNoteId: string, recordedAt: string) {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      model.phase = 'sending'
      model.sentChunks = 0
      model.totalChunks = 0
      model.message = 'Reading recording...'
      this.sync()

      const BufferCtor = typeof Buffer !== 'undefined' ? Buffer : null
      let bytes: BufferLike
      try {
        const stat = statSync({ path })
        if (!stat || stat.size <= 0) throw new Error('Recording file is empty')
        const raw = readFileSync({ path })
        if (!raw || typeof raw === 'string') throw new Error('Could not read recording file')
        if (!BufferCtor) throw new Error('Buffer is not available')
        bytes = BufferCtor.from(raw)
        if (!bytes || bytes.length <= 0) throw new Error('Recording file is empty')
      } catch (error) {
        this.fail('Read failed: ' + errorMessage(error))
        return
      }

      const total = Math.ceil(bytes.length / CHUNK_SIZE)
      model.totalChunks = total
      model.message = 'Sending 0 / ' + total
      this.sync()

      const sendChunk = (seq: number): Promise<void> => {
        const current = this.state.model
        if (!current || current.destroyRequested) return Promise.resolve()
        if (seq >= total) {
          current.message = 'Waiting for backend...'
          this.sync()
          return this.request<DoneReply>({
            method: 'AUDIO_DONE',
            params: { clientNoteId, recordedAt, total }
          }).then((reply) => {
            const latest = this.state.model
            if (!latest || latest.destroyRequested) return
            const data = reply || {}
            if (data.error) {
              const detail = data.error.message || data.error.code || 'Side service rejected the note'
              this.fail('Send failed: ' + detail)
              return
            }
            if (typeof data.bytes === 'number') {
              latest.phase = 'done'
              latest.message =
                'Sent ' + bytes.length + ' bytes in ' + total + ' chunks. Backend received ' + data.bytes + ' bytes.'
              this.sync()
              return
            }
            this.fail('Unexpected reply from side service')
          })
        }
        const start = seq * CHUNK_SIZE
        const end = Math.min(start + CHUNK_SIZE, bytes.length)
        const data = bytes.subarray(start, end).toString('base64')
        return this.request<{ ok?: boolean }>({
          method: 'AUDIO_CHUNK',
          params: { clientNoteId, seq, total, data }
        }).then(() => {
          const latest = this.state.model
          if (!latest || latest.destroyRequested) return
          latest.sentChunks = seq + 1
          latest.message = 'Sending ' + (seq + 1) + ' / ' + total
          this.sync()
          return sendChunk(seq + 1)
        })
      }

      sendChunk(0).catch((error) => {
        this.fail('Send failed: ' + errorMessage(error))
      })
    },

    onDestroy() {
      const model = this.state.model
      if (model) {
        model.destroyRequested = true
        if (model.intervalId !== null) {
          clearInterval(model.intervalId)
          model.intervalId = null
        }
        if (
          this.state.recorder &&
          (model.phase === 'starting' || model.phase === 'recording')
        ) {
          try {
            this.state.recorder.stop()
          } catch (error) {
            // ignore teardown errors
          }
        }
      }
      this.state.widgets = null
    }
  })
)
