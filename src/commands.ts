import {
  Box,
  Text,
  createTuiRenderer,
  type EventBus,
  type Style,
} from '@hmnk/core'
import {
  isPromptCancelled,
  promptAutocomplete,
  promptCascader,
  promptConfirm,
  promptInput,
  promptMultiSelect,
  promptPassword,
  promptRate,
  promptSelect,
  promptSlider,
  type RunPromptOptions,
  type AutocompleteSuggestion,
  type CascaderOption,
  type QuerySearchFn,
} from '@hmnk/components'
import { h, type VNode } from 'vue'
import type { DomScreen } from './domScreen.js'
import { openTextFile, saveTextFile, type OpenFileOptions, type OpenedFile, type SaveFileOptions } from './files.js'
import { DEMO_MESSAGES, UI_MESSAGES } from './messages.js'

export interface CommandApi {
  print(text: string, style?: Style): void
  /** Render a Vue <Box>/<Text> component tree into the DOM output region. */
  render(vnode: VNode): void
  /** Clear all output lines (command echo and results); input history is kept. */
  clear(): void
  select(message: string, items: Array<string | { label: string; value: string; hint?: string }>, opts?: { defaultValue?: string }): Promise<string>
  confirm(message: string, opts?: { defaultValue?: boolean }): Promise<boolean>
  multiSelect(message: string, items: Array<string | { label: string; value: string; hint?: string }>, opts?: { required?: boolean }): Promise<string[]>
  input(message: string, opts?: InputOptions): Promise<string>
  /** Password input: typed characters are masked (maskChar, default `*`); the value is never echoed. */
  password(message: string, opts?: { required?: boolean; validate?: (value: string) => string | true; maskChar?: string }): Promise<string>
  /** Cascader: drill down nested options; resolves to the chosen leaf's value path. */
  cascader(message: string, options: CascaderOption[], opts?: CascaderOptions): Promise<string[]>
  /** Rate: star rating prompt; resolves to the numeric value (0..max). */
  rate(message: string, opts?: RateOptions): Promise<number>
  /** Slider: track prompt; resolves to a number, or `[lo, hi]` in range mode. */
  slider(message: string, opts?: SliderOptions): Promise<number | [number, number]>
  /**
   * Open a local text file via the native picker (File System Access API,
   * with a hidden input fallback). Resolves `null` when the user cancels —
   * cancellation is a normal outcome, not a PromptCancelled error.
   */
  openFile(opts?: OpenFileOptions): Promise<OpenedFile | null>
  /**
   * Save text to a local file via the native save dialog (or an anchor
   * download fallback). Resolves the chosen file name, or `null` when the
   * user cancels the dialog.
   */
  saveFile(text: string, opts?: SaveFileOptions): Promise<{ name: string } | null>
  /**
   * Broadcast a server-push event to all `@bus-event` style subscribers.
   * Publishing never enters the keypress command queue, so an active prompt
   * cannot swallow it — this is the websocket/long-polling downlink channel.
   */
  publish(name: string, payload?: unknown): void
  /** Subscribe to `api.publish` events; returns an unsubscribe function. */
  subscribe(name: string, handler: (payload: unknown) => void): () => void
}

/**
 * api.input options: plain input (required/validate) or Element-Plus
 * Autocomplete style (querySearch/debounce/loading/header/footer/renderItem).
 */
export interface InputOptions {
  /** Element-Plus `fetch-suggestions`: querySearch(queryString, cb). When provided, api.input becomes an autocomplete prompt. */
  querySearch?: QuerySearchFn
  /** Debounce before invoking querySearch. Default `300`. */
  debounce?: number
  /** Hide the loading row while fetching suggestions. Default `false`. */
  hideLoading?: boolean
  /** Text shown while loading. Default `加载中…`. */
  loadingText?: string
  /** Header line rendered above the suggestion list. */
  header?: string
  /** Footer line rendered below the suggestion list. */
  footer?: string
  /** Custom suggestion row template. */
  renderItem?: (item: AutocompleteSuggestion, active: boolean) => unknown
  initialValue?: string
  required?: boolean
  validate?: (value: string) => string | true
}

/** api.cascader options: display customization for the cascader prompt. */
export interface CascaderOptions {
  /** Placeholder shown before any level is opened. Default `请选择`. */
  placeholder?: string
  /** Separator between path segments in the echo line. Default `/`. */
  separator?: string
}

/**
 * api.rate options: Element-Plus `<el-rate>` style star rating.
 */
export interface RateOptions {
  /** Initial rating. Default `0`. */
  initialValue?: number
  /** Number of stars. Default `5`. */
  max?: number
  /** Arrow-key step: 0.1, 0.5 or 1. Default `1` (`0.5` when allowHalf). */
  step?: number
  /** Legacy shorthand for `step: 0.5`. Ignored when `step` is set. Default `false`. */
  allowHalf?: boolean
  /** Show the rating text (texts[value - 1]) next to the stars. Default `false`. */
  showText?: boolean
  /** Show the numeric score (`{value}` template or `true` for `{value} 分`). */
  showScore?: string | boolean
  /** Texts per star index. Default Element-Plus style (极差/失望/一般/满意/惊喜). */
  texts?: string[]
  /** Dynamic text callback: conditional caption from the current value. */
  textsFn?: (value: number) => string
  /** Colors for low/mid/high ranges. */
  colors?: [string, string, string]
  /** Color of the empty stars. Default `#c0c4cc`. */
  voidColor?: string
  /** Require a non-zero value before submitting. Default `false`. */
  required?: boolean
}

/**
 * api.slider options: Element-Plus `<el-slider>` style track prompt.
 */
export interface SliderOptions {
  /** Minimum value. Default `0`. */
  min?: number
  /** Maximum value. Default `100`. */
  max?: number
  /** Value granularity; arrow keys snap to a multiple of step. Default `1`. */
  step?: number
  /** Range mode: submit `[lo, hi]` instead of a single number. Default `false`. */
  range?: boolean
  /** Initial value (or `[lo, hi]` in range mode). Defaults to `min` / `[min, max]`. */
  initialValue?: number | [number, number]
  /** Unit appended to the displayed value (e.g. `%`, `kg`). */
  unit?: string
  /** Require the value to move before submitting. Default `false`. */
  required?: boolean
}

/**
 * Command handler for submitted lines.
 *
 * Preferred signature: `(args: string[], api)` where `args` is the input split
 * by whitespace (e.g. `add 购物` → `['add', '购物']`).
 * Legacy signature `(line: string, api)` is still accepted and detected at
 * runtime by the first argument type.
 */
export type CommandHandler = (args: string[], api: CommandApi) => void | Promise<void>

export interface TodoItem {
  id: number
  text: string
  done: boolean
}

export const BUILTIN_COMMANDS = [
  { name: 'add', detail: DEMO_MESSAGES.commands.add },
  { name: 'list', detail: DEMO_MESSAGES.commands.list },
  { name: 'done', detail: DEMO_MESSAGES.commands.done },
  { name: 'delete', detail: DEMO_MESSAGES.commands.delete },
  { name: 'tags', detail: DEMO_MESSAGES.commands.tags },
  { name: 'input', detail: DEMO_MESSAGES.commands.input },
  { name: 'pick', detail: DEMO_MESSAGES.commands.pick },
  { name: 'clear', detail: DEMO_MESSAGES.commands.clear },
  { name: 'help', detail: DEMO_MESSAGES.commands.help },
  { name: 'exit', detail: DEMO_MESSAGES.commands.exit },
]

/** Optional per-mode prompt hooks (e.g. bottom input mode renders api.input in the chat box). */
export interface CommandApiHooks {
  input?: (message: string, opts?: InputOptions) => Promise<string>
  password?: (message: string, opts?: { required?: boolean; validate?: (value: string) => string | true; maskChar?: string }) => Promise<string>
  cascader?: (message: string, options: CascaderOption[], opts?: CascaderOptions) => Promise<string[]>
  rate?: (message: string, opts?: RateOptions) => Promise<number>
  slider?: (message: string, opts?: SliderOptions) => Promise<number | [number, number]>
}

/** Creates the CommandApi bound to a DOM screen and event bus. */
export function createCommandApi(bus: EventBus, screen: DomScreen, hooks: CommandApiHooks = {}): CommandApi {
  // The published @hmnk/components .d.ts inlines its own EventBus /
  // ScreenCoordinator declarations instead of importing them from
  // @hmnk/core, and the private fields make the two nominally incompatible.
  // Cast through the exported RunPromptOptions until components re-exports
  // the shared types; the cast is type-level only.
  const promptOptions = { bus, coordinator: screen.asCoordinator() } as unknown as RunPromptOptions
  return {
    print: (text, style) => screen.appendText(text, style),
    clear: () => screen.clear(),
    render(vnode) {
      const renderer = createTuiRenderer({
        onFrame: (lines) => screen.setActiveBlock(lines),
        getColumns: () => screen.columns,
      })
      renderer.mount({ render: () => vnode })
      renderer.flushSync()
      screen.commitActiveBlock()
      renderer.unmount()
    },
    select: (message, items, opts) => promptSelect(message, items, { ...promptOptions, ...opts }),
    confirm: (message, opts) => promptConfirm(message, { ...promptOptions, ...opts }),
    multiSelect: (message, items, opts) => promptMultiSelect(message, items, { ...promptOptions, ...opts }),
    input: (message, opts) =>
      hooks.input
        ? hooks.input(message, opts)
        : opts?.querySearch
          ? promptAutocomplete(message, { ...promptOptions, ...opts, querySearch: opts.querySearch })
          : promptInput(message, { ...promptOptions, ...opts }),
    password: (message, opts) =>
      hooks.password
        ? hooks.password(message, opts)
        : promptPassword(message, { ...promptOptions, ...opts }),
    cascader: (message, options, opts) =>
      hooks.cascader
        ? hooks.cascader(message, options, opts)
        : promptCascader(message, { ...promptOptions, ...opts, options }),
    rate: (message, opts) =>
      hooks.rate
        ? hooks.rate(message, opts)
        : promptRate(message, { ...promptOptions, ...opts }),
    slider: (message, opts) =>
      hooks.slider
        ? hooks.slider(message, opts)
        : promptSlider(message, { ...promptOptions, ...opts }),
    publish: (name, payload) => bus.publish(name, payload),
    subscribe: (name, handler) => bus.subscribe(name, (event) => handler((event as { payload?: unknown }).payload)),
    openFile: (opts) => openTextFile(opts),
    saveFile: (text, opts) => saveTextFile(text, opts),
  }
}

/** Built-in todo command set mirroring the terminal demo, for out-of-the-box usage. */
export function createTodoCommands(api: CommandApi): {
  todos: TodoItem[]
  handle(line: string): Promise<void>
} {
  const todos: TodoItem[] = []
  let nextId = 1

  const renderTodos = (): void => {
    if (todos.length === 0) {
      api.print(DEMO_MESSAGES.emptyTodos)
      return
    }
    const lines = todos.map((todo) =>
      h(Text, todo.done ? { dim: true } : {}, () =>
        `${todo.done ? '✔' : '○'} [${todo.id}] ${todo.text}`))
    api.render(h(Box, { border: 'round', padding: 1 }, { default: () => lines }))
  }

  const handle = async (line: string): Promise<void> => {
    const trimmed = line.trim()
    if (!trimmed) return
    const [cmd = '', ...rest] = trimmed.split(/\s+/)
    const arg = rest.join(' ')
    try {
      switch (cmd) {
        case 'help':
          api.print(BUILTIN_COMMANDS.map((c) => `  ${c.name.padEnd(8)} ${c.detail}`).join('\n'))
          break
        case 'add': {
          const text = arg || await api.input(DEMO_MESSAGES.todoContentPrompt, { required: true })
          todos.push({ id: nextId++, text, done: false })
          api.print(DEMO_MESSAGES.added.replace('{id}', String(nextId - 1)).replace('{text}', text))
          break
        }
        case 'list':
          renderTodos()
          break
        case 'done': {
          let target = arg ? todos.find((t) => t.text === arg || String(t.id) === arg) : undefined
          if (!target && arg) {
            api.print(DEMO_MESSAGES.todoNotFound.replace('{arg}', arg))
            break
          }
          if (!target) {
            const value = await api.select(
              DEMO_MESSAGES.donePrompt,
              todos.map((t) => ({ label: `[${t.id}] ${t.text}`, value: String(t.id) })),
            )
            target = todos.find((t) => String(t.id) === value)
          }
          if (target && await api.confirm(DEMO_MESSAGES.doneConfirm.replace('{text}', target.text), { defaultValue: true })) {
            target.done = true
            api.print(DEMO_MESSAGES.doneEcho.replace('{id}', String(target.id)).replace('{text}', target.text))
          }
          break
        }
        case 'delete': {
          const value = await api.select(
            DEMO_MESSAGES.deletePrompt,
            todos.map((t) => ({ label: `[${t.id}] ${t.text}`, value: String(t.id) })),
          )
          if (await api.confirm(DEMO_MESSAGES.deleteConfirm, { defaultValue: false })) {
            const index = todos.findIndex((t) => String(t.id) === value)
            if (index >= 0) {
              const [removed] = todos.splice(index, 1)
              api.print(DEMO_MESSAGES.deletedEcho.replace('{text}', removed?.text ?? ''))
            }
          }
          break
        }
        case 'tags': {
          const tags = await api.multiSelect('选择标签', ['工作', '购物', '学习', '紧急'])
          api.print(DEMO_MESSAGES.tagsLabel.replace('{tags}', tags.length ? tags.join(', ') : DEMO_MESSAGES.none))
          break
        }
        case 'pick': {
          const value = await api.select(DEMO_MESSAGES.pickPrompt, ['苹果', '香蕉', '橘子'])
          api.print(DEMO_MESSAGES.pickedEcho.replace('{value}', value))
          break
        }
        case 'input': {
          const value = await api.input(DEMO_MESSAGES.inputPrompt, {
            validate: (v) => (/^[a-z]+$/.test(v) ? true : DEMO_MESSAGES.inputValidate),
          })
          api.print(DEMO_MESSAGES.inputEcho.replace('{value}', value))
          break
        }
        case 'clear': {
          if (await api.confirm(DEMO_MESSAGES.clearConfirm.replace('{count}', String(todos.length)), { defaultValue: false })) {
            todos.length = 0
            api.print(DEMO_MESSAGES.clearedEcho)
          }
          break
        }
        default:
          api.print(DEMO_MESSAGES.unknownCommand.replace('{cmd}', cmd))
      }
    } catch (error) {
      if (isPromptCancelled(error)) {
        api.print(`✖ ${UI_MESSAGES.cancelled} (${error.reason})`, { dim: true })
      } else {
        throw error
      }
    }
  }

  return { todos, handle }
}
