import { create } from 'zustand'
import { backupFolderService, type BackupFolderStatus } from './backup-folder'

interface BackupFolderStoreState extends BackupFolderStatus {
  dismissedError: string | null
  initialize: () => Promise<void>
  chooseFolder: () => Promise<boolean>
  backupNow: () => Promise<boolean>
  disconnect: () => Promise<void>
  dismissError: () => void
}

export const useBackupFolderStore = create<BackupFolderStoreState>((set) => ({
  ...backupFolderService.status,
  dismissedError: null,

  initialize: () => backupFolderService.initialize(),
  chooseFolder: () => backupFolderService.chooseFolder(),
  backupNow: () => backupFolderService.backupNow(),
  disconnect: () => backupFolderService.disconnect(),
  dismissError: () => set((s) => ({ dismissedError: s.error })),
}))

backupFolderService.onStatusChange((status) => {
  useBackupFolderStore.setState((prev) => ({
    ...status,
    dismissedError: status.error === prev.dismissedError ? prev.dismissedError : null,
  }))
})
