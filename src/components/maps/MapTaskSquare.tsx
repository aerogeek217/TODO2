import { markerSummary } from '../../utils/markers'
import { RowCheckbox } from '../task/row-cells'
import { toggleTask, type MapTask } from './map-task'
import styles from './MapTaskItem.module.css'

/** A square with no priority ring: a map shows the title and the square, nothing more. */
const NO_MARKERS = markerSummary({ isCompleted: false }, new Date(0), null)

/** The task's square: the app's own (`RowCheckbox`), checking off this task alone. A press keeps the focus where it was. */
export function MapTaskSquare({ task }: { task: MapTask }) {
  return (
    <span className={styles.square} onMouseDown={(e) => e.preventDefault()} data-map-task-square="">
      <RowCheckbox
        summary={NO_MARKERS}
        checked={task.done}
        disabled={!task.live}
        tabIndex={-1}
        aria-label={task.done ? 'Mark incomplete' : 'Mark complete'}
        onChange={() => toggleTask(task.id)}
      />
    </span>
  )
}

