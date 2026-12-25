import { History } from '@vsemstroka/readline'

export interface BrowserHistoryOptions {
  storageKey?: string
  limit?: number
  /**
   * Debounce window for persisting after `add` (default 1000ms). Multiple
   * commands within the window collapse into one synchronous localStorage
   * write instead of blocking the main thread per command.
   */
  saveDelay?: number
}

/** localStorage-backed command history built on top of readline's History. */
export class BrowserHistory {
  readonly history: History
  readonly storageKey: string
  private readonly saveDelay: number
  private saveTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: BrowserHistoryOptions = {}) {
    this.storageKey = options.storageKey ?? 'vsemstroka:history'
    this.saveDelay = Math.max(0, options.saveDelay ?? 1000)
    this.history = new History({ limit: options.limit ?? 500 })
  }

  async load(): Promise<void> {
    try {
      const raw = localStorage.getItem(this.storageKey)
      if (!raw) return
      const parsed: unknown = JSON.parse(raw)
      if (!Array.isArray(parsed)) return
      for (const entry of parsed) {
        if (typeof entry === 'string' && entry.trim()) this.history.add(entry)
      }
      this.history.resetCursor()
    } catch {
      // Ignore unavailable storage or corrupted data.
    }
  }

  async save(): Promise<void> {
    this.cancelScheduledSave()
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.history.all()))
    } catch {
      // Ignore unavailable storage.
    }
  }

  add(line: string): void {
    this.history.add(line)
    this.scheduleSave()
  }

  /** Write pending changes immediately (component unmount, pagehide, …). */
  flush(): Promise<void> {
    return this.save()
  }

  previous(prefix = ''): string | null { return this.history.previous(prefix) }
  next(): string | null { return this.history.next() }
  resetCursor(): void { this.history.resetCursor() }
  all(): readonly string[] { return this.history.all() }
  get length(): number { return this.history.length }

  private scheduleSave(): void {
    if (this.saveDelay === 0) {
      void this.save()
      return
    }
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      void this.save()
    }, this.saveDelay)
  }

  private cancelScheduledSave(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
  }
}
