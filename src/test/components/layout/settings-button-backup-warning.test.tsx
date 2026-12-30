import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react'
import { SettingsButton } from '../../../components/layout/SettingsButton'
import { useFileOpsStore } from '../../../stores/file-ops-store'
import { useBackupFolderStore } from '../../../services/backup-folder-store'
import { useBackupStatusStore } from '../../../stores/backup-status-store'
import { backupRepository } from '../../../data/backup-repository'
import { db } from '../../../data/database'
import { makeTodo, resetDb } from '../../helpers'

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  useFileOpsStore.setState({ snapshotWarning: null })
  useBackupStatusStore.setState(useBackupStatusStore.getInitialState(), true)
  useBackupFolderStore.setState({ error: null, needsPermission: false, isConnected: true, folderName: 'TODO2 Backups' })
})

afterEach(cleanup)

describe('the Settings gear — backup snapshot self-check warning', () => {
  it('a snapshot that would not restore marks the gear with Backup warning, until dismissed', async () => {
    await db.todos.add(makeTodo({ id: 1, title: '' }))

    render(<SettingsButton />)
    expect(screen.getByTestId('settings-button')).toHaveAttribute('data-state', 'folder')
    expect(screen.queryByTestId('settings-mark')).toBeNull()
    await act(async () => {
      await backupRepository.createSnapshot('auto')
    })

    const gear = screen.getByRole('button', { name: 'Settings, Storage: Backup warning' })
    expect(gear).toHaveAttribute('data-state', 'backup')
    expect(screen.getByTestId('settings-mark')).toHaveAttribute('data-tone', 'warning')
    // Announced once, politely.
    expect(screen.getByTestId('sync-announcer')).toHaveTextContent(/^Backup warning: Backup snapshot \(auto\) would not restore/)
    fireEvent.click(gear)
    const popover = screen.getByRole('dialog', { name: 'Backup warning' })
    expect(popover).toHaveTextContent('Backup snapshot (auto) would not restore')
    expect(popover).toHaveTextContent('bad field "title"')
    expect(popover).toHaveTextContent('It was saved anyway.')

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(useFileOpsStore.getState().snapshotWarning).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByTestId('settings-button')).toHaveAttribute('data-state', 'folder')
    expect(screen.queryByTestId('settings-mark')).toBeNull()
  })
})
