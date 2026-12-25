import type { CellDiff } from './CellBuffer.js'
import type { Cell } from './cell.js'
import { detectColorLevel, styleDiffAnsi, type ColorLevel, type Style } from './style.js'

export const CURSOR_HIDE = '\x1b[?25l'
export const CURSOR_SHOW = '\x1b[?25h'
export const CLEAR_TO_END_OF_LINE = '\x1b[K'
export const RESET_SGR = '\x1b[0m'

/** Emits minimal ANSI sequences: absolute cursor moves + SGR transitions only. */
export class AnsiWriter {
  private readonly parts: string[] = []
  private cursorX = -1
  private cursorY = -1
  private currentStyle: Style = {}
  private lastCellStyle: Style = {}

  constructor(readonly colorLevel: ColorLevel = detectColorLevel()) {}

  moveTo(x: number, y: number): this {
    if (this.cursorX === x && this.cursorY === y) return this
    this.parts.push(`\x1b[${y + 1};${x + 1}H`)
    this.cursorX = x
    this.cursorY = y
    return this
  }

  setStyle(style: Style): this {
    const ansi = styleDiffAnsi(this.currentStyle, style, this.colorLevel)
    if (ansi) this.parts.push(ansi)
    this.currentStyle = { ...style }
    return this
  }

  /**
   * Strip C0 control characters from user-controlled text. Without this, a
   * string like `\x1b[2J` printed via api.print would be re-emitted verbatim
   * and interpreted by the real terminal (injection). ESC, CR/LF and other
   * C0 bytes never appear inside a single cell, so dropping them is safe;
   * genuine control sequences are only ever emitted by this writer itself.
   */
  private static readonly C0 = /[\x00-\x1f\x7f]/g

  sanitizeChar(ch: string): string {
    return ch.replace(AnsiWriter.C0, '')
  }

  writeCell(cell: Cell, x: number, y: number): this {
    if (cell.width === 0) return this
    this.moveTo(x, y)
    this.setStyle(cell.style)
    this.parts.push(this.sanitizeChar(cell.char))
    this.cursorX += cell.width
    return this
  }

  /** Write a cell from a diff stream, preserving SGR across adjacent cells. */
  writeDiffCell(cell: Cell, x: number, y: number): this {
    if (cell.width === 0) return this
    this.moveTo(x, y)
    const ansi = styleDiffAnsi(this.lastCellStyle, cell.style, this.colorLevel)
    if (ansi) this.parts.push(ansi)
    this.currentStyle = { ...cell.style }
    this.lastCellStyle = { ...cell.style }
    this.parts.push(this.sanitizeChar(cell.char))
    this.cursorX += cell.width
    return this
  }

  writeText(text: string, style: Style = {}): this {
    this.setStyle(style)
    this.parts.push(text.replace(AnsiWriter.C0, ''))
    return this
  }

  raw(sequence: string): this {
    this.parts.push(sequence)
    return this
  }

  clearLine(): this {
    this.parts.push(CLEAR_TO_END_OF_LINE)
    return this
  }

  resetStyle(): this {
    const hasStyle = Object.values(this.currentStyle).some((v) => v !== undefined)
    if (hasStyle) {
      this.parts.push(RESET_SGR)
      this.currentStyle = {}
      this.lastCellStyle = {}
    }
    return this
  }

  invalidateCursor(): this {
    this.cursorX = -1
    this.cursorY = -1
    this.currentStyle = {}
    this.lastCellStyle = {}
    return this
  }

  toString(): string {
    return this.parts.join('')
  }
}

export function renderCellDiffs(diffs: CellDiff[], level?: ColorLevel): string {
  if (diffs.length === 0) return ''
  const writer = new AnsiWriter(level)
  for (const { x, y, cell } of diffs) writer.writeDiffCell(cell, x, y)
  writer.resetStyle()
  return writer.toString()
}
