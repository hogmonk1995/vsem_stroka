import { Box, Text, type KeypressEvent } from '@vsemstroka/core'
import { defineComponent, h, ref } from '@vue/runtime-core'
import { cancelFromKey, type PromptHandle, type PromptKeyResult } from './context.js'

export interface ConfirmProps {
  message: string
  defaultValue?: boolean
}

const CANCELLED = Symbol('cancelled')

/** y/n/Enter confirmation; Enter selects `defaultValue` (default true). */
export const Confirm = defineComponent({
  name: 'Confirm',
  props: {
    message: { type: String, required: true },
    defaultValue: { type: Boolean, default: true },
  },
  setup(props) {
    const answer = ref<boolean | typeof CANCELLED | null>(null)

    const handleKey: PromptHandle<boolean>['handleKey'] = (event: KeypressEvent): PromptKeyResult<boolean> => {
      if (answer.value !== null) return { status: 'pending' }
      const cancel = cancelFromKey(event)
      if (cancel) {
        answer.value = CANCELLED
        return { status: 'cancel', reason: cancel }
      }
      if (event.key === 'enter') {
        answer.value = props.defaultValue
        return { status: 'submit', value: props.defaultValue }
      }
      if (event.key === 'y') {
        answer.value = true
        return { status: 'submit', value: true }
      }
      if (event.key === 'n') {
        answer.value = false
        return { status: 'submit', value: false }
      }
      return { status: 'pending' }
    }

    return { handleKey, answer }
  },
  render() {
    const props = this.$props
    const answer = this.answer
    const suffix = props.defaultValue === false ? '(y/N)' : '(Y/n)'
    if (answer === true || answer === false) {
      return h(Box, { direction: 'column' }, {
        default: () => [
          h(Text, { fg: '#00d7af', bold: true }, () => `✔ ${props.message} ${answer ? 'Yes' : 'No'}`),
        ],
      })
    }
    if (answer === CANCELLED) {
      return h(Box, { direction: 'column' }, {
        default: () => [h(Text, { dim: true }, () => `✖ ${props.message} Cancelled`)],
      })
    }
    return h(Box, { direction: 'column' }, {
      default: () => [
        h(Text, { fg: '#5fafff', bold: true }, () => `? ${props.message} ${suffix}`),
      ],
    })
  },
})
