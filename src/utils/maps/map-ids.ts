import type { MapDoc, MapLastIds, MapNode } from '../../models/maps/map-doc'

/**
 * The ids a map gives its nodes (`n1`), its tables' columns (`c1`) and its
 * lines (`l1`), pure. A number is given once: an object goes on naming a
 * column that was removed, so a new one must never answer to its id. The
 * highest number ever given is what is in the map, or, once that was
 * removed, `MapDoc.lastIds`.
 */

type IdDoc = Pick<MapDoc, 'nodes'> & Partial<Pick<MapDoc, 'links' | 'lastIds'>>
type IdKind = keyof MapLastIds

const KINDS: readonly IdKind[] = ['n', 'c', 'l']

/** Every column id node `n` names: its own columns, its cells', and what an object reads. */
function columnIdsOf(n: MapNode): (string | undefined)[] {
  return [
    ...(n.columns ?? []).map((c) => c.id),
    ...Object.keys(n.cells ?? {}),
    n.chart?.x, n.chart?.y, n.chart?.colorBy, n.chart?.shadeBy,
    n.board?.lanes, n.board?.total?.columnId,
    ...(n.compare?.omit ?? []), ...Object.keys(n.compare?.best ?? {}),
  ]
}

/** The highest number among `ids` of the shape `kind` and digits (none: 0). */
function highest(ids: Iterable<string | undefined>, kind: IdKind): number {
  let most = 0
  for (const id of ids) {
    if (id === undefined || !id.startsWith(kind)) continue
    const digits = id.slice(kind.length)
    if (/^\d+$/.test(digits) && Number.isSafeInteger(Number(digits))) most = Math.max(most, Number(digits))
  }
  return most
}

function inMap(doc: IdDoc, kind: IdKind): number {
  if (kind === 'n') return highest(doc.nodes.map((n) => n.id), kind)
  if (kind === 'l') return highest((doc.links ?? []).map((l) => l.id), kind)
  return highest(doc.nodes.flatMap(columnIdsOf), kind)
}

/** The highest number of `kind` that `doc` has given. */
function lastGiven(doc: IdDoc, kind: IdKind): number {
  return Math.max(inMap(doc, kind), doc.lastIds?.[kind] ?? 0)
}

/** Gives ids of `kind` that `doc` never gave, one after the other. */
export function idMaker(doc: IdDoc, kind: IdKind): () => string {
  let last = lastGiven(doc, kind)
  return () => `${kind}${++last}`
}

/** `doc` with the numbers it has given written down, for an edit that may remove one and then give one. */
export function withIdsNoted<T extends MapDoc>(doc: T): T {
  return { ...doc, lastIds: { n: lastGiven(doc, 'n'), c: lastGiven(doc, 'c'), l: lastGiven(doc, 'l') } }
}

/** `after`, an edit of `before`, keeping note of the numbers it removed that nothing in it is above. */
export function withIdsKept(before: MapDoc, after: MapDoc): MapDoc {
  const { lastIds: noted, ...rest } = after
  const kept: MapLastIds = {}
  for (const kind of KINDS) {
    const last = Math.max(lastGiven(before, kind), noted?.[kind] ?? 0)
    if (last > inMap(after, kind)) kept[kind] = last
  }
  return Object.keys(kept).length > 0 ? { ...rest, lastIds: kept } : rest
}
