import type { MapDoc, MapNode } from '../../models/maps/map-doc'
import { outlineTop } from './outline'

/**
 * The tables of a map, pure: what an object that reads a table (a chart, a
 * board) can read, and the one it reads. A table is a part shown as a grid;
 * a part inside one is a row of it, never a table itself.
 */

/** Every node's children, in order (the top level under `null`). */
export type MapKids = ReadonlyMap<string | null, readonly MapNode[]>

/** `doc`'s nodes by parent, each list in order. */
export function kidsByParent(doc: Pick<MapDoc, 'nodes'>): Map<string | null, MapNode[]> {
  const kids = new Map<string | null, MapNode[]>()
  for (const n of doc.nodes) {
    const list = kids.get(n.parentId)
    if (list) list.push(n)
    else kids.set(n.parentId, [n])
  }
  for (const list of kids.values()) list.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
  return kids
}

/** Whether `node` is a table: a part shown as a grid. */
function isTable(node: MapNode | undefined): boolean {
  return node !== undefined && node.role === 'part' && node.form === 'grid'
}

/** The map's tables (its parts shown as grids), in reading order: what an object can read. */
export function mapTables(doc: Pick<MapDoc, 'nodes' | 'manualOrder'>, kids: MapKids = kidsByParent(doc)): MapNode[] {
  const out: MapNode[] = []
  const seen = new Set<string>()
  const walk = (n: MapNode) => {
    if (seen.has(n.id)) return
    seen.add(n.id)
    if (isTable(n)) {
      // A box inside a table is one of its rows, never a table itself.
      out.push(n)
      return
    }
    for (const c of kids.get(n.id) ?? []) walk(c)
  }
  const top = outlineTop(doc)
  for (const n of [...top.placed, ...top.unsorted]) walk(n)
  return out
}

/** The map's top-level boxes drawn as lists, in reading order: what a board can read beside the tables. */
export function boardBoxes(doc: Pick<MapDoc, 'nodes' | 'manualOrder'>): MapNode[] {
  const top = outlineTop(doc)
  return [...top.placed, ...top.unsorted].filter((n) => n.role === 'part' && !isTable(n))
}

/** The box a board by status or type reads, shown as a table or a list; null when it reads none. */
export function readBox(doc: Pick<MapDoc, 'nodes'>, node: Pick<MapNode, 'reads'>): MapNode | null {
  return node.reads === undefined ? null : doc.nodes.find((n) => n.id === node.reads && n.role === 'part') ?? null
}

/** The table object `node` reads; null when it reads none (none picked, or what it names is no table now). */
export function readTable(doc: Pick<MapDoc, 'nodes'>, node: Pick<MapNode, 'reads'>): MapNode | null {
  if (node.reads === undefined) return null
  const part = doc.nodes.find((n) => n.id === node.reads)
  return part && isTable(part) ? part : null
}
