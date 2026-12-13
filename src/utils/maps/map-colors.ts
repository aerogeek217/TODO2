import {
  MAP_COLOR_RULE_LIMIT,
  MAP_COLOR_VALUE_MAX,
  isMapColorTest,
  type MapColorRule,
  type MapColumnColors,
  type MapDoc,
  type MapGridColumn,
} from '../../models/maps/map-doc'
import { isValidCssColor } from '../css'
import { cellNumber, type GridValues } from './map-cells'
import { optionIndex } from './map-grid'

/**
 * What color a value takes in a table's column, pure: the one answer the
 * table's cells, and anything else that reads the column, ask for
 * (`cellColor` for a row's cell, `columnColorer` for a bare value).
 *
 * **Rules** are discrete: the first rule that fits colors the value. `is`
 * compares numbers when the value and the rule's are both numbers, else
 * text without regard to case. `at least`, `over`, `at most` and `under`
 * compare numbers; on a column with options, where both are options, their
 * places in the list. A blank value takes no color, and a rule with a blank
 * value fits nothing.
 *
 * **A scale** is continuous: a number takes the color at its place between
 * the scale's ends — From and To when they are set, else the lowest and the
 * highest number among the table's item rows — and one past an end takes
 * that end's color. On a column with options the scale runs along the list:
 * the first option is low, the last high, and text that is no option has no
 * color. Colors are mixed in OKLab, so the steps between two colors look
 * even and a mix of two hues does not go gray.
 */

/** A bare value of a column: a cell's text, or a number worked out; null for none. */
export type ColumnValue = string | number | null

type Scale = Extract<MapColumnColors, { kind: 'scale' }>

// ── Mixing ───────────────────────────────────────────────────────────────

type Triple = readonly [number, number, number]

/** A hex (`#rgb` or `#rrggbb`) as its red, green and blue, each 0 to 255; black when it does not read. */
function rgbOf(hex: string): Triple {
  const digits = hex.replace(/^#/, '')
  const six = digits.length === 3 ? [...digits].map((c) => c + c).join('') : digits
  const n = /^[0-9a-fA-F]{6}$/.test(six) ? parseInt(six, 16) : 0
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function hexOf(rgb: Triple): string {
  return `#${rgb.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('')}`
}

const toLinear = (c: number): number => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

const fromLinear = (c: number): number => {
  const v = Math.max(0, Math.min(1, c))
  return (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055) * 255
}

/** sRGB (0 to 255) as OKLab (Björn Ottosson's matrices). */
function oklabOf(rgb: Triple): Triple {
  const [r, g, b] = [toLinear(rgb[0]), toLinear(rgb[1]), toLinear(rgb[2])]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function rgbOfOklab(lab: Triple): Triple {
  const l = (lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2]) ** 3
  const m = (lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2]) ** 3
  const s = (lab[0] - 0.0894841775 * lab[1] - 1.291485548 * lab[2]) ** 3
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
}

/** The color `t` of the way (0 to 1) from hex `a` to hex `b`, mixed in OKLab, as `#rrggbb`; the ends are the colors themselves. */
export function mixColors(a: string, b: string, t: number): string {
  if (!(t > 0)) return hexOf(rgbOf(a))
  if (t >= 1) return hexOf(rgbOf(b))
  const from = oklabOf(rgbOf(a))
  const to = oklabOf(rgbOf(b))
  return hexOf(rgbOfOklab([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t]))
}

/** The color of scale `scale` at `t` (0: low, 1: high; its middle color, when it has one, at one half). */
export function scaleColor(scale: Pick<Scale, 'low' | 'high' | 'mid'>, t: number): string {
  const at = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0
  if (scale.mid === undefined) return mixColors(scale.low, scale.high, at)
  return at <= 0.5 ? mixColors(scale.low, scale.mid, at * 2) : mixColors(scale.mid, scale.high, (at - 0.5) * 2)
}

// ── What color a value takes ─────────────────────────────────────────────

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Whether `rule` fits the value (its text, and its number when it is one) in `column`. */
function fits(rule: MapColorRule, column: MapGridColumn, text: string, number: number | null): boolean {
  const want = rule.value.trim()
  if (want === '') return false
  const wanted = cellNumber(want)
  if (rule.test === 'is') return number !== null && wanted !== null ? number === wanted : sameText(text, want)
  // In order: by their places in the column's options when both are options, else as numbers.
  let a = number
  let b = wanted
  if (column.options !== undefined) {
    const i = optionIndex(column, text)
    const j = optionIndex(column, want)
    if (i >= 0 && j >= 0) {
      a = i
      b = j
    }
  }
  if (a === null || b === null) return false
  if (rule.test === 'atLeast') return a >= b
  if (rule.test === 'over') return a > b
  if (rule.test === 'atMost') return a <= b
  return a < b
}

/**
 * The ends a scale on column `column` runs between: From and To where they
 * are set, else the lowest and the highest number among the table's item
 * rows. Null when an end is not set and the column shows no number.
 */
function scaleEnds(column: MapGridColumn, scale: Scale, values: GridValues): { from: number; to: number } | null {
  if (scale.from !== undefined && scale.to !== undefined) return { from: scale.from, to: scale.to }
  let lowest: number | null = null
  let highest: number | null = null
  for (const rowId of values.items) {
    const n = values.number(rowId, column.id)
    if (n === null) continue
    lowest = lowest === null ? n : Math.min(lowest, n)
    highest = highest === null ? n : Math.max(highest, n)
  }
  const from = scale.from ?? lowest
  const to = scale.to ?? highest
  return from === null || to === null ? null : { from, to }
}

/**
 * What color (a hex, or null for none) a bare value takes in column
 * `column` of the table `values` was worked out for. Made once for a
 * column and asked many times: a scale's ends are found on the first ask.
 */
export function columnColorer(column: MapGridColumn, values: GridValues): (value: ColumnValue) => string | null {
  const colors = column.colors
  if (colors === undefined) return () => null
  let ends: { from: number; to: number } | null | undefined
  return (value) => {
    if (value === null) return null
    const text = typeof value === 'number' ? String(value) : value.trim()
    if (text === '') return null
    const number = typeof value === 'number' ? value : cellNumber(text)
    if (colors.kind === 'rules') return colors.rules.find((r) => fits(r, column, text, number))?.color ?? null
    if (column.options !== undefined) {
      const at = optionIndex(column, text)
      if (at < 0) return null
      return scaleColor(colors, column.options.length > 1 ? at / (column.options.length - 1) : 0)
    }
    if (number === null) return null
    if (ends === undefined) ends = scaleEnds(column, colors, values)
    const { from, to } = ends ?? { from: number, to: number }
    return scaleColor(colors, to === from ? 0 : (number - from) / (to - from))
  }
}

/** The colorers made for each table's columns, kept while the table's values are. */
const colorers = new WeakMap<GridValues, WeakMap<MapGridColumn, (value: ColumnValue) => string | null>>()

/**
 * What color (a hex, or null for none) the cell of row `rowId` — an item,
 * or a box inside the table — takes in column `column`, from what the cell
 * shows: its text, or the number a formula worked out. A blank cell, and
 * one whose formula cannot be worked out, has none.
 */
export function cellColor(column: MapGridColumn, values: GridValues, rowId: string): string | null {
  if (column.colors === undefined) return null
  let ofTable = colorers.get(values)
  if (!ofTable) colorers.set(values, ofTable = new WeakMap())
  let colorer = ofTable.get(column)
  if (!colorer) ofTable.set(column, colorer = columnColorer(column, values))
  const cell = values.cell(rowId, column.id)
  return cell.kind === 'text' ? colorer(cell.text) : cell.kind === 'result' ? colorer(cell.value) : null
}

// ── Stored, and the edit ─────────────────────────────────────────────────

/**
 * Colors as stored: rules that read (a test, a value cut to
 * `MAP_COLOR_VALUE_MAX`, a hex), the first `MAP_COLOR_RULE_LIMIT`; or a
 * scale with a low and a high hex, its middle and its ends when they read.
 * Null for no colors: no rule left, a scale without both ends' colors.
 */
export function storedColors(colors: MapColumnColors | null): MapColumnColors | null {
  if (colors === null) return null
  if (colors.kind === 'rules') {
    const rules = colors.rules
      .filter((r) => isMapColorTest(r.test) && typeof r.value === 'string' && isValidCssColor(r.color))
      .slice(0, MAP_COLOR_RULE_LIMIT)
      .map((r): MapColorRule => ({ test: r.test, value: r.value.slice(0, MAP_COLOR_VALUE_MAX), color: r.color }))
    return rules.length > 0 ? { kind: 'rules', rules } : null
  }
  if (!isValidCssColor(colors.low) || !isValidCssColor(colors.high)) return null
  return {
    kind: 'scale',
    low: colors.low,
    high: colors.high,
    ...(isValidCssColor(colors.mid) ? { mid: colors.mid } : {}),
    ...(typeof colors.from === 'number' && Number.isFinite(colors.from) ? { from: colors.from } : {}),
    ...(typeof colors.to === 'number' && Number.isFinite(colors.to) ? { to: colors.to } : {}),
  }
}

/**
 * Sets the colors of column `columnId` of part `id` (`storedColors`), or
 * takes them off (null, or colors that come to none). The same map when
 * nothing changes.
 */
export function setColumnColors(doc: MapDoc, id: string, columnId: string, colors: MapColumnColors | null): MapDoc {
  const next = storedColors(colors)
  const part = doc.nodes.find((n) => n.id === id)
  const column = part?.role === 'part' ? part.columns?.find((c) => c.id === columnId) : undefined
  if (!part || !column || JSON.stringify(column.colors ?? null) === JSON.stringify(next)) return doc
  const { colors: _old, ...rest } = column
  void _old
  const changed: MapGridColumn = next === null ? rest : { ...rest, colors: next }
  const columns = (part.columns ?? []).map((c) => (c.id === columnId ? changed : c))
  return { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? { ...n, columns } : n)) }
}
