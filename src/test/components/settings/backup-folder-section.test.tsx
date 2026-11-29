import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BackupFolderSection } from '../../../components/settings/sections/BackupFolderSection'
import { useBackupFolderStore } from '../../../services/backup-folder-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { db } from '../../../data/database'
import { resetStores } from '../../store-tracking'

beforeEach(() => {
  resetStores()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('BackupFolderSection', () => {
  it('Back up automatically and Keep the newest write their settings; a bad count reverts', async () => {
    useBackupFolderStore.setState({ isSupported: true, isConnected: true, folderName: 'Backups' })
    render(<BackupFolderSection />)
    expect(screen.getByText(/Backs up while TODO2 is open\./)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('switch', { name: 'Back up automatically' }))
    await waitFor(() => expect(useSettingsStore.getState().backupFolderAuto).toBe(false))
    await waitFor(async () => expect((await db.settings.get('backupFolderAuto'))?.value).toBe('false'))
    expect(screen.getByText(/Backs up only when you click Back up now\./)).toBeInTheDocument()

    const count = screen.getByRole('spinbutton', { name: 'Keep the newest (backups)' })
    fireEvent.change(count, { target: { value: '30' } })
    fireEvent.blur(count)
    await waitFor(() => expect(useSettingsStore.getState().backupFolderRetention).toBe(30))
    await waitFor(async () => expect((await db.settings.get('backupFolderRetention'))?.value).toBe('30'))

    fireEvent.change(count, { target: { value: '0' } })
    fireEvent.blur(count)
    expect(count).toHaveValue(30)
    expect(useSettingsStore.getState().backupFolderRetention).toBe(30)
  })

  it('with Back up automatically off, a folder waiting for access shows no warning', () => {
    useSettingsStore.setState({ backupFolderAuto: false })
    useBackupFolderStore.setState({ isSupported: true, isConnected: true, folderName: 'Backups', needsPermission: true })
    render(<BackupFolderSection />)
    expect(screen.queryByText(/Browser permission needed/)).toBeNull()
  })

  it('explains desktop requirement when File System Access directory picker is unsupported', () => {
    useBackupFolderStore.setState({ isSupported: false, isConnected: false })
    render(<BackupFolderSection />)
    expect(screen.getByText(/Automatic backup folders require Chrome or Edge on desktop/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Choose backup folder/i })).toBeNull()
  })

  it('offers Choose backup folder when supported and disconnected', () => {
    const chooseFolder = vi.fn().mockResolvedValue(true)
    useBackupFolderStore.setState({ isSupported: true, isConnected: false, chooseFolder })
    render(<BackupFolderSection />)
    fireEvent.click(screen.getByRole('button', { name: 'Choose backup folder…' }))
    expect(chooseFolder).toHaveBeenCalledTimes(1)
  })

  it('displays connected folder, permission warning, error, and action buttons', async () => {
    const backupNow = vi.fn().mockResolvedValue(true)
    const chooseFolder = vi.fn().mockResolvedValue(true)
    const disconnect = vi.fn().mockResolvedValue(undefined)
    useBackupFolderStore.setState({
      isSupported: true,
      isConnected: true,
      folderName: 'iCloud Backups',
      needsPermission: true,
      error: 'permission denied',
      backupNow,
      chooseFolder,
      disconnect,
    })

    render(<BackupFolderSection />)
    expect(screen.getByTestId('backup-folder-name')).toHaveTextContent('iCloud Backups')
    expect(screen.getByText(/Browser permission needed/i)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('permission denied')

    fireEvent.click(screen.getByRole('button', { name: 'Back up now' }))
    expect(backupNow).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Change folder…' }))
    expect(chooseFolder).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(disconnect).toHaveBeenCalledTimes(1)
  })
})
