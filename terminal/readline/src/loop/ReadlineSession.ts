import {
  type EventBus,
  type KeypressEvent,
  type LineOwnership,
  type ScreenCoordinator,
  type Style,
} from '@vsemstroka/core'
import { CompletionRegistry, TabCompleter, type Completion } from '../completion/Completion.js'
import { applyAction, createEditorState, editorText, type EditorAction, type EditorState } from '../editor/editor.js'
import { History } from '../history/History.js'
import { LineRenderer, type ReadlineTheme } from './LineRenderer.js'

export interface ReadlineSessionOptions {
  prompt?: string
  history?: History
  completion?: CompletionRegistry
  ghost?: boolean
  theme?: ReadlineTheme
}

export type HandleResult = 'continue' | 'submit' | 'cancel'

/** Maps a structured keypress to a pure EditorAction (or a session-level action). */
export function keyToAction(event: KeypressEvent): EditorAction | null {
  const { key, modifiers, char } = event
  if (modifiers.ctrl) {
    switch (key) {
      case 'a': return { type: 'home' }
      case 'e': return { type: 'end' }
      case 'b': return { type: 'moveWordLeft' }
      case 'f': return { type: 'moveWordRight' }
      case 'w': return { type: 'deleteWordLeft' }
      case 'u': return { type: 'deleteToStart' }
      case 'k': return { type: 'deleteToEnd' }
      case 'h': return { type: 'backspace' }
      case 'd': return { type: 'delete' }
      default: break
    }
  }
  switch (key) {
    case 'left': return modifiers.ctrl || modifiers.alt ? { type: 'moveWordLeft' } : { type: 'moveLeft' }
    case 'right': return modifiers.ctrl || modifiers.alt ? { type: 'moveWordRight' } : { type: 'moveRight' }
    case 'home': return { type: 'home' }
    case 'end': return { type: 'end' }
    case 'backspace': return modifiers.alt ? { type: 'deleteWordLeft' } : { type: 'backspace' }
    case 'delete': return modifiers.alt ? { type: 'deleteWordRight' } : { type: 'delete' }
    default: break
  }
  if (modifiers.alt || modifiers.meta) {
    if (key === 'd') return { type: 'deleteWordRight' }
    if (key === 'b') return { type: 'moveWordLeft' }
    if (key === 'f') return { type: 'moveWordRight' }
    return null
  }
  if (!modifiers.ctrl && char && char.length > 0 && key !== 'enter' && key !== 'tab' && key !== 'esc') {
    return { type: 'insert', text: char }
  }
  return null
}

/** Imperative readline loop that owns the input line through ScreenCoordinator. */
export class ReadlineSession {
  readonly coordinator: ScreenCoordinator
  readonly bus: EventBus
  readonly prompt: string
  readonly history: History
  readonly completion: CompletionRegistry
  readonly ghostEnabled: boolean
  readonly theme: ReadlineTheme
  private readonly renderer = new LineRenderer()
  private readonly completer = new TabCompleter()
  private state: EditorState = createEditorState()
  private owner: LineOwnership | null = null

  constructor(
    coordinator: ScreenCoordinator,
    bus: EventBus,
    options: ReadlineSessionOptions = {},
  ) {
    this.coordinator = coordinator
    this.bus = bus
    this.prompt = options.prompt ?? '❯ '
    this.history = options.history ?? new History()
    this.completion = options.completion ?? new CompletionRegistry()
    this.ghostEnabled = options.ghost ?? true
    this.theme = options.theme ?? {}
  }

  get editorState(): EditorState {
    return this.state
  }

  /** Acquire the input line and await one submitted line (null on cancel / EOF). */
  async readline(): Promise<string | null> {
    const owner = this.coordinator.acquireLineOwner()
    if (!owner) throw new Error('Cannot start readline: input line is already owned')
    this.owner = owner
    this.state = createEditorState()
    this.completer.reset()
    this.history.resetCursor()
    this.renderer.reset()
    this.render()

    try {
      while (true) {
        const event = await this.bus.next()
        if (!event) return null
        if (event.type === 'custom' && event.name === 'readline-cancel') return null
        if (event.type !== 'keypress') continue
        const result = await this.handleKey(event.event)
        if (result === 'submit') return editorText(this.state)
        if (result === 'cancel') return null
      }
    } finally {
      owner.release()
      this.owner = null
    }
  }

  cancel(): void {
    this.bus.emit({ type: 'custom', name: 'readline-cancel' })
  }

  /** Handle one keypress imperatively (also used directly by tests). */
  async handleKey(event: KeypressEvent): Promise<HandleResult> {
    const { key, modifiers } = event
    if (modifiers.ctrl && key === 'c') {
      this.coordinator.appendText(`${this.prompt}${editorText(this.state)}^C`, this.theme.hintStyle ?? { dim: true })
      this.owner?.release()
      this.owner = null
      return 'cancel'
    }
    if (key === 'esc') {
      const restored = this.completer.cancel(this.state)
      if (restored) {
        this.state = restored
        this.render()
        return 'continue'
      }
      this.coordinator.appendText(`${this.prompt}${editorText(this.state)}^Esc`, this.theme.hintStyle ?? { dim: true })
      this.owner?.release()
      this.owner = null
      return 'cancel'
    }
    if (key === 'enter') {
      const text = editorText(this.state)
      this.completer.reset()
      this.owner?.release()
      this.owner = null
      this.coordinator.appendText(this.prompt + text)
      this.history.add(text)
      await this.history.save()
      return 'submit'
    }
    if (key === 'tab') {
      const result = this.completer.handleTab(this.state, this.completion, { reverse: modifiers.shift })
      if (result.kind === 'cycle') {
        this.state = result.state
        if (result.expanded) {
          this.printCandidates(result.candidates)
          this.renderer.reset()
        }
        this.render()
      }
      return 'continue'
    }
    if (key === 'up' && !modifiers.alt) {
      const prev = this.history.previous(editorText(this.state))
      if (prev !== null) {
        this.state = applyAction(this.state, { type: 'set', text: prev })
        this.completer.reset()
        this.render()
      }
      return 'continue'
    }
    if (key === 'down' && !modifiers.alt) {
      const next = this.history.next()
      if (next !== null) {
        this.state = applyAction(this.state, { type: 'set', text: next })
        this.completer.reset()
        this.render()
      }
      return 'continue'
    }
    if (key === 'right' && !modifiers.ctrl && !modifiers.alt) {
      const ghost = this.activeGhost()
      if (ghost && this.state.cursor === this.state.chars.length) {
        this.state = applyAction(this.state, { type: 'insert', text: ghost.insert })
        this.completer.reset()
        this.render()
        return 'continue'
      }
    }
    const action = keyToAction(event)
    if (action) {
      this.state = applyAction(this.state, action)
      this.completer.reset()
      this.render()
    }
    return 'continue'
  }

  /** Render the current line directly into the coordinator's input region. */
  render(): void {
    if (!this.owner) return
    const ghost = this.ghostEnabled && !this.completer.isActive ? this.activeGhost() : null
    const { cells, cursorX } = this.renderer.render(
      this.prompt,
      this.state,
      ghost?.insert ?? '',
      this.theme,
    )
    this.owner.setLines([cells])
    this.owner.setCursor(cursorX, 0)
  }

  private activeGhost() {
    const text = editorText(this.state)
    return this.completion.ghost(text, this.state.cursor)
  }

  private printCandidates(candidates: readonly Completion[]): void {
    if (candidates.length === 0) return
    const columns = Math.max(20, this.coordinator.columns)
    const colWidth = Math.min(26, Math.floor(columns / 3))
    const lines: string[] = []
    for (let i = 0; i < candidates.length; i += 3) {
      lines.push(
        candidates
          .slice(i, i + 3)
          .map((c) => c.label.padEnd(colWidth))
          .join('')
          .trimEnd(),
      )
    }
    this.coordinator.appendText(lines.join('\n'), this.theme.hintStyle ?? { dim: true })
  }
}
