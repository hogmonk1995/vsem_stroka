import { applyAction, editorText, splitChars, type EditorState } from '../editor/editor.js'

export interface Completion {
  /** Full token that will replace the current word. */
  label: string
  /** Optional text to insert at the cursor instead of the computed suffix. */
  insert?: string
  detail?: string
}

export interface CompletionSource {
  name: string
  /** Higher priority wins for ghost suggestions and candidate ordering. */
  priority: number
  suggest(input: string, cursor: number): Completion[]
}

export interface GhostSuggestion {
  insert: string
  label: string
  detail?: string
}

export interface TokenAtCursor {
  start: number
  prefix: string
}

const TOKEN_CHAR = /[\p{L}\p{N}_-]/u

export function tokenAtCursor(input: string, cursor: number): TokenAtCursor {
  const chars = splitChars(input.slice(0, cursor))
  let start = chars.length
  while (start > 0 && TOKEN_CHAR.test(chars[start - 1]!)) start--
  return { start, prefix: chars.slice(start).join('') }
}

/** Registry for command names, parameters and hotwords. */
export class CompletionRegistry {
  private readonly sources = new Map<string, CompletionSource>()

  register(source: CompletionSource): void {
    this.sources.set(source.name, source)
  }

  unregister(name: string): void {
    this.sources.delete(name)
  }

  get list(): readonly CompletionSource[] {
    return [...this.sources.values()].sort((a, b) => b.priority - a.priority)
  }

  suggest(input: string, cursor: number): Completion[] {
    const { prefix } = tokenAtCursor(input, cursor)
    const lower = prefix.toLowerCase()
    const result: Completion[] = []
    const seen = new Set<string>()
    for (const source of this.list) {
      for (const item of source.suggest(input, cursor)) {
        if (lower && !item.label.toLowerCase().startsWith(lower)) continue
        if (item.label.toLowerCase() === lower) continue
        const key = item.label.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        const insert = item.insert ?? (item.label.toLowerCase().startsWith(lower)
          ? item.label.slice(prefix.length)
          : item.label)
        result.push({ ...item, insert })
      }
    }
    return result
  }

  /** fish-style inline suggestion: highest-priority matching completion at end of line. */
  ghost(input: string, cursor: number): GhostSuggestion | null {
    if (cursor !== splitChars(input).length) return null
    const first = this.suggest(input, cursor)[0]
    if (!first) return null
    const insert = first.insert ?? ''
    return insert ? { insert, label: first.label, detail: first.detail } : null
  }
}

export function createHotwordSource(
  name: string,
  words: readonly string[],
  priority = 100,
  options: { requirePrevToken?: boolean } = {},
): CompletionSource {
  return {
    name,
    priority,
    suggest(input, cursor) {
      const { prefix, start } = tokenAtCursor(input, cursor)
      // requirePrevToken: only suggest when a complete word exists before the
      // current token (hotwords are parameter words, not commands).
      if (options.requirePrevToken) {
        const before = input.slice(0, start)
        if (!before.trim()) return []
      }
      const lower = prefix.toLowerCase()
      return words
        .filter((word) => word.toLowerCase().startsWith(lower) && word.toLowerCase() !== lower)
        .map((label) => ({ label }))
    },
  }
}

export function createCommandSource(
  commands: ReadonlyArray<string | { name: string; detail?: string }>,
  priority = 50,
): CompletionSource {
  const normalized = commands.map((cmd) =>
    typeof cmd === 'string' ? { label: cmd } : { label: cmd.name, detail: cmd.detail },
  )
  return {
    name: 'commands',
    priority,
    suggest() {
      return normalized
    },
  }
}

export interface TabResult {
  kind: 'none' | 'cycle'
  state: EditorState
  candidates: Completion[]
  active?: Completion
  expanded: boolean
}

/** State machine for Tab cycling and double-Tab candidate expansion. */
export class TabCompleter {
  private candidates: Completion[] = []
  private index = 0
  private original: EditorState | null = null
  private lastTabAt = 0
  private active = false

  reset(): void {
    this.candidates = []
    this.index = 0
    this.original = null
    this.lastTabAt = 0
    this.active = false
  }

  get isActive(): boolean {
    return this.active
  }

  /** Restore the input from before Tab cycling was started (Esc). */
  cancel(state: EditorState): EditorState | null {
    if (!this.active || !this.original) return null
    const original = this.original
    this.reset()
    return original === state ? null : original
  }

  handleTab(
    state: EditorState,
    registry: CompletionRegistry,
    options: { now?: number; doubleTabMs?: number; reverse?: boolean } = {},
  ): TabResult {
    const now = options.now ?? Date.now()
    const doubleTabMs = options.doubleTabMs ?? 400

    // Second Tab within the window expands the full candidate list.
    if (this.active && now - this.lastTabAt <= doubleTabMs) {
      const restored = this.original ?? state
      const candidates = this.candidates
      this.reset()
      return { kind: 'cycle', state: restored, candidates, expanded: true }
    }

    const input = editorText(state)
    if (!this.active) {
      this.candidates = registry.suggest(input, state.cursor)
      if (this.candidates.length === 0) return { kind: 'none', state, candidates: [], expanded: false }
      this.original = state
      this.active = true
      this.index = options.reverse ? this.candidates.length - 1 : 0
    } else {
      const step = options.reverse ? -1 : 1
      this.index = (this.index + step + this.candidates.length) % this.candidates.length
    }
    this.lastTabAt = now
    const active = this.candidates[this.index]
    if (!active) return { kind: 'none', state, candidates: [], expanded: false }
    return {
      kind: 'cycle',
      state: applyCandidate(this.original ?? state, active),
      candidates: this.candidates,
      active,
      expanded: false,
    }
  }
}

function applyCandidate(state: EditorState, candidate: Completion): EditorState {
  const input = editorText(state)
  const { start } = tokenAtCursor(input, state.cursor)
  const before = splitChars(input.slice(0, start)).join('')
  const after = input.slice(state.cursor)
  const replacement = candidate.label
  return applyAction(state, {
    type: 'set',
    text: before + replacement + after,
    cursor: splitChars(before + replacement).length,
  })
}
