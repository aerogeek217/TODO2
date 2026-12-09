import { useCallback, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePopoverAnchor } from '../../hooks/use-popover-anchor'
import { useBackupFolderStore } from '../../services/backup-folder-store'
import { useBackupStatusStore } from '../../stores/backup-status-store'
import { useUIStore, type SettingsTarget } from '../../stores/ui-store'
import { useSettingsStore } from '../../stores/settings-store'
import { backupIntervalWords } from '../../utils/backup-folder-settings'
import { formatRelativeTime } from '../../utils/date'
import { GearIcon } from '../shared/icons'
import { PopoverRoot } from '../shared/PopoverRoot'
import { usePopoverFocus } from '../shared/use-popover-focus'
import styles from './StoragePill.module.css'
import { SyncWarningAnnouncer } from './SyncWarningAnnouncer'
import { SyncWarningIcon, SyncWarningSections } from './SyncWarningSections'
import { exportJsonBackupNow, storagePillLabel, useStorageStatus, warningTone } from './sync-status'

/**
 * Where the pill sits: `top-bar` (its popover under it, a warning's label
 * shown) or `rail` (the sidebar's foot: the icon alone, its words in the
 * tooltip, the popover beside it).
 */
type StoragePillPlacement = 'top-bar' | 'rail'

/**
 * Indicator showing browser-local storage and backup status:
 * a quiet dot when healthy (`Local only` or `Folder backup`), or a labelled
 * pill when action is due or an alert is present (`Backup due`,
 * `Backup warning`, `Backup error`, or `N old completed`). In the rail it is
 * the dot or the warning's icon alone.
 */
export function StoragePill({ placement = 'top-bar' }: { placement?: StoragePillPlacement } = {}) {
  const rail = placement === 'rail'
  const isSupported = useBackupFolderStore((s) => s.isSupported)
  const lastFolderBackupAt = useBackupFolderStore((s) => s.lastBackupAt)
  const isBackingUp = useBackupFolderStore((s) => s.isBackingUp)
  const backupNow = useBackupFolderStore((s) => s.backupNow)
  const lastExportedAt = useBackupStatusStore((s) => s.lastExportedAt)
  const storagePersisted = useBackupStatusStore((s) => s.storagePersisted)
  const folderAuto = useSettingsStore((s) => s.backupFolderAuto)
  const interval = useSettingsStore((s) => s.backupInterval)
  // The folder's mode and its "Back up every" (manual, the interval is when Backup due reminds).
  const folderTitle = `Folder backup · ${folderAuto ? 'Automatic' : 'Manual'} · every ${backupIntervalWords(interval)}`
  const { state, warnings } = useStorageStatus()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const close = useCallback(() => setOpen(false), [])
  const { panelRef, style, caret } = usePopoverAnchor({
    anchor: { kind: 'ref', ref: triggerRef },
    open,
    placement: rail ? 'right-start' : 'bottom-end',
    offset: 8,
    onClose: close,
    caret: true,
  })
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const setPopover = useCallback((el: HTMLDivElement | null) => {
    popoverRef.current = el
    panelRef(el)
  }, [panelRef])
  const onPopoverKeyDown = usePopoverFocus({ open, panelRef: popoverRef, triggerRef })

  const openSettings = (section: SettingsTarget) => {
    close()
    useUIStore.getState().openSettings(section)
  }

  const persistenceLabel = storagePersisted === true
    ? 'Persistent storage'
    : storagePersisted === false
      ? 'Browser-managed storage'
      : 'Storage status pending'

  const tone = warningTone(state.kind)
  const settingsTarget: SettingsTarget = isSupported ? 'backup-folder' : 'import-export'
  const settingsLink = (
    <div className={styles.footer}>
      <button type="button" className={styles.footerLink} onClick={() => openSettings(settingsTarget)}>
        <GearIcon size={14} />
        Settings…
      </button>
    </div>
  )

  let content
  if (warnings.length > 0) {
    content = (
      <>
        <SyncWarningSections
          warnings={warnings}
          variant="popover"
          titleId={titleId}
          onClose={close}
          onOpenBackups={() => useUIStore.getState().openSettings('backups')}
          onOpenFolderSetup={() => useUIStore.getState().openSettings('backup-folder')}
        />
        {settingsLink}
      </>
    )
  } else if (state.kind === 'folder') {
    content = (
      <>
        <div className={styles.title} id={titleId}>
          <span className={styles.titleDot} aria-hidden="true" />
          {folderTitle}
        </div>
        <p className={styles.line}>
          {lastFolderBackupAt
            ? `Last folder backup: ${formatRelativeTime(new Date(lastFolderBackupAt))}`
            : 'No folder backup written yet.'}
        </p>
        <p className={styles.line}>{persistenceLabel}</p>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primary}
            disabled={isBackingUp}
            onClick={() => { close(); void backupNow() }}
          >
            {isBackingUp ? 'Backing up…' : 'Back up now'}
          </button>
          <button type="button" className={styles.secondary} onClick={() => openSettings('backup-folder')}>
            Settings…
          </button>
        </div>
      </>
    )
  } else {
    const lastExportLine = lastExportedAt
      ? `Last exported backup: ${formatRelativeTime(new Date(lastExportedAt))}`
      : 'No exported backup yet.'
    content = (
      <>
        <div className={styles.title} id={titleId}>
          <span className={styles.titleDot} aria-hidden="true" />
          Stored in this browser
        </div>
        <p className={styles.line}>{lastExportLine}</p>
        <p className={styles.line}>{persistenceLabel}</p>
        <p className={styles.body}>
          Your data is stored in this browser’s cache. Export regularly, or set up a backup folder.
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primary}
            onClick={() => { close(); void exportJsonBackupNow() }}
          >
            Export JSON backup
          </button>
          <button type="button" className={styles.secondary} onClick={() => openSettings(settingsTarget)}>
            Settings…
          </button>
        </div>
      </>
    )
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.pill} ${styles[state.kind] ?? ''} ${tone ? styles[tone] : ''} ${rail ? styles.rail : ''} ${open ? styles.open : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={storagePillLabel(state)}
        data-tooltip={state.kind === 'folder' ? folderTitle : state.text}
        onClick={() => setOpen((o) => !o)}
        data-testid="storage-pill"
        data-state={state.kind}
      >
        {state.kind === 'local' || state.kind === 'folder'
          ? <span className={styles.dot} aria-hidden="true" />
          : <span className={styles.icon} aria-hidden="true"><SyncWarningIcon kind={state.kind} size={12} /></span>}
        <span className={styles.text}>{state.text}</span>
        {state.warningCount > 1 && <span className={styles.count} aria-hidden="true">{state.warningCount}</span>}
      </button>
      <SyncWarningAnnouncer warnings={warnings} />
      {open && createPortal(
        <PopoverRoot
          ref={setPopover}
          caret={caret}
          className={styles.popover}
          style={{ position: style.position, left: style.left, top: style.top }}
          role="dialog"
          aria-labelledby={titleId}
          tabIndex={-1}
          onKeyDown={onPopoverKeyDown}
          data-testid="storage-popover"
        >
          {content}
        </PopoverRoot>,
        document.body,
      )}
    </>
  )
}
