import { Box, Text, type KeypressEvent } from '@vsemstroka/core'
import { defineComponent, h, ref } from '@vue/runtime-core'
import { cancelFromKey, type PromptHandle, type PromptKeyResult } from './context.js'

export interface RateProps {
  message: string
  /** Initial rating. Default `0`. */
  initialValue?: number
  /** Number of stars. Default `5`. */
  max?: number
  /** Arrow-key step: 0.1, 0.5 or 1. Default `1` (`0.5` when allowHalf). */
  step?: number
  /** Legacy shorthand for `step: 0.5`. Ignored when `step` is set. Default `false`. */
  allowHalf?: boolean
  /** Show the rating text (texts / textsFn) next to the stars. Default `false`. */
  showText?: boolean
  /** Show the numeric score next to the stars. Default `false`. */
  showScore?: string | boolean
  /** Texts per star index (`texts[value - 1]`, rounded up). */
  texts?: string[]
  /**
   * Dynamic text callback: receives the current value and returns the caption.
   * Use for conditional strings (`value >= 4 ? '推荐' : '一般'`).
   */
  textsFn?: (value: number) => string
  /** Score template for showScore; `{value}` is replaced. Default `{value} 分`. */
  scoreTemplate?: string
  /** Colors for low/mid/high ranges (thresholds 2 and 4 of max). */
  colors?: [string, string, string]
  /** Color of the empty stars. Default `#c0c4cc`. */
  voidColor?: string
  /** Pressing 0 / Backspace resets to 0 and Enter submits 0. Default `true`. */
  clearable?: boolean
  /** Require a non-zero value before submitting. Default `false`. */
  required?: boolean
}

export const DEFAULT_RATE_TEXTS = ['极差', '失望', '一般', '满意', '惊喜']
export const DEFAULT_RATE_COLORS: [string, string, string] = ['#f56c6c', '#e6a23c', '#f7ba2a']

/** Color for a filled star at `value` (Element-Plus thresholds: low ≤ 2 < mid ≤ 4 < high). */
export function rateColor(value: number, max: number, colors: [string, string, string]): string {
  const low = Math.max(1, Math.floor(max / 3))
  const mid = Math.max(2, Math.floor((max * 2) / 3))
  if (value <= low) return colors[0]
  if (value <= mid) return colors[1]
  return colors[2]
}

const EPS = 1e-9
/** Round to 10 decimals to strip binary float noise (28 * 0.1 → 2.8000000000000004 → 2.8). */
const cleanFloat = (n: number): number => Number(n.toFixed(10))
const align = (n: number, step: number): number => cleanFloat(Math.round(n / step) * step)
/** Echo format: always one decimal place (0 → 0.0, 4.5 → 4.5, 2.8 → 2.8). */
const formatScore = (n: number): string => n.toFixed(1)

/**
 * Rate prompt (Element-Plus style): pick a star rating with ←→/↑↓ (configurable
 * step: 0.1 / 0.5 / 1), type a score and press Enter to set it directly, digits
 * jump to whole stars. showText/showScore render the caption; textsFn builds it
 * from any conditional logic.
 */
export const Rate = defineComponent({
  name: 'Rate',
  props: {
    message: { type: String, required: true },
    initialValue: { type: Number, default: 0 },
    max: { type: Number, default: 5 },
    step: { type: Number, default: undefined },
    allowHalf: { type: Boolean, default: false },
    showText: { type: Boolean, default: false },
    showScore: { type: [String, Boolean], default: false },
    texts: { type: Array, default: undefined },
    textsFn: { type: Function, default: undefined },
    scoreTemplate: { type: String, default: '{value} 分' },
    colors: { type: Array, default: undefined },
    voidColor: { type: String, default: '#c0c4cc' },
    clearable: { type: Boolean, default: true },
    required: { type: Boolean, default: false },
  },
  setup(props) {
    const max = props.max as number
    const rawStep = (): number =>
      (props.step as number | undefined) ?? (props.allowHalf ? 0.5 : 1)
    const value = ref(props.initialValue as number)
    /** In-progress typed score; committed on Enter, shown next to the stars. */
    const draft = ref('')
    const error = ref('')
    const submitted = ref<number | null>(null)
    const cancelled = ref(false)

    const clamp = (n: number): number => Math.max(0, Math.min(max, n))

    const bump = (direction: 1 | -1): void => {
      const s = rawStep()
      value.value = clamp(align(value.value + direction * s, s))
    }

    const commitDraft = (): boolean => {
      if (!draft.value) return true
      const n = Number(draft.value)
      if (Number.isNaN(n) || n < 0 || n > max) {
        error.value = `分数需在 0-${max} 之间`
        return false
      }
      // Typed scores bypass step alignment — only arrows step.
      value.value = clamp(n)
      draft.value = ''
      return true
    }

    const handleKey: PromptHandle<number>['handleKey'] = (event: KeypressEvent): PromptKeyResult<number> => {
      if (submitted.value !== null || cancelled.value) return { status: 'pending' }
      const cancel = cancelFromKey(event)
      if (cancel) {
        cancelled.value = true
        return { status: 'cancel', reason: cancel }
      }
      switch (event.key) {
        case 'up':
        case 'right':
          bump(1)
          draft.value = ''
          error.value = ''
          return { status: 'pending' }
        case 'down':
        case 'left':
          bump(-1)
          draft.value = ''
          error.value = ''
          return { status: 'pending' }
        case 'enter': {
          if (!commitDraft()) return { status: 'pending' }
          if (props.required && value.value === 0) {
            error.value = '请先评分'
            return { status: 'pending' }
          }
          submitted.value = value.value
          return { status: 'submit', value: value.value }
        }
        case 'backspace':
          if (draft.value) {
            draft.value = draft.value.slice(0, -1)
            error.value = ''
          } else if (props.clearable) {
            value.value = 0
            error.value = ''
          }
          return { status: 'pending' }
        case 'escape':
          return { status: 'pending' }
        default:
          break
      }
      // Type a score: digits and one decimal point accumulate into the draft;
      // Enter commits it. A lone digit still jumps to that whole star.
      if (
        event.char && /[0-9.]/.test(event.char) &&
        !event.modifiers.ctrl && !event.modifiers.alt && !event.modifiers.meta
      ) {
        if (event.char === '.' && (draft.value.includes('.') || draft.value === '')) {
          return { status: 'pending' }
        }
        const next = draft.value + event.char
        if (/^\d{1,2}(\.\d?)?$/.test(next)) {
          draft.value = next
          error.value = ''
        }
      }
      return { status: 'pending' }
    }

    return { handleKey, value, draft, error, submitted, cancelled }
  },
  render() {
    const { message, max, step, allowHalf, showText, showScore, texts, textsFn, scoreTemplate, colors, voidColor, clearable } = this.$props as RateProps & { message: string }
    const { value, draft, error, submitted, cancelled } = this
    if (submitted !== null) {
      return h(Box, { direction: 'column' }, {
        default: () => [h(Text, { fg: '#00d7af', bold: true }, () => `✔ ${message} ${formatScore(submitted)}`)],
      })
    }
    if (cancelled) {
      return h(Box, { direction: 'column' }, {
        default: () => [h(Text, { dim: true }, () => `✖ ${message} Cancelled`)],
      })
    }
    const effectiveStep = step ?? (allowHalf ? 0.5 : 1)
    const colorList = (colors as [string, string, string] | undefined) ?? DEFAULT_RATE_COLORS
    const filled = Math.floor(value + EPS)
    const half = value - filled >= 0.5 - EPS && value - filled < 1 - EPS
    const stars = Array.from({ length: max as number }, (_, index) => {
      const starValue = index + 1
      const isFilled = starValue <= filled
      const isHalf = !isFilled && half && starValue === filled + 1
      const color = isFilled || isHalf ? rateColor(starValue, max as number, colorList) : voidColor
      const glyph = isHalf ? '◐' : isFilled ? '★' : '☆'
      return h(Text, { fg: color, bold: isFilled || isHalf }, () => glyph)
    })
    // The current score is always shown after the stars so arrow-key users
    // never have to guess; showText/showScore captions render after it.
    const scoreLabel = formatScore(value)
    const caption = showText
      ? textsFn
        ? textsFn(value)
        : (texts as string[] | undefined ?? DEFAULT_RATE_TEXTS)[Math.min(Math.max(Math.ceil(value - EPS), 1), (texts as string[] | undefined ?? DEFAULT_RATE_TEXTS).length) - 1] ?? ''
      : showScore
        ? (typeof showScore === 'string' ? showScore : scoreTemplate as string).replace('{value}', scoreLabel)
        : ''
    const lines = [
      h(Box, { direction: 'row', gap: 1 }, {
        default: () => [
          h(Text, { fg: '#5fafff', bold: true }, () => `? ${message}`),
          ...stars,
          h(Text, { fg: '#e6a23c', bold: true }, () => scoreLabel),
          ...(caption ? [h(Text, { fg: '#e6a23c' }, () => caption)] : []),
          ...(draft ? [h(Text, { fg: '#5fafff' }, () => `输入: ${draft}▏`)] : []),
        ],
      }),
    ]
    if (error) lines.push(h(Text, { fg: '#ff5f5f' }, () => `  ${error}`))
    const stepHint = step ? `（步进 ${step}）` : allowHalf ? '（0.5 步进）' : ''
    lines.push(h(Text, { dim: true }, () =>
      `  ←→/↑↓${stepHint} · 数字或小数直接输入 · Enter 确认${clearable ? ' · Backspace 清零' : ''}`))
    return h(Box, { direction: 'column' }, { default: () => lines })
  },
})
