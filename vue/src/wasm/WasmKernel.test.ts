import { describe, expect, it, vi } from 'vitest'
import {
  applyAction,
  createEditorState,
  editorText,
  tokenAtCursor,
  type EditorAction,
} from '@hmnk/readline'
import { computeFit } from '../fit.js'
import { PROMPT_KIND } from './actions.js'
import { createJsKernel, createKernel } from './bridge.js'
import { WasmKernel } from './WasmKernel.js'

const actions: EditorAction[] = [
  { type: 'insert', text: '你好 world' },
  { type: 'moveLeft' },
  { type: 'moveLeft' },
  { type: 'backspace' },
  { type: 'delete' },
  { type: 'moveWordLeft' },
  { type: 'deleteWordRight' },
  { type: 'moveWordRight' },
  { type: 'deleteWordLeft' },
  { type: 'home' },
  { type: 'deleteToEnd' },
  { type: 'insert', text: '购物 😀 清单' },
  { type: 'deleteToStart' },
  { type: 'insert', text: 'add 购物 😀' },
  { type: 'end' },
  { type: 'delete' },
  { type: 'clear' },
  { type: 'set', text: 'hello 世界' },
]

describe('WASM kernel (wrapper mode)', () => {
  it('declares WASI compatibility floor and custom host imports', async () => {
    const bytes = (await import('./kernelBinary.js')).kernelWasmBytes()
    const module = await WebAssembly.compile(bytes)
    const imports = WebAssembly.Module.imports(module)
    expect(imports).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ module: 'wasi_snapshot_preview1', name: 'fd_write' }),
        expect.objectContaining({ module: 'wasi_snapshot_preview1', name: 'fd_read' }),
        expect.objectContaining({ module: 'host', name: 'api_print' }),
        expect.objectContaining({ module: 'host', name: 'api_prompt' }),
        expect.objectContaining({ module: 'host', name: 'api_publish' }),
        expect.objectContaining({ module: 'host', name: 'api_subscribe' }),
      ]),
    )
  })

  it('matches the JS editor core across Unicode/CJK/emoji actions', async () => {
    const wasm = await WasmKernel.create()
    let jsState = createEditorState('')
    let wasmState = createEditorState('')
    for (const [i, action] of actions.entries()) {
      jsState = applyAction(jsState, action)
      wasmState = wasm.applyAction(wasmState, action)
      expect(editorText(wasmState)).toBe(editorText(jsState))
      expect(wasmState.cursor, `action ${i}: ${action.type}`).toBe(jsState.cursor)
      expect(wasmState.killRing[0] ?? null, `action ${i}: ${action.type}`).toBe(jsState.killRing[0] ?? null)
    }
    wasm.dispose()
  })

  it('matches computeFit, splitCommand, tokenAtCursor and completionScore', async () => {
    const wasm = await WasmKernel.create()
    const fitInput = { width: 800, height: 24 * 16, cellWidth: 8, lineHeight: 16 }
    expect(wasm.computeFit(fitInput)).toEqual(computeFit(fitInput))
    expect(wasm.computeFit({ width: 10, height: 1, cellWidth: 8, lineHeight: 16 })).toEqual(
      computeFit({ width: 10, height: 1, cellWidth: 8, lineHeight: 16 }),
    )
    expect(wasm.splitCommand('  add  购物  😀  done ')).toEqual(['add', '购物', '😀', 'done'])
    expect(wasm.splitCommand('   ')).toEqual([])
    expect(wasm.tokenAtCursor('add 购物-清单', 9)).toEqual(tokenAtCursor('add 购物-清单', 9))
    expect(wasm.tokenAtCursor('add 购物', 3)).toEqual(tokenAtCursor('add 购物', 3))
    expect(wasm.completionScore('购物', '添加购物清单')).toBeGreaterThan(0)
    expect(wasm.completionScore('zzz', '添加购物清单')).toBe(0)
    expect(wasm.completionScore('add', 'add item')).toBeGreaterThan(
      wasm.completionScore('add', 'x a d d'),
    )
    wasm.dispose()
  })

  it('routes WASI fd_write and host.api_print to api.print', async () => {
    const print = vi.fn()
    const wasm = await WasmKernel.create({ print })
    expect(wasm.version).toBe(1)
    expect(wasm.wasiEmit('WASI 底线\n')).toBe(0)
    wasm.hostEmit('宿主导入')
    expect(print).toHaveBeenNthCalledWith(1, 'WASI 底线\n')
    expect(print).toHaveBeenNthCalledWith(2, '宿主导入')
    wasm.dispose()
  })

  it('bridges prompt/publish/subscribe through custom host imports', async () => {
    const published: Array<[string, unknown]> = []
    const subscribers = new Map<string, (payload: unknown) => void>()
    const prompt = vi.fn(async (_kind: number, message: string, payload: string) => `${message}:${payload}`)
    const wasm = await WasmKernel.create({
      prompt,
      publish: (name, payload) => published.push([name, payload]),
      subscribe: (name, handler) => {
        subscribers.set(name, handler)
        return () => subscribers.delete(name)
      },
    })

    const id = wasm.hostPrompt(PROMPT_KIND.SELECT, '选择颜色', '["红","蓝"]')
    expect(id).toBeGreaterThan(0)
    await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(1))
    expect(prompt).toHaveBeenCalledWith(PROMPT_KIND.SELECT, '选择颜色', '["红","蓝"]')
    await vi.waitFor(() => expect(wasm.lastPromptResult()).toBe('选择颜色:["红","蓝"]'))
    expect(wasm.lastPromptRequestId()).toBe(id)

    wasm.hostPublish('ws-message', { ok: true })
    expect(published).toEqual([['ws-message', { ok: true }]])

    const subId = wasm.hostSubscribe('ws-message')
    expect(subId).toBeGreaterThan(0)
    subscribers.get('ws-message')?.({ echo: 1 })
    expect(published).toEqual([
      ['ws-message', { ok: true }],
      ['ws-message', { echo: 1 }],
    ])
    wasm.dispose()
    expect(subscribers.size).toBe(0)
  })

  it('createKernel prefers WASM and createJsKernel provides a matching fallback', async () => {
    const wasm = await createKernel()
    const js = createJsKernel()
    expect(wasm.backend).toBe('wasm')
    expect(js.backend).toBe('js')
    const input = { width: 640, height: 320, cellWidth: 8, lineHeight: 16 }
    expect(wasm.computeFit(input)).toEqual(js.computeFit(input))
    expect(wasm.splitCommand('a b')).toEqual(js.splitCommand('a b'))
    expect(wasm.tokenAtCursor('foo bar', 7)).toEqual(js.tokenAtCursor('foo bar', 7))
    expect(wasm.completionScore('foo', 'foobar')).toBe(js.completionScore('foo', 'foobar'))
  })
})
