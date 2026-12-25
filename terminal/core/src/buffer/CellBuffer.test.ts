import { describe, expect, it } from 'vitest'
import { CellBuffer } from './CellBuffer.js'
import { renderCellDiffs } from './ansi.js'
import { stringWidth } from './cell.js'
import { styleDiffAnsi } from './style.js'

describe('CellBuffer', () => {
  it('handles CJK wide characters as two cells', () => {
    expect(stringWidth('中文')).toBe(4)
    const buf = new CellBuffer(10, 1)
    buf.writeText(0, 0, '中A', { fg: 2 })
    expect(buf.get(0, 0)?.char).toBe('中')
    expect(buf.get(0, 0)?.width).toBe(2)
    expect(buf.get(1, 0)?.width).toBe(0)
    expect(buf.get(2, 0)?.char).toBe('A')
    expect(buf.toText()).toBe('中A')
  })

  it('produces cell-level diffs only for changed cells', () => {
    const a = new CellBuffer(5, 2)
    a.writeText(0, 0, 'hello')
    a.writeText(0, 1, 'world')
    const b = a.clone()
    b.set(2, 0, 'L')
    const diffs = a.diff(b)
    expect(diffs).toHaveLength(1)
    expect(diffs[0]).toMatchObject({ x: 2, y: 0, cell: { char: 'L' } })
  })

  it('redraws the tail cell when a wide char becomes narrow', () => {
    const a = new CellBuffer(4, 1)
    a.writeText(0, 0, '中')
    const b = new CellBuffer(4, 1)
    b.writeText(0, 0, 'AB')
    const diffs = a.diff(b)
    expect(diffs.map((d) => d.x)).toEqual([0, 1])
  })

  it('shifts rows up for terminal scrolling', () => {
    const buf = new CellBuffer(5, 3)
    buf.writeText(0, 0, 'one')
    buf.writeText(0, 1, 'two')
    buf.writeText(0, 2, 'three')
    buf.shiftUp(1)
    expect(buf.toText()).toBe('two\nthree')
  })

  it('emits minimal SGR and cursor positioning', () => {
    const a = new CellBuffer(4, 1)
    a.writeText(0, 0, 'abcd')
    const b = a.clone()
    b.set(1, 0, 'B', { fg: '#ff0000', bold: true })
    const ansi = renderCellDiffs(a.diff(b), 3)
    expect(ansi).toContain('\x1b[1;2H')
    expect(ansi).toContain('38;2;255;0;0')
    expect(ansi).toContain('\x1b[1;38;2;255;0;0m')
    expect(ansi).toContain('\x1b[0m')
    expect(ansi).not.toContain('abcd')
  })

  it('degrades truecolor to 256 and 16 colors', () => {
    const style = { fg: '#ff0000' as const }
    expect(styleDiffAnsi({}, style, 3)).toBe('\x1b[38;2;255;0;0m')
    expect(styleDiffAnsi({}, style, 2)).toMatch(/^\x1b\[38;5;\d+m$/)
    expect(styleDiffAnsi({}, style, 1)).toBe('\x1b[91m')
    expect(styleDiffAnsi({ fg: 2, bold: true }, {}, 3)).toContain('39')
  })
})
