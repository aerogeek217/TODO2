import { DEFAULT_BOARD_NAME, type MapBoard, type MapBoardField, type MapBoardTotal, type MapDoc, type MapNode, type MapPoint } from '../../models/maps/map-doc'
import { boardDefaults, laneColumns, lanesColumn } from './map-board'
import { addNode } from './map-edits'
import { columnsOf, optionIndex, setCell } from './map-grid'
import { readBox, readTable } from './map-tables'

/**
 * A board's edits, each pure over the map document: placing one, picking
 * its table, the column its lanes come from, its rows, its Unassigned lane
 * toggle, its lane total metric, and moving a card to another lane. The
 * same map comes back when nothing changes.
 */

/** A board's rows: the boxes inside its table, or one row. */
export type BoardRows = 'boxes' | 'none'

/** `doc` with board `id` given `fn`'s settings (none left: no settings); the same `doc` when it is no board or nothing changes. */
function withBoard(doc: MapDoc, id: string, fn: (board: MapBoard, node: MapNode) => MapBoard): MapDoc {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node || node.role !== 'board') return doc
  const before = node.board ?? {}
  const after = fn(before, node)
  if (JSON.stringify(after) === JSON.stringify(before)) return doc
  const { board: _old, ...rest } = node
  void _old
  const next: MapNode = Object.keys(after).length > 0 ? { ...rest, board: after } : rest
  return { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? next : n)) }
}

/** `board`'s settings with `lanes` updated, keeping rows, unassigned, and total. */
function withLanes(board: MapBoard, lanes: string | undefined, keepTotal = true): MapBoard {
  return {
    ...(lanes !== undefined ? { lanes } : {}),
    ...(board.rows !== undefined ? { rows: board.rows } : {}),
    ...(board.unassigned === true ? { unassigned: true as const } : {}),
    ...(keepTotal && board.total !== undefined ? { total: board.total } : {}),
  }
}

/**
 * Adds a board named `name` at `at` on the canvas; the map and its id. With
 * `opts.reads`, binds directly to that table, taking `opts.lanes` when it is
 * a column of that table with options (else its first options column);
 * a box drawn as a list is read by status. Otherwise on a map with exactly one table it reads that table
 * (`map-board.boardDefaults`), else reads nothing yet.
 */
export function addBoard(
  doc: MapDoc,
  at: MapPoint,
  name = DEFAULT_BOARD_NAME,
  opts?: { reads?: string; lanes?: string },
): { doc: MapDoc; id: string | null } {
  const out = addNode(doc, { parentId: null, role: 'board', text: name, at })
  if (out.id === null) return out
  let picks: Pick<MapNode, 'reads' | 'board'>
  if (opts?.reads !== undefined) {
    const box = readBox(doc, { reads: opts.reads })
    if (!box) return out
    const table = readTable(doc, { reads: opts.reads })
    if (!table) return withPicks(out.doc, out.id, { reads: box.id, board: { by: 'status', unassigned: true } })
    const optionsCols = laneColumns(table)
    const lanes = opts.lanes !== undefined && optionsCols.some((c) => c.id === opts.lanes)
      ? opts.lanes
      : optionsCols[0]?.id
    picks = { reads: table.id, ...(lanes !== undefined ? { board: { lanes } } : {}) }
  } else {
    picks = boardDefaults(doc)
  }
  if (picks.reads === undefined) return out
  return withPicks(out.doc, out.id, picks)
}

function withPicks(doc: MapDoc, id: string, picks: Pick<MapNode, 'reads' | 'board'>): { doc: MapDoc; id: string } {
  return { doc: { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? { ...n, ...picks } : n)) }, id }
}

/**
 * Has board `id` read box `tableId` (null: none). A board by status or type
 * stays one; a list is read by status, having no columns.
 * Its lanes' column and lane total column were the old table's, so they go,
 * and the new table's first column with options makes the lanes. Its rows
 * and Unassigned toggle stay as they were.
 */
export function setBoardTable(doc: MapDoc, id: string, tableId: string | null): MapDoc {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node || node.role !== 'board' || (node.reads ?? null) === tableId) return doc
  const table = tableId === null ? null : readBox(doc, { reads: tableId })
  if (tableId !== null && !table) return doc
  const { reads: _reads, board: _board, ...rest } = node
  void _reads
  void _board
  const by = node.board?.by ?? (table && table.form !== 'grid' ? 'status' as const : undefined)
  const board: MapBoard = by !== undefined
    ? { ...withLanes(node.board ?? {}, undefined, false), by, ...(node.board?.by === undefined ? { unassigned: true as const } : {}) }
    : withLanes(node.board ?? {}, table ? laneColumns(table)[0]?.id : undefined, false)
  const next: MapNode = { ...rest, ...(table ? { reads: table.id } : {}), ...(Object.keys(board).length > 0 ? { board } : {}) }
  return { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? next : n)) }
}

/** Makes board `id`'s lanes from column `columnId` of its table (null: none). A column that is not the table's, or has no options, changes nothing. */
export function setBoardLanes(doc: MapDoc, id: string, columnId: string | null): MapDoc {
  return withBoard(doc, id, (board, node) => {
    if (columnId === null) return withLanes(board, undefined)
    const table = readTable(doc, node)
    return table && laneColumns(table).some((c) => c.id === columnId) ? withLanes(board, columnId) : board
  })
}

/** Makes board `id`'s lanes the cards' own statuses or types, the lane of those with none shown. */
export function setBoardField(doc: MapDoc, id: string, by: MapBoardField): MapDoc {
  return withBoard(doc, id, (board) => (board.by === by ? board : { ...withLanes(board, undefined), by, unassigned: true }))
}

/** Sets board `id`'s rows: the boxes inside its table, or one row. */
export function setBoardRows(doc: MapDoc, id: string, rows: BoardRows): MapDoc {
  return withBoard(doc, id, (board) => ({
    ...(board.lanes !== undefined ? { lanes: board.lanes } : {}),
    ...(board.by !== undefined ? { by: board.by } : {}),
    ...(rows === 'none' ? { rows } : {}),
    ...(board.unassigned === true ? { unassigned: true as const } : {}),
    ...(board.total !== undefined ? { total: board.total } : {}),
  }))
}

/** Shows or hides the Unassigned lane on board `id`. */
export function setBoardUnassigned(doc: MapDoc, id: string, on: boolean): MapDoc {
  return withBoard(doc, id, (board) => {
    const { unassigned: _old, ...rest } = board
    void _old
    return on ? { ...rest, unassigned: true as const } : rest
  })
}

/** Sets or clears board `id`'s optional lane total metric (column must belong to the board's table and have no options). */
export function setBoardTotal(doc: MapDoc, id: string, total: MapBoardTotal | null): MapDoc {
  return withBoard(doc, id, (board, node) => {
    const { total: _old, ...rest } = board
    void _old
    if (total === null) return rest
    const table = readTable(doc, node)
    const col = table ? columnsOf(table).find((c) => c.id === total.columnId && (c.options?.length ?? 0) === 0) : undefined
    if (!col) return board
    return { ...rest, total: { columnId: col.id, fn: total.fn } }
  })
}

/** Whether `node` is somewhere under node `aboveId` of `doc`. */
function isUnder(doc: Pick<MapDoc, 'nodes'>, node: MapNode, aboveId: string): boolean {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]))
  const seen = new Set<string>([node.id])
  for (let at = node.parentId; at !== null && !seen.has(at); at = byId.get(at)?.parentId ?? null) {
    if (at === aboveId) return true
    seen.add(at)
  }
  return false
}

/**
 * Moves the card of item row `itemId` on board `id` to the lane of
 * `option`: the row's cell in the lanes' column says that option, or (null,
 * Unassigned) is cleared. Nothing
 * else of the row changes, its place in the table included. The same map
 * when the board draws no lanes, the row is not one of its table's item
 * rows, the option is not one of the column's, or the cell says it already.
 */
export function moveBoardCard(doc: MapDoc, id: string, itemId: string, option: string | null): MapDoc {
  const board = doc.nodes.find((n) => n.id === id)
  if (!board || board.role !== 'board') return doc
  const table = readTable(doc, board)
  const column = table ? lanesColumn(table, board) : null
  const item = doc.nodes.find((n) => n.id === itemId)
  if (!table || !column || item?.role !== 'item' || !isUnder(doc, item, table.id)) return doc
  // In Unassigned already (blank, or words that are no option): its cell keeps what it says.
  if (option === null) return optionIndex(column, item.cells?.[column.id] ?? '') < 0 ? doc : setCell(doc, itemId, column.id, '')
  const at = optionIndex(column, option)
  const to = column.options?.[at]
  if (to === undefined || optionIndex(column, item.cells?.[column.id] ?? '') === at) return doc
  return setCell(doc, itemId, column.id, to)
}
