import { NotesBody } from '../task/notes/NotesBody'
import { TaskEditPopup } from '../task/TaskEditPopup'
import { useUndoStore } from '../../stores/undo-store'
import { WidgetNameLine } from './WidgetTopLine'
import styles from './NotesWidget.module.css'

/** The note's messages (a copy, a convert) as the app's ordinary notice. */
const notify = (message: string) => useUndoStore.getState().notify(message)

/** Body of a notes tab: the single global note (alone in its cell, under a slim name line); its lines convert to tasks in `TaskEditPopup`. */
export function NotesWidget() {
  return (
    <div className={styles.wrap}>
      <WidgetNameLine name="Notes" />
      <NotesBody onConvertToast={notify} taskEditor={TaskEditPopup} />
    </div>
  )
}
