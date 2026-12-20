import { px } from '@zos/utils'

function p(value: number): number {
  return Math.round(px(value))
}

export const LAYOUT = {
  screen: { x: 0, y: 0, w: p(390), h: p(450) },
  title: {
    x: p(24),
    y: p(64),
    w: p(342),
    h: p(48),
    text_size: p(36)
  },
  record: {
    x: p(24),
    y: p(168),
    w: p(342),
    h: p(76),
    text_size: p(28)
  }
}
