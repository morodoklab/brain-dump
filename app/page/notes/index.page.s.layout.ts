import { px } from '@zos/utils'

function p(value: number): number {
  return Math.round(px(value))
}

export const LAYOUT = {
  screen: { x: 0, y: 0, w: p(390), h: p(450), angle: 0, radius: 0 },
  title: {
    x: p(24),
    y: p(68),
    w: p(200),
    h: p(40),
    text_size: p(30)
  },
  backButton: {
    x: p(284),
    y: p(66),
    w: p(82),
    h: p(36),
    text_size: p(20)
  },
  banner: {
    x: p(24),
    y: p(112),
    w: p(342),
    h: p(42),
    text_size: p(16)
  },
  list: {
    x: p(24),
    y: p(160),
    w: p(342),
    h: p(268)
  },
  empty: {
    x: p(24),
    y: p(260),
    w: p(342),
    h: p(40),
    text_size: p(22)
  },
  itemHeight: p(74),
  itemRadius: p(12),
  itemSpace: p(8),
  rowTitle: {
    x: p(12),
    y: p(10),
    w: p(318),
    h: p(30),
    text_size: p(24)
  },
  rowSubtitle: {
    x: p(12),
    y: p(42),
    w: p(318),
    h: p(24),
    text_size: p(18)
  }
}
