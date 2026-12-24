import * as hmUI from '@zos/ui'
import { px } from '@zos/utils'
import { BasePage } from '@zeppos/zml/base-page'
import { back, replace } from '@zos/router'
import { GESTURE_RIGHT, offGesture, onGesture } from '@zos/interaction'
import { LAYOUT } from 'zosLoader:./index.page.[pf].layout.js'
import type { Note } from '../../shared/note.js'
import { parseNote } from '../../shared/notes.js'
import { formatNoteTime } from '../../utils/format.js'

interface NoteModel {
  mode: 'result' | 'detail'
  note: Note | null
  destroyRequested: boolean
}

interface WidgetRef {
  setProperty(prop: unknown, value: unknown): boolean
}

interface NoteUi {
  action: WidgetRef | null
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

function estimateHeight(text: string, charsPerLine: number, lineHeight: number): number {
  const length = typeof text === 'string' ? text.length : 0
  const lines = Math.max(1, Math.ceil(length / charsPerLine))
  return lines * lineHeight + 8
}

Page(
  BasePage({
    state: {
      model: null as NoteModel | null,
      widgets: null as NoteUi | null
    },

    onInit(params?: unknown) {
      const parsed = parseParams(params)
      let rawNote: unknown = parsed.note
      if (typeof rawNote === 'string') {
        try {
          rawNote = JSON.parse(rawNote)
        } catch (error) {
          rawNote = null
        }
      }
      const note = parseNote(rawNote)
      const mode: 'result' | 'detail' = parsed.mode === 'detail' ? 'detail' : 'result'
      this.state.model = {
        mode: mode,
        note: note,
        destroyRequested: false
      }
      this.registerGestures()
    },

    onResume() {
      this.registerGestures()
    },

    registerGestures() {
      try {
        onGesture({
          callback: (event: number) => {
            const model = this.state.model
            if (event === GESTURE_RIGHT && model && !model.destroyRequested) {
              this.onActionTap()
            }
            return true
          }
        })
      } catch (error) {
        // Gestures are optional.
      }
    },

    build() {
      try {
        if (!this.state.model) return
        this.draw()
      } catch (error) {
        this.showError(error)
      }
    },

    draw() {
      const model = this.state.model
      if (!model) return
      const note = model.note
      const title = note ? note.title || 'Untitled note' : 'Note unavailable'
      const summary = note ? note.summary || ' ' : ' '
      const dateText = note ? formatNoteTime(note.recordedAt) || ' ' : ' '
      const titleHeight = Math.max(LAYOUT.noteTitle.h, estimateHeight(title, 22, 36))
      const dateY = LAYOUT.noteTitle.y + titleHeight + 10
      const summaryY = dateY + LAYOUT.date.h + 10
      const summaryHeight = Math.max(LAYOUT.summary.h, estimateHeight(summary, 26, 32))
      const contentHeight = Math.max(LAYOUT.screen.h, summaryY + summaryHeight + 30)

      hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 0,
        y: 0,
        w: LAYOUT.screen.w,
        h: contentHeight,
        angle: 0,
        radius: 0,
        color: 0x000000
      })
      hmUI.createWidget(hmUI.widget.TEXT, {
        ...LAYOUT.headerTitle,
        color: 0xffffff,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.NONE,
        text: 'Note'
      })
      let action: WidgetRef | null = null
      if (model.mode !== 'detail') {
        action = hmUI.createWidget(hmUI.widget.BUTTON, {
          ...LAYOUT.actionButton,
          text: 'Done',
          color: 0xffffff,
          text_size: LAYOUT.actionButton.text_size,
          normal_color: 0x2c2c2e,
          press_color: 0x1c1c1e,
          radius: Math.round(px(10)),
          click_func: () => {
            this.onActionTap()
          }
        })
      }
      hmUI.createWidget(hmUI.widget.TEXT, {
        ...LAYOUT.noteTitle,
        h: titleHeight,
        color: 0xffffff,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.TOP,
        text_style: hmUI.text_style.WRAP,
        text: title
      })
      hmUI.createWidget(hmUI.widget.TEXT, {
        ...LAYOUT.date,
        y: dateY,
        color: 0x8e8e93,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.TOP,
        text_style: hmUI.text_style.NONE,
        text: dateText
      })
      hmUI.createWidget(hmUI.widget.TEXT, {
        ...LAYOUT.summary,
        y: summaryY,
        h: summaryHeight,
        color: 0xe5e5ea,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.TOP,
        text_style: hmUI.text_style.WRAP,
        text: summary
      })
      this.state.widgets = {
        action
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
        text: 'Note error: ' + errorMessage(error)
      })
    },

    onActionTap() {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (model.mode === 'detail') {
        try {
          back()
        } catch (error) {
          replace({ url: 'page/notes/index.page' })
        }
        return
      }
      replace({ url: 'page/record/index.page', params: { skipSync: false } })
    },

    onDestroy() {
      try {
        offGesture()
      } catch (error) {
        // ignore
      }
      const model = this.state.model
      if (model) model.destroyRequested = true
      this.state.widgets = null
    }
  })
)
