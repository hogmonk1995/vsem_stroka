import { Box, Text, type KeypressEvent } from '@vsemstroka/core'
import { type VNode, defineComponent, h, ref } from '@vue/runtime-core'
import { cancelFromKey, type PromptHandle, type PromptKeyResult } from './context.js'

/** One cascader option; `children` opens the next level. */
export interface CascaderOption {
  label: string
  value: string
  hint?: string
  children?: CascaderOption[]
}

export interface CascaderProps {
  message: string
  options: CascaderOption[]
  /** Placeholder shown before any level is opened. Default `请选择`. */
  placeholder?: string
  /** Separator between path segments in the echo line. Default `/`. */
  separator?: string
}

export function normalizeCascaderOptions(options: CascaderOption[]): CascaderOption[] {
  return options.map((option) => ({
    ...option,
    children: option.children ? normalizeCascaderOptions(option.children) : undefined,
  }))
}

interface LevelState {
  /** Options displayed at this level (the children of the chosen parent). */
  options: CascaderOption[]
  /** Index of the highlighted option within this level. */
  activeIndex: number
  /** Value chosen at this level (null while still choosing). */
  chosen: string | null
  /** Label chosen at this level, kept for the path echo. */
  chosenLabel: string | null
}

const createLevel = (options: CascaderOption[]): LevelState => ({
  options,
  activeIndex: 0,
  chosen: null,
  chosenLabel: null,
})

/**
 * Cascader (Element-Plus style): drill down through nested options one level
 * per column, then submit the full value path at a leaf.
 *
 * Keys: ↑↓ navigate the current level · → or Enter descends into a branch ·
 * ← or Backspace returns to the previous level · Enter on a leaf submits.
 */
export const Cascader = defineComponent({
  name: 'Cascader',
  props: {
    message: { type: String, required: true },
    options: { type: Array, required: true },
    placeholder: { type: String, default: '请选择' },
    separator: { type: String, default: '/' },
  },
  setup(props) {
    const root = normalizeCascaderOptions(props.options as CascaderOption[])
    /** Level 0 is the root list; each further level narrows into children. */
    const levels = ref<LevelState[]>([createLevel(root)])
    const submitted = ref<string[] | null>(null)
    const cancelled = ref(false)

    const current = (): LevelState => levels.value[levels.value.length - 1]!

    const pathValues = (): string[] =>
      levels.value
        .slice(0, -1)
        .map((level) => level.chosen)
        .filter((value): value is string => value !== null)

    const pathLabels = (): string[] =>
      levels.value
        .slice(0, -1)
        .map((level) => level.chosenLabel)
        .filter((label): label is string => label !== null)

    const descend = (): void => {
      const level = current()
      const option = level.options[level.activeIndex]
      if (!option) return
      if (option.children && option.children.length > 0) {
        level.chosen = option.value
        level.chosenLabel = option.label
        levels.value = [...levels.value, createLevel(option.children)]
      }
    }

    const ascend = (): boolean => {
      if (levels.value.length <= 1) return false
      levels.value = levels.value.slice(0, -1)
      return true
    }

    const handleKey: PromptHandle<string[]>['handleKey'] = (event: KeypressEvent): PromptKeyResult<string[]> => {
      if (submitted.value !== null || cancelled.value) return { status: 'pending' }
      const cancel = cancelFromKey(event)
      if (cancel) {
        cancelled.value = true
        return { status: 'cancel', reason: cancel }
      }
      const level = current()
      switch (event.key) {
        case 'up':
          if (level.options.length > 0) {
            level.activeIndex = (level.activeIndex - 1 + level.options.length) % level.options.length
            levels.value = [...levels.value]
          }
          return { status: 'pending' }
        case 'down':
          if (level.options.length > 0) {
            level.activeIndex = (level.activeIndex + 1) % level.options.length
            levels.value = [...levels.value]
          }
          return { status: 'pending' }
        case 'right':
          descend()
          return { status: 'pending' }
        case 'left':
          ascend()
          return { status: 'pending' }
        case 'backspace':
          ascend()
          return { status: 'pending' }
        case 'enter': {
          const option = level.options[level.activeIndex]
          if (!option) return { status: 'pending' }
          if (option.children && option.children.length > 0) {
            descend()
            return { status: 'pending' }
          }
          const values = [...pathValues(), option.value]
          submitted.value = values
          return { status: 'submit', value: values }
        }
        default:
          break
      }
      return { status: 'pending' }
    }

    return { handleKey, levels, submitted, cancelled, pathValues, pathLabels, current }
  },
  render() {
    const { message, placeholder, separator } = this.$props
    const { levels, submitted, cancelled } = this
    const pathValues = this.pathValues() as string[]
    const pathLabels = this.pathLabels() as string[]
    if (submitted !== null) {
      return h(Box, { direction: 'column' }, {
        default: () => [h(Text, { fg: '#00d7af', bold: true }, () => `✔ ${message} ${submitted.join(separator)}`)],
      })
    }
    if (cancelled) {
      return h(Box, { direction: 'column' }, {
        default: () => [h(Text, { dim: true }, () => `✖ ${message} Cancelled`)],
      })
    }
    const lines: VNode[] = [
      h(Text, { fg: '#5fafff', bold: true }, () =>
        `? ${message} ${pathLabels.length > 0 ? pathLabels.join(separator) : placeholder}▏`),
    ]
    levels.forEach((level, levelIndex) => {
      if (levelIndex > 0) lines.push(h(Text, { dim: true }, () => '  ─'))
      level.options.forEach((option, index) => {
        const active = index === level.activeIndex
        const branch = option.children && option.children.length > 0
        const marker = active ? '❯' : ' '
        const suffix = branch ? ' ›' : ''
        const hintText = option.hint ? ` — ${option.hint}` : ''
        lines.push(h(Text, active ? { fg: '#00d7af', bold: true } : { dim: true }, () =>
          `${marker} ${option.label}${suffix}${hintText}`))
      })
    })
    lines.push(h(Text, { dim: true }, () => '  ↑↓ 选择 · →/Enter 进入 · ←/Backspace 返回'))
    return h(Box, { direction: 'column' }, { default: () => lines })
  },
})
