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
  it('Back up automatically and Keep the last write their settings; a bad count reverts', async () => {
    useBackupFolderStore.setState({ isSupported: true, isConnected: true, folderName: 'Backups' })
    render(<BackupFolderSection />)

    fireEvent.click(screen.getByRole('switch', { name: 'Back up automatically' }))
    await waitFor(() => expect(useSettingsStore.getState().backupFolderAuto).toBe(false))
    await waitFor(async () => expect((await db.settings.get('backupFolderAuto'))?.value).toBe('false'))

    const count = screen.getByRole('spinbutton', { name: 'Keep the last (days)' })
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

  it('says the folder needs Chrome or Edge on a computer where the directory picker is missing', () => {
    useBackupFolderStore.setState({ isSupported: false, isConnected: false })
    render(<BackupFolderSection />)
    expect(screen.getByText(/Needs Chrome or Edge on a computer/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Choose backup folder/i })).toBeNull()
  })

  it('with no folder chosen: Choose backup folder, and every setting already there', () => {
    const chooseFolder = vi.fn().mockResolvedValue(true)
    useBackupFolderStore.setState({ isSupported: true, isConnected: false, chooseFolder })
    render(<BackupFolderSection />)
    expect(screen.getByText('No folder chosen.')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Back up automatically' })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Back up every' })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Keep the last (days)' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Choose backup folder…' }))
    expect(chooseFolder).toHaveBeenCalledTimes(1)
  })

  it('Back up every takes hours or days: the number on blur, the unit at once, cut to the unit’s most', async () => {
    useBackupFolderStore.setState({ isSupported: true, isConnected: false })
    render(<BackupFolderSection />)
    const count = screen.getByRole('spinbutton', { name: 'Back up every' })
    const unit = screen.getByRole('combobox', { name: 'Back up every (unit)' })
    expect(count).toHaveValue(1)
    expect(unit).toHaveValue('d')

    fireEvent.change(unit, { target: { value: 'h' } })
    await waitFor(async () => expect((await db.settings.get('backupInterval'))?.value).toBe('1h'))
    fireEvent.change(count, { target: { value: '6' } })
    fireEvent.blur(count)
    await waitFor(() => expect(useSettingsStore.getState().backupInterval).toEqual({ count: 6, unit: 'h' }))
    await waitFor(async () => expect((await db.settings.get('backupInterval'))?.value).toBe('6h'))

    // Past the most hours: reverts.
    fireEvent.change(count, { target: { value: '721' } })
    fireEvent.blur(count)
    expect(count).toHaveValue(6)

    // 500 hours, then days: cut to 365 days.
    fireEvent.change(count, { target: { value: '500' } })
    fireEvent.blur(count)
    await waitFor(() => expect(useSettingsStore.getState().backupInterval).toEqual({ count: 500, unit: 'h' }))
    fireEvent.change(unit, { target: { value: 'd' } })
    await waitFor(() => expect(useSettingsStore.getState().backupInterval).toEqual({ count: 365, unit: 'd' }))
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
