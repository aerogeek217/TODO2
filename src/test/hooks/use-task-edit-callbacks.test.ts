import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook, act, cleanup } from '@testing-library/react'
import { useTaskEditCallbacks } from '../../hooks/use-task-edit-callbacks'
import { useTodoStore } from '../../stores/todo-store'
import { useUIStore } from '../../stores/ui-store'
import { useUndoStore } from '../../stores/undo-store'
import { settleWrites } from '../../stores/store-helpers'
import { makeTodo } from '../helpers'
import { usePersonStore } from '../../stores/person-store'
import { useTagStore } from '../../stores/tag-store'
import { db } from '../../data/database'

const day = (y: number, m: number, d: number) => new Date(y, m - 1, d)
const macrotask = () => new Promise((resolve) => setTimeout(resolve, 0))

/** Lets an edit settle: its group start, its writes and the group's end. */
async function settle() {
  await macrotask()
  await settleWrites()
  await macrotask()
}

/**
 * The editor's onUpdate is bulk-aware: with several tasks selected, a change
 * to status, due date or either follow-up date also goes to the others.
 */
describe('useTaskEditCallbacks — edits apply to the other selected tasks', () => {
  beforeEach(() => {
    useTodoStore.setState({
      todos: [makeTodo({ id: 1, title: 'A' }), makeTodo({ id: 2, title: 'B' }), makeTodo({ id: 3, title: 'C' })],
    })
    useUIStore.setState({ selectedTodoId: 1, selectedTodoIds: new Set([1, 2]) })
  })

  afterEach(cleanup)

  /** Edits task 1 and lets the step settle (its writes and the undo entry). */
  async function edit(changes: Record<string, unknown>) {
    const { result } = renderHook(() => useTaskEditCallbacks())
    const todo = useTodoStore.getState().todos.find((t) => t.id === 1)!
    await act(async () => {
      result.current.editProps!.onUpdate({ ...todo, ...changes })
      await settle()
    })
  }

  const field = (id: number, key: 'lastFollowupAt' | 'nextFollowupAt' | 'title') =>
    useTodoStore.getState().todos.find((t) => t.id === id)![key]

  it('a manual Last follow-up edit goes to every selected task (like Next and Mark followed up)', async () => {
    await edit({ lastFollowupAt: day(2026, 9, 13) })
    expect(field(1, 'lastFollowupAt')).toEqual(day(2026, 9, 13))
    expect(field(2, 'lastFollowupAt')).toEqual(day(2026, 9, 13))
    expect(field(3, 'lastFollowupAt')).toBeUndefined()
  })

  it('clearing Last clears it on the others too', async () => {
    useTodoStore.setState({
      todos: useTodoStore.getState().todos.map((t) => ({ ...t, lastFollowupAt: day(2026, 9, 1) })),
    })
    await edit({ lastFollowupAt: undefined })
    expect(field(2, 'lastFollowupAt')).toBeUndefined()
    expect(field(3, 'lastFollowupAt')).toEqual(day(2026, 9, 1))
  })

  it('Next follow-up still propagates; a title edit does not', async () => {
    await edit({ nextFollowupAt: day(2026, 12, 1), title: 'Renamed' })
    expect(field(2, 'nextFollowupAt')).toEqual(day(2026, 12, 1))
    expect(field(2, 'title')).toBe('B')
  })

  it('the edit and its copy on the others are one undo step', async () => {
    await db.todos.bulkPut(useTodoStore.getState().todos)
    useUndoStore.getState().clear()
    await edit({ nextFollowupAt: day(2026, 12, 1) })
    expect(useUndoStore.getState().undoStack).toHaveLength(1)
    await act(async () => { await useUndoStore.getState().undo() })
    expect(field(1, 'nextFollowupAt')).toBeUndefined()
    expect(field(2, 'nextFollowupAt')).toBeUndefined()
  })
})

/**
 * The editor open on a task outside the selection (a Planner task or a
 * calendar entry clicked while list rows are selected) edits that task alone.
 */
describe('useTaskEditCallbacks — a task outside the selection', () => {
  beforeEach(() => {
    useTodoStore.setState({
      todos: [makeTodo({ id: 1, title: 'A' }), makeTodo({ id: 2, title: 'B' }), makeTodo({ id: 3, title: 'C' })],
    })
    useUIStore.setState({ selectedTodoId: 1, selectedTodoIds: new Set([2, 3]) })
  })

  afterEach(cleanup)

  const render = () => renderHook(() => useTaskEditCallbacks()).result.current.editProps!

  it('a status, due date or follow-up change leaves the selected tasks alone', async () => {
    const props = render()
    await act(async () => {
      props.onUpdate({ statusId: 7, dueDate: day(2026, 12, 9), nextFollowupAt: day(2026, 12, 1), lastFollowupAt: day(2026, 11, 30) })
      await settle()
    })
    const todos = useTodoStore.getState().todos
    expect(todos.find((t) => t.id === 1)?.statusId).toBe(7)
    for (const id of [2, 3]) {
      const t = todos.find((x) => x.id === id)!
      expect([t.statusId, t.dueDate, t.nextFollowupAt, t.lastFollowupAt]).toEqual([undefined, undefined, undefined, undefined])
    }
  })

  it('assigning or unassigning a person or tag goes to the edited task only', () => {
    const people = usePersonStore.getState()
    const tags = useTagStore.getState()
    const bulk = [
      vi.spyOn(people, 'bulkAssignPerson').mockResolvedValue(),
      vi.spyOn(people, 'bulkUnassignPerson').mockResolvedValue(),
      vi.spyOn(tags, 'bulkAssignTag').mockResolvedValue(),
      vi.spyOn(tags, 'bulkUnassignTag').mockResolvedValue(),
    ]
    const single = [
      vi.spyOn(people, 'assignPerson').mockResolvedValue(),
      vi.spyOn(people, 'unassignPerson').mockResolvedValue(),
      vi.spyOn(tags, 'assignTag').mockResolvedValue(),
      vi.spyOn(tags, 'unassignTag').mockResolvedValue(),
    ]
    const props = render()
    act(() => {
      props.onAssignPerson(5)
      props.onUnassignPerson(5)
      props.onAssignTag(6)
      props.onUnassignTag(6)
    })
    for (const spy of bulk) expect(spy).not.toHaveBeenCalled()
    for (const spy of single) expect(spy).toHaveBeenCalledTimes(1)
  })

  it('Mark followed up and Delete act on the edited task only', () => {
    const followed = vi.spyOn(useTodoStore.getState(), 'markFollowedUp').mockResolvedValue()
    const props = render()
    act(() => {
      props.onFollowedUp()
      props.onDelete()
    })
    expect(followed).toHaveBeenCalledWith([1])
    expect(useUIStore.getState().bulkConfirmation?.ids).toEqual([1])
  })
})

describe('useTaskEditCallbacks — create', () => {
  beforeEach(async () => {
    // Tables cleared (not the db deleted) so the edit tests' writes can settle.
    await Promise.all([db.people.clear(), db.todoPeople.clear(), db.todos.clear()])
    useTodoStore.setState({ todos: [] })
    usePersonStore.setState({ people: [], assignedPeopleMap: new Map() })
  })

  afterEach(cleanup)

  it('an @name that matches nobody creates the person and assigns it', async () => {
    const { result } = renderHook(() => useTaskEditCallbacks())
    let id = 0
    await act(async () => { id = (await result.current.onCreate({ title: 'Call legal @Marco' })) ?? -1 })

    const people = await db.people.toArray()
    expect(people.map((p) => p.name)).toEqual(['Marco'])
    const joins = await db.todoPeople.where('todoId').equals(id).toArray()
    expect(joins.map((j) => j.personId)).toEqual([people[0]!.id])
    expect(useTodoStore.getState().todos.find((t) => t.id === id)?.title).toBe('Call legal')
  })

  it('slash commands typed in the editor title set the task’s fields', async () => {
    const { result } = renderHook(() => useTaskEditCallbacks())
    let id = 0
    await act(async () => { id = (await result.current.onCreate({ title: 'Renew /urgent /focus /due 10/30 /followup none' })) ?? -1 })
    const todo = useTodoStore.getState().todos.find((t) => t.id === id)!
    expect(todo.title).toBe('Renew')
    expect(todo.urgent).toBe(true)
    expect(todo.focus).toBe(true)
    expect(todo.important).toBeUndefined()
    expect([todo.dueDate?.getMonth(), todo.dueDate?.getDate()]).toEqual([9, 30])
    expect(todo.nextFollowupAt).toBeUndefined()
  })

  it('the editor’s own Next follow-up wins over a /followup in the title', async () => {
    const { result } = renderHook(() => useTaskEditCallbacks())
    let id = 0
    await act(async () => {
      id = (await result.current.onCreate({ title: 'Renew /followup none', nextFollowupAt: day(2027, 1, 1) })) ?? -1
    })
    expect(useTodoStore.getState().todos.find((t) => t.id === id)?.nextFollowupAt).toEqual(day(2027, 1, 1))
  })

  it('without /followup a new task keeps the default next follow-up', async () => {
    const { result } = renderHook(() => useTaskEditCallbacks())
    let id = 0
    await act(async () => { id = (await result.current.onCreate({ title: 'Plain' })) ?? -1 })
    expect(useTodoStore.getState().todos.find((t) => t.id === id)?.nextFollowupAt).toBeInstanceOf(Date)
  })

  it('onCreatePerson reuses an existing person whatever the case', async () => {
    const existing = await usePersonStore.getState().add('Dana Kim', 'DK')
    const { result } = renderHook(() => useTaskEditCallbacks())
    let id = 0
    await act(async () => { id = await result.current.entityCreators.onCreatePerson('dana kim') })
    expect(id).toBe(existing)
    expect((await db.people.toArray()).map((p) => p.name)).toEqual(['Dana Kim'])
  })
})
