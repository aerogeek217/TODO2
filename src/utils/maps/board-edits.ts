import { DEFAULT_BOARD_NAME, type MapBoard, type MapDoc, type MapNode, type MapPoint } from '../../models/maps/map-doc'
import { boardDefaults, laneColumns, lanesColumn } from './map-board'
import { addNode } from './map-edits'
import { optionIndex, setCell } from './map-grid'
import { readTable } from './map-tables'

/**
 * A board's edits, each pure over the map document: placing one, picking
 * its table, the column its lanes come from and its rows, and moving a
 * card to another lane. The same map comes back when nothing changes.
 */

/** A board's rows: the boxes inside its table, or one row. */
export type BoardRows = 'boxes' | 'none'

/** `doc` with board `id` given `fn`'s settings (none left: no settings); the same `doc` when it is no board or nothing changes. */
function withBoard(doc: MapDoc, id: string, fn: (board: MapBoard, node: MapNode) => MapBoard): MapDoc {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node || node.role !== 'board') return doc
  const before = node.board ?? {}
  const after = fn(before, node)
  if (after.lanes === before.lanes && after.rows === before.rows) return doc
  const { board: _old, ...rest } = node
  void _old
  const next: MapNode = Object.keys(after).length > 0 ? { ...rest, board: after } : rest
  return { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? next : n)) }
}

/** `board`'s settings with its lanes' column set to `lanes` (undefined: none). */
function withLanes(board: MapBoard, lanes: string | undefined): MapBoard {
  return { ...(lanes !== undefined ? { lanes } : {}), ...(board.rows !== undefined ? { rows: board.rows } : {}) }
}

/**
 * Adds a board named `name` at `at` on the canvas; the map and its id. With
 * `opts.reads`, binds directly to that table, taking `opts.lanes` when it is
 * a column of that table with options (else its first options column);
 * otherwise on a map with exactly one table it reads that table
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
    const table = readTable(doc, { reads: opts.reads })
    if (!table) return out
    const optionsCols = laneColumns(table)
    const lanes = opts.lanes !== undefined && optionsCols.some((c) => c.id === opts.lanes)
      ? opts.lanes
      : optionsCols[0]?.id
    picks = { reads: table.id, ...(lanes !== undefined ? { board: { lanes } } : {}) }
  } else {
    picks = boardDefaults(doc)
  }
  if (picks.reads === undefined) return out
  return { doc: { ...out.doc, nodes: out.doc.nodes.map((n) => (n.id === out.id ? { ...n, ...picks } : n)) }, id: out.id }
}

/**
 * Has board `id` read table `tableId` (a part shown as a grid; null: none).
 * Its lanes' column was the old table's, so it goes, and the new table's
 * first column with options makes the lanes. Its rows stay as they were.
 */
export function setBoardTable(doc: MapDoc, id: string, tableId: string | null): MapDoc {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node || node.role !== 'board' || (node.reads ?? null) === tableId) return doc
  const table = tableId === null ? null : readTable(doc, { reads: tableId })
  if (tableId !== null && !table) return doc
  const { reads: _reads, board: _board, ...rest } = node
  void _reads
  void _board
  const board = withLanes(node.board ?? {}, table ? laneColumns(table)[0]?.id : undefined)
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

/** Sets board `id`'s rows: the boxes inside its table, or one row. */
export function setBoardRows(doc: MapDoc, id: string, rows: BoardRows): MapDoc {
  return withBoard(doc, id, (board) => ({ ...(board.lanes !== undefined ? { lanes: board.lanes } : {}), ...(rows === 'none' ? { rows } : {}) }))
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
 * `option`: the row's cell in the lanes' column says that option. Nothing
 * else of the row changes, its place in the table included. The same map
 * when the board draws no lanes, the row is not one of its table's item
 * rows, the option is not one of the column's, or the cell says it already.
 */
export function moveBoardCard(doc: MapDoc, id: string, itemId: string, option: string): MapDoc {
  const board = doc.nodes.find((n) => n.id === id)
  if (!board || board.role !== 'board') return doc
  const table = readTable(doc, board)
  const column = table ? lanesColumn(table, board) : null
  const item = doc.nodes.find((n) => n.id === itemId)
  if (!table || !column || item?.role !== 'item' || !isUnder(doc, item, table.id)) return doc
  const at = optionIndex(column, option)
  const to = column.options?.[at]
  if (to === undefined || optionIndex(column, item.cells?.[column.id] ?? '') === at) return doc
  return setCell(doc, itemId, column.id, to)
}
