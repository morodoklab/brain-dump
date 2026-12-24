import * as hmUI from '@zos/ui'
import { px } from '@zos/utils'
import { BasePage } from '@zeppos/zml/base-page'
import { replace } from '@zos/router'
import { createModal, MODAL_CONFIRM } from '@zos/interaction'
import { LAYOUT } from 'zosLoader:./index.page.[pf].layout.js'
import type { ClassifiedError } from '../../shared/notes.js'
import { OFFLINE_MESSAGE } from '../../shared/notes.js'
import type { PendingNote } from '../../shared/pending.js'
import { removePending, setPendingStatus } from '../../shared/pending.js'
import { loadPending, savePending } from '../../utils/storage.js'
import {
  deleteRecordingFile,
  sendSingleNote
} from '../../utils/sync.js'
import type { SendOutcome } from '../../utils/sync.js'

type Phase =
  | 'reading'
  | 'sending'
  | 'transcribing'
  | 'offline'
  | 'error'
  | 'permanent'
  | 'done'

type UiMode = 'none' | 'retry' | 'discard' | 'ok'

interface ProcessingModel {
  clientNoteId: string
  path: string
  recordedAt: string
  phase: Phase
  uiMode: UiMode
  title: string
  message: string
  sent: number
  total: number
  error: ClassifiedError | null
  returnTimerId: number | null
  destroyRequested: boolean
}

interface WidgetRef {
  setProperty(prop: unknown, value: unknown): boolean
}

interface ProcessingUi {
  title: WidgetRef
  message: WidgetRef
  progressBg: WidgetRef
  progressFill: WidgetRef
  primary: WidgetRef
  secondary: WidgetRef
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

Page(
  BasePage({
    state: {
      model: null as ProcessingModel | null,
      widgets: null as ProcessingUi | null
    },

    onInit(params?: unknown) {
      const parsed = parseParams(params)
      const model: ProcessingModel = {
        clientNoteId: typeof parsed.clientNoteId === 'string' ? parsed.clientNoteId : '',
        path: typeof parsed.path === 'string' ? parsed.path : '',
        recordedAt: typeof parsed.recordedAt === 'string' ? parsed.recordedAt : '',
        phase: 'reading',
        uiMode: 'none',
        title: 'Sending',
        message: 'Reading recording...',
        sent: 0,
        total: 0,
        error: null,
        returnTimerId: null,
        destroyRequested: false
      }
      this.state.model = model
    },

    build() {
      try {
        if (!this.state.model) return
        this.draw()
        this.sync()
        this.beginSend()
      } catch (error) {
        this.showError(error)
      }
    },

    draw() {
      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        ...LAYOUT.screen,
        color: 0x000000
      })
      const title = hmUI.createWidget(hmUI.widget.TEXT, {
        ...LAYOUT.title,
        color: 0xffffff,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.NONE,
        text: 'Sending'
      })
      const message = hmUI.createWidget(hmUI.widget.TEXT, {
        ...LAYOUT.message,
        color: 0xffffff,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: 'Reading recording...'
      })
      const progressBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        ...LAYOUT.progressBg,
        color: 0x2c2c2e
      })
      const progressFill = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        ...LAYOUT.progressFill,
        color: 0x0a84ff
      })
      const primary = hmUI.createWidget(hmUI.widget.BUTTON, {
        ...LAYOUT.primary,
        text: ' ',
        color: 0x000000,
        text_size: LAYOUT.primary.text_size,
        normal_color: 0x000000,
        press_color: 0x000000,
        radius: Math.round(px(14)),
        click_func: () => {
          this.onPrimaryTap()
        }
      })
      const secondary = hmUI.createWidget(hmUI.widget.BUTTON, {
        ...LAYOUT.secondary,
        text: ' ',
        color: 0x000000,
        text_size: LAYOUT.secondary.text_size,
        normal_color: 0x000000,
        press_color: 0x000000,
        radius: Math.round(px(12)),
        click_func: () => {
          this.onSecondaryTap()
        }
      })
      this.state.widgets = {
        title,
        message,
        progressBg,
        progressFill,
        primary,
        secondary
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
        text: 'Processing error: ' + errorMessage(error)
      })
    },

    sync() {
      const model = this.state.model
      const ui = this.state.widgets
      if (!model || !ui || model.destroyRequested) return
      ui.title.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.title,
        color: 0xffffff,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.NONE,
        text: model.title || 'Sending'
      })
      ui.message.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.message,
        color: 0xffffff,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: model.message || ' '
      })
      let ratio = 0
      if (model.phase === 'transcribing' || model.phase === 'reading') {
        ratio = model.phase === 'transcribing' ? 1 : 0
      } else if (model.total > 0) {
        ratio = Math.min(1, Math.max(0, model.sent / model.total))
      } else if (model.phase !== 'sending') {
        ratio = model.phase === 'done' ? 1 : 0
      }
      const fillWidth = Math.max(1, Math.round(LAYOUT.progressBg.w * ratio))
      ui.progressBg.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.progressBg,
        color: 0x2c2c2e
      })
      ui.progressFill.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.progressFill,
        w: fillWidth,
        color: 0x0a84ff
      })

      let primaryLabel = ' '
      let primaryNormal = 0x000000
      let primaryPress = 0x000000
      let primaryText = 0x000000
      if (model.uiMode === 'retry') {
        primaryLabel = 'Retry'
        primaryNormal = 0x0a84ff
        primaryPress = 0x0060df
        primaryText = 0xffffff
      } else if (model.uiMode === 'discard') {
        primaryLabel = 'Discard'
        primaryNormal = 0xff3b30
        primaryPress = 0xb3251d
        primaryText = 0xffffff
      } else if (model.uiMode === 'ok') {
        primaryLabel = 'OK'
        primaryNormal = 0x0a84ff
        primaryPress = 0x0060df
        primaryText = 0xffffff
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

      const showLater = model.uiMode === 'retry'
      ui.secondary.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.secondary,
        color: showLater ? 0xffffff : 0x000000,
        text_size: LAYOUT.secondary.text_size,
        normal_color: showLater ? 0x2c2c2e : 0x000000,
        press_color: showLater ? 0x1c1c1e : 0x000000,
        radius: Math.round(px(12)),
        text: showLater ? 'Later' : ' '
      })
    },

    beginSend() {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (model.returnTimerId !== null) {
        clearTimeout(model.returnTimerId)
        model.returnTimerId = null
      }
      if (!model.clientNoteId || !model.path || !model.recordedAt) {
        model.phase = 'permanent'
        model.uiMode = 'discard'
        model.title = 'Could not send'
        model.message = 'Recording details are missing. Discard it.'
        this.sync()
        return
      }
      model.phase = 'reading'
      model.uiMode = 'none'
      model.title = 'Sending'
      model.message = 'Reading recording...'
      model.sent = 0
      model.total = 0
      model.error = null
      this.sync()

      const entry: PendingNote = {
        clientNoteId: model.clientNoteId,
        path: model.path,
        recordedAt: model.recordedAt,
        status: 'pending'
      }
      const owner = model
      const isOwner = () => this.state.model === owner && !owner.destroyRequested
      sendSingleNote(
        this,
        entry,
        {
          onProgress: (info) => {
            if (!isOwner()) return
            const current = owner
            if (info.phase === 'reading') {
              current.phase = 'reading'
              current.title = 'Sending'
              current.message = 'Reading recording...'
            } else if (info.phase === 'sending') {
              current.phase = 'sending'
              current.title = 'Sending'
              current.sent = info.sent
              current.total = info.total
              current.message = 'Sending ' + info.sent + ' / ' + info.total
            } else {
              current.phase = 'transcribing'
              current.title = 'Transcribing'
              if (info.total > 0) current.total = info.total
              current.sent = current.total
              current.message = 'Transcribing...'
            }
            this.sync()
          }
        },
        () => {
          return isOwner()
        }
      )
        .then((outcome) => {
          if (!isOwner()) return
          this.handleOutcome(outcome)
        })
        .catch(() => {
          if (!isOwner()) return
          owner.phase = 'error'
          owner.uiMode = 'retry'
          owner.title = 'Could not send'
          owner.message = 'Could not reach the backend. Try again.'
          this.sync()
        })
    },

    handleOutcome(outcome: SendOutcome) {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (outcome.kind === 'success') {
        model.phase = 'done'
        model.uiMode = 'none'
        model.title = 'Done'
        model.message = 'Note ready'
        this.sync()
        replace({
          url: 'page/note/index.page',
          params: { mode: 'result', note: outcome.note }
        })
        return
      }
      if (outcome.kind === 'cancelled') return
      if (outcome.kind === 'offline') {
        model.phase = 'offline'
        model.uiMode = 'ok'
        model.title = 'Saved'
        model.message = outcome.message || OFFLINE_MESSAGE
        this.sync()
        model.returnTimerId = setTimeout(() => {
          this.goRecord(true)
        }, 3000)
        return
      }
      const error = outcome.error
      model.error = error
      model.title = 'Could not send'
      if (error.kind === 'permanent') {
        const fresh = loadPending()
        savePending(setPendingStatus(fresh, model.clientNoteId, 'failed'))
        model.phase = 'permanent'
        model.uiMode = 'discard'
        model.message = error.message
        this.sync()
        return
      }
      model.phase = 'error'
      model.uiMode = 'retry'
      model.message = error.message
      this.sync()
    },

    onPrimaryTap() {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (model.uiMode === 'retry') {
        this.beginSend()
        return
      }
      if (model.uiMode === 'ok') {
        this.goRecord(true)
        return
      }
      if (model.uiMode === 'discard') {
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
                this.discardNote()
              }
            }
          })
        } catch (error) {
          model.message = 'Could not open the confirm dialog.'
          this.sync()
        }
      }
    },

    onSecondaryTap() {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (model.uiMode === 'retry') {
        this.goRecord(true)
      }
    },

    discardNote() {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      const list = loadPending()
      savePending(removePending(list, model.clientNoteId))
      deleteRecordingFile(model.path)
      this.goRecord(false)
    },

    goRecord(skipSync: boolean) {
      const model = this.state.model
      if (model && model.returnTimerId !== null) {
        clearTimeout(model.returnTimerId)
        model.returnTimerId = null
      }
      replace({
        url: 'page/record/index.page',
        params: { skipSync: skipSync }
      })
    },

    onDestroy() {
      const model = this.state.model
      if (model) {
        model.destroyRequested = true
        if (model.returnTimerId !== null) {
          clearTimeout(model.returnTimerId)
          model.returnTimerId = null
        }
      }
      this.state.widgets = null
    }
  })
)
