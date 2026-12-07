import { useContext } from 'react'
import { useUndoStore } from '../../stores/undo-store'
import { DialogCloseButton } from '../shared/DialogCloseButton'
import styles from './UndoSnackbar.module.css'
import { KEEPS_SELECTION_ATTR } from '../../utils/dom-contract'
import { SnackbarStatusChip } from './SnackbarStatusChip'
import { ConfirmAnchoredContext } from './confirm-anchor'

/**
 * The undo bar: a step's name with Undo (a notice: a message alone), its
 * offer, a completion's status, Dismiss. On desktop it opens under the top
 * bar's History button (`ConfirmationStack`); on a phone, above the tab bar.
 */
export function UndoSnackbar() {
  const snackbar = useUndoStore((s) => s.snackbar)
  const undo = useUndoStore((s) => s.undo)
  const dismissSnackbar = useUndoStore((s) => s.dismissSnackbar)
  const anchored = useContext(ConfirmAnchoredContext)

  // The snackbar appears inside a live region that is always there, so its
  // message is announced (a region mounted with its text may not be).
  // The region has no box of its own; the snackbar is fixed. Its
  // buttons are one group (`actions`): on a phone they take a second line.
  const hasActions = snackbar != null && (snackbar.action != null || !snackbar.notice)
  return (
    <div role="status" aria-live="polite" data-snackbar-live="">
    {snackbar && (
    <div className={`${styles.snackbar} ${anchored ? styles.anchored : ''}`} {...{ [KEEPS_SELECTION_ATTR]: '' }}>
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
