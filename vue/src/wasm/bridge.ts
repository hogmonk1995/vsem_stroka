import {
  applyAction as jsApplyAction,
  tokenAtCursor as jsTokenAtCursor,
  type EditorAction,
  type EditorState,
} from '@hmnk/readline'
import { computeFit as jsComputeFit, type FitInput, type FitSize } from '../fit.js'
import { WasmKernel, type WasmHostBindings } from './WasmKernel.js'

export interface VsKernel {
  readonly backend: 'js' | 'wasm'
  applyAction(state: EditorState, action: EditorAction): EditorState
  computeFit(input: FitInput): FitSize
  splitCommand(line: string): string[]
  tokenAtCursor(input: string, cursor: number): { start: number; prefix: string }
  /** Subsequence score (0 = no match); higher is better. */
  completionScore(needle: string, haystack: string): number
  bindHost(host: WasmHostBindings): void
}

/** Synchronous JS fallback kernel — identical API and semantics to the WASM kernel. */
export function createJsKernel(): VsKernel {
  return {
    backend: 'js',
    applyAction: jsApplyAction,
    computeFit: jsComputeFit,
    splitCommand: (line) => line.trim().split(/\s+/).filter(Boolean),
    tokenAtCursor: jsTokenAtCursor,
    completionScore: (needle, haystack) => {
      const n = [...needle.toLowerCase()]
      const h = [...haystack.toLowerCase()]
      if (n.length === 0) return 1
      let ni = 0
      let score = 0
      let streak = 0
      let lastMatch = -1
      for (let hi = 0; hi < h.length && ni < n.length; hi++) {
        if (h[hi] === n[ni]) {
          score += hi === ni ? 16 : 4
          score += Math.min(streak, 4) * 3
          if (hi > 0 && !/[\p{L}\p{N}]/u.test(h[hi - 1]!)) score += 2
          if (lastMatch >= 0 && hi - lastMatch > 1) score -= (hi - lastMatch - 1) * 2
          streak++
          lastMatch = hi
          ni++
        } else {
          streak = 0
        }
      }
      return ni === n.length ? score : 0
    },
    bindHost: () => {},
  }
}

/**
 * Create a kernel backed by WASM, falling back to JS if instantiation fails
 * (e.g. CSP disallows WebAssembly, or a non-standard runtime).
 */
export async function createKernel(host: WasmHostBindings = {}): Promise<VsKernel> {
  let wasm: WasmKernel
  try {
    wasm = await WasmKernel.create(host)
  } catch {
    return createJsKernel()
  }
  return {
    backend: 'wasm',
    applyAction: (state, action) => wasm.applyAction(state, action),
    computeFit: (input) => wasm.computeFit(input),
    splitCommand: (line) => wasm.splitCommand(line),
    tokenAtCursor: (input, cursor) => wasm.tokenAtCursor(input, cursor),
    completionScore: (needle, haystack) => wasm.completionScore(needle, haystack),
    bindHost: (h) => wasm.bindHost(h),
  }
}

/** Expose the raw WASM wrapper when the caller needs host-import primitives. */
export async function createWasmKernel(host: WasmHostBindings = {}): Promise<WasmKernel | null> {
  try {
    return await WasmKernel.create(host)
  } catch {
    return null
  }
}
