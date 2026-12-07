import { describe, it, expect, beforeEach } from 'vitest'
import { db } from '../../data/database'
import { useTodoStore } from '../../stores/todo-store'
import { useUndoStore } from '../../stores/undo-store'
import { useStatusStore } from '../../stores/status-store'
import { parseCompletionStatus, useSettingsStore } from '../../stores/settings-store'
import type { PersistedTodoItem } from '../../models'
import { makeTodo } from '../helpers'

let doing: number
let done: number

beforeEach(async () => {
  await db.delete()
  await db.open()
  useTodoStore.setState({ todos: [], todosVersion: 0 })
  useStatusStore.setState(useStatusStore.getInitialState(), true)
  useSettingsStore.setState(useSettingsStore.getInitialState(), true)
  doing = await useStatusStore.getState().add('Doing')
  done = await useStatusStore.getState().add('Done')
  useUndoStore.getState().clear()
})

const earlier = new Date(2026, 10, 1, 9, 0)

async function seed(...overrides: Partial<PersistedTodoItem>[]): Promise<number[]> {
  const ids: number[] = []
  for (const o of overrides) ids.push(await db.todos.add(makeTodo({ modifiedAt: earlier, ...o })) as number)
  await useTodoStore.getState().loadAll()
  return ids
}

/** The setting as Settings writes it, its undo step dropped so the completion is the newest step. */
async function setOnCompletion(value: ReturnType<typeof useSettingsStore.getState>['completionStatus']): Promise<void> {
  await useSettingsStore.getState().setCompletionStatus(value)
  useUndoStore.getState().clear()
}

const stored = (id: number) => db.todos.get(id)
const shown = (id: number) => useTodoStore.getState().todos.find((t) => t.id === id)
const statusEvents = async (id: number) => (await db.todoEvents.where('todoId').equals(id).toArray()).filter((e) => e.type === 'status')

describe('the Status on completion setting', () => {
  it('reads no row as No change, and stores none / an id / nothing', async () => {
    expect(useSettingsStore.getState().completionStatus).toBeNull()
    await useSettingsStore.getState().setCompletionStatus('none')
    expect(await db.settings.get('completionStatus')).toEqual({ key: 'completionStatus', value: 'none' })
    await useSettingsStore.getState().setCompletionStatus(done)
    expect(await db.settings.get('completionStatus')).toEqual({ key: 'completionStatus', value: String(done) })
    await useSettingsStore.getState().setCompletionStatus(null)
    expect(await db.settings.get('completionStatus')).toBeUndefined()
  })

  it('ignores a value that is not none or a whole id', async () => {
    await useSettingsStore.getState().setCompletionStatus(2.5)
    await useSettingsStore.getState().setCompletionStatus(-3)
    expect(useSettingsStore.getState().completionStatus).toBeNull()
    expect(await db.settings.get('completionStatus')).toBeUndefined()
  })

  it('reads a stored row back on load; anything unreadable is No change', async () => {
    expect([parseCompletionStatus('none'), parseCompletionStatus('7'), parseCompletionStatus(''), parseCompletionStatus('keep')])
      .toEqual(['none', 7, null, null])
    await db.settings.put({ key: 'completionStatus', value: String(doing) })
    await useSettingsStore.getState().load()
    expect(useSettingsStore.getState().completionStatus).toBe(doing)
  })
})

describe('completing a task one at a time', () => {
  it('No change: the status stays, no status event, the completion alone is the step', async () => {
    const [id] = await seed({ statusId: doing }) as [number]
    await useTodoStore.getState().toggleComplete(id)
    expect(shown(id)).toMatchObject({ isCompleted: true, statusId: doing })
    expect((await stored(id))?.statusId).toBe(doing)
    expect(await statusEvents(id)).toEqual([])
    expect(useUndoStore.getState().undoStack.map((e) => e.description)).toEqual(['Complete "Task"'])
  })

  it('No status: cleared in the same write, stamped and logged; the snackbar offers its status', async () => {
    await setOnCompletion('none')
    const [id] = await seed({ statusId: doing }) as [number]
    await useTodoStore.getState().toggleComplete(id)
    const row = await stored(id)
    expect(row).toMatchObject({ isCompleted: true })
    expect(row?.statusId).toBeUndefined()
    expect(shown(id)?.statusId).toBeUndefined()
    expect(row?.modifiedAt.getTime()).toBe(shown(id)?.modifiedAt.getTime())
    expect(row?.modifiedAt.getTime()).toBeGreaterThan(earlier.getTime())
    expect(await statusEvents(id)).toMatchObject([{ fromValue: doing, toValue: null }])
    expect(useUndoStore.getState().snackbar?.completion?.ids).toEqual([id])
  })

  it('a status: set with the completion; one undo takes back both, a redo puts back both', async () => {
    await setOnCompletion(done)
    const [id] = await seed({ statusId: doing }) as [number]
    await useTodoStore.getState().toggleComplete(id)
    expect(shown(id)).toMatchObject({ isCompleted: true, statusId: done })
    expect(await stored(id)).toMatchObject({ isCompleted: true, statusId: done })
    expect(useUndoStore.getState().undoStack).toHaveLength(1)

    await useUndoStore.getState().undo()
    for (const row of [shown(id), await stored(id)]) {
      expect(row).toMatchObject({ isCompleted: false, statusId: doing })
      expect(row?.modifiedAt.getTime()).toBe(earlier.getTime())
    }

    await useUndoStore.getState().redo()
    for (const row of [shown(id), await stored(id)]) expect(row).toMatchObject({ isCompleted: true, statusId: done })
  })

  it('a task with no status gets one, and its undo clears it again', async () => {
    await setOnCompletion(done)
    const [id] = await seed({}) as [number]
    await useTodoStore.getState().toggleComplete(id)
    expect((await stored(id))?.statusId).toBe(done)
    await useUndoStore.getState().undo()
    expect((await stored(id))?.statusId).toBeUndefined()
    expect(shown(id)?.statusId).toBeUndefined()
  })

  it('a task that has the status already gets no status write', async () => {
    await setOnCompletion(done)
    const [id] = await seed({ statusId: done }) as [number]
    await useTodoStore.getState().toggleComplete(id)
    expect(await stored(id)).toMatchObject({ isCompleted: true, statusId: done })
    expect(await statusEvents(id)).toEqual([])
  })

  it('reopening a task never changes its status', async () => {
    await setOnCompletion('none')
    const [id] = await seed({ statusId: doing, isCompleted: true, completedAt: earlier }) as [number]
    await useTodoStore.getState().toggleComplete(id)
    expect(await stored(id)).toMatchObject({ isCompleted: false, statusId: doing })
    expect(await statusEvents(id)).toEqual([])
  })

  it('a recurring task moved to its next date keeps its status', async () => {
    await setOnCompletion(done)
    const [id] = await seed({ statusId: doing, dueDate: new Date(2026, 10, 2), recurrenceRule: { every: { count: 1, unit: 'w' } } }) as [number]
    await useTodoStore.getState().toggleComplete(id)
    expect(await stored(id)).toMatchObject({ isCompleted: false, statusId: doing })
    expect(await statusEvents(id)).toEqual([])
  })

  it('a status that no longer exists is No change', async () => {
    useSettingsStore.setState({ completionStatus: 999 })
    const [id] = await seed({ statusId: doing }) as [number]
    await useTodoStore.getState().toggleComplete(id)
    expect(await stored(id)).toMatchObject({ isCompleted: true, statusId: doing })
  })

  it('a pick in the snackbar joins the same step: one undo puts back the status from before', async () => {
    await setOnCompletion(done)
    const [id] = await seed({ statusId: doing }) as [number]
    await useTodoStore.getState().toggleComplete(id)
    const completion = useUndoStore.getState().snackbar?.completion
    if (!completion) throw new Error('no completion snackbar')
    const joined = await useUndoStore.getState().extendStep(completion.entry, () => useTodoStore.getState().bulkSetStatus([id], undefined))
    expect(joined).toBe(true)
    expect(shown(id)?.statusId).toBeUndefined()
    expect(useUndoStore.getState().undoStack).toHaveLength(1)

    await useUndoStore.getState().undo()
    expect(await stored(id)).toMatchObject({ isCompleted: false, statusId: doing })
    expect(shown(id)).toMatchObject({ isCompleted: false, statusId: doing })
  })
})

describe('completing several tasks', () => {
  it('No change: no status writes', async () => {
    const ids = await seed({ statusId: doing }, {})
    await useTodoStore.getState().bulkSetCompleted(ids, true)
    expect(await stored(ids[0]!)).toMatchObject({ isCompleted: true, statusId: doing })
    expect((await stored(ids[1]!))?.statusId).toBeUndefined()
    for (const id of ids) expect(await statusEvents(id)).toEqual([])
  })

  it('a status: on each task it completes, in one step; undo and redo take back and put back both', async () => {
    await setOnCompletion(done)
    const [a, b, had, wasDone] = await seed(
      { statusId: doing },
      {},
      { statusId: done },
      { statusId: doing, isCompleted: true, completedAt: earlier },
    ) as [number, number, number, number]
    await useTodoStore.getState().bulkSetCompleted([a, b, had, wasDone], true)
    for (const id of [a, b, had]) expect(await stored(id)).toMatchObject({ isCompleted: true, statusId: done })
    // Completed before: not completed by this step, so its status stays.
    expect((await stored(wasDone))?.statusId).toBe(doing)
    expect(await statusEvents(had)).toEqual([])
    expect(await statusEvents(wasDone)).toEqual([])
    expect(useUndoStore.getState().undoStack).toHaveLength(1)
    expect(useUndoStore.getState().snackbar?.completion?.ids).toEqual([a, b, had])

    await useUndoStore.getState().undo()
    expect(await stored(a)).toMatchObject({ isCompleted: false, statusId: doing })
    expect((await stored(b))?.statusId).toBeUndefined()
    expect(shown(b)?.statusId).toBeUndefined()
    expect(await stored(had)).toMatchObject({ isCompleted: false, statusId: done })
    expect(shown(a)).toMatchObject({ isCompleted: false, statusId: doing })

    // A redo puts back what the step did, whatever the setting says by then.
    useSettingsStore.setState({ completionStatus: null })
    await useUndoStore.getState().redo()
    for (const id of [a, b]) expect(shown(id)).toMatchObject({ isCompleted: true, statusId: done })
    for (const id of [a, b]) expect(await stored(id)).toMatchObject({ isCompleted: true, statusId: done })
  })

  it('No status clears each status; reopening several changes none', async () => {
    await setOnCompletion('none')
    const ids = await seed({ statusId: doing }, { statusId: done })
    await useTodoStore.getState().bulkSetCompleted(ids, true)
    for (const id of ids) expect((await stored(id))?.statusId).toBeUndefined()
    await db.todos.update(ids[0]!, { statusId: doing })
    await useTodoStore.getState().loadAll()
    await useTodoStore.getState().bulkSetCompleted(ids, false)
    expect(await stored(ids[0]!)).toMatchObject({ isCompleted: false, statusId: doing })
  })

  it('a recurring task among them moves to its next date with its status', async () => {
    await setOnCompletion(done)
    const [plain, repeating] = await seed(
      { statusId: doing },
      { statusId: doing, dueDate: new Date(2026, 10, 2), recurrenceRule: { every: { count: 1, unit: 'w' } } },
    ) as [number, number]
    await useTodoStore.getState().bulkSetCompleted([plain, repeating], true)
    expect((await stored(plain))?.statusId).toBe(done)
    expect(await stored(repeating)).toMatchObject({ isCompleted: false, statusId: doing })
  })

  it('a status that no longer exists is No change', async () => {
    useSettingsStore.setState({ completionStatus: 999 })
    const ids = await seed({ statusId: doing })
    await useTodoStore.getState().bulkSetCompleted(ids, true)
    expect(await stored(ids[0]!)).toMatchObject({ isCompleted: true, statusId: doing })
  })
})

describe('deleting the status it names', () => {
  it('puts the setting back to No change in the delete’s step; its undo names the status again', async () => {
    await setOnCompletion(done)
    await useStatusStore.getState().remove(done)
    expect(useSettingsStore.getState().completionStatus).toBeNull()
    expect(await db.settings.get('completionStatus')).toBeUndefined()
    expect(useUndoStore.getState().undoStack).toHaveLength(1)
    await useUndoStore.getState().undo()
    expect(useSettingsStore.getState().completionStatus).toBe(done)
    expect(await db.settings.get('completionStatus')).toEqual({ key: 'completionStatus', value: String(done) })
  })
})
