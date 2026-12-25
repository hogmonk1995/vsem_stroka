import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export interface HistoryOptions {
  /** Path to a JSONL history file (one JSON-encoded string per line). */
  file?: string
  /** Maximum retained entries. Default 1000. */
  limit?: number
  /** Remove older duplicates when adding an entry. Default true. */
  dedupe?: boolean
}

/** In-memory command history with optional JSONL persistence, dedupe and size cap. */
export class History {
  private entries: string[] = []
  private cursor = 0
  private draft = ''
  readonly file?: string
  readonly limit: number
  readonly dedupe: boolean

  constructor(options: HistoryOptions = {}) {
    this.file = options.file
    this.limit = Math.max(1, options.limit ?? 1000)
    this.dedupe = options.dedupe ?? true
  }

  async load(): Promise<void> {
    if (!this.file) return
    try {
      const content = await readFile(this.file, 'utf8')
      const parsed = content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          try {
            return JSON.parse(line) as unknown
          } catch {
            return null
          }
        })
        .filter((value): value is string => typeof value === 'string' && value.length > 0)
      for (const value of parsed) this.pushEntry(value)
      this.resetCursor()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }

  async save(): Promise<void> {
    if (!this.file) return
    await mkdir(dirname(this.file), { recursive: true })
    const payload = this.entries.map((line) => JSON.stringify(line)).join('\n') + '\n'
    const temp = `${this.file}.${process.pid}.tmp`
    await writeFile(temp, payload, 'utf8')
    await rename(temp, this.file)
  }

  add(line: string): void {
    if (line.trim().length === 0) return
    this.pushEntry(line)
    this.resetCursor()
  }

  /** Navigate older entries; `prefix` optionally filters to matching entries (P1). */
  previous(prefix = ''): string | null {
    if (this.entries.length === 0) return null
    if (this.cursor === this.entries.length) this.draft = ''
    const matches = this.matching(prefix)
    if (matches.length === 0) return null
    // Map current cursor to index within matches, then step back one.
    const currentText = this.cursor < this.entries.length ? this.entries[this.cursor] : this.draft
    let pos = matches.findIndex(({ entry }) => entry === currentText && this.cursor < this.entries.length)
    if (pos < 0) pos = matches.length
    const nextPos = Math.max(0, pos - 1)
    const hit = matches[nextPos]
    if (!hit) return null
    this.cursor = hit.index
    return hit.entry
  }

  next(): string | null {
    if (this.cursor >= this.entries.length) {
      this.cursor = this.entries.length
      return null
    }
    this.cursor++
    if (this.cursor >= this.entries.length) return this.draft
    return this.entries[this.cursor] ?? null
  }

  resetCursor(): void {
    this.cursor = this.entries.length
    this.draft = ''
  }

  all(): readonly string[] {
    return this.entries
  }

  get length(): number {
    return this.entries.length
  }

  private matching(prefix: string): Array<{ index: number; entry: string }> {
    const result: Array<{ index: number; entry: string }> = []
    for (let i = 0; i < this.entries.length; i++) {
      const entry = this.entries[i]!
      if (!prefix || entry.startsWith(prefix)) result.push({ index: i, entry })
    }
    return result
  }

  private pushEntry(line: string): void {
    if (this.dedupe) {
      const existing = this.entries.indexOf(line)
      if (existing >= 0) this.entries.splice(existing, 1)
    }
    this.entries.push(line)
    if (this.entries.length > this.limit) {
      this.entries.splice(0, this.entries.length - this.limit)
    }
  }
}
