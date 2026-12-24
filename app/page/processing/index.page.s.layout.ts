import { px } from '@zos/utils'

function p(value: number): number {
  return Math.round(px(value))
}

export const LAYOUT = {
  screen: { x: 0, y: 0, w: p(390), h: p(450), angle: 0, radius: 0 },
  title: {
    x: p(24),
    y: p(68),
    w: p(342),
    h: p(40),
    text_size: p(30)
  },
  message: {
    x: p(24),
    y: p(120),
    w: p(342),
    h: p(72),
    text_size: p(24)
  },
  progressBg: {
    x: p(24),
    y: p(206),
    w: p(342),
    h: p(16),
    angle: 0,
    radius: 0
  },
  progressFill: {
    x: p(24),
    y: p(206),
    w: p(1),
    h: p(16),
    angle: 0,
    radius: 0
  },
  primary: {
    x: p(24),
    y: p(284),
    w: p(342),
    h: p(58),
    text_size: p(28)
  },
  secondary: {
    x: p(24),
    y: p(352),
    w: p(342),
    h: p(46),
    text_size: p(22)
  }
}
