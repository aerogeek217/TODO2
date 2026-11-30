import { useState, type ReactNode } from 'react'
import { useFlashMessage } from '../../../hooks/use-flash-message'
import { useBackupFolderStore } from '../../../services/backup-folder-store'
import { useSettingsStore } from '../../../stores/settings-store'
import {
  BACKUP_FOLDER_RETENTION_MAX, BACKUP_INTERVAL_MAX, isBackupFolderRetention, isBackupInterval, type BackupInterval,
} from '../../../utils/backup-folder-settings'
import { formatRelativeTime } from '../../../utils/date'
import { SettingRow } from './SettingRow'
import { SettingSwitch } from './SettingSwitch'
import styles from './sections.module.css'

/** Desktop Chrome/Edge one-way JSON backups to a chosen local folder, a new file for each. */
export function BackupFolderSection() {
  const isSupported = useBackupFolderStore((s) => s.isSupported)
  const isConnected = useBackupFolderStore((s) => s.isConnected)
  const folderName = useBackupFolderStore((s) => s.folderName)
  const needsPermission = useBackupFolderStore((s) => s.needsPermission)
  const lastBackupAt = useBackupFolderStore((s) => s.lastBackupAt)
  const error = useBackupFolderStore((s) => s.error)
  const isBackingUp = useBackupFolderStore((s) => s.isBackingUp)
  const chooseFolder = useBackupFolderStore((s) => s.chooseFolder)
  const backupNow = useBackupFolderStore((s) => s.backupNow)
  const disconnect = useBackupFolderStore((s) => s.disconnect)
  const auto = useSettingsStore((s) => s.backupFolderAuto)
  const [flashMsg, flash] = useFlashMessage<string | null>(null)

  const primary = `${styles.button} ${styles.buttonPrimary}`
  const secondary = `${styles.button} ${styles.buttonSecondary}`
  const danger = `${styles.button} ${styles.buttonDanger}`

  const handleChoose = async () => {
    const ok = await chooseFolder()
    if (ok) flash('Backup folder saved & backup written!', 3000)
  }

  const handleBackupNow = async () => {
    const ok = await backupNow()
    if (ok) flash('Folder backup written!', 3000)
  }

  const handleDisconnect = async () => {
    await disconnect()
    flash('Backup folder disconnected.', 3000)
  }

  if (!isSupported) {
    return (
      <div className={styles.section}>
        <SettingRow label="Folder" status="Needs Chrome or Edge on a computer. Export JSON (Import / Export) keeps a copy instead.">
          <span className={styles.muted}>Not available in this browser</span>
        </SettingRow>
      </div>
    )
  }

  // The folder's status: where it backs up to, and when it last did (or what it needs).
  let status: ReactNode
  if (!isConnected) status = 'No folder chosen.'
  else if (needsPermission && auto) status = <span className={styles.warningText}>Browser permission needed — click Back up now to grant write access.</span>
  else status = lastBackupAt ? `Last backed up ${formatRelativeTime(new Date(lastBackupAt))}.` : 'No folder backup written yet.'

  return (
    <div className={styles.section}>
      <SettingRow label="Folder" help={FOLDER_HELP} status={status} column>
        {isConnected && (
          <span className={styles.fileName} data-testid="backup-folder-name">{folderName ?? 'Selected folder'}</span>
        )}
        <div className={styles.buttonRow}>
          {isConnected ? (
            <>
              <button type="button" className={primary} disabled={isBackingUp} onClick={() => { void handleBackupNow() }}>
                {isBackingUp ? 'Backing up…' : 'Back up now'}
              </button>
              <button type="button" className={secondary} disabled={isBackingUp} onClick={() => { void handleChoose() }}>
                Change folder…
              </button>
              <button type="button" className={danger} disabled={isBackingUp} onClick={() => { void handleDisconnect() }}>
                Disconnect
              </button>
            </>
          ) : (
            <button type="button" className={primary} onClick={() => { void handleChoose() }}>
              Choose backup folder…
            </button>
          )}
        </div>
        {error && <div className={styles.errorMsg} role="alert">{error}</div>}
        {flashMsg && <div className={styles.successMsg}>{flashMsg}</div>}
      </SettingRow>
      <SettingRow label="Back up automatically" help={AUTO_HELP}>
        <SettingSwitch label="Back up automatically" on={auto} onFlip={() => void useSettingsStore.getState().setBackupFolderAuto(!auto)} />
      </SettingRow>
      <BackupIntervalSetting />
      <BackupFolderRetentionSetting />
    </div>
  )
}

const FOLDER_HELP =
  'A folder (for example in iCloud Drive, OneDrive or Dropbox) that gets one-way JSON backups, each a new file named with its date and time in UTC (todo2-backup-YYYY-MM-DD_HH-MM-SS-mmm.json); a file is never written over. TODO2 never reads them back on its own: Import JSON restores one. Browsers show TODO2 the folder’s name, not its full path.'

const AUTO_HELP =
  'While TODO2 is open, a new backup file once the last is as old as Back up every and you’ve made changes since. Off: only Back up now writes, Backup due reminds you instead, and the folder never asks for access by itself.'

/**
 * "Back up every": a whole number and hours / days. The number commits on
 * Enter / blur (anything else reverts), the unit at once (a count past the
 * new unit's most is cut to it). Each change is one undo step. In the Backup
 * folder section where folders work, else in Import / Export.
 */
export function BackupIntervalSetting() {
  const interval = useSettingsStore((s) => s.backupInterval)
  const setBackupInterval = useSettingsStore((s) => s.setBackupInterval)
  const stored = String(interval.count)
  const [draft, setDraft] = useState(stored)
  const [syncedFrom, setSyncedFrom] = useState(stored)
  if (stored !== syncedFrom) {
    setSyncedFrom(stored)
    setDraft(stored)
  }
  const parsed = /^\d+$/.test(draft.trim()) ? Number(draft.trim()) : Number.NaN
  const valid = isBackupInterval(parsed, interval.unit)

  const write = (next: BackupInterval) => {
    if (next.count !== interval.count || next.unit !== interval.unit) void setBackupInterval(next)
  }
  const commit = () => {
    if (!valid) {
      setDraft(stored)
      return
    }
    setDraft(String(parsed))
    write({ count: parsed, unit: interval.unit })
  }

  return (
    <SettingRow
      label="Back up every"
      help="Once the last backup is this old and you’ve made changes since, the folder writes a new one (Back up automatically) — otherwise the storage pill shows Backup due."
    >
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={BACKUP_INTERVAL_MAX[interval.unit]}
        step={1}
        className={styles.input}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape' && draft !== stored) {
            e.preventDefault()
            e.stopPropagation()
            setDraft(stored)
          }
        }}
        aria-label="Back up every"
        aria-invalid={!valid}
        style={{ width: 64, textAlign: 'right' }}
        autoComplete="off"
      />
      <select
        className={styles.select}
        aria-label="Back up every (unit)"
        value={interval.unit}
        onChange={(e) => {
          const unit = e.target.value === 'h' ? 'h' : 'd'
          write({ count: Math.min(valid ? parsed : interval.count, BACKUP_INTERVAL_MAX[unit]), unit })
        }}
      >
        <option value="h">{interval.count === 1 ? 'hour' : 'hours'}</option>
        <option value="d">{interval.count === 1 ? 'day' : 'days'}</option>
      </select>
    </SettingRow>
  )
}

/**
 * How many days of backup files the folder keeps (1–365). A whole number,
 * committed on Enter / blur; anything else reverts. A lowered count prunes
 * the older files at the next backup. Each change is one undo step.
 */
function BackupFolderRetentionSetting() {
  const count = useSettingsStore((s) => s.backupFolderRetention)
  const setCount = useSettingsStore((s) => s.setBackupFolderRetention)
  const stored = String(count)
  const [draft, setDraft] = useState(stored)
  const [syncedFrom, setSyncedFrom] = useState(stored)
  if (stored !== syncedFrom) {
    setSyncedFrom(stored)
    setDraft(stored)
  }
  const parsed = /^\d+$/.test(draft.trim()) ? Number(draft.trim()) : Number.NaN
  const valid = isBackupFolderRetention(parsed)

  const commit = () => {
    if (!valid) {
      setDraft(stored)
      return
    }
    setDraft(String(parsed))
    if (parsed !== count) void setCount(parsed)
  }

  return (
    <SettingRow
      label="Keep the last"
      help="Every backup file from these days is kept in the folder; older ones are deleted at the next backup."
    >
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={BACKUP_FOLDER_RETENTION_MAX}
        step={1}
        className={styles.input}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          // Esc reverts a changed draft and stays in Settings; with nothing
          // to revert it reaches the modal, which closes.
          if (e.key === 'Escape' && draft !== stored) {
            e.preventDefault()
            e.stopPropagation()
            setDraft(stored)
          }
        }}
        aria-label="Keep the last (days)"
        aria-invalid={!valid}
        style={{ width: 64, textAlign: 'right' }}
        autoComplete="off"
      />
      <span className={styles.muted}>{parsed === 1 ? 'day' : 'days'}</span>
    </SettingRow>
  )
}
