import { h } from '@vue/runtime-core'
import { describe, expect, it } from 'vitest'
import { Box, Text } from '../renderer/index.js'
import { renderToCells, renderToString } from './renderToString.js'

const BorderedCard = () =>
  h(Box, { border: 'round', padding: 1, width: 20 }, {
    default: () => [
      h(Text, { bold: true }, { default: () => 'VsemStroka' }),
      h(Text, null, { default: () => '中文终端' }),
    ],
  })

describe('testing renderer', () => {
  it('renders a bordered component tree to a plain text snapshot', () => {
    const snapshot = renderToString(BorderedCard, { columns: 24 })
    expect(snapshot).toBe(
      [
        '╭──────────────────╮',
        '│                  │',
        '│ VsemStroka       │',
        '│ 中文终端         │',
        '│                  │',
        '╰──────────────────╯',
      ].join('\n'),
    )
  })

  it('supports row direction, gap and all border styles', () => {
    const Row = () =>
      h(Box, { direction: 'row', gap: 1 }, {
        default: () => [
          h(Box, { border: 'single', width: 8, height: 3 }, {
            default: () => h(Text, null, { default: () => 'A' }),
          }),
          h(Box, { border: 'double', width: 8, height: 3 }, {
            default: () => h(Text, null, { default: () => 'B' }),
          }),
        ],
      })
    const lines = renderToString(Row, { columns: 30 }).split('\n')
    expect(lines[0]?.startsWith('┌──────┐ ╔══════╗')).toBe(true)
    expect(lines[1]).toContain('│A     │ ║B     ║')
  })

  it('carries style metadata into cells', () => {
    const cells = renderToCells(
      () => h(Text, { fg: '#00ff00', bold: true }, { default: () => 'hi' }),
      { columns: 10 },
    )
    expect(cells[0]?.[0]).toMatchObject({ char: 'h', style: { fg: '#00ff00', bold: true } })
  })

  it('wraps text by visual width including wide characters', () => {
    const snapshot = renderToString(
      () => h(Text, null, { default: () => '中文中文中文' }),
      { columns: 4 },
    )
    expect(snapshot).toBe('中文\n中文\n中文')
  })
})
