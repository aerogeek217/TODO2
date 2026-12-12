import { CheckIcon } from '../shared/icons'
import styles from './MapResolvedMark.module.css'

/** Marks a resolved node's mark (the node's id). */
const RESOLVED_ATTR = 'data-map-resolved'

/**
 * The quiet check after a resolved item's words, on the Canvas and in the
 * Outline. Look only: the Unresolved panel resolves an item and reopens it.
 */
export function MapResolvedMark({ nodeId }: { nodeId: string }) {
  return (
    <span className={styles.mark} role="img" aria-label="Resolved" data-tooltip="Resolved" {...{ [RESOLVED_ATTR]: nodeId }}>
      <CheckIcon size={12} />
    </span>
  )
}
