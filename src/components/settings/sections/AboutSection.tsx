import { useBackupFolderStore } from '../../../services/backup-folder-store'
import styles from './sections.module.css'

/** What the app is and where the data lives. */
export function AboutSection() {
  const isConnected = useBackupFolderStore((s) => s.isConnected)
  const folderName = useBackupFolderStore((s) => s.folderName)
  return (
    <div className={styles.section}>
      <div className={styles.about}>
        TODO2 — a local-first todo app<br />
        Data stored locally in your browser (IndexedDB)<br />
        {isConnected && folderName ? (<>Auto-backing up daily to {folderName}<br /></>) : null}
        No account, no server, fully offline
      </div>
    </div>
  )
}
