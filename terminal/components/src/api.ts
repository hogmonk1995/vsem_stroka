import { Autocomplete, type AutocompleteProps, type QuerySearchFn } from './Autocomplete.js'
import { Cascader, type CascaderOption } from './Cascader.js'
import { Confirm } from './Confirm.js'
import { Rate, type RateProps } from './Rate.js'
import { Slider, type SliderProps } from './Slider.js'
import { Input } from './Input.js'
import { MultiSelect } from './MultiSelect.js'
import { Select, type SelectItem } from './Select.js'
import { runPrompt, type RunPromptOptions } from './context.js'

export function promptConfirm(
  message: string,
  options: RunPromptOptions & { defaultValue?: boolean },
): Promise<boolean> {
  return runPrompt<boolean>(Confirm, { message, defaultValue: options.defaultValue ?? true }, options)
}

export function promptSelect(
  message: string,
  items: Array<string | SelectItem>,
  options: RunPromptOptions & { defaultValue?: string; searchable?: boolean },
): Promise<string> {
  return runPrompt<string>(Select, { message, items, ...options }, options)
}

export function promptMultiSelect(
  message: string,
  items: Array<string | SelectItem>,
  options: RunPromptOptions & { defaultValues?: string[]; required?: boolean },
): Promise<string[]> {
  return runPrompt<string[]>(MultiSelect, { message, items, ...options }, options)
}

export function promptInput(
  message: string,
  options: RunPromptOptions & {
    initialValue?: string
    required?: boolean
    validate?: (value: string) => string | true
    completion?: unknown
    ghost?: boolean
  },
): Promise<string> {
  const { bus, coordinator, ...props } = options
  return runPrompt<string>(Input, { message, ...props }, { bus, coordinator })
}

/**
 * Autocomplete input prompt (Element-Plus style): debounced querySearch
 * suggestions with loading state, header/footer and custom item templates.
 */
export function promptAutocomplete(
  message: string,
  options: RunPromptOptions & Partial<Omit<AutocompleteProps, 'message'>>,
): Promise<string> {
  const { bus, coordinator, ...props } = options
  const { querySearch, ...rest } = props
  return runPrompt<string>(Autocomplete, { message, querySearch, ...rest }, { bus, coordinator })
}

/**
 * Cascader prompt (Element-Plus style): drill down nested options level by
 * level; resolves to the full value path of the chosen leaf.
 */
export function promptCascader(
  message: string,
  options: RunPromptOptions & {
    options: CascaderOption[]
    placeholder?: string
    separator?: string
  },
): Promise<string[]> {
  const { bus, coordinator, ...props } = options
  return runPrompt<string[]>(Cascader, { message, ...props }, { bus, coordinator })
}

/**
 * Rate prompt (Element-Plus style): pick a star rating; resolves to the
 * numeric value (0..max, halves when allowHalf).
 */
export function promptRate(
  message: string,
  options: RunPromptOptions & Partial<Omit<RateProps, 'message'>>,
): Promise<number> {
  const { bus, coordinator, ...props } = options
  return runPrompt<number>(Rate, { message, ...props }, { bus, coordinator })
}

/**
 * Slider prompt (Element-Plus style): single value or range (`range: true`
 * resolves to `[lo, hi]`); values snap to `step`.
 */
export function promptSlider(
  message: string,
  options: RunPromptOptions & Partial<Omit<SliderProps, 'message'>>,
): Promise<number | [number, number]> {
  const { bus, coordinator, ...props } = options
  return runPrompt<number | [number, number]>(Slider, { message, ...props }, { bus, coordinator })
}

/**
 * Password variant of promptInput: typed characters render as the mask
 * character (default `*`), and the submitted value is never echoed.
 */
export function promptPassword(
  message: string,
  options: RunPromptOptions & {
    initialValue?: string
    required?: boolean
    validate?: (value: string) => string | true
    /** Mask character shown for each typed character. Default `*`. */
    maskChar?: string
  },
): Promise<string> {
  const { bus, coordinator, ...props } = options
  return runPrompt<string>(Input, { message, masked: true, ghost: false, ...props }, { bus, coordinator })
}
