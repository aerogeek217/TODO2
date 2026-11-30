import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, act, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { SyncStatusButton } from '../../../components/layout/SyncStatusButton'
import { useBackupFolderStore } from '../../../services/backup-folder-store'
import { useBackupStatusStore } from '../../../stores/backup-status-store'
import { useFileOpsStore } from '../../../stores/file-ops-store'
import { usePurgeNoticeStore } from '../../../stores/purge-notice-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { useTodoStore } from '../../../stores/todo-store'
import { makeTodo } from '../../helpers'

function Where() {
  const location = useLocation()
  return <output data-testid="where">{`${location.pathname} ${JSON.stringify(location.state)}`}</output>
}

function renderButton() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <SyncStatusButton />
      <Routes><Route path="*" element={<Where />} /></Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  localStorage.clear()
  useBackupFolderStore.setState(useBackupFolderStore.getInitialState(), true)
  useBackupStatusStore.setState(useBackupStatusStore.getInitialState(), true)
  useFileOpsStore.setState(useFileOpsStore.getInitialState(), true)
  useTodoStore.setState(useTodoStore.getInitialState(), true)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('SyncStatusButton (phone top bar)', () => {
  it('hidden while there is nothing to say (Local only, Folder backup)', () => {
    renderButton()
    expect(screen.queryByTestId('sync-status-button')).toBeNull()
    act(() => useBackupFolderStore.setState({ isConnected: true, folderName: 'Backups' }))
    expect(screen.queryByTestId('sync-status-button')).toBeNull()
  })

  it('announces the first warning that appears (its live region stays mounted)', () => {
    renderButton()
    expect(screen.getByTestId('sync-announcer')).toHaveTextContent('')
    act(() => useBackupFolderStore.setState({ isConnected: true, folderName: 'Backups', error: 'Failed to write backup' }))
    expect(screen.getByTestId('sync-announcer')).toHaveTextContent('Folder backup failed: The last backup')
  })

  it('a warning shows it, coloured by state, with a count from two; tap opens the bottom sheet with sections', () => {
    const staleMutation = new Date(Date.now() - 2 * 86_400_000).toISOString()
    useTodoStore.setState({ todos: [makeTodo({ id: 1, title: 'Task' })] })
    useBackupStatusStore.setState({ lastMutationAt: staleMutation, unbackedSince: staleMutation, lastExportedAt: null })
    useFileOpsStore.setState({ snapshotWarning: 'No backup was taken before importing the file — the backup could not be saved.' })
    renderButton()

    const button = screen.getByRole('button', { name: 'Storage: Backup warning, 2 warnings' })
    expect(button).toHaveAttribute('data-state', 'backup')
    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
    expect(button).toHaveTextContent('2')

    fireEvent.click(button)
    const sheet = screen.getByRole('dialog', { name: 'Backup warning' })
    expect([...sheet.querySelectorAll('[data-warning]')].map((s) => s.getAttribute('data-warning'))).toEqual(['backup', 'backup-due'])
    expect(within(sheet).getByRole('button', { name: 'Open Backups…' })).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Open Backups…' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByTestId('where')).toHaveTextContent('/settings {"section":"database","part":"backups"}')
  })

  it('a folder error is red; Backup & storage settings navigates to Import / Export on Database', () => {
    useBackupFolderStore.setState({ isConnected: true, folderName: 'Backups', error: 'Failed to write backup' })
    renderButton()
    const button = screen.getByRole('button', { name: 'Storage: Backup error' })
    expect(button.querySelector('span')?.className).toMatch(/danger/)
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: 'Backup & storage settings' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByTestId('where')).toHaveTextContent('/settings {"section":"database","part":"import-export"}')
  })

  it('the purge notice shows quiet; Review… opens the purge dialog', () => {
    useSettingsStore.setState({ completedRetentionDays: 30, purgePromptIntervalDays: 7 })
    usePurgeNoticeStore.setState({ uids: new Set(['a', 'b']), count: 2 })
    renderButton()
    const button = screen.getByRole('button', { name: 'Storage: 2 old completed' })
    expect(button).toHaveAttribute('data-state', 'purge')
    expect(button.querySelector('span')?.className).toMatch(/notice/)
    fireEvent.click(button)
    const sheet = screen.getByRole('dialog', { name: 'Old completed tasks' })
    expect(sheet).toHaveTextContent('2 completed tasks are older than 30 days.')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Review…' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(usePurgeNoticeStore.getState().reviewing).toBe(true)
  })
})
