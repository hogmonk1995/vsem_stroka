import { describe, expect, it, vi } from 'vitest'
import { EventBus } from './bus.js'
import { KeyParser, parseKeypress } from './parser.js'

describe('KeyParser', () => {
  it('parses arrows, home/end and delete', () => {
    expect(parseKeypress('\x1b[A')?.key).toBe('up')
    expect(parseKeypress('\x1b[B')?.key).toBe('down')
    expect(parseKeypress('\x1b[C')?.key).toBe('right')
    expect(parseKeypress('\x1b[D')?.key).toBe('left')
    expect(parseKeypress('\x1b[H')?.key).toBe('home')
    expect(parseKeypress('\x1b[F')?.key).toBe('end')
    expect(parseKeypress('\x1b[3~')?.key).toBe('delete')
    expect(parseKeypress('\x1bOA')?.key).toBe('up')
  })

  it('parses modifier combinations consistently', () => {
    expect(parseKeypress('\x1b[1;5C')).toMatchObject({
      key: 'right',
      modifiers: { ctrl: true, alt: false, shift: false },
    })
    expect(parseKeypress('\x1b[1;3D')).toMatchObject({
      key: 'left',
      modifiers: { ctrl: false, alt: true, shift: false },
    })
    expect(parseKeypress('\x1b[1;2A')?.modifiers.shift).toBe(true)
    expect(parseKeypress('\x17')).toMatchObject({ key: 'w', modifiers: { ctrl: true } })
    expect(parseKeypress('\x0b')).toMatchObject({ key: 'k', modifiers: { ctrl: true } })
    expect(parseKeypress('\x1ba')).toMatchObject({ key: 'a', modifiers: { alt: true }, char: 'a' })
  })

  it('handles UTF-8 split across chunks', () => {
    const parser = new KeyParser(1000)
    const bytes = Buffer.from('中', 'utf8')
    const events = [
      ...parser.feed(bytes.subarray(0, 1)),
      ...parser.feed(bytes.subarray(1, 3)),
    ]
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ key: '中', char: '中' })
    parser.dispose()
  })

  it('resolves lone ESC after the disambiguation window', () => {
    vi.useFakeTimers()
    try {
      const parser = new KeyParser(40)
      expect(parser.feed('\x1b')).toHaveLength(0)
      vi.advanceTimersByTime(45)
      expect(parser.drainEvents()[0]?.key).toBe('esc')
      parser.dispose()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('EventBus', () => {
  it('delivers queued and awaited events in order', async () => {
    const bus = new EventBus()
    bus.emit({ type: 'custom', name: 'first' })
    const pending = bus.next()
    bus.emit({ type: 'custom', name: 'second' })
    expect((await pending)?.type).toBe('custom')
    expect(bus.tryNext()).toMatchObject({ name: 'second' })
    expect(bus.tryNext()).toBeNull()
  })

  it('returns null on timeout', async () => {
    const bus = new EventBus()
    expect(await bus.next(5)).toBeNull()
  })

  it('publish fans out to subscribers without touching the command queue', async () => {
    const bus = new EventBus()
    const seen: string[] = []
    const off = bus.subscribe('ws-message', (event) => seen.push(String((event as { payload: unknown }).payload)))
    bus.subscribe('ws-message', () => seen.push('second-listener'))
    // An active command consumer would otherwise swallow these events.
    const consumer = bus.next()
    bus.publish('ws-message', 'hello')
    bus.publish('ws-message', 'world')
    expect(seen).toEqual(['hello', 'second-listener', 'world', 'second-listener'])
    expect(bus.pending).toBe(0)
    // The command consumer is still waiting — publish never resolved it.
    await new Promise((r) => setTimeout(r, 5))
    off()
    bus.publish('ws-message', 'again')
    expect(seen).not.toContain('again')
    bus.emit({ type: 'custom', name: 'command' })
    expect(((await consumer) as { name?: string }).name).toBe('command')
  })

  it('subscribeAll receives every published event and subscriber errors are isolated', () => {
    const bus = new EventBus()
    const seen: string[] = []
    const consoleError = console.error
    console.error = () => {}
    try {
      bus.subscribeAll((event) => seen.push((event as { name: string }).name))
      bus.subscribe('boom', () => { throw new Error('listener broken') })
      bus.subscribe('boom', () => seen.push('after-broken'))
      bus.publish('boom')
      bus.publish('other')
      expect(seen).toEqual(['boom', 'after-broken', 'other'])
    } finally {
      console.error = consoleError
    }
  })
})
