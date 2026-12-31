import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../../data/database'
import { useTodoStore } from '../../stores/todo-store'
import { useUndoStore } from '../../stores/undo-store'
import { makeTodo, resetDb } from '../helpers'

// Ctrl+Z (or Redo) pressed again before the first is saved: both count.
describe('two quick undos on a task', () => {
  const undo = () => useUndoStore.getState().undo()
  const redo = () => useUndoStore.getState().redo()
  const shown = () => useTodoStore.getState().todos.find((t) => t.id === 1)

  beforeEach(async () => {
    await resetDb()
    await db.todos.add(makeTodo({ id: 1, title: 'Milk' }))
    await useTodoStore.getState().loadAll()
    await useTodoStore.getState().update(1, { title: 'Oat milk' })
    await useTodoStore.getState().bulkSetUrgent([1], true)
  })

  it('take both changes back, on screen and in the database', async () => {
    await Promise.all([undo(), undo()])
    expect(shown()).toMatchObject({ title: 'Milk' })
    expect(shown()?.urgent).toBeUndefined()
    const row = await db.todos.get(1)
    expect(row).toMatchObject({ title: 'Milk' })
    expect(row?.urgent).toBeUndefined()
  })

  it('two quick redos bring both back', async () => {
    await Promise.all([undo(), undo()])
    await Promise.all([redo(), redo()])
    expect(shown()).toMatchObject({ title: 'Oat milk', urgent: true })
    expect(await db.todos.get(1)).toMatchObject({ title: 'Oat milk', urgent: true })
  })
})
