import {
  EventBus,
  type KeypressEvent,
  type Style,
} from '@hmnk/core'
import {
  CompletionRegistry,
  ReadlineSession,
  createCommandSource,
  createHotwordSource,
} from '@hmnk/readline'
import { isPromptCancelled, PromptCancelled } from '@hmnk/components'
import { DEFAULT_RATE_COLORS, DEFAULT_RATE_TEXTS } from '@hmnk/components'
import type { AutocompleteSuggestion, CascaderOption } from '@hmnk/components'
import {
  defineComponent,
  getCurrentInstance,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
} from 'vue'
import { BrowserHistory } from './browserHistory.js'
import {
  BUILTIN_COMMANDS,
  createCommandApi,
  createTodoCommands,
  type CommandApi,
  type CommandApiHooks,
  type CascaderOptions,
  type CommandHandler,
  type InputOptions,
  type RateOptions,
  type SliderOptions,
  type TodoItem,
} from './commands.js'
import { DomScreen } from './domScreen.js'
import { computeFit } from './fit.js'
import { keyboardEventToKeypress, textToKeypresses } from './keyboard.js'
import { ensureStyles } from './style.js'
import { UI_MESSAGES } from './messages.js'
import { resolveWelcome, type WelcomeSource } from './welcome.js'
import { keyToAction, createEditorState, editorText, type Completion, type CompletionSource, type EditorState } from '@hmnk/readline'
import { createJsKernel, createKernel, PROMPT_KIND, type VsKernel } from './wasm/index.js'

/** Split an input line into whitespace-separated words (CJK-safe: input is already code-point text). */
export function splitCommand(line: string): string[] {
  return line.trim().split(/\s+/).filter(Boolean)
}

/**
 * Input mode:
 * - 'inline' (default): Linux terminal style — readline owns the last screen
 *   row, echoing `❯ <text>` with ghost suggestions and block cursor.
 * - 'bottom': chat style — a dedicated input element pinned below the output
 *   area; typed text shows inside the input, submitted lines are echoed to
 *   the output as `❯ <text>`.
 */
export type InputMode = 'inline' | 'bottom'

export interface VsemStrokaTerminalProps {
  prompt?: string
  commands?: string[]
  hotwords?: string[]
  historyKey?: string
  columns?: number
  rows?: number
  welcome?: WelcomeSource
  handler?: CommandHandler
  autoFocus?: boolean
  /** Terminal background color (any CSS color). Default `#0f1419`. */
  background?: string
  /** Default text color for cells without an explicit style (any CSS color). Default `#e6e6e6`. */
  color?: string
  /**
   * Legacy prop-style suggestion callback, kept for backward compatibility.
   * Prefer the `@completion` event. When provided it replaces command/hotword
   * suggestions entirely.
   */
  suggest?: SuggestFn
  /**
   * Hotword suggestion policy: 'first-word-only' (default) suggests hotwords
   * only before the first word is complete; 'always' keeps the old behavior.
   */
  hotwordMode?: 'first-word-only' | 'always'
  /** Input layout: 'inline' (terminal style, default) or 'bottom' (chat style input box). */
  inputMode?: InputMode
  /**
   * Inject the built-in stylesheet on mount (default true). Set false to
   * manage CSS yourself via `ensureStyles(doc, css)` / `defaultCss()` / `cssWith()`.
   */
  injectStyles?: boolean
}

/**
 * Suggestion callback: receives the words the user has typed so far
 * (e.g. `['add']`) and the prefix of the word currently being typed
 * (e.g. `'购'`), returns labels or full completions for the next word.
 */
export type CompletionFn = (
  args: string[],
  prefix: string,
) => ReadonlyArray<string | Completion> | Promise<ReadonlyArray<string | Completion>>

export type SuggestFn = (
  input: string,
  cursor: number,
) => ReadonlyArray<string | Completion>

/** Browser Vue component providing the full VsemStroka command-line UI. */
export const VsemStrokaTerminal = defineComponent({
  name: 'VsemStrokaTerminal',
  props: {
    prompt: { type: String, default: '❯ ' },
    commands: { type: Array, default: () => BUILTIN_COMMANDS.map((c) => c.name) },
    hotwords: { type: Array, default: () => ['购物', '工作', '学习', '整理'] },
    historyKey: { type: String, default: 'vsemstroka:history' },
    columns: { type: Number, default: 80 },
    rows: { type: Number, default: 24 },
    welcome: { type: [String, Boolean, Function, Object], default: true },
    handler: { type: Function, default: undefined },
    autoFocus: { type: Boolean, default: true },
    background: { type: String, default: '#0f1419' },
    color: { type: String, default: '#e6e6e6' },
    suggest: { type: Function, default: undefined },
    hotwordMode: { type: String, default: 'first-word-only' },
    inputMode: { type: String, default: 'inline' },
    /** Track container size with a ResizeObserver and fit columns/rows automatically. */
    autoFit: { type: Boolean, default: true },
    /**
     * Inject the built-in stylesheet on mount. Set false when you ship your
     * own CSS (call ensureStyles(doc, yourCss) or import defaultCss() first).
     */
    injectStyles: { type: Boolean, default: true },
  },
  emits: ['command', 'completion', 'exit', 'ready'],
  setup(props, { emit, expose }) {
    const screenHost = ref<HTMLElement | null>(null)
    const terminalRoot = ref<HTMLElement | null>(null)
    const inputEl = ref<HTMLTextAreaElement | null>(null)
    // Bottom (chat) mode state.
    const bottomText = ref('')
    const bottomPlaceholder = ref('')
    let screen: DomScreen | null = null
    let bus: EventBus | null = null
    let completion: CompletionRegistry | null = null
    let history: BrowserHistory | null = null
    let session: ReadlineSession | null = null
    let api: CommandApi | null = null
    let todoCommands: ReturnType<typeof createTodoCommands> | null = null
    let alive = false
    let bottomBusy = false
    // Pure computation kernel: starts with the synchronous JS implementation
    // and upgrades to the WASM core once instantiated (falls back on failure).
    let kernel: VsKernel = createJsKernel()
    const instance = getCurrentInstance()

    const isBottom = (): boolean => props.inputMode === 'bottom'

    const focusInput = (): void => {
      inputEl.value?.focus()
    }

    // ------------------------------------------------------------------
    // Bottom (chat) mode: the textarea holds the text; keys edit it via the
    // pure editor core; Enter submits; history and completion still work.
    // ------------------------------------------------------------------
    let bottomState: EditorState = createEditorState()
    // Active api.input/api.password prompt in bottom mode: resolved by
    // Enter/Esc in the input box instead of the screen line editor.
    let bottomInputPrompt: {
      resolve: (value: string) => void
      reject: (error: unknown) => void
      message: string
      required?: boolean
      validate?: (value: string) => string | true
      /** Password mode: typed characters are never echoed. */
      masked?: boolean
      /** Mask character shown per typed character in masked mode. Default `*`. */
      maskChar?: string
      /** Element-Plus Autocomplete config: enables the suggestion panel. */
      autocomplete?: {
        querySearch: NonNullable<InputOptions['querySearch']>
        debounce: number
        hideLoading: boolean
        loadingText: string
        header?: string
        footer?: string
        renderItem?: InputOptions['renderItem']
      }
      /** Element-Plus Cascader config: level drill-down panel. */
      cascader?: {
        options: CascaderOption[]
        placeholder: string
        separator: string
      }
      /** Cascader-only resolver: submits the full value path array. */
      cascaderResolve?: (values: string[]) => void
      /** Element-Plus Rate config: star rating prompt. */
      rate?: {
        max: number
        step: number
        showText: boolean
        showScore: string | boolean
        texts?: string[]
        textsFn?: (value: number) => string
        scoreTemplate: string
        colors?: [string, string, string]
        voidColor: string
      }
      /** Rate-only resolver: submits the numeric value. */
      rateResolve?: (value: number) => void
      /** Element-Plus Slider config: track prompt. */
      slider?: {
        min: number
        max: number
        step: number
        range: boolean
        unit: string
      }
      /** Slider-only resolver: submits a number or [lo, hi] pair. */
      sliderResolve?: (value: number | [number, number]) => void
    } | null = null

    // Autocomplete suggestion panel state (bottom mode only).
    const bottomSuggestions = ref<AutocompleteSuggestion[]>([])
    const bottomActiveIndex = ref(0)
    const bottomLoading = ref(false)

    // --- bottom-mode cascader: level drill-down panel state ---
    /** One open level: options plus highlighted index. */
    interface BottomCascaderLevel {
      options: CascaderOption[]
      activeIndex: number
    }
    const bottomCascaderLevels = ref<BottomCascaderLevel[]>([])
    const bottomCascaderPath = ref<CascaderOption[]>([])

    // --- bottom-mode rate: current star value (reactive for the panel) ---
    const bottomRateValue = ref(0)
    const bottomRateError = ref('')
    /** In-progress typed score; committed on Enter. */
    const bottomRateDraft = ref('')

    // --- bottom-mode slider: track state (reactive for the panel) ---
    const bottomSliderLo = ref(0)
    const bottomSliderHi = ref(0)
    /** Active handle in range mode: 0 = low, 1 = high. */
    const bottomSliderActive = ref<0 | 1>(0)
    const bottomSliderError = ref('')
    const bottomSliderDraft = ref('')

    const bottomCascaderCurrent = (): BottomCascaderLevel | null =>
      bottomCascaderLevels.value[bottomCascaderLevels.value.length - 1] ?? null

    const bottomCascaderEnter = (): void => {
      const prompt = bottomInputPrompt
      const cascade = prompt?.cascader
      if (!prompt || !cascade) return
      const level = bottomCascaderCurrent()
      const option = level?.options[level.activeIndex]
      if (!option) return
      if (option.children && option.children.length > 0) {
        bottomCascaderPath.value = [...bottomCascaderPath.value, option]
        bottomCascaderLevels.value = [...bottomCascaderLevels.value, { options: option.children, activeIndex: 0 }]
        return
      }
      const values = [...bottomCascaderPath.value, option].map((item) => item.value)
      const echo = values.join(cascade.separator)
      screen?.appendText(`✔ ${prompt.message} ${echo}`, { fg: '#00d7af', bold: true })
      prompt.cascaderResolve!(values)
      bottomInputPrompt = null
      bottomCascaderLevels.value = []
      bottomCascaderPath.value = []
      bottomPlaceholder.value = ''
      bottomState = createEditorState()
      bottomText.value = ''
    }

    const bottomCascaderBack = (): void => {
      if (bottomCascaderLevels.value.length <= 1) return
      bottomCascaderLevels.value = bottomCascaderLevels.value.slice(0, -1)
      bottomCascaderPath.value = bottomCascaderPath.value.slice(0, -1)
    }

    /** api.rate hook for bottom mode: star rating panel above the input box. */
    const bottomRateHook = (message: string, opts: RateOptions = {}): Promise<number> => {
      screen?.appendText(`? ${message}`, { fg: '#5fafff', bold: true })
      bottomState = createEditorState()
      bottomText.value = ''
      const max = opts.max ?? 5
      const step = opts.step ?? (opts.allowHalf ? 0.5 : 1)
      const stepHint = opts.step ? `步进 ${step}，` : opts.allowHalf ? '0.5 步进，' : ''
      bottomPlaceholder.value = `${message}（←→/↑↓ ${stepHint}直接输入分数，Enter 确认，Esc 取消）`
      bottomRateValue.value = opts.initialValue ?? 0
      bottomRateError.value = ''
      bottomRateDraft.value = ''
      return new Promise<number>((resolve, reject) => {
        bottomInputPrompt = {
          resolve: () => {},
          reject,
          message,
          required: opts.required,
          rate: {
            max,
            step,
            showText: opts.showText ?? false,
            showScore: opts.showScore ?? false,
            texts: opts.texts,
            textsFn: opts.textsFn,
            scoreTemplate: '{value} 分',
            colors: opts.colors,
            voidColor: opts.voidColor ?? '#c0c4cc',
          },
          rateResolve: resolve,
        }
      })
    }

    /** Adjust the bottom rate value; clamped and aligned to the step. */
    const bottomRateStep = (delta: number): void => {
      const rate = bottomInputPrompt?.rate
      if (!rate) return
      const raw = bottomRateValue.value + delta * rate.step
      // toFixed(10) strips binary float noise (28 * 0.1 → 2.8000000000000004 → 2.8).
      bottomRateValue.value = Number(Math.max(0, Math.min(rate.max, Math.round(raw / rate.step) * rate.step)).toFixed(10))
      bottomRateError.value = ''
    }

    /** Feed one typed character (digit or dot) into the score draft. */
    const bottomRateType = (char: string): void => {
      const rate = bottomInputPrompt?.rate
      if (!rate) return
      if (char === '.' && (bottomRateDraft.value.includes('.') || bottomRateDraft.value === '')) return
      const next = bottomRateDraft.value + char
      if (/^\d{1,2}(\.\d?)?$/.test(next)) {
        bottomRateDraft.value = next
        bottomRateError.value = ''
      }
    }

    /** Commit the typed draft (if any) into the value; false on a bad score. */
    const bottomRateCommitDraft = (): boolean => {
      const rate = bottomInputPrompt?.rate
      if (!rate || !bottomRateDraft.value) return true
      const n = Number(bottomRateDraft.value)
      if (Number.isNaN(n) || n < 0 || n > rate.max) {
        bottomRateError.value = `分数需在 0-${rate.max} 之间`
        return false
      }
      // Typed scores bypass step alignment — only arrows step.
      bottomRateValue.value = Math.max(0, Math.min(rate.max, n))
      bottomRateDraft.value = ''
      return true
    }

    const bottomRateSubmit = (): void => {
      const prompt = bottomInputPrompt
      const rate = prompt?.rate
      if (!prompt || !rate) return
      if (!bottomRateCommitDraft()) {
        screen?.appendText(`  ${bottomRateError.value}`, { fg: '#ff5f5f' })
        return
      }
      if (prompt.required && bottomRateValue.value === 0) {
        bottomRateError.value = UI_MESSAGES.requiredRate
        screen?.appendText(`  ${UI_MESSAGES.requiredRate}`, { fg: '#ff5f5f' })
        return
      }
      screen?.appendText(`✔ ${prompt.message} ${bottomRateValue.value.toFixed(1)}`, { fg: '#00d7af', bold: true })
      prompt.rateResolve!(bottomRateValue.value)
      bottomInputPrompt = null
      bottomRateValue.value = 0
      bottomRateError.value = ''
      bottomRateDraft.value = ''
      bottomPlaceholder.value = ''
      bottomState = createEditorState()
      bottomText.value = ''
    }

    /** Shared bottom-prompt cleanup after a slider/cascader-style submit. */
    const finishBottomPromptState = (): void => {
      bottomInputPrompt = null
      bottomPlaceholder.value = ''
      bottomState = createEditorState()
      bottomText.value = ''
    }

    const fmtSlider = (n: number): string => {
      const rounded = Number(n.toFixed(10))
      return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
    }

    /** api.slider hook for bottom mode: track panel above the input box. */
    const bottomSliderHook = (message: string, opts: SliderOptions = {}): Promise<number | [number, number]> => {
      screen?.appendText(`? ${message}`, { fg: '#5fafff', bold: true })
      bottomState = createEditorState()
      bottomText.value = ''
      const min = opts.min ?? 0
      const max = opts.max ?? 100
      const step = opts.step ?? 1
      const range = opts.range ?? false
      const init = opts.initialValue
      if (range) {
        const pair = Array.isArray(init) ? init : [min, max]
        const lo = Math.min(Math.max(Number(pair[0]), min), max)
        const hi = Math.min(Math.max(Number(pair[1] ?? max), min), max)
        bottomSliderLo.value = Math.min(lo, hi)
        bottomSliderHi.value = Math.max(lo, hi)
      } else {
        bottomSliderLo.value = min
        bottomSliderHi.value = Math.min(Math.max(Number(init ?? min), min), max)
      }
      bottomSliderActive.value = 0
      bottomSliderError.value = ''
      bottomSliderDraft.value = ''
      bottomPlaceholder.value = `${message}（←→/↑↓ 步进 ${step}${range ? UI_MESSAGES.sliderHandlesHint : ''}，直接输入数值，Enter 确认，Esc 取消）`
      return new Promise<number | [number, number]>((resolve, reject) => {
        bottomInputPrompt = {
          resolve: () => {},
          reject,
          message,
          required: opts.required,
          slider: { min, max, step, range, unit: opts.unit ?? '' },
          sliderResolve: resolve,
        }
      })
    }

    const bottomSliderSnap = (n: number): number => {
      const slider = bottomInputPrompt?.slider
      if (!slider) return n
      const raw = slider.min + Math.round((n - slider.min) / slider.step) * slider.step
      return Math.min(slider.max, Math.max(slider.min, Number(raw.toFixed(10))))
    }

    const bottomSliderActiveValue = (): number => {
      const slider = bottomInputPrompt?.slider
      if (!slider?.range) return bottomSliderHi.value
      return bottomSliderActive.value === 0 ? bottomSliderLo.value : bottomSliderHi.value
    }

    const bottomSliderSet = (n: number, snap: boolean): void => {
      const slider = bottomInputPrompt?.slider
      if (!slider) return
      const value = snap ? bottomSliderSnap(n) : Math.min(slider.max, Math.max(slider.min, Number(n.toFixed(10))))
      if (slider.range) {
        if (bottomSliderActive.value === 0) {
          bottomSliderLo.value = Math.min(value, bottomSliderHi.value)
        } else {
          bottomSliderHi.value = Math.max(value, bottomSliderLo.value)
        }
      } else {
        bottomSliderHi.value = value
      }
      bottomSliderError.value = ''
    }

    const bottomSliderNudge = (direction: 1 | -1, factor: number): void => {
      const slider = bottomInputPrompt?.slider
      if (!slider) return
      bottomSliderSet(bottomSliderActiveValue() + direction * slider.step * factor, true)
      bottomSliderDraft.value = ''
    }

    const bottomSliderCommitDraft = (): boolean => {
      const slider = bottomInputPrompt?.slider
      if (!slider || !bottomSliderDraft.value) return true
      const n = Number(bottomSliderDraft.value)
      if (Number.isNaN(n) || n < slider.min || n > slider.max) {
        bottomSliderError.value = `数值需在 ${fmtSlider(slider.min)}-${fmtSlider(slider.max)} 之间`
        return false
      }
      // Typed values bypass step snapping — only arrows step.
      bottomSliderSet(n, false)
      bottomSliderDraft.value = ''
      return true
    }

    const bottomSliderSubmit = (): void => {
      const prompt = bottomInputPrompt
      const slider = prompt?.slider
      if (!prompt || !slider) return
      if (!bottomSliderCommitDraft()) {
        screen?.appendText(`  ${bottomSliderError.value}`, { fg: '#ff5f5f' })
        return
      }
      const value: number | [number, number] = slider.range
        ? [bottomSliderLo.value, bottomSliderHi.value]
        : bottomSliderHi.value
      const echo = slider.range
        ? `${fmtSlider(bottomSliderLo.value)} - ${fmtSlider(bottomSliderHi.value)}`
        : fmtSlider(bottomSliderHi.value)
      if (prompt.required && (slider.range
        ? bottomSliderLo.value === slider.min && bottomSliderHi.value === slider.max
        : bottomSliderHi.value === slider.min)) {
        bottomSliderError.value = UI_MESSAGES.requiredSlider
        screen?.appendText(`  ${UI_MESSAGES.requiredSlider}`, { fg: '#ff5f5f' })
        return
      }
      screen?.appendText(`✔ ${prompt.message} ${echo}${slider.unit}`, { fg: '#00d7af', bold: true })
      prompt.sliderResolve!(value)
      finishBottomPromptState()
      bottomSliderError.value = ''
      bottomSliderDraft.value = ''
    }

    const bottomEchoPrompt = (text: string): void => {
      screen?.appendText(`${props.prompt}${text}`)
    }

    /** Textarea display value: masked prompts show mask characters instead of the draft. */
    const bottomDisplayValue = (text: string): string => {
      const prompt = bottomInputPrompt
      if (!prompt?.masked) return text
      const maskChar = prompt.maskChar ?? '*'
      return [...text].map(() => maskChar).join('')
    }

    /** Code-point cursor index → UTF-16 offset for DOM selection APIs. */
    const codePointToUtf16 = (text: string, cursor: number): number => {
      let units = 0
      let seen = 0
      for (const ch of text) {
        if (seen >= cursor) break
        units += ch.length
        seen += 1
      }
      return units
    }

    /** UTF-16 offset (DOM selection) → code-point cursor index. */
    const utf16ToCodePoint = (text: string, units: number): number =>
      [...text.slice(0, units)].length

    /**
     * Sync the textarea binding from the editor state (applying masking).
     * Restores the native caret ONLY when the text actually changed: a
     * programmatic value rewrite resets the DOM caret to the end, so mid-text
     * edits would otherwise leave the caret visually at the end. Pure cursor
     * moves never go through here — onBottomKeydown mirrors those directly,
     * and every other interaction keeps the native caret untouched.
     */
    const syncBottomText = (): void => {
      const text = bottomDisplayValue(editorText(bottomState))
      const el = inputEl.value
      if (!el || el.value === text) return
      bottomText.value = text
      const pos = codePointToUtf16(text, bottomState.cursor)
      void nextTick(() => {
        // Only after Vue has patched el.value; skip redundant DOM writes.
        if (el.value === text && (el.selectionStart !== pos || el.selectionEnd !== pos)) {
          el.setSelectionRange(pos, pos)
        }
      })
    }

    /** api.input hook for bottom mode: prompt in the chat box, not the screen. */
    const bottomInputHook = (message: string, opts: InputOptions = {}): Promise<string> => {
      screen?.appendText(`? ${message}`, { fg: '#5fafff', bold: true })
      bottomState = createEditorState(opts.initialValue ?? '')
      bottomText.value = opts.initialValue ?? ''
      const autocomplete = opts.querySearch
        ? {
            querySearch: opts.querySearch,
            debounce: opts.debounce ?? 300,
            hideLoading: opts.hideLoading ?? false,
            loadingText: opts.loadingText ?? UI_MESSAGES.loading,
            header: opts.header,
            footer: opts.footer,
            renderItem: opts.renderItem,
          }
        : undefined
      bottomPlaceholder.value = autocomplete
        ? `${message}（↑↓ 选择，Enter 提交，Esc 取消）`
        : `${message}（Enter 提交，Esc 取消）`
      return new Promise<string>((resolve, reject) => {
        bottomInputPrompt = {
          resolve, reject, message,
          required: opts.required, validate: opts.validate, autocomplete,
        }
      })
    }

    // --- bottom-mode autocomplete: debounced querySearch + panel state ---
    let acTimer: ReturnType<typeof setTimeout> | null = null
    let acToken = 0

    const clearAcTimer = (): void => {
      if (acTimer !== null) {
        clearTimeout(acTimer)
        acTimer = null
      }
    }

    const resetBottomSuggestions = (): void => {
      clearAcTimer()
      bottomSuggestions.value = []
      bottomActiveIndex.value = 0
      bottomLoading.value = false
    }

    const scheduleBottomFetch = (): void => {
      const ac = bottomInputPrompt?.autocomplete
      if (!ac) return
      clearAcTimer()
      const current = ++acToken
      acTimer = setTimeout(() => {
        acTimer = null
        if (!ac.hideLoading) bottomLoading.value = true
        const cb = (items: Array<string | AutocompleteSuggestion>): void => {
          if (current !== acToken) return
          bottomLoading.value = false
          bottomSuggestions.value = items.map((item) =>
            typeof item === 'string' ? { value: item } : item)
          bottomActiveIndex.value = 0
        }
        const result = ac.querySearch(editorText(bottomState), cb) as unknown
        if (
          result !== null && typeof result === 'object' &&
          typeof (result as Promise<unknown>).then === 'function'
        ) {
          void (result as Promise<Array<string | AutocompleteSuggestion>>).then(cb)
        }
      }, Math.max(0, ac.debounce))
    }

    /** api.password hook for bottom mode: typed characters show as maskChar. */
    const bottomPasswordHook = (message: string, opts: { required?: boolean; validate?: (value: string) => string | true; maskChar?: string } = {}): Promise<string> => {
      screen?.appendText(`? ${message}`, { fg: '#5fafff', bold: true })
      bottomState = createEditorState()
      bottomText.value = ''
      bottomPlaceholder.value = `${message}（输入不可见，Enter 提交，Esc 取消）`
      return new Promise<string>((resolve, reject) => {
        bottomInputPrompt = { resolve, reject, message, required: opts.required, validate: opts.validate, masked: true, maskChar: opts.maskChar ?? '*' }
      })
    }

    /** api.cascader hook for bottom mode: drill-down panel above the input box. */
    const bottomCascaderHook = (message: string, options: CascaderOption[], opts: CascaderOptions = {}): Promise<string[]> => {
      screen?.appendText(`? ${message}`, { fg: '#5fafff', bold: true })
      bottomState = createEditorState()
      bottomText.value = ''
      bottomPlaceholder.value = `${message}（↑↓ 选择，→/Enter 进入，←/Backspace 返回，叶子 Enter 提交，Esc 取消）`
      bottomCascaderLevels.value = [{ options, activeIndex: 0 }]
      bottomCascaderPath.value = []
      return new Promise<string[]>((resolve, reject) => {
        bottomInputPrompt = {
          resolve: () => {},
          reject,
          message,
          cascader: {
            options,
            placeholder: opts.placeholder ?? UI_MESSAGES.placeholder,
            separator: opts.separator ?? '/',
          },
          cascaderResolve: resolve,
        }
      })
    }

    const finishBottomInput = (value: string | null, errorText?: string): void => {
      const prompt = bottomInputPrompt
      if (!prompt) return
      bottomInputPrompt = null
      resetBottomSuggestions()
      bottomCascaderLevels.value = []
      bottomCascaderPath.value = []
      bottomRateValue.value = 0
      bottomRateError.value = ''
      bottomRateDraft.value = ''
      bottomSliderError.value = ''
      bottomSliderDraft.value = ''
      bottomPlaceholder.value = ''
      bottomState = createEditorState()
      bottomText.value = ''
      if (value === null) {
        screen?.appendText(`✖ ${prompt.message} ${UI_MESSAGES.cancelledEcho}`, { dim: true })
        prompt.reject(new PromptCancelled('esc'))
        return
      }
      // Password mode: never echo the value back; show the mask character.
      const echo = prompt.masked ? (prompt.maskChar ?? '*').repeat(value.length) : value
      screen?.appendText(`✔ ${prompt.message} ${echo}`, { fg: '#00d7af', bold: true })
      prompt.resolve(value)
      void errorText
    }

    /** Apply a picked suggestion into the bottom draft. */
    const applyBottomSuggestion = (item: AutocompleteSuggestion): void => {
      bottomState = kernel.applyAction(bottomState, {
        type: 'set',
        text: item.value,
        cursor: [...item.value].length,
      })
      syncBottomText()
    }

    const dispatchBottomCommand = async (line: string): Promise<void> => {
      const args = kernel.splitCommand(line)
      // Invoke the @command listener directly (awaitable) instead of emit(),
      // so bottomBusy covers the whole handler (including prompts) without
      // double-invoking the listener.
      const onCommandProp = instance?.vnode.props?.onCommand as
        | ((args: string[], api: CommandApi) => void | Promise<void>)
        | undefined
      try {
        if (props.handler) {
          await props.handler(args, api!)
        } else if (onCommandProp) {
          await onCommandProp(args, api!)
        } else if (todoCommands) {
          await todoCommands.handle(line)
        }
      } catch (error) {
        // Cancellation is reported as-is; any other handler error must not
        // escape as an unhandled rejection — report it and keep the terminal
        // usable.
        if (isPromptCancelled(error)) {
          api!.print(`✖ ${UI_MESSAGES.cancelled} (${(error as { reason: string }).reason})`, { dim: true })
        } else {
          api!.print(`✖ ${UI_MESSAGES.commandError}: ${error instanceof Error ? error.message : String(error)}`, {
            fg: '#ff5f5f',
          })
        }
      }
      if (line.trim() === 'exit') {
        api!.print(UI_MESSAGES.goodbye)
        emit('exit')
        alive = false
      }
    }

    const bottomSuggestion = (): Completion | null => {
      if (!completion || bottomBusy) return null
      const text = editorText(bottomState)
      const { prefix } = kernel.tokenAtCursor(text, bottomState.cursor)
      const lower = prefix.toLowerCase()
      const seen = new Set<string>()
      for (const item of completion.suggest(text, bottomState.cursor)) {
        if (lower && !item.label.toLowerCase().startsWith(lower)) continue
        if (item.label.toLowerCase() === lower) continue
        if (seen.has(item.label)) continue
        seen.add(item.label)
        return item
      }
      return null
    }

    const updateBottomPlaceholder = (): void => {
      // Prompt placeholders are owned by the active prompt — never overwrite.
      if (bottomInputPrompt) return
      const ghost = bottomSuggestion()
      bottomPlaceholder.value = ghost
        ? `${editorText(bottomState)}${ghost.insert}  ${UI_MESSAGES.ghostHint}`
        : ''
    }

    const submitBottom = async (): Promise<void> => {
      const text = editorText(bottomState)
      bottomState = createEditorState()
      bottomText.value = ''
      bottomEchoPrompt(text)
      history?.add(text)
      void history?.save()
      bottomBusy = true
      bottomPlaceholder.value = ''
      try {
        await dispatchBottomCommand(text)
      } finally {
        bottomBusy = false
        if (alive) updateBottomPlaceholder()
      }
    }

    const onBottomKeydown = (event: KeyboardEvent): void => {
      if (event.isComposing || event.keyCode === 229) return
      const keypress = keyboardEventToKeypress(event)
      if (!keypress || !alive) return
      const { key, modifiers } = keypress

      // Active api.input prompt in the chat box: Enter validates/submits,
      // Esc/Ctrl+C cancels, autocomplete prompts also use ↑↓/mouse to pick.
      // All other keys fall through to the shared editing handlers below.
      if (bottomInputPrompt) {
        const ac = bottomInputPrompt.autocomplete
        if (ac && (key === 'up' || key === 'down') && bottomSuggestions.value.length > 0) {
          event.preventDefault()
          const delta = key === 'up' ? -1 : 1
          const count = bottomSuggestions.value.length
          bottomActiveIndex.value = (bottomActiveIndex.value + delta + count) % count
          applyBottomSuggestion(bottomSuggestions.value[bottomActiveIndex.value]!)
          return
        }
        // Rate prompt: ←→/↑↓ step (rate.step), type digits/dot to draft a
        // score, Backspace edits the draft (or clears), Enter submits.
        const rate = bottomInputPrompt.rate
        if (rate) {
          if (key === 'up' || key === 'right') {
            event.preventDefault()
            bottomRateStep(1)
            bottomRateDraft.value = ''
            return
          }
          if (key === 'down' || key === 'left') {
            event.preventDefault()
            bottomRateStep(-1)
            bottomRateDraft.value = ''
            return
          }
          if (key === 'backspace') {
            event.preventDefault()
            if (bottomRateDraft.value) bottomRateDraft.value = bottomRateDraft.value.slice(0, -1)
            else bottomRateValue.value = 0
            bottomRateError.value = ''
            return
          }
          if (key === 'enter') {
            event.preventDefault()
            bottomRateSubmit()
            return
          }
          if (key === 'esc' || (modifiers.ctrl && key === 'c')) {
            event.preventDefault()
            finishBottomInput(null)
            return
          }
          if (keypress.char && /[0-9.]/.test(keypress.char) &&
              !modifiers.ctrl && !modifiers.alt && !modifiers.meta) {
            event.preventDefault()
            bottomRateType(keypress.char)
            return
          }
          event.preventDefault()
          return
        }
        // Slider prompt: ←→/↑↓ step (Shift ×10), Tab swaps handles in range
        // mode, digits/dot/minus draft a value, Home/End jump to bounds.
        const slider = bottomInputPrompt.slider
        if (slider) {
          if (key === 'right' || key === 'up') {
            event.preventDefault()
            bottomSliderNudge(1, modifiers.shift ? 10 : 1)
            return
          }
          if (key === 'left' || key === 'down') {
            event.preventDefault()
            bottomSliderNudge(-1, modifiers.shift ? 10 : 1)
            return
          }
          if (key === 'home') {
            event.preventDefault()
            bottomSliderSet(slider.min, true)
            bottomSliderDraft.value = ''
            return
          }
          if (key === 'end') {
            event.preventDefault()
            bottomSliderSet(slider.max, true)
            bottomSliderDraft.value = ''
            return
          }
          if (key === 'tab' && slider.range) {
            event.preventDefault()
            bottomSliderActive.value = bottomSliderActive.value === 0 ? 1 : 0
            return
          }
          if (key === 'backspace') {
            event.preventDefault()
            if (bottomSliderDraft.value) bottomSliderDraft.value = bottomSliderDraft.value.slice(0, -1)
            bottomSliderError.value = ''
            return
          }
          if (key === 'enter') {
            event.preventDefault()
            bottomSliderSubmit()
            return
          }
          if (key === 'esc' || (modifiers.ctrl && key === 'c')) {
            event.preventDefault()
            finishBottomInput(null)
            return
          }
          if (keypress.char && /[0-9.-]/.test(keypress.char) &&
              !modifiers.ctrl && !modifiers.alt && !modifiers.meta) {
            event.preventDefault()
            if (keypress.char === '.' && (bottomSliderDraft.value.includes('.') || bottomSliderDraft.value === '')) return
            if (keypress.char === '-' && bottomSliderDraft.value !== '') return
            const next = bottomSliderDraft.value + keypress.char
            if (/^-?\d{1,4}(\.\d?)?$/.test(next)) {
              bottomSliderDraft.value = next
              bottomSliderError.value = ''
            }
            return
          }
          event.preventDefault()
          return
        }
        // Cascader prompt: ↑↓ navigate the current level, →/Enter descend,
        // ←/Backspace ascend, leaf Enter submits the value path.
        const cascade = bottomInputPrompt.cascader
        if (cascade) {
          const level = bottomCascaderCurrent()
          const count = level?.options.length ?? 0
          if ((key === 'up' || key === 'down') && count > 0) {
            event.preventDefault()
            const delta = key === 'up' ? -1 : 1
            level!.activeIndex = (level!.activeIndex + delta + count) % count
            bottomCascaderLevels.value = [...bottomCascaderLevels.value]
            return
          }
          if (key === 'right' || key === 'enter') {
            event.preventDefault()
            bottomCascaderEnter()
            return
          }
          if (key === 'left' || key === 'backspace') {
            event.preventDefault()
            bottomCascaderBack()
            return
          }
          if (key === 'esc' || (modifiers.ctrl && key === 'c')) {
            event.preventDefault()
            finishBottomInput(null)
            return
          }
          event.preventDefault()
          return
        }
        if (key === 'enter') {
          event.preventDefault()
          const value = editorText(bottomState)
          if (bottomInputPrompt.required && value.trim().length === 0) {
            screen?.appendText('  此项为必填', { fg: '#ff5f5f' })
            return
          }
          const validate = bottomInputPrompt.validate
          if (validate) {
            const result = validate(value)
            if (typeof result === 'string') {
              screen?.appendText(`  ${result}`, { fg: '#ff5f5f' })
              return
            }
          }
          finishBottomInput(value)
          return
        }
        if (key === 'esc' || (modifiers.ctrl && key === 'c')) {
          event.preventDefault()
          finishBottomInput(null)
          return
        }
      }

      // While a command handler is running, a prompt (select/confirm/…) may be
      // consuming the bus: forward everything so it can be answered. The
      // bottom api.input prompt edits locally instead (handled above).
      if (bottomBusy && !bottomInputPrompt) {
        event.preventDefault()
        bus?.keypress(keypress)
        return
      }
      // Adopt the native caret as the logical cursor before any edit. Chrome
      // fires no `select` event for click caret moves, so without this the
      // editor cursor goes stale and inserted text lands at an old position.
      const adoptEl = inputEl.value
      if (adoptEl && !bottomInputPrompt?.masked &&
          adoptEl.selectionStart === adoptEl.selectionEnd &&
          adoptEl.value === editorText(bottomState)) {
        const native = utf16ToCodePoint(editorText(bottomState), adoptEl.selectionStart)
        if (native !== bottomState.cursor) {
          bottomState = { ...bottomState, cursor: native }
        }
      }
      if (key === 'enter') {
        event.preventDefault()
        void submitBottom()
        return
      }
      if (key === 'tab') {
        // Accessibility: with an empty line there is nothing to complete, so
        // let the browser's default focus traversal move focus out of the
        // terminal instead of trapping Tab.
        if (!editorText(bottomState).trim()) return
        event.preventDefault()
        const text = editorText(bottomState)
        const { prefix, start } = kernel.tokenAtCursor(text, bottomState.cursor)
        const first = bottomSuggestion()
        if (!first) return
        const insert = first.insert ?? first.label.slice(prefix.length)
        const next = text.slice(0, start) + first.label + text.slice(bottomState.cursor)
        bottomState = kernel.applyAction(bottomState, {
          type: 'set',
          text: next,
          cursor: start + [...first.label].length,
        })
        syncBottomText()
        void insert
        updateBottomPlaceholder()
        return
      }
      if (key === 'up' && !modifiers.alt) {
        event.preventDefault()
        if (!history) return
        const prev = history.previous(editorText(bottomState))
        if (prev !== null) {
          bottomState = kernel.applyAction(bottomState, { type: 'set', text: prev })
          syncBottomText()
        }
        return
      }
      if (key === 'down' && !modifiers.alt) {
        event.preventDefault()
        if (!history) return
        const next = history.next()
        if (next !== null) {
          bottomState = kernel.applyAction(bottomState, { type: 'set', text: next })
          syncBottomText()
        }
        return
      }
      if (key === 'right' && !modifiers.ctrl && !modifiers.alt && !modifiers.shift) {
        // Accept ghost suggestion at end of input.
        const ghost = bottomSuggestion()
        if (ghost && ghost.insert && bottomState.cursor === bottomState.chars.length) {
          event.preventDefault()
          bottomState = kernel.applyAction(bottomState, { type: 'insert', text: ghost.insert })
          syncBottomText()
          updateBottomPlaceholder()
        }
        return
      }
      // Shift + cursor keys extend the native selection — keep the browser's
      // native behavior instead of the readline cursor mapping.
      if (modifiers.shift && (key === 'left' || key === 'right' || key === 'home' || key === 'end')) {
        return
      }
      // An actual selection is active (double-click, shift+arrows): let the
      // browser replace/delete it natively; onBottomInput resyncs the state.
      const nativeInput = inputEl.value
      if (nativeInput && nativeInput.selectionStart !== nativeInput.selectionEnd &&
          ((keypress.char && !modifiers.ctrl && !modifiers.alt && !modifiers.meta) ||
           key === 'backspace' || key === 'delete')) {
        return
      }
      const action = keyToAction(keypress)
      if (action) {
        event.preventDefault()
        const beforeText = editorText(bottomState)
        bottomState = kernel.applyAction(bottomState, action)
        if (editorText(bottomState) === beforeText) {
          // Pure cursor move (←/→/Home/End/Ctrl+←/→): preventDefault blocked
          // the native caret, so this is the one case that must map the
          // logical cursor onto the DOM caret — immediately, text untouched.
          // (Never compare chars by reference here: the WASM kernel returns a
          // fresh array for every action.)
          const el = inputEl.value
          if (el) {
            const pos = codePointToUtf16(editorText(bottomState), bottomState.cursor)
            if (el.selectionStart !== pos || el.selectionEnd !== pos) {
              el.setSelectionRange(pos, pos)
            }
          }
        } else {
          syncBottomText()
        }
        if (bottomInputPrompt?.autocomplete) scheduleBottomFetch()
        else updateBottomPlaceholder()
      }
    }

    const onBottomInput = (event: Event): void => {
      // Keep editor state in sync with direct typing/IME composition.
      // While a select/confirm prompt consumes the bus (bottomBusy but no
      // bottomInputPrompt), keys are forwarded via keydown — ignore input.
      const target = event.target as HTMLTextAreaElement
      const value = target.value
      if (bottomBusy && !bottomInputPrompt) {
        target.value = ''
        return
      }
      if ((event as InputEvent).isComposing) return
      const masked = Boolean(bottomInputPrompt?.masked)
      // Masked mode: the textarea holds mask characters — map them back
      // positionally onto the real draft instead of trusting the display text.
      if (masked) {
        const maskChar = bottomInputPrompt?.maskChar ?? '*'
        const display = [...value]
        const real = [...editorText(bottomState)]
        const next = real.map((ch, i) => (display[i] === maskChar ? ch : (display[i] ?? '')))
        while (next.length < display.length) next.push(display[next.length] ?? maskChar)
        bottomState = kernel.applyAction(bottomState, { type: 'set', text: next.join(''), cursor: display.length })
        syncBottomText()
        updateBottomPlaceholder()
        return
      }
      // The native caret is the source of truth for native edits (direct
      // typing, selection replace, IME): map it into the code-point cursor
      // instead of assuming the end of the value.
      bottomState = kernel.applyAction(bottomState, {
        type: 'set',
        text: value,
        cursor: utf16ToCodePoint(value, target.selectionStart ?? [...value].length),
      })
      // Keep the bound value in sync, otherwise the next re-render resets the
      // textarea to the stale bottomText and swallows the typed characters.
      bottomText.value = value
      if (bottomInputPrompt?.autocomplete) scheduleBottomFetch()
      else updateBottomPlaceholder()
    }

    const onBottomSelect = (): void => {
      // Clicking (or shift-arrowing) inside the textarea moves the native
      // caret without a keydown; mirror it into the editor cursor so the next
      // insert lands where the caret visibly is. Skipped while masked: the
      // display is mask characters, so offsets do not map 1:1.
      if (bottomInputPrompt?.masked) return
      const el = inputEl.value
      if (!el || el.selectionStart !== el.selectionEnd) return
      const text = editorText(bottomState)
      if (el.value !== text) return
      const cursor = [...text.slice(0, el.selectionStart)].length
      if (cursor !== bottomState.cursor) {
        bottomState = { ...bottomState, cursor }
      }
    }

    const onBottomPaste = (event: ClipboardEvent): void => {
      event.preventDefault()
      const text = event.clipboardData?.getData('text/plain') ?? ''
      if (!text) return
      const single = text.replace(/\r?\n/g, ' ')
      bottomState = kernel.applyAction(bottomState, { type: 'insert', text: single })
      syncBottomText()
      if (bottomInputPrompt?.autocomplete) scheduleBottomFetch()
      else updateBottomPlaceholder()
    }

    const onKeydown = (event: KeyboardEvent): void => {
      if (event.isComposing || event.keyCode === 229) return
      const keypress = keyboardEventToKeypress(event)
      if (!keypress || !bus) return
      // Accessibility: Tab on an empty line has nothing to complete — allow
      // the browser's default focus traversal instead of trapping the key.
      if (keypress.key === 'tab' && !(session && editorText(session.editorState).trim())) return
      event.preventDefault()
      bus.keypress(keypress)
    }

    const onInput = (event: Event): void => {
      const target = event.target as HTMLTextAreaElement
      const value = target.value
      target.value = ''
      if (value && bus && !(event as InputEvent).isComposing) {
        for (const key of textToKeypresses(value)) bus.keypress(key)
      }
    }

    const onCompositionend = (event: CompositionEvent): void => {
      const target = event.target as HTMLTextAreaElement
      target.value = ''
      if (event.data && bus) {
        for (const key of textToKeypresses(event.data)) bus.keypress(key)
      }
    }

    const onPaste = (event: ClipboardEvent): void => {
      event.preventDefault()
      const text = event.clipboardData?.getData('text/plain') ?? ''
      if (!text || !bus) return
      const lines = text.split(/\r?\n/)
      lines.forEach((line, index) => {
        for (const key of textToKeypresses(line)) bus!.keypress(key)
        if (index < lines.length - 1) {
          bus!.keypress({ key: 'enter', sequence: '\r', modifiers: { ctrl: false, alt: false, shift: false, meta: false } })
        }
      })
    }

    const printWelcome = (): void => {
      if (!screen) return
      const welcome = props.welcome as WelcomeSource
      if (welcome === false) return
      if (typeof welcome === 'string') {
        screen.appendText(welcome)
        return
      }
      // Async sources (function / file / url) resolve before printing; fall back to the default on error.
      void resolveWelcome(welcome)
        .then((text) => {
          if (!screen || !alive || text === null || text === undefined) return
          screen.appendText(text)
          screen.flush()
        })
        .catch((error) => {
          console.error('[vsemstroka-vue] welcome 加载失败，使用默认欢迎信息:', error)
          if (!screen || !alive) return
          screen.appendText(UI_MESSAGES.welcomeFallback)
          screen.flush()
        })
    }

    const loop = async (): Promise<void> => {
      if (!session || !api) return
      const commandListener = instance?.vnode.props?.onCommand as
        | ((args: string[], api: CommandApi) => unknown)
        | Array<(args: string[], api: CommandApi) => unknown>
        | undefined
      const hasCommandListener = Boolean(commandListener)
      while (alive) {
        let line: string | null
        try {
          line = await session.readline()
        } catch {
          // A prompt (api.input/password/...) started before the loop and owns
          // the input line; wait for it to finish, then take the line back.
          await new Promise((resolve) => setTimeout(resolve, 0))
          continue
        }
        if (!alive) break
        if (line === null) continue
        const args = kernel.splitCommand(line)
        // Await async @command handlers before re-engaging readline: the loop
        // and a running prompt (api.input/autocomplete…) must never both wait
        // on the bus, or keystrokes alternate between the prompt and the
        // input line below.
        // A user @command handler that throws must never kill the loop: report
        // the error and keep reading the next line.
        try {
          if (commandListener) {
            const listeners = Array.isArray(commandListener) ? commandListener : [commandListener]
            for (const listener of listeners) {
              if (!alive) break
              const result = listener(args, api)
              if (result instanceof Promise) await result
            }
            if (!alive) break
          }
          if (props.handler) {
            await props.handler(args, api)
          } else if (!hasCommandListener && todoCommands) {
            await todoCommands.handle(line)
          }
        } catch (error) {
          if (isPromptCancelled(error)) {
            api.print(`✖ ${UI_MESSAGES.cancelled} (${(error as { reason: string }).reason})`, { dim: true })
          } else {
            api.print(`✖ ${UI_MESSAGES.commandError}: ${error instanceof Error ? error.message : String(error)}`, {
              fg: '#ff5f5f',
            })
          }
          if (!alive) break
        }
        if (line.trim() === 'exit') {
          api.print(UI_MESSAGES.goodbye)
          emit('exit')
          break
        }
        await nextTick()
      }
    }

    // --- Container auto-fit -------------------------------------------------
    // Measure the monospace character cell with a hidden probe element, then
    // translate container size into columns/rows. Throttled and only applied
    // on actual changes so a prompt's active block is not disturbed by noise.
    let resizeObserver: ResizeObserver | null = null
    let fitTimer: ReturnType<typeof setTimeout> | null = null

    const fitToContainer = (): void => {
      const host = screenHost.value
      const rootEl = terminalRoot.value
      if (!screen || !host || !rootEl || !alive) return
      // Row height: measure an actually rendered .vs-row first — that is the
      // exact height the screen occupies. A probe must inherit the terminal's
      // line-height too (default `normal` under-measures vs the 1.45em rows,
      // which used to make computed rows larger every tick → runaway growth).
      let lineHeight = 0
      const existingRow = host.querySelector('.vs-row') as HTMLElement | null
      if (existingRow) lineHeight = existingRow.getBoundingClientRect().height
      const probe = document.createElement('span')
      probe.style.cssText =
        'position:absolute;visibility:hidden;white-space:pre;font:inherit;'
      probe.textContent = '0'.repeat(10)
      host.appendChild(probe)
      const cellWidth = probe.getBoundingClientRect().width / 10
      if (!lineHeight) {
        const probeLine = document.createElement('div')
        probeLine.style.cssText =
          'position:absolute;visibility:hidden;font:inherit;line-height:inherit;'
        probeLine.textContent = 'X'
        host.appendChild(probeLine)
        lineHeight = probeLine.getBoundingClientRect().height
        probeLine.remove()
      }
      probe.remove()
      const hostRect = host.getBoundingClientRect()
      // Zero-sized container (hidden / not laid out / test environment) carries
      // no usable measurement — keep the explicit columns/rows props.
      if (hostRect.width <= 0) return
      // Available height comes from the terminal root's content box, not from
      // the screen host: the host is sized by the rendered rows themselves, so
      // measuring it would feed our own resize back into the next calculation.
      const rootStyle = getComputedStyle(rootEl)
      const padY =
        (parseFloat(rootStyle.paddingTop) || 0) +
        (parseFloat(rootStyle.paddingBottom) || 0)
      let chrome = padY
      const bottomBar = rootEl.querySelector('.vs-bottom-bar') as HTMLElement | null
      if (bottomBar) {
        const barStyle = getComputedStyle(bottomBar)
        chrome +=
          bottomBar.getBoundingClientRect().height +
          (parseFloat(barStyle.marginTop) || 0)
      }
      const available = rootEl.clientHeight - chrome
      if (available <= 0) return
      const { columns, rows } = kernel.computeFit({
        width: hostRect.width,
        height: available,
        cellWidth,
        lineHeight,
      })
      if (columns !== screen.columns || rows !== screen.rows) {
        screen.resize(columns, rows)
      }
    }

    const setupAutoFit = (): void => {
      if (!props.autoFit || typeof ResizeObserver !== 'function') return
      resizeObserver = new ResizeObserver(() => {
        if (fitTimer) return
        fitTimer = setTimeout(() => {
          fitTimer = null
          fitToContainer()
        }, 100)
      })
      resizeObserver.observe(screenHost.value!)
      // Initial fit once layout has settled.
      setTimeout(fitToContainer, 0)
    }

    const teardownAutoFit = (): void => {
      resizeObserver?.disconnect()
      resizeObserver = null
      if (fitTimer) {
        clearTimeout(fitTimer)
        fitTimer = null
      }
    }

    onMounted(async () => {
      if (props.injectStyles) ensureStyles()
      if (!screenHost.value) return
      alive = true
      screen = new DomScreen({
        container: screenHost.value,
        columns: props.columns,
        rows: props.rows,
      })
      setupAutoFit()
      bus = new EventBus()
      history = new BrowserHistory({ storageKey: props.historyKey })
      await history.load()
      if (!alive || !screen || !bus) return

      completion = new CompletionRegistry()
      completion.register(createCommandSource(props.commands as string[], 50))
      const hotwordMode = props.hotwordMode
      if (hotwordMode === 'always') {
        completion.register(createHotwordSource('hotwords', props.hotwords as string[], 100))
      } else {
        // Default: hotwords are suggested as the second word onwards, never
        // overriding the first-word command suggestion.
        completion.register(createHotwordSource(
          'hotwords',
          props.hotwords as string[],
          100,
          { requirePrevToken: true },
        ))
      }

      // @completion event: user callback receives typed words + current prefix
      // and returns suggestions for the next word. It fully replaces the
      // built-in command/hotword sources.
      const completionFn = instance?.vnode.props?.onCompletion as CompletionFn | undefined
      if (props.suggest || completionFn) {
        completion.unregister('commands')
        completion.unregister('hotwords')
      }
      if (completionFn) {
        const source: CompletionSource = {
          name: 'custom-event',
          priority: 1000,
          suggest: (input, cursor) => {
            const { prefix } = kernel.tokenAtCursor(input, cursor)
            const text = input.slice(0, cursor)
            const args = kernel.splitCommand(text.slice(0, text.length - prefix.length))
            const result = completionFn(args, prefix)
            const items = Array.isArray(result) ? result : []
            return items.map((item) => (typeof item === 'string' ? { label: item } : item))
          },
        }
        completion.register(source)
      }
      if (props.suggest) {
        // Legacy prop callback takes precedence over the built-in sources.
        const suggestFn = props.suggest as SuggestFn
        const source: CompletionSource = {
          name: 'custom',
          priority: 1001,
          suggest: (input, cursor) =>
            suggestFn(input, cursor).map((item) =>
              typeof item === 'string' ? { label: item } : item,
            ),
        }
        completion.register(source)
      }

      session = new ReadlineSession(screen.asCoordinator(), bus, {
        prompt: props.prompt,
        history: history.history,
        completion,
        theme: {
          promptStyle: { fg: '#00d7af', bold: true },
          ghostStyle: { dim: true, fg: 245 },
          hintStyle: { dim: true },
        },
      })
      const hooks: CommandApiHooks = isBottom()
        ? { input: bottomInputHook, password: bottomPasswordHook, cascader: bottomCascaderHook, rate: bottomRateHook, slider: bottomSliderHook }
        : {}
      api = createCommandApi(bus, screen, hooks)
      todoCommands = createTodoCommands(api)
      // WASM kernel upgrade: WASI compatibility floor + custom `host.*` imports
      // bound to CommandApi. Does not block the ready event or the readline loop.
      void createKernel({
        print: (text) => api?.print(text),
        prompt: async (kind, message, payload) => {
          const current = api
          if (!current) return ''
          let opts: Record<string, unknown> = {}
          try {
            opts = JSON.parse(payload) as Record<string, unknown>
          } catch {
            // plain payload
          }
          switch (kind) {
            case PROMPT_KIND.SELECT:
              return current.select(message, (opts.items as string[]) ?? [], opts as { defaultValue?: string })
            case PROMPT_KIND.CONFIRM:
              return String(await current.confirm(message, opts as { defaultValue?: boolean }))
            case PROMPT_KIND.INPUT:
              return current.input(message, opts as never)
            case PROMPT_KIND.PASSWORD:
              return current.password(message, opts as never)
            default:
              return ''
          }
        },
        publish: (name, payload) => api?.publish(name, payload),
        subscribe: (name, handler) => api?.subscribe(name, handler) ?? (() => {}),
      }).then((k) => {
        if (alive) kernel = k
      })
      printWelcome()
      emit('ready', api)
      if (props.autoFocus) focusInput()
      if (isBottom()) {
        // Chat mode: no readline loop; bottomSuggestion() reads `completion`
        // directly. Only prompt components (select/confirm…) consume the bus.
        updateBottomPlaceholder()
        return
      }
      void loop()
    })

    onBeforeUnmount(() => {
      alive = false
      teardownAutoFit()
      bus?.clear()
      // Write pending debounced history once; explicit flush instead of a
      // blocking write on every unmount.
      void history?.flush()
      screen?.dispose()
      screen = null
      bus = null
      session = null
      api = null
    })

    expose({
      focus: focusInput,
      print: (text: string, style?: Style) => api?.print(text, style),
      submit: (line: string) => {
        if (!bus) return
        for (const key of textToKeypresses(line)) bus.keypress(key)
        bus.keypress({ key: 'enter', sequence: '\r', modifiers: { ctrl: false, alt: false, shift: false, meta: false } })
      },
      get api(): CommandApi | null { return api },
      get screen(): DomScreen | null { return screen },
      get bus(): EventBus | null { return bus },
      get todos(): TodoItem[] { return todoCommands?.todos ?? [] },
      get kernelBackend(): 'js' | 'wasm' { return kernel.backend },
    })

    return () => {
      const commonInput = {
        ref: inputEl,
        autocomplete: 'off',
        autocorrect: 'off',
        autocapitalize: 'off',
        spellcheck: false,
        'aria-label': 'VsemStroka command input',
      }
      if (isBottom()) {
        // Bottom mode: single-line input pinned below the output area, with an
        // Element-Plus style panel while an autocomplete/cascader prompt is
        // active.
        const ac = bottomInputPrompt?.autocomplete
        const cascade = bottomInputPrompt?.cascader
        const showPanel = Boolean(ac) && (bottomSuggestions.value.length > 0 || bottomLoading.value || editorText(bottomState).length > 0)
        const panelChildren: ReturnType<typeof h>[] = []
        if (showPanel && ac) {
          if (ac.header) panelChildren.push(h('div', { class: 'vs-suggest-header' }, ac.header))
          bottomSuggestions.value.forEach((item, index) => {
            const active = index === bottomActiveIndex.value
            const content = ac.renderItem
              ? ac.renderItem(item, active)
              : [
                  h('span', { class: 'vs-suggest-label' }, item.label ?? item.value),
                  item.hint ? h('span', { class: 'vs-suggest-hint' }, item.hint) : null,
                ]
            panelChildren.push(h('div', {
              class: ['vs-suggest-item', active ? 'active' : ''],
              onClick: (e: MouseEvent) => {
                e.stopPropagation()
                bottomActiveIndex.value = index
                applyBottomSuggestion(item)
                focusInput()
              },
            }, content as never))
          })
          if (bottomLoading && bottomLoading.value && !ac.hideLoading) {
            panelChildren.push(h('div', { class: 'vs-suggest-loading' }, ac.loadingText))
          }
          if (!bottomLoading.value && bottomSuggestions.value.length === 0 && editorText(bottomState).length > 0) {
            panelChildren.push(h('div', { class: 'vs-suggest-empty' }, '(无匹配建议)'))
          }
          if (ac.footer) panelChildren.push(h('div', { class: 'vs-suggest-footer' }, ac.footer))
        }
        // Cascader panel: one column per open level; clicking a row selects
        // it (descending into branches, submitting leaves).
        if (cascade) {
          const cascadeColumns = h('div', { class: 'vs-cascader-columns' },
            bottomCascaderLevels.value.map((level, levelIndex) =>
              h('div', { class: 'vs-cascader-column' },
                level.options.map((option, index) => {
                  const active = index === level.activeIndex
                  const branch = Boolean(option.children && option.children.length > 0)
                  return h('div', {
                    class: ['vs-cascader-item', active ? 'active' : ''],
                    onClick: (e: MouseEvent) => {
                      e.stopPropagation()
                      level.activeIndex = index
                      bottomCascaderLevels.value = [...bottomCascaderLevels.value]
                      bottomCascaderEnter()
                      focusInput()
                    },
                  }, [
                    h('span', { class: 'vs-cascader-label' }, option.label),
                    option.hint ? h('span', { class: 'vs-suggest-hint' }, option.hint) : null,
                    branch ? h('span', { class: 'vs-cascader-arrow' }, '›') : null,
                  ])
                }))))
          panelChildren.push(cascadeColumns)
          panelChildren.push(h('div', { class: 'vs-suggest-footer' },
            `↑↓ 选择 · →/Enter 进入 · ←/Backspace 返回${bottomCascaderPath.value.length > 0 ? ` · 已选: ${bottomCascaderPath.value.map((o) => o.label).join(cascade.separator)}` : ''}`))
        }
        // Rate panel: clickable stars + caption, mirroring the terminal rows.
        const rateCfg = bottomInputPrompt?.rate
        if (rateCfg) {
          const value = bottomRateValue.value
          const EPS = 1e-9
          const filled = Math.floor(value + EPS)
          const half = value - filled >= 0.5 - EPS && value - filled < 1 - EPS
          const colorList = rateCfg.colors ?? DEFAULT_RATE_COLORS
          const rateColorFor = (starValue: number): string => {
            const low = Math.max(1, Math.floor(rateCfg.max / 3))
            const mid = Math.max(2, Math.floor((rateCfg.max * 2) / 3))
            if (starValue <= low) return colorList[0]
            if (starValue <= mid) return colorList[1]
            return colorList[2]
          }
          const stars = Array.from({ length: rateCfg.max }, (_, index) => {
            const starValue = index + 1
            const isFilled = starValue <= filled
            const isHalf = !isFilled && half && starValue === filled + 1
            const glyph = isHalf ? '◐' : isFilled ? '★' : '☆'
            return h('span', {
              class: ['vs-rate-star', isFilled || isHalf ? 'filled' : ''],
              style: { color: isFilled || isHalf ? rateColorFor(starValue) : rateCfg.voidColor },
              onClick: (e: MouseEvent) => {
                e.stopPropagation()
                const current = bottomRateValue.value
                // Same star: toggle down to the previous half/whole step.
                bottomRateValue.value = current === starValue
                  ? Math.max(0, starValue - rateCfg.step)
                  : starValue
                bottomRateError.value = ''
                focusInput()
              },
            }, glyph)
          })
          // The current score is always shown after the stars so arrow-key
          // users never have to guess; captions render after it.
          const scoreLabel = value.toFixed(1)
          const caption = rateCfg.showText
            ? rateCfg.textsFn
              ? rateCfg.textsFn(value)
              : (rateCfg.texts ?? DEFAULT_RATE_TEXTS)[Math.min(Math.max(Math.ceil(value - EPS), 1), (rateCfg.texts ?? DEFAULT_RATE_TEXTS).length) - 1] ?? ''
            : rateCfg.showScore
              ? (typeof rateCfg.showScore === 'string' ? rateCfg.showScore : rateCfg.scoreTemplate).replace('{value}', scoreLabel)
              : ''
          panelChildren.push(h('div', { class: 'vs-rate-row' }, [
            ...stars,
            h('span', { class: 'vs-rate-score' }, scoreLabel),
            caption ? h('span', { class: 'vs-rate-caption' }, caption) : null,
            bottomRateDraft.value ? h('span', { class: 'vs-rate-draft' }, `${UI_MESSAGES.typedDraft}: ${bottomRateDraft.value}▏`) : null,
          ]))
          panelChildren.push(h('div', { class: 'vs-suggest-footer' },
            `←→/↑↓（步进 ${rateCfg.step}）· 直接输入分数 · Enter 确认${bottomRateError.value ? ` · ${bottomRateError.value}` : ''}`))
        }
        const showCascaderPanel = Boolean(cascade)
        const showRatePanel = Boolean(rateCfg)
        // Slider panel: a real DOM track with clickable positions.
        const sliderCfg = bottomInputPrompt?.slider
        if (sliderCfg) {
          const min = sliderCfg.min
          const max = sliderCfg.max
          const span = Math.max(1e-9, max - min)
          const lo = sliderCfg.range ? bottomSliderLo.value : min
          const hi = sliderCfg.range ? bottomSliderHi.value : bottomSliderHi.value
          const pct = (n: number): number => ((n - min) / span) * 100
          const fmt = (n: number): string => {
            const rounded = Number(n.toFixed(10))
            return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
          }
          const handle = (value: number, isActive: boolean) => h('div', {
            class: ['vs-slider-handle', isActive ? 'active' : ''],
            style: { left: `${pct(value)}%` },
            onClick: (e: MouseEvent) => {
              e.stopPropagation()
              if (sliderCfg.range) {
                bottomSliderActive.value = value === bottomSliderLo.value ? 0 : 1
                focusInput()
              }
            },
          })
          const trackClick = (e: MouseEvent): void => {
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
            const value = min + ratio * span
            if (sliderCfg.range) {
              // Click near a handle selects it; otherwise move the nearest one.
              const distLo = Math.abs(value - bottomSliderLo.value)
              const distHi = Math.abs(value - bottomSliderHi.value)
              bottomSliderActive.value = distLo <= distHi ? 0 : 1
            }
            bottomSliderSet(value, true)
            bottomSliderDraft.value = ''
            focusInput()
          }
          panelChildren.push(h('div', { class: 'vs-slider-value' },
            sliderCfg.range
              ? `${fmt(bottomSliderLo.value)} - ${fmt(bottomSliderHi.value)}${sliderCfg.unit}`
              : `${fmt(bottomSliderHi.value)}${sliderCfg.unit}`))
          panelChildren.push(h('div', {
            class: 'vs-slider-track',
            onClick: trackClick,
          }, [
            h('div', { class: 'vs-slider-fill', style: { left: `${pct(lo)}%`, width: `${pct(hi) - pct(lo)}%` } }),
            ...(sliderCfg.range ? [handle(bottomSliderLo.value, bottomSliderActive.value === 0)] : []),
            handle(hi, sliderCfg.range ? bottomSliderActive.value === 1 : true),
          ]))
          if (sliderCfg.range) {
            panelChildren.push(h('div', { class: 'vs-suggest-footer' },
              `${UI_MESSAGES.sliderSwap} ${bottomSliderActive.value === 0 ? UI_MESSAGES.sliderLeftHandle : UI_MESSAGES.sliderRightHandle}：${fmt(bottomSliderActiveValue())}${sliderCfg.unit}`))
          }
          if (bottomSliderDraft.value) {
            panelChildren.push(h('div', { class: 'vs-slider-draft' }, `${UI_MESSAGES.typedDraft}: ${bottomSliderDraft.value}▏`))
          }
          if (bottomSliderError.value) {
            panelChildren.push(h('div', { class: 'vs-slider-error' }, bottomSliderError.value))
          }
          panelChildren.push(h('div', { class: 'vs-suggest-footer' },
            UI_MESSAGES.sliderHint
              .replace('{step}', fmt(sliderCfg.step))
              .replace('{range}', sliderCfg.range ? UI_MESSAGES.sliderRangeHint : '')))
        }
        const showSliderPanel = Boolean(sliderCfg)
        return h('div', {
          ref: terminalRoot,
          class: 'vsemstroka-terminal vs-bottom',
          style: { background: props.background, color: props.color },
          tabindex: -1,
          onClick: (e: MouseEvent) => {
            if ((e.target as HTMLElement).closest('.vs-bottom-input')) return
            focusInput()
          },
        }, [
          h('div', { ref: screenHost }),
          h('div', { class: 'vs-bottom-bar' }, [
            showPanel && ac ? h('div', { class: 'vs-bottom-suggestions' }, panelChildren) : null,
            showCascaderPanel ? h('div', { class: 'vs-bottom-suggestions vs-bottom-cascader' }, panelChildren) : null,
            showRatePanel ? h('div', { class: 'vs-bottom-suggestions vs-bottom-rate' }, panelChildren) : null,
            showSliderPanel ? h('div', { class: 'vs-bottom-suggestions vs-bottom-slider' }, panelChildren) : null,
            h('span', { class: 'vs-bottom-prompt' }, props.prompt),
            h('textarea', {
              ...commonInput,
              class: 'vs-bottom-input',
              rows: 1,
              placeholder: bottomPlaceholder.value,
              value: bottomText.value,
              onKeydown: onBottomKeydown,
              onInput: onBottomInput,
              onSelect: onBottomSelect,
              onPaste: onBottomPaste,
            }),
          ]),
        ])
      }
      return h('div', {
        ref: terminalRoot,
        class: 'vsemstroka-terminal',
        style: { background: props.background, color: props.color },
        tabindex: -1,
        onClick: focusInput,
      }, [
        h('div', { ref: screenHost }),
        h('textarea', {
          ...commonInput,
          class: 'vsemstroka-input',
          onKeydown,
          onInput,
          onCompositionend,
          onPaste,
        }),
      ])
    }
  },
})
