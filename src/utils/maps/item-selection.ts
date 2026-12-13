import { isMapObjectRole, type MapDoc, type MapNode, type MapPoint } from '../../models/maps/map-doc'
import { moveNode, removeNode, setNodeDates } from './map-edits'
import { childrenOf, outlineSiblings, outlineTop } from './outline'
import { indentNode, moveAmongSiblings, outdentNode } from './outline-edits'
import { putInUnsorted } from './canvas-edits'

/**
 * A selection of several items on the canvas, and what it does, each pure
 * over the map document and built on the outline's edits. A selection of
 * items lives in one container: one box on the canvas (items at any depth,
 * its nested boxes too), one note's own items, or Unsorted. Several items
 * are moved, indented and removed once each, as their topmost: a parent
 * and its children selected together move as the parent.
 */

/** The container key of Unsorted (never a node's id: ids hold no control characters). */
export const UNSORTED_ITEMS = '\u0000unsorted'

const find = (doc: Pick<MapDoc, 'nodes'>, id: string): MapNode | undefined => doc.nodes.find((n) => n.id === id)

/**
 * The container item `id` is selected in: the box or note on the canvas it
 * is under, or Unsorted (`UNSORTED_ITEMS`); null for what is not an item
 * there — a box, note or object on the canvas itself, anything under an
 * object, a node not in the map.
 */
export function itemContainer(doc: Pick<MapDoc, 'nodes'>, id: string): string | null {
  let n = find(doc, id)
  if (!n) return null
  const seen = new Set<string>()
  let under = false
  while (n.parentId !== null && !seen.has(n.id)) {
    seen.add(n.id)
    under = true
    const parent = find(doc, n.parentId)
    if (!parent) return null
    n = parent
  }
  if (n.at === undefined) return UNSORTED_ITEMS
  if (!under || isMapObjectRole(n.role)) return null
  return n.id
}

/**
 * The rows of `container` as drawn, in reading order: every line under its
 * box or note (not the box's or note's own title), depth first, a folded
 * line's children left out; for Unsorted, its lines.
 */
export function containerRows(doc: Pick<MapDoc, 'nodes'>, container: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const walk = (n: MapNode) => {
    if (seen.has(n.id)) return
    seen.add(n.id)
    out.push(n.id)
    if (n.folded) return
    for (const c of childrenOf(doc, n.id)) walk(c)
  }
  if (container === UNSORTED_ITEMS) {
    for (const n of outlineTop(doc).unsorted) walk(n)
    return out
  }
  const top = find(doc, container)
  if (!top || top.folded) return out
  seen.add(top.id)
  for (const c of childrenOf(doc, top.id)) walk(c)
  return out
}

/** The rows from `a` to `b` (either way round), both included; just `b` when either is not among `rows`. */
export function itemRun(rows: readonly string[], a: string, b: string): string[] {
  const i = rows.indexOf(a)
  const j = rows.indexOf(b)
  if (i < 0 || j < 0) return [b]
  return rows.slice(Math.min(i, j), Math.max(i, j) + 1)
}

/**
 * A selection of items: its rows, the one a run is counted from
 * (`anchor`) and the one that has the caret (`head`, the last clicked or
 * reached with Shift+↑ / ↓).
 */
export interface ItemPicks {
  ids: readonly string[]
  anchor: string
  head: string
}

/**
 * `picks` as the map has it now: the rows still in it and in its head's
 * container; null when fewer than two are left (one row is just the caret).
 */
export function livePicks(doc: Pick<MapDoc, 'nodes'>, picks: ItemPicks | null): ItemPicks | null {
  if (!picks) return null
  const container = itemContainer(doc, picks.head) ?? itemContainer(doc, picks.ids[0] ?? '')
  if (container === null) return null
  const ids = picks.ids.filter((id) => itemContainer(doc, id) === container)
  if (ids.length < 2) return null
  return ids.length === picks.ids.length ? picks : { ...picks, ids }
}

/**
 * A Ctrl-click (`toggle`) or Shift-click (`run`) on item `id`, the caret in
 * item `caret` (or none), with `picks` the selection now: the selection it
 * makes, or null when the click is a plain one (the caret into `id`, no
 * selection) — an item in another container, a run from nowhere, a first
 * Ctrl-click with no caret in that container.
 */
export function pickClick(doc: Pick<MapDoc, 'nodes'>, picks: ItemPicks | null, caret: string | null, id: string, how: 'toggle' | 'run'): ItemPicks | null {
  const container = itemContainer(doc, id)
  if (container === null) return null
  const cur = livePicks(doc, picks)
  const here = cur !== null && itemContainer(doc, cur.head) === container ? cur : null
  const caretHere = caret !== null && itemContainer(doc, caret) === container ? caret : null
  if (how === 'run') {
    const anchor = here?.anchor ?? caretHere
    if (anchor === null || anchor === id) return null
    const ids = itemRun(containerRows(doc, container), anchor, id)
    return ids.length < 2 ? null : { ids, anchor, head: id }
  }
  if (here) {
    const ids = here.ids.includes(id) ? here.ids.filter((x) => x !== id) : [...here.ids, id]
    return ids.length < 2 ? null : { ids, anchor: id, head: id }
  }
  if (caretHere === null || caretHere === id) return null
  return { ids: [caretHere, id], anchor: id, head: id }
}

/**
 * Shift+↑ (`-1`) / Shift+↓ (`1`) with the caret in item `caret`: the
 * selection runs from its anchor to the next row that way, which takes
 * the caret. Undefined when there is no row that way (nothing changes);
 * the picks (null: back to the caret alone) and the row the caret goes to.
 */
export function pickExtend(doc: Pick<MapDoc, 'nodes'>, picks: ItemPicks | null, caret: string, delta: -1 | 1): { picks: ItemPicks | null; head: string } | undefined {
  const container = itemContainer(doc, caret)
  if (container === null) return undefined
  const cur = livePicks(doc, picks)
  const here = cur !== null && itemContainer(doc, cur.head) === container ? cur : null
  const anchor = here?.anchor ?? caret
  const from = here?.head ?? caret
  const rows = containerRows(doc, container)
  const head = rows[rows.indexOf(from) + delta]
  if (head === undefined || rows.indexOf(from) < 0) return undefined
  const ids = itemRun(rows, anchor, head)
  return { picks: ids.length < 2 ? null : { ids, anchor, head }, head }
}

/** Every node's place in reading order: the placed nodes, then Unsorted, each depth first (folded or not). */
function readingIndex(doc: Pick<MapDoc, 'nodes'>): Map<string, number> {
  const index = new Map<string, number>()
  const walk = (n: MapNode) => {
    if (index.has(n.id)) return
    index.set(n.id, index.size)
    for (const c of childrenOf(doc, n.id)) walk(c)
  }
  const { placed, unsorted } = outlineTop(doc)
  for (const n of [...placed, ...unsorted]) walk(n)
  return index
}

/**
 * The topmost of `ids` in reading order: each one in the map with none of
 * its parents among them (a parent and its children selected together act
 * once, as the parent).
 */
export function itemRoots(doc: Pick<MapDoc, 'nodes'>, ids: Iterable<string>): string[] {
  const wanted = new Set(ids)
  const index = readingIndex(doc)
  const roots: string[] = []
  for (const id of wanted) {
    const n = find(doc, id)
    if (!n) continue
    let p = n.parentId === null ? undefined : find(doc, n.parentId)
    const seen = new Set<string>([n.id])
    let covered = false
    while (p && !seen.has(p.id)) {
      if (wanted.has(p.id)) {
        covered = true
        break
      }
      seen.add(p.id)
      p = p.parentId === null ? undefined : find(doc, p.parentId)
    }
    if (!covered) roots.push(id)
  }
  return roots.sort((a, b) => (index.get(a) ?? Infinity) - (index.get(b) ?? Infinity))
}

/** Where a selection of items is moved to. */
type ItemsTarget =
  /** Into box or item `parentId`, before what is `index`th among its children not moved (past the end: last). */
  | { kind: 'stack'; parentId: string; index: number }
  /** Into Unsorted, before what is `index`th among its lines not moved. */
  | { kind: 'unsorted'; index: number }
  /** Onto the canvas, each topmost one at its place. */
  | { kind: 'canvas'; places: ReadonlyMap<string, MapPoint> }

/**
 * The items `ids` moved together, keeping their order: their topmost, each
 * with everything under it, into a stack, into Unsorted or onto the canvas
 * (where each becomes a note, or a box for a box). The same map when
 * nothing moves.
 */
export function moveItems(doc: MapDoc, ids: Iterable<string>, to: ItemsTarget): MapDoc {
  const roots = itemRoots(doc, ids)
  const moving = new Set(roots)
  let next = doc
  if (to.kind === 'stack') {
    const anchor = childrenOf(doc, to.parentId).filter((n) => !moving.has(n.id))[to.index]?.id ?? null
    for (const id of roots) {
      const siblings = childrenOf(next, to.parentId).filter((n) => n.id !== id)
      const at = anchor === null ? siblings.length : siblings.findIndex((n) => n.id === anchor)
      next = moveNode(next, id, { parentId: to.parentId, index: at < 0 ? siblings.length : at })
    }
    return next
  }
  if (to.kind === 'unsorted') {
    const anchor = outlineTop(doc).unsorted.filter((n) => !moving.has(n.id))[to.index]?.id ?? null
    for (const id of roots) {
      const lines = outlineTop(next).unsorted.filter((n) => n.id !== id)
      const at = anchor === null ? lines.length : lines.findIndex((n) => n.id === anchor)
      next = putInUnsorted(next, id, at < 0 ? lines.length : at)
    }
    return next
  }
  for (const id of roots) {
    const at = to.places.get(id)
    if (at) next = moveNode(next, id, { parentId: null, at })
  }
  return next
}

/** The items `ids` removed, each topmost one with everything under it. */
export function removeItems(doc: MapDoc, ids: Iterable<string>): MapDoc {
  return itemRoots(doc, ids).reduce<MapDoc>((d, id) => removeNode(d, id), doc)
}

/**
 * Tab on several items: each topmost one in under the line above it, in
 * order, so a run goes in together under the line above its first. One
 * that cannot go in (the first of its list, the first Unsorted line) stays,
 * and so does one whose line above is a selected one that stayed.
 */
export function indentItems(doc: MapDoc, ids: Iterable<string>): MapDoc {
  const stuck = new Set<string>()
  let next = doc
  for (const id of itemRoots(doc, ids)) {
    const node = find(next, id)
    if (!node) continue
    const siblings = outlineSiblings(next, node)
    const above = siblings[siblings.findIndex((n) => n.id === id) - 1]
    const firstUnsorted = node.parentId === null && node.at === undefined && outlineTop(next).unsorted[0]?.id === id
    const after = !above || stuck.has(above.id) || firstUnsorted ? next : indentNode(next, id)
    if (after === next) stuck.add(id)
    next = after
  }
  return next
}

/**
 * Shift+Tab on several items: each topmost one out of its parent, right
 * after it, last first so their order holds. The map, and those that came
 * out onto the canvas itself (in reading order), which the canvas places.
 */
export function outdentItems(doc: MapDoc, ids: Iterable<string>): { doc: MapDoc; out: string[] } {
  const roots = itemRoots(doc, ids)
  let next = doc
  for (const id of [...roots].reverse()) next = outdentNode(next, id)
  const out = roots.filter((id) => {
    const n = find(next, id)
    return n !== undefined && n.parentId === null && n.at !== undefined
  })
  return { doc: next, out }
}

/**
 * Alt+Shift+↑ / ↓ on several items: each topmost one changes places with
 * the line before (`-1`) or after (`1`) it among its siblings, the one
 * nearest that way first, so a run moves together; one that cannot move
 * holds those behind it.
 */
export function moveItemsAmong(doc: MapDoc, ids: Iterable<string>, delta: -1 | 1): MapDoc {
  const roots = itemRoots(doc, ids)
  const stuck = new Set<string>()
  let next = doc
  for (const id of delta < 0 ? roots : [...roots].reverse()) {
    const node = find(next, id)
    if (!node) continue
    const siblings = node.parentId === null ? outlineTop(next).unsorted : childrenOf(next, node.parentId)
    const other = siblings[siblings.findIndex((n) => n.id === id) + delta]
    const after = !other || stuck.has(other.id) ? next : moveAmongSiblings(next, id, delta)
    if (after === next) stuck.add(id)
    next = after
  }
  return next
}

/**
 * The same date set on each of `ids` (a task item has its task's dates and
 * is left out by the caller): `which` set to `key` (null: cleared), each
 * one's other date kept; `both` sets or clears the two.
 */
export function setDatesOf(doc: MapDoc, ids: Iterable<string>, which: 'start' | 'end' | 'both', key: string | null): MapDoc {
  let next = doc
  for (const id of ids) {
    const n = find(next, id)
    if (!n) continue
    const start = which === 'end' ? (n.start ?? null) : key
    const end = which === 'start' ? (n.end ?? null) : key
    next = setNodeDates(next, id, start, end)
  }
  return next
}
