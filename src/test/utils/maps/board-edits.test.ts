import { describe, it, expect } from 'vitest'
import { MAP_OBJECT_NAMES, isMapNodeRole, isMapObjectRole, type MapDoc, type MapGridColumn, type MapNode } from '../../../models/maps/map-doc'
import { addBoard, moveBoardCard, setBoardLanes, setBoardRows, setBoardTable } from '../../../utils/maps/board-edits'
import { addNode, duplicateMap, moveNode, removeNode, setNodeDates, setNodeKind, setNodeRole, setNodeTask, setNodeWidth, setNodesColor } from '../../../utils/maps/map-edits'
import { setCell } from '../../../utils/maps/map-grid'
import { canUnfoldAll, foldAll, unfoldAll } from '../../../utils/maps/fold-all'
import { checkLink, linkTargets } from '../../../utils/maps/map-links'
import { itemContainer } from '../../../utils/maps/item-selection'
import { objectsOf, outlineRows, outlineTop } from '../../../utils/maps/outline'
import { mapAsText } from '../../../utils/maps/map-text'
import { searchMaps } from '../../../utils/maps/map-search'

/** A board's edits, and the board as an object on the canvas: everything that reads a map's nodes leaves it out as it does a timeline. */

const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })

function doc(nodes: MapNode[]): MapDoc {
  return { name: 'M', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: new Date(0), modifiedAt: new Date(0) }
}

const COLUMNS: MapGridColumn[] = [
  { id: 'c1', name: 'Rows' },
  { id: 'c2', name: 'Stage', options: ['Sown', 'Sprouted', 'Picked'] },
  { id: 'c3', name: 'Bed', options: ['North', 'South'] },
]

const table = (id: string, order: number, columns: MapGridColumn[] = COLUMNS): MapNode =>
  ({ id, parentId: null, order, role: 'part', text: id, at: { x: order * 500, y: 0 }, form: 'grid', columns })

const beds = (extra: MapNode[] = []): MapDoc => doc([
  table('Beds', 0),
  item('carrot', 'Beds', 0, { cells: { c1: '2', c2: 'Sown' } }),
  { id: 'Herbs', parentId: 'Beds', order: 1, role: 'part', text: 'Herbs' },
  item('chard', 'Herbs', 0, { cells: { c2: 'Picked', c3: 'North' } }),
  item('leek', 'Beds', 2),
  ...extra,
])

const board = (extra: Partial<MapNode> = {}): MapNode => ({ id: 'b', parentId: null, order: 5, role: 'board', text: 'Board', at: { x: 0, y: 400 }, ...extra })
const boardOf = (d: MapDoc, id = 'b') => d.nodes.find((n) => n.id === id) as MapNode
const cellsOf = (d: MapDoc, id: string) => d.nodes.find((n) => n.id === id)?.cells

describe('placing a board', () => {
  it('on a map with one table: named Board, reading it, its lanes the first column with options', () => {
    const { doc: d, id } = addBoard(beds(), { x: 10, y: 20 })
    expect(id).toBe('n1')
    expect(boardOf(d, 'n1')).toEqual({ id: 'n1', parentId: null, order: 1, role: 'board', text: 'Board', at: { x: 10, y: 20 }, reads: 'Beds', board: { lanes: 'c2' } })
  })

  it('on a table with no column that has options: reading it, with no lanes yet', () => {
    const plain = doc([table('Beds', 0, [{ id: 'c1', name: 'Rows' }])])
    expect(boardOf(addBoard(plain, { x: 0, y: 0 }).doc, 'n1')).toEqual({ id: 'n1', parentId: null, order: 1, role: 'board', text: 'Board', at: { x: 0, y: 0 }, reads: 'Beds' })
  })

  it('on a map with no table, or with several: reading nothing yet', () => {
    expect(boardOf(addBoard(doc([]), { x: 0, y: 0 }).doc, 'n1')).toEqual({ id: 'n1', parentId: null, order: 0, role: 'board', text: 'Board', at: { x: 0, y: 0 } })
    const two = beds([table('Sheds', 1)])
    const made = addBoard(two, { x: 0, y: 0 }, 'Plots')
    expect(boardOf(made.doc, made.id ?? '')).toMatchObject({ role: 'board', text: 'Plots' })
    expect(boardOf(made.doc, made.id ?? '').reads).toBeUndefined()
    expect(boardOf(made.doc, made.id ?? '').board).toBeUndefined()
  })
})

describe('Table ›', () => {
  const sheds = table('Sheds', 1, [{ id: 'd1', name: 'Width' }, { id: 'd2', name: 'Roof', options: ['Flat', 'Pitched'] }])
  const d = beds([sheds, board({ reads: 'Beds', board: { lanes: 'c3', rows: 'none' } })])

  it('reads the table picked, its lanes that table’s first column with options; the rows stay as they were', () => {
    expect(boardOf(setBoardTable(d, 'b', 'Sheds'))).toEqual(board({ reads: 'Sheds', board: { lanes: 'd2', rows: 'none' } }))
    const from = beds([sheds, board({ reads: 'Sheds', board: { lanes: 'd2' } })])
    expect(boardOf(setBoardTable(from, 'b', 'Beds'))).toEqual(board({ reads: 'Beds', board: { lanes: 'c2' } }))
  })

  it('a table with no column that has options leaves no lanes', () => {
    const plain = beds([table('Plain', 1, [{ id: 'e1', name: 'Depth' }]), board({ reads: 'Beds', board: { lanes: 'c2' } })])
    expect(boardOf(setBoardTable(plain, 'b', 'Plain'))).toEqual(board({ reads: 'Plain' }))
  })

  it('reads none (null); the same map for the table it reads already, for no box, for what is no board', () => {
    expect(boardOf(setBoardTable(d, 'b', null))).toEqual(board({ board: { rows: 'none' } }))
    expect(setBoardTable(d, 'b', 'Beds')).toBe(d)
    expect(setBoardTable(d, 'b', 'carrot')).toBe(d)
    expect(setBoardTable(d, 'b', 'gone')).toBe(d)
    expect(setBoardTable(d, 'carrot', 'Sheds')).toBe(d)
    expect(setBoardTable(d, 'gone', 'Sheds')).toBe(d)
  })
})

describe('Lanes from ›', () => {
  const d = beds([board({ reads: 'Beds', board: { lanes: 'c2' } })])

  it('sets the column, and takes it off', () => {
    expect(boardOf(setBoardLanes(d, 'b', 'c3')).board).toEqual({ lanes: 'c3' })
    expect(boardOf(setBoardLanes(d, 'b', null))).toEqual(board({ reads: 'Beds' }))
  })

  it('refuses a column without options and one that is not the table’s; the same map when nothing changes', () => {
    expect(setBoardLanes(d, 'b', 'c1')).toBe(d)
    expect(setBoardLanes(d, 'b', 'gone')).toBe(d)
    expect(setBoardLanes(d, 'b', 'c2')).toBe(d)
    expect(setBoardLanes(d, 'carrot', 'c3')).toBe(d)
    const unread = beds([board()])
    expect(setBoardLanes(unread, 'b', 'c2')).toBe(unread)
    expect(setBoardLanes(unread, 'b', null)).toBe(unread)
  })
})

describe('Rows from ›', () => {
  const d = beds([board({ reads: 'Beds', board: { lanes: 'c2' } })])

  it('None is stored; Boxes is the absence of it', () => {
    const none = setBoardRows(d, 'b', 'none')
    expect(boardOf(none).board).toEqual({ lanes: 'c2', rows: 'none' })
    expect(boardOf(setBoardRows(none, 'b', 'boxes')).board).toEqual({ lanes: 'c2' })
  })

  it('a board left with nothing picked has no settings; the same map when nothing changes', () => {
    const bare = beds([board({ board: { rows: 'none' } })])
    expect(boardOf(setBoardRows(bare, 'b', 'boxes'))).toEqual(board())
    expect(setBoardRows(d, 'b', 'boxes')).toBe(d)
    expect(setBoardRows(bare, 'b', 'none')).toBe(bare)
    expect(setBoardRows(d, 'carrot', 'none')).toBe(d)
  })
})

describe('moving a card', () => {
  const d = beds([board({ reads: 'Beds', board: { lanes: 'c2' } })])

  it('sets the row’s cell to the lane’s option, as the list spells it, and nothing else of the row', () => {
    const moved = moveBoardCard(d, 'b', 'carrot', ' picked ')
    expect(cellsOf(moved, 'carrot')).toEqual({ c1: '2', c2: 'Picked' })
    const before = d.nodes.find((n) => n.id === 'carrot') as MapNode
    expect(moved.nodes.find((n) => n.id === 'carrot')).toEqual({ ...before, cells: { c1: '2', c2: 'Picked' } })
    expect(moved.nodes.filter((n) => n.id !== 'carrot')).toEqual(d.nodes.filter((n) => n.id !== 'carrot'))
  })

  it('moves a row inside a box of the table without taking it out of the box', () => {
    const moved = moveBoardCard(d, 'b', 'chard', 'Sown')
    expect(moved.nodes.find((n) => n.id === 'chard')).toMatchObject({ parentId: 'Herbs', order: 0, cells: { c2: 'Sown', c3: 'North' } })
  })

  it('puts a row with a blank cell in a lane', () => {
    expect(cellsOf(moveBoardCard(d, 'b', 'leek', 'Sprouted'), 'leek')).toEqual({ c2: 'Sprouted' })
  })

  it('takes a row back to Unassigned: its cell is cleared; words that are no option stay', () => {
    expect(cellsOf(moveBoardCard(d, 'b', 'carrot', null), 'carrot')).toEqual({ c1: '2' })
    expect(moveBoardCard(d, 'b', 'leek', null)).toBe(d)
    const odd = { ...d, nodes: d.nodes.map((n): MapNode => (n.id === 'carrot' ? { ...n, cells: { c2: 'Wilted' } } : n)) }
    expect(moveBoardCard(odd, 'b', 'carrot', null)).toBe(odd)
  })

  it('the same map for the lane it is in, however its cell spells it', () => {
    expect(moveBoardCard(d, 'b', 'carrot', 'Sown')).toBe(d)
    const loose = { ...d, nodes: d.nodes.map((n): MapNode => (n.id === 'carrot' ? { ...n, cells: { c2: ' sown ' } } : n)) }
    expect(moveBoardCard(loose, 'b', 'carrot', 'Sown')).toBe(loose)
  })

  it('the same map for an option that is none of the column’s, a box, a row of another table, and a board without lanes', () => {
    expect(moveBoardCard(d, 'b', 'carrot', 'Wilted')).toBe(d)
    expect(moveBoardCard(d, 'b', 'carrot', '')).toBe(d)
    expect(moveBoardCard(d, 'b', 'Herbs', 'Sown')).toBe(d)
    expect(moveBoardCard(d, 'b', 'Beds', 'Sown')).toBe(d)
    expect(moveBoardCard(d, 'b', 'gone', 'Sown')).toBe(d)
    expect(moveBoardCard(d, 'carrot', 'carrot', 'Picked')).toBe(d)
    const other = beds([table('Sheds', 1), item('spade', 'Sheds', 0), board({ reads: 'Beds', board: { lanes: 'c2' } })])
    expect(moveBoardCard(other, 'b', 'spade', 'Sown')).toBe(other)
    const noLanes = beds([board({ reads: 'Beds' })])
    expect(moveBoardCard(noLanes, 'b', 'carrot', 'Picked')).toBe(noLanes)
    const noTable = beds([board({ board: { lanes: 'c2' } })])
    expect(moveBoardCard(noTable, 'b', 'carrot', 'Picked')).toBe(noTable)
  })
})

describe('a board is an object on the canvas', () => {
  const d = beds([item('loose', null, 2, { at: { x: 900, y: 0 } }), board({ reads: 'Beds', board: { lanes: 'c2' }, folded: true })])

  it('is a role of its own, an object as a timeline and a chart are, named Board', () => {
    expect(isMapNodeRole('board')).toBe(true)
    expect(['part', 'item', 'timeline', 'chart', 'board'].filter((r) => isMapNodeRole(r) && isMapObjectRole(r))).toEqual(['timeline', 'chart', 'board'])
    expect(MAP_OBJECT_NAMES.board).toBe('Board')
  })

  it('sits at the top level with a place, and holds nothing', () => {
    expect(addNode(d, { parentId: 'Beds', role: 'board', at: { x: 0, y: 0 } })).toEqual({ doc: d, id: null })
    expect(addNode(d, { parentId: null, role: 'board' })).toEqual({ doc: d, id: null })
    expect(addNode(d, { parentId: 'b' })).toEqual({ doc: d, id: null })
    expect(moveNode(d, 'b', { parentId: 'Beds' })).toBe(d)
    expect(moveNode(d, 'carrot', { parentId: 'b' })).toBe(d)
  })

  it('is listed for the canvas, left out of the outline and Copy as text, and found by name in search', () => {
    expect(objectsOf(d).map((n) => n.id)).toEqual(['b'])
    expect(outlineTop(d).placed.map((n) => n.id)).toEqual(['Beds', 'loose'])
    const rows = outlineRows(d)
    expect([...rows.placed, ...rows.unsorted].some((r) => r.node.id === 'b')).toBe(false)
    expect(mapAsText(d, { kinds: [] })).not.toContain('Board')
    expect(searchMaps('board', { maps: [{ ...d, id: 1 }], openMapId: 1, tasks: [] })).toEqual([
      { kind: 'item', mapId: 1, mapName: 'M', nodeId: 'b', words: 'Board', objectKind: 'board', context: 'Beds' },
    ])
  })

  it('addBoard binds directly to opts.reads and opts.lanes even when several tables exist', () => {
    const second = table('Pots', 3, [
      { id: 'p1', name: 'State', options: ['New', 'Used'] },
      { id: 'p2', name: 'Size', options: ['Small', 'Large'] },
    ])
    const two = beds([second])
    const out = addBoard(two, { x: 800, y: 0 }, 'Size board', { reads: 'Pots', lanes: 'p2' })
    expect(out.id).not.toBeNull()
    const created = out.doc.nodes.find((n) => n.id === out.id)
    expect(created).toMatchObject({ role: 'board', text: 'Size board', reads: 'Pots', board: { lanes: 'p2' } })
  })

  it('takes no type, color, dates, width, cells or task, and never becomes a box or a note', () => {
    expect(setNodeKind(d, 'b', 1)).toBe(d)
    expect(setNodesColor(d, ['b'], '#5b8def')).toBe(d)
    expect(setNodeDates(d, 'b', '2027-01-04', null)).toBe(d)
    expect(setNodeWidth(d, 'b', 300)).toBe(d)
    expect(setCell(d, 'b', 'c2', 'Sown')).toBe(d)
    expect(setNodeTask(d, 'b', 7)).toBe(d)
    expect(setNodeRole(d, 'b', 'part')).toBe(d)
    expect(setNodeRole(d, 'b', 'item')).toBe(d)
    expect(itemContainer(d, 'b')).toBeNull()
  })

  it('ends no line', () => {
    expect(checkLink(d, 'carrot', 'b')).toBe('board')
    expect(checkLink(d, 'b', 'Beds')).toBe('board')
    expect(linkTargets(d, 'carrot').some((n) => n.id === 'b')).toBe(false)
  })

  it('is left as it is by Collapse all and Expand all', () => {
    expect(canUnfoldAll(d)).toBe(false)
    expect(unfoldAll(d)).toBe(d)
    expect(boardOf(foldAll(d)).folded).toBe(true)
    const open = { ...d, nodes: d.nodes.map((n) => (n.id === 'b' ? board({ reads: 'Beds' }) : n)) }
    expect(boardOf(foldAll(open)).folded).toBeUndefined()
  })

  it('is removed alone, and its table removed leaves it reading nothing drawn', () => {
    expect(removeNode(d, 'b').nodes.map((n) => n.id)).toEqual(['Beds', 'carrot', 'Herbs', 'chard', 'leek', 'loose'])
    const without = removeNode(d, 'Beds')
    expect(boardOf(without)).toMatchObject({ role: 'board', reads: 'Beds' })
    expect(without.nodes.some((n) => n.id === 'Beds')).toBe(false)
  })

  it('goes with a copy of the map, still reading its table', () => {
    const copy = duplicateMap(d, 'Copy', new Date(1))
    expect(copy.nodes.find((n) => n.id === 'b')).toMatchObject({ role: 'board', reads: 'Beds', board: { lanes: 'c2' } })
  })
})
