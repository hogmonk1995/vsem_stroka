import {
  applyAction as jsApplyAction,
  createEditorState,
  editorText,
  type EditorAction,
  type EditorState,
} from '@hmnk/readline'
import type { FitInput, FitSize } from '../fit.js'
import { encodeAction, type PromptKind } from './actions.js'
import { kernelWasmBytes } from './kernelBinary.js'

export interface WasmHostBindings {
  /** `api.print` — also receives WASI fd_write(1) output as the compatibility floor. */
  print?: (text: string) => void
  /** Async `CommandApi` prompt bridge; result is delivered back via `kernel_on_prompt_result`. */
  prompt?: (kind: PromptKind, message: string, payload: string) => Promise<string>
  /** `api.publish` */
  publish?: (name: string, payload: unknown) => void
  /** `api.subscribe` */
  subscribe?: (name: string, handler: (payload: unknown) => void) => () => void
  /** Optional WASI fd 0 source; when absent fd_read reports EOF. */
  stdin?: () => Uint8Array | null
}

interface KernelExports {
  memory: WebAssembly.Memory
  kernel_magic(): number
  kernel_version(): number
  alloc(size: number): number
  editor_create(ptr: number, len: number): number
  editor_destroy(handle: number): void
  editor_set_cursor(handle: number, cursor: number): number
  editor_apply(handle: number, action: number, argPtr: number, argLen: number): number
  editor_text(handle: number, outPtr: number, cap: number): number
  editor_text_length(handle: number): number
  editor_cursor(handle: number): number
  editor_kill_ring_top(handle: number, outPtr: number, cap: number): number
  compute_fit_columns(width: number, cellWidth: number, minColumns: number): number
  compute_fit_rows(height: number, lineHeight: number, minRows: number): number
  split_command_count(ptr: number, len: number): number
  split_command_at(ptr: number, len: number, index: number, outPtr: number, cap: number): number
  token_at_cursor(ptr: number, len: number, cursor: number, outPtr: number, cap: number): number
  token_prefix_length(): number
  completion_score(needlePtr: number, needleLen: number, haystackPtr: number, haystackLen: number): number
  kernel_wasi_emit(ptr: number, len: number): number
  kernel_wasi_read(ptr: number, cap: number): number
  kernel_host_emit(ptr: number, len: number): void
  kernel_host_prompt(kind: number, msgPtr: number, msgLen: number, payloadPtr: number, payloadLen: number): number
  kernel_host_publish(namePtr: number, nameLen: number, payloadPtr: number, payloadLen: number): void
  kernel_host_subscribe(namePtr: number, nameLen: number): number
  kernel_on_prompt_result(requestId: number, valuePtr: number, valueLen: number): number
  kernel_last_prompt_result(outPtr: number, cap: number): number
  kernel_last_prompt_request_id(): number
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const KERNEL_MAGIC = 0x56534b4e

interface Scratch {
  ptr: number
  cap: number
}

/**
 * JS wrapper around the compiled WASM kernel.
 *
 * Owns the UTF-8 / linear-memory bridge and implements both import layers:
 * - `wasi_snapshot_preview1` (compatibility floor, text I/O over fd 0/1/2)
 * - `host.*` (real CommandApi bridge: print, prompt, publish, subscribe)
 */
export class WasmKernel {
  private exports!: KernelExports
  private bytes!: Uint8Array
  private view!: DataView
  private readonly slots: [Scratch, Scratch] = [{ ptr: 0, cap: 0 }, { ptr: 0, cap: 0 }]
  private readOut!: number
  private killOut!: number
  private tokenOut!: number
  private splitOut!: number
  private bindings: WasmHostBindings
  private requestSeq = 0
  private subscribeSeq = 0
  private readonly unsubscribers = new Map<number, () => void>()

  private constructor(host: WasmHostBindings) {
    this.bindings = host
  }

  /** Instantiate the embedded WASM binary; never relies on external assets or loaders. */
  static async create(host: WasmHostBindings = {}): Promise<WasmKernel> {
    const kernel = new WasmKernel(host)
    const module = await WebAssembly.compile(kernelWasmBytes())
    const instance = new WebAssembly.Instance(module, kernel.buildImports())
    kernel.attach(instance)
    return kernel
  }

  private attach(instance: WebAssembly.Instance): void {
    this.exports = instance.exports as unknown as KernelExports
    this.syncView()
    if (this.exports.kernel_magic() !== KERNEL_MAGIC) {
      throw new Error('Unexpected WASM kernel magic')
    }
    // Persistent scratch buffers: stub runtime has no GC, so fixed pools keep
    // memory usage constant across long editing sessions.
    this.readOut = this.exports.alloc(4096)
    this.killOut = this.exports.alloc(512)
    this.tokenOut = this.exports.alloc(1024)
    this.splitOut = this.exports.alloc(1024)
    this.syncView()
  }

  get version(): number {
    return this.exports.kernel_version()
  }

  /** Replace host bindings at runtime (e.g. once CommandApi is ready). */
  bindHost(host: WasmHostBindings): void {
    this.bindings = host
  }

  private syncView(): void {
    const buf = this.exports.memory.buffer
    if (!this.bytes || this.bytes.buffer !== buf) {
      this.bytes = new Uint8Array(buf)
      this.view = new DataView(buf)
    }
  }

  /** Write UTF-8 bytes into one of two independent scratch slots. */
  private writeBytes(data: Uint8Array, slot: 0 | 1 = 0): { ptr: number; len: number } {
    this.syncView()
    const s = this.slots[slot]
    if (data.length > s.cap || s.ptr === 0) {
      s.cap = Math.max(data.length, 256)
      s.ptr = this.exports.alloc(s.cap)
      this.syncView()
    }
    this.bytes.set(data, s.ptr)
    return { ptr: s.ptr, len: data.length }
  }

  private ptrLen(data: Uint8Array, slot: 0 | 1 = 0): [number, number] {
    const { ptr, len } = this.writeBytes(data, slot)
    return [ptr, len]
  }

  private readText(ptr: number, len: number): string {
    this.syncView()
    return decoder.decode(this.bytes.subarray(ptr, ptr + len))
  }

  private readIovs(iovsPtr: number, iovsLen: number): string {
    this.syncView()
    let text = ''
    for (let i = 0; i < iovsLen; i++) {
      const ptr = this.view.getUint32(iovsPtr + i * 8, true)
      const len = this.view.getUint32(iovsPtr + i * 8 + 4, true)
      text += this.readText(ptr, len)
    }
    return text
  }

  /** Build the WebAssembly import object for WASI + custom host imports. */
  private buildImports(): WebAssembly.Imports {
    return {
      env: {
        abort: (): void => {
          throw new Error('vsemstroka-wasm-core: abort')
        },
      },
      wasi_snapshot_preview1: {
        fd_write: (fd: number, iovs: number, iovsLen: number, nwritten: number): number => {
          if (fd !== 1 && fd !== 2) return 8 // EBADF
          const text = this.readIovs(iovs, iovsLen)
          this.bindings.print?.(text)
          this.syncView()
          this.view.setUint32(nwritten, encoder.encode(text).length, true)
          return 0
        },
        fd_read: (fd: number, iovs: number, iovsLen: number, nread: number): number => {
          if (fd !== 0) return 8
          const data = this.bindings.stdin?.()
          if (!data) {
            this.syncView()
            this.view.setUint32(nread, 0, true)
            return 0
          }
          let copied = 0
          this.syncView()
          for (let i = 0; i < iovsLen && copied < data.length; i++) {
            const ptr = this.view.getUint32(iovs + i * 8, true)
            const cap = this.view.getUint32(iovs + i * 8 + 4, true)
            const n = Math.min(cap, data.length - copied)
            this.bytes.set(data.subarray(copied, copied + n), ptr)
            copied += n
          }
          this.syncView()
          this.view.setUint32(nread, copied, true)
          return 0
        },
      },
      host: {
        api_print: (ptr: number, len: number): void => {
          this.bindings.print?.(this.readText(ptr, len))
        },
        api_prompt: (kind: number, msgPtr: number, msgLen: number, payloadPtr: number, payloadLen: number): number => {
          const id = ++this.requestSeq
          const message = this.readText(msgPtr, msgLen)
          const payload = this.readText(payloadPtr, payloadLen)
          const fn = this.bindings.prompt
          if (fn) {
            Promise.resolve()
              .then(() => fn(kind as PromptKind, message, payload))
              .then((value) => this.deliverPromptResult(id, value))
              .catch(() => this.deliverPromptResult(id, ''))
          }
          return id
        },
        api_publish: (namePtr: number, nameLen: number, payloadPtr: number, payloadLen: number): void => {
          const name = this.readText(namePtr, nameLen)
          let payload: unknown = this.readText(payloadPtr, payloadLen)
          try {
            payload = JSON.parse(payload as string)
          } catch {
            // keep plain text
          }
          this.bindings.publish?.(name, payload)
        },
        api_subscribe: (namePtr: number, nameLen: number): number => {
          const name = this.readText(namePtr, nameLen)
          const id = ++this.subscribeSeq
          if (this.bindings.subscribe) {
            const off = this.bindings.subscribe(name, (payload) => {
              this.bindings.publish?.(name, payload)
            })
            this.unsubscribers.set(id, off)
          }
          return id
        },
      },
    }
  }

  private deliverPromptResult(id: number, value: string): void {
    const { ptr, len } = this.writeBytes(encoder.encode(value))
    this.exports.kernel_on_prompt_result(id, ptr, len)
  }

  // -------------------------------------------------------------------------
  // Pure computation API
  // -------------------------------------------------------------------------

  /** Apply an editor action via the WASM kernel and return a new immutable EditorState. */
  applyAction(state: EditorState, action: EditorAction): EditorState {
    const { code, arg } = encodeAction(action)
    const initial = encoder.encode(editorText(state))
    const handle = this.exports.editor_create(...this.ptrLen(initial, 0))
    try {
      this.exports.editor_set_cursor(handle, state.cursor)
      const ok = this.exports.editor_apply(handle, code, ...this.ptrLen(encoder.encode(arg), 1))
      if (ok !== 1) return jsApplyAction(state, action)
      const written = this.exports.editor_text(handle, this.readOut, 4096)
      const text = this.readText(this.readOut, written)
      const cursor = this.exports.editor_cursor(handle)
      const killLen = this.exports.editor_kill_ring_top(handle, this.killOut, 512)
      let killRing = state.killRing
      if (killLen > 0) {
        const top = this.readText(this.killOut, killLen)
        killRing = [top, ...state.killRing.filter((k) => k !== top)].slice(0, 10)
      }
      const next = createEditorState(text)
      return {
        chars: next.chars,
        cursor: Math.max(0, Math.min(cursor, next.chars.length)),
        killRing,
      }
    } finally {
      this.exports.editor_destroy(handle)
    }
  }

  computeFit(input: FitInput): FitSize {
    const minColumns = input.minColumns ?? 20
    const minRows = input.minRows ?? 4
    return {
      columns: this.exports.compute_fit_columns(input.width, input.cellWidth, minColumns),
      rows: this.exports.compute_fit_rows(input.height, input.lineHeight, minRows),
    }
  }

  splitCommand(line: string): string[] {
    const count = this.exports.split_command_count(...this.ptrLen(encoder.encode(line), 0))
    const words: string[] = []
    for (let i = 0; i < count; i++) {
      const n = this.exports.split_command_at(...this.ptrLen(encoder.encode(line), 0), i, this.splitOut, 1024)
      if (n >= 0) words.push(this.readText(this.splitOut, n))
    }
    return words
  }

  tokenAtCursor(input: string, cursor: number): { start: number; prefix: string } {
    const start = this.exports.token_at_cursor(...this.ptrLen(encoder.encode(input), 0), cursor, this.tokenOut, 1024)
    const len = this.exports.token_prefix_length()
    return { start, prefix: this.readText(this.tokenOut, len) }
  }

  completionScore(needle: string, haystack: string): number {
    return this.exports.completion_score(
      ...this.ptrLen(encoder.encode(needle), 0),
      ...this.ptrLen(encoder.encode(haystack), 1),
    )
  }

  // -------------------------------------------------------------------------
  // Host boundary helpers
  // -------------------------------------------------------------------------

  /** WASI compatibility floor: emit UTF-8 text via `wasi_snapshot_preview1.fd_write`. */
  wasiEmit(text: string): number {
    return this.exports.kernel_wasi_emit(...this.ptrLen(encoder.encode(text), 0))
  }

  /** Custom host import: emit text directly via `api_print`. */
  hostEmit(text: string): void {
    this.exports.kernel_host_emit(...this.ptrLen(encoder.encode(text), 0))
  }

  /** Custom host import: start an async prompt from the WASM side. */
  hostPrompt(kind: PromptKind, message: string, payload = ''): number {
    return this.exports.kernel_host_prompt(
      kind,
      ...this.ptrLen(encoder.encode(message), 0),
      ...this.ptrLen(encoder.encode(payload), 1),
    )
  }

  /** Custom host import: broadcast an event through `api.publish`. */
  hostPublish(name: string, payload: unknown): void {
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload)
    this.exports.kernel_host_publish(
      ...this.ptrLen(encoder.encode(name), 0),
      ...this.ptrLen(encoder.encode(text), 1),
    )
  }

  /** Custom host import: subscribe to a broadcast channel. */
  hostSubscribe(name: string): number {
    return this.exports.kernel_host_subscribe(...this.ptrLen(encoder.encode(name), 0))
  }

  /** Read the most recent async prompt result delivered back into WASM memory. */
  lastPromptResult(): string {
    const len = this.exports.kernel_last_prompt_result(this.readOut, 4096)
    return this.readText(this.readOut, len)
  }

  lastPromptRequestId(): number {
    return this.exports.kernel_last_prompt_request_id()
  }

  dispose(): void {
    for (const off of this.unsubscribers.values()) off()
    this.unsubscribers.clear()
  }
}
