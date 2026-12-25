import { stringWidth } from '../buffer/cell.js'
import { mergeStyles, type Style } from '../buffer/style.js'
import type {
  Alignment,
  BoxProps,
  BoxRect,
  LayoutNode,
  LayoutResult,
  Padding,
  PositionedNode,
} from './BoxTree.js'

export const BORDER_CHARS = {
  round: { tl: '╭', tr: '╮', bl: '╰', br: '╯', h: '─', v: '│' },
  single: { tl: '┌', tr: '┐', bl: '└', br: '┘', h: '─', v: '│' },
  double: { tl: '╔', tr: '╗', bl: '╚', br: '╝', h: '═', v: '║' },
} as const

export function normalizePadding(padding: number | Padding | undefined): Required<Padding> {
  if (typeof padding === 'number') {
    const p = Math.max(0, Math.floor(padding))
    return { top: p, right: p, bottom: p, left: p }
  }
  return {
    top: Math.max(0, Math.floor(padding?.top ?? 0)),
    right: Math.max(0, Math.floor(padding?.right ?? 0)),
    bottom: Math.max(0, Math.floor(padding?.bottom ?? 0)),
    left: Math.max(0, Math.floor(padding?.left ?? 0)),
  }
}

export function wrapText(text: string, width: number): string[] {
  if (width <= 0) return ['']
  const result: string[] = []
  for (const paragraph of text.split('\n')) {
    if (paragraph === '') {
      result.push('')
      continue
    }
    let line = ''
    let lineWidth = 0
    for (const ch of paragraph) {
      const w = stringWidth(ch)
      if (lineWidth + w > width && line !== '') {
        result.push(line)
        line = ''
        lineWidth = 0
      }
      line += ch
      lineWidth += w
    }
    result.push(line)
  }
  return result
}

function chrome(props: BoxProps): { pad: Required<Padding>; border: number; hPad: number; vPad: number } {
  const pad = normalizePadding(props.padding)
  const border = props.border && props.border !== 'none' ? 2 : 0
  const half = border / 2
  return {
    pad,
    border,
    hPad: pad.left + pad.right + border,
    vPad: pad.top + pad.bottom + border,
  }
}

interface IntrinsicSize {
  width: number
  height: number
}

/** measure → arrange → paint: pure data layout, no terminal side effects. */
export function layout(node: LayoutNode, availableWidth: number): LayoutResult {
  const width = Math.max(1, Math.floor(availableWidth))
  const intrinsic = measure(node, width, {})
  const rootWidth =
    node.kind === 'box' && node.props.width !== undefined
      ? Math.min(width, Math.max(0, Math.floor(node.props.width)))
      : width
  const rootHeight =
    node.kind === 'box' && node.props.height !== undefined
      ? Math.max(0, Math.floor(node.props.height))
      : intrinsic.height
  const root = arrange(node, { x: 0, y: 0, width: rootWidth, height: Math.max(1, rootHeight) }, {})
  return { root, width, height: root.rect.height }
}

function measure(node: LayoutNode, maxWidth: number, inheritedStyle: Style): IntrinsicSize {
  if (node.kind === 'text') {
    const style = mergeStyles(inheritedStyle, node.style)
    const lines = wrapText(node.text, Math.max(1, maxWidth))
    const width = Math.min(maxWidth, Math.max(...lines.map(stringWidth), 0))
    return { width, height: lines.length }
  }
  const props = node.props
  const { hPad, vPad } = chrome(props)
  const style = mergeStyles(inheritedStyle, props.style ?? {})
  const innerMax = Math.max(0, maxWidth - hPad)
  let width = 0
  let height = 0
  if ((props.direction ?? 'column') === 'column') {
    for (let i = 0; i < node.children.length; i++) {
      const size = measure(node.children[i]!, innerMax, style)
      width = Math.max(width, size.width)
      height += size.height
    }
    height += Math.max(0, node.children.length - 1) * (props.gap ?? 0)
  } else {
    let remaining = innerMax
    for (let i = 0; i < node.children.length; i++) {
      const size = measure(node.children[i]!, remaining, style)
      width += size.width
      height = Math.max(height, size.height)
      remaining = Math.max(0, remaining - size.width - (props.gap ?? 0))
    }
    width += Math.max(0, node.children.length - 1) * (props.gap ?? 0)
  }
  return {
    width: props.width !== undefined ? Math.max(0, Math.floor(props.width)) : Math.min(maxWidth, width + hPad),
    height: props.height !== undefined ? Math.max(0, Math.floor(props.height)) : height + vPad,
  }
}

function arrange(
  node: LayoutNode,
  bounds: BoxRect,
  inheritedStyle: Style,
): PositionedNode {
  if (node.kind === 'text') {
    const style = mergeStyles(inheritedStyle, node.style)
    const lines = wrapText(node.text, Math.max(0, bounds.width))
    return {
      kind: 'text',
      rect: bounds,
      style,
      lines,
      children: [],
    }
  }
  const props = node.props
  const { pad, hPad, vPad } = chrome(props)
  const style = mergeStyles(inheritedStyle, props.style ?? {})
  const borderHalf = (props.border && props.border !== 'none' ? 2 : 0) / 2
  const contentX = bounds.x + pad.left + borderHalf
  const contentY = bounds.y + pad.top + borderHalf
  const contentW = Math.max(0, bounds.width - hPad)
  const contentH = Math.max(0, bounds.height - vPad)

  const positioned: PositionedNode = {
    kind: 'box',
    rect: bounds,
    props,
    style,
    children: [],
  }

  const direction = props.direction ?? 'column'
  const gap = Math.max(0, props.gap ?? 0)
  if (direction === 'column') {
    let y = contentY
    for (const child of node.children) {
      if (y >= contentY + contentH) break
      const size = measure(child, contentW, style)
      const cw = child.kind === 'box' && child.props.width !== undefined
        ? Math.min(contentW, Math.max(0, Math.floor(child.props.width)))
        : Math.min(contentW, size.width)
      const ch = child.kind === 'box' && child.props.height !== undefined
        ? Math.min(contentY + contentH - y, Math.max(0, Math.floor(child.props.height)))
        : Math.min(contentY + contentH - y, size.height)
      if (ch <= 0 || cw <= 0) continue
      const cx = alignOffset(contentX, contentW, cw, props.align)
      positioned.children.push(arrange(child, { x: cx, y, width: cw, height: ch }, style))
      y += ch + gap
    }
  } else {
    let x = contentX
    for (const child of node.children) {
      if (x >= contentX + contentW) break
      const size = measure(child, Math.max(0, contentX + contentW - x), style)
      const cw = child.kind === 'box' && child.props.width !== undefined
        ? Math.min(contentX + contentW - x, Math.max(0, Math.floor(child.props.width)))
        : Math.min(contentX + contentW - x, size.width)
      const ch = child.kind === 'box' && child.props.height !== undefined
        ? Math.min(contentH, Math.max(0, Math.floor(child.props.height)))
        : contentH
      if (cw <= 0 || ch <= 0) continue
      const cy = alignOffset(contentY, contentH, ch, props.align)
      positioned.children.push(arrange(child, { x, y: cy, width: cw, height: ch }, style))
      x += cw + gap
    }
  }
  return positioned
}

function alignOffset(start: number, total: number, size: number, align?: Alignment): number {
  if (align === 'center') return start + Math.floor((total - size) / 2)
  if (align === 'end') return start + total - size
  return start
}
