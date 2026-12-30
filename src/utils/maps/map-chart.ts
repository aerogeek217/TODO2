import type { MapChart, MapChartAxis, MapColorTest, MapDoc, MapGridColumn, MapNode } from '../../models/maps/map-doc'
import { cellNumber, formatCellNumber, gridValues, type GridValues } from './map-cells'
import { cellColor, columnColorer, scaleColor } from './map-colors'
import { evaluateFormula, formulaColumns, isFormulaFault, parseFormula, roundTo, type FormulaNode } from './map-formula'
import { columnsOf, optionIndex } from './map-grid'
import { kidsByParent, mapTables, readTable, type MapKids } from './map-tables'

/**
 * What a chart on the canvas draws, pure: the rows of one table (a part
 * shown as a grid) as dots, placed by two of its columns.
 *
 * **An axis** is a column. One with options has a place per option, in the
 * list's order, and a row whose text is none of them has no dot. Any other
 * column is read as numbers and runs from its lowest to its highest number
 * among the table's item rows, with room at each end: half a unit for whole
 * numbers (so 1 to 5 is drawn from 0.5 to 5.5), a twenty-fifth of the range
 * otherwise, and half a unit either side of a single value. Its ticks are
 * round numbers (1, 2 or 5 times a power of ten).
 *
 * **Bands** cut the plot into cells. A number axis is cut into as many
 * equal bands as asked for, over the axis as drawn (so five bands over 1 to
 * 5 are centered on 1, 2, 3, 4, 5). An axis of options has one band per
 * option, however many are asked for.
 *
 * **Shade by** colors each cell by a column of the table that has colors
 * and a formula naming only the axes' columns. The formula is worked out at
 * the cell's middle: each axis's column reads the value at the middle of
 * its band (on an axis of options, the number its option is, if it is one),
 * and a function across the rows (`sum(Name)`) still works across the
 * table's own rows. The result takes the column's color as a cell of the
 * table would (`columnColorer`).
 *
 * **Color by** is a column (each dot the color its row's cell has there) or,
 * with none picked, the box: the nearest box round the row that has a color
 * of its own, the table's included.
 */

// ── What a chart reads ───────────────────────────────────────────────────

/** How a column is read along an axis: by its options' places, or as numbers. */
type ChartAxisKind = 'options' | 'number'

/** How column `column` of the table `values` was worked out for can be an axis; null when it cannot (no options, and no number in any row). */
function axisKind(column: MapGridColumn, values: GridValues): ChartAxisKind | null {
  if ((column.options?.length ?? 0) > 0) return 'options'
  return values.items.some((id) => values.number(id, column.id) !== null) ? 'number' : null
}

/** The columns of `table` that can be an axis: one with options, or one that shows a number in some row. */
export function axisColumns(table: Pick<MapNode, 'columns'>, values: GridValues): MapGridColumn[] {
  return columnsOf(table).filter((c) => axisKind(c, values) !== null)
}

/** Column `column`'s formula as read, when the column can shade a chart whose axes are columns `x` and `y`; else null. */
function shadeFormula(column: MapGridColumn, columns: readonly MapGridColumn[], x: string | undefined, y: string | undefined): FormulaNode | null {
  if (column.colors === undefined || column.formula === undefined) return null
  const parsed = parseFormula(column.formula, columns)
  if (isFormulaFault(parsed)) return null
  const named = formulaColumns(parsed)
  return named.length > 0 && named.every((id) => id === x || id === y) ? parsed : null
}

/**
 * The columns of `table` a chart with axes `x` and `y` can be shaded by:
 * each has colors, and a formula that reads and names only the axes'
 * columns (one of them at least).
 */
export function shadeColumns(table: Pick<MapNode, 'columns'>, x: string | undefined, y: string | undefined): MapGridColumn[] {
  const columns = columnsOf(table)
  return columns.filter((c) => shadeFormula(c, columns, x, y) !== null)
}

/** What a chart reading table `table` draws before anything is picked: its first two columns of numbers, across and up. */
export function defaultAxes(table: MapNode, kids: MapKids): Pick<MapChart, 'x' | 'y'> {
  const values = gridValues(kids, table)
  const [x, y] = columnsOf(table).filter((c) => axisKind(c, values) === 'number')
  return { ...(x ? { x: x.id } : {}), ...(y ? { y: y.id } : {}) }
}

/**
 * What a chart placed on `doc` reads at first: the map's table when it has
 * exactly one, and that table's first two columns of numbers. Nothing when
 * the map has no table, or several.
 */
export function chartDefaults(doc: Pick<MapDoc, 'nodes' | 'manualOrder'>): Pick<MapNode, 'reads' | 'chart'> {
  const kids = kidsByParent(doc)
  const tables = mapTables(doc, kids)
  const [only] = tables
  if (tables.length !== 1 || !only) return {}
  const axes = defaultAxes(only, kids)
  return { reads: only.id, ...(axes.x !== undefined ? { chart: axes } : {}) }
}

// ── Axes ─────────────────────────────────────────────────────────────────

/** A mark along an axis: where (0 at the axis's start, 1 at its end) and what it says. */
interface ChartTick {
  at: number
  label: string
}

/** One band of an axis: where it runs (0 to 1 along the axis), and the number at its middle (null on an option that is no number). */
interface ChartBand {
  from: number
  to: number
  middle: number | null
}

/** Why an item row was omitted from a chart plot. */
type ChartOmitKind = 'missing' | 'invalidOption' | 'nonNumeric' | 'formula' | 'outOfRange'

/** An item row of the chart's table that is not plotted, with its reason. */
export interface ChartOmittedItem {
  id: string
  label: string
  kind: ChartOmitKind
  reason: string
}

/** A column drawn as an axis. */
export interface ChartAxis {
  column: MapGridColumn
  kind: ChartAxisKind
  ticks: ChartTick[]
  /** Its bands, first to last along it; none when the chart has no bands. */
  bands: ChartBand[]
  /** Whether the axis runs in reverse direction (high-to-low or last-to-first option). */
  reversed: boolean
}

/** About how many ticks a number axis has. */
const TICKS_WANTED = 5

/** The round step (1, 2 or 5 times a power of ten) nearest above `raw`. */
function niceStep(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1
  const power = 10 ** Math.floor(Math.log10(raw))
  const lead = raw / power
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10) * power
}

/** The ends a number axis is drawn between, for numbers running from `lo` to `hi` (`whole`: every one a whole number). */
function axisEnds(lo: number, hi: number, whole: boolean): { from: number; to: number } {
  const span = hi - lo
  const room = span === 0 ? 0.5 : whole ? Math.max(0.5, span / 25) : span / 25
  return { from: lo - room, to: hi + room }
}

/** The round numbers marked between `from` and `to` (`whole`: never a fraction). */
function axisTicks(from: number, to: number, whole: boolean): ChartTick[] {
  const span = to - from
  if (!(span > 0)) return []
  const step = Math.max(whole ? 1 : 0, niceStep(span / TICKS_WANTED))
  const decimals = Math.max(0, -Math.floor(Math.log10(step)))
  const out: ChartTick[] = []
  for (let i = Math.ceil(from / step - 1e-9); i * step <= to + step * 1e-9; i++) {
    const value = roundTo(i * step, decimals)
    out.push({ at: (value - from) / span, label: formatCellNumber(value, decimals) })
  }
  return out
}

/** Explains why row `rowId` has no plottable value on axis `column`. */
function explainAxisFailure(
  column: MapGridColumn,
  kind: ChartAxisKind,
  values: GridValues,
  rowId: string,
  axisOpts?: MapChartAxis,
): { kind: ChartOmitKind; reason: string } | null {
  const cell = values.cell(rowId, column.id)
  if (cell.kind === 'fault') {
    return { kind: 'formula', reason: `Formula error in ${column.name}: ${cell.reason}` }
  }
  const shown = values.shown(rowId, column.id).trim()
  if (shown === '') {
    return { kind: 'missing', reason: `Missing ${column.name}` }
  }
  if (kind === 'options') {
    if (optionIndex(column, shown) < 0) {
      return { kind: 'invalidOption', reason: `Invalid option “${shown}” in ${column.name}` }
    }
    return null
  }
  const n = values.number(rowId, column.id)
  if (n === null) {
    return { kind: 'nonNumeric', reason: `Not a number (“${shown}”) in ${column.name}` }
  }
  const min = axisOpts?.min !== undefined && Number.isFinite(axisOpts.min) ? axisOpts.min : undefined
  const max = axisOpts?.max !== undefined && Number.isFinite(axisOpts.max) ? axisOpts.max : undefined
  if ((min !== undefined && n < min) || (max !== undefined && n > max)) {
    const bound = min !== undefined && max !== undefined
      ? `outside ${min}–${max}`
      : min !== undefined
        ? `below ${min}`
        : `above ${max}`
    return { kind: 'outOfRange', reason: `${column.name} (${shown}) is ${bound}` }
  }
  return null
}

/** A number axis and where a number sits on it; null when the column has no numbers and no fixed range. */
function numberAxis(
  column: MapGridColumn,
  values: GridValues,
  bands: number | null,
  axisOpts?: MapChartAxis,
): { axis: ChartAxis; place: (rowId: string) => number | null } | null {
  const numbers: number[] = []
  for (const id of values.items) {
    const n = values.number(id, column.id)
    if (n !== null) numbers.push(n)
  }
  const fixedMin = axisOpts?.min !== undefined && Number.isFinite(axisOpts.min) ? axisOpts.min : undefined
  const fixedMax = axisOpts?.max !== undefined && Number.isFinite(axisOpts.max) ? axisOpts.max : undefined
  const hasMin = fixedMin !== undefined
  const hasMax = fixedMax !== undefined
  if (hasMin && hasMax && !(fixedMin < fixedMax)) return null
  if (numbers.length === 0 && !(hasMin && hasMax)) return null

  // With no numbers both ends are fixed (checked above), and the data's ends are not read.
  const dataMin = numbers.length > 0 ? Math.min(...numbers) : null
  const dataMax = numbers.length > 0 ? Math.max(...numbers) : null
  let lo: number
  let hi: number
  if (hasMin && hasMax) {
    lo = fixedMin
    hi = fixedMax
  } else if (hasMin) {
    lo = fixedMin
    hi = dataMax !== null && dataMax > lo ? dataMax : lo + 1
  } else if (hasMax) {
    hi = fixedMax
    lo = dataMin !== null && dataMin < hi ? dataMin : hi - 1
  } else {
    lo = dataMin ?? 0
    hi = dataMax ?? 1
  }

  const inRange = numbers.filter((n) => (!hasMin || n >= fixedMin) && (!hasMax || n <= fixedMax))
  const integerBounds = Number.isInteger(lo) && Number.isInteger(hi)
  const discreteFixed = hasMin && hasMax && integerBounds && bands !== null && hi - lo + 1 === bands
  const whole = hasMin || hasMax
    ? discreteFixed || (integerBounds && (inRange.length === 0 || inRange.every((n) => Number.isInteger(n))))
    : numbers.every((n) => Number.isInteger(n))

  const { from, to } = axisEnds(lo, hi, whole)
  const span = to - from
  const reversed = axisOpts?.reverse === true
  const rawTicks = axisTicks(from, to, whole)
  const ticks = reversed
    ? rawTicks.map((t) => ({ at: 1 - t.at, label: t.label })).sort((a, b) => a.at - b.at)
    : rawTicks
  const cut: ChartBand[] = []
  for (let i = 0; bands !== null && i < bands; i++) {
    const bFrom = i / bands
    const bTo = (i + 1) / bands
    const middle = roundTo(from + ((i + 0.5) / bands) * span, 10)
    cut.push(reversed
      ? { from: 1 - bTo, to: 1 - bFrom, middle }
      : { from: bFrom, to: bTo, middle })
  }
  if (reversed) cut.sort((a, b) => a.from - b.from)
  return {
    axis: { column, kind: 'number', ticks, bands: cut, reversed },
    place: (rowId) => {
      const n = values.number(rowId, column.id)
      if (n === null) return null
      if (hasMin && n < fixedMin) return null
      if (hasMax && n > fixedMax) return null
      const t = (n - from) / span
      return reversed ? 1 - t : t
    },
  }
}

/** An axis of options (a place and, with bands, a band per option) and where a row's option sits on it. */
function optionsAxis(
  column: MapGridColumn,
  values: GridValues,
  banded: boolean,
  axisOpts?: MapChartAxis,
): { axis: ChartAxis; place: (rowId: string) => number | null } {
  const options = column.options ?? []
  const count = options.length
  const reversed = axisOpts?.reverse === true
  const ticks = options.map((label, i) => {
    const t = (i + 0.5) / count
    return { at: reversed ? 1 - t : t, label }
  })
  if (reversed) ticks.sort((a, b) => a.at - b.at)
  const bands: ChartBand[] = banded
    ? options.map((option, i) => {
      const bFrom = i / count
      const bTo = (i + 1) / count
      const middle = cellNumber(option)
      return reversed ? { from: 1 - bTo, to: 1 - bFrom, middle } : { from: bFrom, to: bTo, middle }
    })
    : []
  if (reversed) bands.sort((a, b) => a.from - b.from)
  return {
    axis: {
      column,
      kind: 'options',
      ticks,
      bands,
      reversed,
    },
    place: (rowId) => {
      const at = optionIndex(column, values.shown(rowId, column.id))
      if (at < 0) return null
      const t = (at + 0.5) / count
      return reversed ? 1 - t : t
    },
  }
}

// ── The chart as read ────────────────────────────────────────────────────

/** A row drawn as a dot. */
interface ChartDot {
  /** The row's item. */
  id: string
  /** The item's words. */
  label: string
  /** Where it sits: 0 to 1 across (left to right) and up (bottom to top). */
  x: number
  y: number
  /** What its cells show in the two columns, as the table writes them. */
  xText: string
  yText: string
  /** Its color (a hex); null for none of its own. */
  color: string | null
}

/** One shaded cell: its band across and up (each counted from 0), and its color (a hex). */
interface ChartShade {
  x: number
  y: number
  color: string
}

/** One line of a chart's key: a color (null: none) and what has it. */
interface ChartKeyEntry {
  label: string
  color: string | null
}

/** A chart's key to one of its colorings: what it is of, and its entries or (a scale) its ends. */
export interface ChartKey {
  /** The column's name; none for the boxes. */
  name?: string
  entries: ChartKeyEntry[]
  /** A scale: its colors low to high, and what its ends say. */
  scale?: { colors: string[]; from: string; to: string }
}

/** Why a chart draws no plot, or the plot it draws. */
export type ChartRead =
  /** It reads no table. */
  | { state: 'table' }
  /** Its table, with a column across or up still to pick. */
  | { state: 'columns'; table: MapNode; x: MapGridColumn | null; y: MapGridColumn | null }
  /** Its table and both columns, and no row with a plottable value in both. */
  | { state: 'rows'; table: MapNode; x: MapGridColumn; y: MapGridColumn; totalItems: number; omitted: ChartOmittedItem[] }
  | {
    state: 'drawn'
    table: MapNode
    x: ChartAxis
    y: ChartAxis
    dots: ChartDot[]
    /** Total item rows in the table (collapsed descendants included, heading rows excluded). */
    totalItems: number
    /** Item rows omitted from the plot, in reading order, with reasons. */
    omitted: ChartOmittedItem[]
    /** The shaded cells (none without bands or a column to shade by). */
    shades: ChartShade[]
    /** The column it is shaded by, when it is. */
    shadeBy: MapGridColumn | null
    /**
     * The names of its four corners as drawn (top left, top right, bottom left, bottom right; blank: unnamed) at 2
     * by 2; else null. A name belongs to its quarter of the data, so a reversed axis moves it with the dots, the
     * bands and the shades (`cornerSlot`).
     */
    corners: [string, string, string, string] | null
    colorKey: ChartKey | null
    shadeKey: ChartKey | null
  }

const TEST_WORDS: Readonly<Record<MapColorTest, string>> = { is: '', atLeast: 'at least ', over: 'over ', atMost: 'at most ', under: 'under ' }

/** The key to column `column`'s colors: a line per rule, or a scale's colors and ends. Null for a column without colors. */
function columnKey(column: MapGridColumn, values: GridValues): ChartKey | null {
  const colors = column.colors
  if (colors === undefined) return null
  if (colors.kind === 'rules') {
    return { name: column.name, entries: colors.rules.filter((r) => r.value.trim() !== '').map((r) => ({ label: `${TEST_WORDS[r.test]}${r.value.trim()}`, color: r.color })) }
  }
  const stops = [0, 0.25, 0.5, 0.75, 1].map((t) => scaleColor(colors, t))
  const options = column.options
  if (options !== undefined && options.length > 0) return { name: column.name, entries: [], scale: { colors: stops, from: options[0] ?? '', to: options.at(-1) ?? '' } }
  let lowest: number | null = null
  let highest: number | null = null
  for (const id of values.items) {
    const n = values.number(id, column.id)
    if (n === null) continue
    lowest = lowest === null ? n : Math.min(lowest, n)
    highest = highest === null ? n : Math.max(highest, n)
  }
  const from = colors.from ?? lowest
  const to = colors.to ?? highest
  if (from === null || to === null) return null
  const written = (n: number) => formatCellNumber(n, Number.isInteger(n) ? 0 : values.decimals(column.id) || 2)
  return { name: column.name, entries: [], scale: { colors: stops, from: written(from), to: written(to) } }
}

/**
 * Reads chart `node` of `doc` (`kids`: every node's children in order;
 * `wordsOf`: a row's words as drawn, its task's title for a task item).
 * `values`: its table's values, when the caller has worked them out.
 */
export function readChart(
  doc: Pick<MapDoc, 'nodes'>,
  kids: MapKids,
  node: Pick<MapNode, 'reads' | 'chart'>,
  wordsOf: (item: MapNode) => string = (item) => item.text,
  values?: GridValues,
): ChartRead {
  const table = readTable(doc, node)
  if (!table) return { state: 'table' }
  const chart = node.chart ?? {}
  const columns = columnsOf(table)
  const column = (id: string | undefined) => (id === undefined ? null : columns.find((c) => c.id === id) ?? null)
  const xColumn = column(chart.x)
  const yColumn = column(chart.y)
  if (!xColumn || !yColumn) return { state: 'columns', table, x: xColumn, y: yColumn }
  const cells = values ?? gridValues(kids, table)
  const byId = new Map(doc.nodes.map((n) => [n.id, n]))
  const banded = chart.bands !== undefined
  const xKind: ChartAxisKind = (xColumn.options?.length ?? 0) > 0 ? 'options' : 'number'
  const yKind: ChartAxisKind = (yColumn.options?.length ?? 0) > 0 ? 'options' : 'number'
  const across = xKind === 'options'
    ? optionsAxis(xColumn, cells, banded, chart.xAxis)
    : numberAxis(xColumn, cells, chart.bands?.x ?? null, chart.xAxis)
  const up = yKind === 'options'
    ? optionsAxis(yColumn, cells, banded, chart.yAxis)
    : numberAxis(yColumn, cells, chart.bands?.y ?? null, chart.yAxis)

  const omitted: ChartOmittedItem[] = []
  const recordOmitted = (id: string, item: MapNode) => {
    const fx = explainAxisFailure(xColumn, xKind, cells, id, chart.xAxis)
    const fy = explainAxisFailure(yColumn, yKind, cells, id, chart.yAxis)
    const primary = fx?.kind === 'formula' ? fx : fy?.kind === 'formula' ? fy : (fx ?? fy)
    const reason = fx && fy ? `${fx.reason}; ${fy.reason}` : primary?.reason ?? `Missing ${xColumn.name} or ${yColumn.name}`
    omitted.push({ id, label: wordsOf(item), kind: primary?.kind ?? 'missing', reason })
  }

  if (!across || !up) {
    for (const id of cells.items) {
      const item = byId.get(id)
      if (item) recordOmitted(id, item)
    }
    return { state: 'rows', table, x: xColumn, y: yColumn, totalItems: cells.items.length, omitted }
  }

  const colorColumn = column(chart.colorBy)
  /** The box a row is in: the nearest part round it, the table itself for a row directly in it. */
  const boxOf = (item: MapNode): MapNode => {
    const seen = new Set<string>()
    for (let n: MapNode | undefined = item; n && n.id !== table.id && n.parentId !== null && !seen.has(n.id);) {
      seen.add(n.id)
      n = byId.get(n.parentId)
      if (n?.role === 'part') return n
    }
    return table
  }
  /** A box's color: its own, else that of the nearest box round it that has one, the table's last. */
  const boxColor = (box: MapNode): string | null => {
    const seen = new Set<string>()
    for (let n: MapNode | undefined = box; n && !seen.has(n.id);) {
      if (n.color !== undefined) return n.color
      if (n.id === table.id || n.parentId === null) return null
      seen.add(n.id)
      n = byId.get(n.parentId)
    }
    return null
  }

  const dots: ChartDot[] = []
  const boxes: MapNode[] = []
  for (const id of cells.items) {
    const item = byId.get(id)
    if (!item) continue
    const x = across.place(id)
    const y = up.place(id)
    if (x === null || y === null) {
      recordOmitted(id, item)
      continue
    }
    let color: string | null
    if (colorColumn) {
      color = cellColor(colorColumn, cells, id)
    } else {
      const box = boxOf(item)
      if (!boxes.includes(box)) boxes.push(box)
      color = boxColor(box)
    }
    dots.push({ id, label: wordsOf(item), x, y, xText: cells.shown(id, xColumn.id), yText: cells.shown(id, yColumn.id), color })
  }
  if (dots.length === 0) return { state: 'rows', table, x: xColumn, y: yColumn, totalItems: cells.items.length, omitted }

  const shadeColumn = banded ? column(chart.shadeBy) : null
  const formula = shadeColumn ? shadeFormula(shadeColumn, columns, xColumn.id, yColumn.id) : null
  const shades: ChartShade[] = []
  if (shadeColumn && formula) {
    const colorOf = columnColorer(shadeColumn, cells)
    const rows = new Map<string, readonly (number | null)[]>()
    across.axis.bands.forEach((bx, ix) => up.axis.bands.forEach((by, iy) => {
      const value = evaluateFormula(formula, {
        cell: (id) => (id === xColumn.id ? bx.middle : id === yColumn.id ? by.middle : null),
        rows: (id) => {
          let all = rows.get(id)
          if (!all) rows.set(id, all = cells.items.map((row) => cells.number(row, id)))
          return all
        },
      })
      const color = isFormulaFault(value) ? null : colorOf(value)
      if (color !== null) shades.push({ x: ix, y: iy, color })
    }))
  }

  const corners = across.axis.bands.length === 2 && up.axis.bands.length === 2
    ? ([0, 1, 2, 3].map((i) => chart.corners?.[cornerSlot(i, across.axis, up.axis)] ?? '') as [string, string, string, string])
    : null
  // The boxes tell the dots apart only when the rows are in more than one.
  const colorKey = colorColumn
    ? columnKey(colorColumn, cells)
    : boxes.length > 1 ? { entries: boxes.map((b) => ({ label: b.text.trim() || 'Box', color: boxColor(b) })) } : null
  return {
    state: 'drawn',
    table,
    x: across.axis,
    y: up.axis,
    dots,
    totalItems: cells.items.length,
    omitted,
    shades,
    shadeBy: formula ? shadeColumn : null,
    corners,
    colorKey,
    shadeKey: shadeColumn && formula && shades.length > 0 ? columnKey(shadeColumn, cells) : null,
  }
}

/**
 * Where the name of the corner drawn at `index` (0 top left, 1 top right, 2
 * bottom left, 3 bottom right) is kept in `MapChart.corners`, whose places
 * are the corners of a chart with neither axis reversed: the low end of the
 * axis across is its left, the high end of the axis up its top. An axis
 * reversed turns the corners round with it, so a name stays with its quarter
 * of the data. The same turn leads back: a place's corner as drawn.
 */
export function cornerSlot(index: number, x: Pick<ChartAxis, 'reversed'>, y: Pick<ChartAxis, 'reversed'>): number {
  return index ^ (x.reversed ? 1 : 0) ^ (y.reversed ? 2 : 0)
}

// ── Placing the dots ─────────────────────────────────────────────────────

/** The plot's size on the canvas: a chart is as wide and as tall as this draws, with no width of its own. */
export const CHART_PLOT = { w: 420, h: 300 } as const
/** A dot's radius, how far apart the dots of one spot are stacked, and the room between a dot and its words. */
export const CHART_DOT_RADIUS = 4.5
const STACK_PITCH = 14
export const CHART_LABEL_GAP = 5
/** The most room a dot's words take, and about how wide a character of them is. */
const CHART_LABEL_MAX = 128
const CHARACTER_WIDTH = 6.1
const LABEL_HEIGHT = 14
/** The room kept between a dot's words and another dot or its words. */
const WORDS_APART = 4

/** A dot where it is drawn. */
export interface ChartMark extends ChartDot {
  /** Its center in the plot, from the plot's top left. */
  px: number
  py: number
  /** Which side of it its words are on. */
  side: 'left' | 'right'
  /** The most room its words take: up to the plot's edge, the next dot on their line or the words of another. */
  room: number
}

/** About how wide words `label` are drawn beside a dot. */
function labelWidth(label: string): number {
  return Math.min(CHART_LABEL_MAX, Math.ceil(label.length * CHARACTER_WIDTH))
}

/** The words of a dot as placed: where they run across the plot, and their line. */
interface PlacedWords {
  mark: ChartMark
  x0: number
  x1: number
}

/**
 * Where each dot is drawn in a plot of `plot`'s size. Dots on one spot are
 * stacked down it, a row each, centered on the spot (and kept inside the
 * plot), so their words read as a list. A dot's words go to its right, or
 * to its left where the right has no room for them and the left has: room
 * ends at the plot's edge, at another dot on their line and at the words of
 * a dot placed before. With room on neither side they stay on the right,
 * unless the left has half as much room again, and are cut short (`room`),
 * so no words run over a dot or over each other.
 */
export function placeDots(dots: readonly ChartDot[], plot: { w: number; h: number } = CHART_PLOT): ChartMark[] {
  const spots = new Map<string, ChartDot[]>()
  for (const dot of dots) {
    const key = `${Math.round(dot.x * plot.w * 2)}:${Math.round(dot.y * plot.h * 2)}`
    const list = spots.get(key)
    if (list) list.push(dot)
    else spots.set(key, [dot])
  }
  const marks: ChartMark[] = []
  for (const stack of spots.values()) {
    const [first] = stack
    if (!first) continue
    const px = first.x * plot.w
    const tall = (stack.length - 1) * STACK_PITCH
    const spot = (1 - first.y) * plot.h
    // The stack centered on the spot, moved to stay inside the plot.
    const top = Math.max(CHART_DOT_RADIUS, Math.min(plot.h - CHART_DOT_RADIUS - tall, spot - tall / 2))
    stack.forEach((dot, i) => marks.push({ ...dot, px, py: stack.length === 1 ? spot : top + i * STACK_PITCH, side: 'right', room: 0 }))
  }
  const reach = CHART_DOT_RADIUS + CHART_LABEL_GAP
  const placed: PlacedWords[] = []
  /** The room for the words of `mark` on side `side`, past every other dot on their line and the words in `others`. */
  const roomOn = (mark: ChartMark, side: 'left' | 'right', others: readonly PlacedWords[]): number => {
    let edge = side === 'right' ? plot.w : 0
    for (const other of marks) {
      if (other === mark || Math.abs(other.py - mark.py) >= LABEL_HEIGHT / 2 + CHART_DOT_RADIUS) continue
      if (side === 'right' && other.px > mark.px) edge = Math.min(edge, other.px - CHART_DOT_RADIUS - WORDS_APART)
      if (side === 'left' && other.px < mark.px) edge = Math.max(edge, other.px + CHART_DOT_RADIUS + WORDS_APART)
    }
    for (const words of others) {
      if (words.mark === mark || Math.abs(words.mark.py - mark.py) >= LABEL_HEIGHT) continue
      if (side === 'right' && words.x1 > mark.px) edge = Math.min(edge, words.x0 - WORDS_APART)
      if (side === 'left' && words.x0 < mark.px) edge = Math.max(edge, words.x1 + WORDS_APART)
    }
    return side === 'right' ? edge - (mark.px + reach) : mark.px - reach - edge
  }
  for (const mark of marks) {
    const width = labelWidth(mark.label)
    const right = roomOn(mark, 'right', placed)
    const left = roomOn(mark, 'left', placed)
    if (right < width && (left >= width || left > right * 1.5)) mark.side = 'left'
    const taken = Math.max(0, Math.min(width, mark.side === 'right' ? right : left))
    placed.push(mark.side === 'right'
      ? { mark, x0: mark.px + reach, x1: mark.px + reach + taken }
      : { mark, x0: mark.px - reach - taken, x1: mark.px - reach })
  }
  // Words are drawn in what room is theirs: about their own width, and what is free past it.
  for (const mark of marks) mark.room = Math.max(0, Math.min(CHART_LABEL_MAX, roomOn(mark, mark.side, placed)))
  return marks
}
