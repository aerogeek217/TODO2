import type { MapNode } from '../../models/maps/map-doc'
import { mapKindMeaning, type PersistedMapKind } from '../../models/maps/map-kind'

/** How the canvas reads a node's shape: shared by the stacked list and the grid. */

/** Node `node`'s kind, if it names one. */
export const kindOf = (kinds: readonly PersistedMapKind[], node: MapNode) => kinds.find((k) => k.id === node.kindId)

/** How many nodes are under `id`, at every depth. */
export function countUnder(kids: ReadonlyMap<string | null, readonly MapNode[]>, id: string, seen = new Set<string>()): number {
  seen.add(id)
  let total = 0
  for (const c of kids.get(id) ?? []) {
    if (seen.has(c.id)) continue
    total += 1 + countUnder(kids, c.id, seen)
  }
  return total
}

/** A part whose children are all parts, and either it is a question or they are all options: drawn side by side. */
export function sideBySide(node: MapNode, children: readonly MapNode[], kinds: readonly PersistedMapKind[]): boolean {
  if (children.length < (node.form === 'comparison' ? 1 : 2) || !children.every((c) => c.role === 'part')) return false
  return node.form === 'comparison' || mapKindMeaning(kindOf(kinds, node)) === 'question' || children.every((c) => mapKindMeaning(kindOf(kinds, c)) === 'option')
}
