import type { Status } from '../../models/status'
import { isMapObjectRole, type MapBoardField, type MapBoardTotalFn, type MapDoc, type MapGridColumn, type MapNode } from '../../models/maps/map-doc'
import type { MapKind } from '../../models/maps/map-kind'
import { formatCellNumber, gridValues, type GridValues } from './map-cells'
import { columnColorer } from './map-colors'
import { roundTo } from './map-formula'
import { columnsOf, optionIndex } from './map-grid'
import { boardBoxes, kidsByParent, mapTables, readBox, readTable, type MapKids } from './map-tables'

/**
 * What a board on the canvas draws, pure: the item rows of one table (a
 * part shown as a grid) as cards, in lanes.
 *
 * **Lanes** come from one column of the table that has options: a lane per
 * option, in the list's order, used or not. A lane takes the color its
 * option has in the column (`columnColorer`), or none. An optional
 * **Unassigned** lane collects item rows whose cell in that column is blank
 * or shows an unrecognized value (preserving their original cell text until
 * dragged into a valid lane).
 *
 * Or lanes come from the cards themselves (`board.by`): a lane per status
 * of the app, or per type, in Settings' order, then those with none. Such a
 * board reads any box, a list too: there an item under another item is a
 * detail of it, and a card only when it has a status (or type) of its own.
 *
 * **Totals** optionally aggregate a selected numeric column (Sum or Average)
 * per lane across all cards in that lane (using evaluated values including
 * overrides, ignoring blank/nonnumeric/faulted cells, including zero, and
 * distinguishing no numeric values from a total of zero).
 *
 * **Rows** are the boxes directly inside the table, in its order, each
 * with every item row under it (a box inside a box adds no row of its own).
 * The item rows that are in no box come first, in a row without a name,
 * drawn when one of them is a card or the table has no box. With rows off,
 * the board is one row without a name.
 */

/** One lane: its option, the option's color in the column (null: none), card count, and optional numeric total. */
interface BoardLane {
  option: string
  color: string | null
  count: number
  /** The status or type this lane is, on a board of either (null: the lane of those with none). */
  value?: number | null
  /** True for the optional Unassigned lane holding blank / unrecognized rows. */
  unassigned?: true
  /** Evaluated lane total (`null` = no numeric values in this lane; omitted when no total metric is selected). */
  total?: number | null
  /** Formatted lane total text (`'0'`, `'12.5'`, `'—'`); omitted when no total metric is selected. */
  totalText?: string
}

/** One row of the board: the box it is (null: the rows in no box, or every row), and its cards by lane. */
interface BoardRow {
  box: MapNode | null
  /** The cards of each lane (as many lists as the board has lanes), each in the table's order. */
  lanes: MapNode[][]
}

/** Why a board draws no lanes, or the lanes it draws. */
export type BoardRead =
  /** It reads no table. */
  | { state: 'table' }
  /** Its table, with no column picked for its lanes (or one that has no options now). */
  | { state: 'lanes'; table: MapNode }
  | {
    state: 'drawn'
    table: MapNode
    /** The column its lanes are the options of; null: `by` says what they are. */
    column: MapGridColumn | null
    by: MapBoardField | null
    lanes: BoardLane[]
    rows: BoardRow[]
    /** Whether the rows are the table's boxes (so a row with a box is named at its left). */
    byBox: boolean
    /** Number of item rows in the table whose lanes cell is blank or unrecognized. */
    unassignedCount: number
    /** Whether the Unassigned lane is shown on the board. */
    showUnassigned: boolean
    /** Active lane total metric when its column still exists in the table; else null. */
    totalMetric: { column: MapGridColumn; fn: MapBoardTotalFn } | null
    /** Non-blank unrecognized cell text for unassigned rows, keyed by item id. */
    unmatchedText: ReadonlyMap<string, string>
  }

/** What the lanes of a board by status or type are, and what each card has: the same for a table's Status and Type. */
export interface BoardFacts {
  statuses: readonly Status[]
  kinds: readonly MapKind[]
  /** An item's status: its own, or its task's. */
  statusOf: (item: MapNode) => number | undefined
}

const NO_FACTS: BoardFacts = { statuses: [], kinds: [], statusOf: (item) => item.statusId }

/** The lane of rows whose cell is blank or no option. */
export const UNASSIGNED_LANE = 'Unassigned'

/** What the lane of the cards with none is called. */
export function restLaneName(by: MapBoardField | null | undefined): string {
  return by === 'status' ? 'No status' : by === 'type' ? 'No type' : UNASSIGNED_LANE
}

/** The columns of `table` that can make lanes: each has options. */
export function laneColumns(table: Pick<MapNode, 'columns'>): MapGridColumn[] {
  return columnsOf(table).filter((c) => (c.options?.length ?? 0) > 0)
}

/** The numeric columns of `table` that can be summed or averaged in lane totals. */
export function totalColumns(table: Pick<MapNode, 'columns'>, values: GridValues, activeId?: string): MapGridColumn[] {
  return columnsOf(table).filter((c) => {
    if ((c.options?.length ?? 0) > 0) return false
    if (c.id === activeId || c.formula !== undefined) return true
    return values.items.some((id) => values.number(id, c.id) !== null)
  })
}

/** The column board `node` takes its lanes from in `table`; null when none is picked, or the one picked has no options. */
export function lanesColumn(table: Pick<MapNode, 'columns'>, node: Pick<MapNode, 'board'>): MapGridColumn | null {
  const id = node.board?.lanes
  return id === undefined ? null : laneColumns(table).find((c) => c.id === id) ?? null
}

/** Formats a numeric lane total (Sum or Average) without trailing zeros or negative zero. */
function formatLaneTotal(value: number, fn: MapBoardTotalFn, colDecimals: number): string {
  const maxDec = fn === 'avg' ? 2 : Math.max(colDecimals, 2)
  const rounded = roundTo(value, maxDec)
  if (rounded === 0) return '0'
  let d = 0
  for (; d < maxDec; d++) if (roundTo(rounded, d) === rounded) break
  return formatCellNumber(rounded, d)
}

/**
 * What a board placed on `doc` reads at first: the map's table when it has
 * exactly one, and that table's first column with options. With no table and
 * one box, that box by status. Else nothing.
 */
export function boardDefaults(doc: Pick<MapDoc, 'nodes' | 'manualOrder'>): Pick<MapNode, 'reads' | 'board'> {
  const tables = mapTables(doc, kidsByParent(doc))
  const [only] = tables
  const boxes = tables.length === 0 ? boardBoxes(doc) : []
  const [box] = boxes
  if (boxes.length === 1 && box) return { reads: box.id, board: { by: 'status', unassigned: true } }
  if (tables.length !== 1 || !only) return {}
  const [lanes] = laneColumns(only)
  return { reads: only.id, ...(lanes ? { board: { lanes: lanes.id } } : {}) }
}

/** The lane (its place among `column`'s options) the row `rowId` is in; -1 when its cell shows none of them. */
function laneOf(column: MapGridColumn, values: GridValues, rowId: string): number {
  return optionIndex(column, values.shown(rowId, column.id))
}

/**
 * Reads board `node` of `doc` (`kids`: every node's children in order).
 * `values`: its table's values, when the caller has worked them out.
 */
export function readBoard(doc: Pick<MapDoc, 'nodes'>, kids: MapKids, node: Pick<MapNode, 'reads' | 'board'>, facts: BoardFacts = NO_FACTS, values?: GridValues): BoardRead {
  const by = node.board?.by ?? null
  const table = by === null ? readTable(doc, node) : readBox(doc, node)
  if (!table) return { state: 'table' }
  const column = by === null ? lanesColumn(table, node) : null
  if (by === null && !column) return { state: 'lanes', table }
  const cells = values ?? gridValues(kids, table)
  const isList = table.form !== 'grid'
  const field = by === null ? null : (by === 'status' ? facts.statuses : facts.kinds).filter((f): f is typeof f & { id: number } => f.id !== undefined)
  /** The place of `item`'s lane among the lanes (-1: none of them). */
  const placeOf = (item: MapNode): number => {
    if (column) return optionIndex(column, cells.shown(item.id, column.id).trim())
    const has = by === 'status' ? facts.statusOf(item) : item.kindId
    return field?.findIndex((f) => f.id === has) ?? -1
  }
  const byBox = node.board?.rows !== 'none'
  const showUnassigned = node.board?.unassigned === true
  const totalSpec = isList ? undefined : node.board?.total
  const metricCol = totalSpec
    ? columnsOf(table).find((c) => c.id === totalSpec.columnId && (c.options?.length ?? 0) === 0) ?? null
    : null
  const totalMetric = totalSpec && metricCol ? { column: metricCol, fn: totalSpec.fn } : null

  // Every item row with the box directly inside the table it is under (null: none), in reading order, as the table's values walk them.
  const items: { item: MapNode; box: string | null }[] = []
  const boxes: MapNode[] = []
  const seen = new Set<string>([table.id])
  const walk = (parent: MapNode, box: string | null, underItem = false) => {
    for (const child of kids.get(parent.id) ?? []) {
      if (seen.has(child.id) || isMapObjectRole(child.role)) continue
      seen.add(child.id)
      if (child.role === 'part') {
        if (box === null) boxes.push(child)
        walk(child, box ?? child.id)
      } else {
        if (!isList || !underItem || placeOf(child) >= 0) items.push({ item: child, box })
        walk(child, box, true)
      }
    }
  }
  walk(table, null)

  const colorOf = column ? columnColorer(column, cells) : null
  const lanes: BoardLane[] = [
    ...(field?.map((f) => ({ option: f.name, color: f.color, count: 0, value: f.id }))
      ?? column?.options?.map((option) => ({ option, color: colorOf?.(option) ?? null, count: 0 })) ?? []),
    ...(showUnassigned ? [{ option: restLaneName(by), color: null, count: 0, unassigned: true as const, ...(by === null ? {} : { value: null }) }] : []),
  ]
  const laneCount = lanes.length
  const unassignedIdx = showUnassigned ? laneCount - 1 : -1
  const emptyRow = (box: MapNode | null): BoardRow => ({ box, lanes: Array.from({ length: laneCount }, () => []) })
  const loose = emptyRow(null)
  const rowOf = new Map<string, BoardRow>(byBox ? boxes.map((b) => [b.id, emptyRow(b)]) : [])
  const sums = new Array<number>(laneCount).fill(0)
  const numCounts = new Array<number>(laneCount).fill(0)
  const unmatchedText = new Map<string, string>()
  let unassignedCount = 0
  let looseCards = 0
  for (const { item, box } of items) {
    const raw = column ? cells.shown(item.id, column.id).trim() : ''
    const at = placeOf(item)
    if (at < 0) {
      unassignedCount += 1
      if (raw !== '') unmatchedText.set(item.id, raw)
      if (!showUnassigned) continue
    }
    const target = at >= 0 ? at : unassignedIdx
    const lane = lanes[target]
    if (!lane) continue
    const row = (box === null ? undefined : rowOf.get(box)) ?? loose
    row.lanes[target]?.push(item)
    lane.count += 1
    if (row === loose) looseCards += 1
    if (totalMetric !== null) {
      const n = cells.number(item.id, totalMetric.column.id)
      if (n !== null) {
        sums[target] = (sums[target] ?? 0) + n
        numCounts[target] = (numCounts[target] ?? 0) + 1
      }
    }
  }
  if (totalMetric !== null) {
    const dec = cells.decimals(totalMetric.column.id)
    lanes.forEach((lane, i) => {
      const n = numCounts[i] ?? 0
      if (n === 0) {
        lane.total = null
        lane.totalText = '—'
      } else {
        const val = totalMetric.fn === 'sum' ? (sums[i] ?? 0) : (sums[i] ?? 0) / n
        lane.total = val
        lane.totalText = formatLaneTotal(val, totalMetric.fn, dec)
      }
    })
  }
  const rows = [...(looseCards > 0 || rowOf.size === 0 ? [loose] : []), ...rowOf.values()]
  return { state: 'drawn', table, column, by, lanes, rows, byBox, unassignedCount, showUnassigned, totalMetric, unmatchedText }
}

/**
 * The board that draws item row `item` in lanes: board `boardId` when it is
 * given, else the map's first that reads the item's table and has lanes.
 * With it, the lanes' options and the one the row is in (-1: none, its cell
 * blank or saying something else). Null when no board does.
 */
export function cardBoard(doc: Pick<MapDoc, 'nodes'>, kids: MapKids, item: MapNode, boardId?: string): { board: MapNode; lanes: readonly string[]; lane: number } | null {
  if (item.role !== 'item') return null
  for (const board of doc.nodes) {
    if (board.role !== 'board' || (boardId !== undefined && board.id !== boardId)) continue
    // A board by status or type moves a card by the item's own Status and Type.
    if (board.board?.by !== undefined) continue
    const table = readTable(doc, board)
    const column = table ? lanesColumn(table, board) : null
    if (!table || !column) continue
    const values = gridValues(kids, table)
    if (!values.items.includes(item.id)) continue
    return { board, lanes: column.options ?? [], lane: laneOf(column, values, item.id) }
  }
  return null
}

/** How wide each lane is drawn (canvas units): every lane the same. */
export const BOARD_LANE_WIDTH = 184

/** About the room (canvas units) a board that reads `read` takes on the canvas: its lanes and cards, or its header and one quiet line. */
export function boardRoom(read: BoardRead): { w: number; h: number } {
  if (read.state !== 'drawn') return { w: 260, h: 64 }
  const named = read.byBox && read.rows.some((r) => r.box !== null)
  const tallest = (row: BoardRow) => row.lanes.reduce((most, cards) => Math.max(most, cards.length), 1)
  return {
    w: 26 + (named ? 112 : 0) + read.lanes.length * BOARD_LANE_WIDTH,
    h: 70 + read.rows.reduce((sum, row) => sum + 14 + tallest(row) * 30, 0),
  }
}
