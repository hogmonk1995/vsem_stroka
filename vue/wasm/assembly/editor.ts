import { decodeUtf8, encodeUtf8, utf8Length, utf8ToString, stringToUtf8 } from './utf8.ts'

/** Action codes shared with the JS wrapper (see src/wasm/actions.ts). */
export const ACTION_INSERT = 1
export const ACTION_BACKSPACE = 2
export const ACTION_DELETE = 3
export const ACTION_MOVE_LEFT = 4
export const ACTION_MOVE_RIGHT = 5
export const ACTION_HOME = 6
export const ACTION_END = 7
export const ACTION_MOVE_WORD_LEFT = 8
export const ACTION_MOVE_WORD_RIGHT = 9
export const ACTION_DELETE_WORD_LEFT = 10
export const ACTION_DELETE_WORD_RIGHT = 11
export const ACTION_DELETE_TO_START = 12
export const ACTION_DELETE_TO_END = 13
export const ACTION_CLEAR = 14
export const ACTION_SET = 15

export class EditorState {
  chars: u32[] = []
  cursor: i32 = 0
  killRing: string[] = []
}

export function createEditorState(ptr: usize, len: i32): EditorState {
  const s = new EditorState()
  s.chars = decodeUtf8(ptr, len)
  s.cursor = s.chars.length
  return s
}

/** Approximation of JS `/[\p{L}\p{N}]/u` covering Latin, CJK, Kana, Hangul, Cyrillic, Greek. */
export function isWordChar(cp: u32): bool {
  if (cp >= 0x30 && cp <= 0x39) return true
  if (cp >= 0x41 && cp <= 0x5a) return true
  if (cp >= 0x61 && cp <= 0x7a) return true
  if (cp >= 0xaa && cp <= 0x02ff) return true
  if (cp >= 0x0370 && cp <= 0x1fff) return true
  if (cp >= 0x2c00 && cp <= 0x2fff) return true
  if (cp >= 0x3040 && cp <= 0x30ff) return true
  if (cp >= 0x3400 && cp <= 0x4dbf) return true
  if (cp >= 0x4e00 && cp <= 0x9fff) return true
  if (cp >= 0xac00 && cp <= 0xd7af) return true
  if (cp >= 0xf900 && cp <= 0xfaff) return true
  if (cp >= 0xff10 && cp <= 0xff19) return true
  if (cp >= 0xff21 && cp <= 0xff3a) return true
  if (cp >= 0xff41 && cp <= 0xff5a) return true
  if (cp >= 0x20000 && cp <= 0x2fa1f) return true
  return false
}

function wordLeft(chars: u32[], from: i32): i32 {
  let i = from
  while (i > 0 && !isWordChar(chars[i - 1])) i--
  while (i > 0 && isWordChar(chars[i - 1])) i--
  return i
}

function wordRight(chars: u32[], from: i32): i32 {
  let i = from
  while (i < chars.length && isWordChar(chars[i])) i++
  while (i < chars.length && !isWordChar(chars[i])) i++
  return i
}

function withKill(state: EditorState, killed: string, cursor: i32, next: u32[]): void {
  if (killed.length > 0) {
    state.killRing.unshift(killed)
    if (state.killRing.length > 10) state.killRing.pop()
  }
  state.chars = next
  state.cursor = cursor
}

function clamp(v: i32, lo: i32, hi: i32): i32 {
  return v < lo ? lo : (v > hi ? hi : v)
}

function cpToString(cp: u32): string {
  if (cp < 0x10000) return String.fromCharCode(<u16>cp)
  const v = cp - 0x10000
  return String.fromCharCode(<u16>(0xd800 + (v >> 10)), <u16>(0xdc00 + (v & 0x3ff)))
}

function sliceToString(chars: u32[], start: i32, end: i32): string {
  let s = ''
  for (let i = start; i < end; i++) s += cpToString(chars[i])
  return s
}

function spliceRange(chars: u32[], start: i32, end: i32): u32[] {
  const next = new Array<u32>()
  for (let i = 0; i < start; i++) next.push(chars[i])
  for (let i = end; i < chars.length; i++) next.push(chars[i])
  return next
}

export function applyAction(state: EditorState, action: i32, argPtr: usize, argLen: i32): void {
  const chars = state.chars
  const cursor = state.cursor
  const len = chars.length

  switch (action) {
    case ACTION_INSERT: {
      const inserted = decodeUtf8(argPtr, argLen)
      if (inserted.length === 0) return
      const next = new Array<u32>()
      for (let i = 0; i < cursor; i++) next.push(chars[i])
      for (let i = 0; i < inserted.length; i++) next.push(inserted[i])
      for (let i = cursor; i < len; i++) next.push(chars[i])
      state.chars = next
      state.cursor = cursor + inserted.length
      return
    }
    case ACTION_BACKSPACE: {
      if (cursor === 0) return
      const killed = cpToString(chars[cursor - 1])
      const next = new Array<u32>()
      for (let i = 0; i < cursor - 1; i++) next.push(chars[i])
      for (let i = cursor; i < len; i++) next.push(chars[i])
      withKill(state, killed, cursor - 1, next)
      return
    }
    case ACTION_DELETE: {
      if (cursor >= len) return
      const killed = cpToString(chars[cursor])
      const next = new Array<u32>()
      for (let i = 0; i < cursor; i++) next.push(chars[i])
      for (let i = cursor + 1; i < len; i++) next.push(chars[i])
      withKill(state, killed, cursor, next)
      return
    }
    case ACTION_MOVE_LEFT:
      state.cursor = cursor === 0 ? cursor : cursor - 1
      return
    case ACTION_MOVE_RIGHT:
      state.cursor = cursor >= len ? cursor : cursor + 1
      return
    case ACTION_HOME:
      state.cursor = 0
      return
    case ACTION_END:
      state.cursor = len
      return
    case ACTION_MOVE_WORD_LEFT:
      state.cursor = wordLeft(chars, cursor)
      return
    case ACTION_MOVE_WORD_RIGHT:
      state.cursor = wordRight(chars, cursor)
      return
    case ACTION_DELETE_WORD_LEFT: {
      const start = wordLeft(chars, cursor)
      if (start === cursor) return
      withKill(state, sliceToString(chars, start, cursor), start, spliceRange(chars, start, cursor))
      return
    }
    case ACTION_DELETE_WORD_RIGHT: {
      const end = wordRight(chars, cursor)
      if (end === cursor) return
      withKill(state, sliceToString(chars, cursor, end), cursor, spliceRange(chars, cursor, end))
      return
    }
    case ACTION_DELETE_TO_START: {
      if (cursor === 0) return
      withKill(state, sliceToString(chars, 0, cursor), 0, spliceRange(chars, 0, cursor))
      return
    }
    case ACTION_DELETE_TO_END: {
      if (cursor >= len) return
      withKill(state, sliceToString(chars, cursor, len), cursor, spliceRange(chars, cursor, len))
      return
    }
    case ACTION_CLEAR:
      state.chars = []
      state.cursor = 0
      return
    case ACTION_SET: {
      const nextChars = decodeUtf8(argPtr, argLen)
      state.chars = nextChars
      state.cursor = clamp(nextChars.length, 0, nextChars.length)
      return
    }
    default:
      return
  }
}

/** Write the current editor text as UTF-8; returns byte count or -1 if outPtr is too small. */
export function editorTextBytes(state: EditorState, outPtr: usize, cap: i32): i32 {
  return encodeUtf8(state.chars, outPtr, cap)
}

export function editorTextLength(state: EditorState): i32 {
  return utf8Length(state.chars)
}

/** Write the most recent kill-ring entry as UTF-8; returns byte count or 0 if empty. */
export function killRingTopBytes(state: EditorState, outPtr: usize, cap: i32): i32 {
  if (state.killRing.length === 0) return 0
  return stringToUtf8(state.killRing[0], outPtr, cap)
}
