import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { BackupFolderSection } from '../../../components/settings/sections/BackupFolderSection'
import { useBackupFolderStore } from '../../../services/backup-folder-store'
import { resetStores } from '../../store-tracking'

beforeEach(() => {
  resetStores()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('BackupFolderSection', () => {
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
