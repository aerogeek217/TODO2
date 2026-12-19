import { isMapObjectRole, type MapDoc, type MapGridColumn, type MapNode } from '../../models/maps/map-doc'
import { gridValues, type GridValues } from './map-cells'
import { shownColumnsOf } from './map-grid'
import { kidsByParent, mapTables, readTable, type MapKids } from './map-tables'

/**
 * What a comparison on the canvas draws, pure: rows of one table (a part
 * shown as a grid) side by side, as options. Each option is an item row of
 * the table that is under no other item row (directly in the table, or in a
 * box inside it); the rows under it are its points, and the table's added
 * columns give each option a value. It reads the table, so a row renamed,
 * a cell typed, a row added or sorted there is drawn here at once; nothing
 * is copied.
 */

/** Why a comparison draws no options, or the options it draws. */
export type CompareRead =
  /** It reads no table. */
  | { state: 'table' }
  /** Its table, with no row to compare (none in it, or none picked). */
  | { state: 'rows'; table: MapNode; picked: boolean }
  | {
    state: 'drawn'
    table: MapNode
    /** The rows compared, in the table's order. */
    options: MapNode[]
    /** The added columns drawn, in the table's order. */
    columns: readonly MapGridColumn[]
    /** The table's cells, worked out. */
    values: GridValues
  }

/** The rows of `table` a comparison can compare: its item rows under no other item row, in the table's order (a box inside it walked into). */
export function optionRows(kids: MapKids, table: MapNode): MapNode[] {
  const out: MapNode[] = []
  const seen = new Set<string>([table.id])
  const walk = (parent: MapNode) => {
    for (const child of kids.get(parent.id) ?? []) {
      if (seen.has(child.id) || isMapObjectRole(child.role)) continue
      seen.add(child.id)
      if (child.role === 'part') walk(child)
      else out.push(child)
    }
  }
  walk(table)
  return out
}

/** The added columns comparison `node` draws of `table`: those the table draws, but for those it leaves out. */
export function compareColumns(table: Pick<MapNode, 'columns'>, node: Pick<MapNode, 'compare'>): readonly MapGridColumn[] {
  const omit = node.compare?.omit
  const shown = shownColumnsOf(table)
  return omit === undefined ? shown : shown.filter((c) => !omit.includes(c.id))
}

/** The rows comparison `node` compares, of `table`'s option rows (`all`), in the table's order: those it picked, or every one. */
export function comparedRows(all: readonly MapNode[], node: Pick<MapNode, 'compare'>): MapNode[] {
  const picked = node.compare?.rows
  if (picked === undefined) return [...all]
  const set = new Set(picked)
  return all.filter((n) => set.has(n.id))
}

/** What a comparison placed on `doc` reads at first: the map's table when it has exactly one; else nothing. */
export function compareDefaults(doc: Pick<MapDoc, 'nodes' | 'manualOrder'>): Pick<MapNode, 'reads'> {
  const tables = mapTables(doc, kidsByParent(doc))
  const [only] = tables
  return tables.length === 1 && only ? { reads: only.id } : {}
}

/**
 * Reads comparison `node` of `doc` (`kids`: every node's children in order).
 * `values`: its table's values, when the caller has worked them out.
 */
export function readCompare(doc: Pick<MapDoc, 'nodes'>, kids: MapKids, node: Pick<MapNode, 'reads' | 'compare'>, values?: GridValues): CompareRead {
  const table = readTable(doc, node)
  if (!table) return { state: 'table' }
  const options = comparedRows(optionRows(kids, table), node)
  if (options.length === 0) return { state: 'rows', table, picked: node.compare?.rows !== undefined }
  return { state: 'drawn', table, options, columns: compareColumns(table, node), values: values ?? gridValues(kids, table) }
}

/** How wide each option is drawn (canvas units): every one the same. */
export const COMPARE_OPTION_WIDTH = 184

/** How wide the column of the columns' names is drawn (canvas units) at most. */
export const COMPARE_NAMES_WIDTH = 120

/** About the room (canvas units) a comparison that reads `read` takes on the canvas: its options, or its header and one quiet line. */
export function compareRoom(read: CompareRead, kids: MapKids): { w: number; h: number } {
  if (read.state !== 'drawn') return { w: 260, h: 64 }
  const points = read.options.reduce((most, o) => Math.max(most, (kids.get(o.id) ?? []).length), 0)
  return {
    w: 26 + (read.columns.length > 0 ? COMPARE_NAMES_WIDTH : 0) + read.options.length * COMPARE_OPTION_WIDTH,
    h: 104 + read.columns.length * 28 + points * 26 + 30,
  }
}
