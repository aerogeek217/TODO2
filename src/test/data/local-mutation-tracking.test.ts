import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, onLocalDataMutated, withoutMutationTracking } from '../../data/database'
import { SETTING_KEYS } from '../../data/setting-keys'
import { makePerson, makeTodo, resetDb } from '../helpers'

let unsubscribe: (() => void) | null = null
const listener = vi.fn()

beforeEach(async () => {
  await resetDb()
  listener.mockClear()
  unsubscribe = onLocalDataMutated(listener)
})

afterEach(() => {
  unsubscribe?.()
  unsubscribe = null
})

describe('onLocalDataMutated', () => {
  it('fires once per committed transaction, however many rows it wrote', async () => {
    let firstId = 0
    await db.transaction('rw', db.todos, db.people, async () => {
      firstId = await db.todos.add(makeTodo({ id: undefined, title: 'A' })) as number
      await db.todos.add(makeTodo({ id: undefined, title: 'B' }))
      await db.people.add(makePerson({ id: 1, name: 'Sam' }))
    })
    expect(listener).toHaveBeenCalledTimes(1)

    await db.todos.delete(firstId)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('does not fire for a rolled-back transaction', async () => {
    await expect(db.transaction('rw', db.todos, async () => {
      await db.todos.add(makeTodo({ id: undefined, title: 'Gone' }))
      throw new Error('roll back')
    })).rejects.toThrow('roll back')
    expect(await db.todos.count()).toBe(0)
    expect(listener).not.toHaveBeenCalled()
  })

  it('does not fire for the app’s own setting stamps, but does for a user setting', async () => {
    await db.settings.put({ key: SETTING_KEYS.historyLogSince, value: new Date().toISOString() })
    await db.settings.put({ key: SETTING_KEYS.purgePromptLastAt, value: new Date().toISOString() })
    expect(listener).not.toHaveBeenCalled()

    await db.settings.put({ key: SETTING_KEYS.themeMode, value: 'light' })
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('does not fire inside withoutMutationTracking, nor for the backups table', async () => {
    await withoutMutationTracking(() => db.todos.add(makeTodo({ id: undefined })))
    await db.backups.add({ createdAt: new Date().toISOString(), trigger: 'manual', sizeBytes: 2, data: '{}' })
    expect(listener).not.toHaveBeenCalled()
  })
})
