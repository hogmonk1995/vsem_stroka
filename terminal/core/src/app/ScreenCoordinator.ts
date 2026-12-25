import { AnsiWriter, CURSOR_HIDE, CURSOR_SHOW } from '../buffer/ansi.js'
import { CellBuffer } from '../buffer/CellBuffer.js'
import { emptyCell, type Cell } from '../buffer/cell.js'
import { detectColorLevel, type ColorLevel } from '../buffer/style.js'

export interface TerminalWriter {
  write(data: string): void
}

export interface LineOwnership {
  readonly id: symbol
  readonly isActive: boolean
  setLines(lines: Cell[][]): void
  setCursor(x: number, y: number): void
  release(): void
}

export interface ScreenCoordinatorOptions {
  stdout?: TerminalWriter
  columns?: number
  rows?: number
  colorLevel?: ColorLevel
  /** Upper bound for committed output lines; older lines are dropped (ring buffer). */
  maxCommittedLines?: number
  /**
   * Coalesce flushes within one microtask (off by default). Useful for
   * high-frequency pushes on long-lived connections; synchronous semantics
   * and tests are unaffected while it stays off.
   */
  coalesceFlush?: boolean
}

/** Default cap so long-running sessions (ws pushes, logs) cannot exhaust memory. */
export const DEFAULT_MAX_COMMITTED_LINES = 5000

/**
 * Owns the physical screen and enforces the output/input split:
 * - `committed` + `active` are rendered by the Vue pipeline (append-only blocks).
 * - exactly one `LineOwnership` holder may write the input region at a time.
 *
 * Only the cell-level diff between the front and back buffers is emitted to stdout.
 */
export class ScreenCoordinator {
  private readonly stdout: TerminalWriter
  private readonly colorLevel: ColorLevel
  private width: number
  private height: number
  private front: CellBuffer
  private committed: Cell[][] = []
  private active: Cell[][] = []
  private inputLines: Cell[][] = [[]]
  private cursor: { x: number; y: number } | null = null
  private owner: LineOwnership | null = null
  private prevLogicalCount = 0
  private started = false
  private cursorVisible = true
  private readonly maxCommittedLines: number
  private readonly coalesceFlush: boolean
  private flushQueued = false

  constructor(options: ScreenCoordinatorOptions = {}) {
    this.stdout = options.stdout ?? process.stdout
    this.colorLevel = options.colorLevel ?? detectColorLevel()
    this.width = Math.max(1, options.columns ?? 80)
    this.height = Math.max(1, options.rows ?? 24)
    this.maxCommittedLines = Math.max(
      this.height,
      options.maxCommittedLines ?? DEFAULT_MAX_COMMITTED_LINES,
    )
    this.coalesceFlush = options.coalesceFlush ?? false
    this.front = new CellBuffer(this.width, this.height)
  }

  get columns(): number {
    return this.width
  }

  get rows(): number {
    return this.height
  }

  /** 0-based y where the input region begins in the current visible screen. */
  get inputStartRow(): number {
    const logical = this.logicalCount()
    const visibleStart = Math.max(0, logical - this.height)
    return Math.max(0, this.committed.length + this.active.length - visibleStart)
  }

  get committedLineCount(): number {
    return this.committed.length
  }

  /** Request exclusive ownership of the input line region. */
  acquireLineOwner(id: symbol = Symbol('line-owner')): LineOwnership | null {
    if (this.owner) return null
    const self = this
    const ownership: LineOwnership = {
      id,
      get isActive(): boolean {
        return self.owner === ownership
      },
      setLines(lines: Cell[][]): void {
        if (!this.isActive) throw new Error('LineOwnership is not active')
        self.inputLines = lines.map((line) => self.normalizeLine(line))
        self.flush()
      },
      setCursor(x: number, y: number): void {
        if (!this.isActive) throw new Error('LineOwnership is not active')
        self.cursor = { x, y }
        self.flush()
      },
      release(): void {
        if (!this.isActive) return
        self.owner = null
        self.cursor = null
        self.inputLines = [[]]
      },
    }
    this.owner = ownership
    return ownership
  }

  /** Release the current line owner without needing its handle. */
  releaseLineOwner(): void {
    this.owner?.release()
  }

  /** Commit the current Vue-rendered block as an immutable part of the output region. */
  commitActiveBlock(): void {
    if (this.active.length === 0) return
    for (const line of this.active) this.committed.push(line)
    this.active = []
    this.trimCommitted()
    this.flush()
  }

  /** Replace the current Vue-rendered block (not yet committed). */
  setActiveBlock(lines: Cell[][]): void {
    this.active = lines.map((line) => this.normalizeLine(line))
    this.flush()
  }

  setCursorVisible(visible: boolean): void {
    if (this.cursorVisible === visible) return
    this.cursorVisible = visible
    this.stdout.write(visible ? CURSOR_SHOW : CURSOR_HIDE)
  }

  resize(columns: number, rows: number): void {
    this.width = Math.max(1, columns)
    this.height = Math.max(1, rows)
    this.front = new CellBuffer(this.width, this.height)
    this.started = false
    this.flush()
  }

  /** Append plain text as an immutable output block (for logs / results). */
  appendText(text: string, style: Parameters<CellBuffer['writeText']>[3] = {}): void {
    const lines = text.split(/\r?\n/)
    const block: Cell[][] = lines.map((line) => {
      const cells: Cell[] = []
      for (let x = 0; x < this.width; x++) cells.push(emptyCell())
      const buf = new CellBuffer(this.width, 1)
      buf.writeText(0, 0, line, style)
      return buf.getLine(0)
    })
    this.committed.push(...block)
    this.trimCommitted()
    this.flush()
  }

  /** Emit only the changed cells since the previous frame. */
  flush(): string {
    // With coalesceFlush enabled, redundant calls within one microtask are
    // absorbed; the caller that started the batch performs the actual write.
    if (this.coalesceFlush && this.flushQueued) return ''
    if (this.coalesceFlush) {
      this.flushQueued = true
      queueMicrotask(() => {
        this.flushQueued = false
      })
    }
    const total = this.logicalCount()
    const visibleStart = Math.max(0, total - this.height)
    const prevVisibleStart = Math.max(0, this.prevLogicalCount - this.height)
    const scrollDelta = visibleStart - prevVisibleStart
    const writer = new AnsiWriter(this.colorLevel)
    let forceFullClear = false

    if (!this.started) {
      writer.raw('\x1b[2J\x1b[H')
      this.started = true
      forceFullClear = true
    } else if (scrollDelta > 0) {
      // Terminal scrolls up naturally when lines are emitted at the bottom row.
      writer.raw(`\x1b[${this.height};1H`)
      writer.raw('\r\n'.repeat(scrollDelta))
      this.front.shiftUp(scrollDelta)
    } else if (scrollDelta < 0) {
      // Region shrank so previously scrolled-off lines become visible again.
      writer.raw('\x1b[2J\x1b[H')
      this.front.clear()
      forceFullClear = true
    }

    const visible = this.visibleLines(visibleStart)
    const back = CellBuffer.fromLines(visible, this.width, this.height)
    const diffs = forceFullClear ? this.fullDiff(back) : this.front.diff(back)
    for (const { x, y, cell } of diffs) writer.writeDiffCell(cell, x, y)
    writer.resetStyle()

    if (this.cursor && this.cursorVisible) {
      const inputStart = this.committed.length + this.active.length
      const row = Math.max(0, Math.min(this.height - 1, inputStart - visibleStart + this.cursor.y))
      const col = Math.max(0, Math.min(this.width - 1, this.cursor.x))
      writer.moveTo(col, row)
    }
    writer.raw(this.cursorVisible ? CURSOR_SHOW : CURSOR_HIDE)

    this.front = back
    this.prevLogicalCount = total
    const output = writer.toString()
    this.stdout.write(output)
    return output
  }

  /** Plain-text snapshot of the visible screen, for tests and debugging. */
  snapshot(): string {
    const total = this.logicalCount()
    const visibleStart = Math.max(0, total - this.height)
    return CellBuffer.fromLines(this.visibleLines(visibleStart), this.width, this.height).toText()
  }

  private logicalCount(): number {
    return this.committed.length + this.active.length + this.inputLines.length
  }

  /** Drop the oldest committed lines once the ring-buffer cap is exceeded. */
  private trimCommitted(): void {
    if (this.committed.length <= this.maxCommittedLines) return
    this.committed = this.committed.slice(this.committed.length - this.maxCommittedLines)
  }

  private visibleLines(visibleStart: number): Cell[][] {
    const logical = [...this.committed, ...this.active, ...this.inputLines]
    const lines: Cell[][] = []
    for (let i = visibleStart; i < Math.min(visibleStart + this.height, logical.length); i++) {
      lines.push(logical[i] ?? [])
    }
    while (lines.length < this.height) lines.push([])
    return lines
  }

  private fullDiff(back: CellBuffer): Array<{ x: number; y: number; cell: Cell }> {
    const diffs: Array<{ x: number; y: number; cell: Cell }> = []
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const cell = back.get(x, y)
        if (cell && cell.width !== 0) diffs.push({ x, y, cell })
      }
    }
    return diffs
  }

  private normalizeLine(line: Cell[]): Cell[] {
    const cells: Cell[] = []
    for (let x = 0; x < this.width; x++) cells.push(line[x] ?? emptyCell())
    return cells
  }
}
