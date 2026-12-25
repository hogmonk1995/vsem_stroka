import {
  createTuiRenderer,
  type Component,
  type EventBus,
  type KeypressEvent,
  type ScreenCoordinator,
} from '@vsemstroka/core'
import { h, inject, nextTick, type InjectionKey } from '@vue/runtime-core'

export interface PromptContext {
  bus: EventBus
  coordinator: ScreenCoordinator
}

export const PROMPT_CONTEXT: InjectionKey<PromptContext> = Symbol('vsemstroka-prompt')

export function usePromptContext(): PromptContext {
  const ctx = inject(PROMPT_CONTEXT, null)
  if (!ctx) throw new Error('Prompt components must be mounted with runPrompt / PROMPT_CONTEXT')
  return ctx
}

export type CancelReason = 'ctrl-c' | 'esc'

/** Recognizable cancellation error thrown by all prompt components. */
export class PromptCancelled extends Error {
  readonly isCancelled = true as const
  readonly reason: CancelReason

  constructor(reason: CancelReason) {
    super(`Prompt cancelled (${reason})`)
    this.name = 'PromptCancelled'
    this.reason = reason
  }
}

export function isPromptCancelled(error: unknown): error is PromptCancelled {
  return error instanceof PromptCancelled || (typeof error === 'object' && error !== null && 'isCancelled' in error && (error as { isCancelled?: unknown }).isCancelled === true)
}

export type PromptKeyResult<T> =
  | { status: 'pending' }
  | { status: 'submit'; value: T }
  | { status: 'cancel'; reason: CancelReason }

export interface PromptHandle<T> {
  handleKey(event: KeypressEvent): PromptKeyResult<T>
}

export interface RunPromptOptions {
  bus: EventBus
  coordinator: ScreenCoordinator
}

/**
 * Two prompts running concurrently would both `await bus.next()` and split the
 * keystrokes between them. Since prompt ownership is inherently exclusive,
 * track the single active run and fail fast on reentry.
 */
let activePromptRuns = 0

/** True while exactly one runPrompt owns the input line. */
export function isPromptActive(): boolean {
  return activePromptRuns > 0
}

/**
 * Mounts a prompt component into the coordinator's active block, routes EventBus
 * keypresses to its exposed `handleKey`, and commits the final block on completion.
 */
export async function runPrompt<T>(
  component: Component,
  props: Record<string, unknown>,
  options: RunPromptOptions,
): Promise<T> {
  if (activePromptRuns > 0) {
    throw new Error(
      'A prompt is already active: api.input/rate/slider/... must be awaited sequentially, or concurrent prompts would interleave keystrokes.',
    )
  }
  activePromptRuns += 1
  const { bus, coordinator } = options
  coordinator.releaseLineOwner()
  coordinator.setCursorVisible(false)

  const handle = { current: null as PromptHandle<T> | null }
  const tui = createTuiRenderer({
    onFrame: (lines) => coordinator.setActiveBlock(lines),
    getColumns: () => coordinator.columns,
  })
  const wrapper: Component = {
    setup() {
      return () => h(component, { ...props, ref: (instance: unknown) => {
        handle.current = instance as PromptHandle<T> | null
      } })
    },
  }
  tui.mount(wrapper, (app) => app.provide(PROMPT_CONTEXT, { bus, coordinator }))

  try {
    while (true) {
      const event = await bus.next()
      if (!event) throw new PromptCancelled('ctrl-c')
      if (event.type !== 'keypress') continue
      const result = handle.current?.handleKey(event.event) ?? { status: 'pending' as const }
      if (result.status === 'pending') continue
      await nextTick()
      tui.flushSync()
      coordinator.commitActiveBlock()
      if (result.status === 'submit') return result.value
      throw new PromptCancelled(result.reason)
    }
  } finally {
    activePromptRuns -= 1
    coordinator.releaseLineOwner()
    coordinator.setCursorVisible(true)
    tui.unmount()
  }
}

export function cancelFromKey(event: KeypressEvent): CancelReason | null {
  if (event.modifiers.ctrl && event.key === 'c') return 'ctrl-c'
  if (event.key === 'esc') return 'esc'
  return null
}
