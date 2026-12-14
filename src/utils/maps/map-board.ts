import { isMapObjectRole, type MapBoardTotalFn, type MapDoc, type MapGridColumn, type MapNode } from '../../models/maps/map-doc'
import { formatCellNumber, gridValues, type GridValues } from './map-cells'
import { columnColorer } from './map-colors'
import { roundTo } from './map-formula'
import { columnsOf, optionIndex } from './map-grid'
import { kidsByParent, mapTables, readTable, type MapKids } from './map-tables'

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
export interface BoardLane {
  option: string
  color: string | null
  count: number
  /** True for the optional Unassigned lane holding blank / unrecognized rows. */
  unassigned?: true
  /** Evaluated lane total (`null` = no numeric values in this lane; omitted when no total metric is selected). */
  total?: number | null
  /** Formatted lane total text (`'0'`, `'12.5'`, `'—'`); omitted when no total metric is selected. */
  totalText?: string
}

/** One row of the board: the box it is (null: the rows in no box, or every row), and its cards by lane. */
export interface BoardRow {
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
    column: MapGridColumn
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
 * exactly one, and that table's first column with options. Nothing when the
 * map has no table, or several.
 */
export function boardDefaults(doc: Pick<MapDoc, 'nodes' | 'manualOrder'>): Pick<MapNode, 'reads' | 'board'> {
  const tables = mapTables(doc, kidsByParent(doc))
  const [only] = tables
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
export function readBoard(doc: Pick<MapDoc, 'nodes'>, kids: MapKids, node: Pick<MapNode, 'reads' | 'board'>, values?: GridValues): BoardRead {
  const table = readTable(doc, node)
  if (!table) return { state: 'table' }
  const column = lanesColumn(table, node)
  if (!column) return { state: 'lanes', table }
  const cells = values ?? gridValues(kids, table)
  const options = column.options ?? []
  const byBox = node.board?.rows !== 'none'
  const showUnassigned = node.board?.unassigned === true
  const totalSpec = node.board?.total
  const metricCol = totalSpec
    ? columnsOf(table).find((c) => c.id === totalSpec.columnId && (c.options?.length ?? 0) === 0) ?? null
    : null
  const totalMetric = totalSpec && metricCol ? { column: metricCol, fn: totalSpec.fn } : null

  // Every item row with the box directly inside the table it is under (null: none), in reading order, as the table's values walk them.
  const items: { item: MapNode; box: string | null }[] = []
  const boxes: MapNode[] = []
  const seen = new Set<string>([table.id])
  const walk = (parent: MapNode, box: string | null) => {
    for (const child of kids.get(parent.id) ?? []) {
      if (seen.has(child.id) || isMapObjectRole(child.role)) continue
      seen.add(child.id)
      if (child.role === 'part') {
        if (box === null) boxes.push(child)
        walk(child, box ?? child.id)
      } else {
        items.push({ item: child, box })
        walk(child, box)
      }
    }
  }
  walk(table, null)

  const laneCount = options.length + (showUnassigned ? 1 : 0)
  const unassignedIdx = showUnassigned ? options.length : -1
  const emptyRow = (box: MapNode | null): BoardRow => ({ box, lanes: Array.from({ length: laneCount }, () => []) })
  const loose = emptyRow(null)
  const rowOf = new Map<string, BoardRow>(byBox ? boxes.map((b) => [b.id, emptyRow(b)]) : [])
  const colorOf = columnColorer(column, cells)
  const lanes: BoardLane[] = [
    ...options.map((option) => ({ option, color: colorOf(option), count: 0 })),
    ...(showUnassigned ? [{ option: 'Unassigned', color: null, count: 0, unassigned: true as const }] : []),
  ]
  const sums = new Array<number>(laneCount).fill(0)
  const numCounts = new Array<number>(laneCount).fill(0)
  const unmatchedText = new Map<string, string>()
  let unassignedCount = 0
  let looseCards = 0
  for (const { item, box } of items) {
    const raw = cells.shown(item.id, column.id).trim()
    const at = optionIndex(column, raw)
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
  return { state: 'drawn', table, column, lanes, rows, byBox, unassignedCount, showUnassigned, totalMetric, unmatchedText }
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
