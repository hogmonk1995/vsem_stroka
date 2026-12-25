/**
 * Pure, zero-dependency line editing core shared by the readline loop and `<Input>`.
 * Cursor and indices are Unicode code-point indices (`chars` array) so CJK/emoji work.
 */
export interface EditorState {
  readonly chars: readonly string[]
  readonly cursor: number
  readonly killRing: readonly string[]
}

export type EditorAction =
  | { type: 'insert'; text: string }
  | { type: 'backspace' }
  | { type: 'delete' }
  | { type: 'moveLeft' }
  | { type: 'moveRight' }
  | { type: 'home' }
  | { type: 'end' }
  | { type: 'moveWordLeft' }
  | { type: 'moveWordRight' }
  | { type: 'deleteWordLeft' }
  | { type: 'deleteWordRight' }
  | { type: 'deleteToStart' }
  | { type: 'deleteToEnd' }
  | { type: 'clear' }
  | { type: 'set'; text: string; cursor?: number }

export function createEditorState(text = ''): EditorState {
  const chars = splitChars(text)
  return { chars, cursor: chars.length, killRing: [] }
}

export function splitChars(text: string): string[] {
  return [...text]
}

export function editorText(state: EditorState): string {
  return state.chars.join('')
}

export function textBeforeCursor(state: EditorState): string {
  return state.chars.slice(0, state.cursor).join('')
}

export function textAfterCursor(state: EditorState): string {
  return state.chars.slice(state.cursor).join('')
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function withKill(state: EditorState, killed: string, cursor: number, nextChars: string[]): EditorState {
  const killRing = killed ? [killed, ...state.killRing].slice(0, 10) : state.killRing
  return { chars: nextChars, cursor, killRing }
}

function isWordChar(ch: string): boolean {
  return /[\p{L}\p{N}]/u.test(ch)
}

function wordLeft(chars: readonly string[], from: number): number {
  let i = from
  while (i > 0 && !isWordChar(chars[i - 1]!)) i--
  while (i > 0 && isWordChar(chars[i - 1]!)) i--
  return i
}

function wordRight(chars: readonly string[], from: number): number {
  let i = from
  while (i < chars.length && isWordChar(chars[i]!)) i++
  while (i < chars.length && !isWordChar(chars[i]!)) i++
  return i
}

export function applyAction(state: EditorState, action: EditorAction): EditorState {
  const { chars, cursor } = state
  const len = chars.length
  switch (action.type) {
    case 'insert': {
      const inserted = splitChars(action.text)
      if (inserted.length === 0) return state
      const next = [...chars.slice(0, cursor), ...inserted, ...chars.slice(cursor)]
      return { chars: next, cursor: cursor + inserted.length, killRing: state.killRing }
    }
    case 'backspace': {
      if (cursor === 0) return state
      const killed = chars[cursor - 1]!
      const next = [...chars.slice(0, cursor - 1), ...chars.slice(cursor)]
      return withKill(state, killed, cursor - 1, next)
    }
    case 'delete': {
      if (cursor >= len) return state
      const killed = chars[cursor]!
      const next = [...chars.slice(0, cursor), ...chars.slice(cursor + 1)]
      return withKill(state, killed, cursor, next)
    }
    case 'moveLeft':
      return cursor === 0 ? state : { ...state, cursor: cursor - 1 }
    case 'moveRight':
      return cursor >= len ? state : { ...state, cursor: cursor + 1 }
    case 'home':
      return cursor === 0 ? state : { ...state, cursor: 0 }
    case 'end':
      return cursor === len ? state : { ...state, cursor: len }
    case 'moveWordLeft': {
      const next = wordLeft(chars, cursor)
      return next === cursor ? state : { ...state, cursor: next }
    }
    case 'moveWordRight': {
      const next = wordRight(chars, cursor)
      return next === cursor ? state : { ...state, cursor: next }
    }
    case 'deleteWordLeft': {
      const start = wordLeft(chars, cursor)
      if (start === cursor) return state
      const killed = chars.slice(start, cursor).join('')
      const next = [...chars.slice(0, start), ...chars.slice(cursor)]
      return withKill(state, killed, start, next)
    }
    case 'deleteWordRight': {
      const end = wordRight(chars, cursor)
      if (end === cursor) return state
      const killed = chars.slice(cursor, end).join('')
      const next = [...chars.slice(0, cursor), ...chars.slice(end)]
      return withKill(state, killed, cursor, next)
    }
    case 'deleteToStart': {
      if (cursor === 0) return state
      const killed = chars.slice(0, cursor).join('')
      const next = chars.slice(cursor)
      return withKill(state, killed, 0, next)
    }
    case 'deleteToEnd': {
      if (cursor >= len) return state
      const killed = chars.slice(cursor).join('')
      const next = chars.slice(0, cursor)
      return withKill(state, killed, cursor, next)
    }
    case 'clear':
      return { chars: [], cursor: 0, killRing: state.killRing }
    case 'set': {
      const nextChars = splitChars(action.text)
      return {
        chars: nextChars,
        cursor: clamp(action.cursor ?? nextChars.length, 0, nextChars.length),
        killRing: state.killRing,
      }
    }
  }
}

export function applyActions(state: EditorState, actions: readonly EditorAction[]): EditorState {
  return actions.reduce(applyAction, state)
}
