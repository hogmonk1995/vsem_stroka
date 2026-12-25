import type { Style } from '../buffer/style.js'

export type BorderStyle = 'round' | 'single' | 'double' | 'none'
export type Direction = 'row' | 'column'
export type Alignment = 'start' | 'center' | 'end'

export interface Padding {
  top?: number
  right?: number
  bottom?: number
  left?: number
}

export interface BoxProps {
  direction?: Direction
  gap?: number
  padding?: number | Padding
  border?: BorderStyle
  borderStyle?: Style
  width?: number
  height?: number
  align?: Alignment
  justify?: Alignment
  style?: Style
  flex?: number
  label?: string
}

/** Pure layout input produced by the Vue renderer; isolated from Vue internals. */
export type LayoutNode =
  | { kind: 'box'; props: BoxProps; children: LayoutNode[] }
  | { kind: 'text'; text: string; style: Style }

export interface BoxRect {
  x: number
  y: number
  width: number
  height: number
}

export interface PositionedNode {
  kind: 'box' | 'text'
  rect: BoxRect
  props?: BoxProps
  style: Style
  children: PositionedNode[]
  /** Text nodes carry wrapped visual lines ready for painting. */
  lines?: string[]
}

export interface LayoutResult {
  root: PositionedNode
  width: number
  height: number
}
