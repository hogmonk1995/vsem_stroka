import { Box, Text, type KeypressEvent } from '@vsemstroka/core'
import { computed, defineComponent, h, ref } from '@vue/runtime-core'
import { cancelFromKey, type PromptHandle, type PromptKeyResult } from './context.js'
import { normalizeItem, type SelectItem } from './Select.js'

export interface MultiSelectProps {
  message: string
  items: Array<string | SelectItem>
  defaultValues?: string[]
  required?: boolean
}

/** Multi-choice prompt: Space toggles selection, Enter confirms the selected values. */
export const MultiSelect = defineComponent({
  name: 'MultiSelect',
  props: {
    message: { type: String, required: true },
    items: { type: Array, required: true },
    defaultValues: { type: Array, default: () => [] },
    required: { type: Boolean, default: false },
  },
  setup(props) {
    const normalized = computed(() => (props.items as Array<string | SelectItem>).map(normalizeItem))
    const activeIndex = ref(0)
    const selected = ref<string[]>([...(props.defaultValues as string[])])
    const error = ref('')
    const submitted = ref<SelectItem[] | null>(null)
    const cancelled = ref(false)

    const handleKey: PromptHandle<string[]>['handleKey'] = (event: KeypressEvent): PromptKeyResult<string[]> => {
      if (submitted.value || cancelled.value) return { status: 'pending' }
      const cancel = cancelFromKey(event)
      if (cancel) {
        cancelled.value = true
        return { status: 'cancel', reason: cancel }
      }
      switch (event.key) {
        case 'up':
          if (normalized.value.length > 0) {
            activeIndex.value = (activeIndex.value - 1 + normalized.value.length) % normalized.value.length
          }
          return { status: 'pending' }
        case 'down':
          if (normalized.value.length > 0) {
            activeIndex.value = (activeIndex.value + 1) % normalized.value.length
          }
          return { status: 'pending' }
        case 'space': {
          const item = normalized.value[activeIndex.value]
          if (!item) return { status: 'pending' }
          if (selected.value.includes(item.value)) {
            selected.value = selected.value.filter((v) => v !== item.value)
          } else {
            selected.value = [...selected.value, item.value]
          }
          error.value = ''
          return { status: 'pending' }
        }
        case 'enter': {
          if (props.required && selected.value.length === 0) {
            error.value = '请至少选择一项'
            return { status: 'pending' }
          }
          submitted.value = normalized.value.filter((item) => selected.value.includes(item.value))
          return { status: 'submit', value: submitted.value.map((item) => item.value) }
        }
        default:
          return { status: 'pending' }
      }
    }

    return { handleKey, activeIndex, selected, error, submitted, cancelled }
  },
  render() {
    const { message } = this.$props
    const { activeIndex, selected, error, submitted, cancelled } = this
    const items = (this.$props.items as Array<string | SelectItem>).map(normalizeItem)
    if (submitted) {
      return h(Box, { direction: 'column' }, {
        default: () => [
          h(Text, { fg: '#00d7af', bold: true }, () =>
            `✔ ${message} ${submitted.length ? submitted.map((i) => i.label).join(', ') : '(none)'}`),
        ],
      })
    }
    if (cancelled) {
      return h(Box, { direction: 'column' }, {
        default: () => [h(Text, { dim: true }, () => `✖ ${message} Cancelled`)],
      })
    }
    const lines = [
      h(Text, { fg: '#5fafff', bold: true }, () => `◈ ${message}`),
      ...items.map((item, index) => {
        const checked = selected.includes(item.value)
        const active = index === activeIndex
        return h(Text, active ? { fg: '#00d7af', bold: true } : checked ? {} : { dim: true }, () =>
          `${active ? '❯' : ' '} ${checked ? '☑' : '☐'} ${item.label}`)
      }),
      ...(error ? [h(Text, { fg: '#ff5f5f' }, () => `  ${error}`)] : []),
      h(Text, { dim: true }, () => `  Space 勾选 · Enter 确认 (${selected.length}/${items.length})`),
    ]
    return h(Box, { direction: 'column' }, { default: () => lines })
  },
})
