import type { Style } from './style.js'

/** An empty cell has char ' ' and width 1; a wide char's trailing cell has width 0. */
export interface Cell {
  char: string
  width: 0 | 1 | 2
  style: Style
}

export const EMPTY_STYLE: Style = {}

export function createCell(char = ' ', style: Style = EMPTY_STYLE): Cell {
  return { char, width: char === '' ? 0 : 1, style }
}

export function emptyCell(style: Style = EMPTY_STYLE): Cell {
  return { char: ' ', width: 1, style }
}

/** East Asian wide / fullwidth + common emoji ranges, sufficient for terminal layout. */
export function charWidth(codePoint: number): 0 | 1 | 2 {
  if (codePoint === 0) return 0
  // C0 control characters (ESC, BEL, CSI introducers, …) have no glyph. They
  // must never enter the cell buffer, otherwise user text like `\x1b[2J`
  // would be re-emitted verbatim by the ANSI writer and interpreted by the
  // real terminal (injection). Zero width = dropped by writeText/set.
  if (codePoint < 0x20 || codePoint === 0x7f) return 0
  if (
    (codePoint >= 0x1100 && codePoint <= 0x115f) ||
    codePoint === 0x2329 ||
    codePoint === 0x232a ||
    (codePoint >= 0x2e80 && codePoint <= 0x303e) ||
    (codePoint >= 0x3041 && codePoint <= 0x33ff) ||
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0xa000 && codePoint <= 0xa4cf) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe10 && codePoint <= 0xfe19) ||
    (codePoint >= 0xfe30 && codePoint <= 0xfe6f) ||
    (codePoint >= 0xff00 && codePoint <= 0xff60) ||
    (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
    (codePoint >= 0x1f300 && codePoint <= 0x1faff) ||
    (codePoint >= 0x20000 && codePoint <= 0x3fffd)
  ) {
    return 2
  }
  return 1
}

export function stringWidth(text: string): number {
  let width = 0
  for (const ch of text) width += charWidth(ch.codePointAt(0) ?? 0)
  return width
}

export function cellsEqual(a: Cell, b: Cell): boolean {
  if (a.char !== b.char || a.width !== b.width) return false
  const as = a.style
  const bs = b.style
  return (
    as.fg === bs.fg &&
    as.bg === bs.bg &&
    as.bold === bs.bold &&
    as.dim === bs.dim &&
    as.italic === bs.italic &&
    as.underline === bs.underline &&
    as.inverse === bs.inverse &&
    as.strikethrough === bs.strikethrough
  )
}
