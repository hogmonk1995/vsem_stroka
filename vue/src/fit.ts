export interface FitInput {
  /** Available content width in CSS pixels. */
  width: number
  /** Available content height in CSS pixels (already minus padding/chrome). */
  height: number
  /** Width of one monospace cell in CSS pixels. */
  cellWidth: number
  /** Height of one rendered row in CSS pixels. */
  lineHeight: number
  minColumns?: number
  minRows?: number
}

export interface FitSize {
  columns: number
  rows: number
}

/**
 * Convert a measured content box and cell metrics into terminal columns/rows.
 *
 * `rows` adds a 0.01 tolerance before flooring: when the container height is
 * derived from the rendered rows (`height === rows * lineHeight`), floating
 * point noise must not floor to `rows - 1`, which would make the screen shrink
 * one row on every refit.
 */
export function computeFit(input: FitInput): FitSize {
  const cellWidth = input.cellWidth > 0 ? input.cellWidth : 8
  const lineHeight = input.lineHeight > 0 ? input.lineHeight : 16
  const minColumns = input.minColumns ?? 20
  const minRows = input.minRows ?? 4
  return {
    columns: Math.max(minColumns, Math.floor(input.width / cellWidth)),
    rows: Math.max(minRows, Math.floor(input.height / lineHeight + 0.01)),
  }
}
