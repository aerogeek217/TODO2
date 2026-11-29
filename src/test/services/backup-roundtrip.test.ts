import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { db } from '../../data/database'
import { backupRepository } from '../../data/backup-repository'
import { backupScheduler } from '../../data/backup-scheduler'
import { todoRepository } from '../../data/todo-repository'
import { restoreBackup } from '../../services/replace-data'
import { useTodoStore } from '../../stores/todo-store'
import { useWorkspaceStore } from '../../stores/workspace-store'
import { emptyBody } from '../helpers/layout-builders'
import { resetDb } from '../helpers'

beforeEach(async () => {
  await resetDb()
})

afterEach(() => {
  backupScheduler.stop()
})

describe('backupScheduler -> backupRepository -> restoreBackup real-IDB round-trip', () => {
  it('auto-snapshots on startup and restores full tasks and layouts after subsequent edits/wipes', async () => {
    const now = new Date()
    await todoRepository.insert({ title: 'Daily backup task', isCompleted: false, createdAt: now, modifiedAt: now, sortOrder: 1 })
    await db.layouts.add({ id: 1, name: 'Saved Layout', sortOrder: 0, ...emptyBody(), createdAt: now, modifiedAt: now })
    await useWorkspaceStore.getState().init()

    backupScheduler.start()
    // Allow startup autoSnapshotIfDue promise to finish writing and pruning.
    let snapshots = await backupRepository.listSnapshots()
    for (let i = 0; i < 40 && snapshots.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 10))
      snapshots = await backupRepository.listSnapshots()
    }
    expect(snapshots).toHaveLength(1)
    expect(snapshots[0]!.trigger).toBe('auto')

    // Mutate/wipe tasks after the backup was taken.
    await db.todos.clear()
    await db.layouts.clear()
    expect(await db.todos.count()).toBe(0)

    const outcome = await restoreBackup(snapshots[0]!.id)
    expect(outcome).toEqual({ status: 'done', noBackup: false })
    expect((await db.todos.toArray()).map((t) => t.title)).toEqual(['Daily backup task'])
    expect((await db.layouts.toArray()).map((l) => l.name)).toEqual(['Saved Layout'])
    expect(useTodoStore.getState().todos.map((t) => t.title)).toEqual(['Daily backup task'])
    expect(useWorkspaceStore.getState().layouts.map((l) => l.name)).toEqual(['Saved Layout'])
  })
})
