import { useMapsStore } from '../../stores/maps/maps-store'
import { canFoldAll, canUnfoldAll, isAllFolded } from '../../utils/maps/fold-all'
import styles from './MapFoldAll.module.css'

/**
 * Collapse all, in the Maps top row beside the drawing switch (board 5):
 * every part collapses to its title and count, ready to walk a map through
 * and open parts while talking. Once everything that collapses is collapsed
 * it reads Expand all. View state, as a part's own collapse: no undo step,
 * no undo bar. Works in both drawings.
 */
export function MapFoldAll() {
  const map = useMapsStore((s) => s.maps.find((m) => m.id === s.openMapId))
  if (!map) return null
  const unfold = isAllFolded(map)
  const enabled = unfold ? canUnfoldAll(map) : canFoldAll(map)
  return (
    <button
      type="button"
      className={styles.button}
      disabled={!enabled}
      data-map-fold-all={unfold ? 'unfold' : 'fold'}
      onClick={() => useMapsStore.getState().setAllFolded(!unfold)}
    >
      {unfold ? 'Expand all' : 'Collapse all'}
    </button>
  )
}
