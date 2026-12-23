import {
  DEFAULT_COLUMN_NAME,
  DEFAULT_MAP_NAME,
  DEFAULT_MAP_VIEW,
  MAP_CELL_MAX,
  MAP_CHART_BANDS_MAX,
  MAP_CHART_BANDS_MIN,
  MAP_CHART_CORNER_MAX,
  MAP_COLOR_RULE_LIMIT,
  MAP_COLOR_VALUE_MAX,
  MAP_COLUMN_LIMIT,
  MAP_COLUMN_NAME_MAX,
  MAP_COORD_MAX,
  MAP_GRID_COL_WIDTH_MAX,
  MAP_GRID_COL_WIDTH_MIN,
  MAP_ID_MAX,
  MAP_LINK_LABEL_MAX,
  MAP_LINK_LIMIT,
  MAP_NAME_MAX,
  MAP_NODE_LIMIT,
  MAP_NODE_WIDTH_MAX,
  MAP_NODE_WIDTH_MIN,
  MAP_NOTES_MAX,
  MAP_OPTION_LIMIT,
  MAP_OPTION_MAX,
  MAP_TEXT_MAX,
  isMapColorTest,
  isMapLinkEnds,
  isMapLinkSide,
  isMapLinkStyle,
  isMapNodeRole,
  isMapTimelineScale,
  isMapObjectRole,
  isMapReaderRole,
  isMapView,
  type MapBoard,
  type MapCompare,
  type MapCompareBest,
  type MapChart,
  type MapChartAxis,
  type MapLastIds,
  type MapColorRule,
  type MapColumnColors,
  type MapDoc,
  type MapFixedColumnKey,
  type MapGridColumn,
  type MapBoardField,
  type MapDateColumnKey,
  type MapGridColumnNames,
  type MapGridColumnWidths,
  type MapLink,
  type MapLinkEnds,
  type MapLinkSide,
  type MapNode,
  type MapPartForm,
  type MapPoint,
  type MapTimelineShows,
  type MapTimelineSpan,
} from '../../models/maps/map-doc'
import {
  DEFAULT_MAP_KIND_ICON,
  MAP_KIND_NAME_MAX,
  NEUTRAL_MAP_KIND_COLOR,
  isMapKindIcon,
  isMapKindMeaning,
  meaningOfGlyph,
  type MapKind,
} from '../../models/maps/map-kind'
import { isEmoji, isLineIconKey, pickIconValue } from '../../models/icon'
import { isLayoutHue } from '../../utils/layout-hue'
import { isRecord } from '../../utils/is-record'
import { isValidCssColor } from '../../utils/css'
import { plural } from '../../utils/text'
import { isDayKey, normalDates, type MapDates } from '../../utils/maps/map-dates'
import { defaultStyle, withLook } from '../../utils/maps/link-look'
import { isStoredFormula } from '../../utils/maps/map-formula'
import { freeColumnName } from '../../utils/maps/map-grid'

/**
 * The import rules of the two Maps tables (`maps`, `mapKinds`), named in
 * `import-validation.ts`'s `IMPORT_TABLES`: what a row must be (`check`),
 * the row as stored (`pick`), and what the pick drops or resets, in words
 * (`fixes`). The import, the audit (`validateRow`, `rowFixes`,
 * `sanitizeRow`) and the Maps repository's read all go through them.
 *
 * **A map is repaired, never refused**, once its id reads: its check passes
 * any object with a usable id, and its pick rebuilds everything else,
 * naming each repair (a node that doesn't read, a repeated id, a parent
 * that is gone, a cycle of parents, a link whose end is gone, the parts past
 * `MAP_NODE_LIMIT` / `MAP_LINK_LIMIT` …). The audit's cleanup deletes a row
 * its check rejects, and a map holds weeks of thinking; so its faults are
 * fixes, which the import reports and the cleanup writes, as a layout's are.
 */

type CheckResult = true | string
type Raw = Record<string, unknown>
/** Every key of `T`, optional ones included (`import-validation`'s field-coverage guard). */
type AllFields<T> = { [K in keyof Required<T>]: T[K] }

function isOptId(v: unknown): boolean {
  return v === undefined || v === null || (Number.isSafeInteger(v) && (v as number) >= 1)
}

function isRef(v: unknown): v is number {
  return Number.isSafeInteger(v) && (v as number) >= 1
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function isDateLike(v: unknown): v is Date | string {
  if (v instanceof Date) return !isNaN(v.getTime())
  if (typeof v === 'string') return !isNaN(Date.parse(v))
  return false
}

function toDate(v: Date | string): Date {
  return v instanceof Date ? v : new Date(v)
}

/** A node or link id: text of 1 to `MAP_ID_MAX` characters. */
function isMapId(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= MAP_ID_MAX
}

function isPoint(v: unknown): v is MapPoint {
  return isRecord(v) && isFiniteNum(v.x) && isFiniteNum(v.y)
    && Math.abs(v.x) <= MAP_COORD_MAX && Math.abs(v.y) <= MAP_COORD_MAX
}

/** The order a map without a readable one gets: after every other map. */
const MAP_ORDER_RESET = Number.MAX_SAFE_INTEGER

// --- maps ---

/** A `maps` row: any object with a usable id (absent, or a whole number from 1). Everything else is repaired (`readMap`). */
export function checkMap(v: unknown): CheckResult {
  if (!isRecord(v)) return 'not an object'
  if (!isOptId(v.id)) return 'id'
  return true
}

/** A map's name as stored: at most `MAP_NAME_MAX` long; a missing or blank one becomes `Map`. */
function mapName(v: unknown): { name: string; fix?: string } {
  if (typeof v === 'string' && v.trim().length > 0 && v.length <= MAP_NAME_MAX) return { name: v }
  const trimmed = typeof v === 'string' ? v.trim() : ''
  if (trimmed.length === 0) return { name: DEFAULT_MAP_NAME, fix: 'name reset' }
  return { name: trimmed.slice(0, MAP_NAME_MAX), fix: 'name shortened' }
}

/** Counts each repair once, in the order first met, as `what` or `n what`. */
class Fixes {
  private readonly counts = new Map<string, { one: string; many: string; n: number }>()

  add(one: string, many: string = one): void {
    const entry = this.counts.get(one)
    if (entry) entry.n++
    else this.counts.set(one, { one, many, n: 1 })
  }

  list(): string[] {
    return [...this.counts.values()].map(({ one, many, n }) => (n === 1 ? one : `${n} ${many}`))
  }
}

/** A stored node's notes: text up to `MAP_NOTES_MAX`; blank = none. */
function pickNotes(v: unknown, fixes: Fixes): string | undefined {
  if (v === undefined || v === null) return undefined
  if (typeof v !== 'string') {
    fixes.add('details dropped')
    return undefined
  }
  if (v.trim() === '') return undefined
  if (v.length > MAP_NOTES_MAX) {
    fixes.add('details shortened')
    return v.slice(0, MAP_NOTES_MAX)
  }
  return v
}

/**
 * The nodes as stored: the first `MAP_NODE_LIMIT` that read (an id, an
 * object), each id once (a repeat gets a new id), every field read or
 * dropped; then each parent checked — one not in the map, or one in a
 * cycle of parents, sets the node at the top level (in Unsorted, without a
 * place) — and each task held by one node only.
 */
function pickNodes(raw: unknown, fixes: Fixes): MapNode[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    fixes.add('items dropped')
    return []
  }
  const nodes: MapNode[] = []
  const ids = new Set<string>()
  const rawIds = idsIn(raw as unknown[])
  let past = 0
  let renewed = 1
  for (const v of raw as unknown[]) {
    if (!isRecord(v) || !isMapId(v.id)) {
      fixes.add('item dropped', 'items dropped')
      continue
    }
    if (nodes.length >= MAP_NODE_LIMIT) {
      past++
      continue
    }
    let id = v.id
    if (ids.has(id)) {
      while (ids.has(`r${renewed}`) || rawIds.has(`r${renewed}`)) renewed++
      id = `r${renewed}`
      fixes.add('repeated item id renewed', 'repeated item ids renewed')
    }
    ids.add(id)
    let text = ''
    if (typeof v.text === 'string') {
      text = v.text
      if (text.length > MAP_TEXT_MAX) {
        text = text.slice(0, MAP_TEXT_MAX)
        fixes.add('words shortened')
      }
    } else if (v.text !== undefined) {
      fixes.add('words reset')
    }
    if (!isMapNodeRole(v.role)) fixes.add('kind of item reset')
    if (!isFiniteNum(v.order)) fixes.add('order reset')
    if (v.kindId !== undefined && v.kindId !== null && !isRef(v.kindId)) fixes.add('type dropped')
    if (v.statusId !== undefined && v.statusId !== null && !isRef(v.statusId)) fixes.add('status dropped', 'statuses dropped')
    if (v.color !== undefined && v.color !== null && !isValidCssColor(v.color)) fixes.add('color dropped', 'colors dropped')
    if (v.taskId !== undefined && v.taskId !== null && !isRef(v.taskId)) fixes.add('task dropped')
    if (v.at !== undefined && v.at !== null && !isPoint(v.at)) fixes.add('place dropped')
    if (v.parentId !== undefined && v.parentId !== null && !isMapId(v.parentId)) fixes.add('parent dropped')
    const dates = pickDates(v.start, v.end, fixes)
    const node = {
      id,
      parentId: isMapId(v.parentId) ? v.parentId : null,
      order: isFiniteNum(v.order) ? v.order : Number.MAX_SAFE_INTEGER,
      role: isMapNodeRole(v.role) ? v.role : 'item',
      text,
      kindId: isRef(v.kindId) ? v.kindId : undefined,
      statusId: isRef(v.statusId) ? v.statusId : undefined,
      color: isValidCssColor(v.color) ? v.color : undefined,
      notes: pickNotes(v.notes, fixes),
      resolved: v.resolved === true ? true : undefined,
      taskId: isRef(v.taskId) ? v.taskId : undefined,
      at: isPoint(v.at) ? { x: v.at.x, y: v.at.y } : undefined,
      folded: v.folded === true ? true : undefined,
      steps: v.steps === true ? true : undefined,
      start: dates?.start,
      end: dates?.end,
      shows: pickShows(v.shows, fixes),
      span: pickSpan(v.span, fixes),
      reads: pickReads(v.reads, v.role === 'board' || v.role === 'comparison' ? v.role : 'chart', fixes),
      chart: pickChart(v.chart, fixes),
      board: pickBoard(v.board, fixes),
      compare: pickCompare(v.compare, fixes),
      form: pickForm(v.form, fixes),
      columns: pickColumns(v.columns, fixes),
      columnWidths: pickColumnWidths(v.columnWidths, fixes),
      columnNames: pickColumnNames(v.columnNames, fixes),
      hiddenColumns: pickHiddenColumns(v.hiddenColumns, fixes),
      fieldColumns: pickFieldColumns(v.fieldColumns, fixes),
      cells: pickCells(v.cells, fixes),
      width: pickWidth(v.width, fixes),
    } satisfies AllFields<MapNode>
    nodes.push(compact(node))
  }
  if (past > 0) fixes.add(`${plural(past, 'item', 'items')} past ${MAP_NODE_LIMIT} dropped`)
  const byId = new Map(nodes.map((n) => [n.id, n]))
  // A parent not in the map: the node goes to the top level.
  for (const n of nodes) {
    if (n.parentId !== null && !byId.has(n.parentId)) {
      n.parentId = null
      fixes.add('item with a missing parent moved to the top', 'items with a missing parent moved to the top')
    }
  }
  // A cycle of parents: walking up from a node comes back round; the node met twice goes to the top level.
  for (const start of nodes) {
    const seen = new Set<string>()
    for (let n: MapNode | undefined = start; n && n.parentId !== null; n = byId.get(n.parentId)) {
      if (seen.has(n.id)) {
        n.parentId = null
        fixes.add('cycle of items broken', 'cycles of items broken')
        break
      }
      seen.add(n.id)
    }
  }
  // A task sits in one place on a map: the first node holding it keeps it.
  const tasks = new Set<number>()
  for (const n of nodes) {
    if (n.taskId === undefined) continue
    if (tasks.has(n.taskId)) {
      delete n.taskId
      fixes.add('repeated task dropped', 'repeated tasks dropped')
    } else {
      tasks.add(n.taskId)
    }
  }
  // A node in a parent has no place of its own on the canvas, nor a width.
  for (const n of nodes) {
    if (n.parentId === null) continue
    delete n.at
    delete n.width
  }
  repairObjects(nodes, fixes)
  repairGrids(nodes, fixes)
  repairReaders(nodes, fixes)
  // A task item's dates are its task's.
  for (const n of nodes) {
    if (n.taskId !== undefined && (n.start !== undefined || n.end !== undefined)) {
      delete n.start
      delete n.end
      fixes.add('dates of a task item dropped')
    }
  }
  return nodes
}

/** A node's stored dates (`map-dates.normalDates`); a value that is not a calendar day is dropped. */
function pickDates(start: unknown, end: unknown, fixes: Fixes): MapDates | null {
  const read = (v: unknown): string | null => {
    if (v === undefined || v === null) return null
    if (isDayKey(v)) return v
    fixes.add('date dropped', 'dates dropped')
    return null
  }
  const a = read(start)
  const b = read(end)
  const dates = normalDates(a, b)
  if (a !== null && b !== null && b < a) fixes.add('dates swapped')
  return dates
}

/** A placed node's width as stored: a whole number of canvas units from `MAP_NODE_WIDTH_MIN` to `MAP_NODE_WIDTH_MAX`; anything else is dropped. */
function pickWidth(v: unknown, fixes: Fixes): number | undefined {
  if (v === undefined || v === null) return undefined
  if (isFiniteNum(v) && v >= MAP_NODE_WIDTH_MIN && v <= MAP_NODE_WIDTH_MAX) return Math.round(v)
  fixes.add('width dropped', 'widths dropped')
  return undefined
}

/** A timeline's parts as stored: `{ parts, loose }`; anything else is dropped (every part shown). */
function pickShows(v: unknown, fixes: Fixes): MapTimelineShows | undefined {
  if (v === undefined || v === null) return undefined
  if (!isRecord(v) || !Array.isArray(v.parts) || typeof v.loose !== 'boolean') {
    fixes.add('timeline’s boxes reset')
    return undefined
  }
  const parts = [...new Set(v.parts.filter(isMapId))]
  if (parts.length !== v.parts.length) fixes.add('timeline’s box dropped', 'timeline’s boxes dropped')
  return { parts, loose: v.loose }
}

/** A timeline’s window as stored: a scale and a first day; anything else is dropped (the timeline fits its dates again). */
function pickSpan(v: unknown, fixes: Fixes): MapTimelineSpan | undefined {
  if (v === undefined || v === null) return undefined
  if (!isRecord(v) || !isMapTimelineScale(v.scale) || !isDayKey(v.start)) {
    fixes.add('timeline’s scale reset')
    return undefined
  }
  return { scale: v.scale, start: v.start }
}

/** The table an object (`object`: a chart, a board, a comparison) reads as stored: a node's id; anything else is dropped (`repairReaders` checks that it names a part). */
function pickReads(v: unknown, object: 'chart' | 'board' | 'comparison', fixes: Fixes): string | undefined {
  if (v === undefined || v === null) return undefined
  if (isMapId(v)) return v
  fixes.add(`${object}’s table dropped`)
  return undefined
}

/** Whether `v` is a count of bands a chart can have one way. */
function isBandCount(v: unknown): v is number {
  return Number.isInteger(v) && (v as number) >= MAP_CHART_BANDS_MIN && (v as number) <= MAP_CHART_BANDS_MAX
}

/** One axis's stored bounds and direction: finite increasing min/max (optional) and reverse flag. */
function pickChartAxis(v: unknown, fixes: Fixes): MapChartAxis | undefined {
  if (v === undefined || v === null) return undefined
  if (!isRecord(v)) {
    fixes.add('chart’s axis settings dropped')
    return undefined
  }
  const out: MapChartAxis = {}
  const hasMin = v.min !== undefined && v.min !== null
  const hasMax = v.max !== undefined && v.max !== null
  const min = isFiniteNum(v.min) ? v.min : undefined
  const max = isFiniteNum(v.max) ? v.max : undefined
  if (hasMin && min === undefined) fixes.add('chart’s axis bound dropped', 'chart’s axis bounds dropped')
  if (hasMax && max === undefined) fixes.add('chart’s axis bound dropped', 'chart’s axis bounds dropped')
  if (min !== undefined && max !== undefined && !(min < max)) {
    fixes.add('chart’s axis bounds dropped')
  } else {
    if (min !== undefined) out.min = min
    if (max !== undefined) out.max = max
  }
  if (v.reverse === true) out.reverse = true
  else if (v.reverse !== undefined && v.reverse !== null && v.reverse !== false) fixes.add('chart’s axis direction dropped')
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * What a chart draws as stored: its columns each an id (`repairReaders`
 * checks them against its table), its bands two whole numbers from
 * `MAP_CHART_BANDS_MIN` to `MAP_CHART_BANDS_MAX`, its corners four names
 * each cut to `MAP_CHART_CORNER_MAX` (all blank: none), and optional axis
 * bounds/direction (`xAxis`, `yAxis`). What does not read is dropped;
 * nothing left is no settings.
 */
function pickChart(v: unknown, fixes: Fixes): MapChart | undefined {
  if (v === undefined || v === null) return undefined
  if (!isRecord(v)) {
    fixes.add('chart’s settings dropped')
    return undefined
  }
  const out: MapChart = {}
  for (const key of CHART_COLUMN_KEYS) {
    const id = v[key]
    if (isMapId(id)) out[key] = id
    else if (id !== undefined && id !== null) fixes.add('chart’s column dropped', 'chart’s columns dropped')
  }
  const bands = v.bands
  if (isRecord(bands) && isBandCount(bands.x) && isBandCount(bands.y)) out.bands = { x: bands.x, y: bands.y }
  else if (bands !== undefined && bands !== null) fixes.add('chart’s bands dropped')
  if (Array.isArray(v.corners)) {
    const raw = v.corners as unknown[]
    if (raw.length > 4 || raw.some((c) => typeof c !== 'string')) fixes.add('chart’s corner name dropped', 'chart’s corner names dropped')
    const corners = [0, 1, 2, 3].map((i) => {
      const c = raw[i]
      const text = typeof c === 'string' ? c.trim() : ''
      if (text.length > MAP_CHART_CORNER_MAX) fixes.add('chart’s corner name shortened', 'chart’s corner names shortened')
      return text.slice(0, MAP_CHART_CORNER_MAX)
    })
    if (corners.some((c) => c !== '')) out.corners = corners
  } else if (v.corners !== undefined && v.corners !== null) {
    fixes.add('chart’s corner names dropped')
  }
  const xAxis = pickChartAxis(v.xAxis, fixes)
  if (xAxis !== undefined) out.xAxis = xAxis
  const yAxis = pickChartAxis(v.yAxis, fixes)
  if (yAxis !== undefined) out.yAxis = yAxis
  return Object.keys(out).length > 0 ? out : undefined
}

/** The fields of a chart's settings that name a column of its table. */
const CHART_COLUMN_KEYS = ['x', 'y', 'colorBy', 'shadeBy'] as const

/**
 * What a board draws as stored: its lanes' column an id (`repairReaders`
 * checks it against its table), its rows `none` or absent, optional
 * `unassigned` flag, and optional lane `total` metric. What does not read
 * is dropped; nothing left is no settings.
 */
function pickBoard(v: unknown, fixes: Fixes): MapBoard | undefined {
  if (v === undefined || v === null) return undefined
  if (!isRecord(v)) {
    fixes.add('board’s settings dropped')
    return undefined
  }
  const out: MapBoard = {}
  if (isMapId(v.lanes)) out.lanes = v.lanes
  else if (v.lanes !== undefined && v.lanes !== null) fixes.add('board’s column dropped', 'board’s columns dropped')
  if (v.by === 'status' || v.by === 'type') out.by = v.by
  else if (v.by !== undefined && v.by !== null) fixes.add('board’s lanes reset')
  if (v.rows === 'none') out.rows = 'none'
  else if (v.rows !== undefined && v.rows !== null) fixes.add('board’s rows reset')
  if (v.unassigned === true) out.unassigned = true
  else if (v.unassigned !== undefined && v.unassigned !== null && v.unassigned !== false) fixes.add('board’s unassigned setting dropped')
  if (v.total !== undefined && v.total !== null) {
    if (isRecord(v.total) && isMapId(v.total.columnId) && (v.total.fn === 'sum' || v.total.fn === 'avg')) {
      out.total = { columnId: v.total.columnId, fn: v.total.fn }
    } else {
      fixes.add('board’s total dropped')
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * What a comparison draws as stored: its rows and the columns it leaves out,
 * each a list of ids (`repairReaders` checks them against its table), every
 * id once, Start and End by key in a list of their own, and which value of a
 * column is its best, by the same names. A list that does not read is
 * dropped, and an id in it that does not; nothing left is no settings.
 */
function pickCompare(v: unknown, fixes: Fixes): MapCompare | undefined {
  if (v === undefined || v === null) return undefined
  if (!isRecord(v)) {
    fixes.add('comparison’s settings dropped')
    return undefined
  }
  const ids = (list: unknown, what: 'rows' | 'columns'): string[] | undefined => {
    if (list === undefined || list === null) return undefined
    if (!Array.isArray(list)) {
      fixes.add(`comparison’s ${what} reset`)
      return undefined
    }
    const kept = [...new Set(list.filter(isMapId))]
    if (kept.length !== list.length) fixes.add(`comparison’s ${what} repaired`)
    return kept
  }
  const out: MapCompare = {}
  const rows = ids(v.rows, 'rows')
  if (rows !== undefined) out.rows = rows
  const omit = ids(v.omit, 'columns')
  if (omit !== undefined && omit.length > 0) out.omit = omit
  if (v.omitDates !== undefined && v.omitDates !== null) {
    const given: unknown[] = Array.isArray(v.omitDates) ? v.omitDates : []
    const dates = (['start', 'end'] satisfies MapDateColumnKey[]).filter((k) => given.includes(k))
    if (!Array.isArray(v.omitDates)) fixes.add('comparison’s columns reset')
    else if (dates.length !== given.length) fixes.add('comparison’s columns repaired')
    if (dates.length > 0) out.omitDates = dates
  }
  const best = <K extends string>(given: unknown, isKey: (k: string) => k is K): Partial<Record<K, MapCompareBest>> | undefined => {
    if (given === undefined || given === null) return undefined
    const entries = isRecord(given) ? Object.entries(given) : []
    const kept = entries.filter((e): e is [K, MapCompareBest] => isKey(e[0]) && (e[1] === 'high' || e[1] === 'low'))
    if (!isRecord(given)) fixes.add('comparison’s best values reset')
    else if (kept.length !== entries.length) fixes.add('comparison’s best values repaired')
    return kept.length > 0 ? Object.fromEntries(kept) as Partial<Record<K, MapCompareBest>> : undefined
  }
  const marks = best(v.best, isMapId)
  if (marks !== undefined) out.best = marks as Record<string, MapCompareBest>
  const dateMarks = best(v.bestDates, (k): k is MapDateColumnKey => k === 'start' || k === 'end')
  if (dateMarks !== undefined) out.bestDates = dateMarks
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * The objects as the canvas draws them (a timeline, a chart, a board, a comparison): at
 * the top level with a place, holding nothing; what only items and parts
 * have (a type, a color, notes, a task, steps, dates, cells, a width)
 * dropped. A node that sat in one goes to Unsorted. Only a timeline shows
 * parts, and only top-level ones; only a chart, a board and a comparison
 * read a table, each with its own settings.
 */
function repairObjects(nodes: MapNode[], fixes: Fixes): void {
  const objects = new Map(nodes.filter((n) => isMapObjectRole(n.role)).map((n) => [n.id, n.role]))
  for (const n of nodes) {
    if (n.role !== 'timeline' && n.shows !== undefined) {
      delete n.shows
      fixes.add('timeline’s boxes dropped')
    }
    if (n.role !== 'timeline' && n.span !== undefined) {
      delete n.span
      fixes.add('timeline’s scale dropped')
    }
    const reads = isMapReaderRole(n.role)
    if ((!reads && n.reads !== undefined) || (n.role !== 'chart' && n.chart !== undefined)) {
      if (!reads) delete n.reads
      delete n.chart
      fixes.add('chart’s settings dropped')
    }
    if (n.role !== 'board' && n.board !== undefined) {
      delete n.board
      fixes.add('board’s settings dropped')
    }
    if (n.role !== 'comparison' && n.compare !== undefined) {
      delete n.compare
      fixes.add('comparison’s settings dropped')
    }
    if (!isMapObjectRole(n.role)) {
      const holder = n.parentId === null ? undefined : objects.get(n.parentId)
      if (holder !== undefined) {
        n.parentId = null
        delete n.at
        fixes.add(`item in a ${holder} moved to Unsorted`, `items in a ${holder} moved to Unsorted`)
      }
      continue
    }
    if (n.parentId !== null) {
      n.parentId = null
      fixes.add(`${n.role} moved to the top`)
    }
    if (n.at === undefined) {
      n.at = { x: 0, y: 0 }
      fixes.add(`${n.role} placed`)
    }
    const extra = (['kindId', 'statusId', 'color', 'notes', 'taskId', 'steps', 'start', 'end', 'cells', 'width', 'columnWidths', 'columnNames', 'hiddenColumns', 'fieldColumns'] as const).filter((k) => n[k] !== undefined)
    if (extra.length > 0) {
      for (const k of extra) delete n[k]
      fixes.add(`${n.role}’s item fields dropped`)
    }
  }
  // Only top-level parts are shown (after every parent is repaired).
  const parts = new Set(nodes.filter((n) => n.role === 'part' && n.parentId === null).map((n) => n.id))
  for (const n of nodes) {
    if (n.shows === undefined) continue
    const kept = n.shows.parts.filter((id) => parts.has(id))
    if (kept.length === n.shows.parts.length) continue
    n.shows = { parts: kept, loose: n.shows.loose }
    fixes.add('timeline’s box dropped', 'timeline’s boxes dropped')
  }
}

/**
 * The objects that read a table (a chart, a board, a comparison) as the
 * canvas draws them, after the grids are repaired: each reads a part of its
 * map (one naming anything else reads nothing), and each column it draws is
 * a column of that part. A comparison's rows each name an item (one that
 * has left the table is passed over as it is drawn, so undo brings it back).
 */
function repairReaders(nodes: MapNode[], fixes: Fixes): void {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  for (const n of nodes) {
    if (!isMapReaderRole(n.role)) continue
    const table = n.reads === undefined ? undefined : byId.get(n.reads)
    if (n.reads !== undefined && table?.role !== 'part') {
      delete n.reads
      fixes.add(`${n.role}’s table dropped`)
    }
    const columns = new Set((n.reads === undefined ? [] : table?.columns ?? []).map((c) => c.id))
    if (n.chart !== undefined) {
      for (const key of CHART_COLUMN_KEYS) {
        const id = n.chart[key]
        if (id === undefined || columns.has(id)) continue
        delete n.chart[key]
        fixes.add('chart’s column dropped', 'chart’s columns dropped')
      }
      if (Object.keys(n.chart).length === 0) delete n.chart
    }
    if (n.board !== undefined) {
      if (n.board.lanes !== undefined && !columns.has(n.board.lanes)) {
        delete n.board.lanes
        fixes.add('board’s column dropped', 'board’s columns dropped')
      }
      if (n.board.total !== undefined && !columns.has(n.board.total.columnId)) {
        delete n.board.total
        fixes.add('board’s total dropped')
      }
      if (Object.keys(n.board).length === 0) delete n.board
    }
    if (n.compare !== undefined) {
      if (n.compare.rows !== undefined) {
        const rows = n.compare.rows.filter((id) => byId.get(id)?.role === 'item')
        for (let i = rows.length; i < n.compare.rows.length; i++) fixes.add('comparison’s row dropped', 'comparison’s rows dropped')
        n.compare.rows = rows
      }
      if (n.compare.omit !== undefined) {
        const omit = n.compare.omit.filter((id) => columns.has(id))
        for (let i = omit.length; i < n.compare.omit.length; i++) fixes.add('comparison’s column dropped', 'comparison’s columns dropped')
        if (omit.length > 0) n.compare.omit = omit
        else delete n.compare.omit
      }
      if (n.compare.omitDates !== undefined && n.reads === undefined) {
        delete n.compare.omitDates
        fixes.add('comparison’s column dropped', 'comparison’s columns dropped')
      }
      if (n.compare.best !== undefined) {
        const marks = Object.entries(n.compare.best)
        const kept = marks.filter(([id]) => columns.has(id))
        if (kept.length !== marks.length) fixes.add('comparison’s best values repaired')
        if (kept.length > 0) n.compare.best = Object.fromEntries(kept)
        else delete n.compare.best
      }
      if (n.compare.bestDates !== undefined && n.reads === undefined) {
        delete n.compare.bestDates
        fixes.add('comparison’s best values repaired')
      }
      if (Object.keys(n.compare).length === 0) delete n.compare
    }
  }
}

/** A stored table or comparison. */
function pickForm(v: unknown, fixes: Fixes): MapPartForm | undefined {
  if (v === undefined || v === null) return undefined
  if (v === 'grid' || v === 'comparison') return v
  fixes.add('form dropped', 'forms dropped')
  return undefined
}

/**
 * A part's added columns as stored: the first `MAP_COLUMN_LIMIT` that read
 * (an id, a name; a blank name becomes `Column`, a long one is cut), each id
 * once in the part; an empty list is none. A column's formula is kept as
 * stored (text from `=`, up to `MAP_FORMULA_MAX`: `map-formula.isStoredFormula`);
 * anything else there is dropped, the column staying a plain one. Its
 * options and its colors are read by `pickOptions` and `pickColors`; a
 * column with a formula has no options.
 */
/** A map's last ids (`map-ids`): each a whole number above 0, else as if not written. */
function pickLastIds(v: unknown): MapLastIds | undefined {
  if (!isRecord(v)) return undefined
  const out: MapLastIds = {}
  for (const kind of ['n', 'c', 'l'] as const) {
    const last = v[kind]
    if (typeof last === 'number' && Number.isSafeInteger(last) && last > 0) out[kind] = last
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function pickColumns(v: unknown, fixes: Fixes): MapGridColumn[] | undefined {
  if (v === undefined || v === null) return undefined
  if (!Array.isArray(v)) {
    fixes.add('columns dropped')
    return undefined
  }
  const out: MapGridColumn[] = []
  for (const c of v as unknown[]) {
    if (!isRecord(c) || !isMapId(c.id) || out.some((o) => o.id === c.id)) {
      fixes.add('column dropped', 'columns dropped')
      continue
    }
    if (out.length >= MAP_COLUMN_LIMIT) {
      fixes.add('column dropped', 'columns dropped')
      continue
    }
    let name = typeof c.name === 'string' ? c.name.trim() : ''
    if (name === '') {
      fixes.add('column name reset', 'column names reset')
      name = DEFAULT_COLUMN_NAME
    } else if (name.length > MAP_COLUMN_NAME_MAX) {
      name = name.slice(0, MAP_COLUMN_NAME_MAX)
      fixes.add('column name shortened', 'column names shortened')
    }
    // Two columns of one table never share a name: a formula names the first, so the later one is renamed.
    const own = freeColumnName(name, out.map((o) => o.name))
    if (own !== name) fixes.add('column renamed', 'columns renamed')
    const column: MapGridColumn = { id: c.id, name: own }
    if (isStoredFormula(c.formula)) column.formula = c.formula
    else if (c.formula !== undefined && c.formula !== null) fixes.add('column formula dropped', 'column formulas dropped')
    const options = pickOptions(c.options, fixes)
    if (options !== undefined && column.formula !== undefined) fixes.add('options of a formula column dropped', 'options of formula columns dropped')
    else if (options !== undefined) column.options = options
    const colors = pickColors(c.colors, fixes)
    if (colors !== undefined) column.colors = colors
    if (c.width !== undefined && c.width !== null) {
      if (isFiniteNum(c.width) && c.width >= MAP_GRID_COL_WIDTH_MIN.added && c.width <= MAP_GRID_COL_WIDTH_MAX) {
        column.width = Math.round(c.width)
      } else {
        fixes.add('column width dropped', 'column widths dropped')
      }
    }
    if (c.hidden === true) column.hidden = true
    out.push(column)
  }
  return out.length > 0 ? out : undefined
}

const FIXED_COLUMN_KEYS: readonly MapFixedColumnKey[] = ['item', 'status', 'type', 'start', 'end']

/** A table's stored built-in column widths: finite numbers in bounds; anything else dropped. */
function pickColumnWidths(v: unknown, fixes: Fixes): MapGridColumnWidths | undefined {
  if (v === undefined || v === null) return undefined
  if (!isRecord(v)) {
    fixes.add('column widths dropped')
    return undefined
  }
  const out: MapGridColumnWidths = {}
  for (const [key, raw] of Object.entries(v)) {
    if (!(FIXED_COLUMN_KEYS as readonly string[]).includes(key)) {
      if (raw !== undefined && raw !== null) fixes.add('column width dropped', 'column widths dropped')
      continue
    }
    if (raw === undefined || raw === null) continue
    const k = key as MapFixedColumnKey
    if (isFiniteNum(raw) && raw >= MAP_GRID_COL_WIDTH_MIN[k] && raw <= MAP_GRID_COL_WIDTH_MAX) {
      out[k] = Math.round(raw)
    } else {
      fixes.add('column width dropped', 'column widths dropped')
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** A table's own names for its built-in columns: text, trimmed and not blank, a long one cut; anything else dropped. */
function pickColumnNames(v: unknown, fixes: Fixes): MapGridColumnNames | undefined {
  if (v === undefined || v === null) return undefined
  if (!isRecord(v)) {
    fixes.add('column names dropped')
    return undefined
  }
  const out: MapGridColumnNames = {}
  for (const [key, raw] of Object.entries(v)) {
    if (raw === undefined || raw === null) continue
    const name = typeof raw === 'string' ? raw.trim() : ''
    if (!(FIXED_COLUMN_KEYS as readonly string[]).includes(key) || name === '') {
      fixes.add('column name dropped', 'column names dropped')
      continue
    }
    out[key as MapFixedColumnKey] = name.slice(0, MAP_COLUMN_NAME_MAX)
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** The date columns a table leaves out: `start` and `end`, each once (an empty list is kept: both drawn, by choice). */
function pickHiddenColumns(v: unknown, fixes: Fixes): MapDateColumnKey[] | undefined {
  if (v === undefined || v === null) return undefined
  if (!Array.isArray(v)) {
    fixes.add('hidden columns dropped')
    return undefined
  }
  const out: MapDateColumnKey[] = []
  for (const raw of v as unknown[]) {
    if ((raw === 'start' || raw === 'end') && !out.includes(raw)) out.push(raw)
    else fixes.add('hidden column dropped', 'hidden columns dropped')
  }
  return out
}

/** The status and type columns a table draws: `status` and `type`, each once; none: absent. */
function pickFieldColumns(v: unknown, fixes: Fixes): MapBoardField[] | undefined {
  if (v === undefined || v === null) return undefined
  const given: unknown[] = Array.isArray(v) ? v : []
  const out = (['status', 'type'] satisfies MapBoardField[]).filter((k) => given.includes(k))
  if (!Array.isArray(v) || out.length !== given.length) fixes.add('shown column dropped', 'shown columns dropped')
  return out.length > 0 ? out : undefined
}

/**
 * A column's options as stored: the first `MAP_OPTION_LIMIT` that read
 * (text, trimmed, not blank; a long one cut to `MAP_OPTION_MAX`), each once
 * without regard to case; an empty list is none.
 */
function pickOptions(v: unknown, fixes: Fixes): string[] | undefined {
  if (v === undefined || v === null) return undefined
  if (!Array.isArray(v)) {
    fixes.add('column options dropped')
    return undefined
  }
  const out: string[] = []
  const seen = new Set<string>()
  for (const o of v as unknown[]) {
    let text = typeof o === 'string' ? o.trim() : ''
    if (text === '') {
      fixes.add('option dropped', 'options dropped')
      continue
    }
    if (text.length > MAP_OPTION_MAX) {
      text = text.slice(0, MAP_OPTION_MAX).trim()
      fixes.add('option shortened', 'options shortened')
    }
    const key = text.toLowerCase()
    if (seen.has(key)) {
      fixes.add('repeated option dropped', 'repeated options dropped')
      continue
    }
    if (out.length >= MAP_OPTION_LIMIT) {
      fixes.add('option dropped', 'options dropped')
      continue
    }
    seen.add(key)
    out.push(text)
  }
  return out.length > 0 ? out : undefined
}

/**
 * A column's colors as stored. Rules: the first `MAP_COLOR_RULE_LIMIT` that
 * read (a test, a value of text cut to `MAP_COLOR_VALUE_MAX`, a hex color);
 * none left is no colors. A scale: a low and a high hex, with a middle hex
 * and From / To numbers when they read. Anything else is dropped, the
 * column left uncolored.
 */
function pickColors(v: unknown, fixes: Fixes): MapColumnColors | undefined {
  if (v === undefined || v === null) return undefined
  if (isRecord(v) && v.kind === 'rules' && Array.isArray(v.rules)) {
    const rules: MapColorRule[] = []
    for (const r of v.rules as unknown[]) {
      if (!isRecord(r) || !isMapColorTest(r.test) || typeof r.value !== 'string' || !isValidCssColor(r.color) || rules.length >= MAP_COLOR_RULE_LIMIT) {
        fixes.add('color rule dropped', 'color rules dropped')
        continue
      }
      if (r.value.length > MAP_COLOR_VALUE_MAX) fixes.add('color rule shortened', 'color rules shortened')
      rules.push({ test: r.test, value: r.value.slice(0, MAP_COLOR_VALUE_MAX), color: r.color })
    }
    if (rules.length > 0) return { kind: 'rules', rules }
    if (v.rules.length === 0) fixes.add('column colors dropped')
    return undefined
  }
  if (isRecord(v) && v.kind === 'scale' && isValidCssColor(v.low) && isValidCssColor(v.high)) {
    const scale: MapColumnColors = { kind: 'scale', low: v.low, high: v.high }
    if (isValidCssColor(v.mid)) scale.mid = v.mid
    else if (v.mid !== undefined && v.mid !== null) fixes.add('color scale’s middle dropped')
    for (const end of ['from', 'to'] as const) {
      const n = v[end]
      if (isFiniteNum(n)) scale[end] = n
      else if (n !== undefined && n !== null) fixes.add('color scale’s end dropped', 'color scale’s ends dropped')
    }
    return scale
  }
  fixes.add('column colors dropped')
  return undefined
}

/** A node's cells as stored: text by column id, each cut to `MAP_CELL_MAX`; a blank one is none, anything else dropped. */
function pickCells(v: unknown, fixes: Fixes): Record<string, string> | undefined {
  if (v === undefined || v === null) return undefined
  if (!isRecord(v)) {
    fixes.add('cells dropped')
    return undefined
  }
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(v)) {
    if (!isMapId(key) || typeof value !== 'string') {
      fixes.add('cell dropped', 'cells dropped')
      continue
    }
    if (value.trim() === '') continue
    if (value.length > MAP_CELL_MAX) fixes.add('cell shortened', 'cells shortened')
    out[key] = value.slice(0, MAP_CELL_MAX)
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * Grids as the canvas draws them: a form and columns on parts only, each
 * column id once in the map (a later part's repeat is dropped), and a cell
 * only under a column some part of the map still has. An item keeps its
 * cells and so does a part (its heading row in a grid); an object's were
 * dropped before this (`repairObjects`).
 */
function repairGrids(nodes: MapNode[], fixes: Fixes): void {
  const columnIds = new Set<string>()
  for (const n of nodes) {
    if (n.role !== 'part') {
      if (n.form !== undefined || n.columns !== undefined || n.columnWidths !== undefined || n.columnNames !== undefined || n.hiddenColumns !== undefined || n.fieldColumns !== undefined) {
        delete n.form
        delete n.columns
        delete n.columnWidths
        delete n.columnNames
        delete n.hiddenColumns
        delete n.fieldColumns
        fixes.add('table of an item dropped', 'tables of items dropped')
      }
      continue
    }
    if (n.columns === undefined) continue
    const kept = n.columns.filter((c) => !columnIds.has(c.id))
    if (kept.length !== n.columns.length) fixes.add('repeated column dropped', 'repeated columns dropped')
    for (const c of kept) columnIds.add(c.id)
    if (kept.length > 0) n.columns = kept
    else delete n.columns
  }
  for (const n of nodes) {
    if (n.cells === undefined) continue
    const keys = Object.keys(n.cells)
    const kept = keys.filter((k) => columnIds.has(k))
    if (kept.length === keys.length) continue
    fixes.add('cell without a column dropped', 'cells without a column dropped')
    if (kept.length === 0) delete n.cells
    else n.cells = Object.fromEntries(kept.map((k) => [k, n.cells?.[k] ?? '']))
  }
}

/**
 * The links as stored: the first `MAP_LINK_LIMIT` that read, each id once
 * (a repeat gets a new id), each end an item of the map and not the other
 * end; the label cut to `MAP_LINK_LABEL_MAX`.
 */
function pickLinks(raw: unknown, nodeIds: ReadonlySet<string>, fixes: Fixes): MapLink[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    fixes.add('lines dropped')
    return []
  }
  const links: MapLink[] = []
  const ids = new Set<string>()
  const rawIds = idsIn(raw as unknown[])
  let past = 0
  let renewed = 1
  for (const v of raw as unknown[]) {
    if (!isRecord(v) || !isMapId(v.id)) {
      fixes.add('line dropped', 'lines dropped')
      continue
    }
    if (!isMapId(v.from) || !isMapId(v.to) || !nodeIds.has(v.from) || !nodeIds.has(v.to) || v.from === v.to) {
      fixes.add('line to a missing item dropped', 'lines to missing items dropped')
      continue
    }
    if (links.length >= MAP_LINK_LIMIT) {
      past++
      continue
    }
    let id = v.id
    if (ids.has(id)) {
      while (ids.has(`r${renewed}`) || rawIds.has(`r${renewed}`)) renewed++
      id = `r${renewed}`
      fixes.add('repeated line id renewed', 'repeated line ids renewed')
    }
    ids.add(id)
    let label: string | undefined
    if (typeof v.label === 'string') {
      label = v.label.trim() === '' ? undefined : v.label
      if (label !== undefined && label.length > MAP_LINK_LABEL_MAX) {
        label = label.slice(0, MAP_LINK_LABEL_MAX)
        fixes.add('label shortened')
      }
    } else if (v.label !== undefined && v.label !== null) {
      fixes.add('label dropped')
    }
    const look = pickLinkLook(v, fixes)
    const fromSide = pickSide(v.fromSide, fixes)
    const toSide = pickSide(v.toSide, fixes)
    const link = {
      id,
      from: v.from,
      to: v.to,
      label,
      ...look,
      fromSide,
      toSide,
    } satisfies AllFields<MapLink>
    links.push(compact(link))
  }
  if (past > 0) fixes.add(`${plural(past, 'line', 'lines')} past ${MAP_LINK_LIMIT} dropped`)
  return links
}

/**
 * A stored line's look in its one stored form (`utils/maps/link-look`): its
 * heads from `ends` (none, end, both) when that reads, else from `arrow`; its
 * stroke kept only where it is not its heads' own; its color a hex. A value
 * that doesn't read is dropped (the line's own default then), with a fix.
 */
function pickLinkLook(v: Raw, fixes: Fixes): Pick<AllFields<MapLink>, 'arrow' | 'ends' | 'style' | 'color'> {
  let ends: MapLinkEnds = v.arrow === true ? 'end' : 'none'
  if (isMapLinkEnds(v.ends)) ends = v.ends
  else if (v.ends !== undefined && v.ends !== null) fixes.add('line ends dropped')
  let style = defaultStyle(ends)
  if (isMapLinkStyle(v.style)) style = v.style
  else if (v.style !== undefined && v.style !== null) fixes.add('line style dropped')
  let color: string | null = null
  if (typeof v.color === 'string' && isValidCssColor(v.color)) color = v.color
  else if (v.color !== undefined && v.color !== null) fixes.add('line color dropped')
  const stored = withLook({ id: '', from: '', to: '' }, { style, ends, color })
  return { arrow: stored.arrow, ends: stored.ends, style: stored.style, color: stored.color }
}

/** A line end's side: one of the four, else dropped (chosen by the drawing), with a fix. */
function pickSide(v: unknown, fixes: Fixes): MapLinkSide | undefined {
  if (v === undefined || v === null) return undefined
  if (isMapLinkSide(v)) return v
  fixes.add('line side dropped', 'line sides dropped')
  return undefined
}

/** The ids the rows of `raw` carry (a renewed id is none of them). */
function idsIn(raw: readonly unknown[]): Set<unknown> {
  const ids = new Set<unknown>()
  for (const o of raw) if (isRecord(o)) ids.add(o.id)
  return ids
}

/** Drops `undefined`-valued keys, so absent optional fields stay absent. */
function compact<T>(row: AllFields<T>): T {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(row)) if (v !== undefined) out[k] = v
  return out as T
}

/**
 * A `maps` row read once: the row as stored and what that drops or resets,
 * in words (empty for a sound row). Lenient past `checkMap`: bad dates →
 * now, a bad order → last, a bad drawing → the default, and the nodes and
 * links rebuilt (`pickNodes`, `pickLinks`).
 */
export function readMap(v: Raw): { row: AllFields<MapDoc>; fixes: string[] } {
  const now = new Date()
  const fixes = new Fixes()
  const name = mapName(v.name)
  if (name.fix) fixes.add(name.fix)
  if (!isFiniteNum(v.sortOrder)) fixes.add('order reset')
  if (!isMapView(v.view)) fixes.add('drawing reset')
  if (!isDateLike(v.createdAt) || !isDateLike(v.modifiedAt)) fixes.add('dates reset')
  // Its tab's icon and color, in a layout's forms: one that doesn't read is dropped (the map glyph, the accent).
  const icon = pickIconValue(v.icon)
  if (v.icon !== undefined && v.icon !== null && icon === undefined) fixes.add('icon dropped')
  const hue = isLayoutHue(v.hue) ? v.hue : undefined
  if (v.hue !== undefined && v.hue !== null && hue === undefined) fixes.add('color dropped')
  const nodes = pickNodes(v.nodes, fixes)
  // A line joins items and parts, never an object.
  const links = pickLinks(v.links, new Set(nodes.filter((n) => !isMapObjectRole(n.role)).map((n) => n.id)), fixes)
  const row = {
    id: isRef(v.id) ? v.id : undefined,
    name: name.name,
    icon,
    hue,
    sortOrder: isFiniteNum(v.sortOrder) ? v.sortOrder : MAP_ORDER_RESET,
    view: isMapView(v.view) ? v.view : DEFAULT_MAP_VIEW,
    manualOrder: v.manualOrder === true ? true : undefined,
    archived: v.archived === true ? true : undefined,
    lastIds: pickLastIds(v.lastIds),
    nodes,
    links,
    createdAt: isDateLike(v.createdAt) ? toDate(v.createdAt) : now,
    modifiedAt: isDateLike(v.modifiedAt) ? toDate(v.modifiedAt) : now,
  } satisfies AllFields<MapDoc>
  return { row, fixes: fixes.list() }
}

export function pickMap(v: Raw): AllFields<MapDoc> {
  return readMap(v).row
}

export function mapFixes(v: Raw): string[] {
  return readMap(v).fixes
}

/** The import warning's lead for `n` repaired maps. */
export function mapFixLead(n: number): string {
  return `Fixed ${plural(n, 'map', 'maps')}`
}

// --- mapKinds ---

/**
 * A `mapKinds` row: an object with a usable id and a name. Its glyph, line
 * icon, emoji, meaning, color, order and a name past `MAP_KIND_NAME_MAX` are repaired
 * (`readMapKind`).
 */
export function checkMapKind(v: unknown): CheckResult {
  if (!isRecord(v)) return 'not an object'
  if (!isOptId(v.id)) return 'id'
  if (typeof v.name !== 'string' || v.name.trim().length === 0) return 'name'
  return true
}

/** A `mapKinds` row read once: the row as stored and what that resets, in words. */
function readMapKind(v: Raw): { row: AllFields<MapKind>; fixes: string[] } {
  const fixes: string[] = []
  const name = typeof v.name === 'string' ? v.name : ''
  if (name.length > MAP_KIND_NAME_MAX) fixes.push('name shortened')
  if (!isMapKindIcon(v.icon)) fixes.push('glyph reset')
  // A line icon or emoji drawn over the glyph (as a status's emoji is): one this build doesn't draw is dropped, the glyph showing again.
  const lineIcon = isLineIconKey(v.lineIcon) ? v.lineIcon : undefined
  if (v.lineIcon !== undefined && lineIcon === undefined) fixes.push('icon dropped')
  const emoji = isEmoji(v.emoji) ? v.emoji : undefined
  if (v.emoji !== undefined && emoji === undefined) fixes.push('emoji dropped')
  if (v.emojiShow !== undefined && v.emojiShow !== 'color' && v.emojiShow !== 'muted') fixes.push('emoji style reset')
  if (!isValidCssColor(v.color)) fixes.push('color reset')
  if (!isFiniteNum(v.sortOrder)) fixes.push('order reset')
  // Its meaning: one of `MAP_KIND_MEANINGS`, or null (none). Absent (stored before kinds had one), it is what its glyph
  // meant; one that doesn't read is dropped, and the glyph's taken in its place.
  const meaningReads = isMapKindMeaning(v.meaning) || v.meaning === null
  if (!meaningReads && v.meaning !== undefined) fixes.push('meaning dropped')
  const row = {
    id: isRef(v.id) ? v.id : undefined,
    name: name.slice(0, MAP_KIND_NAME_MAX),
    icon: isMapKindIcon(v.icon) ? v.icon : DEFAULT_MAP_KIND_ICON,
    meaning: meaningReads ? (v.meaning as MapKind['meaning']) : meaningOfGlyph(v.icon),
    lineIcon,
    emoji,
    emojiShow: emoji !== undefined && v.emojiShow === 'color' ? ('color' as const) : undefined,
    color: isValidCssColor(v.color) ? v.color : NEUTRAL_MAP_KIND_COLOR,
    sortOrder: isFiniteNum(v.sortOrder) ? v.sortOrder : MAP_ORDER_RESET,
  } satisfies AllFields<MapKind>
  return { row, fixes }
}

export function pickMapKind(v: Raw): AllFields<MapKind> {
  return readMapKind(v).row
}

export function mapKindFixes(v: Raw): string[] {
  return readMapKind(v).fixes
}

/** The import warning's lead for `n` repaired kinds. */
export function mapKindFixLead(n: number): string {
  return `Fixed ${plural(n, 'map type', 'map types')}`
}
