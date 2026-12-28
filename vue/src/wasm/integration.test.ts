// @vitest-environment happy-dom
import { createApp, h, nextTick } from 'vue'
import { describe, expect, it } from 'vitest'
import { VsemStrokaTerminal } from '../index.js'

describe('VsemStrokaTerminal WASM kernel integration', () => {
  it('upgrades to the WASM backend and keeps command handling intact', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const comp: { current: any } = { current: null }
    const received: string[][] = []
    const app = createApp({
      render: () => h(VsemStrokaTerminal, {
        ref: (vm: unknown) => { comp.current = vm },
        welcome: false,
        autoFit: false,
        onCommand: (args: string[]) => { received.push(args) },
      }),
    })
    app.mount(host)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(comp.current.kernelBackend).toBe('wasm')
    comp.current.submit('add 购物 😀')
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(received).toEqual([['add', '购物', '😀']])

    app.unmount()
    host.remove()
  })

  it('runs bottom-mode editing through the WASM kernel', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const comp: { current: any } = { current: null }
    const received: string[][] = []
    const app = createApp({
      render: () => h(VsemStrokaTerminal, {
        ref: (vm: unknown) => { comp.current = vm },
        welcome: false,
        autoFit: false,
        inputMode: 'bottom',
        onCommand: (args: string[]) => { received.push(args) },
      }),
    })
    app.mount(host)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(comp.current.kernelBackend).toBe('wasm')

    const input = host.querySelector('.vs-bottom-input') as HTMLTextAreaElement | null
    expect(input).not.toBeNull()
    input!.value = 'add 购物'
    input!.dispatchEvent(new Event('input', { bubbles: true }))
    input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(received).toEqual([['add', '购物']])

    app.unmount()
    host.remove()
  })
})
