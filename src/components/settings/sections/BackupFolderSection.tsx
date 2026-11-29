import { useState } from 'react'
import { useFlashMessage } from '../../../hooks/use-flash-message'
import { useBackupFolderStore } from '../../../services/backup-folder-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { BACKUP_FOLDER_RETENTION_MAX, isBackupFolderRetention } from '../../../utils/backup-folder-settings'
import { formatRelativeTime } from '../../../utils/date'
import { SettingRow } from './SettingRow'
import { SettingSwitch } from './SettingSwitch'
import styles from './sections.module.css'

/** Desktop Chrome/Edge one-way daily JSON backups to a chosen local folder. */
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
  const retention = useSettingsStore((s) => s.backupFolderRetention)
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
        <div className={styles.muted}>
          Automatic backup folders require Chrome or Edge on desktop. Use Import / Export above to save JSON backups manually.
        </div>
      </div>
    )
  }

  if (!isConnected) {
    return (
      <div className={styles.section}>
        <div className={styles.muted}>
          Choose a folder (for example in iCloud Drive, OneDrive, or Dropbox) to write one-way JSON backups (todo2-backup-YYYY-MM-DD.json, one a day). Keeps the newest {retention} and never reads them back into this browser.
        </div>
        {error && <div className={styles.errorMsg} role="alert">{error}</div>}
        {flashMsg && <div className={styles.successMsg}>{flashMsg}</div>}
        <div className={styles.buttonRow}>
          <button type="button" className={primary} onClick={() => { void handleChoose() }}>
            Choose backup folder…
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className={styles.section}>
      <div className={styles.fileName} data-testid="backup-folder-name">{folderName ?? 'Selected folder'}</div>
      {needsPermission && auto ? (
        <div className={styles.warningText}>
          Browser permission needed — click Back up now to grant write access.
        </div>
      ) : (
        <div className={styles.storageStatusLine}>
          {auto ? 'Backs up while TODO2 is open.' : 'Backs up only when you click Back up now.'}{' '}
          {lastBackupAt ? `Last backed up ${formatRelativeTime(new Date(lastBackupAt))}.` : 'No folder backup written yet.'}
        </div>
      )}
      {error && <div className={styles.errorMsg} role="alert">{error}</div>}
      {flashMsg && <div className={styles.successMsg}>{flashMsg}</div>}
      <div className={styles.buttonRow}>
        <button type="button" className={primary} disabled={isBackingUp} onClick={() => { void handleBackupNow() }}>
          {isBackingUp ? 'Backing up…' : 'Back up now'}
        </button>
        <button type="button" className={secondary} disabled={isBackingUp} onClick={() => { void handleChoose() }}>
          Change folder…
        </button>
        <button type="button" className={danger} disabled={isBackingUp} onClick={() => { void handleDisconnect() }}>
          Disconnect
        </button>
      </div>
      <SettingRow
        label="Back up automatically"
        help="While TODO2 is open: a file a day, written again within the hour after changes. Off: only Back up now writes, and the folder never asks for access by itself."
      >
        <SettingSwitch label="Back up automatically" on={auto} onFlip={() => void useSettingsStore.getState().setBackupFolderAuto(!auto)} />
      </SettingRow>
      <BackupFolderRetentionSetting />
    </div>
  )
}

/**
 * How many dated backup files the folder keeps (1–365). A whole number,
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
      label="Keep the newest"
      help="Dated backup files kept in the folder; older ones are deleted at the next backup. Days TODO2 isn’t opened leave no file."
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
        aria-label="Keep the newest (backups)"
        aria-invalid={!valid}
        style={{ width: 64, textAlign: 'right' }}
        autoComplete="off"
      />
      <span className={styles.muted}>{parsed === 1 ? 'backup' : 'backups'}</span>
    </SettingRow>
  )
}
