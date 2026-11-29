import { useCallback, useId, useState, type CSSProperties } from 'react'
import { useNavigate } from 'react-router'
import { ROUTE_SETTINGS, type SettingsRouteState } from '../../routes'
import { DialogFrame } from '../shared/Dialog'
import { ChevronRightIcon, GearIcon } from '../shared/icons'
import { storagePillLabel, useStorageStatus, warningTone } from './sync-status'
import { SyncWarningAnnouncer } from './SyncWarningAnnouncer'
import { SyncWarningIcon, SyncWarningSections } from './SyncWarningSections'
import styles from './SyncStatusButton.module.css'

/** The frame centres its panel; a bottom sheet sits on the bottom edge, full width. */
const SHEET_PLACEMENT: CSSProperties = { margin: 'auto 0 0', width: '100%' }

/**
 * The phone top bar's storage status button: shown only while a backup warning,
 * legacy-sync notice, backup reminder, or purge notice is active.
 */
export function SyncStatusButton() {
  const { state, warnings } = useStorageStatus()
  const [open, setOpen] = useState(false)
  const titleId = useId()
  const navigate = useNavigate()
  const close = useCallback(() => setOpen(false), [])
  const first = warnings.at(0)
  if (!first && open) setOpen(false)
  const t = warningTone(state.kind)
  const tone = t === 'danger' ? styles.danger : t === 'notice' ? styles.notice : styles.warning

  const navigateToPart = useCallback((part: SettingsRouteState['part']) => {
    const routeState: SettingsRouteState = { section: 'database', part }
    void navigate(ROUTE_SETTINGS, { state: routeState })
  }, [navigate])

  return (
    <>
      {first && (
        <button
          type="button"
          className={styles.button}
          aria-label={storagePillLabel(state)}
          aria-haspopup="dialog"
          aria-expanded={open}
          data-testid="sync-status-button"
          data-state={state.kind}
          onClick={() => setOpen(true)}
        >
          <span className={`${styles.capsule} ${tone} ${open ? styles.open : ''}`}>
            <SyncWarningIcon kind={first.kind} size={16} />
            {state.warningCount > 1 && <span className={styles.count} aria-hidden="true">{state.warningCount}</span>}
          </span>
        </button>
      )}
      <SyncWarningAnnouncer warnings={warnings} />
      {first && open && (
        <DialogFrame
          onClose={close}
          layer="overlay"
          className={styles.sheet}
          backdropClassName={styles.backdrop}
          style={SHEET_PLACEMENT}
          aria-labelledby={titleId}
          data={{ testid: 'sync-status-sheet' }}
        >
          <span className={styles.handle} aria-hidden="true" />
          <SyncWarningSections
            warnings={warnings}
            variant="sheet"
            titleId={titleId}
            onClose={close}
            onOpenBackups={() => navigateToPart('backups')}
            onOpenImportExport={() => navigateToPart('import-export')}
          />
          <button
            type="button"
            className={styles.settingsRow}
            onClick={() => {
              close()
              navigateToPart('import-export')
            }}
          >
            <GearIcon size={16} />
            <span className={styles.settingsLabel}>Backup &amp; storage settings</span>
            <ChevronRightIcon size={14} />
          </button>
        </DialogFrame>
      )}
    </>
  )
}
