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
    h: p(44),
    text_size: p(34)
  },
  recDot: {
    x: p(187),
    y: p(116),
    w: p(16),
    h: p(16)
  },
  timer: {
    x: p(24),
    y: p(140),
    w: p(342),
    h: p(72),
    text_size: p(52)
  },
  hint: {
    x: p(24),
    y: p(214),
    w: p(342),
    h: p(26),
    text_size: p(20)
  },
  message: {
    x: p(24),
    y: p(246),
    w: p(342),
    h: p(84),
    text_size: p(22)
  },
  button: {
    x: p(24),
    y: p(338),
    w: p(342),
    h: p(68),
    text_size: p(28)
  }
}
