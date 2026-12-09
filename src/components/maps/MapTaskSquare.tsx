import { markerSummary } from '../../utils/markers'
import { RowCheckbox } from '../task/row-cells'
import { toggleTask, type MapTask } from './map-task'
import styles from './MapTaskItem.module.css'

/** A square with no priority ring: a map shows the title and the square, nothing more. */
const NO_MARKERS = markerSummary({ isCompleted: false }, new Date(0), null)

/**
 * The task's square at the start of its line, in the bullet's place: the app's own (`RowCheckbox`, as a task row
 * draws it), checking off this task alone. A press keeps the focus where it was and never starts a drag. `still`
 * draws it without its toggle (Print).
 */
export function MapTaskSquare({ task, still = false }: { task: MapTask; still?: boolean }) {
  return (
    <span className={styles.square} onMouseDown={(e) => e.preventDefault()} data-map-task-square="">
      <RowCheckbox
        summary={NO_MARKERS}
        checked={task.done}
        disabled={still || !task.live}
        tabIndex={-1}
        aria-label={still ? (task.done ? 'Done' : 'Open') : task.done ? 'Mark incomplete' : 'Mark complete'}
        onChange={() => toggleTask(task.id)}
      />
    </span>
  )
}
