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
  needsPermission: false,
  folderError: null,
  lastFolderBackupAt: null,
  snapshotWarning: null,
  backupDue: false,
  purgeCount: 0,
  retentionDays: 30,
}

const ON: Record<'error' | 'backup' | 'backup-due' | 'purge', Partial<StoragePillInput>> = {
  error: { folderConnected: true, folderName: 'Backups', folderError: 'disk full' },
  backup: { snapshotWarning: 'No backup was taken before importing the file — the backup could not be saved.' },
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

  it('orders warnings by severity: error > backup > backup-due > purge', () => {
    const order = ['error', 'backup', 'backup-due', 'purge'] as const
    expect(syncWarnings({
      ...base,
      ...ON.error,
      ...ON.backup,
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
    expect(warningTone('backup-due')).toBe('warning')
    expect(warningTone('purge')).toBe('notice')
    expect(warningTone('local')).toBeNull()
    expect(warningTone('folder')).toBeNull()

    expect(syncWarningCopy({ kind: 'error', error: 'disk full', folderName: 'Backups' }).why)
      .toBe('The last backup to “Backups” did not complete.')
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
    useBackupStatusStore.setState({ storagePersisted: true, lastExportedAt: null })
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
    expect(pill).toHaveAttribute('data-tooltip', 'Folder backup · Automatic · every 1 day')

    fireEvent.click(pill)
    const popover = screen.getByTestId('storage-popover')
    expect(popover).toHaveTextContent('Folder backup · Automatic · every 1 day')
    // Only the backup the user runs: the browser's own snapshots aren't listed.
    expect(popover).not.toHaveTextContent(/in browser/i)
    fireEvent.click(within(popover).getByRole('button', { name: 'Back up now' }))
    expect(backupNow).toHaveBeenCalledTimes(1)
  })

  it('the folder title lists the mode and Back up every', () => {
    useBackupFolderStore.setState({ isSupported: true, isConnected: true, folderName: 'Backups', needsPermission: false, lastBackupAt: new Date().toISOString() })
    useSettingsStore.setState({ backupFolderAuto: false, backupInterval: { count: 6, unit: 'h' } })
    render(<StoragePill />)
    expect(screen.getByTestId('storage-pill')).toHaveAttribute('data-tooltip', 'Folder backup · Manual · every 6 hours')
  })

  it('Backup due follows Back up every; Remind me later snoozes it for one interval', () => {
    useTodoStore.setState({ todos: [makeTodo({ id: 1, title: 'Work' })] })
    const fiveHoursAgo = new Date(Date.now() - 5 * 3_600_000).toISOString()
    useBackupStatusStore.setState({ lastMutationAt: fiveHoursAgo, unbackedSince: fiveHoursAgo, lastExportedAt: null })

    // The default, 1 day: five hours of unbacked changes is not due yet.
    render(<StoragePill />)
    const pill = screen.getByTestId('storage-pill')
    expect(pill).toHaveAttribute('data-state', 'local')

    // Every 6 hours… still not; every 4 hours, due.
    act(() => { useSettingsStore.setState({ backupInterval: { count: 6, unit: 'h' } }) })
    expect(pill).toHaveAttribute('data-state', 'local')
    act(() => { useSettingsStore.setState({ backupInterval: { count: 4, unit: 'h' } }) })
    expect(pill).toHaveAttribute('data-state', 'backup-due')
    expect(pill).toHaveTextContent('Backup due')

    fireEvent.click(pill)
    const dueSection = screen.getByTestId('storage-popover').querySelector('[data-warning="backup-due"]')!
    fireEvent.click(within(dueSection as HTMLElement).getByRole('button', { name: 'Remind me later' }))
    expect(screen.queryByTestId('storage-popover')).toBeNull()
    expect(pill).toHaveAttribute('data-state', 'local')
    const snoozedFor = Date.parse(useBackupStatusStore.getState().reminderSnoozedUntil ?? '') - Date.now()
    expect(snoozedFor).toBeGreaterThan(3.9 * 3_600_000)
    expect(snoozedFor).toBeLessThanOrEqual(4 * 3_600_000)

    act(() => { useBackupStatusStore.getState().markExported() })
    expect(pill).toHaveAttribute('data-state', 'local')
  })
})
