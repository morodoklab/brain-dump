import { px } from '@zos/utils'

function p(value: number): number {
  return Math.round(px(value))
}

export const LAYOUT = {
  screen: { x: 0, y: 0, w: p(390), h: p(450), angle: 0, radius: 0 },
  title: {
    x: p(24),
    y: p(68),
    w: p(230),
    h: p(40),
    text_size: p(30)
  },
  notesButton: {
    x: p(282),
    y: p(66),
    w: p(84),
    h: p(36),
    text_size: p(20)
  },
  recDot: {
    x: p(187),
    y: p(112),
    w: p(16),
    h: p(16),
    angle: 0,
    radius: 0
  },
  timer: {
    x: p(24),
    y: p(128),
    w: p(342),
    h: p(64),
    text_size: p(50)
  },
  hint: {
    x: p(24),
    y: p(194),
    w: p(342),
    h: p(24),
    text_size: p(18)
  },
  message: {
    x: p(24),
    y: p(220),
    w: p(342),
    h: p(62),
    text_size: p(20)
  },
  primary: {
    x: p(24),
    y: p(286),
    w: p(342),
    h: p(58),
    text_size: p(28)
  },
  discard: {
    x: p(95),
    y: p(352),
    w: p(200),
    h: p(38),
    text_size: p(20)
  },
  banner: {
    x: p(24),
    y: p(398),
    w: p(342),
    h: p(46),
    text_size: p(16)
  }
}
