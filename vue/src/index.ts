import type { App, Plugin } from 'vue'
import { VsemStrokaTerminal } from './VsemStrokaTerminal.js'

/** Vue 3 plugin: registers <VsemStrokaTerminal> globally. */
export const VsemStrokaPlugin: Plugin = {
  install(app: App): void {
    app.component('VsemStrokaTerminal', VsemStrokaTerminal)
    app.component('vsem-stroka-terminal', VsemStrokaTerminal)
  },
}

export default VsemStrokaPlugin

export { VsemStrokaTerminal, splitCommand } from './VsemStrokaTerminal.js'
export type {
  VsemStrokaTerminalProps,
  CompletionFn,
  SuggestFn,
  InputMode,
} from './VsemStrokaTerminal.js'
export { DomScreen, colorToCss, styleToCss } from './domScreen.js'
export type { DomScreenOptions } from './domScreen.js'
export { BrowserHistory } from './browserHistory.js'
export type { BrowserHistoryOptions } from './browserHistory.js'
export { keyboardEventToKeypress, textToKeypresses } from './keyboard.js'
export { ensureStyles, defaultCss, cssWith } from './style.js'
export { resolveWelcome } from './welcome.js'
export type { WelcomeSource } from './welcome.js'
export { UI_MESSAGES, DEMO_MESSAGES } from './messages.js'
export {
  BUILTIN_COMMANDS,
  createCommandApi,
  createTodoCommands,
} from './commands.js'
export type {
  CommandApi,
  CommandHandler,
  InputOptions,
  CascaderOptions,
  RateOptions,
  SliderOptions,
  TodoItem,
} from './commands.js'
export { openTextFile, saveTextFile } from './files.js'
export type { OpenedFile, OpenFileOptions, SaveFileOptions } from './files.js'

// WASM core (wrapper mode): embedded pure-computation kernel with WASI floor
// and custom host imports bound to CommandApi.
export {
  WasmKernel,
  createJsKernel,
  createKernel,
  createWasmKernel,
  ACTION,
  PROMPT_KIND,
  encodeAction,
} from './wasm/index.js'
export type { VsKernel, WasmHostBindings, PromptKind } from './wasm/index.js'

// Re-export the underlying VsemStroka primitives so the published npm package is self-contained.
export {
  Box,
  Text,
  EventBus,
  ScreenCoordinator,
  createTuiApp,
  createTuiRenderer,
  parseKeypress,
  renderToString,
  renderToLines,
  renderToCells,
  type KeypressEvent,
  type KeyModifiers,
  type Style,
  type Color,
  type Cell,
  type BorderStyle,
  type BoxProps,
} from '@hmnk/core'

export {
  applyAction,
  applyActions,
  createEditorState,
  editorText,
  History,
  CompletionRegistry,
  TabCompleter,
  createCommandSource,
  createHotwordSource,
  ReadlineSession,
  LineRenderer,
  keyToAction,
  type EditorState,
  type EditorAction,
  type Completion,
  type CompletionSource,
  type GhostSuggestion,
} from '@hmnk/readline'

export {
  Confirm,
  Select,
  MultiSelect,
  Input,
  Cascader,
  Rate,
  PromptCancelled,
  isPromptCancelled,
  promptConfirm,
  promptSelect,
  promptMultiSelect,
  promptInput,
  promptAutocomplete,
  promptCascader,
  promptRate,
  promptSlider,
  type CancelReason,
  type PromptKeyResult,
  type SelectItem,
  type AutocompleteSuggestion,
  type AutocompleteProps,
  type QuerySearchFn,
  type CascaderOption,
  type RateProps,
  type SliderProps,
} from '@hmnk/components'
