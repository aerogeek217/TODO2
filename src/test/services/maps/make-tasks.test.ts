import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../../data/database'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
import { draftsFromItems, makeTasksFromItems } from '../../../services/maps/map-tasks'
import { useMapsStore } from '../../../stores/maps/maps-store'
import { usePersonStore } from '../../../stores/person-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { useStatusStore } from '../../../stores/status-store'
import { useTodoStore } from '../../../stores/todo-store'
import { useUndoStore } from '../../../stores/undo-store'
import { keyOf } from '../../../utils/maps/map-dates'
import { taskableItems } from '../../../utils/maps/item-selection'
import { settleModuleWork } from '../../../utils/module-reset'
import { makeTodo, resetDb } from '../../helpers'

// Make tasks…: several items of the open map made tasks at once.

const AT = new Date('2026-12-01T09:00:00.000Z')
const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text: id, ...extra })

const NODES: MapNode[] = [
  { id: 'Stalls', parentId: null, order: 0, role: 'part', text: 'Stalls', at: { x: 0, y: 0 } },
  item('Lemonade', 'Stalls', 0, { notes: 'Two tables', start: '2027-01-04', end: '2027-01-08' }),
  item('Sugar', 'Lemonade', 0),
  item('Cakes', 'Stalls', 1, { text: 'Cakes @Ida /due 2027-02-01', end: '2027-01-20' }),
  item('Blank', 'Stalls', 2, { text: '  ' }),
  item('Held', 'Stalls', 3, { taskId: 1 }),
  item('Signs', null, 1, { at: { x: 400, y: 0 } }),
  item('Raffle', null, 2),
]

const nodes = () => useMapsStore.getState().maps[0]?.nodes ?? []
const nodeOf = (id: string) => nodes().find((n) => n.id === id)
const titles = () => useTodoStore.getState().todos.map((t) => t.title)
const undoNames = () => useUndoStore.getState().undoStack.map((e) => e.description)

beforeEach(async () => {
  await resetDb()
  await db.todos.add(makeTodo({ id: 1, title: 'Held' }))
  await db.maps.add({ name: 'Fair', sortOrder: 0, view: 'canvas', nodes: NODES, links: [], createdAt: AT, modifiedAt: AT } as MapDoc)
  await useMapsStore.getState().load()
  useMapsStore.setState({ openMapId: useMapsStore.getState().maps[0]?.id ?? null })
  await useTodoStore.getState().loadAll()
  await usePersonStore.getState().load()
  await useStatusStore.getState().load()
  useUndoStore.getState().clear()
})

describe('taskableItems', () => {
  it('lists the plain items with words in reading order, a parent and its child each on their own', () => {
    const picked = taskableItems({ nodes: NODES }, ['Raffle', 'Signs', 'Held', 'Blank', 'Cakes', 'Sugar', 'Lemonade', 'Stalls', 'gone'])
    expect(picked.map((n) => n.id)).toEqual(['Lemonade', 'Sugar', 'Cakes', 'Signs', 'Raffle'])
  })
})

describe('draftsFromItems', () => {
  it('reads the words as Quick Add does, with the details and dates; a date in the words wins', () => {
    const [lemonade, cakes] = draftsFromItems(['Cakes', 'Lemonade'])
    expect(lemonade).toMatchObject({ nodeId: 'Lemonade', draft: { title: 'Lemonade', notes: 'Two tables' } })
    expect(lemonade?.draft.doDate && keyOf(lemonade.draft.doDate)).toBe('2027-01-04')
    expect(lemonade?.draft.dueDate && keyOf(lemonade.draft.dueDate)).toBe('2027-01-08')
    expect(cakes).toMatchObject({ nodeId: 'Cakes', draft: { title: 'Cakes', newPeople: ['Ida'] } })
    expect(cakes?.draft.dueDate && keyOf(cakes.draft.dueDate)).toBe('2027-02-01')
  })

  it('takes the item’s own status, else Settings’ default', async () => {
    await useStatusStore.getState().add('Open', '#00ff00')
    await useStatusStore.getState().add('Waiting', '#ff0000')
    const [open, waiting] = useStatusStore.getState().statuses.map((s) => s.id)
    await useSettingsStore.getState().setDefaultStatusId(open ?? null)
    useMapsStore.setState((s) => ({ maps: s.maps.map((m) => ({ ...m, nodes: m.nodes.map((n) => (n.id === 'Signs' ? { ...n, statusId: waiting } : n)) })) }))
    expect(draftsFromItems(['Signs', 'Raffle']).map((d) => d.draft.statusId)).toEqual([waiting, open])
  })
})

describe('makeTasksFromItems', () => {
  it('makes each item its task, its details and dates gone to the task; one undo takes all back, one redo brings all again', async () => {
    const before = nodes()
    const drafts = draftsFromItems(['Lemonade', 'Signs', 'Raffle'])
    drafts[1]!.draft.title = 'Paint the signs'
    expect(await makeTasksFromItems(drafts)).toBe(true)
    await settleModuleWork()

    expect(titles()).toEqual(['Held', 'Lemonade', 'Paint the signs', 'Raffle'])
    for (const [node, title] of [['Lemonade', 'Lemonade'], ['Signs', 'Paint the signs'], ['Raffle', 'Raffle']] as const) {
      expect(nodeOf(node)?.taskId).toBe(useTodoStore.getState().todos.find((t) => t.title === title)?.id)
    }
    expect(nodeOf('Lemonade')).not.toHaveProperty('notes')
    expect(nodeOf('Lemonade')).not.toHaveProperty('start')
    const lemonade = (await db.todos.toArray()).find((t) => t.title === 'Lemonade')
    expect(lemonade).toMatchObject({ notes: 'Two tables' })
    expect([lemonade?.doDate, lemonade?.dueDate].map((d) => d && keyOf(d))).toEqual(['2027-01-04', '2027-01-08'])
    expect(undoNames()).toEqual(['Turned 3 items into tasks'])
    expect(useUndoStore.getState().snackbar?.description).toBe('Turned 3 items into tasks')

    await useUndoStore.getState().undo()
    await settleModuleWork()
    expect(titles()).toEqual(['Held'])
    expect(nodes()).toEqual(before)
    expect((await db.maps.toArray())[0]?.nodes).toEqual(before)

    await useUndoStore.getState().redo()
    await settleModuleWork()
    expect(titles()).toHaveLength(4)
    expect(nodes().filter((n) => n.taskId !== undefined)).toHaveLength(4)
  })

  it('one left in the list is named', async () => {
    await makeTasksFromItems(draftsFromItems(['Raffle']))
    expect(undoNames()).toEqual(['Made “Raffle” a task'])
  })

  it('makes no task when an item is gone or a task by then, and says so', async () => {
    const drafts = draftsFromItems(['Signs', 'Raffle'])
    useMapsStore.getState().removeNode('Raffle')
    useUndoStore.getState().clear()
    expect(await makeTasksFromItems(drafts)).toBe(false)
    await settleModuleWork()
    expect(titles()).toEqual(['Held'])
    expect(await db.todos.count()).toBe(1)
    expect(nodeOf('Signs')?.taskId).toBeUndefined()
    expect(undoNames()).toEqual([])
    expect(useUndoStore.getState().snackbar?.description).toBe('The map changed in the meantime, so no tasks were created. Please try again.')
  })

  it('a write that fails changes nothing and says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { addMany } = useTodoStore.getState()
    useTodoStore.setState({ addMany: () => Promise.reject(new Error('disk full')) })
    const before = nodes()
    expect(await makeTasksFromItems(draftsFromItems(['Signs', 'Raffle']))).toBe(false)
    useTodoStore.setState({ addMany })
    expect(nodes()).toEqual(before)
    expect(undoNames()).toEqual([])
    expect(useUndoStore.getState().snackbar?.description).toBe('Couldn’t create the tasks. Nothing was changed.')
    vi.restoreAllMocks()
  })
})
