import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { SettingsButton } from '../../../components/layout/SettingsButton'
import { useBackupFolderStore } from '../../../services/backup-folder-store'
import { useBackupStatusStore } from '../../../stores/backup-status-store'
import { useFileOpsStore } from '../../../stores/file-ops-store'
import { usePurgeNoticeStore } from '../../../stores/purge-notice-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { useTodoStore } from '../../../stores/todo-store'
import { useUIStore } from '../../../stores/ui-store'
import { makeTodo } from '../../helpers'

const gear = () => screen.getByTestId('settings-button')
const mark = () => screen.queryByTestId('settings-mark')
const popover = () => screen.queryByTestId('storage-popover')

/** A backup due: a task, and changes a day and more old with no backup since. */
function makeBackupDue() {
  const longAgo = new Date(Date.now() - 60 * 86_400_000).toISOString()
  useTodoStore.setState({ todos: [makeTodo({ id: 1, title: 'Work' })] })
  useBackupStatusStore.setState({ lastMutationAt: longAgo, unbackedSince: longAgo, lastExportedAt: null, reminderSnoozedUntil: null })
}

describe('SettingsButton: the gear and the storage status on it', () => {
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

  it('nothing to report: the gear alone, named Settings with its shortcut; a click opens Settings', () => {
    render(<SettingsButton />)
    expect(gear()).toHaveAccessibleName('Settings')
    expect(gear()).toHaveAttribute('data-tooltip', 'Settings')
    expect(gear()).toHaveAttribute('data-tooltip-shortcut', 'G then S')
    expect(gear()).toHaveAttribute('data-state', 'local')
    expect(gear()).not.toHaveAttribute('aria-haspopup')
    expect(gear()).not.toHaveAttribute('aria-expanded')
    expect(mark()).toBeNull()

    fireEvent.click(gear())
    expect(useUIStore.getState().settingsOpen).toBe(true)
    expect(popover()).toBeNull()
  })

  it('a connected folder is all well too: no mark, no popover', () => {
    useBackupFolderStore.setState({ isSupported: true, isConnected: true, folderName: 'Cloud Backups', lastBackupAt: new Date().toISOString() })
    render(<SettingsButton />)
    expect(gear()).toHaveAttribute('data-state', 'folder')
    expect(gear()).toHaveAccessibleName('Settings')
    expect(mark()).toBeNull()
    fireEvent.click(gear())
    expect(useUIStore.getState().settingsOpen).toBe(true)
    expect(popover()).toBeNull()
  })

  it('the mark takes the most urgent warning’s tone: gray for old completed tasks, amber for a backup, red for an error', () => {
    render(<SettingsButton />)
    // Old completed tasks alone: the quiet notice.
    act(() => { usePurgeNoticeStore.setState({ count: 17 }) })
    expect(mark()).toHaveAttribute('data-tone', 'notice')
    expect(mark()).toHaveAttribute('aria-hidden', 'true')
    expect(gear()).toHaveAttribute('data-state', 'purge')
    expect(gear()).toHaveAccessibleName('Settings, Storage: 17 old completed')
    expect(gear()).toHaveAttribute('data-tooltip', '17 old completed')
    // No shortcut beside the status: the click opens the status now.
    expect(gear()).not.toHaveAttribute('data-tooltip-shortcut')

    // A backup due as well: amber leads, the count in the words.
    act(() => { makeBackupDue() })
    expect(mark()).toHaveAttribute('data-tone', 'warning')
    expect(gear()).toHaveAttribute('data-state', 'backup-due')
    expect(gear()).toHaveAccessibleName('Settings, Storage: Backup due, 2 warnings')
    expect(gear()).toHaveAttribute('data-tooltip', 'Backup due · 2 warnings')

    // A backup warning is amber too.
    act(() => { useFileOpsStore.setState({ snapshotWarning: 'Backup snapshot (auto) would not restore.' }) })
    expect(mark()).toHaveAttribute('data-tone', 'warning')
    expect(gear()).toHaveAttribute('data-state', 'backup')

    // A failed folder backup: red.
    act(() => { useBackupFolderStore.setState({ isConnected: true, folderName: 'Backups', error: 'disk full', dismissedError: null }) })
    expect(mark()).toHaveAttribute('data-tone', 'danger')
    expect(gear()).toHaveAttribute('data-state', 'error')
    expect(gear()).toHaveAttribute('data-tooltip', 'Backup error · 4 warnings')
  })

  it('marked, a click opens the status popover and not Settings; a second click closes it', () => {
    usePurgeNoticeStore.setState({ count: 17 })
    render(<SettingsButton />)
    expect(gear()).toHaveAttribute('aria-haspopup', 'dialog')
    expect(gear()).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(gear())
    expect(useUIStore.getState().settingsOpen).toBe(false)
    expect(gear()).toHaveAttribute('aria-expanded', 'true')
    const panel = screen.getByRole('dialog', { name: 'Old completed tasks' })
    expect(panel).toBe(popover())
    expect(panel).toHaveTextContent('17 completed tasks are older than 30 days.')
    expect(within(panel).getByRole('button', { name: 'Review…' })).toBeInTheDocument()

    fireEvent.click(gear())
    expect(popover()).toBeNull()
    expect(gear()).toHaveAttribute('aria-expanded', 'false')
    expect(useUIStore.getState().settingsOpen).toBe(false)
  })

  it('the popover’s Settings… row goes on to Settings › Database: at Backup folder, or at Import / Export without a folder picker', () => {
    usePurgeNoticeStore.setState({ count: 3 })
    useBackupFolderStore.setState({ isSupported: true })
    render(<SettingsButton />)
    fireEvent.click(gear())
    fireEvent.click(within(popover()!).getByRole('button', { name: 'Settings…' }))
    expect(popover()).toBeNull()
    expect(useUIStore.getState()).toMatchObject({ settingsOpen: true, settingsSection: 'database', settingsPart: 'backup-folder' })

    act(() => {
      useUIStore.getState().closeSettings()
      useBackupFolderStore.setState({ isSupported: false })
    })
    fireEvent.click(gear())
    fireEvent.click(within(popover()!).getByRole('button', { name: 'Settings…' }))
    expect(useUIStore.getState()).toMatchObject({ settingsOpen: true, settingsSection: 'database', settingsPart: 'import-export' })
  })

  it('a section per warning, most urgent first; dismissing one keeps the popover while another is left', () => {
    makeBackupDue()
    useFileOpsStore.setState({ snapshotWarning: 'Backup snapshot (auto) would not restore.' })
    render(<SettingsButton />)
    fireEvent.click(gear())
    const kinds = () => [...popover()!.querySelectorAll('[data-warning]')].map((s) => s.getAttribute('data-warning'))
    expect(kinds()).toEqual(['backup', 'backup-due'])

    fireEvent.click(within(popover()!).getByRole('button', { name: 'Dismiss' }))
    expect(kinds()).toEqual(['backup-due'])
    expect(mark()).toHaveAttribute('data-tone', 'warning')
  })

  it('the popover closes and the mark goes when the last warning clears, however it clears', () => {
    usePurgeNoticeStore.setState({ count: 5 })
    render(<SettingsButton />)
    fireEvent.click(gear())
    expect(popover()).not.toBeNull()

    // Cleared from elsewhere (the tasks were reviewed and deleted).
    act(() => { usePurgeNoticeStore.setState({ count: 0 }) })
    expect(popover()).toBeNull()
    expect(mark()).toBeNull()
    expect(gear()).toHaveAccessibleName('Settings')
    expect(gear()).not.toHaveAttribute('aria-haspopup')

    // The gear is the plain gear again: its click opens Settings, and no popover comes back.
    fireEvent.click(gear())
    expect(useUIStore.getState().settingsOpen).toBe(true)
    expect(popover()).toBeNull()
  })

  it('Settings opened another way (its shortcut, the palette) closes the popover; it does not come back when Settings closes', () => {
    usePurgeNoticeStore.setState({ count: 5 })
    render(<SettingsButton />)
    fireEvent.click(gear())
    expect(popover()).not.toBeNull()

    act(() => { useUIStore.getState().openSettings() })
    expect(popover()).toBeNull()
    act(() => { useUIStore.getState().closeSettings() })
    expect(popover()).toBeNull()
    expect(mark()).toHaveAttribute('data-tone', 'notice')
  })

  it('Backup due follows Back up every; Remind me later snoozes it for one interval', () => {
    useTodoStore.setState({ todos: [makeTodo({ id: 1, title: 'Work' })] })
    const fiveHoursAgo = new Date(Date.now() - 5 * 3_600_000).toISOString()
    useBackupStatusStore.setState({ lastMutationAt: fiveHoursAgo, unbackedSince: fiveHoursAgo, lastExportedAt: null })

    // The default, 1 day: five hours of unbacked changes is not due yet.
    render(<SettingsButton />)
    expect(gear()).toHaveAttribute('data-state', 'local')

    // Every 6 hours… still not; every 4 hours, due.
    act(() => { useSettingsStore.setState({ backupInterval: { count: 6, unit: 'h' } }) })
    expect(gear()).toHaveAttribute('data-state', 'local')
    act(() => { useSettingsStore.setState({ backupInterval: { count: 4, unit: 'h' } }) })
    expect(gear()).toHaveAttribute('data-state', 'backup-due')
    expect(gear()).toHaveAttribute('data-tooltip', 'Backup due')
    expect(mark()).toHaveAttribute('data-tone', 'warning')

    fireEvent.click(gear())
    const dueSection = popover()!.querySelector<HTMLElement>('[data-warning="backup-due"]')!
    fireEvent.click(within(dueSection).getByRole('button', { name: 'Remind me later' }))
    expect(popover()).toBeNull()
    expect(gear()).toHaveAttribute('data-state', 'local')
    expect(mark()).toBeNull()
    const snoozedFor = Date.parse(useBackupStatusStore.getState().reminderSnoozedUntil ?? '') - Date.now()
    expect(snoozedFor).toBeGreaterThan(3.9 * 3_600_000)
    expect(snoozedFor).toBeLessThanOrEqual(4 * 3_600_000)

    act(() => { useBackupStatusStore.getState().markExported() })
    expect(gear()).toHaveAttribute('data-state', 'local')
  })
})
