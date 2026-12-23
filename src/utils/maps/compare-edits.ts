import { DEFAULT_COMPARISON_NAME, type MapCompare, type MapCompareBest, type MapDateColumnKey, type MapDoc, type MapNode, type MapPoint } from '../../models/maps/map-doc'
import { compareDefaults, optionRows } from './map-compare'
import { addNode, setNodeRole } from './map-edits'
import { setPartForm, type CellColumnKey } from './map-grid'
import { childrenOf } from './outline'
import { kidsByParent, readTable } from './map-tables'

/**
 * A comparison's edits, each pure over the map document: placing one,
 * picking its table, the rows it compares, the columns it draws and the
 * columns whose best value it marks. The same map comes back when nothing
 * changes.
 */

/** `doc` with comparison `id` given `fn`'s settings (none left: no settings); the same `doc` when it is no comparison or nothing changes. */
function withCompare(doc: MapDoc, id: string, fn: (compare: MapCompare, node: MapNode) => MapCompare): MapDoc {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node || node.role !== 'comparison') return doc
  const before = node.compare ?? {}
  const after = fn(before, node)
  if (JSON.stringify(after) === JSON.stringify(before)) return doc
  const { compare: _old, ...rest } = node
  void _old
  const next: MapNode = Object.keys(after).length > 0 ? { ...rest, compare: after } : rest
  return { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? next : n)) }
}

/**
 * The rows `rows` of `table` as a comparison stores them: in the table's
 * order, those that are its option rows; absent when they are every one of
 * them (so a row added to the table later is compared too).
 */
function storedRows(doc: MapDoc, table: MapNode, rows: readonly string[]): string[] | undefined {
  const all = optionRows(kidsByParent(doc), table)
  const set = new Set(rows)
  const kept = all.filter((n) => set.has(n.id)).map((n) => n.id)
  return kept.length === all.length ? undefined : kept
}

/**
 * Adds a comparison named `name` at `at` on the canvas; the map and its id.
 * With `opts.reads` (a table) it reads that table, comparing `opts.rows`
 * when given (else every row); otherwise, on a map with exactly one table,
 * it reads that table (`map-compare.compareDefaults`), else nothing yet.
 */
export function addComparison(
  doc: MapDoc,
  at: MapPoint,
  name = DEFAULT_COMPARISON_NAME,
  opts?: { reads?: string; rows?: readonly string[] },
): { doc: MapDoc; id: string | null } {
  const out = addNode(doc, { parentId: null, role: 'comparison', text: name, at })
  if (out.id === null) return out
  let picks: Pick<MapNode, 'reads' | 'compare'>
  if (opts?.reads !== undefined) {
    const table = readTable(doc, { reads: opts.reads })
    if (!table) return out
    const rows = opts.rows === undefined ? undefined : storedRows(doc, table, opts.rows)
    picks = { reads: table.id, ...(rows !== undefined ? { compare: { rows } } : {}) }
  } else {
    picks = compareDefaults(doc)
  }
  if (picks.reads === undefined) return out
  return { doc: { ...out.doc, nodes: out.doc.nodes.map((n) => (n.id === out.id ? { ...n, ...picks } : n)) }, id: out.id }
}

/**
 * A box or a note as a comparison: node `id` a table, each box in it a row
 * (its own color, columns and cells are a box's, so they go), and a
 * comparison named `name` at `at` that reads it. A task in it stays that
 * task, a row. A table already: only the comparison is added. The same map
 * and no id for a task, an object, or a map with no room.
 */
export function compareBox(doc: MapDoc, id: string, at: MapPoint, name?: string): { doc: MapDoc; id: string | null } {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node || (node.role !== 'part' && node.role !== 'item') || node.taskId !== undefined) return { doc, id: null }
  let next = doc
  if (node.form !== 'grid') {
    const rows = (parent: string) => {
      for (const child of childrenOf(doc, parent)) {
        if (child.role === 'part') {
          next = setNodeRole(next, child.id, 'item')
          next = { ...next, nodes: next.nodes.map((n) => { if (n.id !== child.id || n.color === undefined) return n; const { color: _c, ...rest } = n; void _c; return rest }) }
        }
        rows(child.id)
      }
    }
    next = setPartForm(setNodeRole(next, id, 'part'), id, 'grid')
    rows(id)
  }
  const out = addComparison(next, at, name, { reads: id })
  return out.id === null ? { doc, id: null } : out
}

/**
 * Has comparison `id` read table `tableId` (a part shown as a grid; null:
 * none). Its rows and the columns it left out were the old table's, so they
 * go: it compares every row of the new one.
 */
export function setCompareTable(doc: MapDoc, id: string, tableId: string | null): MapDoc {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node || node.role !== 'comparison' || (node.reads ?? null) === tableId) return doc
  const table = tableId === null ? null : readTable(doc, { reads: tableId })
  if (tableId !== null && !table) return doc
  const { reads: _reads, compare: _compare, ...rest } = node
  void _reads
  void _compare
  const next: MapNode = table ? { ...rest, reads: table.id } : rest
  return { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? next : n)) }
}

/** Has comparison `id` compare rows `rows` of its table (null: every row, now and added later). */
export function setCompareRows(doc: MapDoc, id: string, rows: readonly string[] | null): MapDoc {
  const node = doc.nodes.find((n) => n.id === id)
  const table = node ? readTable(doc, node) : null
  if (!table) return doc
  const stored = rows === null ? undefined : storedRows(doc, table, rows)
  return withCompare(doc, id, (compare) => {
    const { rows: _rows, ...rest } = compare
    void _rows
    return stored === undefined ? rest : { ...compare, rows: stored }
  })
}

/** Has comparison `id` draw its table's column `key` (Start, End or an added one; `shown`) or leave it out. */
export function setCompareColumn(doc: MapDoc, id: string, key: CellColumnKey, shown: boolean): MapDoc {
  const node = doc.nodes.find((n) => n.id === id)
  const table = node ? readTable(doc, node) : null
  if (!table) return doc
  if (typeof key === 'string') {
    return withCompare(doc, id, (compare) => {
      const { omitDates = [], ...rest } = compare
      const next = (['start', 'end'] satisfies MapDateColumnKey[]).filter((k) => (k === key ? !shown : omitDates.includes(k)))
      return next.length > 0 ? { ...compare, omitDates: next } : rest
    })
  }
  const { columnId } = key
  if (!(table.columns ?? []).some((c) => c.id === columnId)) return doc
  return withCompare(doc, id, (compare) => {
    const { omit = [], ...rest } = compare
    const next = shown ? omit.filter((c) => c !== columnId) : omit.includes(columnId) ? omit : [...omit, columnId]
    return next.length > 0 ? { ...compare, omit: next } : rest
  })
}

/** Has comparison `id` mark the best value of its table's column `key` (Start, End or an added one): the highest, the lowest, or none (null). */
export function setCompareBest(doc: MapDoc, id: string, key: CellColumnKey, best: MapCompareBest | null): MapDoc {
  const node = doc.nodes.find((n) => n.id === id)
  const table = node ? readTable(doc, node) : null
  if (!table) return doc
  if (typeof key === 'string') {
    return withCompare(doc, id, (compare) => {
      const { bestDates = {}, ...rest } = compare
      // Start before End, whichever was picked first.
      const next = Object.fromEntries((['start', 'end'] satisfies MapDateColumnKey[]).flatMap((k) => {
        const value = k === key ? best : bestDates[k]
        return value ? [[k, value]] : []
      }))
      return Object.keys(next).length > 0 ? { ...compare, bestDates: next } : rest
    })
  }
  const { columnId } = key
  if (!(table.columns ?? []).some((c) => c.id === columnId)) return doc
  return withCompare(doc, id, (compare) => {
    const { best: marks = {}, ...rest } = compare
    const { [columnId]: _old, ...others } = marks
    void _old
    const next = best === null ? others : { ...marks, [columnId]: best }
    return Object.keys(next).length > 0 ? { ...compare, best: next } : rest
  })
}
