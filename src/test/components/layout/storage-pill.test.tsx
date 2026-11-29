import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StoragePill } from '../../../components/layout/StoragePill'
import {
  storagePillLabel,
  storagePillState,
  syncWarningCopy,
  syncWarnings,
  warningTone,
  type StoragePillInput,
} from '../../../components/layout/sync-status'
import { useBackupFolderStore } from '../../../services/backup-folder-store'
import { useBackupStatusStore } from '../../../stores/backup-status-store'
import { useFileOpsStore } from '../../../stores/file-ops-store'
import { usePurgeNoticeStore } from '../../../stores/purge-notice-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { useTodoStore } from '../../../stores/todo-store'
import { useUIStore } from '../../../stores/ui-store'
import { makeTodo } from '../../helpers'

const base: StoragePillInput = {
  folderConnected: false,
  folderName: null,
  folderSupported: true,
  needsPermission: false,
  folderError: null,
  lastFolderBackupAt: null,
  snapshotWarning: null,
  legacySyncFileName: null,
  backupDue: false,
  purgeCount: 0,
  retentionDays: 30,
}

const ON: Record<'error' | 'backup' | 'legacy-sync' | 'backup-due' | 'purge', Partial<StoragePillInput>> = {
  error: { folderConnected: true, folderName: 'Backups', folderError: 'disk full' },
  backup: { snapshotWarning: 'No backup was taken before importing the file — the backup could not be saved.' },
  'legacy-sync': { legacySyncFileName: 'todo2.json' },
  'backup-due': { backupDue: true },
  purge: { purgeCount: 17, retentionDays: 30 },
}

describe('storagePillState & syncWarnings', () => {
  it('returns local or folder when healthy', () => {
    expect(storagePillState(base)).toEqual({ kind: 'local', text: 'Local only', folderName: null, warningCount: 0 })
    expect(storagePillState({ ...base, folderConnected: true, folderName: 'iCloud Backups' })).toEqual({
      kind: 'folder',
      text: 'Folder backup',
      folderName: 'iCloud Backups',
      warningCount: 0,
    })
  })

  it('orders warnings by severity: error > backup > legacy-sync > backup-due > purge', () => {
    const order = ['error', 'backup', 'legacy-sync', 'backup-due', 'purge'] as const
    expect(syncWarnings({
      ...base,
      ...ON.error,
      ...ON.backup,
      ...ON['legacy-sync'],
      ...ON['backup-due'],
      ...ON.purge,
    }).map((w) => w.kind)).toEqual([...order])

    for (const [i, a] of order.entries()) {
      for (const b of order.slice(i + 1)) {
        const state = storagePillState({ ...base, ...ON[a], ...ON[b] })
        expect(state).toMatchObject({ kind: a, warningCount: 2 })
      }
    }
  })

  it('uses distinct accessible names and visual tones per state', () => {
    expect(storagePillLabel(storagePillState(base))).toBe('Storage: Local only')
    expect(storagePillLabel(storagePillState({ ...base, ...ON.error, ...ON.backup }))).toBe('Storage: Backup error, 2 warnings')
    expect(warningTone('error')).toBe('danger')
    expect(warningTone('backup')).toBe('warning')
    expect(warningTone('legacy-sync')).toBe('warning')
    expect(warningTone('backup-due')).toBe('warning')
    expect(warningTone('purge')).toBe('notice')
    expect(warningTone('local')).toBeNull()
    expect(warningTone('folder')).toBeNull()

    const legacyCopy = syncWarningCopy({ kind: 'legacy-sync', fileName: 'sync.json', canPickFolder: true })
    expect(legacyCopy.why).toContain('sync.json')
    expect(legacyCopy.body).toContain('Import that file first')
    expect(legacyCopy.body).toContain('backup folder')
    const noFolderCopy = syncWarningCopy({ kind: 'legacy-sync', fileName: 'sync.json', canPickFolder: false })
    expect(noFolderCopy.body).toContain('Import that file first')
    expect(noFolderCopy.body).not.toContain('backup folder')
    const purgeCopy = syncWarningCopy({ kind: 'purge', count: 1, retentionDays: 30 })
    expect(purgeCopy.why).toBe('1 completed task is older than 30 days.')
  })
})

describe('StoragePill component', () => {
  beforeEach(() => {
    localStorage.clear()
    useBackupFolderStore.setState(useBackupFolderStore.getInitialState(), true)
    useBackupStatusStore.setState(useBackupStatusStore.getInitialState(), true)
    useFileOpsStore.setState(useFileOpsStore.getInitialState(), true)
    usePurgeNoticeStore.setState(usePurgeNoticeStore.getInitialState(), true)
    useSettingsStore.setState({ completedRetentionDays: 30 })
    useTodoStore.setState(useTodoStore.getInitialState(), true)
    useUIStore.setState(useUIStore.getInitialState(), true)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('healthy local popover displays storage details, export action, and settings link', () => {
    useBackupStatusStore.setState({ storagePersisted: true, lastExportedAt: null, lastAutoBackupAt: null })
    useBackupFolderStore.setState({ isSupported: true, isConnected: false })
    render(<StoragePill />)

    const pill = screen.getByTestId('storage-pill')
    expect(pill).toHaveAttribute('data-state', 'local')
    fireEvent.click(pill)

    const popover = screen.getByTestId('storage-popover')
    expect(popover).toHaveTextContent('Stored in this browser')
    expect(popover).toHaveTextContent('No exported backup yet.')
    expect(popover).toHaveTextContent('Persistent storage')
    expect(within(popover).getByRole('button', { name: 'Export JSON backup' })).toBeInTheDocument()

    fireEvent.click(within(popover).getByRole('button', { name: 'Backup & storage settings…' }))
    expect(useUIStore.getState().settingsOpen).toBe(true)
    expect(useUIStore.getState().settingsPart).toBe('backup-folder')
  })

  it('healthy folder popover runs Back up now', () => {
    const backupNow = vi.fn().mockResolvedValue(true)
    useBackupFolderStore.setState({
      isSupported: true,
      isConnected: true,
      folderName: 'Cloud Backups',
      needsPermission: false,
      lastBackupAt: new Date().toISOString(),
      backupNow,
    })
    render(<StoragePill />)
    const pill = screen.getByTestId('storage-pill')
    expect(pill).toHaveAttribute('data-state', 'folder')
    expect(pill).toHaveAttribute('data-tooltip', 'Backing up to Cloud Backups')

    fireEvent.click(pill)
    const popover = screen.getByTestId('storage-popover')
    expect(popover).toHaveTextContent('Backing up to Cloud Backups')
    fireEvent.click(within(popover).getByRole('button', { name: 'Back up now' }))
    expect(backupNow).toHaveBeenCalledTimes(1)
  })

  it('legacy-sync notice can be dismissed; backup-due can be snoozed via Remind me later', () => {
    useTodoStore.setState({ todos: [makeTodo({ id: 1, title: 'Work' })] })
    const oldMutation = new Date(Date.now() - 2 * 86_400_000).toISOString()
    useBackupStatusStore.setState({
      legacySyncFileName: 'old-todo2.json',
      lastMutationAt: oldMutation,
      unbackedSince: oldMutation,
      lastExportedAt: null,
    })

    render(<StoragePill />)
    const pill = screen.getByTestId('storage-pill')
    expect(pill).toHaveAttribute('data-state', 'legacy-sync')
    expect(pill).toHaveTextContent('Sync replaced2')

    fireEvent.click(pill)
    const popover = screen.getByTestId('storage-popover')
    const legacySection = popover.querySelector('[data-warning="legacy-sync"]')!
    expect(legacySection).toHaveTextContent('old-todo2.json')
    fireEvent.click(within(legacySection as HTMLElement).getByRole('button', { name: 'Dismiss' }))
    expect(useBackupStatusStore.getState().legacySyncFileName).toBeNull()

    expect(pill).toHaveAttribute('data-state', 'backup-due')
    const dueSection = screen.getByTestId('storage-popover').querySelector('[data-warning="backup-due"]')!
    fireEvent.click(within(dueSection as HTMLElement).getByRole('button', { name: 'Remind me later' }))
    expect(screen.queryByTestId('storage-popover')).toBeNull()
    expect(pill).toHaveAttribute('data-state', 'local')

    act(() => { useBackupStatusStore.getState().markExported() })
    expect(pill).toHaveAttribute('data-state', 'local')
  })
})
