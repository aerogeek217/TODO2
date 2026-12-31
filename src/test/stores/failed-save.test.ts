import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../data/database'
import { todoRepository } from '../../data'
import { markFailedSave, reportFailedSave, reportUnhandledSaves } from '../../stores/failed-save'
import { trackWrite } from '../../stores/store-helpers'
import { usePersonStore } from '../../stores/person-store'
import { useTodoStore } from '../../stores/todo-store'
import { useUndoStore } from '../../stores/undo-store'
import { makeRecurrenceRule } from '../../utils/recurrence'
import { makeTodo, resetDb } from '../helpers'

const tasks = () => useTodoStore.getState()
const shown = () => useUndoStore.getState().snackbar

const stops: (() => void)[] = []

/** The browser's event for a rejection nobody handled (jsdom fires none itself). */
function unhandled(reason: unknown): Event {
  const event = Object.assign(new Event('unhandledrejection', { cancelable: true }), { reason })
  window.dispatchEvent(event)
  return event
}

beforeEach(async () => {
  await resetDb()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  vi.restoreAllMocks()
})

describe('a failed save nobody handled', () => {
  it('is shown, and the browser logs it no second time', () => {
    stops.push(reportUnhandledSaves())
    const error = new Error('disk full')
    markFailedSave(error, "Couldn't save it.")
    expect(unhandled(error).defaultPrevented).toBe(true)
    expect(shown()).toEqual({ description: "Couldn't save it.", notice: true })
  })

  it('another error stays the browser’s', () => {
    stops.push(reportUnhandledSaves())
    expect(unhandled(new Error('a bug')).defaultPrevented).toBe(false)
    expect(unhandled('text').defaultPrevented).toBe(false)
    expect(unhandled(undefined).defaultPrevented).toBe(false)
    expect(shown()).toBeNull()
  })

  it('is no longer reported once stopped', () => {
    reportUnhandledSaves()()
    const error = new Error('disk full')
    markFailedSave(error, "Couldn't save it.")
    unhandled(error)
    expect(shown()).toBeNull()
  })

  it('keeps the first message: the write that knows what it did', () => {
    const error = new Error('disk full')
    markFailedSave(error, "Couldn't delete \"Milk\".")
    markFailedSave(error, "Couldn't save your last change.")
    expect(reportFailedSave(error)).toBe(true)
    expect(shown()?.description).toBe("Couldn't delete \"Milk\".")
  })

  it('any tracked write has a message', async () => {
    const error: unknown = await trackWrite(() => Promise.reject(new Error('disk full'))).catch((e: unknown) => e)
    expect(reportFailedSave(error)).toBe(true)
    expect(shown()?.description).toBe("Couldn't save your last change.")
  })
})

describe('what each task action says when it can’t be saved', () => {
  const failing = (...methods: (keyof typeof todoRepository)[]) => {
    for (const method of methods) vi.spyOn(todoRepository, method as 'update').mockRejectedValue(new Error('disk full'))
  }

  const CASES: [string, () => Promise<unknown>, string][] = [
    ['ticking a task off', () => tasks().toggleComplete(1), "Couldn't save your change to \"Milk\"."],
    ['a repeating task moved on', () => tasks().toggleComplete(3), "Couldn't save your change to \"Water the plants\"."],
    ['ticking several off', () => tasks().bulkSetCompleted([1, 2], true), "Couldn't save your change to 2 tasks."],
    ['deleting a task', () => tasks().remove(1), "Couldn't delete \"Milk\"."],
    ['deleting several', () => tasks().bulkRemove([1, 2]), "Couldn't delete 2 tasks."],
    ['a status', () => tasks().bulkSetStatus([1], 5), "Couldn't save your change to \"Milk\"."],
    ['a status on several', () => tasks().bulkSetStatus([1, 2], 5), "Couldn't save your change to 2 tasks."],
    ['urgent', () => tasks().bulkSetUrgent([1], true), "Couldn't save your change to \"Milk\"."],
    ['important', () => tasks().bulkSetImportant([1, 2], true), "Couldn't save your change to 2 tasks."],
    ['the priority flags', () => tasks().setMarkerFlags([{ todoId: 1, urgent: true }], 'Priority'), "Couldn't save your change to \"Milk\"."],
    ['a follow-up', () => tasks().markFollowedUp([1]), "Couldn't save the follow-up of \"Milk\"."],
    ['a copy', () => tasks().duplicate(1), "Couldn't duplicate \"Milk\"."],
  ]

  it.each(CASES)('%s', async (_name, action, message) => {
    await db.todos.bulkAdd([
      makeTodo({ id: 1, title: 'Milk' }),
      makeTodo({ id: 2, title: 'Bread' }),
      makeTodo({ id: 3, title: 'Water the plants', dueDate: new Date(2026, 0, 5), recurrenceRule: makeRecurrenceRule({ count: 1, unit: 'w' }, new Date(2026, 0, 5)) }),
    ])
    await tasks().loadAll()
    const before = tasks().todos
    failing('update', 'bulkUpdate', 'complete', 'insertManyWithAssignments', 'delete', 'bulkDelete')
    // A delete goes through its own transaction.
    const table = vi.spyOn(db, 'transaction').mockRejectedValue(new Error('disk full') as never)

    const error: unknown = await action().then(() => null, (e: unknown) => e)
    table.mockRestore()

    expect(error).toMatchObject({ message: 'disk full' })
    expect(reportFailedSave(error)).toBe(true)
    expect(shown()).toEqual({ description: message, notice: true })
    // Taken back, with no step to undo.
    expect(tasks().todos).toEqual(before)
    expect(useUndoStore.getState().undoStack).toHaveLength(0)
  })

  it('a person added to one task, and to several', async () => {
    await db.todos.bulkAdd([makeTodo({ id: 1, title: 'Milk' }), makeTodo({ id: 2, title: 'Bread' })])
    const ann = await db.people.add({ name: 'Ann', initials: 'A' }) as number
    await tasks().loadAll()
    await usePersonStore.getState().load()
    vi.spyOn(db, 'transaction').mockImplementation((() => Promise.reject(new Error('disk full'))) as never)

    reportFailedSave(await usePersonStore.getState().assignPerson(1, ann).catch((e: unknown) => e))
    expect(shown()?.description).toBe("Couldn't add the person to the task.")
    reportFailedSave(await usePersonStore.getState().bulkAssignPerson([1, 2], ann).catch((e: unknown) => e))
    expect(shown()?.description).toBe("Couldn't add the person to 2 tasks.")
  })
})
