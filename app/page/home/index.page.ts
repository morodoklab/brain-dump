import * as hmUI from '@zos/ui'
import { px } from '@zos/utils'
import { push } from '@zos/router'
import { BasePage } from '@zeppos/zml/base-page'
import { LAYOUT } from 'zosLoader:./index.page.[pf].layout.js'

function errorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message)
  }
  return String(error)
}

Page(
  BasePage({
    model: null as { title: string } | null,

    onInit() {
      this.model = { title: 'Brain Dump' }
    },

    build() {
      try {
        this.draw()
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
        text: this.model ? this.model.title : 'Brain Dump'
      })
      hmUI.createWidget(hmUI.widget.BUTTON, {
        ...LAYOUT.record,
        text: 'Record',
        color: 0xffffff,
        text_size: LAYOUT.record.text_size,
        normal_color: 0x0a84ff,
        press_color: 0x0060df,
        click_func: () => {
          push({ url: 'page/record/index.page' })
        }
      })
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
        text: 'Home error: ' + errorMessage(error)
      })
    }
  })
)
