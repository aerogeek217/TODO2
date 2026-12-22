import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, fireEvent, cleanup, within } from '@testing-library/react'
import { CanvasBoard } from '../../components/maps/CanvasBoard'
import { CanvasContext, type CanvasApi, type CanvasState } from '../../components/maps/canvas-context'
import { BOARD_PICKS, boardBarItems, boardMenuEntries, boardPickEntries, cardMoveEntry } from '../../components/maps/map-board-menu'
import type { MapTask } from '../../components/maps/map-task'
import type { MenuEntry } from '../../components/shared/MenuPopover'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useUIStore } from '../../stores/ui-store'
import { useUndoStore } from '../../stores/undo-store'
import { kidsByParent } from '../../utils/maps/map-tables'
import { db } from '../../data/database'
import type { MapBoard, MapNode } from '../../models/maps/map-doc'
import { resetDb } from '../helpers'

/**
 * A board's picks as its menu, its bar and its empty state offer them, Move
 * to lane › in a card's item's menu, and what the board draws: its lanes,
 * its rows, its cards (a task's as a task row) and its quiet lines.
 */

const T0 = new Date('2026-12-01T09:00:00.000Z')
const GREEN = '#4fb286'

const NODES: MapNode[] = [
  { id: 'p', parentId: null, order: 0, role: 'part', text: 'Beds', at: { x: 0, y: 0 }, form: 'grid', columns: [
    { id: 'c1', name: 'Rows' },
    { id: 'c2', name: 'Stage', options: ['Sown', 'Sprouted', 'Picked'], colors: { kind: 'rules', rules: [{ test: 'is', value: 'Picked', color: GREEN }] } },
    { id: 'c3', name: 'Bed', options: ['North', 'South'] },
  ] },
  { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'Carrot', cells: { c1: '2', c2: 'Sown', c3: 'North' } },
  { id: 'h', parentId: 'p', order: 1, role: 'part', text: 'Herbs' },
  { id: 'b', parentId: 'h', order: 0, role: 'item', text: 'Basil', cells: { c2: 'Picked' } },
  { id: 'c', parentId: 'h', order: 1, role: 'item', text: 'Water the mint', cells: { c2: 'Sown' }, taskId: 7 },
  { id: 'd', parentId: 'h', order: 2, role: 'item', text: 'Dill' },
  { id: 'q', parentId: null, order: 1, role: 'part', text: '', at: { x: 500, y: 0 }, form: 'grid', columns: [{ id: 'd1', name: 'Width' }] },
  { id: 'l', parentId: null, order: 2, role: 'part', text: 'A list', at: { x: 900, y: 0 } },
  { id: 'loose', parentId: null, order: 3, role: 'item', text: 'Loose', at: { x: 900, y: 300 } },
]

async function seed(board?: MapBoard, reads: string | null = 'p', extra: MapNode[] = []) {
  await db.maps.add({
    id: 1,
    name: 'Garden',
    sortOrder: 0,
    view: 'canvas',
    nodes: [...NODES, { id: 'k', parentId: null, order: 4, role: 'board', text: 'Board', at: { x: 0, y: 400 }, ...(reads ? { reads } : {}), ...(board ? { board } : {}) }, ...extra],
    links: [],
    createdAt: T0,
    modifiedAt: T0,
  })
  await useMapsStore.getState().load()
}

const mapNow = () => {
  const map = useMapsStore.getState().maps[0]
  if (!map) throw new Error('no map')
  return map
}
const nodeNow = (id: string) => mapNow().nodes.find((n) => n.id === id) as MapNode
const boardNow = () => nodeNow('k')
const steps = () => useUndoStore.getState().undoStack.map((e) => e.description)

type Item = Extract<MenuEntry, { kind: 'item' }>
const items = (entries: readonly MenuEntry[]) => entries.filter((e): e is Item => e.kind === 'item')
const rows = (pick: (typeof BOARD_PICKS)[number]['pick']) => items(boardPickEntries(mapNow(), kidsByParent(mapNow()), boardNow(), pick, () => {}))
const labels = (list: readonly Item[]) => list.map((e) => `${e.checked ? '✓ ' : ''}${e.label}${e.disabled ? ' (off)' : ''}`)
const select = (list: readonly Item[], label: string) => list.find((e) => e.label === label)?.onSelect?.()
const moveRows = (id: string, boardId?: string) => {
  const entry = cardMoveEntry(mapNow(), kidsByParent(mapNow()), nodeNow(id), boardId)
  return entry?.kind === 'item' ? items(entry.children ?? []) : null
}

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
})

describe('a board’s menu', () => {
  it('has its picks and Show Unassigned lane in order, each naming its choice', async () => {
    await seed({ lanes: 'c2', rows: 'none' })
    const menu = items(boardMenuEntries(mapNow(), kidsByParent(mapNow()), boardNow(), () => {}))
    expect(menu.map((e) => [e.label, e.note])).toEqual([['Cards from', 'Beds'], ['Lanes from', 'Stage'], ['Rows from', 'None'], ['Lane total', 'None'], ['Show Unassigned lane', undefined]])
    expect(menu.every((e) => !e.disabled)).toBe(true)
  })

  it('with nothing picked: None, None, Boxes, None, and lanes/total/unassigned waiting for a table', async () => {
    await seed(undefined, null)
    const menu = items(boardMenuEntries(mapNow(), kidsByParent(mapNow()), boardNow(), () => {}))
    expect(menu.map((e) => [e.label, e.note, e.disabled === true])).toEqual([
      ['Cards from', 'None', false],
      ['Lanes from', 'None', true],
      ['Rows from', 'Boxes', false],
      ['Lane total', 'None', true],
      ['Show Unassigned lane', undefined, true],
    ])
  })

  it('a column that lost its options is no pick any more', async () => {
    await seed({ lanes: 'c1' })
    expect(items(boardMenuEntries(mapNow(), kidsByParent(mapNow()), boardNow(), () => {})).map((e) => e.note)).toEqual(['Beds', 'None', 'Boxes', 'None', undefined])
  })
})

describe('Cards from ›', () => {
  it('lists the map’s tables, then its other boxes, the one read checked; a pick is one step and takes the new table’s first column with options', async () => {
    await seed({ lanes: 'c3', rows: 'none' })
    expect(labels(rows('table'))).toEqual(['✓ Beds', 'Box', 'A list', 'New table'])
    select(rows('table'), 'Box')
    expect(boardNow()).toEqual({ id: 'k', parentId: null, order: 4, role: 'board', text: 'Board', at: { x: 0, y: 400 }, reads: 'q', board: { rows: 'none' } })
    select(rows('table'), 'Beds')
    expect(boardNow().board).toEqual({ lanes: 'c2', rows: 'none' })
    expect(steps()).toEqual(['Changed the table of “Board”', 'Changed the table of “Board”'])
  })

  it('says so when the map has none', async () => {
    await db.maps.add({ id: 1, name: 'Bare', sortOrder: 0, view: 'canvas', nodes: [{ id: 'k', parentId: null, order: 0, role: 'board', text: 'Board', at: { x: 0, y: 0 } }], links: [], createdAt: T0, modifiedAt: T0 })
    await useMapsStore.getState().load()
    expect(labels(rows('table'))).toEqual(['No boxes yet (off)', 'New table'])
  })
})

describe('Lanes from ›', () => {
  it('lists the table’s columns that have options, the one picked checked; a pick is one step', async () => {
    await seed({ lanes: 'c2' })
    expect(labels(rows('lanes'))).toEqual(['Status', 'Type', '✓ Stage', 'Bed'])
    select(rows('lanes'), 'Bed')
    expect(boardNow().board).toEqual({ lanes: 'c3' })
    expect(labels(rows('lanes'))).toEqual(['Status', 'Type', 'Stage', '✓ Bed'])
    expect(steps()).toEqual(['Changed the lanes of “Board”'])
  })

  it('says so when the table has no column with options, and when no table is picked', async () => {
    await seed(undefined, 'q')
    expect(labels(rows('lanes'))).toEqual(['Status', 'Type', 'No column has options (off)'])
    select(rows('table'), 'Beds')
    useMapsStore.getState().setBoardTable('k', null)
    expect(labels(rows('lanes'))).toEqual(['Pick a box first (off)'])
  })
})

describe('a board by status or type', () => {
  it('Lanes from › Status, then a list picked: it stays by status, those with none shown', async () => {
    await seed({ lanes: 'c2', rows: 'none' })
    select(rows('lanes'), 'Status')
    expect(boardNow().board).toEqual({ by: 'status', rows: 'none', unassigned: true })
    select(rows('table'), 'A list')
    expect(boardNow()).toMatchObject({ reads: 'l', board: { by: 'status', rows: 'none', unassigned: true } })
    expect(labels(rows('lanes'))).toEqual(['✓ Status', 'Type'])
    const menu = items(boardMenuEntries(mapNow(), kidsByParent(mapNow()), boardNow(), () => {}))
    expect(menu.map((e) => [e.label, e.note, e.disabled === true])).toEqual([
      ['Cards from', 'A list', false], ['Lanes from', 'Status', false], ['Rows from', 'None', false], ['Lane total', 'None', true], ['Show No status lane', undefined, false],
    ])
  })

  it('back to a column: the table’s options are its lanes again', async () => {
    await seed({ by: 'type', unassigned: true })
    select(rows('lanes'), 'Bed')
    expect(boardNow().board).toEqual({ lanes: 'c3', unassigned: true })
  })
})

describe('Rows from ›', () => {
  it('offers Boxes and None, the one in use checked; a pick is one step, the one in use none', async () => {
    await seed({ lanes: 'c2' })
    expect(labels(rows('rows'))).toEqual(['✓ Boxes', 'None'])
    select(rows('rows'), 'Boxes')
    expect(steps()).toEqual([])
    select(rows('rows'), 'None')
    expect(boardNow().board).toEqual({ lanes: 'c2', rows: 'none' })
    expect(labels(rows('rows'))).toEqual(['Boxes', '✓ None'])
    select(rows('rows'), 'Boxes')
    expect(boardNow().board).toEqual({ lanes: 'c2' })
    expect(steps()).toEqual(['Changed the rows of “Board”', 'Changed the rows of “Board”'])
  })
})

describe('the board’s bar', () => {
  it('has a button per pick, each a menu; the one whose rows are open is marked', () => {
    const open = vi.fn()
    const bar = boardBarItems('lanes', open)
    expect(bar.map((b) => [b.id, b.label, b.popup, b.expanded])).toEqual([
      ['board-table', 'Cards from', 'menu', false], ['board-lanes', 'Lanes from', 'menu', true], ['board-rows', 'Rows from', 'menu', false], ['board-total', 'Lane total', 'menu', false],
    ])
    expect(bar.every((b) => b.icon !== undefined)).toBe(true)
    const button = document.createElement('button')
    bar[2]?.onPress(button, false)
    expect(open).toHaveBeenCalledWith('rows', button)
  })
})

describe('Move to lane ›', () => {
  it('lists the lanes for a row of the board’s table, its own checked; a pick moves the card as one step', async () => {
    await seed({ lanes: 'c2' })
    expect(labels(moveRows('a') ?? [])).toEqual(['✓ Sown', 'Sprouted', 'Picked', 'Unassigned'])
    select(moveRows('a') ?? [], 'Picked')
    expect(nodeNow('a').cells).toEqual({ c1: '2', c2: 'Picked', c3: 'North' })
    expect(labels(moveRows('a') ?? [])).toEqual(['Sown', 'Sprouted', '✓ Picked', 'Unassigned'])
    expect(steps()).toEqual(['Moved “Carrot” to Picked'])
    // The lane it is in already: nothing to do.
    select(moveRows('a') ?? [], 'Picked')
    expect(steps()).toHaveLength(1)
  })

  it('takes a card back to Unassigned: its cell is cleared, as one step', async () => {
    await seed({ lanes: 'c2' })
    select(moveRows('a') ?? [], 'Unassigned')
    expect(nodeNow('a').cells).toEqual({ c1: '2', c3: 'North' })
    expect(labels(moveRows('a') ?? [])).toEqual(['Sown', 'Sprouted', 'Picked', '✓ Unassigned'])
    expect(steps()).toEqual(['Moved “Carrot” to Unassigned'])
  })

  it('offers every lane to a row that is on none, Unassigned checked', async () => {
    await seed({ lanes: 'c2' })
    expect(labels(moveRows('d') ?? [])).toEqual(['Sown', 'Sprouted', 'Picked', '✓ Unassigned'])
    select(moveRows('d') ?? [], 'Sprouted')
    expect(nodeNow('d')).toMatchObject({ parentId: 'h', order: 2, cells: { c2: 'Sprouted' } })
  })

  it('is not offered to a box, a note, a row of a table no board reads, or under a board without lanes', async () => {
    await seed({ lanes: 'c2' }, 'p', [{ id: 'w', parentId: 'q', order: 0, role: 'item', text: 'Wide' }])
    expect(moveRows('h')).toBeNull()
    expect(moveRows('loose')).toBeNull()
    expect(moveRows('w')).toBeNull()
    expect(moveRows('k')).toBeNull()
    useMapsStore.getState().setBoardLanes('k', null)
    expect(moveRows('a')).toBeNull()
  })

  it('is the lanes of the board the card was opened on, when two boards read the table by different columns', async () => {
    await seed({ lanes: 'c2' }, 'p', [{ id: 'k2', parentId: null, order: 5, role: 'board', text: 'By bed', at: { x: 0, y: 900 }, reads: 'p', board: { lanes: 'c3' } }])
    expect(labels(moveRows('a') ?? [])).toEqual(['✓ Sown', 'Sprouted', 'Picked', 'Unassigned'])
    expect(labels(moveRows('a', 'k2') ?? [])).toEqual(['✓ North', 'South', 'Unassigned'])
    select(moveRows('a', 'k2') ?? [], 'South')
    expect(nodeNow('a').cells).toEqual({ c1: '2', c2: 'Sown', c3: 'South' })
    expect(steps()).toEqual(['Moved “Carrot” to South'])
    expect(moveRows('a', 'gone')).toBeNull()
  })
})

describe('the board as drawn', () => {
  const api = {
    interactive: true,
    openItemMenu: vi.fn(),
    openBoardPick: vi.fn(),
    newTableFor: vi.fn(),
    toggleFold: vi.fn(),
  } as unknown as CanvasApi

  const TASK: MapTask = { id: 7, title: 'Water the mint', done: false, live: true }

  function draw(task: MapTask = TASK, interactive = true) {
    const map = mapNow()
    const state: CanvasState = {
      map,
      kinds: [],
      kids: kidsByParent(map),
      editing: null,
      selection: new Set(),
      picked: new Set(),
      lifted: new Set(),
      tasks: new Map([['c', task]]),
      notes: new Map(),
      dates: new Map(),
      marked: null,
      api: { ...api, interactive },
    }
    const { container } = render(<CanvasContext.Provider value={state}><CanvasBoard node={boardNow()} /></CanvasContext.Provider>)
    const board = container.querySelector('[data-map-board="k"]')
    if (!board) throw new Error('no board')
    return board
  }

  const lanes = (board: Element) => [...board.querySelectorAll('[data-board-lane]')].map((el) => `${el.getAttribute('data-board-lane')} ${el.getAttribute('data-count')} ${el.getAttribute('data-color') ?? '-'}`)
  const cells = (board: Element) => [...board.querySelectorAll('[data-board-cell]')].map((el) => `${el.getAttribute('data-row') || '-'}/${el.getAttribute('data-board-cell')}: ${[...el.querySelectorAll('[data-board-card]')].map((c) => c.getAttribute('data-board-card')).join(',')}`)

  beforeEach(() => {
    vi.mocked(api.openItemMenu).mockClear()
    vi.mocked(api.openBoardPick).mockClear()
  })

  it('draws a lane per option with its count and its color’s dot, and each row’s cards under them', async () => {
    await seed({ lanes: 'c2' })
    const board = draw()
    expect(board.getAttribute('data-board-state')).toBe('drawn')
    expect(board.getAttribute('aria-label')).toBe('Board')
    expect(lanes(board)).toEqual(['Sown 2 -', 'Sprouted 0 -', `Picked 1 ${GREEN}`])
    expect(cells(board)).toEqual(['-/Sown: a', '-/Sprouted: ', '-/Picked: ', 'h/Sown: c', 'h/Sprouted: ', 'h/Picked: b'])
    expect([...board.querySelectorAll('[data-board-row]')].map((el) => el.textContent)).toEqual(['', 'Herbs'])
    // A dot only where the option has a color.
    expect([...board.querySelectorAll('[data-board-lane]')].map((el) => el.querySelectorAll('[aria-hidden="true"]').length)).toEqual([0, 0, 1])
    expect(board.querySelector('[data-board-lane="Picked"] [aria-label]')?.getAttribute('aria-label')).toBe('1 card')
    expect(board.querySelector('[data-board-lane="Sown"] [aria-label]')?.getAttribute('aria-label')).toBe('2 cards')
  })

  it('with rows off: one row, unnamed', async () => {
    await seed({ lanes: 'c2', rows: 'none' })
    const board = draw()
    expect(cells(board)).toEqual(['-/Sown: a,c', '-/Sprouted: ', '-/Picked: b'])
    expect(board.querySelectorAll('[data-board-row]')).toHaveLength(0)
  })

  it('draws a card as its item’s line: a bullet and its words; a task with its square first and its title', async () => {
    await seed({ lanes: 'c2' })
    const board = draw()
    const plain = board.querySelector('[data-board-card="a"]')
    expect(plain?.textContent).toBe('Carrot')
    expect(plain?.querySelector('[data-map-task-square]')).toBeNull()
    const task = board.querySelector('[data-board-card="c"]')
    expect(task?.textContent).toBe('Water the mint')
    expect(task?.querySelector('[data-map-task-square] [role="checkbox"], [data-map-task-square] input')).not.toBeNull()
    expect(task?.querySelector('[data-map-task-done]')).toBeNull()
    // The card never stands in for its item where the canvas looks nodes up.
    expect(board.querySelector('[data-map-node]')).toBeNull()
  })

  it('draws a done task’s card with a task row’s done look', async () => {
    await seed({ lanes: 'c2' })
    const board = draw({ ...TASK, done: true })
    const face = board.querySelector('[data-board-card="c"] [data-map-task-done]')
    expect(face).not.toBeNull()
    expect(face?.querySelector('[data-map-task-square]')).not.toBeNull()
  })

  it('a click on a card puts the caret in its item; a double-click on a task’s card opens the task', async () => {
    await seed({ lanes: 'c2' })
    const board = draw()
    const reveal = vi.spyOn(useMapDialogsStore.getState(), 'revealNode')
    const open = vi.spyOn(useUIStore.getState(), 'openEditPopup').mockImplementation(() => {})
    fireEvent.click(board.querySelector('[data-board-card="a"]') as Element)
    expect(reveal).toHaveBeenCalledWith(1, 'a', false, { start: 'Carrot'.length })
    fireEvent.doubleClick(board.querySelector('[data-board-card="a"]') as Element)
    expect(open).not.toHaveBeenCalled()
    fireEvent.doubleClick(within(board as HTMLElement).getByText('Water the mint'))
    expect(open).toHaveBeenCalledWith(7)
    // Its square is the square's own: neither a click on the card nor a way into the task.
    reveal.mockClear()
    open.mockClear()
    const square = board.querySelector('[data-board-card="c"] [data-map-task-square]') as Element
    fireEvent.click(square)
    fireEvent.doubleClick(square)
    expect(reveal).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
  })

  it('its title bar’s button opens its menu; collapsed, it is its header alone', async () => {
    await seed({ lanes: 'c2' })
    const board = draw()
    fireEvent.click(board.querySelector('button[aria-label="Board menu"]') as Element)
    expect(api.openItemMenu).toHaveBeenCalledWith('k', expect.any(Number), expect.any(Number))
    cleanup()
    useMapsStore.getState().setNodeFolded('k', true)
    const folded = draw()
    expect(folded.querySelector('[data-board-body]')).toBeNull()
    expect(folded.querySelector('[data-board-empty]')).toBeNull()
  })

  it('reading no table: a pick when the map has tables', async () => {
    await seed(undefined, null)
    const board = draw()
    expect(board.getAttribute('data-board-state')).toBe('table')
    const pick = board.querySelector('[data-board-empty="table"] [data-board-pick="table"]') as HTMLElement
    expect(pick.textContent).toBe('Pick a box…')
    fireEvent.click(pick)
    expect(api.openBoardPick).toHaveBeenCalledWith('k', 'table', pick)
  })

  it('reading no table on a map without one: a quiet line and New table', async () => {
    await db.maps.add({ id: 1, name: 'Bare', sortOrder: 0, view: 'canvas', nodes: [{ id: 'k', parentId: null, order: 0, role: 'board', text: '', at: { x: 0, y: 0 } }], links: [], createdAt: T0, modifiedAt: T0 })
    await useMapsStore.getState().load()
    const board = draw()
    expect(board.querySelector('[data-board-empty="table"] > span')?.textContent).toBe('No box on this map')
    const make = board.querySelector<HTMLElement>('[data-object-new-table]')
    expect(make?.textContent).toBe('New table')
    fireEvent.click(make as HTMLElement)
    expect(api.newTableFor).toHaveBeenCalledWith('k')
    expect(board.querySelector('[data-board-pick]')).toBeNull()
    expect(board.getAttribute('aria-label')).toBe('Board')
  })

  it('with a table and no lanes: the pick of a column, or what to do when no column has options', async () => {
    await seed(undefined, 'p')
    const board = draw()
    expect(board.getAttribute('data-board-state')).toBe('lanes')
    const pick = board.querySelector('[data-board-empty="lanes"] [data-board-pick="lanes"]') as HTMLElement
    expect(pick.textContent).toBe('Lanes from: pick a column…')
    fireEvent.click(pick)
    expect(api.openBoardPick).toHaveBeenCalledWith('k', 'lanes', pick)
    cleanup()
    useMapsStore.getState().setBoardTable('k', 'q')
    const plain = draw()
    expect(plain.querySelector('[data-board-empty="options"]')?.textContent).toBe('No column with options in the table Lanes from…')
    expect(plain.querySelectorAll('[data-board-pick="lanes"]')).toHaveLength(1)
  })

  it('in a picture: no menu button, and nothing a click would do', async () => {
    await seed({ lanes: 'c2' })
    const board = draw(TASK, false)
    expect(board.querySelector('button[aria-label="Board menu"]')).toBeNull()
    expect(lanes(board)).toHaveLength(3)
  })
})
