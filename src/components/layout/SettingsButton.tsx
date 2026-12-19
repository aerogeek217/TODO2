import { useCallback, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePopoverAnchor } from '../../hooks/use-popover-anchor'
import { useShortcutLabel } from '../../hooks/use-shortcut-label'
import { useBackupFolderStore } from '../../services/backup-folder-store'
import { useUIStore, type SettingsTarget } from '../../stores/ui-store'
import { GearIcon } from '../shared/icons'
import { PopoverRoot } from '../shared/PopoverRoot'
import { usePopoverFocus } from '../shared/use-popover-focus'
import styles from './SettingsButton.module.css'
import { SyncWarningAnnouncer } from './SyncWarningAnnouncer'
import { SyncWarningSections } from './SyncWarningSections'
import { storageStatusLabel, storageStatusWords, useStorageStatus, warningTone } from './sync-status'

interface SettingsButtonProps {
  /** The button's shape (the spaces' buttons': `SpaceGear`). */
  className?: string
  /** Added while Settings or the status popover is open. */
  openClassName?: string
  iconSize?: number
}

/**
 * The Settings gear at the end of the desktop top rows, which carries the
 * storage status.
 *
 * - Nothing to report: the gear alone; a click opens Settings.
 * - A warning or notice (`Backup error`, `Backup warning`, `Backup due`,
 *   `N old completed`): a mark at its corner in the most urgent one's tone
 *   (red, amber, or gray for the notice), the status as its tooltip and in
 *   its name. A click then opens the status popover under it (from its right
 *   edge: the gear ends the row), not Settings:
 *   a section per warning, then the Settings… row, which goes on to Settings
 *   › Database. The popover closes with its last warning, and when Settings
 *   opens some other way (its shortcut, the palette).
 */
export function SettingsButton({ className = '', openClassName = '', iconSize = 16 }: SettingsButtonProps = {}) {
  const { state, warnings } = useStorageStatus()
  const tone = warningTone(state.kind)
  const marked = warnings.length > 0
  const settingsOpen = useUIStore((s) => s.settingsOpen)
  const settingsKeys = useShortcutLabel('open-settings')
  const folderSupported = useBackupFolderStore((s) => s.isSupported)
  const [asked, setAsked] = useState(false)
  if (asked && (!marked || settingsOpen)) setAsked(false)
  const open = asked && marked && !settingsOpen
  const triggerRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const close = useCallback(() => setAsked(false), [])
  const { panelRef, style, caret } = usePopoverAnchor({
    anchor: { kind: 'ref', ref: triggerRef },
    open,
    placement: 'bottom-end',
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
  const openSettings = (target?: SettingsTarget) => useUIStore.getState().openSettings(target)

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.button} ${className} ${open || settingsOpen ? openClassName : ''}`}
        aria-label={marked ? `Settings, ${storageStatusLabel(state)}` : 'Settings'}
        aria-haspopup={marked ? 'dialog' : undefined}
        aria-expanded={marked ? open : undefined}
        data-tooltip={marked ? storageStatusWords(state) : 'Settings'}
        data-tooltip-shortcut={marked ? undefined : settingsKeys}
        data-testid="settings-button"
        data-state={state.kind}
        onClick={() => {
          if (marked) setAsked((was) => !was)
          else openSettings()
        }}
      >
        <GearIcon size={iconSize} />
        {tone && <span className={`${styles.mark} ${styles[tone]}`} data-testid="settings-mark" data-tone={tone} aria-hidden="true" />}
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
          <SyncWarningSections
            warnings={warnings}
            variant="popover"
            titleId={titleId}
            onClose={close}
            onOpenBackups={() => openSettings('backups')}
            onOpenFolderSetup={() => openSettings('backup-folder')}
          />
          <div className={styles.footer}>
            <button
              type="button"
              className={styles.footerLink}
              onClick={() => {
                close()
                openSettings(folderSupported ? 'backup-folder' : 'import-export')
              }}
            >
              <GearIcon size={14} />
              Settings…
            </button>
          </div>
        </PopoverRoot>,
        document.body,
      )}
    </>
  )
}
