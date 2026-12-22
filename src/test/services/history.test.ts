import { describe, it, expect, beforeEach } from 'vitest'
import { db } from '../../data/database'
import { todoEventRepository } from '../../data/todo-event-repository'
import type { TodoEvent } from '../../models'
import { buildHistoryRows, historyDayLabel, historyUndoWrites, type HistoryLookups } from '../../services/history-rows'
import { loadHistory, undoHistoryRow } from '../../services/history'
import { useTagStore } from '../../stores/tag-store'
import { useTodoStore } from '../../stores/todo-store'
import { useUndoStore } from '../../stores/undo-store'
import { resetDb } from '../helpers'
import { resetStores } from '../store-tracking'
import { addTask } from '../add-task'

beforeEach(async () => {
  await resetDb()
  resetStores()
  useUndoStore.getState().clear()
})

/** Lets the clock move on, so the next write has a timestamp of its own (a row is one timestamp). */
const tick = () => new Promise((r) => setTimeout(r, 3))

const T = (n: number) => new Date(Date.UTC(2026, 11, 1, 12, n)).toISOString()
let nextId = 1
function ev(todoId: number, type: TodoEvent['type'], fromValue: TodoEvent['fromValue'], toValue: TodoEvent['toValue'], timestamp: string, undo?: true): TodoEvent {
  return { id: nextId++, todoId, type, fromValue, toValue, timestamp, ...(undo ? { undo } : {}) }
}

const lookups = (over: Partial<HistoryLookups> = {}): HistoryLookups => ({
  title: (id) => (id === 99 ? undefined : `Task ${id}`),
  recurring: () => false,
  statusName: (id) => ({ 1: 'Waiting', 2: 'Follow-up' } as Record<number, string>)[id],
  personName: (id) => (id === 5 ? 'Ann' : undefined),
  tagName: (id) => (id === 7 ? 'docs' : undefined),
  ...over,
})

/** Newest first, as the repository reads them. */
const newestFirst = (events: TodoEvent[]) => [...events].sort((a, b) => b.timestamp.localeCompare(a.timestamp))

describe('buildHistoryRows', () => {
  it('makes one row per timestamp, named by kind, newest first', () => {
    const d1 = new Date(2026, 11, 4).toISOString()
    const d2 = new Date(2026, 11, 9).toISOString()
    const events = [
      ev(1, 'created', null, null, T(0)),
      ev(1, 'person', null, 5, T(0)),
      ev(1, 'deadline', d1, d2, T(1)),
      ev(2, 'status', 1, 2, T(2)),
      ev(2, 'marker', null, 'important', T(3)),
      ev(3, 'completed', null, null, T(4)),
      ev(4, 'completed', null, null, T(4)),
      ev(1, 'tag', 7, null, T(5)),
      ev(2, 'scheduled', null, null, T(6)),
    ]
    const rows = buildHistoryRows(newestFirst(events), events, lookups())
    expect(rows.map((r) => r.name)).toEqual([
      '#docs removed · Task 1',
      'Completed 2 tasks',
      'Important on · Task 2',
      'Status Waiting → Follow-up · Task 2',
      'Due 12/04 → 12/09 · Task 1',
      'Added “Task 1”',
    ])
    expect(rows.find((r) => r.kind === 'created')?.undoable).toBe(false)
  })

  it('names a completion that also set the status as a completion, with its status', () => {
    const events = [ev(1, 'status', 1, 2, T(1)), ev(1, 'completed', null, null, T(1))]
    const [row] = buildHistoryRows(events, events, lookups())
    expect(row?.name).toBe('Completed “Task 1”')
    expect(row?.statusId).toBe(2)
    expect(historyUndoWrites(row ?? { events: [] })).toEqual([
      { kind: 'completion', ids: [1], completed: false },
      { kind: 'status', ids: [1], statusId: 1 },
    ])
  })

  it('leaves out an undone change and its undo', () => {
    const events = [ev(1, 'deadline', null, T(9), T(1)), ev(1, 'deadline', T(9), null, T(2), true), ev(1, 'completed', null, null, T(3))]
    const rows = buildHistoryRows(newestFirst(events), events, lookups())
    expect(rows.map((r) => r.name)).toEqual(['Completed “Task 1”'])
  })

  it('a row is undoable alone only while no later change touched its field', () => {
    const events = [
      ev(1, 'deadline', null, T(9), T(1)),
      ev(1, 'status', null, 1, T(2)),
      ev(1, 'deadline', T(9), T(10), T(3)),
      ev(2, 'person', null, 5, T(4)),
      ev(2, 'person', null, 6, T(5)),
    ]
    const rows = buildHistoryRows(newestFirst(events), events, lookups({ personName: () => 'Bo' }))
    const by = (ts: string) => rows.find((r) => r.key === ts)?.undoable
    expect(by(T(1))).toBe(false)
    expect(by(T(2))).toBe(true)
    expect(by(T(3))).toBe(true)
    expect(by(T(4))).toBe(true)
  })

  it('can not put back a deleted status, nor complete a repeating task, and skips gone tasks', () => {
    const events = [ev(1, 'status', 3, 1, T(1)), ev(2, 'reopened', null, null, T(2)), ev(99, 'completed', null, null, T(3))]
    const rows = buildHistoryRows(newestFirst(events), events, lookups({ recurring: (id) => id === 2 }))
    expect(rows.map((r) => [r.name, r.undoable])).toEqual([
      ['Reopened “Task 2”', false],
      ['Status a deleted status → Waiting · Task 1', false],
    ])
  })

  it('labels days Today, Yesterday, then the date', () => {
    const now = new Date(2026, 11, 6, 15)
    expect(historyDayLabel(new Date(2026, 11, 6, 1), now)).toBe('Today')
    expect(historyDayLabel(new Date(2026, 11, 5, 23), now)).toBe('Yesterday')
    expect(historyDayLabel(new Date(2026, 11, 3, 9), now)).toBe('Thu, Dec 3')
  })
})

describe('todoEventRepository.newestBefore', () => {
  it('reads newest first and never splits a timestamp', async () => {
    await db.todoEvents.bulkAdd([
      { todoId: 1, type: 'completed', fromValue: null, toValue: null, timestamp: T(1) },
      { todoId: 2, type: 'completed', fromValue: null, toValue: null, timestamp: T(2) },
      { todoId: 3, type: 'completed', fromValue: null, toValue: null, timestamp: T(2) },
      { todoId: 4, type: 'completed', fromValue: null, toValue: null, timestamp: T(3) },
    ] as TodoEvent[])
    const first = await todoEventRepository.newestBefore(null, 2)
    expect(first.map((e) => e.todoId).sort()).toEqual([2, 3, 4])
    const next = await todoEventRepository.newestBefore(T(2), 2)
    expect(next.map((e) => e.todoId)).toEqual([1])
  })
})

describe('loadHistory and undoHistoryRow', () => {
  it('undoes an older row alone: the row leaves the list, and Ctrl+Z puts the change back', async () => {
    const id = await addTask('Approve budget')
    await tick()
    const due = new Date(2026, 11, 9)
    await useTodoStore.getState().bulkSetDeadline([id], due)
    await tick()
    await useTodoStore.getState().toggleComplete(id)
    await tick()
    useUndoStore.getState().clear()

    const { rows, more } = await loadHistory(50)
    expect(more).toBe(false)
    expect(rows.map((r) => r.name)).toEqual(['Completed “Approve budget”', 'Due none → 12/09 · Approve budget', 'Added “Approve budget”'])
    const dueRow = rows[1]
    if (!dueRow) throw new Error('no row')
    expect(dueRow.undoable).toBe(true)

    await undoHistoryRow(dueRow)
    const task = () => useTodoStore.getState().todos.find((t) => t.id === id)
    expect(task()?.dueDate).toBeUndefined()
    expect(task()?.isCompleted).toBe(true)
    expect(useUndoStore.getState().undoStack.map((e) => e.description)).toEqual(['Undid: Due none → 12/09 · Approve budget'])
    expect(useUndoStore.getState().snackbar?.description).toBe('Undid: Due none → 12/09 · Approve budget')
    const logged = (await db.todoEvents.where('todoId').equals(id).toArray()).filter((e) => e.type === 'deadline')
    expect(logged.at(-1)).toMatchObject({ fromValue: due.toISOString(), toValue: null })
    // Marked as an Undo's, so it pairs with the change it took back.
    expect(logged.at(-1)?.undo).toBe(true)

    const after = await loadHistory(50)
    expect(after.rows.map((r) => r.name)).toEqual([
      'Completed “Approve budget”',
      'Added “Approve budget”',
    ])

    await tick()
    await useUndoStore.getState().undo()
    expect(task()?.dueDate?.getTime()).toBe(due.getTime())
    const back = await loadHistory(50)
    // The change is back, made now: a row of its own, newest.
    expect(back.rows.map((r) => [r.name, r.undoable])).toEqual([
      ['Due none → 12/09 · Approve budget', true],
      ['Completed “Approve budget”', true],
      ['Added “Approve budget”', false],
    ])
  })

  it('undoing a tag’s row takes the tag off and the row out of the list', async () => {
    const id = await addTask('Approve budget')
    await tick()
    const tagId = await useTagStore.getState().add('docs')
    await useTagStore.getState().bulkAssignTag([id], tagId)
    await tick()
    useUndoStore.getState().clear()

    const { rows } = await loadHistory(50)
    expect(rows.map((r) => r.name)).toEqual(['#docs added · Approve budget', 'Added “Approve budget”'])
    const tagRow = rows[0]
    if (!tagRow) throw new Error('no row')
    expect(tagRow.undoable).toBe(true)

    await undoHistoryRow(tagRow)
    expect(useTagStore.getState().assignedTagsMap.get(id) ?? []).toEqual([])
    expect((await loadHistory(50)).rows.map((r) => r.name)).toEqual(['Added “Approve budget”'])
  })

  it('pages: the newest rows and whether there are more', async () => {
    const id = await addTask('Pager')
    for (let i = 1; i <= 3; i++) {
      await tick()
      await useTodoStore.getState().bulkSetDeadline([id], new Date(2026, 11, i))
    }
    const { rows, more } = await loadHistory(2)
    expect(rows).toHaveLength(2)
    expect(more).toBe(true)
    expect((await loadHistory(10)).more).toBe(false)
  })
})
