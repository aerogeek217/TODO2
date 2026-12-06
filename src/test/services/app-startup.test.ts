import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { backupScheduler } from '../../data/backup-scheduler'
import { db } from '../../data/database'
import { SETTING_KEYS } from '../../data/setting-keys'
import { todoRepository } from '../../data/todo-repository'
import { runAppStartup } from '../../services/app-startup'
import { useBackupStatusStore } from '../../stores/backup-status-store'
import { usePersonStore } from '../../stores/person-store'
import { useSettingsStore } from '../../stores/settings-store'
import { useStatusStore } from '../../stores/status-store'
import { useTagStore } from '../../stores/tag-store'
import { makeTodo, resetDb } from '../helpers'
import { resetStores } from '../store-tracking'

const DAY = 86_400_000
let expiredUid = ''

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  resetStores()
  await db.settings.put({ key: SETTING_KEYS.completedRetentionDays, value: '30' })
  const old = new Date(Date.now() - 90 * DAY)
  const todo = makeTodo({ id: 1, isCompleted: true, completedAt: old, createdAt: old, modifiedAt: old })
  expiredUid = todo.uid
  await db.todos.add(todo)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function spyLaunchWork() {
  return {
    people: vi.spyOn(usePersonStore.getState(), 'ensureLoaded'),
    statuses: vi.spyOn(useStatusStore.getState(), 'ensureLoaded'),
    tags: vi.spyOn(useTagStore.getState(), 'ensureLoaded'),
    readTasks: vi.spyOn(todoRepository, 'getAll'),
    backups: vi.spyOn(backupScheduler, 'start').mockImplementation(() => {}),
  }
}

describe('runAppStartup', () => {
  it('opens DB, loads settings & backup freshness, loads entity stores, checks purge, and starts backupScheduler in order', async () => {
    const work = spyLaunchWork()
    const onPurgeCheck = vi.fn()
    localStorage.setItem('todo2-backup-freshness', JSON.stringify({
      lastExportedAt: '2026-11-01T10:00:00.000Z',
      lastMutationAt: null,
      dismissedEmptyAt: null,
      reminderSnoozedUntil: null,
    }))
    const persistMock = vi.fn().mockResolvedValue(true)
    vi.stubGlobal('navigator', { ...navigator, storage: { persist: persistMock } })

    const result = await runAppStartup({ onPurgeCheck })

    expect(useSettingsStore.getState().completedRetentionDays).toBe(30)
    expect(useBackupStatusStore.getState()).toMatchObject({
      lastExportedAt: '2026-11-01T10:00:00.000Z',
      storagePersisted: true,
    })
    expect(work.people).toHaveBeenCalledTimes(1)
    expect(work.statuses).toHaveBeenCalledTimes(1)
    expect(work.tags).toHaveBeenCalledTimes(1)
    expect(onPurgeCheck).toHaveBeenCalledTimes(1)
    expect(work.backups).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ expiredUids: new Set([expiredUid]) })

    const order = (spy: { mock: { invocationCallOrder: number[] } }) => spy.mock.invocationCallOrder[0] ?? 0
    expect(order(work.people)).toBeLessThan(order(work.readTasks))
    expect(order(work.readTasks)).toBeLessThan(order(work.backups))
  })

  it('reports database then tasks steps as each begins, without blocking on folder backups', async () => {
    const steps: string[] = []
    const work = spyLaunchWork()
    work.people.mockImplementation(async () => { steps.push('(stores)') })

    await runAppStartup({ onStep: (step) => steps.push(step) })
    expect(steps).toEqual(['database', 'tasks', '(stores)'])
  })

  it('rejects when the database fails to open, reading nothing after it', async () => {
    const work = spyLaunchWork()
    const load = vi.spyOn(useSettingsStore.getState(), 'load')
    vi.spyOn(db, 'open').mockRejectedValue(new Error('QuotaExceededError'))

    await expect(runAppStartup()).rejects.toThrow('QuotaExceededError')
    expect(load).not.toHaveBeenCalled()
    expect(work.people).not.toHaveBeenCalled()
    expect(work.backups).not.toHaveBeenCalled()
  })

  it('makes no list: a launch on data without lists writes none', async () => {
    spyLaunchWork()
    await db.listDefinitions.clear()
    await runAppStartup()
    expect(await db.listDefinitions.count()).toBe(0)
  })
})
