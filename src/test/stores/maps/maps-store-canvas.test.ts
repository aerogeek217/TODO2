import { describe, it, expect, beforeEach } from 'vitest'
import { db } from '../../../data/database'
import { useMapsStore } from '../../../stores/maps/maps-store'
import { useUndoStore } from '../../../stores/undo-store'
import { settleModuleWork } from '../../../utils/module-reset'
import type { MapDoc, PersistedMapDoc } from '../../../models/maps/map-doc'
import { resetDb } from '../../helpers'

/**
 * The Maps store's canvas pieces: a push the canvas finds joins the step it
 * follows (one undo puts back both), or is a quiet write; a blank note left
 * without a word is taken back leaving no step.
 */

const T0 = new Date('2026-12-01T09:00:00.000Z')

function mapRow(id: number, over: Partial<MapDoc> = {}): PersistedMapDoc {
  return {
    id,
    name: `Map ${id}`,
    sortOrder: id,
    view: 'canvas',
    nodes: [
      { id: 'A', parentId: null, order: 0, role: 'part', text: 'A', at: { x: 0, y: 0 } },
      { id: 'B', parentId: null, order: 1, role: 'part', text: 'B', at: { x: 0, y: 200 } },
    ],
    links: [],
    createdAt: T0,
    modifiedAt: T0,
    ...over,
  }
}

const store = () => useMapsStore.getState()
const undos = () => useUndoStore.getState().undoStack
const placeOf = (id: string) => store().maps[0]?.nodes.find((n) => n.id === id)?.at

async function stored(id: number): Promise<PersistedMapDoc | undefined> {
  await settleModuleWork()
  return (await db.maps.get(id)) as PersistedMapDoc | undefined
}

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  await db.maps.bulkAdd([mapRow(1)])
  await store().load()
})

describe('settlePlaces', () => {
  it('joins the step it follows: one undo puts back the edit and the push', async () => {
    store().addNode({ parentId: 'A', text: 'grew' })
    expect(undos()).toHaveLength(1)
    store().settlePlaces(new Map([['B', { x: 0, y: 260 }]]))
    expect(undos()).toHaveLength(1)
    expect(undos()[0]?.description).toBe('Added item')
    expect(placeOf('B')).toEqual({ x: 0, y: 260 })
    expect((await stored(1))?.nodes.find((n) => n.id === 'B')?.at).toEqual({ x: 0, y: 260 })

    await useUndoStore.getState().undo()
    expect(placeOf('B')).toEqual({ x: 0, y: 200 })
    expect(store().maps[0]?.nodes.some((n) => n.text === 'grew')).toBe(false)
    await useUndoStore.getState().redo()
    expect(placeOf('B')).toEqual({ x: 0, y: 260 })
    expect(store().maps[0]?.nodes.some((n) => n.text === 'grew')).toBe(true)
  })

  it('is a quiet write, no step, on a map the newest step did not leave (found on opening)', async () => {
    store().settlePlaces(new Map([['B', { x: 0, y: 300 }]]))
    expect(undos()).toHaveLength(0)
    expect((await stored(1))?.nodes.find((n) => n.id === 'B')?.at).toEqual({ x: 0, y: 300 })

    // After an undo the map is not the step's: quiet again.
    store().addNode({ parentId: 'A', text: 'x' })
    await useUndoStore.getState().undo()
    store().settlePlaces(new Map([['B', { x: 0, y: 320 }]]))
    expect(undos()).toHaveLength(0)
    expect(placeOf('B')).toEqual({ x: 0, y: 320 })
  })
})

describe('withdrawLastStep', () => {
  it('takes back the newest step, leaving none, when it made the node and the map is as it left it', async () => {
    const made = store().addNode({ parentId: null, role: 'item', at: { x: 50, y: 50 } }) ?? ''
    expect(store().maps[0]?.nodes).toHaveLength(3)
    expect(store().withdrawLastStep(made)).toBe(true)
    await settleModuleWork()
    expect(store().maps[0]?.nodes).toHaveLength(2)
    expect(undos()).toHaveLength(0)
    expect(useUndoStore.getState().redoStack).toHaveLength(0)
  })

  it('shows the map without the node at once, so a drawing switch pressed with it is kept, the node not brought back', async () => {
    const before = store().maps[0]?.nodes
    const made = store().addNode({ parentId: null, role: 'part', at: { x: 50, y: 50 } }) ?? ''
    // A blank new part's field blurs as the drawing switch is pressed: taken back, then the switch.
    expect(store().withdrawLastStep(made)).toBe(true)
    expect(store().maps[0]?.nodes).toEqual(before)
    store().setView('outline')
    await settleModuleWork()
    expect(store().maps[0]).toMatchObject({ view: 'outline', nodes: before })
    const stored = await db.maps.get(store().maps[0]?.id ?? 0)
    expect(stored).toMatchObject({ view: 'outline', nodes: before })
  })

  it('takes back the node’s own step with the push that joined it', async () => {
    const made = store().addNode({ parentId: 'A', text: '' }) ?? ''
    store().settlePlaces(new Map([['B', { x: 0, y: 260 }]]))
    expect(undos()).toHaveLength(1)
    expect(store().withdrawLastStep(made)).toBe(true)
    expect(store().maps[0]?.nodes.map((n) => n.id)).toEqual(['A', 'B'])
    expect(placeOf('B')).toEqual({ x: 0, y: 200 })
    expect(undos()).toHaveLength(0)
  })

  it('refuses once something else changed the map', () => {
    const made = store().addNode({ parentId: null, role: 'item', at: { x: 50, y: 50 } }) ?? ''
    store().setNodeFolded('A', true)
    expect(store().withdrawLastStep(made)).toBe(false)
    expect(undos()).toHaveLength(1)
  })

  it('takes back nothing once another step followed the one that made the node', async () => {
    const made = store().addNode({ parentId: 'A', text: '' }) ?? ''
    // A later step that leaves the blank node as it was: a new box, a neighbor renamed.
    const box = store().addNode({ parentId: null, role: 'part', at: { x: 400, y: 0 } }) ?? ''
    expect(store().withdrawLastStep(made)).toBe(false)
    store().setNodeText('B', 'Renamed')
    expect(store().withdrawLastStep(made)).toBe(false)
    await settleModuleWork()
    expect(store().maps[0]?.nodes.map((n) => n.id)).toEqual(['A', 'B', made, box])
    expect(store().maps[0]?.nodes.find((n) => n.id === 'B')?.text).toBe('Renamed')
    expect(undos().map((e) => e.description)).toEqual(['Added item', 'Added box', 'Edited item'])
  })

  it('takes back nothing for a node the newest step did not make', () => {
    store().addNode({ parentId: null, role: 'item', at: { x: 50, y: 50 } })
    expect(store().withdrawLastStep('A')).toBe(false)
    expect(store().withdrawLastStep('nobody')).toBe(false)
    expect(undos()).toHaveLength(1)
  })
})
