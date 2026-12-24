import * as hmUI from '@zos/ui'
import { px } from '@zos/utils'
import { BasePage } from '@zeppos/zml/base-page'
import { push } from '@zos/router'
import { addListener, removeListener } from '@zos/ble'
import { createModal, MODAL_CONFIRM } from '@zos/interaction'
import { statSync } from '@zos/fs'
import { LAYOUT } from 'zosLoader:./index.page.[pf].layout.js'
import { CALL_TYPES } from '../../shared/messages.js'
import { formatSyncProgress, parseNote } from '../../shared/notes.js'
import type { Note } from '../../shared/note.js'
import {
  MAX_PENDING_NOTES,
  addPending,
  generateClientNoteId,
  pendingCount
} from '../../shared/pending.js'
import {
  createRecorderController,
  micPermissionStatus,
  requestMicPermission
} from '../../utils/recorder.js'
import type { RecorderController } from '../../utils/recorder.js'
import { loadPending, savePending } from '../../utils/storage.js'
import {
  applyNoteReady,
  deleteRecordingFile,
  isSyncRunning,
  syncPending
} from '../../utils/sync.js'
import { formatElapsed } from '../../utils/format.js'

const MAX_SECONDS = 60
const CAP_MESSAGE = 'Pending notes full. Sync or discard before recording.'
const PERMISSION_DENIED_MESSAGE = 'Microphone permission denied. Allow it in watch settings.'

type Phase = 'idle' | 'requesting' | 'starting' | 'recording' | 'stopping' | 'navigating'
type PermissionState = 'unknown' | 'granted' | 'denied'

interface RecordModel {
  phase: Phase
  permission: PermissionState
  path: string | null
  startAt: number
  stopAt: number
  intervalId: number | null
  startTimeoutId: number | null
  syncRetryTimerId: number | null
  timerText: string
  message: string
  banner: string
  pendingCount: number
  syncBusy: boolean
  discardOnStop: boolean
  pendingNavigation: 'processing' | 'notes' | null
  savedPending: boolean
  destroyRequested: boolean
  skipInitialSync: boolean
}

interface WidgetRef {
  setProperty(prop: unknown, value: unknown): boolean
}

interface RecordUi {
  timer: WidgetRef
  message: WidgetRef
  recDot: WidgetRef
  primary: WidgetRef
  discard: WidgetRef
  notes: WidgetRef
  banner: WidgetRef
}

function makeModel(skipInitialSync: boolean): RecordModel {
  const status = micPermissionStatus()
  const permission: PermissionState = status === null || status === 2 ? 'granted' : 'unknown'
  return {
    phase: 'idle',
    permission: permission,
    path: null,
    startAt: 0,
    stopAt: 0,
    intervalId: null,
    startTimeoutId: null,
    syncRetryTimerId: null,
    timerText: '00:00',
    message: 'Tap Start to record',
    banner: '',
    pendingCount: 0,
    syncBusy: false,
    discardOnStop: false,
    pendingNavigation: null,
    savedPending: false,
    destroyRequested: false,
    skipInitialSync: skipInitialSync
  }
}

function parseParams(raw: unknown): Record<string, any> {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') return parsed as Record<string, any>
      return {}
    } catch (error) {
      return {}
    }
  }
  if (raw && typeof raw === 'object') return raw as Record<string, any>
  return {}
}

function errorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message)
  }
  return String(error)
}

function parseCallData(raw: unknown): Record<string, any> | null {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') return parsed as Record<string, any>
      return null
    } catch (error) {
      return null
    }
  }
  if (raw && typeof raw === 'object') return raw as Record<string, any>
  return null
}

Page(
  BasePage({
    state: {
      model: null as RecordModel | null,
      recorder: null as RecorderController | null,
      widgets: null as RecordUi | null
    },

    onInit(params?: unknown) {
      const parsed = parseParams(params)
      const skipInitialSync = parsed.skipSync === true
      const model = makeModel(skipInitialSync)
      model.pendingCount = pendingCount(loadPending())
      if (model.pendingCount >= MAX_PENDING_NOTES) {
        model.message = CAP_MESSAGE
      }
      this.state.model = model
      this.initRecorder()
      try {
        addListener((status?: boolean) => {
          this.onBleStatus(status)
        })
      } catch (error) {
        // BLE status listener is optional; requests still report offline.
      }
    },

    initRecorder() {
      const model = this.state.model
      if (!model) return
      const controller = createRecorderController({
        onStart: (ok: boolean) => {
          this.onRecorderStart(ok)
        },
        onStop: () => {
          this.onRecorderStop()
        }
      })
      this.state.recorder = controller
      if (!controller && model.phase === 'idle') {
        model.message = 'Recorder unavailable'
      }
    },

    build() {
      try {
        if (!this.state.model) {
          this.state.model = makeModel(false)
        }
        this.draw()
        this.sync()
        const model = this.state.model
        if (model && !model.skipInitialSync && model.pendingCount > 0) {
          this.startBackgroundSync()
        }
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
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.NONE,
        text: 'Record'
      })
      const notes = hmUI.createWidget(hmUI.widget.BUTTON, {
        ...LAYOUT.notesButton,
        text: 'Notes',
        color: 0xffffff,
        text_size: LAYOUT.notesButton.text_size,
        normal_color: 0x2c2c2e,
        press_color: 0x1c1c1e,
        radius: Math.round(px(10)),
        click_func: () => {
          this.onNotesTap()
        }
      })
      const recDot = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        ...LAYOUT.recDot,
        color: 0x3a3a3c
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
      const primary = hmUI.createWidget(hmUI.widget.BUTTON, {
        ...LAYOUT.primary,
        text: 'Start',
        color: 0xffffff,
        text_size: LAYOUT.primary.text_size,
        normal_color: 0x0a84ff,
        press_color: 0x0060df,
        radius: Math.round(px(14)),
        click_func: () => {
          this.onPrimaryTap()
        }
      })
      const discard = hmUI.createWidget(hmUI.widget.BUTTON, {
        ...LAYOUT.discard,
        text: 'Discard',
        color: 0x666666,
        text_size: LAYOUT.discard.text_size,
        normal_color: 0x1c1c1e,
        press_color: 0x2c2c2e,
        radius: Math.round(px(10)),
        click_func: () => {
          this.onDiscardTap()
        }
      })
      const banner = hmUI.createWidget(hmUI.widget.TEXT, {
        ...LAYOUT.banner,
        color: 0x8e8e93,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: ' '
      })
      this.state.widgets = {
        timer,
        message,
        recDot,
        primary,
        discard,
        notes,
        banner
      }
    },

    showError(error: unknown) {
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        ...LAYOUT.screen,
        color: 0x000000
      })
      hmUI.createWidget(hmUI.widget.TEXT, {
        x: Math.round(px(16)),
        y: Math.round(px(100)),
        w: Math.round(px(358)),
        h: Math.round(px(240)),
        color: 0xff6b6b,
        text_size: Math.round(px(22)),
        text_style: hmUI.text_style.WRAP,
        text: 'Record error: ' + errorMessage(error)
      })
    },

    onBleStatus(status?: boolean) {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (status === true && model.pendingCount > 0 && model.phase === 'idle') {
        this.startBackgroundSync()
      }
    },

    startBackgroundSync() {
      const model = this.state.model
      if (!model || model.destroyRequested || model.syncBusy || model.phase !== 'idle') return
      model.pendingCount = pendingCount(loadPending())
      if (model.pendingCount <= 0) return
      if (isSyncRunning()) {
        if (model.syncRetryTimerId === null) {
          const owner = model
          model.syncRetryTimerId = setTimeout(() => {
            const current = this.state.model
            if (!current || current !== owner || current.destroyRequested) return
            current.syncRetryTimerId = null
            if (current.phase === 'idle') this.startBackgroundSync()
          }, 800)
        }
        return
      }
      model.syncBusy = true
      const owner = model
      const isOwner = () => this.state.model === owner && !owner.destroyRequested
      syncPending(this, {
        onBanner: (text: string) => {
          if (!isOwner()) return
          owner.banner = text
          this.sync()
        },
        onProgress: (progress) => {
          if (!isOwner()) return
          owner.banner = formatSyncProgress(
            progress.noteIndex,
            progress.noteTotal,
            progress.phase,
            progress.sent,
            progress.total
          )
          this.sync()
        },
        onNoteSynced: () => {
          if (!isOwner()) return
          owner.pendingCount = pendingCount(loadPending())
        },
        onNoteFailed: () => {
          if (!isOwner()) return
          owner.pendingCount = pendingCount(loadPending())
        },
        shouldContinue: () => {
          return isOwner()
        }
      })
        .then((summary) => {
          if (!isOwner()) return
          owner.syncBusy = false
          owner.pendingCount = pendingCount(loadPending())
          if (owner.phase === 'idle') {
            if (owner.pendingCount >= MAX_PENDING_NOTES) {
              owner.message = CAP_MESSAGE
            } else if (summary.sent === 1 && !owner.banner) {
              owner.message = 'Note ready'
            } else if (summary.sent > 1 && !owner.banner) {
              owner.message = summary.sent + ' notes ready'
            }
          }
          this.sync()
        })
        .catch(() => {
          if (!isOwner()) return
          owner.syncBusy = false
          owner.banner = 'Waiting for phone'
          this.sync()
        })
    },

    onCall(data: any) {
      const payload = parseCallData(data)
      if (!payload || payload.type !== CALL_TYPES.NOTE_READY) return
      const note = parseNote(payload.note) as Note | null
      if (!note) return
      applyNoteReady(note)
      const model = this.state.model
      if (!model || model.destroyRequested) return
      model.pendingCount = pendingCount(loadPending())
      if (model.phase === 'idle') {
        model.message = 'Note ready: ' + note.title
      }
      this.sync()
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
        text: model.message || ' '
      })
      let dotColor = 0x3a3a3c
      if (model.phase === 'starting' || model.phase === 'requesting') dotColor = 0xff9f0a
      if (model.phase === 'recording') dotColor = 0xff3b30
      if (model.phase === 'stopping') dotColor = 0x8e8e93
      ui.recDot.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.recDot,
        color: dotColor
      })

      const disabled =
        (model.phase === 'idle' &&
          (model.permission === 'denied' || model.pendingCount >= MAX_PENDING_NOTES)) ||
        !this.state.recorder
      let primaryLabel = 'Start'
      let primaryNormal = 0x0a84ff
      let primaryPress = 0x0060df
      let primaryText = 0xffffff
      if (model.phase === 'requesting') {
        primaryLabel = 'Allow mic...'
        primaryNormal = 0x3a3a3c
        primaryPress = 0x3a3a3c
        primaryText = 0x8e8e93
      } else if (model.phase === 'starting') {
        primaryLabel = 'Starting...'
        primaryNormal = 0x3a3a3c
        primaryPress = 0x3a3a3c
        primaryText = 0x8e8e93
      } else if (model.phase === 'recording') {
        primaryLabel = 'Stop'
        primaryNormal = 0xff3b30
        primaryPress = 0xb3251d
      } else if (model.phase === 'stopping') {
        primaryLabel = 'Saving...'
        primaryNormal = 0x3a3a3c
        primaryPress = 0x3a3a3c
        primaryText = 0x8e8e93
      } else if (model.phase === 'navigating') {
        primaryLabel = 'Opening...'
        primaryNormal = 0x3a3a3c
        primaryPress = 0x3a3a3c
        primaryText = 0x8e8e93
      } else if (disabled) {
        primaryNormal = 0x2c2c2e
        primaryPress = 0x2c2c2e
        primaryText = 0x666666
      }
      ui.primary.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.primary,
        color: primaryText,
        text_size: LAYOUT.primary.text_size,
        normal_color: primaryNormal,
        press_color: primaryPress,
        radius: Math.round(px(14)),
        text: primaryLabel
      })

      const canDiscard = model.phase === 'recording'
      ui.discard.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.discard,
        color: canDiscard ? 0xff6b6b : 0x555555,
        text_size: LAYOUT.discard.text_size,
        normal_color: 0x1c1c1e,
        press_color: 0x2c2c2e,
        radius: Math.round(px(10)),
        text: 'Discard'
      })

      ui.notes.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.notesButton,
        color: 0xffffff,
        text_size: LAYOUT.notesButton.text_size,
        normal_color: 0x2c2c2e,
        press_color: 0x1c1c1e,
        radius: Math.round(px(10)),
        text: 'Notes'
      })

      ui.banner.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.banner,
        color: 0x8e8e93,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: model.banner || ' '
      })
    },

    clearTimers() {
      const model = this.state.model
      if (!model) return
      if (model.intervalId !== null) {
        clearInterval(model.intervalId)
        model.intervalId = null
      }
      if (model.startTimeoutId !== null) {
        clearTimeout(model.startTimeoutId)
        model.startTimeoutId = null
      }
      if (model.syncRetryTimerId !== null) {
        clearTimeout(model.syncRetryTimerId)
        model.syncRetryTimerId = null
      }
    },

    stopRecorderSafely() {
      const recorder = this.state.recorder
      if (!recorder) return
      try {
        recorder.stop()
      } catch (error) {
        // ignore
      }
    },

    failStart(message: string) {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      this.clearTimers()
      this.stopRecorderSafely()
      if (model.path) {
        deleteRecordingFile(model.path)
      }
      model.path = null
      model.phase = 'idle'
      model.timerText = '00:00'
      const status = micPermissionStatus()
      if (status !== null && status !== 2) {
        model.permission = 'denied'
        model.message = PERMISSION_DENIED_MESSAGE
      } else {
        model.message = message
      }
      this.sync()
    },

    onPrimaryTap() {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (model.phase === 'recording') {
        this.stopRecording('processing')
        return
      }
      if (model.phase !== 'idle') return
      if (model.pendingCount >= MAX_PENDING_NOTES) {
        model.message = CAP_MESSAGE
        this.sync()
        return
      }
      if (model.permission === 'denied') {
        model.message = PERMISSION_DENIED_MESSAGE
        this.sync()
        return
      }
      if (model.permission !== 'granted') {
        model.phase = 'requesting'
        model.message = 'Allow microphone access...'
        this.sync()
        requestMicPermission((granted: boolean) => {
          const current = this.state.model
          if (!current || current.destroyRequested) return
          if (!granted) {
            current.phase = 'idle'
            current.permission = 'denied'
            current.message = PERMISSION_DENIED_MESSAGE
            this.sync()
            return
          }
          current.permission = 'granted'
          current.phase = 'idle'
          this.startRecording()
        })
        return
      }
      this.startRecording()
    },

    startRecording() {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      const recorder = this.state.recorder
      if (!recorder) {
        model.message = 'Recorder unavailable'
        this.sync()
        return
      }
      const now = Date.now()
      const path = 'data://note-' + now + '.opus'
      model.path = path
      model.startAt = now
      model.stopAt = 0
      model.timerText = '00:00'
      model.savedPending = false
      model.discardOnStop = false
      model.pendingNavigation = null
      model.phase = 'starting'
      model.message = 'Starting recorder...'
      this.sync()
      try {
        recorder.start(path)
      } catch (error) {
        this.failStart('Could not start recorder: ' + errorMessage(error))
        return
      }
      model.startTimeoutId = setTimeout(() => {
        const current = this.state.model
        if (!current || current.destroyRequested || current.phase !== 'starting') return
        this.failStart('Recorder did not start')
      }, 2500)
    },

    onRecorderStart(ok: boolean) {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (model.startTimeoutId !== null) {
        clearTimeout(model.startTimeoutId)
        model.startTimeoutId = null
      }
      if (!ok) {
        if (model.phase === 'starting') {
          this.failStart('Recorder failed to start')
        }
        return
      }
      if (model.phase !== 'starting') {
        this.stopRecorderSafely()
        return
      }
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
        this.stopRecording('processing')
        return
      }
      model.timerText = formatElapsed(elapsed)
      this.sync()
    },

    stopRecording(destination: 'processing' | 'notes') {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (model.phase !== 'recording') return
      this.clearTimers()
      model.stopAt = Date.now()
      model.pendingNavigation = destination
      model.phase = 'stopping'
      model.message = 'Saving...'
      this.sync()
      try {
        if (!this.state.recorder) throw new Error('Recorder unavailable')
        this.state.recorder.stop()
      } catch (error) {
        model.phase = 'idle'
        model.message = 'Stop failed: ' + errorMessage(error)
        this.sync()
      }
    },

    onDiscardTap() {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (model.phase !== 'recording') return
      try {
        const modal = createModal({
          content: 'Discard this recording?',
          autoHide: false,
          onClick: (keyObj: { type: number }) => {
            try {
              modal.show(false)
            } catch (error) {
              // ignore
            }
            if (keyObj && keyObj.type === MODAL_CONFIRM) {
              this.discardCurrentRecording()
            }
          }
        })
      } catch (error) {
        model.message = 'Could not open the confirm dialog.'
        this.sync()
      }
    },

    discardCurrentRecording() {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (model.phase !== 'recording') return
      this.clearTimers()
      model.discardOnStop = true
      model.pendingNavigation = null
      model.phase = 'stopping'
      model.message = 'Discarding...'
      this.sync()
      try {
        if (!this.state.recorder) throw new Error('Recorder unavailable')
        this.state.recorder.stop()
      } catch (error) {
        this.finishDiscard()
      }
    },

    finishDiscard() {
      const model = this.state.model
      if (!model) return
      if (model.path) deleteRecordingFile(model.path)
      model.path = null
      model.discardOnStop = false
      model.phase = 'idle'
      model.timerText = '00:00'
      model.message = 'Recording discarded'
      if (model.pendingCount >= MAX_PENDING_NOTES) model.message = CAP_MESSAGE
      this.sync()
    },

    onRecorderStop() {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (model.phase !== 'stopping') return
      if (model.discardOnStop) {
        this.finishDiscard()
        return
      }
      const path = model.path
      if (!path) {
        model.phase = 'idle'
        model.timerText = '00:00'
        model.message = 'Recording path missing'
        this.sync()
        return
      }
      let size = 0
      try {
        const stat = statSync({ path })
        size = stat ? stat.size : 0
      } catch (error) {
        size = 0
      }
      if (size <= 0) {
        deleteRecordingFile(path)
        model.path = null
        model.phase = 'idle'
        model.timerText = '00:00'
        model.message = 'Recording was empty. Try again.'
        this.sync()
        return
      }
      const stopAt = model.stopAt || Date.now()
      const clientNoteId = generateClientNoteId(stopAt)
      const recordedAt = new Date(stopAt).toISOString()
      const entry = {
        clientNoteId,
        path,
        recordedAt,
        status: 'pending' as const
      }
      const pendingList = loadPending()
      const nextList = addPending(pendingList, entry)
      savePending(nextList)
      model.savedPending = true
      model.pendingCount = pendingCount(nextList)
      model.phase = 'navigating'
      model.message = 'Saved. Opening...'
      this.sync()
      if (model.pendingNavigation === 'notes') {
        push({ url: 'page/notes/index.page' })
      } else {
        push({
          url: 'page/processing/index.page',
          params: { clientNoteId: clientNoteId, path: path, recordedAt: recordedAt }
        })
      }
    },

    onNotesTap() {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (model.phase === 'recording') {
        this.stopRecording('notes')
        return
      }
      if (model.phase !== 'idle') return
      push({ url: 'page/notes/index.page' })
    },

    onDestroy() {
      const model = this.state.model
      if (model) {
        model.destroyRequested = true
        this.clearTimers()
        try {
          removeListener()
        } catch (error) {
          // ignore
        }
        const active =
          model.phase === 'recording' ||
          model.phase === 'starting' ||
          model.phase === 'stopping'
        if (active && !model.savedPending && !model.discardOnStop && model.path) {
          const stopAt = model.stopAt || Date.now()
          const clientNoteId = generateClientNoteId(stopAt)
          const recordedAt = new Date(stopAt).toISOString()
          const list = addPending(loadPending(), {
            clientNoteId,
            path: model.path,
            recordedAt,
            status: 'pending'
          })
          savePending(list)
          model.savedPending = true
        }
        if (model.discardOnStop && model.path) {
          try {
            if (this.state.recorder) this.state.recorder.stop()
          } catch (error) {
            // ignore
          }
          deleteRecordingFile(model.path)
        } else if (
          this.state.recorder &&
          (model.phase === 'recording' ||
            model.phase === 'starting' ||
            model.phase === 'stopping')
        ) {
          try {
            this.state.recorder.stop()
          } catch (error) {
            // ignore
          }
        }
      }
      this.state.widgets = null
    }
  })
)
