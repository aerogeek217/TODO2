import { isMapObjectRole, type MapDoc, type MapFixedColumnKey, type MapNode } from '../../models/maps/map-doc'
import type { BoardFacts } from './map-board'
import { gridValues } from './map-cells'
import { ownDates, type MapDates } from './map-dates'
import { columnsOf, optionIndex } from './map-grid'

/**
 * Sorting a table by one of its columns, pure (`sortGrid`). The order is
 * written once: nothing is held sorted, and a row can be moved by hand
 * afterwards.
 *
 * Rows are sorted among their siblings, at every level under the table's
 * box: its own children, the rows of each box inside it, the rows under an
 * item. Only the `order` of siblings changes; no row leaves its parent.
 *
 * Among siblings the items are sorted into the places items held and the
 * boxes into the places boxes held, so a box and the rows beside it do not
 * change sides. Boxes are sorted by their heading row's cell in the column,
 * and keep their places when no box among them has one.
 *
 * A column with options goes in its list's order; then numbers, low to
 * high; then text, by the user's locale without regard to case, digits in
 * it read as numbers. Descending turns each of the three round and keeps
 * them in that order. A blank cell — and one whose formula works out to
 * nothing, or cannot be worked out — is last either way. Start and End go
 * by day; Status and Type in the order Settings lists them; Item by the row's words. Rows that compare equal keep their order.
 */

/** What a table is sorted by: a built-in column, or an added one. */
export type GridSortBy = MapFixedColumnKey | { columnId: string }

/** A row's place in a sort: its class (an option, a number, text), then its number or its text. Null: blank. */
type SortKey = { rank: 0 | 1 | 2; n: number; text: string } | null

const TEXT: Intl.CollatorOptions = { numeric: true, sensitivity: 'base' }

/** A day key (`YYYY-MM-DD`) as a number that orders as the days do. */
const dayNumber = (key: string): number => Number(key.replace(/-/g, ''))

/**
 * Table `id` sorted by `by`, ascending or descending. `dates` gives the
 * rows' dates where they are not the nodes' own (a task item's are its
 * task's); absent, each node's own. `facts` lists the statuses and types. The same map when `id` is no part, the
 * column is none of its own, or every row is already in place.
 */
export function sortGrid(
  doc: MapDoc,
  id: string,
  by: GridSortBy,
  direction: 'asc' | 'desc',
  dates?: ReadonlyMap<string, MapDates>,
  facts?: BoardFacts,
): MapDoc {
  const part = doc.nodes.find((n) => n.id === id)
  if (!part || part.role !== 'part') return doc
  const column = typeof by === 'object' ? columnsOf(part).find((c) => c.id === by.columnId) : undefined
  if (typeof by === 'object' && !column) return doc

  const kids = new Map<string | null, MapNode[]>()
  for (const n of doc.nodes) {
    const list = kids.get(n.parentId)
    if (list) list.push(n)
    else kids.set(n.parentId, [n])
  }
  for (const list of kids.values()) list.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
  const values = column ? gridValues(kids, part) : null

  const keyOf = (node: MapNode): SortKey => {
    if (by === 'item') {
      const text = node.text.trim()
      return text === '' ? null : { rank: 2, n: 0, text }
    }
    if (by === 'status' || by === 'type') {
      const list: readonly { id?: number }[] = (by === 'status' ? facts?.statuses : facts?.kinds) ?? []
      const held = by === 'status' ? facts?.statusOf(node) : node.kindId
      const at = held === undefined ? -1 : list.findIndex((x) => x.id === held)
      return at < 0 ? null : { rank: 0, n: at, text: '' }
    }
    if (by === 'start' || by === 'end') {
      // A box inside a table has no dates there.
      if (node.role !== 'item') return null
      const own = dates ? dates.get(node.id) : ownDates(node)
      const day = by === 'start' ? own?.start : own?.end
      return day === undefined ? null : { rank: 1, n: dayNumber(day), text: '' }
    }
    if (!column || !values) return null
    const cell = values.cell(node.id, column.id)
    if (cell.kind === 'result') return cell.value === null ? null : { rank: 1, n: cell.value, text: '' }
    if (cell.kind !== 'text') return null
    const option = optionIndex(column, cell.text)
    if (option >= 0) return { rank: 0, n: option, text: '' }
    return cell.number !== null ? { rank: 1, n: cell.number, text: '' } : { rank: 2, n: 0, text: cell.text.trim() }
  }

  const collator = new Intl.Collator(undefined, TEXT)
  const turn = direction === 'asc' ? 1 : -1
  const keys = new Map<string, SortKey>()
  const key = (node: MapNode): SortKey => {
    if (!keys.has(node.id)) keys.set(node.id, keyOf(node))
    return keys.get(node.id) ?? null
  }
  const compare = (x: MapNode, y: MapNode): number => {
    const a = key(x)
    const b = key(y)
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1
    if (a.rank !== b.rank) return a.rank - b.rank
    return turn * (a.rank === 2 ? collator.compare(a.text, b.text) : a.n - b.n)
  }

  const orders = new Map<string, number>()
  const seen = new Set<string>([part.id])
  const walk = (parent: MapNode) => {
    const children = (kids.get(parent.id) ?? []).filter((c) => !seen.has(c.id) && !isMapObjectRole(c.role))
    for (const c of children) seen.add(c.id)
    const items = children.filter((c) => c.role === 'item').sort(compare)
    const boxes = children.filter((c) => c.role === 'part')
    if (boxes.some((b) => key(b) !== null)) boxes.sort(compare)
    // Each kind into the places it held, the siblings numbered 0, 1, 2, … as every edit leaves them.
    let nextItem = 0
    let nextBox = 0
    children.forEach((was, order) => {
      const now = was.role === 'item' ? items[nextItem++] : boxes[nextBox++]
      if (now && now.order !== order) orders.set(now.id, order)
    })
    for (const c of children) walk(c)
  }
  walk(part)

  if (orders.size === 0) return doc
  return { ...doc, nodes: doc.nodes.map((n) => (orders.has(n.id) ? { ...n, order: orders.get(n.id) ?? n.order } : n)) }
}
