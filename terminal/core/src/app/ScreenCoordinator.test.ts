import { describe, expect, it } from 'vitest'
import { emptyCell } from '../buffer/cell.js'
import { ScreenCoordinator } from './ScreenCoordinator.js'

function makeLines(texts: string[], width = 10) {
  return texts.map((text) => {
    const cells = Array.from({ length: width }, () => emptyCell())
    for (let i = 0; i < Math.min(text.length, width); i++) {
      cells[i] = { char: text[i]!, width: 1, style: {} }
    }
    return cells
  })
}

describe('ScreenCoordinator', () => {
  it('enforces single line ownership and relays diff-only output', () => {
    const writes: string[] = []
    const coordinator = new ScreenCoordinator({
      stdout: { write: (s) => writes.push(s) },
      columns: 10,
      rows: 3,
      colorLevel: 3,
    })
    const owner = coordinator.acquireLineOwner()
    expect(owner).not.toBeNull()
    expect(coordinator.acquireLineOwner()).toBeNull()

    owner!.setLines(makeLines(['> ab']))
    expect(coordinator.snapshot()).toContain('> ab')
    expect(coordinator.inputStartRow).toBe(0)
    expect(writes.at(-1)).toContain('\x1b[1;1H')

    writes.length = 0
    owner!.setLines(makeLines(['> abc']))
    expect(writes.at(-1)).toContain('c')
    expect(writes.at(-1)?.length).toBeLessThan(20)

    owner!.release()
    expect(coordinator.acquireLineOwner()).not.toBeNull()
  })

  it('keeps committed blocks immutable while input line updates', () => {
    const writes: string[] = []
    const coordinator = new ScreenCoordinator({
      stdout: { write: (s) => writes.push(s) },
      columns: 12,
      rows: 5,
    })
    coordinator.appendText('header')
    expect(coordinator.committedLineCount).toBe(1)
    const owner = coordinator.acquireLineOwner()!
    owner.setLines(makeLines(['> x'], 12))
    expect(coordinator.inputStartRow).toBe(1)
    expect(coordinator.snapshot()).toBe('header\n> x')
    writes.length = 0
    owner.setLines(makeLines(['> xy'], 12))
    expect(writes.at(-1)).not.toContain('header')
    expect(coordinator.snapshot()).toBe('header\n> xy')
  })

  it('scrolls up without rewriting unchanged committed rows', () => {
    const writes: string[] = []
    const coordinator = new ScreenCoordinator({
      stdout: { write: (s) => writes.push(s) },
      columns: 10,
      rows: 3,
    })
    coordinator.appendText('one\ntwo')
    const owner = coordinator.acquireLineOwner()!
    owner.setLines(makeLines(['> a']))
    writes.length = 0
    coordinator.appendText('three')
    expect(writes.at(-1)).toContain('\r\n')
    expect(coordinator.snapshot()).toBe('two\nthree\n> a')
  })

  it('caps committed lines with a ring buffer (maxCommittedLines)', () => {
    const writes: string[] = []
    const coordinator = new ScreenCoordinator({
      stdout: { write: (s) => writes.push(s) },
      columns: 10,
      rows: 3,
      maxCommittedLines: 5,
    })
    for (let i = 0; i < 20; i++) coordinator.appendText(`line-${i}`)
    // Only the newest 5 committed lines survive; the visible tail is correct.
    expect(coordinator.committedLineCount).toBe(5)
    expect(coordinator.snapshot()).toContain('line-19')
    expect(coordinator.snapshot()).not.toContain('line-10')
  })

  it('coalesceFlush absorbs redundant flushes within one microtask', async () => {
    const writes: string[] = []
    const coordinator = new ScreenCoordinator({
      stdout: { write: (s) => writes.push(s) },
      columns: 10,
      rows: 3,
      coalesceFlush: true,
    })
    coordinator.appendText('a')
    const first = writes.length
    coordinator.appendText('b') // same microtask batch -> no extra write
    expect(writes.length).toBe(first)
    await Promise.resolve()
    coordinator.appendText('c') // new batch -> writes again
    expect(writes.length).toBeGreaterThan(first)
  })

  it('renders ANSI escape sequences in user text as inert glyphs, not control actions', () => {
    const writes: string[] = []
    const coordinator = new ScreenCoordinator({
      stdout: { write: (s) => writes.push(s) },
      columns: 20,
      rows: 3,
      colorLevel: 3,
    })
    // Classic injection payloads: clear screen, cursor home, and SGR recolor.
    coordinator.appendText('\x1b[2J\x1b[H\x1b[31mEVIL')
    const screen = coordinator.snapshot()
    // No injection happened: the payload is neutralized (ESC stripped), the
    // visible text remains, and nothing was cleared.
    expect(screen).toContain('EVIL')
    expect(screen).toContain('[2J[H[31m')
    for (const frame of writes) {
      // Frame may legitimately contain the writer's OWN control sequences,
      // but a user ESC byte followed by the payload digits can never appear
      // as one run: the ESC from the text is dropped, so `\x1b[31mEVIL` as a
      // single emitted sequence is impossible.
      expect(frame.includes('\x1b[31mEVIL')).toBe(false)
    }
  })
})
