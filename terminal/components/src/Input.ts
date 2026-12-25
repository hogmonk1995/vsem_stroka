import { Box, Text, type KeypressEvent } from '@vsemstroka/core'
import {
  applyAction,
  createEditorState,
  editorText,
  keyToAction,
  LineRenderer,
  TabCompleter,
  type CompletionRegistry,
  type EditorState,
} from '@vsemstroka/readline'
import { defineComponent, h, onUnmounted, ref } from '@vue/runtime-core'
import { cancelFromKey, usePromptContext, type PromptHandle, type PromptKeyResult } from './context.js'

export interface InputProps {
  message: string
  initialValue?: string
  required?: boolean
  validate?: (value: string) => string | true
  completion?: CompletionRegistry
  ghost?: boolean
  prompt?: string
  /** Render typed characters as the mask character (password mode). */
  masked?: boolean
  /** Character shown for each typed character in masked mode. Default `*`. */
  maskChar?: string
}

/** Text input prompt; reuses the readline pure editing core and LineRenderer. */
export const Input = defineComponent({
  name: 'Input',
  props: {
    message: { type: String, required: true },
    initialValue: { type: String, default: '' },
    required: { type: Boolean, default: false },
    validate: { type: Function, default: undefined },
    completion: { type: Object, default: undefined },
    ghost: { type: Boolean, default: true },
    prompt: { type: String, default: '❯ ' },
    masked: { type: Boolean, default: false },
    maskChar: { type: String, default: '*' },
  },
  setup(props) {
    const ctx = usePromptContext()
    const owner = ctx.coordinator.acquireLineOwner()
    const state = ref<EditorState>(createEditorState(props.initialValue))
    const error = ref('')
    const submitted = ref<string | null>(null)
    const cancelled = ref(false)
    const lineRenderer = new LineRenderer()
    const completer = new TabCompleter()

    const drawLine = (): void => {
      if (!owner?.isActive) return
      const completion = props.completion as CompletionRegistry | undefined
      // Masked mode never shows ghost suggestions.
      const ghost = !props.masked && props.ghost && completion && !completer.isActive
        ? (completion.ghost(editorText(state.value), state.value.cursor)?.insert ?? '')
        : ''
      const rendered: EditorState = props.masked
        ? { ...state.value, chars: state.value.chars.map(() => props.maskChar ?? '*') }
        : state.value
      const { cells, cursorX } = lineRenderer.render(props.prompt, rendered, ghost, {
        ghostStyle: { dim: true, fg: 245 },
      })
      owner.setLines([cells])
      owner.setCursor(cursorX, 0)
    }
    drawLine()
    onUnmounted(() => owner?.release())

    const handleKey: PromptHandle<string>['handleKey'] = (event: KeypressEvent): PromptKeyResult<string> => {
      if (submitted.value !== null || cancelled.value) return { status: 'pending' }
      const cancel = cancelFromKey(event)
      if (cancel) {
        const restored = completer.cancel(state.value)
        if (restored) {
          state.value = restored
          drawLine()
          return { status: 'pending' }
        }
        cancelled.value = true
        owner?.release()
        return { status: 'cancel', reason: cancel }
      }
      if (event.key === 'enter') {
        const value = editorText(state.value)
        if (props.required && value.trim().length === 0) {
          error.value = '此项为必填'
          drawLine()
          return { status: 'pending' }
        }
        const validate = props.validate as ((value: string) => string | true) | undefined
        if (validate) {
          const result = validate(value)
          if (typeof result === 'string') {
            error.value = result
            drawLine()
            return { status: 'pending' }
          }
        }
        submitted.value = value
        owner?.release()
        return { status: 'submit', value }
      }
      if (event.key === 'tab' && props.completion) {
        const result = completer.handleTab(state.value, props.completion as CompletionRegistry, {
          reverse: event.modifiers.shift,
        })
        if (result.kind === 'cycle') {
          state.value = result.state
          error.value = ''
          drawLine()
        }
        return { status: 'pending' }
      }
      const action = keyToAction(event)
      if (action) {
        state.value = applyAction(state.value, action)
        error.value = ''
        completer.reset()
        drawLine()
      }
      return { status: 'pending' }
    }

    return { handleKey, error, submitted, cancelled }
  },
  render() {
    const { message, masked, maskChar } = this.$props
    const { error, submitted, cancelled } = this
    if (submitted !== null) {
      // Masked mode never echoes the submitted value.
      const echo = masked ? maskChar.repeat(submitted.length) : submitted
      return h(Box, { direction: 'column' }, {
        default: () => [h(Text, { fg: '#00d7af', bold: true }, () => `✔ ${message} ${echo}`)],
      })
    }
    if (cancelled) {
      return h(Box, { direction: 'column' }, {
        default: () => [h(Text, { dim: true }, () => `✖ ${message} Cancelled`)],
      })
    }
    const lines = [h(Text, { fg: '#5fafff', bold: true }, () => `? ${message}`)]
    if (error) lines.push(h(Text, { fg: '#ff5f5f' }, () => `  ${error}`))
    return h(Box, { direction: 'column' }, { default: () => lines })
  },
})
