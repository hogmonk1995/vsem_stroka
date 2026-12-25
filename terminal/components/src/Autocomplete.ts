import { Box, Text, type KeypressEvent } from '@vsemstroka/core'
import {
  applyAction,
  createEditorState,
  editorText,
  keyToAction,
  type EditorState,
} from '@vsemstroka/readline'
import { type VNode, defineComponent, h, onUnmounted, ref } from '@vue/runtime-core'
import { cancelFromKey, type PromptHandle, type PromptKeyResult } from './context.js'

/** One suggestion row: `value` is submitted, `label`/`hint` customize the display. */
export interface AutocompleteSuggestion {
  value: string
  label?: string
  hint?: string
}

/**
 * Element-Plus style `querySearch(queryString, cb)`: called after the user
 * stops typing (debounced); invoke `cb` with the suggestion list (sync or
 * async — remote search works by calling cb later).
 */
export type QuerySearchFn = (
  queryString: string,
  cb: (items: Array<string | AutocompleteSuggestion>) => void,
) => void

export interface AutocompleteProps {
  message: string
  querySearch: QuerySearchFn
  /** Debounce in ms before invoking querySearch. Default `300`. */
  debounce?: number
  /** Hide the loading row while fetching suggestions. Default `false`. */
  hideLoading?: boolean
  /** Text shown while loading. Default `加载中…`. */
  loadingText?: string
  /** Optional header line rendered above the suggestion list. */
  header?: string
  /** Optional footer line rendered below the suggestion list. */
  footer?: string
  /** Custom suggestion template (Element-Plus default slot): returns row content. */
  renderItem?: (item: AutocompleteSuggestion, active: boolean) => unknown
  initialValue?: string
  required?: boolean
  validate?: (value: string) => string | true
}

export function normalizeSuggestion(item: string | AutocompleteSuggestion): AutocompleteSuggestion {
  return typeof item === 'string' ? { value: item } : item
}

function defaultItemText(item: AutocompleteSuggestion, active: boolean): string {
  const label = item.label ?? item.value
  return `${active ? '❯' : ' '} ${label}${item.hint ? ` — ${item.hint}` : ''}`
}

/**
 * Autocomplete text input (mirrors Element-Plus Autocomplete): debounced
 * querySearch suggestions, arrow-key navigation, loading state, custom
 * header/footer and custom item templates.
 */
export const Autocomplete = defineComponent({
  name: 'Autocomplete',
  props: {
    message: { type: String, required: true },
    querySearch: { type: Function, required: true },
    debounce: { type: Number, default: 300 },
    hideLoading: { type: Boolean, default: false },
    loadingText: { type: String, default: '加载中…' },
    header: { type: String, default: undefined },
    footer: { type: String, default: undefined },
    renderItem: { type: Function, default: undefined },
    initialValue: { type: String, default: '' },
    required: { type: Boolean, default: false },
    validate: { type: Function, default: undefined },
  },
  setup(props) {
    const state = ref<EditorState>(createEditorState(props.initialValue))
    const suggestions = ref<AutocompleteSuggestion[]>([])
    const activeIndex = ref(0)
    const loading = ref(false)
    const error = ref('')
    const submitted = ref<string | null>(null)
    const cancelled = ref(false)

    let timer: ReturnType<typeof setTimeout> | null = null
    let token = 0

    const clearTimer = (): void => {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    }
    onUnmounted(clearTimer)

    const scheduleFetch = (): void => {
      clearTimer()
      const current = ++token
      timer = setTimeout(() => {
        timer = null
        if (!props.hideLoading) loading.value = true
        const cb = (items: Array<string | AutocompleteSuggestion>): void => {
          // Stale responses (older than the latest keystroke) are discarded.
          if (current !== token) return
          loading.value = false
          suggestions.value = items.map(normalizeSuggestion)
          activeIndex.value = 0
        }
        const result = (props.querySearch as QuerySearchFn)(editorText(state.value), cb) as unknown
        // Promise-style querySearch without cb: fall back to the resolved array.
        if (
          result !== null && typeof result === 'object' &&
          typeof (result as Promise<unknown>).then === 'function'
        ) {
          void (result as Promise<Array<string | AutocompleteSuggestion>>).then(cb)
        }
      }, Math.max(0, props.debounce))
    }

    const applySuggestionToInput = (item: AutocompleteSuggestion): void => {
      state.value = applyAction(state.value, {
        type: 'set',
        text: item.value,
        cursor: [...item.value].length,
      })
    }

    const handleKey: PromptHandle<string>['handleKey'] = (event: KeypressEvent): PromptKeyResult<string> => {
      if (submitted.value !== null || cancelled.value) return { status: 'pending' }
      const cancel = cancelFromKey(event)
      if (cancel) {
        clearTimer()
        cancelled.value = true
        return { status: 'cancel', reason: cancel }
      }
      const list = suggestions.value
      switch (event.key) {
        case 'up':
          if (list.length > 0) {
            activeIndex.value = (activeIndex.value - 1 + list.length) % list.length
            applySuggestionToInput(list[activeIndex.value]!)
            suggestions.value = [...list]
          }
          return { status: 'pending' }
        case 'down':
          if (list.length > 0) {
            activeIndex.value = (activeIndex.value + 1) % list.length
            applySuggestionToInput(list[activeIndex.value]!)
            suggestions.value = [...list]
          }
          return { status: 'pending' }
        case 'enter': {
          // Element-Plus semantics: with an open suggestion panel, Enter picks
          // the highlighted suggestion; otherwise the raw input is submitted.
          const list = suggestions.value
          if (list.length > 0 && !loading.value) {
            applySuggestionToInput(list[activeIndex.value]!)
          }
          const value = editorText(state.value)
          if (props.required && value.trim().length === 0) {
            error.value = '此项为必填'
            return { status: 'pending' }
          }
          const validate = props.validate as ((value: string) => string | true) | undefined
          if (validate) {
            const result = validate(value)
            if (typeof result === 'string') {
              error.value = result
              return { status: 'pending' }
            }
          }
          clearTimer()
          submitted.value = value
          return { status: 'submit', value }
        }
        default:
          break
      }
      // All remaining keys go through the readline action mapper: it handles
      // both printable chars and char-less editing keys (backspace, delete,
      // arrows, home/end, ctrl-word ops) — only return early when it maps to
      // nothing, so tab/esc-adjacent keys never re-trigger querySearch.
      const action = keyToAction(event)
      if (action) {
        state.value = applyAction(state.value, action)
        error.value = ''
        scheduleFetch()
      }
      return { status: 'pending' }
    }

    return { handleKey, state, suggestions, activeIndex, loading, error, submitted, cancelled }
  },
  render() {
    const { message, header, footer, loadingText, hideLoading, renderItem } = this.$props
    const { state, suggestions, activeIndex, loading, error, submitted, cancelled } = this
    const editorState = state as unknown as EditorState
    const text = editorText(editorState)
    if (submitted !== null) {
      return h(Box, { direction: 'column' }, {
        default: () => [h(Text, { fg: '#00d7af', bold: true }, () => `✔ ${message} ${submitted}`)],
      })
    }
    if (cancelled) {
      return h(Box, { direction: 'column' }, {
        default: () => [h(Text, { dim: true }, () => `✖ ${message} Cancelled`)],
      })
    }
    // Input line with an inline caret marker at the cursor position.
    const chars = [...text]
    const cursor = Math.min(editorState.cursor, chars.length)
    const inputLine = `${chars.slice(0, cursor).join('')}▏${chars.slice(cursor).join('')}`
    const lines: VNode[] = [
      h(Text, { fg: '#5fafff', bold: true }, () => `? ${message} ${inputLine}`),
    ]
    if (error) lines.push(h(Text, { fg: '#ff5f5f' }, () => `  ${error}`))
    if (header) lines.push(h(Text, { dim: true }, () => `  ${header}`))
    suggestions.forEach((item, index) => {
      const active = index === activeIndex
      if (renderItem) {
        // Custom template: strings render as raw text rows, anything else
        // (VNode etc.) is passed through to the tree.
        const custom = renderItem(item, active)
        lines.push(typeof custom === 'string'
          ? h(Text, active ? { fg: '#00d7af', bold: true } : { dim: true }, () => custom)
          : custom as VNode)
      } else {
        lines.push(h(Text, active ? { fg: '#00d7af', bold: true } : { dim: true }, () =>
          defaultItemText(item, active)))
      }
    })
    if (loading && !hideLoading) {
      lines.push(h(Text, { dim: true }, () => `  ${loadingText}`))
    } else if (!loading && suggestions.length === 0 && text.length > 0) {
      lines.push(h(Text, { dim: true }, () => '  (无匹配建议)'))
    }
    if (footer) lines.push(h(Text, { dim: true }, () => `  ${footer}`))
    return h(Box, { direction: 'column' }, { default: () => lines })
  },
})
