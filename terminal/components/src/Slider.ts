import { Box, Text, type KeypressEvent } from '@vsemstroka/core'
import { defineComponent, h, ref } from '@vue/runtime-core'
import { cancelFromKey, type PromptHandle, type PromptKeyResult } from './context.js'

export interface SliderProps {
  message: string
  /** Minimum value. Default `0`. */
  min?: number
  /** Maximum value. Default `100`. */
  max?: number
  /** Value granularity; values snap to a multiple of step. Default `1`. */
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

/** Round to 10 decimals to strip binary float noise (0.1-step accumulation). */
const cleanFloat = (n: number): number => Number(n.toFixed(10))

const formatValue = (n: number): string => {
  const rounded = cleanFloat(n)
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

/**
 * Slider prompt (Element-Plus style): a track with `▲` position markers.
 * ←→/↑↓ move by `step` (hold nothing = fine, Shift = jump 10×), digits type a
 * value directly, Tab swaps the active handle in range mode, Enter submits.
 */
export const Slider = defineComponent({
  name: 'Slider',
  props: {
    message: { type: String, required: true },
    min: { type: Number, default: 0 },
    max: { type: Number, default: 100 },
    step: { type: Number, default: 1 },
    range: { type: Boolean, default: false },
    initialValue: { type: [Number, Array], default: undefined },
    unit: { type: String, default: '' },
    required: { type: Boolean, default: false },
  },
  setup(props) {
    const min = props.min as number
    const max = props.max as number
    const stepSize = Math.max(0.000001, props.step as number)
    /** Which handle is active in range mode: 0 = low, 1 = high. */
    const active = ref<0 | 1>(0)
    const single = ref(min)
    const bounds = ref<[number, number]>([min, max])
    const draft = ref('')
    const error = ref('')
    const submitted = ref<number | [number, number] | null>(null)
    const cancelled = ref(false)

    // Seed from initialValue (validated; falls back to defaults).
    const init = props.initialValue as number | [number, number] | undefined
    if (props.range) {
      const pair = Array.isArray(init) ? init : [min, max]
      const lo = Math.min(Math.max(Number(pair[0]), min), max)
      const hi = Math.min(Math.max(Number(pair[1] ?? max), min), max)
      bounds.value = [Math.min(lo, hi), Math.max(lo, hi)]
    } else {
      single.value = Math.min(Math.max(Number(init ?? min), min), max)
    }

    /** Snap to the step grid relative to `min`, clamped to [min, max]. */
    const snap = (n: number): number => {
      const raw = min + Math.round((n - min) / stepSize) * stepSize
      return Math.min(max, Math.max(min, cleanFloat(raw)))
    }

    const values = (): number[] => (props.range ? bounds.value : [single.value])

    const setValue = (n: number): void => {
      const snapped = snap(n)
      if (props.range) {
        const next: [number, number] = [...bounds.value]
        next[active.value] = snapped
        // Handles never cross: push the neighbour along.
        if (active.value === 0 && next[0] > next[1]) next[0] = next[1]
        if (active.value === 1 && next[1] < next[0]) next[1] = next[0]
        bounds.value = next
      } else {
        single.value = snapped
      }
    }

    const nudge = (direction: 1 | -1, factor: number): void => {
      const current = props.range ? bounds.value[active.value] : single.value
      setValue(current + direction * stepSize * factor)
      draft.value = ''
      error.value = ''
    }

    const commitDraft = (): boolean => {
      if (!draft.value) return true
      const n = Number(draft.value)
      if (Number.isNaN(n) || n < min || n > max) {
        error.value = `数值需在 ${formatValue(min)}-${formatValue(max)} 之间`
        return false
      }
      // Typed values bypass step snapping — only arrows step.
      const clamped = Math.min(max, Math.max(min, cleanFloat(n)))
      if (props.range) {
        const next: [number, number] = [...bounds.value]
        next[active.value] = clamped
        if (active.value === 0 && next[0] > next[1]) next[0] = next[1]
        if (active.value === 1 && next[1] < next[0]) next[1] = next[0]
        bounds.value = next
      } else {
        single.value = clamped
      }
      draft.value = ''
      return true
    }

    const handleKey: PromptHandle<number | [number, number]>['handleKey'] = (event: KeypressEvent): PromptKeyResult<number | [number, number]> => {
      if (submitted.value !== null || cancelled.value) return { status: 'pending' }
      const cancel = cancelFromKey(event)
      if (cancel) {
        cancelled.value = true
        return { status: 'cancel', reason: cancel }
      }
      switch (event.key) {
        case 'right':
        case 'up':
          nudge(1, event.modifiers.shift ? 10 : 1)
          return { status: 'pending' }
        case 'left':
        case 'down':
          nudge(-1, event.modifiers.shift ? 10 : 1)
          return { status: 'pending' }
        case 'home':
          setValue(min)
          return { status: 'pending' }
        case 'end':
          setValue(max)
          return { status: 'pending' }
        case 'tab':
          if (props.range) active.value = active.value === 0 ? 1 : 0
          return { status: 'pending' }
        case 'enter': {
          if (!commitDraft()) return { status: 'pending' }
          const result = props.range ? [...bounds.value] as [number, number] : single.value
          if (props.required && (Array.isArray(result) ? result[0] === min && result[1] === max : result === min)) {
            error.value = '请先调整滑块'
            return { status: 'pending' }
          }
          submitted.value = result
          return { status: 'submit', value: result }
        }
        case 'backspace':
          if (draft.value) {
            draft.value = draft.value.slice(0, -1)
            error.value = ''
          }
          return { status: 'pending' }
        case 'escape':
          return { status: 'pending' }
        default:
          break
      }
      // Type a value directly: digits, minus and one dot accumulate into the draft.
      if (
        event.char && /[0-9.-]/.test(event.char) &&
        !event.modifiers.ctrl && !event.modifiers.alt && !event.modifiers.meta
      ) {
        if (event.char === '.' && (draft.value.includes('.') || draft.value === '')) {
          return { status: 'pending' }
        }
        if (event.char === '-' && draft.value !== '') {
          return { status: 'pending' }
        }
        const next = draft.value + event.char
        if (/^-?\d{1,4}(\.\d?)?$/.test(next)) {
          draft.value = next
          error.value = ''
        }
      }
      return { status: 'pending' }
    }

    return { handleKey, single, bounds, active, draft, error, submitted, cancelled, values }
  },
  render() {
    const { message, min, max, step, range, unit } = this.$props as Required<Pick<SliderProps, 'message' | 'min' | 'max' | 'step' | 'range' | 'unit'>> & { message: string }
    const { single, bounds, active, draft, error, submitted, cancelled } = this
    if (submitted !== null) {
      const echo = Array.isArray(submitted)
        ? `${formatValue(submitted[0])} - ${formatValue(submitted[1])}`
        : formatValue(submitted)
      return h(Box, { direction: 'column' }, {
        default: () => [h(Text, { fg: '#00d7af', bold: true }, () => `✔ ${message} ${echo}${unit}`)],
      })
    }
    if (cancelled) {
      return h(Box, { direction: 'column' }, {
        default: () => [h(Text, { dim: true }, () => `✖ ${message} Cancelled`)],
      })
    }
    // Track: 40 cells wide; filled part `━`, remainder `─`, handles `●`.
    const TRACK = 40
    const ratio = (n: number): number => (n - min) / Math.max(1e-9, max - min)
    const pos = (n: number): number => Math.round(ratio(n) * TRACK)
    const lo = range ? bounds[0] : min
    const hi = range ? bounds[1] : (single as number)
    const loPos = pos(lo)
    const hiPos = pos(hi)
    let track = ''
    for (let i = 0; i <= TRACK; i++) {
      if (range && (i === loPos || i === hiPos)) track += '●'
      else if (!range && i === hiPos) track += '●'
      else if (i >= loPos && i < hiPos) track += '━'
      else track += '─'
    }
    // Tick labels under both ends (and the midpoint for context).
    const label = (n: number): string => formatValue(n) + unit
    const endLabel = `${label(min)}${' '.repeat(Math.max(1, pos(min) + 1 - label(min).length))}${range ? `${label(bounds[0])} - ${label(bounds[1])}` : label(single as number)}`
    const activeValue = range ? bounds[active] : (single as number)
    const lines = [
      h(Text, { fg: '#5fafff', bold: true }, () => `? ${message} ${endLabel}${draft ? `  输入: ${draft}▏` : ''}`),
      h(Text, { fg: '#5fafff' }, () => `  ${track}`),
      h(Text, { dim: true }, () => `  ${label(min)}${' '.repeat(Math.max(1, TRACK + 2 - label(min).length - label(max).length))}${label(max)}`),
    ]
    if (range) {
      lines.push(h(Text, { dim: true }, () =>
        `  Tab 切换 ${active === 0 ? '【左端点】' : '【右端点】'}：${formatValue(activeValue)}${unit}`))
    }
    if (error) lines.push(h(Text, { fg: '#ff5f5f' }, () => `  ${error}`))
    lines.push(h(Text, { dim: true }, () =>
      `  ←→/↑↓（步进 ${formatValue(step)}，Shift ×10）${range ? '· Tab 切换端点 ' : ''}· Home/End 到边界 · 数字直接输入 · Enter 确认`))
    return h(Box, { direction: 'column' }, { default: () => lines })
  },
})
