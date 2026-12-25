import { CellBuffer } from '../buffer/CellBuffer.js'
import { charWidth, emptyCell, type Cell } from '../buffer/cell.js'
import { mergeStyles, stylesEqual, type Style } from '../buffer/style.js'
import { BORDER_CHARS } from './layout.js'
import type { PositionedNode } from './BoxTree.js'

/** Paint a positioned layout tree into terminal cell rows. */
export function paint(root: PositionedNode, columns: number, rows?: number): Cell[][] {
  const height = rows ?? root.rect.y + root.rect.height
  const buf = new CellBuffer(columns, Math.max(1, height))
  paintNode(root, buf, {})
  return buf.getLines()
}

function paintNode(node: PositionedNode, buf: CellBuffer, inherited: Style): void {
  const style = mergeStyles(inherited, node.style)
  const { x, y, width, height } = node.rect

  if (node.kind === 'box') {
    if (!stylesEqual(style, {})) {
      for (let row = y; row < y + height; row++) {
        for (let col = x; col < x + width; col++) {
          if (buf.get(col, row)?.style.bg !== undefined || style.bg === undefined) continue
          buf.setCell(col, row, emptyCell(style))
        }
      }
    }
    const border = node.props?.border
    if (border && border !== 'none' && width >= 2 && height >= 2) {
      const chars = BORDER_CHARS[border]
      const bs = mergeStyles(style, node.props?.borderStyle ?? {})
      buf.set(x, y, chars.tl, bs)
      buf.set(x + width - 1, y, chars.tr, bs)
      buf.set(x, y + height - 1, chars.bl, bs)
      buf.set(x + width - 1, y + height - 1, chars.br, bs)
      for (let col = x + 1; col < x + width - 1; col++) {
        buf.set(col, y, chars.h, bs)
        buf.set(col, y + height - 1, chars.h, bs)
      }
      for (let row = y + 1; row < y + height - 1; row++) {
        buf.set(x, row, chars.v, bs)
        buf.set(x + width - 1, row, chars.v, bs)
      }
      if (node.props?.label) {
        buf.writeText(x + 2, y, ` ${node.props.label} `, bs)
      }
    }
    for (const child of node.children) paintNode(child, buf, style)
    return
  }

  const lines = node.lines ?? []
  for (let row = 0; row < lines.length; row++) {
    const ty = y + row
    if (ty < 0 || ty >= buf.height) continue
    const line = lines[row] ?? ''
    let col = x
    for (const ch of line) {
      const w = charWidth(ch.codePointAt(0) ?? 0)
      if (col + w > x + width || col + w > buf.width) break
      if (w === 2) buf.set(col, ty, ch, style)
      else if (w === 1) buf.set(col, ty, ch, style)
      col += w
    }
  }
}
