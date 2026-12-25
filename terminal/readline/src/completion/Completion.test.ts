import { describe, expect, it } from 'vitest'
import { createEditorState, editorText } from '../editor/editor.js'
import {
  CompletionRegistry,
  TabCompleter,
  createCommandSource,
  createHotwordSource,
} from './Completion.js'

function makeRegistry() {
  const registry = new CompletionRegistry()
  registry.register(createCommandSource(['add', 'done', 'list', 'delete'], 50))
  registry.register(createHotwordSource('hotwords', ['购物清单', '工作'], 100))
  return registry
}

describe('CompletionRegistry', () => {
  it('prioritizes hotwords and computes ghost suggestion', () => {
    const registry = makeRegistry()
    expect(registry.ghost('购', 1)?.label).toBe('购物清单')
    expect(registry.ghost('购', 1)?.insert).toBe('物清单')
    expect(registry.ghost('a', 1)?.label).toBe('add')
    expect(registry.ghost('add', 3)).toBeNull()
    expect(registry.ghost('ad', 2)?.insert).toBe('d')
    // Ghost only at end of line
    expect(registry.ghost('a d', 1)).toBeNull()
  })

  it('registers/unregisters sources dynamically', () => {
    const registry = makeRegistry()
    registry.unregister('hotwords')
    expect(registry.ghost('购', 1)).toBeNull()
  })

  it('hotword source supports requirePrevToken for second-word suggestions', () => {
    const registry = new CompletionRegistry()
    registry.register(createCommandSource(['add', 'list'], 50))
    registry.register(createHotwordSource('hotwords', ['购物', '工作'], 100, { requirePrevToken: true }))
    // First word: hotwords suppressed, command suggested instead.
    expect(registry.ghost('', 0)?.label).toBe('add')
    expect(registry.ghost('a', 1)?.label).toBe('add')
    expect(registry.ghost('add', 3)).toBeNull()
    // After a complete first word: hotword suggested.
    expect(registry.ghost('add ', 4)?.label).toBe('购物')
    expect(registry.ghost('add 购', 5)?.label).toBe('购物')
  })
})

describe('TabCompleter', () => {
  it('cycles candidates and restores original input on Esc', () => {
    const registry = makeRegistry()
    const completer = new TabCompleter()
    const initial = createEditorState('a')
    const first = completer.handleTab(initial, registry, { now: 1000 })
    expect(editorText(first.state)).toBe('add')
    const second = completer.handleTab(first.state, registry, { now: 2000 })
    expect(editorText(second.state)).toBe('add') // only 'add' matches 'a'
    expect(editorText(completer.cancel(second.state)!)).toBe('a')
  })

  it('cycles multiple candidates and expands on double tab', () => {
    const registry = new CompletionRegistry()
    registry.register(createCommandSource(['add', 'archive', 'alias']))
    const completer = new TabCompleter()
    const state = createEditorState('a')
    const r1 = completer.handleTab(state, registry, { now: 1000 })
    expect(editorText(r1.state)).toBe('add')
    const r2 = completer.handleTab(r1.state, registry, { now: 2000 })
    expect(editorText(r2.state)).toBe('archive')
    const r3 = completer.handleTab(r2.state, registry, { now: 2100, doubleTabMs: 400 })
    expect(r3.expanded).toBe(true)
    expect(r3.candidates.map((c) => c.label)).toEqual(['add', 'archive', 'alias'])
    expect(editorText(r3.state)).toBe('a')
  })
})
