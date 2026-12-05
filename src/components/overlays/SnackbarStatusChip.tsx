import { useCallback, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useStatusStore } from '../../stores/status-store'
import { useTodoStore } from '../../stores/todo-store'
import { useUndoStore, type Snackbar } from '../../stores/undo-store'
import { StatusMark } from '../shared/StatusMark'
import { StatusMenuPopover } from '../task/StatusMenuPopover'
import styles from './UndoSnackbar.module.css'

/**
 * The status chip in a completion's snackbar, before Undo: the completed
 * tasks' status (`Status` when they have none, or not the same one). A click
 * opens the status menu above it, the snackbar's timer held while it is open;
 * a pick sets the status on every task the step completed, as part of that
 * step (`extendStep`), so Undo takes back both. Nothing when no status exists
 * or none of the tasks is left.
 */
export function SnackbarStatusChip({ completion }: { completion: NonNullable<Snackbar['completion']> }) {
  const statuses = useStatusStore((s) => s.statuses)
  const statusIds = useTodoStore(useShallow((s) => {
    const ids = new Set(completion.ids)
    return s.todos.filter((t) => ids.has(t.id)).map((t) => t.statusId)
  }))
  const [open, setOpen] = useState(false)
  const chipRef = useRef<HTMLButtonElement>(null)

  const close = useCallback(() => {
    setOpen(false)
    useUndoStore.getState().holdSnackbar(false)
  }, [])
  const pick = useCallback((statusId: number | undefined) => {
    const { ids, entry } = completion
    void useUndoStore.getState().extendStep(entry, () => useTodoStore.getState().bulkSetStatus([...ids], statusId))
  }, [completion])

  if (statuses.length === 0 || statusIds.length === 0) return null
  const first = statusIds[0]
  const shared = statusIds.every((id) => id === first) ? first : undefined
  const status = shared == null ? undefined : statuses.find((s) => s.id === shared)

  return (
    <>
      <button
        ref={chipRef}
        type="button"
        className={styles.statusChip}
        data-snackbar-status=""
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={status ? `Status: ${status.name}` : 'Set status'}
        onClick={() => {
          if (open) { close(); return }
          setOpen(true)
          useUndoStore.getState().holdSnackbar(true)
        }}
      >
        {status && <span className={styles.statusMark} style={{ color: status.color }}><StatusMark status={status} filled /></span>}
        <span className={styles.statusName}>{status ? status.name : 'Status'}</span>
      </button>
      {open && (
        <StatusMenuPopover
          anchorRef={chipRef}
          statuses={statuses}
          statusId={status?.id}
          onPick={pick}
          onClose={close}
        />
      )}
    </>
  )
}
