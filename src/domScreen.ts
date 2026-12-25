import {
  CellBuffer,
  emptyCell,
  stringWidth,
  stylesEqual,
  type Cell,
  type Color,
  type LineOwnership,
  type ScreenCoordinator,
  type Style,
} from '@vsemstroka/core'

export interface DomScreenOptions {
  container: HTMLElement
  columns?: number
  rows?: number
  /** Upper bound for committed output lines; older lines are dropped (ring buffer). */
  maxCommittedLines?: number
  /**
   * Custom flush scheduler for coalescing (defaults to requestAnimationFrame;
   * used by tests to drive frames manually).
   */
  flushScheduler?: (fn: () => void) => void
}

/** Default cap so long-running sessions (ws pushes, logs) cannot exhaust memory. */
export const DEFAULT_MAX_COMMITTED_LINES = 5000

const ANSI16 = [
  '#000000', '#cd0000', '#00cd00', '#cdcd00',
  '#0000ee', '#cd00cd', '#00cdcd', '#e5e5e5',
  '#7f7f7f', '#ff0000', '#00ff00', '#ffff00',
  '#5c5cff', '#ff00ff', '#00ffff', '#ffffff',
]

function ansi256Css(n: number): string {
  if (n < 16) return ANSI16[n] ?? '#ffffff'
  if (n >= 232) {
    const v = 8 + (n - 232) * 10
    return `rgb(${v},${v},${v})`
  }
  const cube = n - 16
  const level = (i: number): number => (i === 0 ? 0 : 55 + i * 40)
  const r = level(Math.floor(cube / 36))
  const g = level(Math.floor((cube % 36) / 6))
  const b = level(cube % 6)
  return `rgb(${r},${g},${b})`
}

export function colorToCss(color: Color): string {
  if (typeof color === 'number') return ansi256Css(Math.max(0, Math.min(255, color)))
  if (typeof color === 'string') return color
  return `rgb(${color[0]},${color[1]},${color[2]})`
}

/** Convert terminal cell styles to CSS (including inverse video for block cursor). */
export function styleToCss(style: Style, inverse = false): string {
  const parts: string[] = []
  let fg = style.fg !== undefined ? colorToCss(style.fg) : undefined
  let bg = style.bg !== undefined ? colorToCss(style.bg) : undefined
  if (inverse !== Boolean(style.inverse)) {
    const tmp = fg
    fg = bg ?? '#000000'
    bg = tmp ?? '#e5e5e5'
  }
  if (fg) parts.push(`color:${fg}`)
  if (bg) parts.push(`background:${bg}`)
  if (style.bold) parts.push('font-weight:700')
  if (style.dim) parts.push('opacity:0.65')
  if (style.italic) parts.push('font-style:italic')
  const decorations: string[] = []
  if (style.underline) decorations.push('underline')
  if (style.strikethrough) decorations.push('line-through')
  if (decorations.length) parts.push(`text-decoration:${decorations.join(' ')}`)
  return parts.join(';')
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function renderRowHtml(line: Cell[], width: number, cursorX: number | null): string {
  let html = ''
  let run = ''
  let runStyle: Style | null = null
  let x = 0

  const flushRun = (): void => {
    if (!run) return
    const css = runStyle ? ` style="${styleToCss(runStyle)}"` : ''
    html += `<span${css}>${escapeHtml(run)}</span>`
    run = ''
    runStyle = null
  }

  for (; x < width; x++) {
    const cell = line[x] ?? emptyCell()
    if (cell.width === 0) continue
    const isCursor = cursorX === x
    if (isCursor) {
      flushRun()
      const css = styleToCss(cell.style, true)
      html += `<span class="vs-cursor" style="${css}">${escapeHtml(cell.char === ' ' ? ' ' : cell.char)}</span>`
      x += cell.width - 1
      continue
    }
    if (runStyle === null) runStyle = cell.style
    else if (!stylesEqual(runStyle, cell.style)) {
      flushRun()
      runStyle = cell.style
    }
    run += cell.char
    x += cell.width - 1
  }
  flushRun()
  return html || '&nbsp;'
}

/**
 * DOM implementation of the ScreenCoordinator contract.
 * Renders the exact same Cell[][] frames produced by the terminal layout pipeline
 * into browser DOM rows, updating only rows whose HTML changed.
 */
export class DomScreen {
  readonly root: HTMLElement
  private readonly rowElements: HTMLElement[] = []
  private readonly rowHtml: string[] = []
  private width: number
  private height: number
  private committed: Cell[][] = []
  private active: Cell[][] = []
  private inputLines: Cell[][] = [[]]
  private cursor: { x: number; y: number } | null = null
  private owner: LineOwnership | null = null
  private cursorVisible = true
  private disposed = false
  private readonly maxCommittedLines: number
  private flushScheduled = false
  private readonly scheduleFlush: (fn: () => void) => void

  constructor(options: DomScreenOptions) {
    this.width = Math.max(20, options.columns ?? 80)
    this.height = Math.max(4, options.rows ?? 24)
    this.maxCommittedLines = Math.max(
      this.height,
      options.maxCommittedLines ?? DEFAULT_MAX_COMMITTED_LINES,
    )
    // High-frequency pushes (websocket streams) must coalesce into one DOM
    // write per animation frame; tests / jsdom can inject an immediate or
    // manual scheduler instead of rAF.
    this.scheduleFlush =
      options.flushScheduler ??
      (typeof requestAnimationFrame === 'function'
        ? (fn) => requestAnimationFrame(fn)
        : (fn) => fn())
    this.root = document.createElement('div')
    this.root.className = 'vsemstroka-screen'
    this.root.setAttribute('role', 'log')
    this.root.setAttribute('aria-label', 'VsemStroka command line')
    options.container.appendChild(this.root)
    this.rebuildRows()
  }

  get columns(): number { return this.width }
  get rows(): number { return this.height }
  get committedLineCount(): number { return this.committed.length }
  /** True while a prompt (select/confirm/input…) owns the input line. */
  get hasLineOwner(): boolean { return this.owner !== null }
  get inputStartRow(): number {
    const total = this.logicalCount()
    const visibleStart = Math.max(0, total - this.height)
    return Math.max(0, this.committed.length + this.active.length - visibleStart)
  }
  get element(): HTMLElement { return this.root }

  /** Cast to the core ScreenCoordinator type for direct reuse of readline/prompts. */
  asCoordinator(): ScreenCoordinator {
    return this as unknown as ScreenCoordinator
  }

  acquireLineOwner(id: symbol = Symbol('dom-line-owner')): LineOwnership | null {
    if (this.owner) return null
    const self = this
    const ownership: LineOwnership = {
      id,
      get isActive(): boolean { return self.owner === ownership },
      setLines(lines: Cell[][]): void {
        if (!this.isActive) throw new Error('LineOwnership is not active')
        self.inputLines = lines.map((line) => self.normalize(line))
        self.requestFlush()
      },
      setCursor(x: number, y: number): void {
        if (!this.isActive) throw new Error('LineOwnership is not active')
        self.cursor = { x, y }
        self.requestFlush()
      },
      release(): void {
        if (!this.isActive) return
        self.owner = null
        self.cursor = null
        self.inputLines = [[]]
        self.requestFlush()
      },
    }
    this.owner = ownership
    return ownership
  }

  releaseLineOwner(): void {
    this.owner?.release()
  }

  setActiveBlock(lines: Cell[][]): void {
    this.active = lines.map((line) => this.normalize(line))
    this.requestFlush()
  }

  commitActiveBlock(): void {
    if (this.active.length === 0) return
    this.committed.push(...this.active)
    this.active = []
    this.trimCommitted()
    this.requestFlush()
  }

  setCursorVisible(visible: boolean): void {
    if (this.cursorVisible === visible) return
    this.cursorVisible = visible
    this.requestFlush()
  }

  /** Drop all committed and active output lines (history is stored elsewhere and is unaffected). */
  clear(): void {
    this.committed = []
    this.active = []
    this.flush()
  }

  appendText(text: string, style: Style = {}): void {
    for (const line of text.split(/\r?\n/)) {
      const buf = new CellBuffer(this.width, 1)
      buf.writeText(0, 0, line, style)
      this.committed.push(buf.getLine(0))
    }
    this.trimCommitted()
    this.requestFlush()
  }

  resize(columns: number, rows: number): void {
    this.width = Math.max(20, columns)
    this.height = Math.max(4, rows)
    this.rebuildRows()
    this.flush()
  }

  snapshot(): string {
    this.flushPending()
    const total = this.logicalCount()
    const visibleStart = Math.max(0, total - this.height)
    return CellBuffer.fromLines(this.visibleLines(visibleStart), this.width, this.height).toText()
  }

  /**
   * Coalesced flush: schedule one paint per animation frame. High-frequency
   * appendText / commitActiveBlock calls between frames collapse into a
   * single DOM write.
   */
  requestFlush(): void {
    if (this.flushScheduled || this.disposed) return
    this.flushScheduled = true
    this.scheduleFlush(() => {
      this.flushScheduled = false
      if (this.disposed) return
      this.paint()
    })
  }

  /** Synchronous, immediate repaint of the current logical screen. */
  flush(): void {
    this.flushPending()
    this.paint()
  }

  dispose(): void {
    this.disposed = true
    this.flushScheduled = false
    this.root.remove()
    this.rowElements.length = 0
    this.rowHtml.length = 0
  }

  private logicalCount(): number {
    return this.committed.length + this.active.length + this.inputLines.length
  }

  /** Cancel a pending coalesced flush (its changes are painted by the caller). */
  private flushPending(): void {
    this.flushScheduled = false
  }

  private paint(): void {
    if (this.disposed) return
    const total = this.logicalCount()
    const visibleStart = Math.max(0, total - this.height)
    const visible = this.visibleLines(visibleStart)
    let cursorRow: number | null = null
    let cursorX: number | null = null
    if (this.cursor && this.cursorVisible) {
      const row = this.committed.length + this.active.length - visibleStart + this.cursor.y
      if (row >= 0 && row < this.height) {
        cursorRow = row
        cursorX = Math.max(0, Math.min(this.width - 1, this.cursor.x))
      }
    }
    for (let y = 0; y < this.height; y++) {
      const html = renderRowHtml(visible[y] ?? [], this.width, cursorRow === y ? cursorX : null)
      if (this.rowHtml[y] !== html) {
        this.rowElements[y]!.innerHTML = html
        this.rowHtml[y] = html
      }
    }
  }

  /** Drop the oldest committed lines once the ring-buffer cap is exceeded. */
  private trimCommitted(): void {
    if (this.committed.length <= this.maxCommittedLines) return
    this.committed = this.committed.slice(this.committed.length - this.maxCommittedLines)
  }

  private visibleLines(start: number): Cell[][] {
    const logical = [...this.committed, ...this.active, ...this.inputLines]
    const lines: Cell[][] = []
    for (let i = start; i < Math.min(start + this.height, logical.length); i++) {
      lines.push(logical[i] ?? [])
    }
    while (lines.length < this.height) lines.push([])
    return lines
  }

  private normalize(line: Cell[]): Cell[] {
    return Array.from({ length: this.width }, (_, x) => line[x] ?? emptyCell())
  }

  private rebuildRows(): void {
    this.root.replaceChildren()
    this.rowElements.length = 0
    this.rowHtml.length = 0
    for (let y = 0; y < this.height; y++) {
      const row = document.createElement('div')
      row.className = 'vs-row'
      this.root.appendChild(row)
      this.rowElements.push(row)
      this.rowHtml.push('')
    }
  }
}

export { stringWidth }
