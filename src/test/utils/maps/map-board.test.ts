import { describe, it, expect } from 'vitest'
import type { MapBoard, MapColumnColors, MapDoc, MapGridColumn, MapNode } from '../../../models/maps/map-doc'
import { BOARD_LANE_WIDTH, boardDefaults, boardRoom, cardBoard, laneColumns, lanesColumn, readBoard, type BoardRead } from '../../../utils/maps/map-board'
import { gridValues } from '../../../utils/maps/map-cells'
import { scaleColor } from '../../../utils/maps/map-colors'
import { kidsByParent } from '../../../utils/maps/map-tables'

/** What a board reads of a table: its lanes, its rows and the cards in each. */

const GRAY = '#8a8f98'
const AMBER = '#e9a23b'
const GREEN = '#4fb286'

const item = (id: string, parentId: string, order: number, cells?: Record<string, string>, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text: id, ...(cells ? { cells } : {}), ...extra })

const box = (id: string, parentId: string, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'part', text: id, ...extra })

function doc(nodes: MapNode[]): MapDoc {
  return { name: 'M', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: new Date(0), modifiedAt: new Date(0) }
}

const STAGE_RULES: MapColumnColors = { kind: 'rules', rules: [{ test: 'is', value: 'Waiting', color: GRAY }, { test: 'is', value: 'Ready', color: GREEN }] }

const COLUMNS: MapGridColumn[] = [
  { id: 'c1', name: 'Hours' },
  { id: 'c2', name: 'Stage', options: ['Waiting', 'On the stand', 'Ready'], colors: STAGE_RULES },
  { id: 'c3', name: 'Bench', options: ['Left', 'Right'] },
  { id: 'c4', name: 'Remark', options: [] },
]

/**
 * A table of repairs: two rows of its own (one of them between the boxes),
 * a box of road bikes holding two rows and a box with one more, a box of
 * city bikes holding one row, and an empty box; then a board.
 */
function repairs(board: MapBoard | undefined = { lanes: 'c2' }, columns: MapGridColumn[] = COLUMNS): MapDoc {
  return doc([
    { id: 'p', parentId: null, order: 0, role: 'part', text: 'Repairs', at: { x: 0, y: 0 }, form: 'grid', columns },
    item('tandem', 'p', 0, { c2: 'Ready', c3: 'Left' }),
    box('Road', 'p', 1),
    item('tourer', 'Road', 0, { c2: 'Waiting', c3: 'Left' }),
    item('racer', 'Road', 1, { c2: ' on the STAND ' }),
    box('Frames', 'Road', 2),
    item('steel', 'Frames', 0, { c2: 'Waiting' }),
    item('trike', 'p', 2, { c2: 'Waiting' }),
    box('City', 'p', 3),
    item('cruiser', 'City', 0, { c2: 'Ready' }),
    item('folder', 'City', 1),
    item('cargo', 'City', 2, { c2: 'Sold' }),
    box('Kids', 'p', 4),
    { id: 'b', parentId: null, order: 1, role: 'board', text: 'Board', at: { x: 0, y: 500 }, reads: 'p', ...(board ? { board } : {}) },
  ])
}

const boardOf = (d: MapDoc) => d.nodes.find((n) => n.role === 'board') as MapNode
const read = (d: MapDoc): BoardRead => readBoard(d, kidsByParent(d), boardOf(d))
function drawn(d: MapDoc): Extract<BoardRead, { state: 'drawn' }> {
  const out = read(d)
  if (out.state !== 'drawn') throw new Error(`not drawn: ${out.state}`)
  return out
}
/** The rows as `name: lane | lane | lane`, each lane its cards' ids. */
const shape = (d: MapDoc) => drawn(d).rows.map((r) => `${r.box?.id ?? '-'}: ${r.lanes.map((cards) => cards.map((c) => c.id).join(',')).join(' | ')}`)

describe('what makes a board’s lanes', () => {
  it('offers the table’s columns that have options, in order', () => {
    const table = repairs().nodes[0] as MapNode
    expect(laneColumns(table).map((c) => c.name)).toEqual(['Stage', 'Bench'])
    expect(laneColumns({})).toEqual([])
  })

  it('takes the column picked while it has options; else none', () => {
    const table = repairs().nodes[0] as MapNode
    expect(lanesColumn(table, { board: { lanes: 'c3' } })?.name).toBe('Bench')
    expect(lanesColumn(table, {})).toBeNull()
    expect(lanesColumn(table, { board: { rows: 'none' } })).toBeNull()
    expect(lanesColumn(table, { board: { lanes: 'c1' } })).toBeNull()
    expect(lanesColumn(table, { board: { lanes: 'c4' } })).toBeNull()
    expect(lanesColumn(table, { board: { lanes: 'gone' } })).toBeNull()
  })

  it('a board placed on a map with one table reads it, its lanes the first column with options', () => {
    expect(boardDefaults(repairs())).toEqual({ reads: 'p', board: { lanes: 'c2' } })
    const plain = repairs(undefined, [{ id: 'c1', name: 'Hours' }])
    expect(boardDefaults(plain)).toEqual({ reads: 'p' })
  })

  it('a board placed on a map with no table, or with several, reads nothing yet', () => {
    expect(boardDefaults(doc([]))).toEqual({})
    const two = repairs()
    two.nodes.push({ id: 'q', parentId: null, order: 2, role: 'part', text: 'Parts', at: { x: 600, y: 0 }, form: 'grid', columns: COLUMNS })
    expect(boardDefaults(two)).toEqual({})
  })

})

describe('the board a row is a card of', () => {
  const nodeOf = (d: MapDoc, id: string) => d.nodes.find((n) => n.id === id) as MapNode
  const card = (d: MapDoc, id: string, boardId?: string) => cardBoard(d, kidsByParent(d), nodeOf(d, id), boardId)

  it('finds a row’s lane by what its cell shows, without regard to case or the space around it', () => {
    const d = repairs()
    expect(['tandem', 'tourer', 'racer', 'steel', 'folder', 'cargo'].map((id) => card(d, id)?.lane)).toEqual([2, 0, 1, 0, -1, -1])
    expect(card(d, 'tandem')).toEqual({ board: boardOf(d), lanes: ['Waiting', 'On the stand', 'Ready'], lane: 2 })
  })

  it('is the map’s first board that reads the row’s table and has lanes, or the one named', () => {
    const d = repairs({})
    d.nodes.push(
      { id: 'b2', parentId: null, order: 2, role: 'board', text: 'By bench', at: { x: 0, y: 900 }, reads: 'p', board: { lanes: 'c3' } },
      { id: 'b3', parentId: null, order: 3, role: 'board', text: 'By stage', at: { x: 0, y: 1300 }, reads: 'p', board: { lanes: 'c2' } },
    )
    // The first board has no lanes yet: the next one is the row's.
    expect([card(d, 'tandem')?.board.id, card(d, 'tandem')?.lane]).toEqual(['b2', 0])
    expect([card(d, 'tandem', 'b3')?.board.id, card(d, 'tandem', 'b3')?.lane]).toEqual(['b3', 2])
    expect(card(d, 'tandem', 'b')).toBeNull()
    expect(card(d, 'tandem', 'gone')).toBeNull()
  })

  it('is none for a box, an object, a row of another table or a map without a board', () => {
    const d = repairs()
    d.nodes.push(
      { id: 'q', parentId: null, order: 2, role: 'part', text: 'Parts', at: { x: 600, y: 0 }, form: 'grid', columns: COLUMNS },
      item('chain', 'q', 0, { c2: 'Ready' }),
    )
    expect(['Road', 'p', 'b', 'chain'].map((id) => card(d, id))).toEqual([null, null, null, null])
    const bare = { ...d, nodes: d.nodes.filter((n) => n.role !== 'board') }
    expect(card(bare, 'tandem')).toBeNull()
  })
})

describe('the room a board takes', () => {
  it('is its lanes side by side, each as wide as the next, and its rows as tall as their fullest lane', () => {
    const boxes = boardRoom(read(repairs()))
    const none = boardRoom(read(repairs({ lanes: 'c2', rows: 'none' })))
    const bench = boardRoom(read(repairs({ lanes: 'c3', rows: 'none' })))
    // Three lanes, and the row names beside them when the rows are the boxes.
    expect(none.w - bench.w).toBe(BOARD_LANE_WIDTH)
    expect(boxes.w).toBeGreaterThan(none.w)
    // Four rows of at most two cards are taller than one row of three.
    expect(boxes.h).toBeGreaterThan(none.h)
    expect(none.h).toBeGreaterThan(bench.h)
  })

  it('is its header and one line when it has nothing to draw', () => {
    expect(read(repairs({})).state).toBe('lanes')
    expect(boardRoom(read(repairs({})))).toEqual(boardRoom({ state: 'table' }))
    expect(boardRoom({ state: 'table' }).h).toBeLessThan(boardRoom(read(repairs({ lanes: 'c3', rows: 'none' }))).h)
  })
})

describe('a board with nothing to draw', () => {
  it('reads no table: none picked, or what it names is gone or no table now', () => {
    const d = repairs()
    const kids = kidsByParent(d)
    expect(readBoard(d, kids, {})).toEqual({ state: 'table' })
    expect(readBoard(d, kids, { reads: 'gone', board: { lanes: 'c2' } })).toEqual({ state: 'table' })
    expect(readBoard(d, kids, { reads: 'Road', board: { lanes: 'c2' } })).toEqual({ state: 'table' })
  })

  it('has its table and no lanes: no column picked, one that is gone, or one without options', () => {
    const d = repairs()
    const kids = kidsByParent(d)
    for (const board of [undefined, {}, { rows: 'none' as const }, { lanes: 'gone' }, { lanes: 'c1' }, { lanes: 'c4' }]) {
      const out = readBoard(d, kids, { reads: 'p', ...(board ? { board } : {}) })
      expect(out.state, JSON.stringify(board)).toBe('lanes')
      expect(out.state === 'lanes' && out.table.id).toBe('p')
    }
  })
})

describe('a board’s lanes', () => {
  it('are the column’s options in the list’s order, each with its count; an option no row uses is an empty lane', () => {
    const out = drawn(repairs({ lanes: 'c3' }))
    expect(out.column?.name).toBe('Bench')
    expect(out.lanes).toEqual([{ option: 'Left', color: null, count: 2 }, { option: 'Right', color: null, count: 0 }])
    expect(out.rows.every((r) => r.lanes.length === 2 && r.lanes[1]?.length === 0)).toBe(true)
  })

  it('take the color their option has in the column, by its rules or along its scale; none without colors', () => {
    expect(drawn(repairs()).lanes).toEqual([
      { option: 'Waiting', color: GRAY, count: 3 },
      { option: 'On the stand', color: null, count: 1 },
      { option: 'Ready', color: GREEN, count: 2 },
    ])
    const scale: MapColumnColors = { kind: 'scale', low: GRAY, high: AMBER }
    const scaled = COLUMNS.map((c) => (c.id === 'c2' ? { ...c, colors: scale } : c))
    expect(drawn(repairs({ lanes: 'c2' }, scaled)).lanes.map((l) => l.color)).toEqual([scaleColor(scale, 0), scaleColor(scale, 0.5), scaleColor(scale, 1)])
  })
})

describe('a board’s cards', () => {
  it('are the item rows whose cell shows an option, each in its lane; a blank cell and any other text are not on the board', () => {
    const cards = drawn(repairs({ lanes: 'c2', rows: 'none' })).rows.flatMap((r) => r.lanes.flat()).map((c) => c.id)
    expect([...cards].sort()).toEqual(['cruiser', 'racer', 'steel', 'tandem', 'tourer', 'trike'])
  })

  it('keep the table’s order within a lane', () => {
    expect(shape(repairs({ lanes: 'c2', rows: 'none' }))).toEqual(['-: tourer,steel,trike | racer | tandem,cruiser'])
  })

  it('are the nodes themselves, so a card draws as its row does', () => {
    const d = repairs()
    const [first] = drawn(d).rows.flatMap((r) => r.lanes[2] ?? [])
    expect(first).toBe(d.nodes.find((n) => n.id === 'tandem'))
  })

  it('include a row collapsed away in the table, and an item under an item', () => {
    const d = repairs()
    const folded = { ...d, nodes: d.nodes.map((n): MapNode => (n.id === 'Road' ? { ...n, folded: true } : n)) }
    expect(shape(folded)).toEqual(shape(d))
    folded.nodes.push(item('spokes', 'tandem', 0, { c2: 'Ready' }))
    expect(shape(folded)[0]).toBe('-: trike |  | tandem,spokes')
  })

  it('read a cell a formula works out as the table shows it', () => {
    const columns: MapGridColumn[] = [{ id: 'c1', name: 'Hours' }, { id: 'c2', name: 'Size', options: ['1', '2'], formula: '=Hours' }]
    const d = doc([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'Repairs', at: { x: 0, y: 0 }, form: 'grid', columns },
      item('one', 'p', 0, { c1: '1' }),
      item('two', 'p', 1, { c1: '2' }),
      item('typed', 'p', 2, { c1: '1', c2: '2' }),
      item('nine', 'p', 3, { c1: '9' }),
      { id: 'b', parentId: null, order: 1, role: 'board', text: 'Board', at: { x: 0, y: 500 }, reads: 'p', board: { lanes: 'c2' } },
    ])
    expect(shape(d)).toEqual(['-: one | two,typed'])
  })

  it('use the values handed in, when the caller has worked them out', () => {
    const d = repairs()
    const kids = kidsByParent(d)
    const values = gridValues(kids, d.nodes[0] as MapNode)
    expect(readBoard(d, kids, boardOf(d), undefined, values)).toEqual(read(d))
  })
})

describe('a board’s rows', () => {
  it('from the boxes: the rows in no box first, unnamed; then a row per box inside the table, in its order, a box in a box under its own', () => {
    const out = drawn(repairs())
    expect(out.byBox).toBe(true)
    expect(shape(repairs())).toEqual([
      '-: trike |  | tandem',
      'Road: tourer,steel | racer | ',
      'City:  |  | cruiser',
      'Kids:  |  | ',
    ])
  })

  it('from the boxes: no unnamed row when no row outside a box is a card', () => {
    const d = repairs()
    const bare = { ...d, nodes: d.nodes.map((n): MapNode => (n.id === 'tandem' || n.id === 'trike' ? item(n.id, 'p', n.order) : n)) }
    expect(shape(bare).map((r) => r.split(':')[0])).toEqual(['Road', 'City', 'Kids'])
  })

  it('from the boxes: a table without boxes is one unnamed row, with or without cards', () => {
    const flat = doc([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'Repairs', at: { x: 0, y: 0 }, form: 'grid', columns: COLUMNS },
      item('tandem', 'p', 0, { c2: 'Ready' }),
      { id: 'b', parentId: null, order: 1, role: 'board', text: 'Board', at: { x: 0, y: 500 }, reads: 'p', board: { lanes: 'c2' } },
    ])
    expect(shape(flat)).toEqual(['-:  |  | tandem'])
    const empty = { ...flat, nodes: flat.nodes.filter((n) => n.id !== 'tandem') }
    expect(shape(empty)).toEqual(['-:  |  | '])
  })

  it('off: one unnamed row holding every card', () => {
    const out = drawn(repairs({ lanes: 'c2', rows: 'none' }))
    expect(out.byBox).toBe(false)
    expect(out.rows).toHaveLength(1)
    expect(out.rows[0]?.box).toBeNull()
    expect(out.lanes.map((l) => l.count)).toEqual([3, 1, 2])
  })

  it('never draws a node twice, nor an object', () => {
    const d = repairs()
    d.nodes.push({ id: 't', parentId: 'p', order: 9, role: 'timeline', text: 'T' }, item('tandem', 'City', 5, { c2: 'Ready' }))
    expect(drawn(d).lanes.map((l) => l.count)).toEqual([3, 1, 2])
  })
})

describe('unassigned lane and lane totals', () => {
  const buildBoard = (board: MapNode['board']): MapDoc => {
    const cols: MapGridColumn[] = [
      { id: 'c1', name: 'Stage', options: ['Todo', 'Doing', 'Done'] },
      { id: 'c2', name: 'Points' },
      { id: 'c3', name: 'Double', formula: '=Points * 2' },
    ]
    return doc([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'Work', at: { x: 0, y: 0 }, form: 'grid', columns: cols },
      { id: 'g1', parentId: 'p', order: 0, role: 'part', text: 'Core' },
      item('a', 'g1', 0, { c1: 'Todo', c2: '0' }),
      item('b', 'g1', 1, { c1: 'Todo', c2: 'bad' }),
      item('c', 'p', 1, { c1: 'Doing', c2: '4', c3: '10' }),
      item('d', 'g1', 2, { c1: 'Doing', c2: '6' }),
      item('e', 'p', 2, { c1: '' }),
      item('f', 'g1', 3, { c1: 'Legacy', c2: '5' }),
      item('g', 'p', 3, { c1: 'Done' }),
      { id: 'b', parentId: null, order: 1, role: 'board', text: 'Board', at: { x: 0, y: 500 }, reads: 'p', board },
    ])
  }

  it('counts blank and unrecognized rows outside visible lanes and shows them in the optional Unassigned lane without losing unmatched text', () => {
    const off = drawn(buildBoard({ lanes: 'c1' }))
    expect(off.unassignedCount).toBe(2)
    expect(off.showUnassigned).toBe(false)
    expect(off.lanes.map((l) => [l.option, l.count])).toEqual([['Todo', 2], ['Doing', 2], ['Done', 1]])
    expect(off.unmatchedText.get('f')).toBe('Legacy')
    expect(off.unmatchedText.has('e')).toBe(false)

    const on = drawn(buildBoard({ lanes: 'c1', unassigned: true }))
    expect(on.showUnassigned).toBe(true)
    expect(on.unassignedCount).toBe(2)
    expect(on.lanes.at(-1)).toMatchObject({ option: 'Unassigned', count: 2, unassigned: true })
    expect(on.rows.flatMap((r) => r.lanes[3] ?? []).map((n) => n.id)).toEqual(['e', 'f'])
  })

  it('computes Sum and Average totals using evaluated values and overrides, including zero, distinguishing no numeric values from zero, and handling removed columns', () => {
    // Sum of Points: Todo has 0 and 'bad' -> total 0 ('0'); Doing has 4 + 6 -> 10; Done has blank -> null ('—'); Unassigned has blank + 5 -> 5.
    const sumPoints = drawn(buildBoard({ lanes: 'c1', unassigned: true, total: { columnId: 'c2', fn: 'sum' } }))
    expect(sumPoints.lanes.map((l) => [l.option, l.count, l.total, l.totalText])).toEqual([
      ['Todo', 2, 0, '0'],
      ['Doing', 2, 10, '10'],
      ['Done', 1, null, '—'],
      ['Unassigned', 2, 5, '5'],
    ])

    // Average of Double (formula '=Points * 2', override '10' on item c, 6*2=12 on item d -> avg(10, 12) = 11).
    const avgDouble = drawn(buildBoard({ lanes: 'c1', total: { columnId: 'c3', fn: 'avg' } }))
    expect(avgDouble.lanes.map((l) => [l.option, l.total, l.totalText])).toEqual([
      ['Todo', 0, '0'],
      ['Doing', 11, '11'],
      ['Done', null, '—'],
    ])

    // Removed metric column degrades gracefully without throwing or showing stale totals.
    const removed = drawn(buildBoard({ lanes: 'c1', total: { columnId: 'gone', fn: 'sum' } }))
    expect(removed.totalMetric).toBeNull()
    expect(removed.lanes.every((l) => l.total === undefined && l.totalText === undefined)).toBe(true)
  })
})

describe('a board by status or type', () => {
  const FACTS: NonNullable<Parameters<typeof readBoard>[3]> = {
    statuses: [{ id: 1, name: 'Open', color: AMBER, sortOrder: 0 }, { id: 2, name: 'Settled', color: GREEN, sortOrder: 1 }],
    kinds: [{ id: 5, name: 'Idea', icon: 'idea', color: GRAY, sortOrder: 0 }],
    statusOf: (n) => (n.taskId === 9 ? 2 : n.statusId),
  }
  const list = (board: MapBoard) => doc([
    { id: 'l', parentId: null, order: 0, role: 'part', text: 'Shed', at: { x: 0, y: 0 } },
    item('shelf', 'l', 0, undefined, { statusId: 1, kindId: 5 }),
    item('wood', 'shelf', 0),
    item('hooks', 'shelf', 1, undefined, { statusId: 2 }),
    item('paint', 'l', 1, undefined, { taskId: 9 }),
    item('lamp', 'l', 2, undefined, { statusId: 77 }),
    { id: 'b', parentId: null, order: 1, role: 'board', text: 'Board', at: { x: 0, y: 500 }, reads: 'l', board },
  ])
  const lanes = (board: MapBoard) => {
    const d = list(board)
    const out = readBoard(d, kidsByParent(d), boardOf(d), FACTS)
    if (out.state !== 'drawn') throw new Error(out.state)
    return out.lanes.map((l, i) => [l.option, l.value, out.rows.flatMap((r) => r.lanes[i] ?? []).map((c) => c.id)])
  }

  it('has a lane per status; a task’s is its task’s, a removed status is none, and a detail without one is no card', () => {
    expect(lanes({ by: 'status', unassigned: true })).toEqual([
      ['Open', 1, ['shelf']],
      ['Settled', 2, ['hooks', 'paint']],
      ['No status', null, ['lamp']],
    ])
  })

  it('has a lane per type', () => {
    expect(lanes({ by: 'type', unassigned: true })).toEqual([['Idea', 5, ['shelf']], ['No type', null, ['paint', 'lamp']]])
  })

  it('is what a new board is on a map with one box and no table', () => {
    const d = list({})
    expect(boardDefaults({ ...d, nodes: d.nodes.filter((n) => n.id !== 'b') })).toEqual({ reads: 'l', board: { by: 'status', unassigned: true } })
  })
})
