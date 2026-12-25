import { describe, expect, it } from 'vitest'
import { applyAction, applyActions, createEditorState, editorText } from './editor.js'

describe('editor core (pure)', () => {
  it('inserts and moves cursor by character (CJK safe)', () => {
    let state = createEditorState()
    state = applyAction(state, { type: 'insert', text: '中a文' })
    expect(editorText(state)).toBe('中a文')
    expect(state.cursor).toBe(3)
    state = applyAction(state, { type: 'moveLeft' })
    expect(state.cursor).toBe(2)
    state = applyAction(state, { type: 'insert', text: 'B' })
    expect(editorText(state)).toBe('中aB文')
  })

  it('supports home/end and bash-style word jumps', () => {
    let state = createEditorState('foo bar baz')
    state = applyActions(state, [{ type: 'home' }, { type: 'moveWordRight' }])
    expect(state.cursor).toBe(4)
    state = applyAction(state, { type: 'moveWordRight' })
    expect(state.cursor).toBe(8)
    state = applyAction(state, { type: 'moveWordLeft' })
    expect(state.cursor).toBe(4)
    state = applyActions(state, [{ type: 'end' }, { type: 'moveWordLeft' }])
    expect(state.cursor).toBe(8)
  })

  it('supports backspace, delete and word deletes with kill ring', () => {
    const deleted = applyActions(createEditorState('hello world'), [
      { type: 'home' },
      { type: 'delete' },
    ])
    expect(editorText(deleted)).toBe('ello world')

    let state = applyActions(createEditorState('hello world'), [{ type: 'home' }, { type: 'deleteWordRight' }])
    expect(editorText(state)).toBe('world')
    expect(state.killRing[0]).toBe('hello ')

    state = applyAction(createEditorState('hello world'), { type: 'deleteWordLeft' })
    expect(editorText(state)).toBe('hello ')
    expect(state.killRing[0]).toBe('world')

    state = applyActions(createEditorState('hello world'), [{ type: 'end' }, { type: 'deleteToStart' }])
    expect(editorText(state)).toBe('')
    expect(state.killRing[0]).toBe('hello world')

    state = applyActions(createEditorState('hello world'), [{ type: 'home' }, { type: 'moveWordRight' }, { type: 'deleteToEnd' }])
    expect(editorText(state)).toBe('hello ')
    expect(state.killRing[0]).toBe('world')

    state = applyAction(createEditorState('中a'), { type: 'backspace' })
    expect(editorText(state)).toBe('中')
  })

  it('handles word jumps across CJK runs', () => {
    const state = applyActions(createEditorState('中文 hello'), [{ type: 'home' }, { type: 'moveWordRight' }])
    expect(state.cursor).toBe(3)
  })
})
