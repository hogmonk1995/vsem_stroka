import {
  createRenderer,
  defineComponent,
  h,
  type Component,
  type Renderer,
  type RendererOptions,
} from '@vue/runtime-core'
import { createTuiNodeOps, type FrameHandler, type TuiBoxNode, type TuiNode } from './nodeOps.js'

export { createTuiNodeOps, toLayoutNode } from './nodeOps.js'
export type { TuiBoxNode, TuiNode, TuiTextNode, TuiCommentNode, FrameHandler } from './nodeOps.js'

/** Vue component for a terminal container (direction, gap, padding, border, size). */
export const Box = defineComponent({
  name: 'Box',
  setup(_props, { attrs, slots }) {
    return () => h('box', attrs, slots.default?.())
  },
})

/** Vue component for terminal text (supports style/color/bg shortcuts). */
export const Text = defineComponent({
  name: 'Text',
  setup(_props, { attrs, slots }) {
    return () => h('text', attrs, slots.default?.())
  },
})

export type { Component } from '@vue/runtime-core'
export type TuiVueApp = ReturnType<Renderer<TuiBoxNode>['createApp']>

export interface TuiRendererOptions {
  onFrame: FrameHandler
  getColumns: () => number
}

export interface TuiRenderer {
  renderer: Renderer<TuiBoxNode>
  root: TuiBoxNode
  flushSync(): void
  mount(component: Component, configure?: (app: TuiVueApp) => void): void
  unmount(): void
}

export function createTuiRenderer(options: TuiRendererOptions): TuiRenderer {
  const { nodeOps, root, flushSync } = createTuiNodeOps(options.onFrame, options.getColumns)
  const renderer = createRenderer<TuiNode, TuiBoxNode>(
    nodeOps as unknown as RendererOptions<TuiNode, TuiBoxNode>,
  )
  let mountedApp: ReturnType<typeof renderer.createApp> | null = null

  return {
    renderer,
    root,
    flushSync,
    mount(component: Component, configure?: (app: ReturnType<typeof renderer.createApp>) => void): void {
      mountedApp?.unmount()
      mountedApp = renderer.createApp(component)
      configure?.(mountedApp)
      mountedApp.mount(root)
      flushSync()
    },
    unmount(): void {
      mountedApp?.unmount()
      mountedApp = null
      root.children.length = 0
      flushSync()
    },
  }
}
