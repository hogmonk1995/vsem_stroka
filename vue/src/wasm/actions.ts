import type { EditorAction } from '@hmnk/readline'

/** Action codes shared with `vue/wasm/assembly/editor.ts`. */
export const ACTION = {
  INSERT: 1,
  BACKSPACE: 2,
  DELETE: 3,
  MOVE_LEFT: 4,
  MOVE_RIGHT: 5,
  HOME: 6,
  END: 7,
  MOVE_WORD_LEFT: 8,
  MOVE_WORD_RIGHT: 9,
  DELETE_WORD_LEFT: 10,
  DELETE_WORD_RIGHT: 11,
  DELETE_TO_START: 12,
  DELETE_TO_END: 13,
  CLEAR: 14,
  SET: 15,
} as const

export function encodeAction(action: EditorAction): {
  code: number
  arg: string
} {
  switch (action.type) {
    case 'insert':
      return { code: ACTION.INSERT, arg: action.text }
    case 'backspace':
      return { code: ACTION.BACKSPACE, arg: '' }
    case 'delete':
      return { code: ACTION.DELETE, arg: '' }
    case 'moveLeft':
      return { code: ACTION.MOVE_LEFT, arg: '' }
    case 'moveRight':
      return { code: ACTION.MOVE_RIGHT, arg: '' }
    case 'home':
      return { code: ACTION.HOME, arg: '' }
    case 'end':
      return { code: ACTION.END, arg: '' }
    case 'moveWordLeft':
      return { code: ACTION.MOVE_WORD_LEFT, arg: '' }
    case 'moveWordRight':
      return { code: ACTION.MOVE_WORD_RIGHT, arg: '' }
    case 'deleteWordLeft':
      return { code: ACTION.DELETE_WORD_LEFT, arg: '' }
    case 'deleteWordRight':
      return { code: ACTION.DELETE_WORD_RIGHT, arg: '' }
    case 'deleteToStart':
      return { code: ACTION.DELETE_TO_START, arg: '' }
    case 'deleteToEnd':
      return { code: ACTION.DELETE_TO_END, arg: '' }
    case 'clear':
      return { code: ACTION.CLEAR, arg: '' }
    case 'set':
      return { code: ACTION.SET, arg: action.text }
  }
}

/** Prompt kinds shared with `vue/wasm/assembly/kernel.ts`. */
export const PROMPT_KIND = {
  SELECT: 1,
  CONFIRM: 2,
  INPUT: 3,
  PASSWORD: 4,
} as const

export type PromptKind = (typeof PROMPT_KIND)[keyof typeof PROMPT_KIND]
