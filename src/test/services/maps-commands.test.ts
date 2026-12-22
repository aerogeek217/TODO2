import { describe, it, expect } from 'vitest'
import { createMapsCommands, searchMapsCommands, MAPS_PALETTE_PLACEHOLDER } from '../../services/maps/maps-commands'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useUIStore } from '../../stores/ui-store'

/** The Maps palette's commands: what is offered for the maps as they are, and what each asks of the Maps UI. */

const maps = [{ id: 1, name: 'Plan' }, { id: 2, name: 'Support' }]
const names = (cmds: { name: string }[]) => cmds.map((c) => c.name)
const run = (cmds: ReturnType<typeof createMapsCommands>, name: string) => {
  const cmd = cmds.find((c) => c.name === name)
  if (!cmd) throw new Error(`no ${name}`)
  cmd.action()
}

describe('createMapsCommands', () => {
  it('with no map: New Map… and Map Types… only', () => {
    expect(names(createMapsCommands({ maps: [], openMapId: null, view: null }))).toEqual(['New Map…', 'Map Types…'])
  })

  it('on the outline: the map commands and Drawing ›, no zoom', () => {
    const cmds = createMapsCommands({ maps, openMapId: 1, view: 'outline' })
    expect(names(cmds)).toEqual(['Go to Map', 'New Map…', 'Map Name, Icon and Color…', 'Duplicate Map…', 'Archive Map', 'Remove Map…', 'Drawing', 'Copy Map as Text', 'Save Map Picture', 'Print Map…', 'Add Tasks…', 'Map Types…'])
    const goTo = cmds.find((c) => c.name === 'Go to Map')?.step ?? []
    expect(goTo.map((c) => [c.name, c.current ?? false])).toEqual([['Plan', true], ['Support', false]])
    const drawing = cmds.find((c) => c.name === 'Drawing')?.step ?? []
    expect(drawing.map((c) => [c.name, c.current ?? false])).toEqual([['Canvas', false], ['Outline', true]])
  })

  it('on the canvas: Zoom to Fit and Zoom to 100%, asked of the canvas', () => {
    const cmds = createMapsCommands({ maps, openMapId: 2, view: 'canvas' })
    run(cmds, 'Zoom to Fit')
    expect(useMapDialogsStore.getState().canvasZoom).toMatchObject({ mapId: 2, to: 'fit' })
    run(cmds, 'Zoom to 100%')
    expect(useMapDialogsStore.getState().canvasZoom).toMatchObject({ mapId: 2, to: 'actual' })
  })

  it('opens the map dialogs, Add tasks into Unsorted, and Settings › Maps', () => {
    const cmds = createMapsCommands({ maps, openMapId: 2, view: 'outline' })
    run(cmds, 'Map Name, Icon and Color…')
    expect(useMapDialogsStore.getState().dialog).toEqual({ kind: 'rename', mapId: 2 })
    run(cmds, 'Remove Map…')
    expect(useMapDialogsStore.getState().dialog).toEqual({ kind: 'remove', mapId: 2 })
    run(cmds, 'Add Tasks…')
    expect(useMapDialogsStore.getState().addTasks).toEqual({ mapId: 2, to: { parentId: null } })
    run(cmds, 'Map Types…')
    expect(useUIStore.getState()).toMatchObject({ settingsOpen: true, settingsSection: 'maps' })
  })

  it('Collapse All and Expand All, each while it would change something, before the exports', () => {
    const at = new Date('2026-12-07T10:00:00.000Z')
    useMapsStore.setState({
      loaded: true,
      openMapId: 1,
      maps: [{
        id: 1, name: 'Plan', sortOrder: 1, view: 'outline', links: [], createdAt: at, modifiedAt: at,
        nodes: [
          { id: 'P', parentId: null, order: 0, role: 'part', text: 'Part', at: { x: 0, y: 0 } },
          { id: 'P1', parentId: 'P', order: 0, role: 'item', text: 'In it' },
        ],
      }],
    })
    const folded = createMapsCommands({ maps, openMapId: 1, view: 'outline', folds: { canFold: true, canUnfold: false } })
    expect(names(folded).slice(-6)).toEqual(['Collapse All', 'Copy Map as Text', 'Save Map Picture', 'Print Map…', 'Add Tasks…', 'Map Types…'])
    run(folded, 'Collapse All')
    expect(useMapsStore.getState().maps[0]?.nodes[0]?.folded).toBe(true)
    const open = createMapsCommands({ maps, openMapId: 1, view: 'outline', folds: { canFold: false, canUnfold: true } })
    run(open, 'Expand All')
    expect(useMapsStore.getState().maps[0]?.nodes[0]?.folded).toBeUndefined()
  })

  it('the open drawing\'s own commands come first, their steps and marks kept; none with no map open', () => {
    const ran: string[] = []
    const drawing = [
      { id: 'item-a-type-1', name: 'Type', step: [{ id: 'risk', name: 'Risk', current: true, run: () => ran.push('risk') }] },
      { id: 'new-part', name: 'New Box', run: () => ran.push('part') },
    ]
    const cmds = createMapsCommands({ maps, openMapId: 1, view: 'canvas', drawing })
    expect(names(cmds).slice(0, 3)).toEqual(['Type', 'New Box', 'Go to Map'])
    const type = cmds[0]?.step ?? []
    expect(type.map((c) => [c.id, c.name, c.current ?? false, c.category])).toEqual([['maps-risk', 'Risk', true, 'maps']])
    type[0]?.action()
    run(cmds, 'New Box')
    expect(ran).toEqual(['risk', 'part'])
    expect(names(createMapsCommands({ maps: [], openMapId: null, view: null, drawing }))).toEqual(['New Map…', 'Map Types…'])
  })

  it('every command and every step\'s choice sits under the Maps heading', () => {
    const drawing = [
      { id: 'item-a-type-1', name: 'Type', step: [{ id: 'risk', name: 'Risk', run: () => {} }] },
      { id: 'new-part', name: 'New Box', run: () => {} },
    ]
    const cmds = createMapsCommands({ maps, openMapId: 1, view: 'canvas', drawing, folds: { canFold: true, canUnfold: true } })
    const all = cmds.flatMap((c) => [c, ...(c.step ?? [])])
    expect(all.length).toBeGreaterThan(cmds.length)
    expect(new Set(all.map((c) => c.category))).toEqual(new Set(['maps']))
  })

  it('Go to Map › opens that map', () => {
    const at = new Date('2026-12-07T10:00:00.000Z')
    const doc = (id: number, name: string) => ({ id, name, sortOrder: id, view: 'outline' as const, nodes: [], links: [], createdAt: at, modifiedAt: at })
    useMapsStore.setState({ loaded: true, openMapId: 1, maps: [doc(1, 'Plan'), doc(2, 'Support')] })
    const cmds = createMapsCommands({ maps, openMapId: 1, view: 'outline' })
    cmds.find((c) => c.name === 'Go to Map')?.step?.[1]?.action()
    expect(useMapsStore.getState().openMapId).toBe(2)
  })
})

describe('searchMapsCommands', () => {
  const at = new Date('2026-12-07T10:00:00.000Z')
  const docs = [
    { id: 1, name: 'Plan', sortOrder: 1, view: 'outline' as const, links: [], createdAt: at, modifiedAt: at,
      nodes: [{ id: 'a', parentId: null, order: 0, role: 'item' as const, text: 'Budget draft' }] },
    { id: 2, name: 'Support', sortOrder: 2, view: 'canvas' as const, links: [], createdAt: at, modifiedAt: at,
      nodes: [{ id: 'b', parentId: null, order: 0, role: 'part' as const, text: 'Budget part', at: { x: 0, y: 0 } }] },
  ]
  const source = { maps: docs, openMapId: 1, tasks: [{ id: 7, title: 'Budget review' }] }

  it('items named by their map, a task by Task, all as search results', () => {
    const found = searchMapsCommands('budget', source)
    expect(found.map((c) => [c.name, c.hint, c.category])).toEqual([
      ['Budget draft', 'Plan', 'search-results'],
      ['Budget part', 'Support', 'search-results'],
      ['Budget review', 'Task', 'search-results'],
    ])
    expect(new Set(found.map((c) => c.id)).size).toBe(3)
  })

  it('an item on another map opens that map and reveals it, marked; one on the open map only reveals it', () => {
    useMapsStore.setState({ loaded: true, openMapId: 1, maps: docs })
    const [here, there] = searchMapsCommands('budget', source)
    here?.action()
    expect(useMapsStore.getState().openMapId).toBe(1)
    expect(useMapDialogsStore.getState().reveal).toMatchObject({ mapId: 1, nodeId: 'a', mark: true })
    there?.action()
    expect(useMapsStore.getState().openMapId).toBe(2)
    expect(useMapDialogsStore.getState().reveal).toMatchObject({ mapId: 2, nodeId: 'b', mark: true })
  })

  it('a task on no map opens its task details popup', () => {
    searchMapsCommands('review', source)[0]?.action()
    expect(useUIStore.getState()).toMatchObject({ selectedTodoId: 7, editPopupMode: 'edit' })
  })

  it('the field says what it finds', () => {
    expect(MAPS_PALETTE_PLACEHOLDER).toBe('Find items, tasks, commands… (> for commands only)')
  })
})
