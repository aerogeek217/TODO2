import { onDataReplaced } from '../replace-data'
import { useMapsStore } from '../../stores/maps/maps-store'

/**
 * After a data replace (an import, a backup restore, the audit's cleanup,
 * an append import) the Maps store reads the maps and kinds again, if it
 * had read them: the replace's reload roster (`refresh-all`) is the task
 * side's, and Maps keeps out of it. Returns the unsubscribe; `App` starts
 * it once.
 */
export function reloadMapsOnReplace(): () => void {
  return onDataReplaced(() => useMapsStore.getState().reloadAfterReplace())
}
