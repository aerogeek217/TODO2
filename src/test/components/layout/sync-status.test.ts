import { describe, expect, it } from 'vitest'
import {
  storageStatusLabel,
  storageStatusState,
  storageStatusWords,
  syncWarningCopy,
  syncWarnings,
  warningTone,
  type StorageStatusInput,
} from '../../../components/layout/sync-status'

const base: StorageStatusInput = {
  folderConnected: false,
  folderName: null,
  needsPermission: false,
  folderError: null,
  snapshotWarning: null,
  backupDue: false,
  purgeCount: 0,
  retentionDays: 30,
}

const ON: Record<'error' | 'backup' | 'backup-due' | 'purge', Partial<StorageStatusInput>> = {
  error: { folderConnected: true, folderName: 'Backups', folderError: 'disk full' },
  backup: { snapshotWarning: 'No backup was taken before importing the file — the backup could not be saved.' },
  'backup-due': { backupDue: true },
  purge: { purgeCount: 17, retentionDays: 30 },
}

describe('storageStatusState & syncWarnings', () => {
  it('returns local or folder when healthy', () => {
    expect(storageStatusState(base)).toEqual({ kind: 'local', text: 'Local only', folderName: null, warningCount: 0 })
    expect(storageStatusState({ ...base, folderConnected: true, folderName: 'iCloud Backups' })).toEqual({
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
        const state = storageStatusState({ ...base, ...ON[a], ...ON[b] })
        expect(state).toMatchObject({ kind: a, warningCount: 2 })
      }
    }
  })

  it('uses distinct accessible names and visual tones per state', () => {
    expect(storageStatusLabel(storageStatusState(base))).toBe('Storage: Local only')
    expect(storageStatusLabel(storageStatusState({ ...base, ...ON.error, ...ON.backup }))).toBe('Storage: Backup error, 2 warnings')
    expect(warningTone('error')).toBe('danger')
    expect(warningTone('backup')).toBe('warning')
    expect(warningTone('backup-due')).toBe('warning')
    expect(warningTone('purge')).toBe('notice')
    expect(warningTone('local')).toBeNull()
    expect(warningTone('folder')).toBeNull()

    expect(syncWarningCopy({ kind: 'error', error: 'disk full', folderName: 'Backups' }).why)
      .toBe('The last backup to “Backups” didn’t finish.')
    const purgeCopy = syncWarningCopy({ kind: 'purge', count: 1, retentionDays: 30 })
    expect(purgeCopy.why).toBe('1 completed task is older than 30 days.')
  })

  it('the marked gear’s tooltip: the most urgent warning’s words, and their number when more than one', () => {
    expect(storageStatusWords(storageStatusState({ ...base, ...ON['backup-due'] }))).toBe('Backup due')
    expect(storageStatusWords(storageStatusState({ ...base, ...ON.purge }))).toBe('17 old completed')
    expect(storageStatusWords(storageStatusState({ ...base, needsPermission: true, folderName: 'Backups' }))).toBe('Folder access needed')
    expect(storageStatusWords(storageStatusState({ ...base, ...ON.error, ...ON['backup-due'], ...ON.purge }))).toBe('Backup error · 3 warnings')
  })
})
