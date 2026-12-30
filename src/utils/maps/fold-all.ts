import { isMapObjectRole, type MapDoc } from '../../models/maps/map-doc'

/**
 * Collapse all and Expand all, for walking a map through on a shared screen:
 * start folded, open parts while talking. Pure; fold is view state (the
 * store writes it quietly, no undo step).
 *
 * Collapse all folds every top-level node that holds others (each part, a loose
 * note with items under it, an Unsorted item with items), leaving what is
 * folded inside them as it was, so a part opened while talking shows itself
 * as it was last left. Expand all opens every node, at every depth. An
 * object (a timeline, a chart) is left alone: it holds nothing, and Expand
 * all does not open it.
 */

/** The top-level nodes Collapse all folds: those holding others. */
function foldableTops(doc: Pick<MapDoc, 'nodes'>): string[] {
  const parents = new Set(doc.nodes.map((n) => n.parentId))
  return doc.nodes.filter((n) => n.parentId === null && parents.has(n.id)).map((n) => n.id)
}

/** Whether Collapse all has anything to fold. */
export function canFoldAll(doc: Pick<MapDoc, 'nodes'>): boolean {
  const tops = new Set(foldableTops(doc))
  return doc.nodes.some((n) => tops.has(n.id) && !n.folded)
}

/** Whether Expand all has anything to open. */
export function canUnfoldAll(doc: Pick<MapDoc, 'nodes'>): boolean {
  return doc.nodes.some((n) => n.folded && !isMapObjectRole(n.role))
}

/**
 * Whether the map reads as folded: it has a top-level node to fold and every
 * one is folded. The control then offers Expand all.
 */
export function isAllFolded(doc: Pick<MapDoc, 'nodes'>): boolean {
  return foldableTops(doc).length > 0 && !canFoldAll(doc)
}

/** Every top-level node that holds others, folded; the same map when there is none to fold. */
export function foldAll<T extends Pick<MapDoc, 'nodes'>>(doc: T): T {
  if (!canFoldAll(doc)) return doc
  const tops = new Set(foldableTops(doc))
  return { ...doc, nodes: doc.nodes.map((n) => (tops.has(n.id) && !n.folded ? { ...n, folded: true as const } : n)) }
}

/** Every node unfolded (an object left as it is); the same map when none is folded. */
export function unfoldAll<T extends Pick<MapDoc, 'nodes'>>(doc: T): T {
  if (!canUnfoldAll(doc)) return doc
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (!n.folded || isMapObjectRole(n.role)) return n
      const { folded: _old, ...rest } = n
      void _old
      return rest
    }),
  }
}
