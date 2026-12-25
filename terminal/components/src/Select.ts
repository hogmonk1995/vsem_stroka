import { Box, Text, type KeypressEvent } from '@vsemstroka/core'
import { computed, defineComponent, h, ref } from '@vue/runtime-core'
import { cancelFromKey, type PromptHandle, type PromptKeyResult } from './context.js'

export interface SelectItem {
  label: string
  value: string
  hint?: string
}

export interface SelectProps {
  message: string
  items: Array<string | SelectItem>
  defaultValue?: string
  searchable?: boolean
}

export function normalizeItem(item: string | SelectItem): SelectItem {
  return typeof item === 'string' ? { label: item, value: item } : item
}

/** Single-choice prompt with arrow navigation and inline search. */
export const Select = defineComponent({
  name: 'Select',
  props: {
    message: { type: String, required: true },
    items: { type: Array, required: true },
    defaultValue: { type: String, default: undefined },
    searchable: { type: Boolean, default: true },
  },
  setup(props) {
    const normalized = computed(() => (props.items as Array<string | SelectItem>).map(normalizeItem))
    const query = ref('')
    const defaultIndex = computed(() => {
      const index = normalized.value.findIndex((item) => item.value === props.defaultValue)
      return index >= 0 ? index : 0
    })
    const activeIndex = ref(defaultIndex.value)
    const submitted = ref<SelectItem | null>(null)
    const cancelled = ref(false)
    const filtered = computed(() => {
      const q = query.value.toLowerCase()
      if (!q) return normalized.value
      return normalized.value.filter((item) => item.label.toLowerCase().includes(q))
    })

    const handleKey: PromptHandle<string>['handleKey'] = (event: KeypressEvent): PromptKeyResult<string> => {
      if (submitted.value || cancelled.value) return { status: 'pending' }
      const cancel = cancelFromKey(event)
      if (cancel) {
        if (cancel === 'esc' && props.searchable && query.value) {
          query.value = ''
          activeIndex.value = 0
          return { status: 'pending' }
        }
        cancelled.value = true
        return { status: 'cancel', reason: cancel }
      }
      switch (event.key) {
        case 'up':
          if (filtered.value.length > 0) {
            activeIndex.value = (activeIndex.value - 1 + filtered.value.length) % filtered.value.length
          }
          return { status: 'pending' }
        case 'down':
          if (filtered.value.length > 0) {
            activeIndex.value = (activeIndex.value + 1) % filtered.value.length
          }
          return { status: 'pending' }
        case 'enter': {
          const chosen = filtered.value[activeIndex.value] ?? filtered.value[0]
          if (!chosen) return { status: 'pending' }
          submitted.value = chosen
          return { status: 'submit', value: chosen.value }
        }
        case 'backspace':
          if (props.searchable && query.value) {
            query.value = query.value.slice(0, -1)
            activeIndex.value = 0
          }
          return { status: 'pending' }
        default:
          break
      }
      if (
        props.searchable &&
        event.char &&
        !event.modifiers.ctrl &&
        !event.modifiers.alt &&
        !event.modifiers.meta &&
        event.key !== 'tab'
      ) {
        query.value += event.char
        activeIndex.value = 0
      }
      return { status: 'pending' }
    }

    return { handleKey, query, activeIndex, filtered, submitted, cancelled }
  },
  render() {
    const { message } = this.$props
    const { query, activeIndex, filtered, submitted, cancelled } = this
    if (submitted) {
      return h(Box, { direction: 'column' }, {
        default: () => [h(Text, { fg: '#00d7af', bold: true }, () => `✔ ${message} ${submitted.label}`)],
      })
    }
    if (cancelled) {
      return h(Box, { direction: 'column' }, {
        default: () => [h(Text, { dim: true }, () => `✖ ${message} Cancelled`)],
      })
    }
    const lines = [
      h(Text, { fg: '#5fafff', bold: true }, () => `? ${message}${query ? ` /${query}` : ''}`),
      ...filtered.map((item, index) => {
        const active = index === activeIndex
        return h(Text, active ? { fg: '#00d7af', bold: true } : { dim: true }, () =>
          `${active ? '❯' : ' '} ${item.label}${item.hint ? ` — ${item.hint}` : ''}`)
      }),
      h(Text, { dim: true }, () => `  ${filtered.length} item${filtered.length === 1 ? '' : 's'}`),
    ]
    return h(Box, { direction: 'column' }, { default: () => lines })
  },
})
