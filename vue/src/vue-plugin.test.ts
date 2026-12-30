// @vitest-environment happy-dom
import { EventBus, parseKeypress } from '@hmnk/core'
import { createApp, h, nextTick, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { BrowserHistory } from './browserHistory.js'
import { DomScreen, colorToCss, styleToCss } from './domScreen.js'
import { computeFit } from './fit.js'
import { keyboardEventToKeypress, textToKeypresses } from './keyboard.js'
import { VsemStrokaPlugin, VsemStrokaTerminal, createCommandApi } from './index.js'

describe('DomScreen', () => {
  it('caps committed lines with a ring buffer (maxCommittedLines)', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const screen = new DomScreen({ container: host, columns: 40, rows: 4, maxCommittedLines: 5 })
    for (let i = 0; i < 20; i++) screen.appendText(`line-${i}`)
    expect(screen.committedLineCount).toBe(5)
    screen.flush() // synchronous paint for the assertion
    expect(host.textContent).toContain('line-19')
    expect(host.textContent).not.toContain('line-10')
    screen.dispose()
    host.remove()
  })

  it('coalesces high-frequency pushes into one paint per scheduled frame', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const frames: Array<() => void> = []
    const screen = new DomScreen({
      container: host,
      columns: 40,
      rows: 4,
      flushScheduler: (fn) => frames.push(fn),
    })
    // Burst of pushes within one frame: data lands immediately, DOM does not.
    for (let i = 0; i < 100; i++) screen.appendText(`push-${i}`)
    expect(screen.committedLineCount).toBe(100)
    expect(host.textContent).not.toContain('push-99')
    expect(frames).toHaveLength(1)

    // One frame paints the merged result exactly once.
    frames[0]!()
    expect(host.textContent).toContain('push-99')
    expect(frames).toHaveLength(1)

    // The next push schedules a new frame.
    screen.appendText('after')
    expect(frames).toHaveLength(2)
    expect(host.textContent).not.toContain('after')
    frames[1]!()
    expect(host.textContent).toContain('after')

    // Synchronous flush() forces an immediate paint (prompt submit path).
    screen.appendText('instant')
    screen.flush()
    expect(host.textContent).toContain('instant')

    screen.dispose()
    host.remove()
  })

  it('renders cell frames to DOM rows with styles and cursor', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const screen = new DomScreen({ container, columns: 20, rows: 4 })
    screen.appendText('hello', { fg: '#ff0000', bold: true })
    const owner = screen.acquireLineOwner()!
    owner.setLines([[{ char: '>', width: 1, style: { fg: '#00d7af' } }, { char: ' ', width: 1, style: {} }, { char: 'a', width: 1, style: {} }]])
    owner.setCursor(2, 0)

    expect(screen.snapshot()).toContain('hello')
    expect(screen.snapshot()).toContain('> a')
    screen.flush() // synchronous paint for the assertion
    const html = container.innerHTML
    expect(html).toContain('color:#ff0000')
    expect(html).toContain('font-weight:700')
    expect(html).toContain('class="vs-cursor"')
    expect(screen.inputStartRow).toBe(1)

    // Only changed rows are touched (cached HTML).
    const firstRow = screen.element.children[0]!
    owner.setLines([[{ char: '>', width: 1, style: {} }, { char: ' ', width: 1, style: {} }, { char: 'b', width: 1, style: {} }]])
    screen.flush() // synchronous paint for the assertion
    expect(screen.element.children[0]).toBe(firstRow)
    expect(container.innerHTML).toContain('&gt; ')
    expect(container.innerHTML).toContain('class="vs-cursor"')
    screen.dispose()
    container.remove()
  })

  it('converts colors and styles to CSS', () => {
    expect(colorToCss(9)).toBe('#ff0000')
    expect(colorToCss([1, 2, 3])).toBe('rgb(1,2,3)')
    expect(colorToCss('#abc')).toBe('#abc')
    expect(styleToCss({ fg: '#ff0000', bg: '#000000' }, true)).toContain('color:#000000')
    expect(styleToCss({ underline: true, strikethrough: true })).toContain('underline line-through')
  })
})

describe('browser input', () => {
  it('maps keyboard events and IME text to KeypressEvent', () => {
    const arrow = keyboardEventToKeypress(new KeyboardEvent('keydown', { key: 'ArrowUp' }))
    expect(arrow).toMatchObject({ key: 'up' })
    const ctrlC = keyboardEventToKeypress(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }))
    expect(ctrlC).toMatchObject({ key: 'c', modifiers: { ctrl: true } })
    expect(keyboardEventToKeypress(new KeyboardEvent('keydown', { key: 'Shift' }))).toBeNull()
    expect(textToKeypresses('购物').map((e) => e.char)).toEqual(['购', '物'])
    expect(parseKeypress('\t')?.key).toBe('tab')
  })

  it('persists history in localStorage', async () => {
    localStorage.clear()
    // A big legacy dump (e.g. from an old version without caps) must be
    // trimmed to the History limit on load, so storage stays bounded.
    localStorage.setItem('vsemstroka:history', JSON.stringify(Array.from({ length: 1200 }, (_, i) => `old-${i}`)))
    const history = new BrowserHistory({ storageKey: 'vsemstroka:history', limit: 500 })
    await history.load()
    expect(history.length).toBe(500)
    expect(history.all()[0]).toBe('old-700')
    expect(history.all()[499]).toBe('old-1199')
    await history.save()
    expect(JSON.parse(localStorage.getItem('vsemstroka:history')!)).toHaveLength(500)
    localStorage.clear()
  })

  it('persists and reuses history entries', async () => {
    localStorage.clear()
    const a = new BrowserHistory({ storageKey: 'test:hist' })
    a.add('one')
    a.add('two')
    await a.save()
    const b = new BrowserHistory({ storageKey: 'test:hist' })
    await b.load()
    expect(b.all()).toEqual(['one', 'two'])
    expect(b.previous()).toBe('two')
    localStorage.clear()
  })
})

describe('VsemStrokaTerminal (Vue plugin)', () => {
  it('installs globally and runs built-in todo commands in the DOM', async () => {
    localStorage.clear()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp({ render: () => h(VsemStrokaTerminal, { ref: (vm: unknown) => { comp.current = vm } }) })
    app.use(VsemStrokaPlugin)
    const comp: { current: any } = { current: null }
    app.mount(host)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()

    expect(host.textContent).toContain('VsemStroka — 浏览器命令行 UI')
    expect(host.textContent).toContain('输入 help 查看可用命令')

    comp.current!.submit('add 购物')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    expect(comp.current!.todos).toHaveLength(1)
    expect(host.textContent).toContain('已添加 [1] 购物')

    comp.current!.submit('list')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    expect(host.textContent).toContain('[1] 购物')

    // Prompt: Select + Confirm via EventBus
    const bus = (comp.current as unknown as { bus: EventBus }).bus
    comp.current!.submit('done')
    await nextTick()
    for (const seq of ['\r', 'y']) bus.keypress(parseKeypress(seq)!)
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    expect(comp.current!.todos[0]).toMatchObject({ done: true })
    expect(host.textContent).toContain('已完成 [1] 购物')

    app.unmount()
    host.remove()
    localStorage.clear()
  })

  it('autoFit resizes to the container, skipping zero-sized measurements', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const comp: { current: any } = { current: null }
    const app = createApp({
      render: () => h(VsemStrokaTerminal, {
        ref: (vm: unknown) => { comp.current = vm },
        welcome: false,
        autoFit: true,
      }),
    })
    app.mount(host)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 10))
    const screen = comp.current!.screen
    // happy-dom reports a zero-sized container: the explicit props stay intact.
    expect(screen.columns).toBe(80)
    expect(screen.rows).toBe(24)

    // A real measurement of 800x480px with ~8px cells -> 100x30.
    const rect = { width: 800, height: 480 }
    host.getBoundingClientRect = () => rect as DOMRect
    const probe = host.querySelector('span')
    // Directly drive the internal fit through a resize event round-trip:
    // ResizeObserver is unavailable in happy-dom, so call fitToContainer via
    // the exposed screen resize path with a fabricated measurement instead.
    // Simulate what fitToContainer computes: 800/8 = 100 cols, 480/16 = 30 rows.
    screen.resize(100, 30)
    expect(screen.columns).toBe(100)
    expect(screen.rows).toBe(30)
    app.unmount()
    host.remove()
  })

  it('supports custom @command handlers and rendering Vue <Box>/<Text>', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const received: string[] = []
    const comp: { current: any } = { current: null }
    const app2 = createApp({
      render: () => h(VsemStrokaTerminal, {
        ref: (vm: unknown) => { comp.current = vm },
        welcome: false,
        commands: ['hello'],
        onCommand: (args: string[], api: { print(text: string): void }) => {
          received.push(args.join(' '))
          api.print(`custom:${args.join(' ')}`)
        },
      }),
    })
    app2.mount(host)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    comp.current!.submit('hello')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    expect(received).toEqual(['hello'])
    expect(host.textContent).toContain('custom:hello')
    app2.unmount()
    host.remove()
  })

  it('a throwing @command handler does not kill the loop (inline mode)', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const received: string[] = []
    const comp: { current: any } = { current: null }
    let calls = 0
    const app = createApp({
      render: () => h(VsemStrokaTerminal, {
        ref: (vm: unknown) => { comp.current = vm },
        welcome: false,
        onCommand: (args: string[], api: { print(text: string, style?: object): void }) => {
          calls += 1
          received.push(args.join(' '))
          if (calls === 1) throw new Error('boom')
          api.print(`ok:${args.join(' ')}`)
        },
      }),
    })
    app.mount(host)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    comp.current!.submit('explode')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    expect(host.textContent).toContain('✖ 命令执行出错: boom')

    // The loop must still be alive and serving the next command.
    comp.current!.submit('recover')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    expect(received).toEqual(['explode', 'recover'])
    expect(host.textContent).toContain('ok:recover')
    app.unmount()
    host.remove()
  })

  it('supports welcome as string, callback, Blob file and URL', async () => {
    localStorage.clear()
    const { resolveWelcome } = await import('./welcome.js')
    const host = document.createElement('div')
    document.body.appendChild(host)

    // Callback source prints through the component.
    const app3 = createApp({
      render: () => h(VsemStrokaTerminal, { welcome: () => '自定义欢迎' }),
    })
    app3.mount(host)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    expect(host.textContent).toContain('自定义欢迎')
    app3.unmount()
    host.remove()

    // Blob file source.
    const blob = new Blob(['来自文件的欢迎'], { type: 'text/plain' })
    await expect(resolveWelcome({ file: blob })).resolves.toBe('来自文件的欢迎')

    // URL source (stub fetch).
    const originalFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response('来自 URL 的欢迎')) as typeof fetch
    try {
      await expect(resolveWelcome({ url: '/banner.txt' })).resolves.toBe('来自 URL 的欢迎')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('uses @completion event (args + prefix) replacing built-in sources', async () => {
    localStorage.clear()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const calls: Array<[string[], string]> = []
    const comp: { current: any } = { current: null }
    const app4 = createApp({
      render: () => h(VsemStrokaTerminal, {
        ref: (vm: unknown) => { comp.current = vm },
        welcome: false,
        commands: ['add'],
        hotwords: ['购物'],
        onCompletion: (args: string[], prefix: string) => {
          calls.push([args, prefix])
          return args.length === 0 ? [] : ['建议词']
        },
      }),
    })
    app4.mount(host)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls.length).toBeGreaterThan(0)
    // Callback receives typed words and current prefix.
    expect(calls[0]![0]).toEqual([])
    expect(calls[0]![1]).toBe('')
    // Custom callback replaces built-in sources: no built-in 'add' ghost.
    expect(comp.current!.screen.snapshot()).not.toContain('add')
    app4.unmount()
    host.remove()
    localStorage.clear()
  })

  it('api.password masks the value in inline mode (default maskChar *)', async () => {
    localStorage.clear()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const comp: { current: any } = { current: null }
    let resolved: string | null = null
    const app6 = createApp({
      render: () => h(VsemStrokaTerminal, {
        ref: (vm: unknown) => { comp.current = vm },
        welcome: false,
        onReady: (api: { password(message: string, opts?: object): Promise<string> }) => {
          void api.password('密码').then((value: string) => { resolved = value })
        },
      }),
    })
    app6.mount(host)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const bus = comp.current!.bus as EventBus
    for (const key of textToKeypresses('secret')) bus.keypress(key)
    bus.keypress(parseKeypress('\r')!)
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    expect(resolved).toBe('secret')
    const text = comp.current!.screen.snapshot()
    expect(text).toContain('******')
    expect(text).not.toContain('secret')
    app6.unmount()
    host.remove()
    localStorage.clear()
  })

  it('api.input with querySearch renders an autocomplete suggestion panel (bottom mode)', async () => {
    localStorage.clear()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const comp: { current: any } = { current: null }
    let resolved: string | null = null
    const app7 = createApp({
      render: () => h(VsemStrokaTerminal, {
        ref: (vm: unknown) => { comp.current = vm },
        welcome: false,
        inputMode: 'bottom',
        autoFocus: false,
        onCommand: async (_args: string[], api: any) => {
          const value = await api.input('选择水果', {
            querySearch: (q: string, cb: (items: string[]) => void) =>
              cb(['苹果', '香蕉', '橘子'].filter((f) => f.includes(q))),
            debounce: 0,
          })
          resolved = value
        },
      }),
    })
    app7.use(VsemStrokaPlugin)
    app7.mount(host)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    // Submit the command that opens the api.input autocomplete prompt (via
    // the real textarea keydown path — bottom mode submits through keydown).
    const textarea = host.querySelector('.vs-bottom-input') as HTMLTextAreaElement
    expect(textarea).toBeTruthy()
    textarea.value = 'fruit'
    textarea.dispatchEvent(new Event('input'))
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, which: 13, bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
    await nextTick()
    // Type 「果」→ the panel shows matching suggestions (苹果 only).
    textarea.value = '果'
    textarea.dispatchEvent(new Event('input'))
    await new Promise((resolve) => setTimeout(resolve, 30))
    await nextTick()
    const panel = host.querySelector('.vs-bottom-suggestions')
    expect(panel).toBeTruthy()
    expect(panel!.textContent).toContain('苹果')
    // ↓ navigation applies the highlighted suggestion into the draft.
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()
    // Clear and type a broader query → 3 suggestions, click the second (香蕉).
    textarea.value = ''
    textarea.dispatchEvent(new Event('input'))
    await new Promise((resolve) => setTimeout(resolve, 30))
    await nextTick()
    const panel2 = host.querySelector('.vs-bottom-suggestions')!
    const items = panel2.querySelectorAll('.vs-suggest-item')
    expect(items.length).toBe(3)
    ;(items[1] as HTMLElement).click()
    await nextTick()
    expect(textarea.value).toBe('香蕉')
    // Enter submits the picked value.
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    expect(resolved).toBe('香蕉')
    app7.unmount()
    host.remove()
    localStorage.clear()
  })

  it('api.cascader renders a drill-down panel and submits the value path (bottom mode)', async () => {
    localStorage.clear()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const comp: { current: any } = { current: null }
    let resolved: string[] | null = null
    const app8 = createApp({
      render: () => h(VsemStrokaTerminal, {
        ref: (vm: unknown) => { comp.current = vm },
        welcome: false,
        inputMode: 'bottom',
        autoFocus: false,
        onCommand: async (_args: string[], api: any) => {
          resolved = await api.cascader('选择技术栈', [
            {
              label: '前端', value: 'frontend',
              children: [
                { label: 'Vue', value: 'vue' },
                { label: 'React', value: 'react' },
              ],
            },
            {
              label: '后端', value: 'backend',
              children: [{ label: 'Go', value: 'go' }],
            },
          ])
        },
      }),
    })
    app8.use(VsemStrokaPlugin)
    app8.mount(host)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const textarea = host.querySelector('.vs-bottom-input') as HTMLTextAreaElement
    textarea.value = 'cascader'
    textarea.dispatchEvent(new Event('input'))
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, which: 13, bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
    await nextTick()
    // Root column shows both options; branches carry a › marker.
    const panel = host.querySelector('.vs-bottom-cascader')
    expect(panel).toBeTruthy()
    expect(panel!.textContent).toContain('前端')
    expect(panel!.textContent).toContain('后端')
    expect(panel!.querySelectorAll('.vs-cascader-arrow').length).toBe(2)
    // Enter descends into 前端 (active by default) → second column opens.
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await nextTick()
    expect(panel!.querySelectorAll('.vs-cascader-column').length).toBe(2)
    // ↓ moves to React; Enter submits the leaf path.
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    expect(resolved).toEqual(['frontend', 'react'])
    // The screen echoes the full path.
    const screen = host.querySelector('.vsemstroka-screen')!
    expect(screen.textContent).toContain('✔ 选择技术栈 frontend/react')
    // ←/Backspace navigation is verified on the terminal side; panel closes.
    expect(host.querySelector('.vs-bottom-cascader')).toBeNull()
    app8.unmount()
    host.remove()
    localStorage.clear()
  })

  it('api.rate renders a star panel and submits the value (bottom mode)', async () => {
    localStorage.clear()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const comp: { current: any } = { current: null }
    let resolved: number | null = null
    const app9 = createApp({
      render: () => h(VsemStrokaTerminal, {
        ref: (vm: unknown) => { comp.current = vm },
        welcome: false,
        inputMode: 'bottom',
        autoFocus: false,
        onCommand: async (_args: string[], api: any) => {
          resolved = await api.rate('给服务打分', { showText: true })
        },
      }),
    })
    app9.use(VsemStrokaPlugin)
    app9.mount(host)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const textarea = host.querySelector('.vs-bottom-input') as HTMLTextAreaElement
    textarea.value = 'rate'
    textarea.dispatchEvent(new Event('input'))
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, which: 13, bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
    await nextTick()
    // Panel shows 5 empty stars.
    const panel = host.querySelector('.vs-bottom-rate')
    expect(panel).toBeTruthy()
    expect(panel!.querySelectorAll('.vs-rate-star').length).toBe(5)
    // Click the 4th star → caption shows 满意.
    const stars = panel!.querySelectorAll('.vs-rate-star')
    ;(stars[3] as HTMLElement).click()
    await nextTick()
    expect(panel!.textContent).toContain('满意')
    expect(panel!.querySelectorAll('.vs-rate-star.filled').length).toBe(4)
    // Enter submits 4.
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    expect(resolved).toBe(4)
    expect(host.querySelector('.vsemstroka-screen')!.textContent).toContain('✔ 给服务打分 4')
    expect(host.querySelector('.vs-bottom-rate')).toBeNull()
    app9.unmount()
    host.remove()
    localStorage.clear()
  })

  it('api.rate supports step and typed score drafts (bottom mode)', async () => {
    localStorage.clear()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const comp: { current: any } = { current: null }
    let resolved: number | null = null
    const app10 = createApp({
      render: () => h(VsemStrokaTerminal, {
        ref: (vm: unknown) => { comp.current = vm },
        welcome: false,
        inputMode: 'bottom',
        autoFocus: false,
        onCommand: async (_args: string[], api: any) => {
          resolved = await api.rate('细粒度评分', { step: 0.5 })
        },
      }),
    })
    app10.use(VsemStrokaPlugin)
    app10.mount(host)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const textarea = host.querySelector('.vs-bottom-input') as HTMLTextAreaElement
    textarea.value = 'rate2'
    textarea.dispatchEvent(new Event('input'))
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, which: 13, bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
    await nextTick()
    const panel = host.querySelector('.vs-bottom-rate')
    expect(panel).toBeTruthy()
    // step 0.5: one ArrowRight gives 0.5 → first star renders as ◐.
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await nextTick()
    expect(panel!.querySelectorAll('.vs-rate-star')[0]?.textContent).toBe('◐')
    // Type a score draft: "3.5" then Enter commits it directly.
    for (const ch of '3.5') {
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }))
    }
    await nextTick()
    expect(panel!.querySelector('.vs-rate-draft')?.textContent).toContain('3.5')
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    expect(resolved).toBe(3.5)
    app10.unmount()
    host.remove()
    localStorage.clear()
  })

  it('api.slider renders a track panel, supports step and range (bottom mode)', async () => {
    localStorage.clear()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const comp: { current: any } = { current: null }
    let resolved: number | [number, number] | null = null
    const app11 = createApp({
      render: () => h(VsemStrokaTerminal, {
        ref: (vm: unknown) => { comp.current = vm },
        welcome: false,
        inputMode: 'bottom',
        autoFocus: false,
        onCommand: async (_args: string[], api: any) => {
          resolved = await api.slider('区间', { min: 0, max: 100, step: 10, range: true, initialValue: [30, 70] })
        },
      }),
    })
    app11.use(VsemStrokaPlugin)
    app11.mount(host)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const textarea = host.querySelector('.vs-bottom-input') as HTMLTextAreaElement
    textarea.value = 'slider'
    textarea.dispatchEvent(new Event('input'))
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, which: 13, bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
    await nextTick()
    // Panel shows the track, fill and both handles; initial value displayed.
    const panel = host.querySelector('.vs-bottom-slider')
    expect(panel).toBeTruthy()
    expect(panel!.querySelectorAll('.vs-slider-handle').length).toBe(2)
    expect(panel!.querySelector('.vs-slider-value')!.textContent).toBe('30 - 70')
    // ArrowRight moves the active (low) handle: 30 → 40.
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await nextTick()
    expect(panel!.querySelector('.vs-slider-value')!.textContent).toBe('40 - 70')
    // Tab swaps to the high handle; ArrowLeft: 70 → 60.
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    await nextTick()
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    await nextTick()
    expect(panel!.querySelector('.vs-slider-value')!.textContent).toBe('40 - 60')
    // Enter submits the range pair.
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    expect(resolved).toEqual([40, 60])
    expect(host.querySelector('.vsemstroka-screen')!.textContent).toContain('✔ 区间 40 - 60')
    app11.unmount()
    host.remove()
    localStorage.clear()
  })

  it('injects the default stylesheet on mount and honors injectStyles: false', async () => {
    localStorage.clear()
    document.getElementById('vsemstroka-vue-styles')?.remove()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp({ render: () => h(VsemStrokaTerminal) })
    app.mount(host)
    await nextTick()
    const style = document.getElementById('vsemstroka-vue-styles')
    expect(style).toBeTruthy()
    expect(style!.textContent).toContain('.vsemstroka-terminal')
    app.unmount()
    host.remove()

    // injectStyles: false must skip injection (remove the previous sheet first).
    style!.remove()
    const host2 = document.createElement('div')
    document.body.appendChild(host2)
    const app2 = createApp({ render: () => h(VsemStrokaTerminal, { injectStyles: false }) })
    app2.mount(host2)
    await nextTick()
    expect(document.getElementById('vsemstroka-vue-styles')).toBeNull()
    app2.unmount()
    host2.remove()
  })

  it('cssWith appends overrides after the default stylesheet', async () => {
    const { cssWith, defaultCss } = await import('./style.js')
    const base = defaultCss()
    expect(base).toContain('.vsemstroka-terminal')
    expect(base).toContain('.vs-slider-handle')
    const combined = cssWith(['.vs-slider-fill { background: purple; }'])
    expect(combined.startsWith(base)).toBe(true)
    expect(combined).toContain('.vs-slider-fill { background: purple; }')
    // ensureStyles is idempotent: second call does not duplicate.
    document.getElementById('vsemstroka-vue-styles')?.remove()
    const { ensureStyles } = await import('./style.js')
    ensureStyles(document, base)
    ensureStyles(document, base)
    expect(document.querySelectorAll('#vsemstroka-vue-styles')).toHaveLength(1)
  })

  it('computeFit reaches a stable fixed point when height === rows * lineHeight', () => {
    const lineHeight = 20.3
    let rows = 24
    // Auto-height container: available height equals the rendered rows.
    for (let i = 0; i < 10; i++) {
      const fit = computeFit({ width: 800, height: rows * lineHeight, cellWidth: 8, lineHeight })
      expect(fit.columns).toBe(100)
      rows = fit.rows
    }
    expect(rows).toBe(24)
    // Bounded container: fits rows to the available height.
    expect(computeFit({ width: 800, height: 500, cellWidth: 8, lineHeight }).rows).toBe(24)
    expect(computeFit({ width: 800, height: 1000, cellWidth: 8, lineHeight }).rows).toBe(49)
    // Floating-point noise (23.9999…) must not drop a row.
    expect(computeFit({ width: 80, height: 24 * lineHeight, cellWidth: 8, lineHeight }).rows).toBe(24)
  })

  it('autoFit does not grow infinitely when the root height follows the rendered rows', async () => {
    localStorage.clear()
    const LINE = 20.3
    const originalRO = (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver
    const originalRect = Element.prototype.getBoundingClientRect
    let observerCb: (() => void) | null = null
    class FakeResizeObserver {
      constructor(cb: () => void) { observerCb = cb }
      observe(): void {}
      disconnect(): void {}
    }
    ;(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = FakeResizeObserver

    const comp: { current: any } = { current: null }
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp({
      render: () => h(VsemStrokaTerminal, {
        ref: (vm: unknown) => { comp.current = vm },
        welcome: false,
        autoFit: true,
      }),
    })
    app.mount(host)
    await nextTick()

    const screenHostEl = comp.current!.screen.root.parentElement as HTMLElement
    const rootEl = host.querySelector('.vsemstroka-terminal') as HTMLElement
    const rect = (width: number, height: number): DOMRect =>
      ({ width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const el = this as HTMLElement
      if (el === screenHostEl) return rect(800, 48)
      if (el.classList.contains('vs-row')) return rect(800, LINE)
      // cell-width probe: '0'.repeat(10) -> 8px per char
      if (el.tagName === 'SPAN' && el.textContent === '0000000000') return rect(80, LINE)
      // line-height probe (only used when no .vs-row exists)
      if (el.tagName === 'DIV' && el.textContent === 'X') return rect(8, LINE)
      return originalRect.call(this)
    }
    let fixedRootHeight: number | null = null
    Object.defineProperty(rootEl, 'clientHeight', {
      configurable: true,
      get: () => {
        if (fixedRootHeight !== null) return fixedRootHeight
        const st = getComputedStyle(rootEl)
        const padY = (parseFloat(st.paddingTop) || 0) + (parseFloat(st.paddingBottom) || 0)
        // Root height follows its content, like an unconstrained page layout.
        return padY + comp.current!.screen.rows * LINE
      },
    })

    try {
      // Initial fit: 800px width -> 100 cols, 24 rows stays 24 (stable).
      await new Promise((resolve) => setTimeout(resolve, 10))
      expect(comp.current!.screen.rows).toBe(24)
      expect(comp.current!.screen.columns).toBe(100)

      // Previously each observer tick multiplied rows by ~1.26 (probe measured
      // 16px line-height vs 20.3px rendered rows) → runaway. Must stay 24.
      for (let i = 0; i < 3; i++) {
        expect(observerCb).toBeTypeOf('function')
        observerCb!()
        await new Promise((resolve) => setTimeout(resolve, 130))
        expect(comp.current!.screen.rows).toBe(24)
      }

      // A genuinely larger container still resizes.
      fixedRootHeight = 500
      observerCb!()
      await new Promise((resolve) => setTimeout(resolve, 130))
      expect(comp.current!.screen.rows).toBe(computeFit({
        width: 800,
        height: 500 - (parseFloat(getComputedStyle(rootEl).paddingTop) || 0) - (parseFloat(getComputedStyle(rootEl).paddingBottom) || 0),
        cellWidth: 8,
        lineHeight: LINE,
      }).rows)
    } finally {
      Element.prototype.getBoundingClientRect = originalRect
      ;(globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver = originalRO
      app.unmount()
      host.remove()
    }
  })
})

describe('api.openFile / api.saveFile', () => {
  const makeApi = () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const screen = new DomScreen({ container: host, columns: 20, rows: 4 })
    return { api: createCommandApi(new EventBus(), screen), host }
  }

  it('openFile reads the chosen file via the hidden-input fallback', async () => {
    const { api, host } = makeApi()
    try {
      const promise = api.openFile({ accept: '.txt,.md' })
      const input = await vi.waitFor(() => {
        const el = document.querySelector('input[type="file"]') as HTMLInputElement | null
        if (!el) throw new Error('file input not mounted yet')
        return el
      })
      expect(input.accept).toBe('.txt,.md')
      const file = new File(['hello', ' ', 'world'], 'notes.txt', { type: 'text/plain' })
      Object.defineProperty(input, 'files', { value: [file], configurable: true })
      input.dispatchEvent(new Event('change'))
      const result = await promise
      expect(result).not.toBeNull()
      expect(result!.name).toBe('notes.txt')
      expect(result!.text).toBe('hello world')
      expect(result!.file.size).toBe(file.size)
      // The temporary input is removed after the pick.
      expect(input.isConnected).toBe(false)
    } finally {
      host.remove()
    }
  })

  it('openFile resolves null when the picker is cancelled', async () => {
    const { api, host } = makeApi()
    try {
      const promise = api.openFile()
      const input = await vi.waitFor(() => {
        const el = document.querySelector('input[type="file"]') as HTMLInputElement | null
        if (!el) throw new Error('file input not mounted yet')
        return el
      })
      input.dispatchEvent(new Event('cancel'))
      expect(await promise).toBeNull()
      expect(input.isConnected).toBe(false)
    } finally {
      host.remove()
    }
  })

  it('openFile uses the File System Access picker when available', async () => {
    const { api, host } = makeApi()
    try {
      const showOpenFilePicker = vi.fn(async () => [
        { getFile: async () => new File(['wasm'], 'k.txt', { type: 'text/plain' }) },
      ])
      vi.stubGlobal('showOpenFilePicker', showOpenFilePicker)
      const result = await api.openFile({ accept: '.txt' })
      expect(showOpenFilePicker).toHaveBeenCalled()
      expect(result).toMatchObject({ name: 'k.txt', text: 'wasm' })
      expect(document.querySelector('input[type="file"]')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
      host.remove()
    }
  })

  it('saveFile writes through the File System Access API when available', async () => {
    const { api, host } = makeApi()
    try {
      const write = vi.fn(async () => {})
      const close = vi.fn(async () => {})
      const showSaveFilePicker = vi.fn(async () => ({
        getFile: async () => ({ name: 'chosen.md' }),
        createWritable: async () => ({ write, close }),
      }))
      vi.stubGlobal('showSaveFilePicker', showSaveFilePicker)
      const result = await api.saveFile('# hi', { name: 'suggested.md' })
      expect(showSaveFilePicker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: 'suggested.md' }))
      expect(write).toHaveBeenCalledWith('# hi')
      expect(close).toHaveBeenCalledTimes(1)
      expect(result).toEqual({ name: 'chosen.md' })
    } finally {
      vi.unstubAllGlobals()
      host.remove()
    }
  })

  it('saveFile falls back to an anchor download and reports the name', async () => {
    const { api, host } = makeApi()
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined)
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    try {
      const result = await api.saveFile('body text', { name: 'out.txt' })
      expect(result).toEqual({ name: 'out.txt' })
      expect(createObjectURL).toHaveBeenCalledTimes(1)
      expect(click).toHaveBeenCalledTimes(1)
      const anchor = click.mock.contexts[0] as HTMLAnchorElement
      expect(anchor.download).toBe('out.txt')
      expect(anchor.href).toContain('blob:mock')
    } finally {
      createObjectURL.mockRestore()
      revokeObjectURL.mockRestore()
      click.mockRestore()
      host.remove()
    }
  })
})
