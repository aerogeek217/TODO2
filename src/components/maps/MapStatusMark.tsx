import type { MapNode } from '../../models/maps/map-doc'
import { useStatusStore } from '../../stores/status-store'
import { StatusMark } from '../shared/StatusMark'
import { statusOf, type MapTask } from './map-task'
import styles from './MapStatusMark.module.css'

/** Marks a node's status mark (the node's id). */
const STATUS_MARK_ATTR = 'data-map-status'

/**
 * The status of an idea, a box or a note after its words, on the Canvas and
 * in the Outline: the app's own status, as a task row's cell draws it. A
 * task item's is its task's. A click opens the Status list (`onOpen`).
 * Nothing is drawn without one.
 */
export function MapStatusMark({ node, task, onOpen }: { node: MapNode; task: MapTask | null; onOpen: (anchor: HTMLElement) => void }) {
  const status = useStatusStore((s) => s.statuses.find((x) => x.id === statusOf(node, task)))
  if (!status) return null
  return (
    <button
      type="button"
      className={styles.mark}
      style={{ color: status.color }}
      tabIndex={-1}
      aria-label={`Status: ${status.name}`}
      aria-haspopup="menu"
      data-tooltip={status.name}
      {...{ [STATUS_MARK_ATTR]: node.id }}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => onOpen(e.currentTarget)}
    >
      <StatusMark status={status} filled />
    </button>
  )
}
