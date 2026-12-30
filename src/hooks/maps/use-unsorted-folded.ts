import { useCallback, useState } from 'react'

/**
 * Whether map `mapId`'s Unsorted strip is collapsed to its pill on the
 * Canvas, remembered in this browser per map (`localStorage`, beside the
 * canvas's view), never in the data: view state, never an undo step nor
 * part of an export.
 */
const FOLDED_KEY_PREFIX = 'todo2-maps-unsorted-folded-'

function remembered(mapId: number): boolean {
  try {
    return localStorage.getItem(`${FOLDED_KEY_PREFIX}${mapId}`) === '1'
  } catch {
    return false
  }
}

function remember(mapId: number, folded: boolean): void {
  try {
    if (folded) localStorage.setItem(`${FOLDED_KEY_PREFIX}${mapId}`, '1')
    else localStorage.removeItem(`${FOLDED_KEY_PREFIX}${mapId}`)
  } catch {
    // Storage off (a private window): the strip opens next time.
  }
}

/** Map `mapId`'s Unsorted strip collapsed or not, and a setter that remembers it. */
export function useUnsortedFolded(mapId: number): [boolean, (folded: boolean) => void] {
  const [folded, setFolded] = useState(() => remembered(mapId))
  const set = useCallback((next: boolean) => {
    setFolded(next)
    remember(mapId, next)
  }, [mapId])
  return [folded, set]
}
