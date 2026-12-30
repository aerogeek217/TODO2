import { describe, it, expect } from 'vitest'
import type { MapDoc, MapGridColumn, MapNode } from '../../../models/maps/map-doc'
import type { MapDates } from '../../../utils/maps/map-dates'
import { sortGrid, type GridSortBy } from '../../../utils/maps/map-sort'

/** Sorting a table by a column: siblings at every level, boxes among themselves, what goes before what. */

function doc(nodes: MapNode[]): MapDoc {
  return { name: 'M', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: new Date(0), modifiedAt: new Date(0) }
}

const COLUMNS: MapGridColumn[] = [
  { id: 'c1', name: 'Shelf', options: ['Top', 'Middle', 'Floor'] },
  { id: 'c2', name: 'Weight' },
  { id: 'c3', name: 'Load', formula: '=Weight * 2' },
]

const table = (columns: MapGridColumn[] = COLUMNS): MapNode => ({ id: 'p', parentId: null, order: 0, role: 'part', text: 'Crates', at: { x: 0, y: 0 }, form: 'grid', columns })
const item = (id: string, parentId: string, order: number, cells?: Record<string, string>, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text: id, ...(cells ? { cells } : {}), ...extra })
const box = (id: string, parentId: string, order: number, cells?: Record<string, string>): MapNode =>
  ({ id, parentId, order, role: 'part', text: id, ...(cells ? { cells } : {}) })

/** The ids under `parentId`, in order. */
const under = (d: MapDoc, parentId: string) => d.nodes.filter((n) => n.parentId === parentId).sort((a, b) => a.order - b.order).map((n) => n.id)
const sorted = (d: MapDoc, by: GridSortBy, direction: 'asc' | 'desc' = 'asc', dates?: ReadonlyMap<string, MapDates>) => sortGrid(d, 'p', by, direction, dates)

/** One level of rows with a weight each: numbers, text, a blank, a formula that works out to nothing. */
const flat = (): MapDoc => doc([
  table(),
  item('plums', 'p', 0, { c2: '20' }),
  item('Tins', 'p', 1, { c2: 'heavy' }),
  item('lids', 'p', 2),
  item('pears', 'p', 3, { c2: '3' }),
  item('jars', 'p', 4, { c2: '1,200' }),
  item('apples', 'p', 5, { c2: 'Light' }),
  item('nets', 'p', 6, { c2: '=Load / 0' }),
])

describe('what goes before what', () => {
  it('Status and Type go in their lists’ order, a task’s status its task’s; none is last', () => {
    const d = doc([
      table(),
      item('a', 'p', 0, undefined, { statusId: 9, kindId: 2 }),
      item('b', 'p', 1),
      item('c', 'p', 2, undefined, { taskId: 5, kindId: 1 }),
      item('d', 'p', 3, undefined, { statusId: 4 }),
    ])
    const facts = {
      statuses: [{ id: 4, name: 'Open' }, { id: 9, name: 'Settled' }, { id: 1, name: 'Late' }] as never,
      kinds: [{ id: 1, name: 'Risk' }, { id: 2, name: 'Goal' }] as never,
      statusOf: (n: MapNode) => (n.taskId === 5 ? 1 : n.statusId),
    }
    expect(under(sortGrid(d, 'p', 'status', 'asc', undefined, facts), 'p')).toEqual(['d', 'a', 'c', 'b'])
    expect(under(sortGrid(d, 'p', 'status', 'desc', undefined, facts), 'p')).toEqual(['c', 'a', 'd', 'b'])
    expect(under(sortGrid(d, 'p', 'type', 'asc', undefined, facts), 'p')).toEqual(['c', 'a', 'b', 'd'])
  })

  it('numbers low to high, then text by the alphabet without regard to case, then blanks', () => {
    expect(under(sorted(flat(), { columnId: 'c2' }), 'p')).toEqual(['pears', 'plums', 'jars', 'Tins', 'apples', 'lids', 'nets'])
  })

  it('descending turns the numbers and the text round, each in its place; blanks stay last', () => {
    expect(under(sorted(flat(), { columnId: 'c2' }, 'desc'), 'p')).toEqual(['jars', 'plums', 'pears', 'apples', 'Tins', 'lids', 'nets'])
  })

  it('worked-out numbers sort as numbers; a formula with no result is a blank', () => {
    // Loads 40, nothing, nothing, 6, 2400, nothing, a fault.
    expect(under(sorted(flat(), { columnId: 'c3' }), 'p')).toEqual(['pears', 'plums', 'jars', 'Tins', 'lids', 'apples', 'nets'])
    expect(under(sorted(flat(), { columnId: 'c3' }, 'desc'), 'p')).toEqual(['jars', 'plums', 'pears', 'Tins', 'lids', 'apples', 'nets'])
  })

  it('a column with options goes in its list’s order, then other numbers, then other text', () => {
    const d = doc([
      table(),
      item('a', 'p', 0, { c1: 'Floor' }),
      item('b', 'p', 1, { c1: 'Attic' }),
      item('c', 'p', 2, { c1: 'top' }),
      item('d', 'p', 3),
      item('e', 'p', 4, { c1: '7' }),
      item('f', 'p', 5, { c1: ' Middle ' }),
      item('g', 'p', 6, { c1: 'Top' }),
    ])
    expect(under(sorted(d, { columnId: 'c1' }), 'p')).toEqual(['c', 'g', 'f', 'a', 'e', 'b', 'd'])
    expect(under(sorted(d, { columnId: 'c1' }, 'desc'), 'p')).toEqual(['a', 'f', 'c', 'g', 'e', 'b', 'd'])
  })

  it('Item sorts by the rows’ words, digits in them read as numbers', () => {
    const d = doc([
      table(),
      item('Crate 10', 'p', 0),
      item('crate 2', 'p', 1),
      item('Barrel', 'p', 2),
      item('', 'p', 3, undefined, { id: 'blank' }),
      item('Crate 1', 'p', 4),
    ])
    expect(under(sorted(d, 'item'), 'p')).toEqual(['Barrel', 'Crate 1', 'crate 2', 'Crate 10', 'blank'])
    expect(under(sorted(d, 'item', 'desc'), 'p')).toEqual(['Crate 10', 'crate 2', 'Crate 1', 'Barrel', 'blank'])
  })

  it('Start and End go by day, rows without one last', () => {
    const d = doc([
      table(),
      item('a', 'p', 0, undefined, { start: '2027-03-01', end: '2027-03-09' }),
      item('b', 'p', 1),
      item('c', 'p', 2, undefined, { start: '2026-12-30' }),
      item('d', 'p', 3, undefined, { start: '2027-01-15', end: '2027-01-20' }),
    ])
    expect(under(sorted(d, 'start'), 'p')).toEqual(['c', 'd', 'a', 'b'])
    expect(under(sorted(d, 'start', 'desc'), 'p')).toEqual(['a', 'd', 'c', 'b'])
    // End: the row with a start alone has none.
    expect(under(sorted(d, 'end'), 'p')).toEqual(['d', 'a', 'b', 'c'])
    expect(under(sorted(d, 'end', 'desc'), 'p')).toEqual(['a', 'd', 'b', 'c'])
  })

  it('the dates given stand in for the nodes’ own (a task item’s are its task’s)', () => {
    const d = doc([
      table(),
      item('a', 'p', 0, undefined, { start: '2027-03-01' }),
      item('b', 'p', 1, undefined, { taskId: 7 }),
      item('c', 'p', 2, undefined, { start: '2027-01-15' }),
    ])
    const dates = new Map<string, MapDates>([['a', { start: '2027-03-01' }], ['b', { start: '2027-02-01', end: '2027-02-03' }], ['c', { start: '2027-01-15' }]])
    expect(under(sorted(d, 'start', 'asc', dates), 'p')).toEqual(['c', 'b', 'a'])
    expect(under(sorted(d, 'end', 'asc', dates), 'p')).toEqual(['b', 'a', 'c'])
    // Without them the task item has none.
    expect(under(sorted(d, 'start'), 'p')).toEqual(['c', 'a', 'b'])
  })

  it('rows that compare equal keep their order, both ways', () => {
    const d = doc([
      table(),
      item('a', 'p', 0, { c2: '5' }),
      item('b', 'p', 1, { c2: '2' }),
      item('c', 'p', 2, { c2: '5.0' }),
      item('d', 'p', 3, { c2: '2' }),
    ])
    expect(under(sorted(d, { columnId: 'c2' }), 'p')).toEqual(['b', 'd', 'a', 'c'])
    expect(under(sorted(d, { columnId: 'c2' }, 'desc'), 'p')).toEqual(['a', 'c', 'b', 'd'])
  })
})

describe('siblings at every level', () => {
  /** Two boxes inside the table, an item under an item, and rows outside any box, between and after the boxes. */
  const nested = (headings: { cold?: Record<string, string>; dry?: Record<string, string> } = {}): MapDoc => doc([
    table(),
    item('loose-b', 'p', 0, { c2: '9' }),
    box('cold', 'p', 1, headings.cold),
    item('plums', 'cold', 0, { c2: '20' }),
    item('pears', 'cold', 1, { c2: '3' }),
    item('skins', 'pears', 0, { c2: '8' }),
    item('pips', 'pears', 1, { c2: '1' }),
    item('loose-a', 'p', 2, { c2: '4' }),
    box('dry', 'p', 3, headings.dry),
    item('tins', 'dry', 0, { c2: '7' }),
    item('jars', 'dry', 1, { c2: '6' }),
    box('inner', 'dry', 2),
    item('nets', 'inner', 0, { c2: '2' }),
    item('lids', 'inner', 1, { c2: '1' }),
    item('other', 'elsewhere', 0, { c2: '0' }),
    { id: 'elsewhere', parentId: null, order: 1, role: 'part', text: 'Elsewhere', at: { x: 500, y: 0 } },
  ])

  it('sorts the table’s own rows, each box’s rows and the rows under an item, each among themselves', () => {
    const d = nested()
    const out = sorted(d, { columnId: 'c2' })
    // The boxes keep their places (no heading cell): the items go into the places items held.
    expect(under(out, 'p')).toEqual(['loose-a', 'cold', 'loose-b', 'dry'])
    expect(under(out, 'cold')).toEqual(['pears', 'plums'])
    expect(under(out, 'pears')).toEqual(['pips', 'skins'])
    expect(under(out, 'dry')).toEqual(['jars', 'tins', 'inner'])
    expect(under(out, 'inner')).toEqual(['lids', 'nets'])
    // Nothing else moves: no row leaves its parent, and another box is left alone.
    expect(out.nodes.map((n) => [n.id, n.parentId])).toEqual(d.nodes.map((n) => [n.id, n.parentId]))
    expect(out.nodes.find((n) => n.id === 'other')).toBe(d.nodes.find((n) => n.id === 'other'))
    expect(under(out, 'elsewhere')).toEqual(['other'])
  })

  it('siblings are numbered 0, 1, 2, … and only the rows that moved are written', () => {
    const d = nested()
    const out = sorted(d, { columnId: 'c2' })
    for (const parent of ['p', 'cold', 'pears', 'dry', 'inner']) {
      expect(out.nodes.filter((n) => n.parentId === parent).map((n) => n.order).sort(), parent).toEqual(d.nodes.filter((n) => n.parentId === parent).map((_, i) => i))
    }
    for (const id of ['p', 'cold', 'dry', 'inner', 'other', 'elsewhere']) expect(out.nodes.find((n) => n.id === id), id).toBe(d.nodes.find((n) => n.id === id))
    // Only `order` changes on a row that moved.
    const moved = out.nodes.find((n) => n.id === 'pears')
    expect(moved).toEqual({ ...d.nodes.find((n) => n.id === 'pears'), order: 0 })
  })

  it('boxes are sorted among themselves by their heading’s cell when any has one', () => {
    const d = nested({ cold: { c2: '=sum(Weight)' }, dry: { c2: '5' } })
    // Cold's rows add up to 32; Dry holds 5.
    expect(under(sorted(d, { columnId: 'c2' }), 'p')).toEqual(['loose-a', 'dry', 'loose-b', 'cold'])
    expect(under(sorted(d, { columnId: 'c2' }, 'desc'), 'p')).toEqual(['loose-b', 'cold', 'loose-a', 'dry'])
    // One heading with a value is enough: the box without one goes last.
    const one = nested({ dry: { c2: '5' } })
    expect(under(sorted(one, { columnId: 'c2' }), 'p')).toEqual(['loose-a', 'dry', 'loose-b', 'cold'])
    expect(under(sorted(one, { columnId: 'c2' }, 'desc'), 'p')).toEqual(['loose-b', 'dry', 'loose-a', 'cold'])
  })

  it('by Item the boxes go by their titles; by Start or End they keep their places', () => {
    const d = doc([
      table(),
      box('Wet', 'p', 0),
      item('b', 'Wet', 0, undefined, { start: '2027-02-01' }),
      item('a', 'Wet', 1, undefined, { start: '2027-01-01' }),
      { ...box('Dry', 'p', 1), start: '2026-01-01' },
    ])
    expect(under(sorted(d, 'item'), 'p')).toEqual(['Dry', 'Wet'])
    expect(under(sorted(d, 'item'), 'Wet')).toEqual(['a', 'b'])
    const byStart = sorted(d, 'start')
    expect(under(byStart, 'p')).toEqual(['Wet', 'Dry'])
    expect(under(byStart, 'Wet')).toEqual(['a', 'b'])
  })
})

describe('nothing to do', () => {
  it('the same map when the rows are already in place', () => {
    const d = doc([table(), item('a', 'p', 0, { c2: '1' }), item('b', 'p', 1, { c2: '2' })])
    expect(sorted(d, { columnId: 'c2' })).toBe(d)
    expect(sorted(d, { columnId: 'c2' }, 'desc')).not.toBe(d)
  })

  it('the same map for a box that is not there, an item, or a column that is not the table’s', () => {
    const d = flat()
    expect(sortGrid(d, 'nobody', 'item', 'asc')).toBe(d)
    expect(sortGrid(d, 'plums', 'item', 'asc')).toBe(d)
    expect(sorted(d, { columnId: 'c9' })).toBe(d)
  })

  it('a table of blanks is left as it is', () => {
    const d = doc([table(), item('b', 'p', 0), item('a', 'p', 1)])
    expect(sorted(d, { columnId: 'c2' })).toBe(d)
    expect(sorted(d, 'start', 'desc')).toBe(d)
  })
})
