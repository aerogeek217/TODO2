import type { MapNode, MapPoint } from '../../models/maps/map-doc'
import { registerModuleReset } from '../../utils/module-reset'
import { foldedIds, type PushedAside } from '../../utils/maps/pushed-aside'

/**
 * What a map's expanded boxes pushed aside (`settleAside`), remembered in
 * this browser per map (`localStorage`, beside the canvas's view), so a box
 * collapsed after a reload still puts its neighbors back. Never in the data:
 * view state, as the collapse itself is.
 */
const KEY_PREFIX = 'todo2-maps-pushed-aside-'

/** The boxes collapsed when each map was last settled: one expanded in the Outline counts once the Canvas is back. */
const lastFolded = new Map<number, ReadonlySet<string>>()
registerModuleReset(() => { lastFolded.clear() })

/** The boxes expanded on map `mapId` since this was last asked (none the first time). */
export function expandedSince(mapId: number, nodes: readonly MapNode[]): string[] {
  const now = foldedIds(nodes)
  const before = lastFolded.get(mapId)
  lastFolded.set(mapId, now)
  return before ? nodes.filter((n) => before.has(n.id) && !now.has(n.id)).map((n) => n.id) : []
}

const isPoint = (v: unknown): v is MapPoint => {
  const p = v as Partial<MapPoint> | null
  return typeof p === 'object' && p !== null && Number.isFinite(p.x) && Number.isFinite(p.y)
}

export function readPushedAside(mapId: number): PushedAside | null {
  try {
    const raw = localStorage.getItem(`${KEY_PREFIX}${mapId}`)
    if (raw === null) return null
    const v = JSON.parse(raw) as Partial<PushedAside> | null
    if (!v || !Array.isArray(v.open) || typeof v.pushed !== 'object' || v.pushed === null) return null
    const sound = Object.values(v.pushed).every((p) => isPoint((p as typeof p | null)?.home) && Array.isArray(p.places) && p.places.every(isPoint))
    return sound ? { open: v.open, pushed: v.pushed } : null
  } catch {
    return null
  }
}

export function rememberPushedAside(mapId: number, aside: PushedAside | null): void {
  try {
    if (aside) localStorage.setItem(`${KEY_PREFIX}${mapId}`, JSON.stringify(aside))
    else localStorage.removeItem(`${KEY_PREFIX}${mapId}`)
  } catch {
    // Storage off (a private window): what was pushed stays where it is.
  }
}
