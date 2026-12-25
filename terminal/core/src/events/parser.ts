export interface KeyModifiers {
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
}

export interface KeypressEvent {
  key: string
  char?: string
  sequence: string
  modifiers: KeyModifiers
}

const NO_MODIFIERS: KeyModifiers = { ctrl: false, alt: false, shift: false, meta: false }

function modifiersFromCode(code: number): KeyModifiers {
  // xterm modifier parameter = 1 + (shift ? 1 : 0) + (alt ? 2 : 0) + (ctrl ? 4 : 0)
  const m = Math.max(0, code - 1)
  return {
    ctrl: (m & 4) !== 0,
    alt: (m & 2) !== 0,
    shift: (m & 1) !== 0,
    meta: false,
  }
}

function withModifiers(
  key: string,
  modifiers: KeyModifiers,
  sequence: string,
  char?: string,
): KeypressEvent {
  return char === undefined
    ? { key, modifiers, sequence }
    : { key, char, modifiers, sequence }
}

const CSI_FINAL_KEYS: Record<string, string> = {
  A: 'up',
  B: 'down',
  C: 'right',
  D: 'left',
  H: 'home',
  F: 'end',
  Z: 'tab',
}

const CSI_TILDE_KEYS: Record<string, string> = {
  '1': 'home',
  '2': 'insert',
  '3': 'delete',
  '4': 'end',
  '5': 'pageup',
  '6': 'pagedown',
  '7': 'home',
  '8': 'end',
}

/**
 * Incremental parser for raw terminal stdin bytes.
 * Handles UTF-8 split across chunks, CSI/SS3 sequences, Alt+key and Ctrl+key,
 * with a short ESC disambiguation timer for lone Escape presses.
 */
export class KeyParser {
  private pending: Buffer = Buffer.alloc(0)
  private escTimer: ReturnType<typeof setTimeout> | null = null
  private readonly queuedEvents: KeypressEvent[] = []
  readonly escTimeoutMs: number

  constructor(
    escTimeoutMs = 40,
    private readonly onEvent?: (event: KeypressEvent) => void,
  ) {
    this.escTimeoutMs = escTimeoutMs
  }

  feed(chunk: string | Buffer): KeypressEvent[] {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
    this.pending = this.pending.length === 0 ? buf : Buffer.concat([this.pending, buf])
    const events: KeypressEvent[] = []
    while (this.pending.length > 0) {
      const parsed = this.parseOne()
      if (!parsed) break
      if (parsed.event) events.push(parsed.event)
      this.pending = this.pending.subarray(parsed.consumed)
    }
    if (this.pending.length > 0 && this.pending[0] === 0x1b) this.armEscTimer()
    else this.clearEscTimer()
    return events
  }

  /** Events resolved asynchronously by the ESC disambiguation timer. */
  drainEvents(): KeypressEvent[] {
    return this.queuedEvents.splice(0)
  }

  /** Call on stream end or manual shutdown. */
  dispose(): void {
    this.clearEscTimer()
    this.pending = Buffer.alloc(0)
    this.queuedEvents.length = 0
  }

  private armEscTimer(): void {
    if (this.escTimer !== null) return
    this.escTimer = setTimeout(() => {
      this.escTimer = null
      for (const event of this.flushPendingEsc()) {
        this.queuedEvents.push(event)
        this.onEvent?.(event)
      }
    }, this.escTimeoutMs)
    this.escTimer.unref?.()
  }

  private clearEscTimer(): void {
    if (this.escTimer !== null) {
      clearTimeout(this.escTimer)
      this.escTimer = null
    }
  }

  /** Resolve a buffered lone ESC or Alt+char immediately. */
  flushPendingEsc(): KeypressEvent[] {
    this.clearEscTimer()
    if (this.pending.length === 0 || this.pending[0] !== 0x1b) return []
    const seq = this.pending.toString('utf8')
    this.pending = Buffer.alloc(0)
    if (seq === '\x1b') return [withModifiers('esc', NO_MODIFIERS, seq)]
    const rest = seq.slice(1)
    const char = [...rest][0]
    if (char && char !== '[' && char !== 'O') {
      return [withModifiers(char.toLowerCase(), { ...NO_MODIFIERS, alt: true }, seq, char)]
    }
    return [withModifiers('esc', NO_MODIFIERS, seq)]
  }

  private parseOne(): { event: KeypressEvent | null; consumed: number } | null {
    const buf = this.pending
    const first = buf[0] ?? 0

    if (first === 0x1b) {
      if (buf.length === 1) return null
      const second = buf[1] ?? 0
      if (second === 0x5b) return this.parseCsi()
      if (second === 0x4f) {
        if (buf.length < 3) return null
        const key = CSI_FINAL_KEYS[String.fromCharCode(buf[2] ?? 0)]
        if (key) return { event: withModifiers(key, NO_MODIFIERS, buf.subarray(0, 3).toString('utf8')), consumed: 3 }
        return { event: withModifiers('esc', NO_MODIFIERS, '\x1b'), consumed: 1 }
      }
      // Alt+char: decode one complete UTF-8 code point after ESC
      const len = utf8CharLength(second)
      if (len === 0) return { event: withModifiers('esc', NO_MODIFIERS, '\x1b'), consumed: 1 }
      if (buf.length < 1 + len) return null
      const char = buf.subarray(1, 1 + len).toString('utf8')
      return {
        event: withModifiers(char.toLowerCase(), { ...NO_MODIFIERS, alt: true }, '\x1b' + char, char),
        consumed: 1 + len,
      }
    }

    // Control keys
    if (first === 0x0d || first === 0x0a) {
      return { event: withModifiers('enter', NO_MODIFIERS, String.fromCharCode(first)), consumed: 1 }
    }
    if (first === 0x09) {
      return { event: withModifiers('tab', NO_MODIFIERS, '\t'), consumed: 1 }
    }
    if (first === 0x7f || first === 0x08) {
      const seq = String.fromCharCode(first)
      return { event: withModifiers('backspace', first === 0x08 ? { ...NO_MODIFIERS, ctrl: true } : NO_MODIFIERS, seq), consumed: 1 }
    }
    if (first === 0x00) {
      return { event: withModifiers('space', { ...NO_MODIFIERS, ctrl: true }, '\x00', ' '), consumed: 1 }
    }
    if (first >= 0x01 && first <= 0x1a) {
      const char = String.fromCharCode(first + 96)
      return { event: withModifiers(char, { ...NO_MODIFIERS, ctrl: true }, String.fromCharCode(first), char), consumed: 1 }
    }
    if (first >= 0x1c && first <= 0x1f) {
      const char = String.fromCharCode(first + 64)
      return { event: withModifiers(char.toLowerCase(), { ...NO_MODIFIERS, ctrl: true }, String.fromCharCode(first), char), consumed: 1 }
    }

    const len = utf8CharLength(first)
    if (len === 0) return { event: null, consumed: 1 }
    if (buf.length < len) return null
    const char = buf.subarray(0, len).toString('utf8')
    if (char === ' ') {
      return { event: withModifiers('space', NO_MODIFIERS, char, char), consumed: len }
    }
    return {
      event: withModifiers(char.toLowerCase(), NO_MODIFIERS, char, char),
      consumed: len,
    }
  }

  private parseCsi(): { event: KeypressEvent | null; consumed: number } | null {
    const buf = this.pending
    for (let i = 2; i < buf.length; i++) {
      const code = buf[i] ?? 0
      if (code < 0x40 || code > 0x7e) continue
      const final = String.fromCharCode(code)
      const params = buf.subarray(2, i).toString('ascii')
      const sequence = buf.subarray(0, i + 1).toString('utf8')
      const consumed = i + 1
      const event = interpretCsi(final, params, sequence)
      return { event, consumed }
    }
    // CSI sequence incomplete; wait for more bytes (or ESC timeout fallback)
    return null
  }
}

function utf8CharLength(first: number): number {
  if (first >= 0x20 && first <= 0x7e) return 1
  if (first >= 0xc2 && first <= 0xdf) return 2
  if (first >= 0xe0 && first <= 0xef) return 3
  if (first >= 0xf0 && first <= 0xf4) return 4
  return 0
}

function interpretCsi(final: string, params: string, sequence: string): KeypressEvent | null {
  const parts = params.split(';')
  const firstParam = Number.parseInt(parts[0] ?? '', 10)
  const modifierCode = parts.length > 1 ? Number.parseInt(parts[1] ?? '', 10) : 0
  const modifiers = Number.isNaN(modifierCode) ? NO_MODIFIERS : modifiersFromCode(modifierCode)

  if (final === '~') {
    const key = CSI_TILDE_KEYS[String(Number.isNaN(firstParam) ? '' : firstParam)]
    if (!key) return null
    return withModifiers(key, modifiers, sequence)
  }
  const key = CSI_FINAL_KEYS[final]
  if (!key) return null
  if (key === 'tab') return withModifiers('tab', { ...NO_MODIFIERS, shift: true }, sequence)
  return withModifiers(key, modifiers, sequence)
}

export function parseKeypress(sequence: string): KeypressEvent | null {
  const parser = new KeyParser(0)
  const events = parser.feed(sequence)
  return events[0] ?? parser.flushPendingEsc()[0] ?? null
}
