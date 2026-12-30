import { MAP_COORD_MAX, isMapObjectRole, type MapDoc, type MapNode, type MapPoint } from '../../models/maps/map-doc'

/**
 * How a map reads as an outline, and where a top-level node made from the
 * outline sits on the canvas. Pure: the outline drawing and the canvas both
 * read a map through these.
 *
 * The top level is the parts and loose items placed on the canvas (`at`),
 * in reading order — left to right, top to bottom, as they sit — then
 * Unsorted (no parent, no `at`) in its own `order`. Below the top level a
 * node's children are in their `order`.
 */

/** How far apart (canvas units, down) two placed nodes may start and still read as one row. */
const READING_ROW_TOLERANCE = 48

/** A top-level node with its place on the canvas. */
type Placed<T> = T & { at: MapPoint }

/**
 * `placed` in reading order: grouped into rows (a row takes, top first, each
 * node starting at most `READING_ROW_TOLERANCE` below the row's first), each
 * row left to right, the rows top to bottom.
 */
function readingOrder<T extends { id: string; at: MapPoint }>(placed: readonly T[]): T[] {
  const byTop = [...placed].sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x || compareIds(a.id, b.id))
  const out: T[] = []
  let row: T[] = []
  let rowTop = 0
  const flush = () => {
    row.sort((a, b) => a.at.x - b.at.x || a.at.y - b.at.y || compareIds(a.id, b.id))
    out.push(...row)
    row = []
  }
  for (const n of byTop) {
    if (row.length > 0 && n.at.y - rowTop > READING_ROW_TOLERANCE) flush()
    if (row.length === 0) rowTop = n.at.y
    row.push(n)
  }
  flush()
  return out
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** The children of `parentId` (null: the top level, every node with no parent), in `order`. */
export function childrenOf(doc: Pick<MapDoc, 'nodes'>, parentId: string | null): MapNode[] {
  return doc.nodes.filter((n) => n.parentId === parentId).sort((a, b) => a.order - b.order || compareIds(a.id, b.id))
}

function isPlaced(n: MapNode): n is Placed<MapNode> {
  return n.parentId === null && n.at !== undefined && !isMapObjectRole(n.role)
}

/**
 * The top level: the placed parts and notes in reading order, and Unsorted
 * in its order. An object (a timeline, a chart) is not read: the outline,
 * Copy as text and the search leave it out (`objectsOf` lists them for the
 * canvas).
 */
export function outlineTop(doc: Pick<MapDoc, 'nodes' | 'manualOrder'>): { placed: MapNode[]; unsorted: MapNode[] } {
  const top = childrenOf(doc, null).filter((n) => !isMapObjectRole(n.role))
  const placed = top.filter(isPlaced)
  return { placed: doc.manualOrder ? placed : readingOrder(placed), unsorted: top.filter((n) => n.at === undefined) }
}

/** Start at the current reading order. Never move a box when switching order. */
export function toggleOutlineOrder(doc: MapDoc): MapDoc {
  if (doc.manualOrder) {
    const next = { ...doc }
    delete next.manualOrder
    return next
  }
  const { placed } = outlineTop(doc)
  const slots = placed.map((n) => n.order).sort((a, b) => a - b)
  const orders = new Map(placed.map((n, i) => [n.id, slots[i]!]))
  return { ...doc, manualOrder: true, nodes: doc.nodes.map((n) => orders.has(n.id) ? { ...n, order: orders.get(n.id)! } : n) }
}

/** The map's objects (its timelines and charts), each with its place, in their order: what the canvas draws beside the placed parts and notes. */
export function objectsOf(doc: Pick<MapDoc, 'nodes'>): MapNode[] {
  return childrenOf(doc, null).filter((n) => isMapObjectRole(n.role) && n.at !== undefined)
}

/** The top level as the outline lists it: the placed nodes, then Unsorted. */
function outlineTopOrder(doc: Pick<MapDoc, 'nodes'>): MapNode[] {
  const { placed, unsorted } = outlineTop(doc)
  return [...placed, ...unsorted]
}

/**
 * A node's siblings as the outline lists them, itself among them: its
 * parent's children, or for a top-level node the whole top level (so the
 * first Unsorted item follows the last placed node).
 */
export function outlineSiblings(doc: Pick<MapDoc, 'nodes'>, node: MapNode): MapNode[] {
  return node.parentId === null ? outlineTopOrder(doc) : childrenOf(doc, node.parentId)
}

/** Which part of the outline a row is in. */
export type OutlineSection = 'placed' | 'unsorted'

export interface OutlineRow {
  node: MapNode
  /** How deep it is under its top-level node (0: the top level). */
  depth: number
  section: OutlineSection
  /** It holds nodes (drawn or folded away). */
  hasChildren: boolean
  /** How many nodes are under it, at every depth. */
  descendants: number
  /** Its number, when its parent is a sequence (1, 2, …). */
  step?: number
}

/**
 * The rows the outline draws, in order: each top-level node and, unless it
 * is folded, its children, depth first. A stored cycle can't loop: a node
 * is drawn once.
 */
export function outlineRows(doc: Pick<MapDoc, 'nodes'>): { placed: OutlineRow[]; unsorted: OutlineRow[] } {
  const kids = new Map<string | null, MapNode[]>()
  for (const n of doc.nodes) {
    const list = kids.get(n.parentId)
    if (list) list.push(n)
    else kids.set(n.parentId, [n])
  }
  for (const list of kids.values()) list.sort((a, b) => a.order - b.order || compareIds(a.id, b.id))
  const countMemo = new Map<string, number>()
  const count = (id: string, seen: Set<string>): number => {
    const memo = countMemo.get(id)
    if (memo !== undefined) return memo
    seen.add(id)
    let total = 0
    for (const c of kids.get(id) ?? []) {
      if (seen.has(c.id)) continue
      total += 1 + count(c.id, seen)
    }
    countMemo.set(id, total)
    return total
  }
  const drawn = new Set<string>()
  const walk = (node: MapNode, depth: number, section: OutlineSection, out: OutlineRow[], step?: number) => {
    if (drawn.has(node.id)) return
    drawn.add(node.id)
    const children = (kids.get(node.id) ?? []).filter((c) => !drawn.has(c.id))
    out.push({
      node,
      depth,
      section,
      hasChildren: children.length > 0,
      descendants: count(node.id, new Set()),
      ...(step !== undefined ? { step } : {}),
    })
    if (node.folded) return
    children.forEach((c, i) => walk(c, depth + 1, section, out, node.steps ? i + 1 : undefined))
  }
  const { placed, unsorted } = outlineTop(doc)
  const placedRows: OutlineRow[] = []
  const unsortedRows: OutlineRow[] = []
  for (const n of placed) walk(n, 0, 'placed', placedRows)
  for (const n of unsorted) walk(n, 0, 'unsorted', unsortedRows)
  return { placed: placedRows, unsorted: unsortedRows }
}

/** Where a new top-level node is tried, from the node it follows: to its right, then below it. */
const PLACE_STEP: Readonly<MapPoint> = { x: 320, y: 160 }

/** Where the first node of an empty canvas goes. */
const FIRST_PLACE: Readonly<MapPoint> = { x: 40, y: 40 }

/** How close (each way) another placed node may start to a new one's place before the place counts as taken. */
const CLEAR = { x: 280, y: 120 }

function clampPoint(p: MapPoint): MapPoint {
  const c = (v: number) => Math.max(-MAP_COORD_MAX, Math.min(MAP_COORD_MAX, v))
  return { x: c(p.x), y: c(p.y) }
}

/**
 * A place on the canvas for a new top-level node that reads right after
 * the placed node `afterId` (null: before every placed node), so the
 * outline lists it there: to the right of that node, else below it, else
 * further below, each tried only where no other placed node starts close by
 * — and, failing all of them, a hair past that node (the canvas then moves
 * its neighbors). An empty canvas: `FIRST_PLACE`.
 */
export function placeAfter(doc: Pick<MapDoc, 'nodes'>, afterId: string | null): MapPoint {
  const placed = outlineTop(doc).placed as Placed<MapNode>[]
  const index = afterId === null ? -1 : placed.findIndex((n) => n.id === afterId)
  const before = index >= 0 ? placed[index] : undefined
  const next = placed[index + 1]
  if (!before && !next) return { ...FIRST_PLACE }
  const reads = (p: MapPoint) => {
    const order = readingOrder([...placed, { id: '\u0000new', at: p } as Placed<MapNode>])
    const i = order.findIndex((n) => n.id === '\u0000new')
    return before ? order[i - 1]?.id === before.id : i === 0
  }
  const clear = (p: MapPoint) => placed.every((n) => Math.abs(n.at.x - p.x) >= CLEAR.x || Math.abs(n.at.y - p.y) >= CLEAR.y)
  const tries: MapPoint[] = before
    ? [
        { x: before.at.x + PLACE_STEP.x, y: before.at.y },
        ...[1, 2, 3, 4, 5, 6].map((k) => ({ x: before.at.x, y: before.at.y + PLACE_STEP.y * k })),
      ]
    : next
      ? [
          { x: next.at.x - PLACE_STEP.x, y: next.at.y },
          { x: next.at.x, y: next.at.y - PLACE_STEP.y },
        ]
      : []
  for (const p of tries.map(clampPoint)) if (reads(p) && clear(p)) return p
  const hairs = (before
    ? [{ x: before.at.x + 1, y: before.at.y }, { x: before.at.x, y: before.at.y + 1 }]
    : [{ x: (next?.at.x ?? 0) - 1, y: next?.at.y ?? 0 }, { x: next?.at.x ?? 0, y: (next?.at.y ?? 0) - 1 }]
  ).map(clampPoint)
  return hairs.find(reads) ?? hairs[0] ?? { ...FIRST_PLACE }
}
