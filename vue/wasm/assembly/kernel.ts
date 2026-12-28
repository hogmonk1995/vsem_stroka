/**
 * vsemstroka-wasm-core — pure computation kernel for the vue browser terminal.
 *
 * All string arguments/results cross the boundary as UTF-8 bytes in WASM linear
 * memory. The host owns the DOM/Vue layer and supplies WASI + custom `host.*`
 * imports; the kernel owns editor state, fitting, tokenization and scoring.
 */
import {
  applyAction,
  createEditorState,
  editorTextBytes,
  editorTextLength,
  killRingTopBytes,
  isWordChar,
  EditorState,
} from './editor.ts'
import { decodeUtf8, encodeUtf8, utf8Length, utf8ToString } from './utf8.ts'
import {
  wasiFdWrite,
  wasiFdRead,
  hostApiPrint,
  hostApiPrompt,
  hostApiPublish,
  hostApiSubscribe,
} from './host.ts'

export function kernel_magic(): i32 { return 0x56534b4e } // 'VSKN'
export function kernel_version(): i32 { return 1 }

// ---------------------------------------------------------------------------
// Linear memory scratch allocator (stub runtime: deterministic, no GC)
// ---------------------------------------------------------------------------
const scratch: Array<StaticArray<u8>> = []

/** Reserve a byte buffer and return its pointer. Buffers stay alive for the module lifetime. */
export function alloc(size: i32): usize {
  const n = size > 0 ? size : 1
  const buf = new StaticArray<u8>(n)
  scratch.push(buf)
  return changetype<usize>(buf)
}

// ---------------------------------------------------------------------------
// Editor state table (handles are 1-based)
// ---------------------------------------------------------------------------
const editors: Array<EditorState> = [new EditorState()] // index 0 unused
const editorAlive: Array<bool> = [false]

function getEditor(handle: i32): EditorState | null {
  if (handle <= 0 || handle >= editors.length || !editorAlive[handle]) return null
  return editors[handle]
}

/** Create an editor state from UTF-8 bytes; returns a handle (>0). */
export function editor_create(ptr: usize, len: i32): i32 {
  const state = createEditorState(ptr, len)
  const handle = editors.length
  editors.push(state)
  editorAlive.push(true)
  return handle
}

export function editor_destroy(handle: i32): void {
  if (handle > 0 && handle < editorAlive.length) editorAlive[handle] = false
}

/** Set the cursor (code-point index) of an existing editor state. */
export function editor_set_cursor(handle: i32, cursor: i32): i32 {
  const state = getEditor(handle)
  if (state === null) return 0
  state.cursor = cursor < 0 ? 0 : (cursor > state.chars.length ? state.chars.length : cursor)
  return 1
}

/** Apply an action code (see actions.ts) with optional UTF-8 argument. Returns 1 on success. */
export function editor_apply(handle: i32, action: i32, argPtr: usize, argLen: i32): i32 {
  const state = getEditor(handle)
  if (state === null) return 0
  applyAction(state, action, argPtr, argLen)
  return 1
}

/** Write current text (UTF-8) into outPtr; returns byte count, or -1 if too small. */
export function editor_text(handle: i32, outPtr: usize, cap: i32): i32 {
  const state = getEditor(handle)
  if (state === null) return -1
  return editorTextBytes(state, outPtr, cap)
}

export function editor_text_length(handle: i32): i32 {
  const state = getEditor(handle)
  if (state === null) return -1
  return editorTextLength(state)
}

/** Cursor position in Unicode code points (matches JS `[...text]` indexing). */
export function editor_cursor(handle: i32): i32 {
  const state = getEditor(handle)
  if (state === null) return -1
  return state.cursor
}

/** Write the top kill-ring entry (UTF-8); returns byte count, or 0 if empty. */
export function editor_kill_ring_top(handle: i32, outPtr: usize, cap: i32): i32 {
  const state = getEditor(handle)
  if (state === null) return 0
  return killRingTopBytes(state, outPtr, cap)
}

// ---------------------------------------------------------------------------
// Pure layout / parsing
// ---------------------------------------------------------------------------
/** Same tolerance rule as vue/src/fit.ts to avoid autoFit oscillation. */
export function compute_fit_columns(width: f64, cellWidth: f64, minColumns: i32): i32 {
  const cw = cellWidth > 0 ? cellWidth : 8
  const cols = <i32>Math.floor(width / cw)
  return cols > minColumns ? cols : minColumns
}

export function compute_fit_rows(height: f64, lineHeight: f64, minRows: i32): i32 {
  const lh = lineHeight > 0 ? lineHeight : 16
  const rows = <i32>Math.floor(height / lh + 0.01)
  return rows > minRows ? rows : minRows
}

function isWhitespace(cp: u32): bool {
  return cp === 0x20 || cp === 0x09 || cp === 0x0a || cp === 0x0d || cp === 0x0b || cp === 0x0c
}

function isTokenChar(cp: u32): bool {
  return isWordChar(cp) || cp === 0x5f || cp === 0x2d
}

/** Count whitespace-separated words (same rule as `splitCommand`). */
export function split_command_count(ptr: usize, len: i32): i32 {
  const chars = decodeUtf8(ptr, len)
  let count = 0
  let inWord = false
  for (let i = 0; i < chars.length; i++) {
    if (isWhitespace(chars[i])) {
      inWord = false
    } else if (!inWord) {
      inWord = true
      count++
    }
  }
  return count
}

/** Copy the word at `index` as UTF-8 into outPtr; returns byte count or -1. */
export function split_command_at(ptr: usize, len: i32, index: i32, outPtr: usize, cap: i32): i32 {
  const chars = decodeUtf8(ptr, len)
  let count = 0
  let i = 0
  while (i < chars.length) {
    while (i < chars.length && isWhitespace(chars[i])) i++
    const start = i
    while (i < chars.length && !isWhitespace(chars[i])) i++
    if (start === i) break
    if (count === index) {
      const word = chars.slice(start, i)
      return encodeUtf8(word, outPtr, cap)
    }
    count++
  }
  return -1
}

let lastTokenPrefixLen: i32 = 0

/**
 * Find the token containing `cursor` (code-point index). Writes the token
 * prefix as UTF-8 to outPtr and returns the start index in code points.
 */
export function token_at_cursor(ptr: usize, len: i32, cursor: i32, outPtr: usize, cap: i32): i32 {
  const chars = decodeUtf8(ptr, len)
  const end = cursor < chars.length ? cursor : chars.length
  let start = end
  while (start > 0 && isTokenChar(chars[start - 1])) start--
  const prefix = chars.slice(start, end)
  lastTokenPrefixLen = encodeUtf8(prefix, outPtr, cap)
  return start
}

export function token_prefix_length(): i32 {
  return lastTokenPrefixLen
}

/**
 * Case-insensitive subsequence match score (0 = no match).
 * Higher = better; prefix and consecutive matches are rewarded. A foundation
 * for fuzzy filtering and pinyin-initial matching in upper layers.
 */
export function completion_score(needlePtr: usize, needleLen: i32, haystackPtr: usize, haystackLen: i32): i32 {
  const needle = decodeUtf8(needlePtr, needleLen)
  const hay = decodeUtf8(haystackPtr, haystackLen)
  if (needle.length === 0) return 1
  let ni = 0
  let score = 0
  let streak = 0
  let lastMatch = -1
  for (let hi = 0; hi < hay.length && ni < needle.length; hi++) {
    if (lowerCodePoint(hay[hi]) === lowerCodePoint(needle[ni])) {
      if (hi === ni) score += 16
      else score += 4
      const bonus = streak < 4 ? streak : 4
      score += bonus * 3
      if (hi > 0 && !isWordChar(hay[hi - 1])) score += 2
      if (lastMatch >= 0 && hi - lastMatch > 1) score -= (hi - lastMatch - 1) * 2
      streak++
      lastMatch = hi
      ni++
    } else {
      streak = 0
    }
  }
  return ni === needle.length ? score : 0
}

function lowerCodePoint(cp: u32): u32 {
  return cp >= 0x41 && cp <= 0x5a ? cp + 32 : cp
}

// ---------------------------------------------------------------------------
// Host boundary: WASI compatibility floor + custom CommandApi bridge
// ---------------------------------------------------------------------------

/**
 * WASI preview1 text output on fd 1. Works in any WASI runtime; the browser
 * wrapper maps it onto `api.print` as a compatibility fallback.
 * Returns the WASI errno (0 = success).
 */
export function kernel_wasi_emit(ptr: usize, len: i32): i32 {
  const iov = alloc(8)
  store<u32>(iov, <u32>ptr)
  store<u32>(iov + 4, <u32>len)
  const written = alloc(4)
  store<u32>(written, 0)
  return wasiFdWrite(1, iov, 1, written)
}

/** WASI preview1 text input on fd 0; returns bytes read, or -1 on error/EOF. */
export function kernel_wasi_read(bufPtr: usize, cap: i32): i32 {
  const iov = alloc(8)
  store<u32>(iov, <u32>bufPtr)
  store<u32>(iov + 4, <u32>cap)
  const nread = alloc(4)
  store<u32>(nread, 0)
  const errno = wasiFdRead(0, iov, 1, nread)
  if (errno !== 0) return -1
  return <i32>load<u32>(nread)
}

/** Custom host import: direct UTF-8 text output via `api.print`. */
export function kernel_host_emit(ptr: usize, len: i32): void {
  hostApiPrint(ptr, len)
}

/** Prompt kind constants shared with src/wasm/host.ts. */
export const PROMPT_SELECT = 1
export const PROMPT_CONFIRM = 2
export const PROMPT_INPUT = 3
export const PROMPT_PASSWORD = 4

/**
 * Custom host import: start an async prompt. Returns a request id (>0); the
 * host resolves it through `kernel_on_prompt_result`.
 */
export function kernel_host_prompt(
  kind: i32,
  msgPtr: usize,
  msgLen: i32,
  payloadPtr: usize,
  payloadLen: i32,
): i32 {
  const id = hostApiPrompt(kind, msgPtr, msgLen, payloadPtr, payloadLen)
  lastPromptRequestId = id
  return id
}

export function kernel_host_publish(namePtr: usize, nameLen: i32, payloadPtr: usize, payloadLen: i32): void {
  hostApiPublish(namePtr, nameLen, payloadPtr, payloadLen)
}

export function kernel_host_subscribe(namePtr: usize, nameLen: i32): i32 {
  return hostApiSubscribe(namePtr, nameLen)
}

let lastPromptRequestId: i32 = 0
const lastPromptResultBuf = new StaticArray<u8>(1024)
let lastPromptResultLen: i32 = 0

/** Called by the JS host when an async prompt resolves; returns 1 if matched. */
export function kernel_on_prompt_result(requestId: i32, valuePtr: usize, valueLen: i32): i32 {
  if (requestId <= 0 || requestId !== lastPromptRequestId) return 0
  const len = valueLen < lastPromptResultBuf.length ? valueLen : lastPromptResultBuf.length
  for (let i = 0; i < len; i++) {
    lastPromptResultBuf[i] = load<u8>(valuePtr + <usize>i)
  }
  lastPromptResultLen = len
  return 1
}

export function kernel_last_prompt_result(outPtr: usize, cap: i32): i32 {
  const len = lastPromptResultLen < cap ? lastPromptResultLen : cap
  for (let i = 0; i < len; i++) {
    store<u8>(outPtr + <usize>i, lastPromptResultBuf[i])
  }
  return len
}

export function kernel_last_prompt_request_id(): i32 {
  return lastPromptRequestId
}
