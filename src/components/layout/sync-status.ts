import { useShallow } from 'zustand/react/shallow'
import { useBackupFolderStore } from '../../services/backup-folder-store'
import { buildJsonExport, exportFileTimestamp, recordJsonBackupSaved } from '../../services/data-files'
import { saveTextFile } from '../../services/save-file'
import { useBackupStatusStore } from '../../stores/backup-status-store'
import { useFileOpsStore } from '../../stores/file-ops-store'
import { usePurgeNoticeStore } from '../../stores/purge-notice-store'
import { useSettingsStore } from '../../stores/settings-store'
import { useTodoStore } from '../../stores/todo-store'
import { isExportStale } from '../../utils/backup-freshness'
import { backupIntervalMs } from '../../utils/backup-folder-settings'

/** What the storage status says: on the Settings gear (desktop) and the phone's status button. */
type StorageStatusKind =
  | 'local'
  | 'folder'
  | 'backup-due'
  | 'backup'
  | 'error'
  | 'purge'

export interface StorageStatusInput {
  folderConnected: boolean
  folderName: string | null
  needsPermission: boolean
  folderError: string | null
  snapshotWarning: string | null
  backupDue: boolean
  purgeCount: number
  retentionDays: number | null
}

/** One active warning or notice; ordered most urgent first. */
export type SyncWarning =
  | { kind: 'error'; error: string; folderName: string | null }
  | { kind: 'backup'; message: string }
  | { kind: 'backup-due'; needsPermission: boolean; folderName: string | null }
  | { kind: 'purge'; count: number; retentionDays: number }

interface StorageStatusState {
  kind: StorageStatusKind
  /** The status in a few words (`Backup due`, `17 old completed`; `Local only` while all is well). */
  text: string
  folderName: string | null
  /** Total number of active warnings/notices. */
  warningCount: number
}

/** Active warnings and notices, sorted most urgent first. */
export function syncWarnings(s: StorageStatusInput): SyncWarning[] {
  const warnings: SyncWarning[] = []
  if (s.folderError != null) {
    warnings.push({ kind: 'error', error: s.folderError, folderName: s.folderName })
  }
  if (s.snapshotWarning) {
    warnings.push({ kind: 'backup', message: s.snapshotWarning })
  }
  if (s.needsPermission || s.backupDue) {
    warnings.push({ kind: 'backup-due', needsPermission: s.needsPermission, folderName: s.folderName })
  }
  if (s.purgeCount > 0 && s.retentionDays != null) {
    warnings.push({ kind: 'purge', count: s.purgeCount, retentionDays: s.retentionDays })
  }
  return warnings
}

/** The status's kind, words and warning count, from the current inputs. */
export function storageStatusState(s: StorageStatusInput): StorageStatusState {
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

/** The status as an accessible name: the phone's status button's, and the marked gear's after `Settings`. */
export function storageStatusLabel(state: StorageStatusState): string {
  const base = `Storage: ${state.text}`
  return state.warningCount > 1 ? `${base}, ${state.warningCount} warnings` : base
}

/** The marked gear's tooltip: the most urgent warning's words, then how many there are when more than one. */
export function storageStatusWords(state: StorageStatusState): string {
  return state.warningCount > 1 ? `${state.text} · ${state.warningCount} warnings` : state.text
}

/** The tone of a status or a warning kind: red, amber, the quiet notice, or none while all is well. */
export function warningTone(kind: StorageStatusKind): 'danger' | 'warning' | 'notice' | null {
  switch (kind) {
    case 'error':
      return 'danger'
    case 'backup':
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
        why: w.folderName ? `The last backup to “${w.folderName}” didn’t finish.` : 'The last folder backup didn’t finish.',
        flag: w.error,
      }
    case 'backup':
      return {
        title: 'Backup warning',
        why: w.message,
        body: w.message.startsWith('Backup snapshot ')
          ? 'It was saved anyway.'
          : 'Free up storage or delete old backups.',
      }
    case 'backup-due':
      if (w.needsPermission) {
        return {
          title: 'Backup folder needs access',
          why: `Needs permission to write to “${w.folderName ?? 'your folder'}”.`,
        }
      }
      return {
        title: 'Time for a backup',
        why: 'Changes since your last backup.',
      }
    case 'purge':
      return {
        title: 'Old completed tasks',
        why: `${w.count} completed task${w.count === 1 ? ' is' : 's are'} older than ${w.retentionDays} days.`,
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

/** The status and the active warnings, most urgent first, for the gear and the phone's status button. */
export function useStorageStatus(): { state: StorageStatusState; warnings: SyncWarning[] } {
  const folder = useBackupFolderStore(useShallow((s) => ({
    isConnected: s.isConnected,
    folderName: s.folderName,
    needsPermission: s.needsPermission,
    error: s.error,
    dismissedError: s.dismissedError,
  })))
  const freshness = useBackupStatusStore(useShallow((s) => ({
    lastExportedAt: s.lastExportedAt,
    lastMutationAt: s.lastMutationAt,
    unbackedSince: s.unbackedSince,
    dismissedEmptyAt: s.dismissedEmptyAt,
    reminderSnoozedUntil: s.reminderSnoozedUntil,
  })))
  const todoCount = useTodoStore((s) => s.todos.length)
  const snapshotWarning = useFileOpsStore((s) => s.snapshotWarning)
  const purgeCount = usePurgeNoticeStore((s) => s.count)
  const retentionDays = useSettingsStore((s) => s.completedRetentionDays)
  // With "Back up automatically" off, a folder waiting for access is no warning: Back up now asks when clicked.
  const folderAuto = useSettingsStore((s) => s.backupFolderAuto)
  const needsPermission = folder.needsPermission && folderAuto

  const folderError = folder.error && folder.error !== folder.dismissedError ? folder.error : null
  // "Back up every": with the folder backing up on its own this rarely shows; manual, or with no folder, it is the reminder.
  const backupInterval = useSettingsStore((s) => s.backupInterval)
  const backupDue = !needsPermission && todoCount > 0 && isExportStale(freshness, true, new Date(), backupIntervalMs(backupInterval))

  const input: StorageStatusInput = {
    folderConnected: folder.isConnected,
    folderName: folder.folderName,
    needsPermission,
    folderError,
    snapshotWarning,
    backupDue,
    purgeCount,
    retentionDays,
  }
  return {
    state: storageStatusState(input),
    warnings: syncWarnings(input),
  }
}
