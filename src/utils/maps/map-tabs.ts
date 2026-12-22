/**
 * Which maps have a tab, pure. An archived map has none while it is closed;
 * open (from All maps, a search or Show on map), it has one until another is.
 */

type Listed = { id: number; name: string; archived?: true }

/** The maps with a tab, in their order. */
export function tabbedMaps<T extends Listed>(maps: readonly T[], openMapId: number | null): T[] {
  return maps.filter((m) => m.archived !== true || m.id === openMapId)
}

/** The map to open in place of map `id` (archived or removed): the one after it among the tabs, else before it, else none. */
export function mapBeside(maps: readonly Listed[], id: number): number | null {
  const at = maps.findIndex((m) => m.id === id)
  const kept = (m: Listed) => m.archived !== true && m.id !== id
  return (maps.slice(at + 1).find(kept) ?? maps.slice(0, Math.max(at, 0)).findLast(kept))?.id ?? null
}

/** Maps whose names hold every word of `query`, those on the tabs apart from the archived. */
export function findMaps<T extends Listed>(maps: readonly T[], query: string): { tabs: T[]; archived: T[] } {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = maps.filter((m) => words.every((w) => m.name.toLowerCase().includes(w)))
  return { tabs: found.filter((m) => m.archived !== true), archived: found.filter((m) => m.archived === true) }
}
