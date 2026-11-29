import { useFlashMessage } from '../../../hooks/use-flash-message'
import { BACKUP_FOLDER_RETENTION } from '../../../services/backup-folder'
import { useBackupFolderStore } from '../../../services/backup-folder-store'
import { formatRelativeTime } from '../../../utils/date'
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
          Choose a folder (for example in iCloud Drive, OneDrive, or Dropbox) to write a one-way daily JSON backup (todo2-backup-YYYY-MM-DD.json). Keeps the newest {BACKUP_FOLDER_RETENTION} days and never overwrites this browser.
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
      {needsPermission ? (
        <div className={styles.warningText}>
          Browser permission needed — click Back up now to grant write access.
        </div>
      ) : (
        <div className={styles.storageStatusLine}>
          One-way daily backups active (keeps newest {BACKUP_FOLDER_RETENTION} days).{' '}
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
    </div>
  )
}
