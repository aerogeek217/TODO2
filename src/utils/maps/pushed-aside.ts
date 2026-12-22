import type { MapNode, MapPoint } from '../../models/maps/map-doc'
import { CANVAS_GAP, crowds, settleCanvas, type CanvasRect } from './canvas-push'

/**
 * What expanding a box pushed out of its way, so collapsing it puts it back:
 * a look inside a box leaves the map as it was laid out. Pure.
 */

/** A thing pushed: where it was, and every place it was pushed to. */
interface Pushed {
  home: MapPoint
  places: MapPoint[]
}

export interface PushedAside {
  /** The boxes expanded that pushed, or were expanded while something was aside. */
  open: string[]
  pushed: Record<string, Pushed>
}

const same = (a: MapPoint, b: MapPoint) => a.x === b.x && a.y === b.y

/** Whether a thing at `at` is where a push left it, or home: not somewhere it was put since. */
const isAside = (p: Pushed | undefined, at: MapPoint): p is Pushed => p !== undefined && (same(p.home, at) || p.places.some((q) => same(q, at)))

/** The ids of the nodes collapsed. */
export function foldedIds(nodes: readonly MapNode[]): Set<string> {
  return new Set(nodes.filter((n) => n.folded).map((n) => n.id))
}

/** Whether node `id` shows what it holds: it is there, and neither it nor anything it is in is collapsed. */
function showsInside(byId: ReadonlyMap<string, MapNode>, id: string): boolean {
  const seen = new Set<string>()
  for (let n = byId.get(id); n && !seen.has(n.id); n = n.parentId === null ? undefined : byId.get(n.parentId)) {
    if (n.folded) return false
    if (n.parentId === null) return true
    seen.add(n.id)
  }
  return false
}

/**
 * The places that change once the canvas is drawn (`settleCanvas`), and what
 * is pushed aside after it (null: nothing).
 *
 * - `opened`: the boxes expanded since the last time. What moves now is
 *   remembered with where it was.
 * - A box of `aside.open` collapsed since: what is still where a push left
 *   it goes home, or just clear of what is in the way there (a box still
 *   expanded, one put there since). It stays where it is when a note was put
 *   at its home: a note is never moved for it.
 */
export function settleAside(
  rects: readonly CanvasRect[], changed: readonly string[], nodes: readonly MapNode[], opened: readonly string[], aside: PushedAside | null,
): { moves: Map<string, MapPoint>; aside: PushedAside | null } {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const pushed: Record<string, Pushed> = { ...aside?.pushed }
  const open = new Set((aside?.open ?? []).filter((id) => byId.has(id)))
  const closed = [...open].filter((id) => !showsInside(byId, id))
  for (const id of closed) open.delete(id)

  let from = rects
  let first = changed
  if (closed.length > 0) {
    const aways = new Map<string, CanvasRect>()
    for (const r of rects) {
      const p = pushed[r.id]
      if (isAside(p, r) && !same(p.home, r)) aways.set(r.id, { ...r, ...p.home })
    }
    const notes = rects.filter((r) => !r.part && !aways.has(r.id))
    for (const [id, r] of aways) if (r.part && notes.some((n) => crowds(r, n, CANVAS_GAP))) aways.delete(id)
    from = rects.map((r) => aways.get(r.id) ?? r)
    // What stays has the right of way over what comes home.
    first = [...changed, ...rects.filter((r) => r.part).map((r) => r.id)].filter((id, i, all) => !aways.has(id) && all.indexOf(id) === i)
  }

  const settled = settleCanvas(from, first)
  const moves = new Map<string, MapPoint>()
  rects.forEach((r, i) => {
    const start = from[i] ?? r
    const push = settled.get(r.id)
    const to = push ?? { x: start.x, y: start.y }
    if (!same(to, r)) moves.set(r.id, to)
    if (!push) return
    const p = pushed[r.id]
    if (isAside(p, r)) pushed[r.id] = p.places.some((q) => same(q, push)) ? p : { home: p.home, places: [...p.places, push] }
    else if (opened.length > 0) pushed[r.id] = { home: { x: r.x, y: r.y }, places: [push] }
  })
  // One that pushed nothing itself may yet keep what is aside from its home.
  if (settled.size > 0 || open.size > 0) for (const id of opened) open.add(id)
  return { moves, aside: open.size > 0 && Object.keys(pushed).length > 0 ? { open: [...open], pushed } : null }
}
