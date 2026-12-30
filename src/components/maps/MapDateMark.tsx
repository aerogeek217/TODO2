import { useSettingsStore } from '../../stores/settings-store'
import { startOfDay } from '../../utils/date'
import { fullDates, rowDates, type MapDates } from '../../utils/maps/map-dates'
import { dueLevel, dueState } from '../../utils/row-date-state'
import { CalendarIcon } from '../shared/CommandIcons'
import type { MapTask } from './map-task'
import styles from './MapDateMark.module.css'

/** Marks a node's date mark (the node's id). */
const DATE_MARK_ATTR = 'data-map-date-mark'

/**
 * The quiet date after a dated thing's words, on the Canvas and in the
 * Outline: the app's calendar icon and its dates in the user's row-date
 * words (Settings' row dates, as a task row writes its dates: `12/29`, or
 * `12/09 – 12/22`), never wrapping apart. A click opens Dates… (`onOpen`);
 * a task item's mark shows its task's dates, quieter, and its click opens
 * the task as a double-click on its words does. Its due date colors it as a task
 * row colors its due date (`utils/row-date-state`): the deadline color once
 * inside Settings' "due soon" range, bold over the late tint once past; a
 * done task's stays quiet.
 */
export function MapDateMark({ nodeId, dates, task, onOpen }: {
  nodeId: string
  dates: MapDates
  /** The task whose dates these are (read here, set in the task details); null for a plain item's own. */
  task: MapTask | null
  onOpen: () => void
}) {
  const mode = useSettingsStore((s) => s.rowDates)
  const range = useSettingsStore((s) => s.urgentDueWithinDays)
  const today = startOfDay(new Date())
  const words = rowDates(dates, today, mode)
  // A done task's date is quiet, as a done task row's: no due-soon or late color.
  const level = task?.dueDate && !task.done ? dueLevel(dueState({ dueDate: task.dueDate, isCompleted: false }, today, range)) : undefined
  const full = fullDates(dates)
  return (
    <button
      type="button"
      className={`${styles.mark} ${task ? styles.task : ''}`}
      tabIndex={-1}
      aria-label={task ? `The task’s dates: ${full}` : `Dates: ${full}`}
      data-tooltip={task ? `The task’s dates · ${full}` : full}
      data-date-level={level === 'later' ? undefined : level}
      {...{ [DATE_MARK_ATTR]: nodeId }}
      // A press leaves the focus where it was; it never drags, selects or types.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onOpen}
    >
      <CalendarIcon />
      <span className={styles.words}>{words}</span>
    </button>
  )
}
