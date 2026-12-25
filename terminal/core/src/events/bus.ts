import type { KeypressEvent } from './parser.js'

export type TuiEvent =
  | { type: 'keypress'; event: KeypressEvent }
  | { type: 'resize'; columns: number; rows: number }
  | { type: 'timer'; id: number; payload?: unknown }
  | { type: 'custom'; name: string; payload?: unknown }

export type PublishEvent =
  | { type: 'custom'; name: string; payload?: unknown }
  | { type: 'resize'; columns: number; rows: number }
  | { type: 'timer'; id: number; payload?: unknown }

export type PublishHandler<T = unknown> = (event: T) => void

interface Waiter {
  resolve: (event: TuiEvent | null) => void
  timer: ReturnType<typeof setTimeout> | null
}

/**
 * Dual-semantics event bus:
 *
 * - **Command queue** (single consumer): `keypress`/`emit` events queue up and
 *   are consumed by exactly one loop (readline or the active prompt) via
 *   `next()`/`tryNext()`. This preserves the existing mutual-exclusion model.
 * - **Broadcast channel** (`publish`/`subscribe`): named events fan out to all
 *   subscribers synchronously — they never enter the command queue, so a
 *   running prompt cannot swallow them. This is the channel for server pushes
 *   (websocket / long-polling / SSE): publish instead of emit.
 */
export class EventBus {
  private readonly queue: TuiEvent[] = []
  private readonly waiters: Waiter[] = []
  /** name → ordered handlers; publish() fans out synchronously. */
  private readonly subscribers = new Map<string, PublishHandler[]>()
  /** Wildcard subscribers receive every published event. */
  private readonly anySubscribers: PublishHandler[] = []

  /** Queue an event for the single command consumer (readline / prompt). */
  emit(event: TuiEvent): void {
    const waiter = this.waiters.shift()
    if (waiter) {
      if (waiter.timer !== null) clearTimeout(waiter.timer)
      waiter.resolve(event)
    } else {
      this.queue.push(event)
    }
  }

  keypress(event: KeypressEvent): void {
    this.emit({ type: 'keypress', event })
  }

  /**
   * Broadcast a named event to all subscribers (and the command queue stays
   * untouched). Use for server pushes so prompts can never consume them.
   */
  publish(name: string, payload?: unknown): void {
    const event = { type: 'custom' as const, name, payload }
    for (const handler of this.anySubscribers.slice()) {
      try {
        handler(event)
      } catch (error) {
        // A broken subscriber must not break other subscribers or the app.
        if (process.env['NODE_ENV'] !== 'test') console.error('[EventBus] subscriber error:', error)
      }
    }
    const handlers = this.subscribers.get(name)
    if (handlers) {
      for (const handler of handlers.slice()) {
        try {
          handler(event)
        } catch (error) {
          if (process.env['NODE_ENV'] !== 'test') console.error('[EventBus] subscriber error:', error)
        }
      }
    }
  }

  /** Subscribe to published events by name; returns an unsubscribe function. */
  subscribe(name: string, handler: PublishHandler): () => void {
    const handlers = this.subscribers.get(name)
    if (handlers) handlers.push(handler)
    else this.subscribers.set(name, [handler])
    return () => this.unsubscribe(name, handler)
  }

  /** Subscribe to every published event regardless of name. */
  subscribeAll(handler: PublishHandler): () => void {
    this.anySubscribers.push(handler)
    return () => {
      const index = this.anySubscribers.indexOf(handler)
      if (index >= 0) this.anySubscribers.splice(index, 1)
    }
  }

  unsubscribe(name: string, handler: PublishHandler): void {
    const handlers = this.subscribers.get(name)
    if (!handlers) return
    const index = handlers.indexOf(handler)
    if (index >= 0) handlers.splice(index, 1)
    if (handlers.length === 0) this.subscribers.delete(name)
  }

  tryNext(): TuiEvent | null {
    return this.queue.shift() ?? null
  }

  /** Resolve on the next queued event, or null after `timeoutMs`. Pass 0/undefined to wait indefinitely. */
  next(timeoutMs?: number): Promise<TuiEvent | null> {
    const queued = this.queue.shift()
    if (queued !== undefined) return Promise.resolve(queued)
    if (!timeoutMs || timeoutMs <= 0) {
      return new Promise((resolve) => this.waiters.push({ resolve, timer: null }))
    }
    return new Promise((resolve) => {
      const entry: Waiter = { resolve, timer: null }
      entry.timer = setTimeout(() => {
        const index = this.waiters.indexOf(entry)
        if (index >= 0) this.waiters.splice(index, 1)
        resolve(null)
      }, timeoutMs)
      this.waiters.push(entry)
    })
  }

  /** Drain the command queue and resolve all pending waiters (subscribers untouched). */
  clear(): void {
    this.queue.length = 0
    for (const waiter of this.waiters) {
      if (waiter.timer !== null) clearTimeout(waiter.timer)
      waiter.resolve(null)
    }
    this.waiters.length = 0
  }

  get pending(): number {
    return this.queue.length
  }
}
