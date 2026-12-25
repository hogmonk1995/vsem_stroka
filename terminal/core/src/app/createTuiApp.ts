import type { Component } from '@vue/runtime-core'
import { EventBus, type TuiEvent } from '../events/bus.js'
import { attachInput, terminalSize } from '../events/input.js'
import type { KeypressEvent } from '../events/parser.js'
import { createTuiRenderer } from '../renderer/index.js'
import { ScreenCoordinator, type LineOwnership } from './ScreenCoordinator.js'
import type { ColorLevel } from '../buffer/style.js'

export interface TuiAppOptions {
  root?: Component
  stdout?: NodeJS.WriteStream
  stdin?: NodeJS.ReadStream
  columns?: number
  rows?: number
  colorLevel?: ColorLevel
  attachStdin?: boolean
}

export interface TuiApp {
  readonly coordinator: ScreenCoordinator
  readonly bus: EventBus
  readonly renderer: ReturnType<typeof createTuiRenderer>
  mount(component?: Component): void
  setRoot(component: Component): void
  unmount(): void
  acquireLineOwner(id?: symbol): LineOwnership | null
  nextEvent(timeoutMs?: number): Promise<TuiEvent | null>
}

/** Bootstrap: Vue renderer ↔ ScreenCoordinator ↔ EventBus ↔ raw stdin. */
export function createTuiApp(options: TuiAppOptions = {}): TuiApp {
  const stdout = options.stdout ?? process.stdout
  const stdin = options.stdin ?? process.stdin
  const size = terminalSize(stdout)
  const coordinator = new ScreenCoordinator({
    stdout,
    columns: options.columns ?? size.columns,
    rows: options.rows ?? size.rows,
    colorLevel: options.colorLevel,
  })
  const bus = new EventBus()
  const renderer = createTuiRenderer({
    onFrame: (lines) => coordinator.setActiveBlock(lines),
    getColumns: () => coordinator.columns,
  })
  let inputAttachment: ReturnType<typeof attachInput> | null = null
  let mounted = false

  const app: TuiApp = {
    coordinator,
    bus,
    renderer,
    mount(component?: Component): void {
      if (mounted) return
      mounted = true
      if (options.attachStdin !== false) {
        inputAttachment = attachInput(bus, {
          stdin,
          stdout,
          onResize: ({ columns, rows }) => coordinator.resize(columns, rows),
        })
      }
      const root = component ?? options.root
      if (root) renderer.mount(root)
      coordinator.flush()
    },
    setRoot(component: Component): void {
      renderer.mount(component)
    },
    unmount(): void {
      renderer.unmount()
      inputAttachment?.dispose()
      inputAttachment = null
      bus.clear()
      coordinator.setCursorVisible(true)
      coordinator.flush()
      mounted = false
    },
    acquireLineOwner(id?: symbol): LineOwnership | null {
      return coordinator.acquireLineOwner(id)
    },
    nextEvent(timeoutMs?: number): Promise<TuiEvent | null> {
      return bus.next(timeoutMs)
    },
  }
  return app
}

export type { KeypressEvent, TuiEvent, LineOwnership }
