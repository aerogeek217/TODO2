import {
  DEFAULT_CHART_NAME,
  MAP_CHART_BANDS_MAX,
  MAP_CHART_BANDS_MIN,
  MAP_CHART_CORNER_MAX,
  type MapChart,
  type MapChartAxis,
  type MapChartBands,
  type MapDoc,
  type MapNode,
  type MapPoint,
} from '../../models/maps/map-doc'
import { chartDefaults, defaultAxes, shadeColumns } from './map-chart'
import { addNode } from './map-edits'
import { columnsOf } from './map-grid'
import { kidsByParent, readTable } from './map-tables'

/**
 * A chart's edits, each pure over the map document: placing one, and
 * picking its table, its columns, its bands and its corners' names. The
 * same map comes back when nothing changes.
 */

/** A setting of a chart that names a column of its table. */
export type ChartColumnKey = 'x' | 'y' | 'colorBy' | 'shadeBy'

/** `doc` with chart `id` given `fn`'s settings (none left: no settings); the same `doc` when it is no chart or nothing changes. */
function withChart(doc: MapDoc, id: string, fn: (chart: MapChart, node: MapNode) => MapChart): MapDoc {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node || node.role !== 'chart') return doc
  const before = node.chart ?? {}
  const after = fn(before, node)
  if (JSON.stringify(after) === JSON.stringify(before)) return doc
  const { chart: _old, ...rest } = node
  void _old
  const next: MapNode = Object.keys(after).length > 0 ? { ...rest, chart: after } : rest
  return { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? next : n)) }
}

/** `chart` without the settings `keys`. */
function without(chart: MapChart, ...keys: (keyof MapChart)[]): MapChart {
  const next = { ...chart }
  for (const key of keys) delete next[key]
  return next
}

/** `chart` without a column to shade by that its axes no longer allow (`table`: what it reads). */
function shadeKept(chart: MapChart, table: MapNode | null): MapChart {
  if (chart.shadeBy === undefined) return chart
  const allowed = table !== null && shadeColumns(table, chart.x, chart.y).some((c) => c.id === chart.shadeBy)
  return allowed ? chart : without(chart, 'shadeBy')
}

/**
 * Adds a chart named `name` at `at` on the canvas; the map and its id. With
 * `opts.reads`, binds directly to that table (reusing its default numeric
 * axes); otherwise on a map with exactly one table it reads that table
 * (`map-chart.chartDefaults`), else reads nothing yet.
 */
export function addChart(
  doc: MapDoc,
  at: MapPoint,
  name = DEFAULT_CHART_NAME,
  opts?: { reads?: string },
): { doc: MapDoc; id: string | null } {
  const out = addNode(doc, { parentId: null, role: 'chart', text: name, at })
  if (out.id === null) return out
  let picks: Pick<MapNode, 'reads' | 'chart'>
  if (opts?.reads !== undefined) {
    const table = readTable(doc, { reads: opts.reads })
    if (!table) return out
    const axes = defaultAxes(table, kidsByParent(doc))
    picks = { reads: table.id, ...(axes.x !== undefined || axes.y !== undefined ? { chart: axes } : {}) }
  } else {
    picks = chartDefaults(doc)
  }
  if (picks.reads === undefined) return out
  return { doc: { ...out.doc, nodes: out.doc.nodes.map((n) => (n.id === out.id ? { ...n, ...picks } : n)) }, id: out.id }
}

/**
 * Has chart `id` read table `tableId` (a part shown as a grid; null: none).
 * Its columns were the old table's, so they go, and the new table's first
 * two columns of numbers are drawn across and up. Its bands and its
 * corners' names stay.
 */
export function setChartTable(doc: MapDoc, id: string, tableId: string | null): MapDoc {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node || node.role !== 'chart' || (node.reads ?? null) === tableId) return doc
  const table = tableId === null ? null : readTable(doc, { reads: tableId })
  if (tableId !== null && !table) return doc
  const { reads: _reads, chart: _chart, ...rest } = node
  void _reads
  void _chart
  const kept = without(node.chart ?? {}, 'x', 'y', 'colorBy', 'shadeBy', 'xAxis', 'yAxis')
  const chart: MapChart = { ...(table ? defaultAxes(table, kidsByParent(doc)) : {}), ...kept }
  const next: MapNode = { ...rest, ...(table ? { reads: table.id } : {}), ...(Object.keys(chart).length > 0 ? { chart } : {}) }
  return { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? next : n)) }
}

/**
 * Sets one of chart `id`'s columns (`key`) to column `columnId` of its
 * table; null takes it off. A column that is not the table's changes
 * nothing. A column to shade by that the new axes do not allow goes with
 * the change.
 */
export function setChartColumn(doc: MapDoc, id: string, key: ChartColumnKey, columnId: string | null): MapDoc {
  return withChart(doc, id, (chart, node) => {
    const table = readTable(doc, node)
    if (columnId !== null && !(table && columnsOf(table).some((c) => c.id === columnId))) return chart
    let next: MapChart = columnId === null ? without(chart, key) : { ...chart, [key]: columnId }
    if (key === 'x' && chart.x !== (columnId ?? undefined)) next = without(next, 'xAxis')
    if (key === 'y' && chart.y !== (columnId ?? undefined)) next = without(next, 'yAxis')
    return shadeKept(next, table)
  })
}

/** Normalizes an axis configuration against its column kind; returns `null` if bounds are invalid. */
function cleanChartAxis(axis: MapChartAxis | null, isOptions: boolean): MapChartAxis | undefined | 'invalid' {
  if (axis === null) return undefined
  const out: MapChartAxis = {}
  if (!isOptions) {
    if (axis.min !== undefined) {
      if (!Number.isFinite(axis.min)) return 'invalid'
      out.min = axis.min
    }
    if (axis.max !== undefined) {
      if (!Number.isFinite(axis.max)) return 'invalid'
      out.max = axis.max
    }
    if (out.min !== undefined && out.max !== undefined && !(out.min < out.max)) return 'invalid'
  }
  if (axis.reverse === true) out.reverse = true
  return Object.keys(out).length > 0 ? out : undefined
}

/** Updates one or both axis settings (`xAxis` / `yAxis`) on chart `id` in one pure edit; invalid bounds change nothing. */
export function setChartAxes(
  doc: MapDoc,
  id: string,
  axes: { xAxis?: MapChartAxis | null; yAxis?: MapChartAxis | null },
): MapDoc {
  return withChart(doc, id, (chart, node) => {
    const table = readTable(doc, node)
    const cols = table ? columnsOf(table) : []
    let next = { ...chart }
    if (axes.xAxis !== undefined) {
      const col = cols.find((c) => c.id === chart.x)
      const cleaned = cleanChartAxis(axes.xAxis, (col?.options?.length ?? 0) > 0)
      if (cleaned === 'invalid') return chart
      if (cleaned === undefined) next = without(next, 'xAxis')
      else next = { ...next, xAxis: cleaned }
    }
    if (axes.yAxis !== undefined) {
      const col = cols.find((c) => c.id === chart.y)
      const cleaned = cleanChartAxis(axes.yAxis, (col?.options?.length ?? 0) > 0)
      if (cleaned === 'invalid') return chart
      if (cleaned === undefined) next = without(next, 'yAxis')
      else next = { ...next, yAxis: cleaned }
    }
    return next
  })
}

/** How many bands `count` asks for, held within what a chart has. */
function bandCount(count: number): number {
  return Math.max(MAP_CHART_BANDS_MIN, Math.min(MAP_CHART_BANDS_MAX, Math.round(Number.isFinite(count) ? count : MAP_CHART_BANDS_MIN)))
}

/** Cuts chart `id` into `bands` across and up (each held from `MAP_CHART_BANDS_MIN` to `MAP_CHART_BANDS_MAX`); null: no bands. */
export function setChartBands(doc: MapDoc, id: string, bands: MapChartBands | null): MapDoc {
  return withChart(doc, id, (chart) => (bands === null ? without(chart, 'bands') : { ...chart, bands: { x: bandCount(bands.x), y: bandCount(bands.y) } }))
}

/**
 * Names corner `index` of chart `id` (cut to `MAP_CHART_CORNER_MAX`, blank: unnamed). `index` is the name's place
 * as kept: 0 top left, 1 top right, 2 bottom left, 3 bottom right of the chart with neither axis reversed
 * (`map-chart.cornerSlot` gives it for a corner as drawn).
 */
export function setChartCorner(doc: MapDoc, id: string, index: number, name: string): MapDoc {
  if (!Number.isInteger(index) || index < 0 || index > 3) return doc
  return withChart(doc, id, (chart) => {
    const corners = [0, 1, 2, 3].map((i) => (i === index ? name.trim().slice(0, MAP_CHART_CORNER_MAX) : chart.corners?.[i] ?? ''))
    return corners.some((c) => c !== '') ? { ...chart, corners } : without(chart, 'corners')
  })
}
