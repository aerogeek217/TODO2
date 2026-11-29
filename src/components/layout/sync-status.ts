import { useShallow } from 'zustand/react/shallow'
import { useBackupFolderStore } from '../../services/backup-folder-store'
import { buildJsonExport, exportFileTimestamp, recordJsonBackupSaved } from '../../services/data-files'
import { saveTextFile } from '../../services/save-file'
import { useBackupStatusStore } from '../../stores/backup-status-store'
import { useFileOpsStore } from '../../stores/file-ops-store'
import { usePurgeNoticeStore } from '../../stores/purge-notice-store'
import { useSettingsStore } from '../../stores/settings-store'
import { useTodoStore } from '../../stores/todo-store'
import { EXPORT_STALE_DAYS, isExportStale } from '../../utils/backup-freshness'

/** What the storage pill in the top bar (and mobile status button) shows. */
type StoragePillKind =
  | 'local'
  | 'folder'
  | 'backup-due'
  | 'legacy-sync'
  | 'backup'
  | 'error'
  | 'purge'

export interface StoragePillInput {
  folderConnected: boolean
  folderName: string | null
  folderSupported: boolean
  needsPermission: boolean
  folderError: string | null
  lastFolderBackupAt: string | null
  snapshotWarning: string | null
  legacySyncFileName: string | null
  backupDue: boolean
  purgeCount: number
  retentionDays: number | null
}

/** One active warning or notice; ordered most urgent first. */
export type SyncWarning =
  | { kind: 'error'; error: string; folderName: string | null }
  | { kind: 'backup'; message: string }
  | { kind: 'legacy-sync'; fileName: string; canPickFolder: boolean }
  | { kind: 'backup-due'; needsPermission: boolean; folderName: string | null }
  | { kind: 'purge'; count: number; retentionDays: number }

interface StoragePillState {
  kind: StoragePillKind
  /** Short pill label, tooltip text when healthy. */
  text: string
  folderName: string | null
  /** Total number of active warnings/notices. */
  warningCount: number
}

/** Active warnings and notices, sorted most urgent first. */
export function syncWarnings(s: StoragePillInput): SyncWarning[] {
  const warnings: SyncWarning[] = []
  if (s.folderError != null) {
    warnings.push({ kind: 'error', error: s.folderError, folderName: s.folderName })
  }
  if (s.snapshotWarning) {
    warnings.push({ kind: 'backup', message: s.snapshotWarning })
  }
  if (s.legacySyncFileName) {
    warnings.push({ kind: 'legacy-sync', fileName: s.legacySyncFileName, canPickFolder: s.folderSupported })
  }
  if (s.needsPermission || s.backupDue) {
    warnings.push({ kind: 'backup-due', needsPermission: s.needsPermission, folderName: s.folderName })
  }
  if (s.purgeCount > 0 && s.retentionDays != null) {
    warnings.push({ kind: 'purge', count: s.purgeCount, retentionDays: s.retentionDays })
  }
  return warnings
}

/** Pill kind, label text, and warning count derived from current status inputs. */
export function storagePillState(s: StoragePillInput): StoragePillState {
  const warnings = syncWarnings(s)
  const first = warnings[0]
  if (first) {
    let text: string
    switch (first.kind) {
      case 'error':
        text = 'Backup error'
        break
      case 'backup':
        text = 'Backup warning'
        break
      case 'legacy-sync':
        text = 'Sync replaced'
        break
      case 'backup-due':
        text = first.needsPermission ? 'Folder access needed' : 'Backup due'
        break
      case 'purge':
        text = `${first.count} old completed`
        break
    }
    return { kind: first.kind, text, folderName: s.folderName, warningCount: warnings.length }
  }
  if (s.folderConnected) {
    return { kind: 'folder', text: 'Folder backup', folderName: s.folderName, warningCount: 0 }
  }
  return { kind: 'local', text: 'Local only', folderName: null, warningCount: 0 }
}

/** Accessible name for the pill / mobile status button. */
export function storagePillLabel(state: StoragePillState): string {
  const base = `Storage: ${state.text}`
  return state.warningCount > 1 ? `${base}, ${state.warningCount} warnings` : base
}

/** Visual severity tone of a pill state or warning kind. */
export function warningTone(kind: StoragePillKind): 'danger' | 'warning' | 'notice' | null {
  switch (kind) {
    case 'error':
      return 'danger'
    case 'backup':
    case 'legacy-sync':
    case 'backup-due':
      return 'warning'
    case 'purge':
      return 'notice'
    case 'local':
    case 'folder':
      return null
  }
}

interface SyncWarningCopy {
  title: string
  why: string
  flag?: string
  body?: string
}

/** User-facing title, explanation, and detail for each warning/notice kind. */
export function syncWarningCopy(w: SyncWarning): SyncWarningCopy {
  switch (w.kind) {
    case 'error':
      return {
        title: 'Folder backup failed',
        why: w.folderName
          ? `Today’s backup to “${w.folderName}” did not complete.`
          : 'Today’s backup to the selected folder did not complete.',
        flag: w.error,
        body: 'Your tasks are safe in this browser. Try backing up again or pick another folder in Settings.',
      }
    case 'backup':
      return {
        title: 'Backup warning',
        why: w.message,
        body: w.message.startsWith('Backup snapshot ')
          ? 'It was saved anyway — a partly restorable backup beats none.'
          : 'Free up browser storage so the next one works, or delete old backups.',
      }
    case 'legacy-sync':
      return {
        title: 'File sync is off',
        why: `TODO2 no longer reads or writes “${w.fileName}”. The file keeps what this browser last saved to it.`,
        body: w.canPickFolder
          ? 'Changed tasks on another computer since? Import that file first (Import / Export → Import JSON backup); it replaces this browser’s data. For a copy off this browser, set up a daily backup folder or export a JSON backup.'
          : 'Changed tasks on another computer since? Import that file first (Import / Export → Import JSON backup); it replaces this browser’s data. For a copy off this browser, export a JSON backup.',
      }
    case 'backup-due':
      if (w.needsPermission) {
        return {
          title: 'Backup folder needs access',
          why: `This browser needs permission to write daily backups to “${w.folderName ?? 'your folder'}”.`,
          body: 'Grant write access to resume automatic one-way daily JSON backups.',
        }
      }
      return {
        title: 'Time for a backup',
        why: 'You have recent changes in this browser that haven’t been backed up off-browser.',
        body: 'Export a JSON backup (or back up to your folder) so clearing browser site data cannot lose your work.',
      }
    case 'purge':
      return {
        title: 'Old completed tasks',
        why: `${w.count} completed task${w.count === 1 ? ' is' : 's are'} older than ${w.retentionDays} days.`,
        body: 'Nothing has been deleted yet. Review lets you export them to an archive file or delete them now.',
      }
  }
}

/**
 * A one-click full JSON export outside Settings; it counts as a backup as
 * `recordJsonBackupSaved` says (`onPhone`: a download asks whether it was kept).
 */
export async function exportJsonBackupNow(onPhone = false): Promise<boolean> {
  const now = new Date()
  const json = await buildJsonExport(now)
  const fileName = `todo2-backup-${exportFileTimestamp(now)}.json`
  const saved = await saveTextFile({
    text: json,
    suggestedName: fileName,
    description: 'JSON',
    mimeType: 'application/json',
    extension: '.json',
  })
  if (saved === 'cancelled') return false
  return recordJsonBackupSaved(saved, fileName, now, onPhone)
}

/** Hook returning the derived pill state and ordered active warnings for status surfaces. */
export function useStorageStatus(): { state: StoragePillState; warnings: SyncWarning[] } {
  const folder = useBackupFolderStore(useShallow((s) => ({
    isConnected: s.isConnected,
    folderName: s.folderName,
    isSupported: s.isSupported,
    needsPermission: s.needsPermission,
    lastBackupAt: s.lastBackupAt,
    error: s.error,
    dismissedError: s.dismissedError,
  })))
  const freshness = useBackupStatusStore(useShallow((s) => ({
    lastExportedAt: s.lastExportedAt,
    lastMutationAt: s.lastMutationAt,
    unbackedSince: s.unbackedSince,
    dismissedEmptyAt: s.dismissedEmptyAt,
    reminderSnoozedUntil: s.reminderSnoozedUntil,
    legacySyncFileName: s.legacySyncFileName,
  })))
  const todoCount = useTodoStore((s) => s.todos.length)
  const snapshotWarning = useFileOpsStore((s) => s.snapshotWarning)
  const purgeCount = usePurgeNoticeStore((s) => s.count)
  const retentionDays = useSettingsStore((s) => s.completedRetentionDays)
  // With "Back up automatically" off, a folder waiting for access is no warning: Back up now asks when clicked.
  const folderAuto = useSettingsStore((s) => s.backupFolderAuto)
  const needsPermission = folder.needsPermission && folderAuto

  const folderError = folder.error && folder.error !== folder.dismissedError ? folder.error : null
  const backupDue = !needsPermission && todoCount > 0 && isExportStale(freshness, true, new Date(), EXPORT_STALE_DAYS)

  const input: StoragePillInput = {
    folderConnected: folder.isConnected,
    folderName: folder.folderName,
    folderSupported: folder.isSupported,
    needsPermission,
    folderError,
    lastFolderBackupAt: folder.lastBackupAt,
    snapshotWarning,
    legacySyncFileName: freshness.legacySyncFileName,
    backupDue,
    purgeCount,
    retentionDays,
  }
  return {
    state: storagePillState(input),
    warnings: syncWarnings(input),
  }
}
