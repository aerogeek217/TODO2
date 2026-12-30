import { describe, it, expect, beforeEach, vi } from 'vitest'
import { db, CURRENT_DB_VERSION } from '../../../data/database'
import { useMapsStore } from '../../../stores/maps/maps-store'
import { useUndoStore } from '../../../stores/undo-store'
import { beginReplaceHold, settleBeforeReplace } from '../../../stores/replace-hold'
import { settleModuleWork } from '../../../utils/module-reset'
import { reloadMapsOnReplace } from '../../../services/maps/maps-reload'
import { replaceData, restoreFromImport } from '../../../services/replace-data'
import { prepareImport } from '../../../data/import-pipeline'
import { SCHEMA_VERSION_KEY } from '../../../data/file-version'
import { MAP_STARTER_KINDS } from '../../../models/maps/map-kind'
import { MAP_NODE_LIMIT, type MapDoc, type PersistedMapDoc } from '../../../models/maps/map-doc'
import { resetDb } from '../../helpers'
import { addLink } from '../../../utils/maps/map-edits'

/**
 * The Maps store: loading (and the starter kinds), the maps' lifecycle, the
 * open map's edits as undo steps written at once, view state, kinds, the
 * replace hold and the reload after a replace.
 */

const T0 = new Date('2026-12-01T09:00:00.000Z')

function mapRow(id: number, over: Partial<MapDoc> = {}): PersistedMapDoc {
  return {
    id,
    name: `Map ${id}`,
    sortOrder: id,
    view: 'outline',
    nodes: [
      { id: 'a', parentId: null, order: 0, role: 'item', text: 'Alpha' },
      { id: 'b', parentId: null, order: 1, role: 'item', text: 'Beta' },
    ],
    links: [],
    createdAt: T0,
    modifiedAt: T0,
    ...over,
  }
}

const store = () => useMapsStore.getState()
const undo = () => useUndoStore.getState().undo()
const redo = () => useUndoStore.getState().redo()

async function stored(id: number): Promise<PersistedMapDoc | undefined> {
  await settleModuleWork()
  return (await db.maps.get(id)) as PersistedMapDoc | undefined
}

beforeEach(async () => {
  await resetDb()
  // The open map is remembered in this browser; storage is shared by a file's tests.
  localStorage.clear()
})

describe('loading', () => {
  it('writes the starter kinds when there are no kinds and no maps', async () => {
    await store().load()
    expect(store().loaded).toBe(true)
    expect(store().openMapId).toBeNull()
    expect(store().kinds.map(({ name, icon, lineIcon, meaning, color }) => ({ name, icon, meaning, color, ...(lineIcon ? { lineIcon } : {}) }))).toEqual(MAP_STARTER_KINDS)
  })

  it('opens the first map, and leaves no kinds alone while a map is there', async () => {
    await db.maps.bulkAdd([mapRow(2), mapRow(1)])
    await store().load()
    expect(store().maps.map((m) => m.id)).toEqual([1, 2])
    expect(store().openMapId).toBe(1)
    expect(store().kinds).toEqual([])
  })

  it('keeps every kind removed in Settings removed after a reload, with a map there', async () => {
    await store().load()
    await store().createMap('Plan')
    for (const k of [...store().kinds]) await store().removeKind(k.id)
    expect(store().kinds).toEqual([])
    useMapsStore.setState(useMapsStore.getInitialState(), true)
    await store().load()
    expect(store().kinds).toEqual([])
    expect(await db.mapKinds.count()).toBe(0)
  })

  it('opens the map last open in this browser, when it is still there', async () => {
    await db.maps.bulkAdd([mapRow(1), mapRow(2)])
    await store().load()
    store().openMap(2)
    expect(localStorage.getItem('todo2-maps-open-map')).toBe('2')
    useMapsStore.setState(useMapsStore.getInitialState(), true)
    await store().load()
    expect(store().openMapId).toBe(2)
    localStorage.setItem('todo2-maps-open-map', '99')
    useMapsStore.setState(useMapsStore.getInitialState(), true)
    await store().load()
    expect(store().openMapId).toBe(1)
  })

  it('ensureLoaded reads once', async () => {
    const spy = vi.spyOn(db.maps, 'toArray')
    await Promise.all([store().ensureLoaded(), store().ensureLoaded()])
    await store().ensureLoaded()
    expect(spy).toHaveBeenCalledTimes(1)
  })
})

describe('maps', () => {
  it('creates a map after the others and opens it', async () => {
    await db.maps.add(mapRow(1))
    await store().load()
    const id = await store().createMap('  Fresh  ')
    expect(id).not.toBeNull()
    expect(store().openMapId).toBe(id)
    expect(store().maps.map((m) => m.name)).toEqual(['Map 1', 'Fresh'])
    expect(await stored(id!)).toMatchObject({ name: 'Fresh', view: 'canvas', nodes: [], links: [] })
    expect(await store().createMap('   ')).toBeNull()
  })

  it('duplicates a map without its tasks, and opens the copy', async () => {
    await db.maps.add(mapRow(1, { nodes: [{ id: 'a', parentId: null, order: 0, role: 'item', text: 'A task', taskId: 5 }] }))
    await store().load()
    const id = await store().duplicateMap(1, 'Copy')
    expect(store().openMapId).toBe(id)
    expect((await stored(id!))?.nodes).toEqual([{ id: 'a', parentId: null, order: 0, role: 'item', text: 'A task' }])
    expect((await stored(1))?.nodes[0]?.taskId).toBe(5)
  })

  it('renames a map as one step', async () => {
    await db.maps.add(mapRow(1))
    await store().load()
    expect(store().renameMap(1, 'Better')).toBe(true)
    expect((await stored(1))?.name).toBe('Better')
    expect(useUndoStore.getState().undoStack.at(-1)?.description).toBe('Renamed map “Map 1”')
    await undo()
    expect((await stored(1))?.name).toBe('Map 1')
    expect(store().maps[0]?.name).toBe('Map 1')
  })

  it('sets a map’s name, icon and color in one step, carried by a duplicate and given to a new map', async () => {
    await db.maps.add(mapRow(1))
    await store().load()
    expect(store().renameMap(1, 'Map 1', { icon: { kind: 'emoji', emoji: '🎪' }, hue: 'green' })).toBe(true)
    expect(await stored(1)).toMatchObject({ name: 'Map 1', icon: { kind: 'emoji', emoji: '🎪' }, hue: 'green' })
    expect(useUndoStore.getState().undoStack.at(-1)?.description).toBe('Changed map “Map 1”')
    // The same values again change nothing.
    expect(store().renameMap(1, 'Map 1', { icon: { kind: 'emoji', emoji: '🎪' }, hue: 'green' })).toBe(false)
    const copy = await store().duplicateMap(1, 'Copy')
    expect(await stored(copy!)).toMatchObject({ icon: { kind: 'emoji', emoji: '🎪' }, hue: 'green' })
    const fresh = await store().createMap('Fresh', { icon: { kind: 'line', key: 'flag' }, hue: '#3a7d44' })
    expect(await stored(fresh!)).toMatchObject({ icon: { kind: 'line', key: 'flag' }, hue: '#3a7d44' })
    await store().openMap(1)
    await undo()
    const back = await stored(1)
    expect(back?.icon).toBeUndefined()
    expect(back?.hue).toBeUndefined()
  })

  it('removes a map (no backup, as a layout), opens the next, and its undo puts it back', async () => {
    await db.maps.bulkAdd([mapRow(1), mapRow(2)])
    await store().load()
    const backups = await db.backups.count()
    expect(await store().removeMap(1)).toBe(true)
    expect(await db.backups.count()).toBe(backups)
    expect(await stored(1)).toBeUndefined()
    expect(store().openMapId).toBe(2)
    expect(useUndoStore.getState().undoStack.at(-1)?.description).toBe('Removed map “Map 1”')
    await undo()
    expect(await stored(1)).toEqual(mapRow(1))
    expect(store().maps.map((m) => m.id)).toEqual([1, 2])
    await redo()
    expect(await stored(1)).toBeUndefined()
  })

  it('reorders the maps as one step', async () => {
    await db.maps.bulkAdd([mapRow(1), mapRow(2), mapRow(3)])
    await store().load()
    expect(await store().reorderMaps([3, 1, 2])).toBe(true)
    expect(store().maps.map((m) => m.id)).toEqual([3, 1, 2])
    expect((await db.maps.orderBy('sortOrder').toArray()).map((m) => m.id)).toEqual([3, 1, 2])
    await undo()
    expect(store().maps.map((m) => m.id)).toEqual([1, 2, 3])
  })
})

describe('editing the open map', () => {
  beforeEach(async () => {
    await db.maps.bulkAdd([mapRow(1), mapRow(2)])
    await store().load()
  })

  it('writes an edit at once and records it as one step; undo and redo write the documents back', async () => {
    const id = store().addNode({ text: 'Gamma' })
    expect(id).toBe('n1')
    expect(store().maps[0]?.nodes.map((n) => n.text)).toEqual(['Alpha', 'Beta', 'Gamma'])
    const after = await stored(1)
    expect(after?.nodes.map((n) => n.text)).toEqual(['Alpha', 'Beta', 'Gamma'])
    expect(after!.modifiedAt.getTime()).toBeGreaterThan(T0.getTime())
    expect(useUndoStore.getState().undoStack.at(-1)?.description).toBe('Added item')
    await undo()
    expect(await stored(1)).toEqual(mapRow(1))
    expect(store().maps[0]).toEqual(mapRow(1))
    await redo()
    expect((await stored(1))?.nodes.map((n) => n.text)).toEqual(['Alpha', 'Beta', 'Gamma'])
  })

  it('changes nothing, and records nothing, for an edit that changes nothing', async () => {
    expect(store().edit('Nothing', (doc) => doc)).toBe(false)
    expect(store().setNodeText('a', 'Alpha')).toBe(false)
    expect(store().moveNode('a', { parentId: 'a' })).toBe(false)
    expect(useUndoStore.getState().undoStack).toEqual([])
  })

  it('merges words typed into one item into one step', async () => {
    store().setNodeText('a', 'A')
    store().setNodeText('a', 'Al')
    store().setNodeText('a', 'Alp')
    expect(useUndoStore.getState().undoStack).toHaveLength(1)
    expect((await stored(1))?.nodes[0]?.text).toBe('Alp')
    await undo()
    expect((await stored(1))?.nodes[0]?.text).toBe('Alpha')
  })

  it('names each step in words, with Remove for a removal', () => {
    store().removeNode('b')
    expect(store().linkItems({ from: 'a', to: 'n9' })).toEqual({ refused: 'missing' })
    store().addNode({ role: 'part', text: 'Box' })
    const names = useUndoStore.getState().undoStack.map((e) => e.description)
    expect(names).toEqual(['Removed “Beta”', 'Added box'])
  })

  it('links two items as one step, the label typed straight after joining it; one pair, one line', async () => {
    expect(store().linkItems({ from: 'a', to: 'b' })).toEqual({ id: 'l1' })
    expect(store().setLinkLabel('l1', ' blocks ')).toBe(true)
    const steps = useUndoStore.getState().undoStack
    expect(steps.map((e) => e.description)).toEqual(['Connected “Alpha” to “Beta”'])
    expect((await stored(1))?.links).toEqual([{ id: 'l1', from: 'a', to: 'b', label: 'blocks' }])
    expect(store().linkItems({ from: 'b', to: 'a', arrow: true })).toEqual({ refused: 'linked' })
    expect(store().linkItems({ from: 'a', to: 'a' })).toEqual({ refused: 'self' })
    await undo()
    expect((await stored(1))?.links).toEqual([])
    await redo()
    expect((await stored(1))?.links).toEqual([{ id: 'l1', from: 'a', to: 'b', label: 'blocks' }])
  })

  it('makes a labeled line an arrow, either way, with its label as one step; the newest line’s own step takes it in', async () => {
    store().linkItems({ from: 'a', to: 'b' })
    expect(store().pointLink('l1', 'b', 'depends on')).toBe(true)
    // The field writes what was typed again as it closes: no change, no step.
    store().setLinkLabel('l1', 'depends on')
    expect(useUndoStore.getState().undoStack.map((e) => e.description)).toEqual(['Connected “Alpha” to “Beta”'])
    expect((await stored(1))?.links).toEqual([{ id: 'l1', from: 'b', to: 'a', label: 'depends on', arrow: true, style: 'dashed' }])
    store().setLinkEnds('l1', 'none')
    expect(store().pointLink('l1', 'a', 'needs')).toBe(true)
    expect(useUndoStore.getState().undoStack.at(-1)?.description).toBe('Made an arrow from “Alpha” to “Beta”')
    await undo()
    expect((await stored(1))?.links).toEqual([{ id: 'l1', from: 'b', to: 'a', label: 'depends on' }])
  })

  it('changes a line’s look and removes it, each one step named in words', async () => {
    store().linkItems({ from: 'a', to: 'b' })
    expect(store().setLinkEnds('l1', 'end')).toBe(true)
    expect(store().setLinkStyle('l1', 'dotted')).toBe(true)
    expect(store().setLinkColor('l1', '#e07a9a')).toBe(true)
    expect(store().reverseLink('l1')).toBe(true)
    expect(store().removeLink('l1')).toBe(true)
    expect(useUndoStore.getState().undoStack.map((e) => e.description)).toEqual([
      'Connected “Alpha” to “Beta”',
      'Gave the line between “Alpha” and “Beta” a head at its end',
      'Made the arrow from “Alpha” to “Beta” dotted',
      'Changed the color of the arrow from “Alpha” to “Beta”',
      'Reversed the arrow from “Alpha” to “Beta”',
      'Removed the arrow from “Beta” to “Alpha”',
    ])
    await undo()
    expect((await stored(1))?.links).toEqual([{ id: 'l1', from: 'b', to: 'a', arrow: true, style: 'dotted', color: '#e07a9a' }])
  })

  it('a color dragged in the picker is one step', () => {
    store().linkItems({ from: 'a', to: 'b' })
    store().setLinkColor('l1', '#111111', 'drag')
    store().setLinkColor('l1', '#222222', 'drag')
    expect(useUndoStore.getState().undoStack).toHaveLength(2)
  })

  it('links a part, kept to the sides asked for; moves an end, refusing a part and what is inside it', async () => {
    store().setNodeRole('b', 'part')
    expect(store().linkItems({ from: 'a', to: 'b', fromSide: 'right', toSide: 'top' })).toEqual({ id: 'l1' })
    expect((await stored(1))?.links).toEqual([{ id: 'l1', from: 'a', to: 'b', fromSide: 'right', toSide: 'top' }])
    expect(store().moveLinkEnd('l1', 'to', 'b', 'left')).toBe(true)
    expect(store().moveLinkEnd('l1', 'to', 'a', null)).toEqual({ refused: 'self' })
  })

  it('removing an item takes its lines; one undo brings both back', async () => {
    store().linkItems({ from: 'a', to: 'b', arrow: true })
    store().removeNode('b')
    expect((await stored(1))?.links).toEqual([])
    await undo()
    const back = await stored(1)
    expect(back?.nodes.map((n) => n.id)).toEqual(['a', 'b'])
    expect(back?.links).toEqual([{ id: 'l1', from: 'a', to: 'b', arrow: true }])
  })

  it('a duplicated map keeps its lines', async () => {
    store().linkItems({ from: 'a', to: 'b' })
    const id = await store().duplicateMap(1, 'Copy')
    expect(store().maps.find((m) => m.id === id)?.links).toEqual([{ id: 'l1', from: 'a', to: 'b' }])
  })

  it('refuses an undo while another map is open; the step stays', async () => {
    store().setNodeText('a', 'Changed')
    store().openMap(2)
    await undo()
    expect(useUndoStore.getState().snackbar?.description).toBe('Open map “Map 1” to undo: Edited item.')
    expect(useUndoStore.getState().undoStack).toHaveLength(1)
    store().openMap(1)
    await undo()
    expect((await stored(1))?.nodes[0]?.text).toBe('Alpha')
  })

  it('drops an undo whose map is gone', async () => {
    store().setNodeText('a', 'Changed')
    await settleModuleWork()
    // Gone with no step of its own (as a map another tab removed would be).
    useMapsStore.setState({ maps: store().maps.filter((m) => m.id !== 1) })
    await undo()
    expect(useUndoStore.getState().snackbar?.description).toBe('Can’t undo: Edited item — its map is gone.')
    expect(useUndoStore.getState().undoStack).toEqual([])
  })

  it('keeps the drawing and a fold as view state: written, never a step, and kept by an undo', async () => {
    store().setNodeText('a', 'Changed')
    store().setView('canvas')
    store().setNodeFolded('a', true)
    expect(useUndoStore.getState().undoStack).toHaveLength(1)
    expect(await stored(1)).toMatchObject({ view: 'canvas' })
    expect((await stored(1))?.nodes[0]?.folded).toBe(true)
    await undo()
    expect((await stored(1))?.view).toBe('canvas')
    expect((await stored(1))?.nodes[0]).toMatchObject({ text: 'Alpha', folded: true })
  })

  it('an edit made while an undo is being written is kept, and is a step of its own', async () => {
    store().setNodeText('a', 'Changed')
    await settleModuleWork()
    const undoing = undo()
    // Shown at once; its write is still under way.
    expect(store().maps[0]?.nodes[0]?.text).toBe('Alpha')
    store().setNodeText('b', 'Typed meanwhile')
    await undoing
    const both = ['Alpha', 'Typed meanwhile']
    expect(store().maps[0]?.nodes.map((n) => n.text)).toEqual(both)
    expect((await stored(1))?.nodes.map((n) => n.text)).toEqual(both)
    // The redo it made stale is gone: it would have written over the words.
    expect(useUndoStore.getState().redoStack).toEqual([])
    await undo()
    expect((await stored(1))?.nodes.map((n) => n.text)).toEqual(['Alpha', 'Beta'])
  })

  it('an edit made while a type is being removed is kept', async () => {
    const kindId = await store().addKind({ name: 'Idea', color: '#4fb286', icon: 'idea' })
    if (kindId === null) throw new Error('no type')
    store().setNodeKind('a', kindId)
    await settleModuleWork()
    const removing = store().removeKind(kindId)
    store().setNodeText('b', 'Typed meanwhile')
    await removing
    expect((await stored(1))?.nodes[1]?.text).toBe('Typed meanwhile')
    expect(store().maps[0]?.nodes[1]?.text).toBe('Typed meanwhile')
    expect((await stored(1))?.nodes[0]?.kindId).toBeUndefined()
  })

  it('edits a map that isn’t the open one, when asked to', async () => {
    expect(store().edit('Edited item', (doc) => ({ ...doc, name: 'Elsewhere' }), { mapId: 2 })).toBe(true)
    expect((await stored(2))?.name).toBe('Elsewhere')
    expect((await stored(1))?.name).toBe('Map 1')
  })

  it('a full map takes no more items or lines, and says so', async () => {
    const nodes: MapDoc['nodes'] = Array.from({ length: MAP_NODE_LIMIT }, (_, i) => ({ id: `n${i + 1}`, parentId: null, order: i, role: 'item', text: String(i) }))
    useMapsStore.setState({ maps: [mapRow(1, { nodes })], openMapId: 1 })
    expect(store().addNode({ text: 'One more' })).toBeNull()
    expect(store().maps[0]?.nodes).toHaveLength(MAP_NODE_LIMIT)
    expect(useUndoStore.getState().snackbar?.description).toBe('Nothing was added: a map holds at most 2,000 items. Start another map for more.')
    expect(useUndoStore.getState().undoStack).toEqual([])
    expect(store().addTasks([{ id: 9, title: 'A task' }], { parentId: null })).toEqual([])
    // What is there can still be changed and removed.
    expect(store().setNodeText('n1', 'Changed')).toBe(true)
    expect(store().removeNode('n2')).toBe(true)
    expect(store().addNode({ text: 'Room again' })).not.toBeNull()
  })

  it('Collapse all and Expand all are one quiet write each: no step, no undo bar', async () => {
    store().addNode({ parentId: 'a', text: 'Under alpha' })
    const steps = useUndoStore.getState().undoStack.length
    const bar = useUndoStore.getState().snackbar
    store().setAllFolded(true)
    expect((await stored(1))?.nodes.find((n) => n.id === 'a')?.folded).toBe(true)
    store().setAllFolded(false)
    expect((await stored(1))?.nodes.some((n) => n.folded)).toBe(false)
    expect(useUndoStore.getState().undoStack).toHaveLength(steps)
    expect(useUndoStore.getState().snackbar).toBe(bar)
  })

  it('a task sits in one place on one map: placing it takes it from another map, all one step', async () => {
    await settleModuleWork()
    useMapsStore.setState({ maps: store().maps.map((m) => (m.id === 2 ? { ...m, nodes: m.nodes.map((n) => (n.id === 'a' ? { ...n, taskId: 9 } : n)) } : m)) })
    await db.maps.put(store().maps[1]!)
    expect(store().setNodeTask('b', 9, 'Made a task')).toBe(true)
    expect((await stored(1))?.nodes[1]?.taskId).toBe(9)
    expect((await stored(2))?.nodes[0]).toEqual({ id: 'a', parentId: null, order: 0, role: 'item', text: 'Alpha' })
    expect(useUndoStore.getState().undoStack).toHaveLength(1)
    await undo()
    expect((await stored(1))?.nodes[1]?.taskId).toBeUndefined()
    expect((await stored(2))?.nodes[0]?.taskId).toBe(9)
  })

  it('lets go of tasks that are gone on every map, as no step', async () => {
    useMapsStore.setState({ maps: store().maps.map((m) => ({ ...m, nodes: m.nodes.map((n) => ({ ...n, taskId: m.id === 1 ? (n.id === 'a' ? 3 : 4) : (n.id === 'a' ? 5 : 6) })) })) })
    store().syncTasks(new Map([[3, 'Alpha'], [5, 'Alpha']]))
    expect((await stored(1))?.nodes.map((n) => n.taskId)).toEqual([3, undefined])
    expect((await stored(2))?.nodes.map((n) => n.taskId)).toEqual([5, undefined])
    expect((await stored(1))?.nodes[1]?.text).toBe('Beta')
    expect(useUndoStore.getState().undoStack).toEqual([])
  })

  it('a task let go comes back to the same item when it returns (its delete undone)', async () => {
    useMapsStore.setState({ maps: store().maps.map((m) => (m.id === 1 ? { ...m, nodes: m.nodes.map((n) => (n.id === 'b' ? { ...n, taskId: 4 } : n)) } : m)) })
    store().syncTasks(new Map())
    expect((await stored(1))?.nodes[1]?.taskId).toBeUndefined()
    store().syncTasks(new Map([[4, 'Beta']]))
    expect((await stored(1))?.nodes[1]?.taskId).toBe(4)
  })

  it('keeps a task item’s words a copy of its title, and a task in its first place only, as no step', async () => {
    useMapsStore.setState({ maps: store().maps.map((m) => ({ ...m, nodes: m.nodes.map((n) => (n.id === 'a' ? { ...n, taskId: 7 } : n)) })) })
    store().syncTasks(new Map([[7, 'Renamed']]))
    expect((await stored(1))?.nodes[0]).toMatchObject({ taskId: 7, text: 'Renamed' })
    expect((await stored(2))?.nodes[0]).toEqual({ id: 'a', parentId: null, order: 0, role: 'item', text: 'Alpha' })
    expect(useUndoStore.getState().undoStack).toEqual([])
  })

  it('does nothing from a replace’s start until the maps are read again', async () => {
    useMapsStore.setState({ maps: store().maps.map((m) => ({ ...m, nodes: m.nodes.map((n) => (n.id === 'a' ? { ...n, taskId: 7 } : n)) })) })
    await settleModuleWork()
    const release = beginReplaceHold()
    await settleBeforeReplace()
    release()
    store().syncTasks(new Map())
    expect(store().maps[0]?.nodes[0]?.taskId).toBe(7)
    await store().load()
    expect(store().maps[0]?.nodes[0]?.taskId).toBeUndefined()
  })

  it('a replace that fails before writing turns the sync back on as it ends', async () => {
    const stop = reloadMapsOnReplace()
    await db.maps.put({ ...mapRow(1), nodes: mapRow(1).nodes.map((n) => (n.id === 'a' ? { ...n, taskId: 7 } : n)) })
    await store().load()
    await expect(replaceData('import', { backup: 'best-effort', write: () => Promise.reject(new Error('disk full')) })).rejects.toThrow('disk full')
    // Nothing was replaced and the maps were not read again: a task gone since is let go as before.
    store().syncTasks(new Map())
    expect((await stored(1))?.nodes[0]?.taskId).toBeUndefined()
    stop()
  })

  it('a replace that writes keeps the sync off until the maps are read again', async () => {
    const stop = reloadMapsOnReplace()
    let readAgain = false
    const original = store().reloadAfterReplace
    useMapsStore.setState({
      reloadAfterReplace: async () => {
        // During Maps' reload, before the maps are read: still off.
        store().syncTasks(new Map())
        readAgain = (await stored(1))?.nodes[0]?.taskId === 7
        await original()
      },
    })
    await db.maps.put({ ...mapRow(1), nodes: mapRow(1).nodes.map((n) => (n.id === 'a' ? { ...n, taskId: 7 } : n)) })
    await store().load()
    expect(await replaceData('import', { backup: 'best-effort', write: () => Promise.resolve() })).toMatchObject({ status: 'done' })
    expect(readAgain).toBe(true)
    stop()
  })

  it('brings tasks onto the map as one step: a new item, or the item it is on this map moved; another map lets go', async () => {
    useMapsStore.setState({ maps: store().maps.map((m) => ({ ...m, nodes: m.nodes.map((n) => (n.id === 'b' ? { ...n, taskId: m.id === 1 ? 8 : 9 } : n)) })) })
    store().addNode({ role: 'part', text: 'Part', at: { x: 0, y: 0 } })
    const partId = store().maps[0]?.nodes.find((n) => n.text === 'Part')?.id ?? ''
    useUndoStore.getState().clear()
    const ids = store().addTasks([{ id: 8, title: 'Beta' }, { id: 9, title: 'Nine' }], { parentId: partId })
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe('b')
    const one = await stored(1)
    expect(one?.nodes.find((n) => n.id === 'b')?.parentId).toBe(partId)
    expect(one?.nodes.find((n) => n.taskId === 9)).toMatchObject({ parentId: partId, text: 'Nine' })
    expect((await stored(2))?.nodes[1]?.taskId).toBeUndefined()
    expect(useUndoStore.getState().undoStack).toHaveLength(1)
    await undo()
    expect((await stored(2))?.nodes[1]?.taskId).toBe(9)
    expect((await stored(1))?.nodes.find((n) => n.id === 'b')?.parentId).toBeNull()
  })

  it('refuses edits while a data replace holds writes', async () => {
    const release = beginReplaceHold()
    expect(store().addNode({ text: 'Held' })).toBeNull()
    expect(store().renameMap(1, 'Held')).toBe(false)
    release()
    expect((await stored(1))?.nodes).toHaveLength(2)
  })
})

describe('dates and timelines', () => {
  beforeEach(async () => {
    await db.maps.add(mapRow(1, {
      nodes: [
        { id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 } },
        { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'Alpha' },
        { id: 'q', parentId: null, order: 1, role: 'part', text: 'Supplies', at: { x: 400, y: 0 } },
      ],
    }))
    await store().load()
  })
  const names = () => useUndoStore.getState().undoStack.map((e) => e.description)
  const nodeOf = async (id: string) => (await stored(1))?.nodes.find((n) => n.id === id)

  it('sets and clears an item’s dates, one named step each; undo puts them back', async () => {
    expect(store().setNodeDates('a', '2027-01-04', '2027-01-08')).toBe(true)
    expect(await nodeOf('a')).toMatchObject({ start: '2027-01-04', end: '2027-01-08' })
    expect(store().setNodeDates('a', '2027-01-04', '2027-01-08')).toBe(false)
    expect(store().setNodeDates('a', null, null)).toBe(true)
    expect((await nodeOf('a'))?.start).toBeUndefined()
    expect(names()).toEqual(['Set the dates of “Alpha”', 'Cleared the dates of “Alpha”'])
    await undo()
    expect(await nodeOf('a')).toMatchObject({ start: '2027-01-04', end: '2027-01-08' })
  })

  it('a timeline’s window: a scale, a move along and Fit again are one named step each; the same window is no step', async () => {
    const id = store().addTimeline({ x: 0, y: 300 }) ?? ''
    expect(store().setTimelineSpan(id, { scale: 'months', start: '2027-01-04' })).toBe(true)
    expect((await nodeOf(id))?.span).toEqual({ scale: 'months', start: '2027-01-04' })
    expect(store().setTimelineSpan(id, { scale: 'months', start: '2027-01-04' })).toBe(false)
    expect(store().setTimelineSpan(id, { scale: 'months', start: '2027-02-01' })).toBe(true)
    expect(store().setTimelineSpan(id, { scale: 'weeks', start: '2027-02-01' })).toBe(true)
    expect(store().setTimelineSpan(id, null)).toBe(true)
    expect((await nodeOf(id))?.span).toBeUndefined()
    expect(names()).toEqual(['Added timeline', 'Changed the scale of “Timeline”', 'Moved the dates of “Timeline”', 'Changed the scale of “Timeline”', 'Changed the scale of “Timeline”'])
    await undo()
    expect((await nodeOf(id))?.span).toEqual({ scale: 'weeks', start: '2027-02-01' })
  })

  it('a new timeline is one step; Shows › toggles are one step each; Remove takes it alone', async () => {
    const id = store().addTimeline({ x: 10.4, y: 300.6 })
    expect(await nodeOf(id ?? '')).toEqual({ id, parentId: null, order: 2, role: 'timeline', text: 'Timeline', at: { x: 10, y: 301 } })
    store().setTimelineShown(id ?? '', { part: 'q' }, false)
    expect((await nodeOf(id ?? ''))?.shows).toEqual({ parts: ['p'], loose: true })
    store().removeNode(id ?? '')
    expect(await nodeOf(id ?? '')).toBeUndefined()
    expect((await stored(1))?.nodes).toHaveLength(3)
    expect(names()).toEqual(['Added timeline', 'Changed what “Timeline” shows', 'Removed “Timeline”'])
    await undo()
    expect((await nodeOf(id ?? ''))?.shows).toEqual({ parts: ['p'], loose: true })
    await undo()
    expect((await nodeOf(id ?? ''))?.shows).toBeUndefined()
  })
})

describe('a part shown as a table', () => {
  beforeEach(async () => {
    await db.maps.add(mapRow(1, {
      nodes: [
        { id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 } },
        { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'Alpha' },
      ],
    }))
    await store().load()
  })
  const names = () => useUndoStore.getState().undoStack.map((e) => e.description)
  const nodeOf = async (id: string) => (await stored(1))?.nodes.find((n) => n.id === id)

  it('never gives the id of a removed column, item or line again, even once nothing left has a higher one', () => {
    const c1 = store().addColumn('p') ?? ''
    const c2 = store().addColumn('p') ?? ''
    store().removeColumn('p', c2)
    const c3 = store().addColumn('p') ?? ''
    expect(new Set([c1, c2, c3]).size).toBe(3)

    const item = store().addNode({ parentId: 'p' }) ?? ''
    const link = () => store().maps[0]?.links.at(-1)?.id
    store().edit('Line', (d) => addLink(d, { from: 'p', to: item }).doc)
    const line = link()
    store().removeNode(item)
    const next = store().addNode({ parentId: 'p' }) ?? ''
    expect(next).not.toBe(item)
    store().edit('Line', (d) => addLink(d, { from: 'p', to: next }).doc)
    expect(line).toBeDefined()
    expect(link()).not.toBe(line)
  })

  it('Show as, a column added, renamed, moved and removed, each one named step; undo puts each back', async () => {
    expect(store().showAs('p', 'table')).toBe(true)
    const c1 = store().addColumn('p') ?? ''
    const c2 = store().addColumn('p') ?? ''
    store().renameColumn('p', c1, 'Owner')
    store().moveColumn('p', c1, 1)
    expect((await nodeOf('p'))?.columns).toEqual([{ id: c2, name: 'Column 2' }, { id: c1, name: 'Owner' }])
    store().setCell('a', c1, 'Me')
    store().removeColumn('p', c1)
    expect((await nodeOf('p'))?.columns).toEqual([{ id: c2, name: 'Column 2' }])
    expect((await nodeOf('a'))?.cells).toBeUndefined()
    expect(names()).toEqual([
      'Showed “Plan” as a table',
      'Added a column to “Plan”',
      'Added a column to “Plan”',
      'Renamed a column of “Plan”',
      'Moved a column of “Plan”',
      'Edited a cell of “Alpha”',
      'Removed column “Owner” from “Plan”',
    ])
    await undo()
    expect((await nodeOf('a'))?.cells).toEqual({ [c1]: 'Me' })
    // Back to a list keeps the columns.
    store().showAs('p', 'box')
    expect(await nodeOf('p')).toMatchObject({ columns: [{ id: c2, name: 'Column 2' }, { id: c1, name: 'Owner' }] })
    expect((await nodeOf('p'))?.form).toBeUndefined()
  })

  it('a column’s formula set, changed and taken off, each one named step; a rename keeps it reading', async () => {
    store().showAs('p', 'table')
    const c1 = store().addColumn('p') ?? ''
    const c2 = store().addColumn('p') ?? ''
    store().renameColumn('p', c1, 'Hours')
    store().renameColumn('p', c2, 'Cost')
    const before = names().length
    expect(store().setColumnFormula('p', c2, 'Hours * 40')).toBe(true)
    expect((await nodeOf('p'))?.columns).toEqual([{ id: c1, name: 'Hours' }, { id: c2, name: 'Cost', formula: '=Hours * 40' }])
    // Unchanged: no step.
    expect(store().setColumnFormula('p', c2, '=Hours * 40')).toBe(false)
    store().renameColumn('p', c1, 'Time')
    expect((await nodeOf('p'))?.columns?.[1]?.formula).toBe('=Time * 40')
    expect(store().setColumnFormula('p', c2, '')).toBe(true)
    expect((await nodeOf('p'))?.columns).toEqual([{ id: c1, name: 'Time' }, { id: c2, name: 'Cost' }])
    expect(names().slice(before)).toEqual([
      'Set the formula of column “Cost”',
      'Renamed a column of “Plan”',
      'Removed the formula of column “Cost”',
    ])
    await undo()
    await undo()
    expect((await nodeOf('p'))?.columns).toEqual([{ id: c1, name: 'Hours' }, { id: c2, name: 'Cost', formula: '=Hours * 40' }])
    await undo()
    expect((await nodeOf('p'))?.columns).toEqual([{ id: c1, name: 'Hours' }, { id: c2, name: 'Cost' }])
  })

  it('a column’s options set, added to, reordered, renamed and removed, each one named step', async () => {
    store().showAs('p', 'table')
    const c1 = store().addColumn('p') ?? ''
    store().renameColumn('p', c1, 'Shelf')
    store().setCell('a', c1, 'top')
    const before = names().length
    expect(store().setColumnOptions('p', c1, ['Top', 'Floor'])).toBe(true)
    expect(store().setColumnOptions('p', c1, ['Top', 'Floor'])).toBe(false)
    store().setColumnOptions('p', c1, ['Top', 'Floor', 'Middle'])
    store().setColumnOptions('p', c1, ['Top', 'Middle', 'Floor'])
    expect(store().renameColumnOption('p', c1, 'Top', 'Upper')).toBe(true)
    expect((await nodeOf('p'))?.columns).toEqual([{ id: c1, name: 'Shelf', options: ['Upper', 'Middle', 'Floor'] }])
    // The cell that held it, in any case, holds the new name.
    expect((await nodeOf('a'))?.cells).toEqual({ [c1]: 'Upper' })
    // A rename to another option's name is none.
    expect(store().renameColumnOption('p', c1, 'Upper', 'floor')).toBe(false)
    store().setColumnOptions('p', c1, ['Upper', 'Floor'])
    store().setColumnOptions('p', c1, ['Lower', 'Higher'])
    store().setColumnOptions('p', c1, null)
    expect((await nodeOf('p'))?.columns).toEqual([{ id: c1, name: 'Shelf' }])
    expect((await nodeOf('a'))?.cells).toEqual({ [c1]: 'Upper' })
    expect(names().slice(before)).toEqual([
      'Set the options of column “Shelf”',
      'Added option “Middle” to column “Shelf”',
      'Reordered the options of column “Shelf”',
      'Renamed option “Top” to “Upper”',
      'Removed option “Middle” from column “Shelf”',
      'Changed the options of column “Shelf”',
      'Removed the options of column “Shelf”',
    ])
    // Undoing the rename puts the cell back too.
    await undo()
    await undo()
    await undo()
    await undo()
    expect((await nodeOf('p'))?.columns).toEqual([{ id: c1, name: 'Shelf', options: ['Top', 'Middle', 'Floor'] }])
    expect((await nodeOf('a'))?.cells).toEqual({ [c1]: 'top' })
  })

  it('a rename with the list found sets the options in the same step', async () => {
    store().showAs('p', 'table')
    const c1 = store().addColumn('p') ?? ''
    store().setCell('a', c1, 'top')
    const before = names().length
    expect(store().renameColumnOption('p', c1, 'top', 'Top', ['top'])).toBe(true)
    expect((await nodeOf('p'))?.columns?.[0]?.options).toEqual(['Top'])
    expect((await nodeOf('a'))?.cells).toEqual({ [c1]: 'Top' })
    expect(names().slice(before)).toEqual(['Renamed option “top” to “Top”'])
    await undo()
    expect((await nodeOf('p'))?.columns?.[0]?.options).toBeUndefined()
    expect((await nodeOf('a'))?.cells).toEqual({ [c1]: 'top' })
  })

  it('a column’s colors set and taken off, each one step; edits under one key are one', async () => {
    store().showAs('p', 'table')
    const c1 = store().addColumn('p') ?? ''
    store().renameColumn('p', c1, 'Weight')
    const before = names().length
    const rules = (value: string) => ({ kind: 'rules' as const, rules: [{ test: 'atLeast' as const, value, color: '#4fb286' }] })
    expect(store().setColumnColors('p', c1, rules('1'), 'typing')).toBe(true)
    expect(store().setColumnColors('p', c1, rules('12'), 'typing')).toBe(true)
    expect(store().setColumnColors('p', c1, rules('12'), 'typing')).toBe(false)
    expect((await nodeOf('p'))?.columns).toEqual([{ id: c1, name: 'Weight', colors: rules('12') }])
    expect(store().setColumnColors('p', c1, { kind: 'scale', low: '#5b8def', high: '#e9a23b' })).toBe(true)
    expect(store().setColumnColors('p', c1, null)).toBe(true)
    expect((await nodeOf('p'))?.columns).toEqual([{ id: c1, name: 'Weight' }])
    expect(names().slice(before)).toEqual([
      'Changed the colors of column “Weight”',
      'Changed the colors of column “Weight”',
      'Removed the colors of column “Weight”',
    ])
    await undo()
    await undo()
    expect((await nodeOf('p'))?.columns?.[0]?.colors).toEqual(rules('12'))
    await undo()
    expect((await nodeOf('p'))?.columns?.[0]?.colors).toBeUndefined()
  })

  it('a table sorted by a column is one step, named for the table and the column; undo puts the rows back', async () => {
    store().showAs('p', 'table')
    const c1 = store().addColumn('p') ?? ''
    store().renameColumn('p', c1, 'Weight')
    const b = store().addNode({ parentId: 'p', text: 'Beta' }) ?? ''
    store().setCell('a', c1, '9')
    store().setCell(b, c1, '2')
    const order = async () => (await stored(1))?.nodes.filter((n) => n.parentId === 'p').sort((x, y) => x.order - y.order).map((n) => n.text)
    const before = names().length
    expect(store().sortGrid('p', { columnId: c1 }, 'asc')).toBe(true)
    expect(await order()).toEqual(['Beta', 'Alpha'])
    // Already in place: no step.
    expect(store().sortGrid('p', { columnId: c1 }, 'asc')).toBe(false)
    expect(store().sortGrid('p', 'item', 'asc')).toBe(true)
    expect(await order()).toEqual(['Alpha', 'Beta'])
    expect(store().sortGrid('p', 'start', 'desc', new Map([[b, { start: '2027-01-05' }]]))).toBe(true)
    expect(await order()).toEqual(['Beta', 'Alpha'])
    expect(store().sortGrid('p', 'end', 'asc')).toBe(false)
    expect(names().slice(before)).toEqual(['Sorted “Plan” by Weight', 'Sorted “Plan” by Item', 'Sorted “Plan” by Start'])
    await undo()
    expect(await order()).toEqual(['Alpha', 'Beta'])
  })

  it('typing in one cell merges into one step', async () => {
    store().showAs('p', 'table')
    const c1 = store().addColumn('p') ?? ''
    store().setCell('a', c1, 'M')
    store().setCell('a', c1, 'Me')
    expect(names().filter((n) => n.startsWith('Edited a cell'))).toHaveLength(1)
    await undo()
    expect((await nodeOf('a'))?.cells).toBeUndefined()
  })
})

describe('a chart', () => {
  beforeEach(async () => {
    await db.maps.add(mapRow(1, {
      view: 'canvas',
      nodes: [
        { id: 'p', parentId: null, order: 0, role: 'part', text: 'Beds', at: { x: 0, y: 0 }, form: 'grid', columns: [{ id: 'c1', name: 'Rows' }, { id: 'c2', name: 'Yield' }, { id: 'c3', name: 'Load', formula: '=Rows * Yield', colors: { kind: 'rules', rules: [{ test: 'atLeast', value: '6', color: '#e07a9a' }] } }] },
        { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'Alpha', cells: { c1: '2', c2: '3' } },
      ],
    }))
    await store().load()
  })

  const names = () => useUndoStore.getState().undoStack.map((e) => e.description)
  const nodeOf = async (id: string) => (await stored(1))?.nodes.find((n) => n.id === id)

  it('a new chart is one step, reading the map’s one table; each pick is one named step; undo puts each back', async () => {
    const id = store().addChart({ x: 10.4, y: 300.6 }) ?? ''
    expect(await nodeOf(id)).toEqual({ id, parentId: null, order: 1, role: 'chart', text: 'Chart', at: { x: 10, y: 301 }, reads: 'p', chart: { x: 'c1', y: 'c2' } })
    expect(store().setChartColumn(id, 'x', 'c2')).toBe(true)
    expect(store().setChartColumn(id, 'y', 'c1')).toBe(true)
    expect(store().setChartColumn(id, 'colorBy', 'c3')).toBe(true)
    expect(store().setChartBands(id, { x: 2, y: 2 })).toBe(true)
    expect(store().setChartColumn(id, 'shadeBy', 'c3')).toBe(true)
    expect(store().setChartCorner(id, 0, 'Thin')).toBe(true)
    expect((await nodeOf(id))?.chart).toEqual({ x: 'c2', y: 'c1', colorBy: 'c3', bands: { x: 2, y: 2 }, shadeBy: 'c3', corners: ['Thin', '', '', ''] })
    expect(store().setChartBands(id, null)).toBe(true)
    expect(store().setChartTable(id, null)).toBe(true)
    expect(await nodeOf(id)).toEqual({ id, parentId: null, order: 1, role: 'chart', text: 'Chart', at: { x: 10, y: 301 }, chart: { corners: ['Thin', '', '', ''] } })
    expect(names()).toEqual([
      'Added chart',
      'Changed what “Chart” draws across',
      'Changed what “Chart” draws up',
      'Changed what colors “Chart”',
      'Set the bands of “Chart”',
      'Changed what shades “Chart”',
      'Named a corner of “Chart”',
      'Removed the bands of “Chart”',
      'Changed the table of “Chart”',
    ])
    await undo()
    expect((await nodeOf(id))?.reads).toBe('p')
    await undo()
    expect((await nodeOf(id))?.chart?.bands).toEqual({ x: 2, y: 2 })
    await redo()
    expect((await nodeOf(id))?.chart?.bands).toBeUndefined()
  })

  it('a pick that changes nothing is no step; Remove takes the chart alone and undo brings it back', async () => {
    const id = store().addChart({ x: 0, y: 300 }) ?? ''
    expect(store().setChartColumn(id, 'x', 'c1')).toBe(false)
    expect(store().setChartColumn(id, 'shadeBy', 'c1')).toBe(false)
    expect(store().setChartBands(id, null)).toBe(false)
    expect(store().setChartTable(id, 'p')).toBe(false)
    expect(store().setChartCorner(id, 2, '')).toBe(false)
    store().removeNode(id)
    expect(await nodeOf(id)).toBeUndefined()
    expect((await stored(1))?.nodes).toHaveLength(2)
    expect(names()).toEqual(['Added chart', 'Removed “Chart”'])
    await undo()
    expect(await nodeOf(id)).toMatchObject({ role: 'chart', reads: 'p' })
  })

  it('no line is made to a chart', async () => {
    const id = store().addChart({ x: 0, y: 300 }) ?? ''
    expect(store().linkItems({ from: 'a', to: id })).toEqual({ refused: 'chart' })
    expect((await stored(1))?.links).toEqual([])
  })
})

describe('a board', () => {
  beforeEach(async () => {
    await db.maps.add(mapRow(1, {
      view: 'canvas',
      nodes: [
        { id: 'p', parentId: null, order: 0, role: 'part', text: 'Beds', at: { x: 0, y: 0 }, form: 'grid', columns: [{ id: 'c1', name: 'Rows' }, { id: 'c2', name: 'Stage', options: ['Sown', 'Picked'] }, { id: 'c3', name: 'Bed', options: ['North', 'South'] }] },
        { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'Alpha', cells: { c1: '2', c2: 'Sown' } },
        { id: 'h', parentId: 'p', order: 1, role: 'part', text: 'Herbs' },
        { id: 'z', parentId: 'h', order: 0, role: 'item', text: 'Zeta', cells: { c2: 'Sown' } },
      ],
    }))
    await store().load()
  })

  const names = () => useUndoStore.getState().undoStack.map((e) => e.description)
  const nodeOf = async (id: string) => (await stored(1))?.nodes.find((n) => n.id === id)

  it('a new board is one step, reading the map’s one table; each pick is one named step; undo puts each back', async () => {
    const id = store().addBoard({ x: 10.4, y: 300.6 }) ?? ''
    expect(await nodeOf(id)).toEqual({ id, parentId: null, order: 1, role: 'board', text: 'Board', at: { x: 10, y: 301 }, reads: 'p', board: { lanes: 'c2' } })
    expect(store().setBoardLanes(id, 'c3')).toBe(true)
    expect(store().setBoardRows(id, 'none')).toBe(true)
    expect((await nodeOf(id))?.board).toEqual({ lanes: 'c3', rows: 'none' })
    expect(store().setBoardTable(id, null)).toBe(true)
    expect(await nodeOf(id)).toEqual({ id, parentId: null, order: 1, role: 'board', text: 'Board', at: { x: 10, y: 301 }, board: { rows: 'none' } })
    expect(names()).toEqual(['Added board', 'Changed the lanes of “Board”', 'Changed the rows of “Board”', 'Changed the table of “Board”'])
    await undo()
    expect(await nodeOf(id)).toMatchObject({ reads: 'p', board: { lanes: 'c3', rows: 'none' } })
    await undo()
    expect((await nodeOf(id))?.board).toEqual({ lanes: 'c3' })
    await redo()
    expect((await nodeOf(id))?.board).toEqual({ lanes: 'c3', rows: 'none' })
  })

  it('a card moved to another lane is one step named for the item and the lane; undo puts its cell back', async () => {
    const id = store().addBoard({ x: 0, y: 300 }) ?? ''
    expect(store().moveBoardCard(id, 'z', 'Picked')).toBe(true)
    expect(await nodeOf('z')).toEqual({ id: 'z', parentId: 'h', order: 0, role: 'item', text: 'Zeta', cells: { c2: 'Picked' } })
    expect(names()).toEqual(['Added board', 'Moved “Zeta” to Picked'])
    // The undo bar says it: a move is not a quiet step.
    expect(useUndoStore.getState().snackbar?.description).toBe('Moved “Zeta” to Picked')
    await undo()
    expect((await nodeOf('z'))?.cells).toEqual({ c2: 'Sown' })
    await redo()
    expect((await nodeOf('z'))?.cells).toEqual({ c2: 'Picked' })
  })

  it('two moves of one card are two steps, never merged as typing in a cell is', async () => {
    const id = store().addBoard({ x: 0, y: 300 }) ?? ''
    store().moveBoardCard(id, 'a', 'Picked')
    store().moveBoardCard(id, 'a', 'Sown')
    expect(names()).toEqual(['Added board', 'Moved “Alpha” to Picked', 'Moved “Alpha” to Sown'])
    await undo()
    expect((await nodeOf('a'))?.cells).toEqual({ c1: '2', c2: 'Picked' })
  })

  it('a pick or a move that changes nothing is no step; Remove takes the board alone and undo brings it back', async () => {
    const id = store().addBoard({ x: 0, y: 300 }) ?? ''
    expect(store().setBoardLanes(id, 'c2')).toBe(false)
    expect(store().setBoardLanes(id, 'c1')).toBe(false)
    expect(store().setBoardRows(id, 'boxes')).toBe(false)
    expect(store().setBoardTable(id, 'p')).toBe(false)
    expect(store().moveBoardCard(id, 'a', 'Sown')).toBe(false)
    expect(store().moveBoardCard(id, 'a', 'Wilted')).toBe(false)
    expect(store().moveBoardCard(id, 'h', 'Picked')).toBe(false)
    store().removeNode(id)
    expect(await nodeOf(id)).toBeUndefined()
    expect((await stored(1))?.nodes).toHaveLength(4)
    expect(names()).toEqual(['Added board', 'Removed “Board”'])
    await undo()
    expect(await nodeOf(id)).toMatchObject({ role: 'board', reads: 'p' })
  })

  it('a table made for a chart or a board is one step: a table named Table, read by it; undo takes both back', async () => {
    const id = store().addBoard({ x: 0, y: 300 }) ?? ''
    expect(store().setBoardTable(id, null)).toBe(true)
    const tableId = store().addTable({ x: 400.4, y: 299.6 }, id) ?? ''
    expect(await nodeOf(tableId)).toMatchObject({ parentId: null, role: 'part', form: 'grid', text: 'Table', at: { x: 400, y: 300 } })
    expect((await nodeOf(id))?.reads).toBe(tableId)
    expect(names().at(-1)).toBe('Added table')
    await undo()
    expect(await nodeOf(tableId)).toBeUndefined()
    expect((await nodeOf(id))?.reads).toBeUndefined()
    // Only a chart or a board takes one.
    expect(store().addTable({ x: 0, y: 0 }, 'a')).toBeNull()
    const chart = store().addChart({ x: 0, y: 600 }) ?? ''
    const second = store().addTable({ x: 400, y: 600 }, chart) ?? ''
    expect((await nodeOf(chart))?.reads).toBe(second)
    // On its own (the Table tool): a table nothing is made to read.
    const third = store().addTable({ x: 800, y: 600 }) ?? ''
    expect(await nodeOf(third)).toMatchObject({ role: 'part', form: 'grid', text: 'Table', at: { x: 800, y: 600 } })
    expect((await nodeOf(chart))?.reads).toBe(second)
  })

  it('a new table is ready to type in: Item and one column of its own, three blank rows, no date columns', async () => {
    const id = store().addTable({ x: 0, y: 900 }) ?? ''
    const table = await nodeOf(id)
    expect(table?.hiddenColumns).toEqual(['start', 'end'])
    expect(table?.columns?.map((c) => c.name)).toEqual(['Column'])
    const rows = (await stored(1))?.nodes.filter((n) => n.parentId === id) ?? []
    expect(rows.map((n) => [n.role, n.text])).toEqual([['item', ''], ['item', ''], ['item', '']])
    // One step: undo takes the table, its column and its rows back.
    await undo()
    expect((await stored(1))?.nodes.some((n) => n.id === id || n.parentId === id)).toBe(false)
  })

  it('renames and hides a table’s built-in columns, each a step named for the column as the table calls it', async () => {
    const id = store().addTable({ x: 0, y: 900 }) ?? ''
    expect(store().setColumnsHidden(id, ['start'], false)).toBe(true)
    expect(names().at(-1)).toBe('Showed column “Start” of “Table”')
    expect((await nodeOf(id))?.hiddenColumns).toEqual(['end'])
    expect(store().renameFixedColumn(id, 'start', 'Opens')).toBe(true)
    expect((await nodeOf(id))?.columnNames).toEqual({ start: 'Opens' })
    expect(store().setColumnsHidden(id, ['start'], true)).toBe(true)
    expect(names().at(-1)).toBe('Hid column “Opens” of “Table”')
    const column = (await nodeOf(id))?.columns?.[0]?.id ?? ''
    expect(store().setColumnsHidden(id, [{ columnId: column }], true)).toBe(true)
    expect(store().setColumnsHidden(id, ['start', 'end', { columnId: column }], false)).toBe(true)
    expect(names().at(-1)).toBe('Showed columns “Opens”, “End”, “Column” of “Table”')
    expect(store().setColumnsHidden(id, ['start'], true)).toBe(true)
    expect(store().setColumnsHidden(id, ['start'], true)).toBe(false)
    expect(store().renameFixedColumn(id, 'item', 'Stall')).toBe(true)
    store().sortGrid(id, 'item', 'desc', new Map())
    expect(store().renameFixedColumn(id, 'item', '')).toBe(true)
    expect((await nodeOf(id))?.columnNames).toEqual({ start: 'Opens' })
  })

  it('no line is made to a board', async () => {
    const id = store().addBoard({ x: 0, y: 300 }) ?? ''
    expect(store().linkItems({ from: 'a', to: id })).toEqual({ refused: 'board' })
    expect((await stored(1))?.links).toEqual([])
  })
})

describe('a comparison of a table’s rows', () => {
  beforeEach(async () => {
    await db.maps.add(mapRow(1, {
      view: 'canvas',
      nodes: [
        { id: 'p', parentId: null, order: 0, role: 'part', text: 'Stalls', at: { x: 0, y: 0 }, form: 'grid', columns: [{ id: 'c1', name: 'Cost' }, { id: 'c2', name: 'Stage' }] },
        { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'Cakes', cells: { c1: '12' } },
        { id: 'b', parentId: 'p', order: 1, role: 'item', text: 'Pies' },
        { id: 'c', parentId: 'p', order: 2, role: 'item', text: 'Jam' },
      ],
    }))
    await store().load()
  })

  const names = () => useUndoStore.getState().undoStack.map((e) => e.description)
  const nodeOf = async (id: string) => (await stored(1))?.nodes.find((n) => n.id === id)

  it('a new comparison is one quiet step reading the rows given; each pick is one named step; undo puts each back', async () => {
    const id = store().addComparison({ x: 10.4, y: 300.6 }, { reads: 'p', rows: ['c', 'a'] }) ?? ''
    expect(await nodeOf(id)).toEqual({ id, parentId: null, order: 1, role: 'comparison', text: 'Comparison', at: { x: 10, y: 301 }, reads: 'p', compare: { rows: ['a', 'c'] } })
    expect(useUndoStore.getState().snackbar).toBeNull()
    expect(store().setCompareRows(id, null)).toBe(true)
    expect(store().setCompareColumn(id, { columnId: 'c2' }, false)).toBe(true)
    expect((await nodeOf(id))?.compare).toEqual({ omit: ['c2'] })
    expect(store().setCompareBest(id, { columnId: 'c2' }, 'high')).toBe(true)
    expect(store().setCompareTable(id, null)).toBe(true)
    expect((await nodeOf(id))?.reads).toBeUndefined()
    expect(names()).toEqual(['Added comparison', 'Changed the rows of “Comparison”', 'Changed the columns of “Comparison”', 'Changed the best values of “Comparison”', 'Changed the table of “Comparison”'])
    await undo()
    expect(await nodeOf(id)).toMatchObject({ reads: 'p', compare: { omit: ['c2'], best: { c2: 'high' } } })
    await undo()
    expect((await nodeOf(id))?.compare).toEqual({ omit: ['c2'] })
    await undo()
    await undo()
    expect((await nodeOf(id))?.compare).toEqual({ rows: ['a', 'c'] })
    await redo()
    expect((await nodeOf(id))?.compare).toBeUndefined()
  })

  it('a pick of what is picked already is no step', () => {
    const id = store().addComparison({ x: 0, y: 300 }) ?? ''
    expect(store().setCompareRows(id, null)).toBe(false)
    expect(store().setCompareColumn(id, { columnId: 'c1' }, true)).toBe(false)
    expect(store().setCompareTable(id, 'p')).toBe(false)
    expect(names()).toEqual(['Added comparison'])
  })

  it('New table beside a comparison is read by it', async () => {
    const id = store().addComparison({ x: 0, y: 300 }) ?? ''
    store().setCompareTable(id, null)
    const table = store().addTable({ x: 400, y: 300 }, id) ?? ''
    expect((await nodeOf(id))?.reads).toBe(table)
  })

  it('no line is made to a comparison', async () => {
    const id = store().addComparison({ x: 0, y: 300 }) ?? ''
    expect(store().linkItems({ from: 'a', to: id })).toEqual({ refused: 'comparison' })
    expect((await stored(1))?.links).toEqual([])
  })
})

describe('kinds', () => {
  beforeEach(async () => {
    // First use writes the starters; then a map.
    await store().load()
    await db.maps.add(mapRow(1))
    await store().load()
  })

  it('adds, changes and reorders kinds', async () => {
    const id = await store().addKind({ name: ' Assumption ', icon: 'idea', color: '#123456' })
    expect(store().kinds.at(-1)).toMatchObject({ id, name: 'Assumption', sortOrder: 8 })
    expect(await store().updateKind({ ...store().kinds.at(-1)!, color: '#654321' })).toBe(true)
    expect((await db.mapKinds.get(id!))?.color).toBe('#654321')
    const ids = store().kinds.map((k) => k.id)
    expect(await store().reorderKinds([id!, ...ids.filter((k) => k !== id)])).toBe(true)
    expect(store().kinds[0]?.id).toBe(id)
  })

  it('a kind the user adds means nothing, even with the For glyph; a starter’s new glyph keeps its meaning', async () => {
    const id = await store().addKind({ name: 'Plus', icon: 'for', color: '#123456' })
    expect((await db.mapKinds.get(id!))?.meaning).toBeNull()
    await store().load()
    expect(store().kinds.find((k) => k.id === id)?.meaning).toBeNull()
    const forKind = store().kinds.find((k) => k.name === 'For')!
    expect(await store().updateKind({ ...forKind, icon: 'idea' })).toBe(true)
    await store().load()
    expect(store().kinds.find((k) => k.id === forKind.id)).toMatchObject({ icon: 'idea', meaning: 'for' })
  })

  it('removing a kind takes it off every item, and its undo puts both back', async () => {
    const question = store().kinds[0]!
    store().setNodeKind('a', question.id)
    expect(await store().removeKind(question.id)).toBe(true)
    expect(store().kinds.some((k) => k.id === question.id)).toBe(false)
    expect((await stored(1))?.nodes[0]?.kindId).toBeUndefined()
    expect(useUndoStore.getState().undoStack.at(-1)?.description).toBe('Removed type “Idea”')
    await undo()
    expect(store().kinds[0]).toEqual(question)
    expect(await db.mapKinds.get(question.id)).toEqual(question)
    expect((await stored(1))?.nodes[0]?.kindId).toBe(question.id)
  })
})

describe('after a data replace', () => {
  it('reads the maps again, if it had read them', async () => {
    const stop = reloadMapsOnReplace()
    await db.maps.add(mapRow(1))
    await store().load()
    const file = { [SCHEMA_VERSION_KEY]: CURRENT_DB_VERSION, todos: [], settings: [], maps: [JSON.parse(JSON.stringify(mapRow(7, { name: 'Imported' })))] }
    const prepared = prepareImport(file)
    if (!prepared.ok) throw new Error(prepared.error)
    expect(await restoreFromImport(prepared.data)).toMatchObject({ status: 'done' })
    expect(store().maps.map((m) => m.name)).toEqual(['Imported'])
    expect(store().openMapId).toBe(7)
    stop()
  })

  it('a file with maps and no kinds leaves no kinds: the starters are not written over it', async () => {
    const stop = reloadMapsOnReplace()
    await store().load()
    expect(store().kinds).toHaveLength(MAP_STARTER_KINDS.length)
    const file = { [SCHEMA_VERSION_KEY]: CURRENT_DB_VERSION, todos: [], settings: [], maps: [JSON.parse(JSON.stringify(mapRow(7)))], mapKinds: [] }
    const prepared = prepareImport(file)
    if (!prepared.ok) throw new Error(prepared.error)
    expect(await restoreFromImport(prepared.data)).toMatchObject({ status: 'done' })
    expect(store().maps.map((m) => m.id)).toEqual([7])
    expect(store().kinds).toEqual([])
    expect(await db.mapKinds.count()).toBe(0)
    stop()
  })

  it('reads nothing when it had not', async () => {
    const stop = reloadMapsOnReplace()
    const prepared = prepareImport({ [SCHEMA_VERSION_KEY]: CURRENT_DB_VERSION, todos: [], settings: [] })
    if (!prepared.ok) throw new Error(prepared.error)
    await restoreFromImport(prepared.data)
    expect(store().loaded).toBe(false)
    expect(await db.mapKinds.count()).toBe(0)
    stop()
  })
})
