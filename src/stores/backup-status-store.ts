import { create } from 'zustand'
import { backupRepository } from '../data/backup-repository'
import { backupScheduler } from '../data/backup-scheduler'
import { onLocalDataMutated } from '../data/database'
import {
  dismissEmptyBrowserBanner,
  readBackupFreshness,
  recordBackupExport,
  recordLocalMutation,
  setLegacySyncNotice,
  snoozeBackupReminder,
  type BackupFreshnessState,
} from '../utils/backup-freshness'

interface BackupStatusState extends BackupFreshnessState {
  storagePersisted: boolean | null
  lastAutoBackupAt: string | null
  refreshFromStorage: () => void
  markExported: (now?: Date) => void
  markMutated: (now?: Date) => void
  dismissEmptyBanner: (now?: Date) => void
  snoozeReminder: (days?: number, now?: Date) => void
  setLegacySyncNotice: (fileName: string | null) => void
  setStoragePersisted: (persisted: boolean) => void
  setLastAutoBackupAt: (at: Date | null) => void
  loadLastAutoBackupAt: () => Promise<void>
}

export const useBackupStatusStore = create<BackupStatusState>((set) => ({
  lastExportedAt: null,
  lastMutationAt: null,
  unbackedSince: null,
  dismissedEmptyAt: null,
  reminderSnoozedUntil: null,
  legacySyncFileName: null,
  storagePersisted: null,
  lastAutoBackupAt: null,

  refreshFromStorage: () => {
    set(readBackupFreshness())
  },

  markExported: (now) => {
    const next = recordBackupExport(now)
    set({
      lastExportedAt: next.lastExportedAt,
      unbackedSince: next.unbackedSince,
      reminderSnoozedUntil: next.reminderSnoozedUntil,
    })
  },

  markMutated: (now) => {
    const updated = recordLocalMutation(now)
    if (updated) set({ lastMutationAt: updated.lastMutationAt, unbackedSince: updated.unbackedSince })
  },

  dismissEmptyBanner: (now) => {
    const next = dismissEmptyBrowserBanner(now)
    set({ dismissedEmptyAt: next.dismissedEmptyAt })
  },

  snoozeReminder: (days, now) => {
    const next = snoozeBackupReminder(days, now)
    set({ reminderSnoozedUntil: next.reminderSnoozedUntil })
  },

  setLegacySyncNotice: (fileName) => {
    const next = setLegacySyncNotice(fileName)
    set({ legacySyncFileName: next.legacySyncFileName })
  },

  setStoragePersisted: (persisted) => {
    set({ storagePersisted: persisted })
  },

  setLastAutoBackupAt: (at) => {
    set({ lastAutoBackupAt: at ? at.toISOString() : null })
  },

  loadLastAutoBackupAt: async () => {
    const newest = await backupRepository.newestSnapshotAt('auto')
    set({ lastAutoBackupAt: newest ? newest.toISOString() : null })
  },
}))

onLocalDataMutated(() => {
  useBackupStatusStore.getState().markMutated()
})

backupScheduler.onAutoBackup((at) => {
  useBackupStatusStore.getState().setLastAutoBackupAt(at)
})
