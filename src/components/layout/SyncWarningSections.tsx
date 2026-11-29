import { useBackupFolderStore } from '../../services/backup-folder-store'
import { dismissPurgeNotice, reviewPurgeNotice } from '../../services/purge-completed'
import { useBackupStatusStore } from '../../stores/backup-status-store'
import { useFileOpsStore } from '../../stores/file-ops-store'
import { AlertCircleIcon, InfoIcon, TrashIcon, WarningIcon } from '../shared/icons'
import { exportJsonBackupNow, syncWarningCopy, warningTone, type SyncWarning } from './sync-status'
import styles from './SyncWarningSections.module.css'

/** A warning's glyph (the pill, its popover, the phone's status button). */
export function SyncWarningIcon({ kind, size }: { kind: SyncWarning['kind']; size: number }) {
  switch (kind) {
    case 'error':
      return <AlertCircleIcon size={size} />
    case 'legacy-sync':
      return <InfoIcon size={size} />
    case 'backup':
    case 'backup-due':
      return <WarningIcon size={size} />
    case 'purge':
      return <TrashIcon size={size} />
  }
}

interface SyncWarningSectionsProps {
  warnings: readonly SyncWarning[]
  /** The popover (desktop) or the phone's bottom sheet. */
  variant: 'popover' | 'sheet'
  /** The first section's title id (the surface's `aria-labelledby`). */
  titleId: string
  onClose: () => void
  onOpenBackups?: () => void
  onOpenFolderSetup?: () => void
  onOpenImportExport?: () => void
}

/**
 * One section per active warning or notice, ordered most urgent first.
 * Dismissing a section leaves the others visible and closes the host surface
 * once none remain.
 */
export function SyncWarningSections({
  warnings,
  variant,
  titleId,
  onClose,
  onOpenBackups,
  onOpenFolderSetup,
  onOpenImportExport,
}: SyncWarningSectionsProps) {
  const folderConnected = useBackupFolderStore((s) => s.isConnected)
  const backupNow = useBackupFolderStore((s) => s.backupNow)
  const dismissError = useBackupFolderStore((s) => s.dismissError)
  const dismissSnapshotWarning = useFileOpsStore((s) => s.dismissSnapshotWarning)
  const v = variant === 'sheet' ? styles.sheet : styles.popover

  const dismiss = (act: () => void) => () => {
    act()
    if (warnings.length <= 1) onClose()
  }

  const actions = (w: SyncWarning) => {
    switch (w.kind) {
      case 'error':
        return (
          <>
            <button type="button" className={styles.primary} onClick={() => { onClose(); void backupNow() }}>
              Back up now
            </button>
            <button type="button" className={styles.secondary} onClick={dismiss(dismissError)}>
              Dismiss
            </button>
          </>
        )
      case 'backup':
        return (
          <>
            {onOpenBackups && (
              <button type="button" className={styles.secondary} onClick={() => { onClose(); onOpenBackups() }}>
                Open Backups…
              </button>
            )}
            <button type="button" className={onOpenBackups ? styles.ghost : styles.secondary} onClick={dismiss(dismissSnapshotWarning)}>
              Dismiss
            </button>
          </>
        )
      case 'legacy-sync':
        return (
          <>
            {w.canPickFolder && onOpenFolderSetup && (
              <button type="button" className={styles.primary} onClick={() => { onClose(); onOpenFolderSetup() }}>
                Set up backup folder…
              </button>
            )}
            {onOpenImportExport && (
              <button
                type="button"
                className={w.canPickFolder && onOpenFolderSetup ? styles.secondary : styles.primary}
                onClick={() => { onClose(); onOpenImportExport() }}
              >
                Import / Export…
              </button>
            )}
            <button
              type="button"
              className={styles.ghost}
              onClick={dismiss(() => useBackupStatusStore.getState().setLegacySyncNotice(null))}
            >
              Dismiss
            </button>
          </>
        )
      case 'backup-due':
        if (w.needsPermission) {
          return (
            <>
              <button type="button" className={styles.primary} onClick={() => { onClose(); void backupNow() }}>
                Grant access &amp; back up
              </button>
              {onOpenFolderSetup && (
                <button type="button" className={styles.secondary} onClick={() => { onClose(); onOpenFolderSetup() }}>
                  Backup folder settings…
                </button>
              )}
            </>
          )
        }
        return (
          <>
            {folderConnected ? (
              <button type="button" className={styles.primary} onClick={() => { onClose(); void backupNow() }}>
                Back up now
              </button>
            ) : (
              <button type="button" className={styles.primary} onClick={() => { onClose(); void exportJsonBackupNow(variant === 'sheet') }}>
                Export JSON backup
              </button>
            )}
            <button
              type="button"
              className={styles.ghost}
              onClick={dismiss(() => useBackupStatusStore.getState().snoozeReminder())}
            >
              Remind me later
            </button>
          </>
        )
      case 'purge':
        return (
          <>
            <button type="button" className={styles.secondary} onClick={() => { onClose(); reviewPurgeNotice() }}>
              Review…
            </button>
            <button type="button" className={styles.ghost} onClick={dismiss(() => { void dismissPurgeNotice() })}>
              Not now
            </button>
          </>
        )
    }
  }

  return (
    <>
      {warnings.map((w, i) => {
        const copy = syncWarningCopy(w)
        const t = warningTone(w.kind)
        const tone = t === 'danger' ? styles.danger : t === 'notice' ? styles.notice : styles.warning
        return (
          <section key={w.kind} className={`${styles.section} ${v}`} data-warning={w.kind}>
            <div className={styles.titleRow}>
              <span className={`${styles.iconTile} ${tone}`} aria-hidden="true">
                <SyncWarningIcon kind={w.kind} size={variant === 'sheet' ? 15 : 13} />
              </span>
              <h3 className={styles.title} id={i === 0 ? titleId : undefined}>{copy.title}</h3>
            </div>
            <p className={styles.why}>{copy.why}</p>
            {copy.flag && <p className={styles.flag}>{copy.flag}</p>}
            {copy.body && <p className={styles.body}>{copy.body}</p>}
            <div className={styles.actions}>{actions(w)}</div>
          </section>
        )
      })}
    </>
  )
}
