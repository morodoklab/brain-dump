import { px } from '@zos/utils'

function p(value: number): number {
  return Math.round(px(value))
}

export const LAYOUT = {
  screen: { x: 0, y: 0, w: p(390), h: p(450), angle: 0, radius: 0 },
  headerTitle: {
    x: p(24),
    y: p(68),
    w: p(200),
    h: p(40),
    text_size: p(30)
  },
  actionButton: {
    x: p(278),
    y: p(66),
    w: p(88),
    h: p(36),
    text_size: p(20)
  },
  noteTitle: {
    x: p(24),
    y: p(114),
    w: p(342),
    h: p(80),
    text_size: p(26)
  },
  date: {
    x: p(24),
    y: p(206),
    w: p(342),
    h: p(26),
    text_size: p(18)
  },
  summary: {
    x: p(24),
    y: p(244),
    w: p(342),
    h: p(180),
    text_size: p(22)
  }
}
