import { charWidth, cellsEqual, emptyCell, type Cell } from './cell.js'
import { stylesEqual, type Style } from './style.js'

export interface CellDiff {
  x: number
  y: number
  cell: Cell
}

/** Mutable grid of styled cells with explicit dimensions. */
export class CellBuffer {
  readonly width: number
  readonly height: number
  private readonly cells: Cell[]

  constructor(width: number, height: number, style: Style = {}) {
    this.width = Math.max(0, Math.floor(width))
    this.height = Math.max(0, Math.floor(height))
    this.cells = new Array<Cell>(this.width * this.height)
    const blank = emptyCell(style)
    for (let i = 0; i < this.cells.length; i++) this.cells[i] = blank
  }

  static fromLines(lines: Cell[][], width: number, height = lines.length): CellBuffer {
    const buf = new CellBuffer(width, height)
    for (let y = 0; y < Math.min(height, lines.length); y++) {
      const line = lines[y] ?? []
      for (let x = 0; x < Math.min(width, line.length); x++) {
        const cell = line[x]
        if (cell) buf.set(x, y, cell.char, cell.style)
      }
    }
    return buf
  }

  get(x: number, y: number): Cell | undefined {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return undefined
    return this.cells[y * this.width + x]
  }

  set(x: number, y: number, char: string, style: Style = {}): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return
    const w = char === '' ? 0 : charWidth(char.codePointAt(0) ?? 0)
    if (w === 0) return
    this.cells[y * this.width + x] = { char, width: w, style }
    if (w === 2 && x + 1 < this.width) {
      this.cells[y * this.width + x + 1] = { char: '', width: 0, style }
    }
  }

  setCell(x: number, y: number, cell: Cell): void {
    this.set(x, y, cell.char, cell.style)
  }

  clear(style: Style = {}): void {
    const blank = emptyCell(style)
    for (let i = 0; i < this.cells.length; i++) this.cells[i] = blank
  }

  /** Write a string at (x, y); wide characters take two columns. */
  writeText(x: number, y: number, text: string, style: Style = {}): number {
    let col = x
    for (const ch of text) {
      const code = ch.codePointAt(0) ?? 0
      if (code === 0x0a || code === 0x0d) continue
      const w = charWidth(code)
      if (w === 0) continue
      if (col + w > this.width) break
      this.set(col, y, ch, style)
      col += w
    }
    return col
  }

  /** Copy a row's cells into a new array. */
  getLine(y: number): Cell[] {
    const line: Cell[] = []
    for (let x = 0; x < this.width; x++) line.push(this.get(x, y) ?? emptyCell())
    return line
  }

  getLines(): Cell[][] {
    const lines: Cell[][] = []
    for (let y = 0; y < this.height; y++) lines.push(this.getLine(y))
    return lines
  }

  /** Shift rows up by `count`, filling vacated bottom rows with blanks. */
  shiftUp(count: number): void {
    if (count <= 0) return
    const shift = Math.min(count, this.height)
    for (let y = 0; y < this.height - shift; y++) {
      const src = (y + shift) * this.width
      const dst = y * this.width
      for (let x = 0; x < this.width; x++) this.cells[dst + x] = this.cells[src + x] ?? emptyCell()
    }
    const blank = emptyCell()
    for (let y = this.height - shift; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) this.cells[y * this.width + x] = blank
    }
  }

  /** Cell-level diff. Continuation cells of wide chars are skipped (covered by their lead cell). */
  diff(next: CellBuffer): CellDiff[] {
    const diffs: CellDiff[] = []
    const h = Math.min(this.height, next.height)
    const w = Math.min(this.width, next.width)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const a = this.get(x, y)
        const b = next.get(x, y)
        if (!a || !b) continue
        if (b.width === 0) continue
        // If the previous cell at this position was the tail of a wide char whose lead
        // changed, the tail cell must be redrawn even when it visually matches.
        const prevTail = x > 0 && (this.get(x - 1, y)?.width ?? 0) === 2
        const nextTail = x > 0 && (next.get(x - 1, y)?.width ?? 0) === 2
        if (!cellsEqual(a, b) || (prevTail && !nextTail)) diffs.push({ x, y, cell: b })
      }
    }
    return diffs
  }

  /** Plain-text snapshot (without ANSI), useful for tests. */
  toText(): string {
    const lines: string[] = []
    for (let y = 0; y < this.height; y++) {
      let line = ''
      for (let x = 0; x < this.width; x++) {
        const cell = this.get(x, y)
        if (cell && cell.width !== 0) line += cell.char
      }
      lines.push(line.replace(/\s+$/, ''))
    }
    return lines.join('\n').replace(/\n+$/, '')
  }

  clone(): CellBuffer {
    const buf = new CellBuffer(this.width, this.height)
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i] ?? emptyCell()
      buf.cells[i] = { char: c.char, width: c.width, style: { ...c.style } }
    }
    return buf
  }

  stylesMatchAt(x: number, y: number, style: Style): boolean {
    const cell = this.get(x, y)
    return !!cell && stylesEqual(cell.style, style)
  }
}
