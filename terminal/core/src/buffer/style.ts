/** Terminal color: ANSI 0-255, 24-bit RGB tuple, or #rrggbb hex string. */
export type Color = number | readonly [number, number, number] | `#${string}`

export interface Style {
  fg?: Color
  bg?: Color
  bold?: boolean
  dim?: boolean
  italic?: boolean
  underline?: boolean
  inverse?: boolean
  strikethrough?: boolean
}

export type ColorLevel = 1 | 2 | 3

export function detectColorLevel(env: NodeJS.ProcessEnv = process.env): ColorLevel {
  const colorterm = (env.COLORTERM ?? '').toLowerCase()
  if (colorterm.includes('truecolor') || colorterm.includes('24bit')) return 3
  const term = (env.TERM ?? '').toLowerCase()
  if (term.includes('256color') || env.WT_SESSION !== undefined) return 2
  return 1
}

export function mergeStyles(base: Style, override: Style): Style {
  return {
    fg: override.fg ?? base.fg,
    bg: override.bg ?? base.bg,
    bold: override.bold ?? base.bold,
    dim: override.dim ?? base.dim,
    italic: override.italic ?? base.italic,
    underline: override.underline ?? base.underline,
    inverse: override.inverse ?? base.inverse,
    strikethrough: override.strikethrough ?? base.strikethrough,
  }
}

export function stylesEqual(a: Style, b: Style): boolean {
  return (
    a.fg === b.fg &&
    a.bg === b.bg &&
    a.bold === b.bold &&
    a.dim === b.dim &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.inverse === b.inverse &&
    a.strikethrough === b.strikethrough
  )
}

function parseHex(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function toRgb(color: Color): [number, number, number] | null {
  if (typeof color === 'string') return parseHex(color)
  if (Array.isArray(color)) return [color[0] ?? 0, color[1] ?? 0, color[2] ?? 0]
  return null
}

function rgbToAnsi256(r: number, g: number, b: number): number {
  const levels = [0, 95, 135, 175, 215, 255]
  const nearest = (v: number): number => {
    let best = 0
    let dist = Infinity
    for (let i = 0; i < levels.length; i++) {
      const d = Math.abs(v - (levels[i] ?? 0))
      if (d < dist) {
        dist = d
        best = i
      }
    }
    return best
  }
  const ri = nearest(r)
  const gi = nearest(g)
  const bi = nearest(b)
  if (ri === gi && gi === bi) {
    if (ri === 0) return 16
    if (ri === 5) return 231
    return 232 + (ri - 1) * 36 + (gi - 1) * 6 + (bi - 1)
  }
  return 16 + ri * 36 + gi * 6 + bi
}

const ANSI16_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [0, 0, 0], [205, 0, 0], [0, 205, 0], [205, 205, 0],
  [0, 0, 238], [205, 0, 205], [0, 205, 205], [229, 229, 229],
  [127, 127, 127], [255, 0, 0], [0, 255, 0], [255, 255, 0],
  [92, 92, 255], [255, 0, 255], [0, 255, 255], [255, 255, 255],
]

function ansi256To16(n: number): number {
  if (n < 16) return n
  const rgb: [number, number, number] =
    n >= 232
      ? (() => {
          const v = 8 + (n - 232) * 10
          return [v, v, v]
        })()
      : (() => {
          const cube = n - 16
          const level = (i: number): number => (i === 0 ? 0 : 55 + i * 40)
          return [
            level(Math.floor(cube / 36)),
            level(Math.floor((cube % 36) / 6)),
            level(cube % 6),
          ]
        })()
  let best = 0
  let bestDist = Infinity
  for (let i = 0; i < ANSI16_PALETTE.length; i++) {
    const [r, g, b] = ANSI16_PALETTE[i]!
    const dist = (rgb[0] - r) ** 2 + (rgb[1] - g) ** 2 + (rgb[2] - b) ** 2
    if (dist < bestDist) {
      bestDist = dist
      best = i
    }
  }
  return best
}

function colorCode(color: Color, background: boolean, level: ColorLevel): number[] {
  const rgb = toRgb(color)
  if (rgb) {
    const [r, g, b] = rgb
    if (level === 3) return [background ? 48 : 38, 2, r, g, b]
    const n = rgbToAnsi256(r, g, b)
    if (level === 2) return [background ? 48 : 38, 5, n]
    const c16 = ansi256To16(n)
    if (c16 < 8) return [(background ? 40 : 30) + c16]
    return [(background ? 100 : 90) + (c16 - 8)]
  }
  const n = typeof color === 'number' ? color : 0
  if (level === 1) {
    if (n < 8) return [(background ? 40 : 30) + n]
    if (n < 16) return [(background ? 100 : 90) + (n - 8)]
    const c16 = ansi256To16(n)
    return c16 < 8 ? [(background ? 40 : 30) + c16] : [(background ? 100 : 90) + (c16 - 8)]
  }
  return [background ? 48 : 38, 5, Math.max(0, Math.min(255, n))]
}

/**
 * Compute the smallest SGR sequence that transitions from `prev` to `next`.
 * Returns '' when the styles are visually identical at the given color level.
 */
export function styleDiffAnsi(
  prev: Style,
  next: Style,
  level: ColorLevel = 3,
): string {
  const codes: number[] = []
  const flags: Array<[keyof Style, number, number]> = [
    ['bold', 1, 22],
    ['dim', 2, 22],
    ['italic', 3, 23],
    ['underline', 4, 24],
    ['inverse', 7, 27],
    ['strikethrough', 9, 29],
  ]
  for (const [key, on, off] of flags) {
    if (prev[key] !== next[key]) codes.push(next[key] ? on : off)
  }
  const fgChanged = prev.fg !== next.fg
  const bgChanged = prev.bg !== next.bg
  if (fgChanged && next.fg === undefined) codes.push(39)
  else if (fgChanged && next.fg !== undefined) codes.push(...colorCode(next.fg, false, level))
  if (bgChanged && next.bg === undefined) codes.push(49)
  else if (bgChanged && next.bg !== undefined) codes.push(...colorCode(next.bg, true, level))
  if (codes.length === 0) return ''
  return `\x1b[${codes.join(';')}m`
}

export function styleAnsi(style: Style, level: ColorLevel = 3): string {
  return styleDiffAnsi({}, style, level)
}
