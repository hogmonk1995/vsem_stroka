import { queuePostFlushCb } from '@vue/runtime-core'
import type { Cell } from '../buffer/cell.js'
import { mergeStyles, type Style } from '../buffer/style.js'
import { layout } from '../layout/layout.js'
import { paint } from '../layout/paint.js'
import type { BoxProps, LayoutNode } from '../layout/BoxTree.js'

export interface TuiBoxNode {
  type: 'box'
  tag: string
  props: BoxProps & Record<string, unknown>
  children: TuiNode[]
  parent: TuiBoxNode | null
}

export interface TuiTextNode {
  type: 'text'
  text: string
  parent: TuiBoxNode | null
}

export interface TuiCommentNode {
  type: 'comment'
  text: string
  parent: TuiBoxNode | null
}

export type TuiNode = TuiBoxNode | TuiTextNode | TuiCommentNode

export type FrameHandler = (lines: Cell[][]) => void

const STYLE_FLAGS = ['bold', 'dim', 'italic', 'underline', 'inverse', 'strikethrough'] as const

function applyProp(el: TuiBoxNode, key: string, value: unknown): void {
  if (key.startsWith('on') || key === 'key' || key === 'ref') return
  if (key === 'style' && value && typeof value === 'object') {
    el.props.style = mergeStyles(el.props.style ?? {}, value as Style)
    return
  }
  if (key === 'color' || key === 'fg') {
    el.props.style = { ...(el.props.style ?? {}), fg: value as Style['fg'] }
    return
  }
  if (key === 'bg' || key === 'background') {
    el.props.style = { ...(el.props.style ?? {}), bg: value as Style['bg'] }
    return
  }
  if ((STYLE_FLAGS as readonly string[]).includes(key)) {
    el.props.style = { ...(el.props.style ?? {}), [key]: Boolean(value) }
    return
  }
  ;(el.props as Record<string, unknown>)[key] = value
}

function removeFromParent(node: TuiNode): void {
  const parent = node.parent
  if (!parent) return
  const index = parent.children.indexOf(node)
  if (index >= 0) parent.children.splice(index, 1)
  node.parent = null
}

/** Creates Vue nodeOps bound to a frame handler; schedules one layout pass per Vue flush. */
export function createTuiNodeOps(
  onFrame: FrameHandler,
  getColumns: () => number,
): {
  nodeOps: Record<string, (...args: any[]) => any>
  root: TuiBoxNode
  flushSync(): void
} {
  const root: TuiBoxNode = {
    type: 'box',
    tag: 'root',
    props: {},
    children: [],
    parent: null,
  }
  let scheduled = false

  const flushSync = (): void => {
    scheduled = false
    const tree = toLayoutNode(root) ?? { kind: 'box' as const, props: {}, children: [] }
    const result = layout(tree, getColumns())
    onFrame(paint(result.root, getColumns(), result.height))
  }
  const requestFlush = (): void => {
    if (scheduled) return
    scheduled = true
    queuePostFlushCb(flushSync)
  }

  const nodeOps: Record<string, (...args: any[]) => any> = {
    insert(child: TuiNode, parent: TuiNode, anchor: TuiNode | null): void {
      if (child.type !== 'comment') removeFromParent(child)
      if (parent.type !== 'box') return
      child.parent = parent
      const index = anchor ? parent.children.indexOf(anchor) : -1
      if (index >= 0) parent.children.splice(index, 0, child)
      else parent.children.push(child)
      requestFlush()
    },
    remove(child: TuiNode): void {
      removeFromParent(child)
      requestFlush()
    },
    patchProp(el: TuiNode, key: string, _prev: unknown, next: unknown): void {
      if (el.type === 'box') applyProp(el, key, next)
      requestFlush()
    },
    setText(node: TuiNode, text: string): void {
      if (node.type === 'text') node.text = text
      requestFlush()
    },
    setElementText(el: TuiNode, text: string): void {
      if (el.type !== 'box') return
      for (const child of [...el.children]) removeFromParent(child)
      if (text) {
        const textNode: TuiTextNode = { type: 'text', text, parent: el }
        el.children.push(textNode)
      }
      requestFlush()
    },
    parentNode(node: TuiNode): TuiNode | null {
      return node.parent
    },
    nextSibling(node: TuiNode): TuiNode | null {
      const parent = node.parent
      if (!parent) return null
      const index = parent.children.indexOf(node)
      return index >= 0 ? (parent.children[index + 1] ?? null) : null
    },
    createElement(tag: string): TuiBoxNode {
      return { type: 'box', tag, props: {}, children: [], parent: null }
    },
    createText(text: string): TuiTextNode {
      return { type: 'text', text, parent: null }
    },
    createComment(text: string): TuiCommentNode {
      return { type: 'comment', text, parent: null }
    },
  }

  return { nodeOps, root, flushSync }
}

export function toLayoutNode(node: TuiNode): LayoutNode | null {
  if (node.type === 'comment') return null
  if (node.type === 'text') return { kind: 'text', text: node.text, style: {} }
  if (node.tag === 'text') {
    const text = node.children
      .filter((child): child is TuiTextNode => child.type === 'text')
      .map((child) => child.text)
      .join('')
    return { kind: 'text', text, style: node.props.style ?? {} }
  }
  const children: LayoutNode[] = []
  for (const child of node.children) {
    const converted = toLayoutNode(child)
    if (converted) children.push(converted)
  }
  return { kind: 'box', props: node.props, children }
}
