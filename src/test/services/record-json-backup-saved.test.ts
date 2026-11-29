import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordJsonBackupSaved } from '../../services/data-files'
import { useBackupStatusStore } from '../../stores/backup-status-store'
import { useUIStore } from '../../stores/ui-store'

const NOW = new Date('2026-11-29T10:00:00.000Z')

function answer(kept: boolean) {
  const ask = vi.fn(async () => kept)
  useUIStore.setState({ askConfirmation: ask })
  return ask
}

beforeEach(() => {
  localStorage.clear()
  useBackupStatusStore.setState({ lastExportedAt: null })
})

describe('recordJsonBackupSaved', () => {
  it('a file saved through the picker counts at once, on a phone too', async () => {
    const ask = answer(false)
    expect(await recordJsonBackupSaved('saved', 'b.json', NOW, true)).toBe(true)
    expect(ask).not.toHaveBeenCalled()
    expect(useBackupStatusStore.getState().lastExportedAt).toBe(NOW.toISOString())
  })

  it('a download on a computer counts at once', async () => {
    const ask = answer(false)
    expect(await recordJsonBackupSaved('downloaded', 'b.json', NOW, false)).toBe(true)
    expect(ask).not.toHaveBeenCalled()
    expect(useBackupStatusStore.getState().lastExportedAt).toBe(NOW.toISOString())
  })

  it('a download on a phone counts only once the user says the file was kept', async () => {
    const no = answer(false)
    expect(await recordJsonBackupSaved('downloaded', 'b.json', NOW, true)).toBe(false)
    expect(no).toHaveBeenCalledWith(expect.objectContaining({ title: 'Did the backup save?', confirmLabel: 'Yes, I kept it' }))
    expect(useBackupStatusStore.getState().lastExportedAt).toBeNull()

    answer(true)
    expect(await recordJsonBackupSaved('downloaded', 'b.json', NOW, true)).toBe(true)
    expect(useBackupStatusStore.getState().lastExportedAt).toBe(NOW.toISOString())
  })
})
