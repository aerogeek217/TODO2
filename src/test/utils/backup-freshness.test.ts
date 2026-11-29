import { describe, it, expect, beforeEach } from 'vitest'
import { MS_PER_DAY } from '../../utils/date'
import {
  dismissEmptyBrowserBanner,
  EXPORT_STALE_DAYS,
  isExportStale,
  readBackupFreshness,
  recordBackupExport,
  recordLocalMutation,
  setLegacySyncNotice,
  snoozeBackupReminder,
} from '../../utils/backup-freshness'

beforeEach(() => {
  localStorage.clear()
})

describe('backup-freshness', () => {
  it('returns clean defaults when storage is empty or contains corrupt JSON', () => {
    expect(readBackupFreshness()).toEqual({
      lastExportedAt: null,
      lastMutationAt: null,
      unbackedSince: null,
      dismissedEmptyAt: null,
      reminderSnoozedUntil: null,
      legacySyncFileName: null,
    })

    localStorage.setItem('todo2-backup-freshness', '{not json')
    expect(readBackupFreshness().lastExportedAt).toBeNull()

    localStorage.setItem('todo2-backup-freshness', JSON.stringify({
      lastExportedAt: 'not-a-date',
      lastMutationAt: 12345,
      dismissedEmptyAt: '2026-11-01T00:00:00.000Z',
      legacySyncFileName: '',
    }))
    expect(readBackupFreshness()).toEqual({
      lastExportedAt: null,
      lastMutationAt: null,
      unbackedSince: null,
      dismissedEmptyAt: '2026-11-01T00:00:00.000Z',
      reminderSnoozedUntil: null,
      legacySyncFileName: null,
    })
  })

  it('throttles rapid mutation stamps and clears snooze on export', () => {
    const t0 = new Date('2026-11-01T10:00:00.000Z')
    expect(recordLocalMutation(t0)?.lastMutationAt).toBe(t0.toISOString())
    expect(recordLocalMutation(new Date(t0.getTime() + 10_000))).toBeNull()
    const t2 = new Date(t0.getTime() + 65_000)
    expect(recordLocalMutation(t2)?.lastMutationAt).toBe(t2.toISOString())

    snoozeBackupReminder(7, t2)
    expect(readBackupFreshness().reminderSnoozedUntil).not.toBeNull()

    const exported = recordBackupExport(new Date(t2.getTime() + 5_000))
    expect(exported.lastExportedAt).toBe(new Date(t2.getTime() + 5_000).toISOString())
    expect(exported.reminderSnoozedUntil).toBeNull()
  })

  it('records the first change after an export at once, even inside the throttle window', () => {
    const t0 = new Date('2026-11-01T10:00:00.000Z')
    recordLocalMutation(t0)
    const exportedAt = new Date(t0.getTime() + 10_000)
    expect(recordBackupExport(exportedAt).unbackedSince).toBeNull()
    const after = new Date(t0.getTime() + 20_000)
    expect(recordLocalMutation(after)?.unbackedSince).toBe(after.toISOString())
    // Later changes keep the first one's stamp.
    const later = new Date(t0.getTime() + 120_000)
    expect(recordLocalMutation(later)?.unbackedSince).toBe(after.toISOString())
  })

  it('an export keeps a change recorded after its data was read unbacked', () => {
    const t0 = new Date('2026-11-01T10:00:00.000Z')
    recordLocalMutation(t0)
    expect(recordBackupExport(new Date(t0.getTime() - 1_000)).unbackedSince).toBe(t0.toISOString())
  })

  it('reads state saved without unbackedSince from its last change and export', () => {
    localStorage.setItem('todo2-backup-freshness', JSON.stringify({
      lastExportedAt: '2026-11-01T00:00:00.000Z',
      lastMutationAt: '2026-11-02T00:00:00.000Z',
    }))
    expect(readBackupFreshness().unbackedSince).toBe('2026-11-02T00:00:00.000Z')
    localStorage.setItem('todo2-backup-freshness', JSON.stringify({
      lastExportedAt: '2026-11-03T00:00:00.000Z',
      lastMutationAt: '2026-11-02T00:00:00.000Z',
    }))
    expect(readBackupFreshness().unbackedSince).toBeNull()
  })

  it('never exported: due a day after the first change, though changes keep coming', () => {
    const t0 = new Date('2026-11-01T09:00:00.000Z')
    recordLocalMutation(t0)
    for (let h = 2; h <= 26; h += 2) recordLocalMutation(new Date(t0.getTime() + h * 3600_000))
    expect(isExportStale(readBackupFreshness(), true, new Date(t0.getTime() + MS_PER_DAY))).toBe(true)
  })

  it('tracks empty banner dismissal and legacy sync notice', () => {
    const t0 = new Date('2026-11-10T12:00:00.000Z')
    dismissEmptyBrowserBanner(t0)
    setLegacySyncNotice('work-tasks.json')
    expect(readBackupFreshness()).toMatchObject({
      dismissedEmptyAt: t0.toISOString(),
      legacySyncFileName: 'work-tasks.json',
    })
    setLegacySyncNotice(null)
    expect(readBackupFreshness().legacySyncFileName).toBeNull()
  })

  it('computes staleness for never-exported and stale-with-changes states', () => {
    const t0 = new Date('2026-11-01T00:00:00.000Z')
    // Empty browser with no tasks never triggers stale export.
    expect(isExportStale(readBackupFreshness(), false, new Date(t0.getTime() + 30 * MS_PER_DAY))).toBe(false)

    // Never exported: quiet on day 0, stale after 1 day with data.
    recordLocalMutation(t0)
    expect(isExportStale(readBackupFreshness(), true, new Date(t0.getTime() + 12 * 3600_000))).toBe(false)
    expect(isExportStale(readBackupFreshness(), true, new Date(t0.getTime() + MS_PER_DAY))).toBe(true)

    // Exported: stays fresh for EXPORT_STALE_DAYS even with later edits; stale once threshold passes.
    const exp = new Date(t0.getTime() + 2 * MS_PER_DAY)
    recordBackupExport(exp)
    expect(isExportStale(readBackupFreshness(), true, new Date(exp.getTime() + 20 * MS_PER_DAY))).toBe(false)

    const editAfter = new Date(exp.getTime() + 3 * MS_PER_DAY)
    recordLocalMutation(editAfter)
    expect(isExportStale(readBackupFreshness(), true, new Date(exp.getTime() + (EXPORT_STALE_DAYS - 1) * MS_PER_DAY))).toBe(false)
    expect(isExportStale(readBackupFreshness(), true, new Date(exp.getTime() + EXPORT_STALE_DAYS * MS_PER_DAY))).toBe(true)

    // Snoozing suppresses until expiry.
    const checkNow = new Date(exp.getTime() + EXPORT_STALE_DAYS * MS_PER_DAY)
    snoozeBackupReminder(7, checkNow)
    expect(isExportStale(readBackupFreshness(), true, new Date(checkNow.getTime() + 6 * MS_PER_DAY))).toBe(false)
    expect(isExportStale(readBackupFreshness(), true, new Date(checkNow.getTime() + 7 * MS_PER_DAY))).toBe(true)
  })
})
