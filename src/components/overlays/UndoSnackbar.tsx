import { useUndoStore } from '../../stores/undo-store'
import { DialogCloseButton } from '../shared/DialogCloseButton'
import styles from './UndoSnackbar.module.css'
import { KEEPS_SELECTION_ATTR } from '../../utils/dom-contract'
import { SnackbarStatusChip } from './SnackbarStatusChip'

export function UndoSnackbar() {
  const snackbar = useUndoStore((s) => s.snackbar)
  const undo = useUndoStore((s) => s.undo)
  const dismissSnackbar = useUndoStore((s) => s.dismissSnackbar)

  // The snackbar appears inside a live region that is always there, so its
  // message is announced (a region mounted with its text may not be; cr31
  // T13). The region has no box of its own; the snackbar is fixed. Its
  // buttons are one group (`actions`): on a phone they take a second line.
  const hasActions = snackbar != null && (snackbar.action != null || !snackbar.notice)
  return (
    <div role="status" aria-live="polite" data-snackbar-live="">
    {snackbar && (
    <div className={styles.snackbar} {...{ [KEEPS_SELECTION_ATTR]: '' }}>
      {snackbar.detail ? (
        <span className={styles.lines}>
          <span className={styles.message}>{snackbar.description}</span>
          <span className={styles.detail} data-snackbar-detail="">{snackbar.detail}</span>
        </span>
      ) : (
        <span className={snackbar.notice ? styles.notice : styles.message}>{snackbar.description}</span>
      )}
      {hasActions && (
      <span className={styles.actions}>
      {snackbar.action && (
        <button
          className={styles.actionButton}
          data-snackbar-action=""
          onClick={() => {
            snackbar.action?.run()
            dismissSnackbar()
          }}
        >
          {snackbar.action.label}
        </button>
      )}
      {snackbar.completion && <SnackbarStatusChip completion={snackbar.completion} />}
      {!snackbar.notice && (
        <button
          className={styles.undoButton}
          onClick={() => {
            undo()
            dismissSnackbar()
          }}
        >
          Undo
        </button>
      )}
      </span>
      )}
      <DialogCloseButton size={24} className={styles.dismissButton} label="Dismiss" onClick={dismissSnackbar} />
    </div>
    )}
    </div>
  )
}
