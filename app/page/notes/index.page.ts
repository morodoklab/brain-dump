import * as hmUI from '@zos/ui'
import { px } from '@zos/utils'
import { BasePage } from '@zeppos/zml/base-page'
import { back, push } from '@zos/router'
import { addListener, removeListener } from '@zos/ble'
import {
  createModal,
  MODAL_CONFIRM,
  showToast,
  GESTURE_RIGHT,
  offGesture,
  onGesture
} from '@zos/interaction'
import { LAYOUT } from 'zosLoader:./index.page.[pf].layout.js'
import { CALL_TYPES, METHODS } from '../../shared/messages.js'
import type { GetNotesReply } from '../../shared/messages.js'
import type { Note } from '../../shared/note.js'
import {
  MAX_CACHED_NOTES,
  MAX_NOTES,
  formatSyncProgress,
  mergeNoteLists,
  parseNote,
  parseNotes,
  sortNotesNewestFirst,
  toCacheNote
} from '../../shared/notes.js'
import type { PendingNote } from '../../shared/pending.js'
import { removePending, pendingCount } from '../../shared/pending.js'
import {
  loadNotesCache,
  loadPending,
  saveNotesCache,
  savePending
} from '../../utils/storage.js'
import {
  applyNoteReady,
  deleteRecordingFile,
  isSyncRunning,
  syncPending
} from '../../utils/sync.js'
import { formatNoteTime } from '../../utils/format.js'

interface NotesRow {
  kind: 'ready' | 'pending' | 'failed'
  clientNoteId: string
  title: string
  subtitle: string
  note?: Note
  pending?: PendingNote
}

interface NotesModel {
  rows: NotesRow[]
  notes: Note[]
  pending: PendingNote[]
  banner: string
  syncBusy: boolean
  syncRetryTimerId: number | null
  destroyRequested: boolean
}

interface WidgetRef {
  setProperty(prop: unknown, value: unknown): boolean
}

interface NotesUi {
  list: WidgetRef
  banner: WidgetRef
  empty: WidgetRef
}

function makeModel(): NotesModel {
  return {
    rows: [],
    notes: [],
    pending: [],
    banner: '',
    syncBusy: false,
    syncRetryTimerId: null,
    destroyRequested: false
  }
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

function buildRows(pending: PendingNote[], notes: Note[]): NotesRow[] {
  const rows: NotesRow[] = []
  const pendingIds: Record<string, boolean> = {}
  for (let index = 0; index < pending.length; index += 1) {
    const item = pending[index]
    pendingIds[item.clientNoteId] = true
    const failed = item.status === 'failed'
    rows.push({
      kind: failed ? 'failed' : 'pending',
      clientNoteId: item.clientNoteId,
      title: failed ? 'Failed, tap to discard' : 'Waiting for phone',
      subtitle: formatNoteTime(item.recordedAt) || ' ',
      pending: item
    })
  }
  const sorted = sortNotesNewestFirst(notes)
  for (let index = 0; index < sorted.length; index += 1) {
    const note = sorted[index]
    if (pendingIds[note.clientNoteId]) continue
    rows.push({
      kind: 'ready',
      clientNoteId: note.clientNoteId,
      title: note.title || 'Untitled note',
      subtitle: formatNoteTime(note.recordedAt) || ' ',
      note: note
    })
  }
  return rows
}

Page(
  BasePage({
    state: {
      model: null as NotesModel | null,
      widgets: null as NotesUi | null
    },

    onInit() {
      const model = makeModel()
      model.pending = loadPending()
      model.notes = loadNotesCache()
      model.rows = buildRows(model.pending, model.notes)
      this.state.model = model
      try {
        addListener((status?: boolean) => {
          this.onBleStatus(status)
        })
      } catch (error) {
        // BLE status listener is optional.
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
              this.goBack()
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
        if (!this.state.model) {
          this.state.model = makeModel()
        }
        this.draw()
        this.refreshView()
        this.requestSideNotes()
        this.startSync()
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
        text: 'Notes'
      })
      const banner = hmUI.createWidget(hmUI.widget.TEXT, {
        ...LAYOUT.banner,
        color: 0x8e8e93,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: ' '
      })
      const model = this.state.model
      const rows = model ? model.rows : []
      const initialData = rows.map((row) => ({
        title: row.title || ' ',
        subtitle: row.subtitle || ' '
      }))
      const list = hmUI.createWidget(hmUI.widget.SCROLL_LIST, {
        ...LAYOUT.list,
        item_space: LAYOUT.itemSpace,
        item_config: [
          {
            type_id: 1,
            item_height: LAYOUT.itemHeight,
            item_bg_color: 0x1c1c1e,
            item_bg_radius: LAYOUT.itemRadius,
            text_view: [
              {
                ...LAYOUT.rowTitle,
                key: 'title',
                color: 0xffffff,
                text_style: hmUI.text_style.ELLIPSIS,
                action: true
              },
              {
                ...LAYOUT.rowSubtitle,
                key: 'subtitle',
                color: 0x8e8e93,
                action: true
              }
            ],
            text_view_count: 2
          }
        ],
        item_config_count: 1,
        data_array: initialData,
        data_count: initialData.length,
        item_click_func: (_list: any, index: number, _key: string) => {
          this.onRowTap(index)
        }
      })
      const empty = hmUI.createWidget(hmUI.widget.TEXT, {
        ...LAYOUT.empty,
        color: 0x8e8e93,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: ' '
      })
      this.state.widgets = {
        list: list as unknown as WidgetRef,
        banner,
        empty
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
        text: 'Notes error: ' + errorMessage(error)
      })
    },

    reloadData() {
      const model = this.state.model
      if (!model) return
      model.pending = loadPending()
      model.notes = loadNotesCache()
      model.rows = buildRows(model.pending, model.notes)
      this.refreshView()
    },

    refreshView() {
      const model = this.state.model
      const ui = this.state.widgets
      if (!model || !ui || model.destroyRequested) return
      const data = model.rows.map((row) => ({
        title: row.title || ' ',
        subtitle: row.subtitle || ' '
      }))
      const updateProp = (hmUI.prop as unknown as Record<string, unknown>).UPDATE_DATA
      try {
        ui.list.setProperty(updateProp, {
          data_array: data,
          data_count: data.length,
          on_page: 0
        })
      } catch (error) {
        // Keep the initial list if the update property is unavailable.
      }
      ui.banner.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.banner,
        color: 0x8e8e93,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: model.banner || ' '
      })
      ui.empty.setProperty(hmUI.prop.MORE, {
        ...LAYOUT.empty,
        color: 0x8e8e93,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: model.rows.length === 0 ? 'No notes yet' : ' '
      })
    },

    goBack() {
      try {
        back()
      } catch (error) {
        // Fallback to the Record entry page if back is unavailable.
        try {
          push({ url: 'page/record/index.page' })
        } catch (inner) {
          // ignore
        }
      }
    },

    requestSideNotes() {
      this.request<GetNotesReply>({ method: METHODS.GET_NOTES, params: {} }).then(
        (reply) => {
          const model = this.state.model
          if (!model || model.destroyRequested) return
          const remote = reply && Array.isArray(reply.notes) ? parseNotes(reply.notes, MAX_NOTES) : []
          if (remote.length === 0) return
          const remoteCache = remote.map((note) => toCacheNote(note))
          const merged = mergeNoteLists(loadNotesCache(), remoteCache, MAX_CACHED_NOTES)
          saveNotesCache(merged)
          this.reloadData()
        },
        () => {
          // Offline or side service unavailable; keep the local cache.
        }
      )
    },

    onBleStatus(status?: boolean) {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      if (status === true && pendingCount(loadPending()) > 0) {
        this.startSync()
      }
    },

    startSync() {
      const model = this.state.model
      if (!model || model.destroyRequested || model.syncBusy) return
      const pending = loadPending().filter((item) => item.status === 'pending')
      if (pending.length === 0) return
      if (isSyncRunning()) {
        if (model.syncRetryTimerId === null) {
          const owner = model
          model.syncRetryTimerId = setTimeout(() => {
            const current = this.state.model
            if (!current || current !== owner || current.destroyRequested) return
            current.syncRetryTimerId = null
            this.startSync()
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
          this.refreshView()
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
          this.refreshView()
        },
        onNoteSynced: () => {
          if (!isOwner()) return
          this.reloadData()
        },
        onNoteFailed: () => {
          if (!isOwner()) return
          this.reloadData()
        },
        shouldContinue: () => {
          return isOwner()
        }
      })
        .then((summary) => {
          if (!isOwner()) return
          owner.syncBusy = false
          if (summary.failed > 0 && !owner.banner) {
            owner.banner = summary.failed === 1 ? '1 note failed' : summary.failed + ' notes failed'
          }
          this.reloadData()
        })
        .catch(() => {
          if (!isOwner()) return
          owner.syncBusy = false
          owner.banner = 'Waiting for phone'
          this.reloadData()
        })
    },

    onCall(data: any) {
      const payload = parseCallData(data)
      if (!payload || payload.type !== CALL_TYPES.NOTE_READY) return
      const note = parseNote(payload.note)
      if (!note) return
      applyNoteReady(note)
      this.reloadData()
    },

    onRowTap(index: number) {
      const model = this.state.model
      if (!model || model.destroyRequested) return
      const row = model.rows[index]
      if (!row) return
      if (row.kind === 'ready' && row.note) {
        push({
          url: 'page/note/index.page',
          params: { mode: 'detail', note: row.note }
        })
        return
      }
      if (row.kind === 'failed' && row.pending) {
        const pendingEntry = row.pending
        try {
          const modal = createModal({
            content: 'Discard this failed note?',
            autoHide: false,
            onClick: (keyObj: { type: number }) => {
              try {
                modal.show(false)
              } catch (error) {
                // ignore
              }
              if (keyObj && keyObj.type === MODAL_CONFIRM) {
                this.discardPending(pendingEntry.clientNoteId, pendingEntry.path)
              }
            }
          })
        } catch (error) {
          model.banner = 'Could not open the confirm dialog.'
          this.refreshView()
        }
        return
      }
      try {
        showToast({ content: 'Waiting for phone' })
      } catch (error) {
        // ignore
      }
    },

    discardPending(clientNoteId: string, path: string) {
      const list = loadPending()
      savePending(removePending(list, clientNoteId))
      deleteRecordingFile(path)
      const model = this.state.model
      if (model && !model.destroyRequested && !model.banner) {
        model.banner = 'Failed note discarded'
      }
      this.reloadData()
    },

    onDestroy() {
      try {
        offGesture()
      } catch (error) {
        // ignore
      }
      const model = this.state.model
      if (model) {
        model.destroyRequested = true
        if (model.syncRetryTimerId !== null) {
          clearTimeout(model.syncRetryTimerId)
          model.syncRetryTimerId = null
        }
      }
      try {
        removeListener()
      } catch (error) {
        // ignore
      }
      this.state.widgets = null
    }
  })
)
