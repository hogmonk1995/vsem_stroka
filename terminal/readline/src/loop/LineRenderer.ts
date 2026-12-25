import { cellsEqual, stringWidth, type Cell, type Style } from '@vsemstroka/core'
import { splitChars, textBeforeCursor, type EditorState } from '../editor/editor.js'

export interface ReadlineTheme {
  promptStyle?: Style
  textStyle?: Style
  ghostStyle?: Style
  hintStyle?: Style
}

export interface RenderedLine {
  cells: Cell[]
  cursorX: number
}

/**
 * Imperative single-line renderer.
 * Computes the common prefix with the previously rendered cells so the characters
 * before the first change are never rewritten.
 */
export class LineRenderer {
  private lastCells: Cell[] = []

  render(
    prompt: string,
    state: EditorState,
    ghost: string,
    theme: ReadlineTheme = {},
  ): RenderedLine {
    const target: Cell[] = []
    for (const ch of splitChars(prompt)) target.push({ char: ch, width: 1, style: theme.promptStyle ?? {} })
    for (const ch of state.chars) target.push({ char: ch, width: stringWidth(ch) === 2 ? 2 : 1, style: theme.textStyle ?? {} })
    for (const ch of splitChars(ghost)) target.push({ char: ch, width: stringWidth(ch) === 2 ? 2 : 1, style: theme.ghostStyle ?? { dim: true, fg: 245 } })

    let prefix = 0
    const shared = Math.min(this.lastCells.length, target.length)
    while (prefix < shared && cellsEqual(this.lastCells[prefix]!, target[prefix]!)) prefix++

    const cells = [...this.lastCells.slice(0, prefix), ...target.slice(prefix)]
    this.lastCells = cells
    return {
      cells,
      cursorX: stringWidth(prompt + textBeforeCursor(state)),
    }
  }

  reset(): void {
    this.lastCells = []
  }

  get renderedWidth(): number {
    return this.lastCells.length
  }
}
