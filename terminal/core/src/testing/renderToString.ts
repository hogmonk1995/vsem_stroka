import { h, type Component } from '@vue/runtime-core'
import { CellBuffer } from '../buffer/CellBuffer.js'
import type { Cell } from '../buffer/cell.js'
import { createTuiRenderer } from '../renderer/index.js'

export interface TestRenderOptions {
  columns?: number
  props?: Record<string, unknown>
}

function renderCells(component: Component, options: TestRenderOptions = {}): Cell[][] {
  const columns = options.columns ?? 80
  let frame: Cell[][] = []
  const tui = createTuiRenderer({
    onFrame: (lines) => {
      frame = lines
    },
    getColumns: () => columns,
  })
  const wrapper: Component = options.props
    ? () => h(component, options.props)
    : component
  tui.mount(wrapper)
  tui.flushSync()
  return frame
}

/** Offline render of a Vue component tree into plain text (no terminal needed). */
export function renderToString(component: Component, options: TestRenderOptions = {}): string {
  const columns = options.columns ?? 80
  const lines = renderCells(component, options)
  return CellBuffer.fromLines(lines, columns, lines.length).toText()
}

/** Plain-text lines (one entry per rendered row, trailing spaces trimmed). */
export function renderToLines(component: Component, options: TestRenderOptions = {}): string[] {
  return renderToString(component, options).split('\n')
}

/** Render into styled cells for assertions on colors and borders. */
export function renderToCells(component: Component, options: TestRenderOptions = {}): Cell[][] {
  return renderCells(component, options)
}
