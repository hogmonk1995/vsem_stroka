import { EventBus, ScreenCoordinator, parseKeypress, type KeypressEvent } from '@vsemstroka/core'
import { describe, expect, it } from 'vitest'
import { CompletionRegistry, createCommandSource, createHotwordSource } from '../completion/Completion.js'
import { editorText } from '../editor/editor.js'
import { History } from '../history/History.js'
import { ReadlineSession, keyToAction } from './ReadlineSession.js'

const key = (seq: string): KeypressEvent => parseKeypress(seq)!

function setup() {
  const writes: string[] = []
  const coordinator = new ScreenCoordinator({
    stdout: { write: (s) => writes.push(s) },
    columns: 40,
    rows: 10,
  })
  const bus = new EventBus()
  const completion = new CompletionRegistry()
  completion.register(createCommandSource(['add', 'list', 'done']))
  completion.register(createHotwordSource('hotwords', ['购物'], 100))
  const history = new History()
  const session = new ReadlineSession(coordinator, bus, { completion, history, prompt: '❯ ' })
  const send = (...sequences: string[]) => {
    for (const seq of sequences) bus.keypress(key(seq))
  }
  return { writes, coordinator, bus, completion, history, session, send }
}

describe('keyToAction', () => {
  it('maps P0 editing keys', () => {
    expect(keyToAction(key('\x17'))).toEqual({ type: 'deleteWordLeft' })
    expect(keyToAction(key('\x0b'))).toEqual({ type: 'deleteToEnd' })
    expect(keyToAction(key('\x15'))).toEqual({ type: 'deleteToStart' })
    expect(keyToAction(key('\x1b[1;5C'))).toEqual({ type: 'moveWordRight' })
    expect(keyToAction(key('\x1b[1;3D'))).toEqual({ type: 'moveWordLeft' })
    expect(keyToAction(key('\x1b[3~'))).toEqual({ type: 'delete' })
    expect(keyToAction(key('z'))).toEqual({ type: 'insert', text: 'z' })
    expect(keyToAction(key('\x1a'))).toBeNull()
  })
})

describe('ReadlineSession', () => {
  it('edits, accepts ghost suggestion and submits through history', async () => {
    const { session, history, coordinator, send } = setup()
    send('购', '\x1b[C', ' ', 'a', 'd', 'd', '\r')
    expect(await session.readline()).toBe('购物 add')
    expect(history.all()).toEqual(['购物 add'])
    expect(coordinator.snapshot()).toContain('❯ 购物 add')
  })

  it('renders ghost suggestion inline before adoption', async () => {
    const { session, coordinator, send } = setup()
    send('购')
    const line = session.readline()
    await Promise.resolve()
    expect(coordinator.snapshot()).toContain('购物')
    send('\x1b')
    expect(await line).toBeNull()
  })

  it('navigates history and loops tab candidates + double-tab expansion', async () => {
    const { session, completion, history, send } = setup()
    history.add('list')
    history.add('add item')
    await history.load()
    completion.register(createCommandSource(['apple', 'april']))

    send('\x1b[A', '\x1b[A', '\x1b[B', '\x15', 'a', 'p', '\t', '\t', '\r')
    expect(await session.readline()).toBe('ap')
    expect(history.all()).toEqual(['list', 'add item', 'ap'])
  })

  it('tracks history cursor with previous/next', () => {
    const history = new History()
    history.add('list')
    history.add('add item')
    expect(history.previous()).toBe('add item')
    expect(history.previous()).toBe('list')
    expect(history.next()).toBe('add item')
    expect(history.next()).toBe('')
  })
})
