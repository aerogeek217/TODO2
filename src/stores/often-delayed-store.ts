import { create } from 'zustand'
import type { OftenDelayed } from '../utils/often-delayed'

/**
 * The often delayed tasks (`services/stats/often-delayed`), published by the
 * one host (`hooks/use-often-delayed.useOftenDelayedSync`, mounted on the
 * workspace page) so rows read one Map lookup and the filter word
 * `often delayed` reads `ids` — `currentFilterSettings` runs outside React.
 * Empty until the first read of the events lands, and while "Often delayed
 * after" is 0. Session state only — never stored.
 */
interface OftenDelayedState {
  byId: ReadonlyMap<number, OftenDelayed>
  ids: ReadonlySet<number>
  /** The first computation has been published. */
  ready: boolean
  /**
   * The new result. A task whose count and `since` are unchanged keeps its
   * previous object, and an `ids` with the same members stays the same Set,
   * so rows and filters don't re-render on every recompute.
   */
  publish: (byId: ReadonlyMap<number, OftenDelayed>) => void
}

const sameIds = (a: ReadonlySet<number>, b: ReadonlySet<number>) => a.size === b.size && [...a].every((id) => b.has(id))

export const useOftenDelayedStore = create<OftenDelayedState>((set, get) => ({
  byId: new Map(),
  ids: new Set(),
  ready: false,

  publish(next) {
    const { byId: prev, ids: prevIds, ready } = get()
    let changed = !ready || prev.size !== next.size
    const byId = new Map<number, OftenDelayed>()
    for (const [id, d] of next) {
      const old = prev.get(id)
      if (old && old.count === d.count && old.since.getTime() === d.since.getTime()) byId.set(id, old)
      else {
        byId.set(id, d)
        changed = true
      }
    }
    if (!changed) return
    const ids = new Set(byId.keys())
    set({ byId, ids: sameIds(ids, prevIds) ? prevIds : ids, ready: true })
  },
}))
