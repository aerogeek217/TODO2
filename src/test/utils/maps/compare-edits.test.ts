import { describe, it, expect } from 'vitest'
import { MAP_OBJECT_NAMES, isMapObjectRole, isMapReaderRole, type MapDoc, type MapGridColumn, type MapNode } from '../../../models/maps/map-doc'
import { addComparison, setCompareBest, setCompareColumn, setCompareRows, setCompareTable } from '../../../utils/maps/compare-edits'
import { bestColumns, bestOf, bestOptions, compareRoom, optionRows, readCompare } from '../../../utils/maps/map-compare'
import { addNode, duplicateMap, moveNode, removeNode } from '../../../utils/maps/map-edits'
import { kidsByParent } from '../../../utils/maps/map-tables'
import { canUnfoldAll, foldAll } from '../../../utils/maps/fold-all'
import { checkLink } from '../../../utils/maps/map-links'
import { objectsOf, outlineRows } from '../../../utils/maps/outline'
import { mapAsText } from '../../../utils/maps/map-text'
import { searchMaps } from '../../../utils/maps/map-search'

/** A comparison that reads a table: what it draws of it, its edits, and the comparison as an object on the canvas. */

const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })

function doc(nodes: MapNode[]): MapDoc {
  return { name: 'M', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: new Date(0), modifiedAt: new Date(0) }
}

const COLUMNS: MapGridColumn[] = [
  { id: 'c1', name: 'Cost' },
  { id: 'c2', name: 'Stage', options: ['Asked', 'Booked'] },
  { id: 'c3', name: 'Notes', hidden: true },
]

const table = (id: string, order: number, columns: MapGridColumn[] = COLUMNS): MapNode =>
  ({ id, parentId: null, order, role: 'part', text: id, at: { x: order * 500, y: 0 }, form: 'grid', columns, hiddenColumns: ['start', 'end'] })

/** A table of stalls: two rows in it, a box of two more, and points under the first row. */
const stalls = (extra: MapNode[] = []): MapDoc => doc([
  table('Stalls', 0),
  item('cakes', 'Stalls', 0, { cells: { c1: '12', c2: 'Booked' } }),
  item('shade', 'cakes', 0),
  item('queue', 'cakes', 1),
  { id: 'Games', parentId: 'Stalls', order: 1, role: 'part', text: 'Games' },
  item('hoops', 'Games', 0, { cells: { c1: '4' } }),
  item('darts', 'Games', 1),
  item('pies', 'Stalls', 2),
  ...extra,
])

const compare = (extra: Partial<MapNode> = {}): MapNode => ({ id: 'k', parentId: null, order: 5, role: 'comparison', text: 'Comparison', at: { x: 0, y: 400 }, ...extra })
const compareOf = (d: MapDoc, id = 'k') => d.nodes.find((n) => n.id === id) as MapNode
const ids = (nodes: readonly { id: string }[]) => nodes.map((n) => n.id)
const keys = (columns: readonly { key: string }[]) => columns.map((c) => c.key)

describe('what a comparison reads', () => {
  const d = stalls()
  const kids = kidsByParent(d)

  it('its options are the table’s rows under no other row, a box’s walked into, in the table’s order', () => {
    expect(ids(optionRows(kids, compareOf(d, 'Stalls')))).toEqual(['cakes', 'hoops', 'darts', 'pies'])
  })

  it('draws every option and every column the table draws when nothing is picked', () => {
    const read = readCompare(d, kids, compare({ reads: 'Stalls' }))
    if (read.state !== 'drawn') throw new Error(read.state)
    expect(ids(read.options)).toEqual(['cakes', 'hoops', 'darts', 'pies'])
    expect(keys(read.columns)).toEqual(['c1', 'c2'])
    expect(read.values.shown('cakes', 'c1')).toBe('12')
  })

  it('draws the rows picked in the table’s order, and leaves out the columns it omits', () => {
    const read = readCompare(d, kids, compare({ reads: 'Stalls', compare: { rows: ['pies', 'cakes', 'gone'], omit: ['c2'] } }))
    if (read.state !== 'drawn') throw new Error(read.state)
    expect(ids(read.options)).toEqual(['cakes', 'pies'])
    expect(keys(read.columns)).toEqual(['c1'])
  })

  it('says why it draws nothing: no table, a table with no rows, no row picked', () => {
    expect(readCompare(d, kids, compare())).toEqual({ state: 'table' })
    expect(readCompare(d, kids, compare({ reads: 'cakes' }))).toEqual({ state: 'table' })
    const empty = doc([table('Empty', 0)])
    expect(readCompare(empty, kidsByParent(empty), compare({ reads: 'Empty' }))).toMatchObject({ state: 'rows', picked: false })
    expect(readCompare(d, kids, compare({ reads: 'Stalls', compare: { rows: [] } }))).toMatchObject({ state: 'rows', picked: true })
  })

  it('takes room for each option and each column', () => {
    const one = readCompare(d, kids, compare({ reads: 'Stalls', compare: { rows: ['cakes'] } }))
    const all = readCompare(d, kids, compare({ reads: 'Stalls' }))
    expect(compareRoom(all, kids).w).toBeGreaterThan(compareRoom(one, kids).w)
    expect(compareRoom({ state: 'table' }, kids)).toEqual({ w: 260, h: 64 })
  })
})

describe('a comparison’s date columns', () => {
  const dated = (hiddenColumns: MapNode['hiddenColumns']): MapDoc => {
    const d = stalls([compare({ reads: 'Stalls' })])
    return { ...d, nodes: d.nodes.map((n) => (n.id === 'Stalls' ? { ...n, hiddenColumns, columnNames: { end: 'Due' } } : n)) }
  }
  const columnsRead = (d: MapDoc) => {
    const read = readCompare(d, kidsByParent(d), compareOf(d))
    if (read.state !== 'drawn') throw new Error(read.state)
    return read.columns
  }

  it('are drawn first, under the table’s own names, when the table draws them', () => {
    expect(columnsRead(dated([])).map((c) => c.name)).toEqual(['Start', 'Due', 'Cost', 'Stage'])
    expect(keys(columnsRead(dated(undefined)))).toEqual(['start', 'end', 'c1', 'c2'])
    expect(keys(columnsRead(dated(['start'])))).toEqual(['end', 'c1', 'c2'])
    expect(keys(columnsRead(dated(['start', 'end'])))).toEqual(['c1', 'c2'])
  })

  it('are left out and drawn again by Columns ›, apart from the added ones', () => {
    const d = dated([])
    const one = setCompareColumn(d, 'k', 'end', false)
    expect(compareOf(one).compare).toEqual({ omitDates: ['end'] })
    expect(keys(columnsRead(one))).toEqual(['start', 'c1', 'c2'])
    const both = setCompareColumn(one, 'k', 'start', false)
    expect(compareOf(both).compare).toEqual({ omitDates: ['start', 'end'] })
    expect(setCompareColumn(both, 'k', 'start', false)).toBe(both)
    expect(compareOf(setCompareColumn(both, 'k', { columnId: 'c1' }, false)).compare).toEqual({ omit: ['c1'], omitDates: ['start', 'end'] })
    expect(compareOf(setCompareColumn(one, 'k', 'end', true)).compare).toBeUndefined()
    // Another table draws every column again.
    expect(compareOf(setCompareTable({ ...both, nodes: [...both.nodes, table('Sheds', 1)] }, 'k', 'Sheds')).compare).toBeUndefined()
  })
})

describe('the best value of each line', () => {
  const COLS: MapGridColumn[] = [
    { id: 'c1', name: 'Cost' },
    { id: 'c2', name: 'Stage', options: ['Asked', 'Booked'] },
    { id: 'c3', name: 'Stars', options: ['1', '2', '3'] },
    { id: 'c4', name: 'Each', formula: '=[Cost] / 3' },
    { id: 'c5', name: 'Says' },
  ]
  const row = (id: string, order: number, cells?: Record<string, string>, extra: Partial<MapNode> = {}) => item(id, 'T', order, { ...(cells ? { cells } : {}), ...extra })
  const read = (rows: MapNode[], picks: MapNode['compare'], hiddenColumns: MapNode['hiddenColumns'] = []) => {
    const d = doc([{ ...table('T', 0, COLS), hiddenColumns }, ...rows, compare({ reads: 'T', ...(picks ? { compare: picks } : {}) })])
    const node = compareOf(d)
    const out = readCompare(d, kidsByParent(d), node)
    if (out.state !== 'drawn') throw new Error(out.state)
    const dates = new Map(rows.flatMap((n) => (n.start ? [[n.id, { start: n.start, ...(n.end ? { end: n.end } : {}) }] as const] : [])))
    const best = (key: string) => {
      const column = out.columns.find((c) => c.key === key)
      if (!column) throw new Error(key)
      return [...bestOptions(column, bestOf(node, column), out.options, out.values, dates)]
    }
    return { best, offered: () => keys(bestColumns(out.table, node, out.values)) }
  }

  it('is the highest or the lowest number, whichever is picked; nothing until one is', () => {
    const rows = [row('a', 0, { c1: '1,200' }), row('b', 1, { c1: '90' }), row('c', 2, { c1: 'ask' })]
    expect(read(rows, undefined).best('c1')).toEqual([])
    expect(read(rows, { best: { c1: 'low' } }).best('c1')).toEqual(['b'])
    expect(read(rows, { best: { c1: 'high' } }).best('c1')).toEqual(['a'])
  })

  it('is every one that ties for it, as the cells show them; none when all are the same or fewer than two have one', () => {
    // 10 / 3 and 10.001 / 3 both show 3.33.
    const rows = [row('a', 0, { c1: '10' }), row('b', 1, { c1: '10.001' }), row('c', 2, { c1: '30' })]
    expect(read(rows, { best: { c4: 'low' } }).best('c4')).toEqual(['a', 'b'])
    expect(read(rows.slice(0, 2), { best: { c4: 'low' } }).best('c4')).toEqual([])
    expect(read([row('a', 0, { c1: '10' }), row('b', 1)], { best: { c1: 'low' } }).best('c1')).toEqual([])
    expect(read([row('a', 0), row('b', 1)], { best: { c1: 'high' } }).best('c1')).toEqual([])
  })

  it('is the latest or the earliest day of Start or End', () => {
    const rows = [row('a', 0, undefined, { start: '2027-03-04', end: '2027-03-20' }), row('b', 1, undefined, { start: '2026-12-30', end: '2027-04-01' }), row('c', 2)]
    expect(read(rows, { bestDates: { start: 'low', end: 'high' } }).best('start')).toEqual(['b'])
    expect(read(rows, { bestDates: { start: 'high' } }).best('start')).toEqual(['a'])
    expect(read(rows, { bestDates: { end: 'low' } }).best('end')).toEqual(['a'])
  })

  it('is offered for dates, numbers, formulas and options that are numbers, not for words; a pick stays offered', () => {
    const rows = [row('a', 0, { c1: '10', c5: 'nice' })]
    expect(read(rows, undefined).offered()).toEqual(['start', 'end', 'c1', 'c3', 'c4'])
    expect(read(rows, undefined, ['start', 'end']).offered()).toEqual(['c1', 'c3', 'c4'])
    expect(read(rows, { omit: ['c1'], best: { c5: 'high' } }, ['start', 'end']).offered()).toEqual(['c3', 'c4', 'c5'])
  })

  it('is picked per column; None takes it off, and another table starts with none', () => {
    const d = stalls([compare({ reads: 'Stalls' })])
    const cost = setCompareBest(d, 'k', { columnId: 'c1' }, 'low')
    expect(compareOf(cost).compare).toEqual({ best: { c1: 'low' } })
    expect(setCompareBest(cost, 'k', { columnId: 'c1' }, 'low')).toBe(cost)
    expect(setCompareBest(cost, 'k', { columnId: 'nope' }, 'low')).toBe(cost)
    const both = setCompareBest(setCompareBest(cost, 'k', 'end', 'low'), 'k', 'start', 'high')
    expect(compareOf(both).compare).toEqual({ best: { c1: 'low' }, bestDates: { start: 'high', end: 'low' } })
    expect(compareOf(setCompareBest(both, 'k', { columnId: 'c1' }, null)).compare).toEqual({ bestDates: { start: 'high', end: 'low' } })
    expect(compareOf(setCompareBest(cost, 'k', { columnId: 'c1' }, null)).compare).toBeUndefined()
    expect(compareOf(setCompareTable({ ...both, nodes: [...both.nodes, table('Sheds', 1)] }, 'k', 'Sheds')).compare).toBeUndefined()
  })
})

describe('placing a comparison', () => {
  it('on a map with one table: named Comparison, reading it, every row', () => {
    const out = addComparison(stalls(), { x: 10, y: 20 })
    expect(compareOf(out.doc, out.id ?? '')).toMatchObject({ role: 'comparison', text: 'Comparison', at: { x: 10, y: 20 }, reads: 'Stalls' })
    expect(compareOf(out.doc, out.id ?? '').compare).toBeUndefined()
  })

  it('on a map with no table, or with several: reading nothing yet', () => {
    const none = addComparison(doc([]), { x: 0, y: 0 })
    expect(compareOf(none.doc, none.id ?? '').reads).toBeUndefined()
    const two = addComparison(stalls([table('Sheds', 1)]), { x: 0, y: 0 })
    expect(compareOf(two.doc, two.id ?? '').reads).toBeUndefined()
  })

  it('reads the table and the rows it is given, kept in the table’s order; every row given is every row', () => {
    const d = stalls([table('Sheds', 1)])
    const some = addComparison(d, { x: 0, y: 0 }, 'Which stall', { reads: 'Stalls', rows: ['pies', 'cakes'] })
    expect(compareOf(some.doc, some.id ?? '')).toMatchObject({ text: 'Which stall', reads: 'Stalls', compare: { rows: ['cakes', 'pies'] } })
    const all = addComparison(d, { x: 0, y: 0 }, undefined, { reads: 'Stalls', rows: ['pies', 'darts', 'hoops', 'cakes'] })
    expect(compareOf(all.doc, all.id ?? '').compare).toBeUndefined()
    // A row under a row is a point, never an option.
    const point = addComparison(d, { x: 0, y: 0 }, undefined, { reads: 'Stalls', rows: ['shade', 'cakes'] })
    expect(compareOf(point.doc, point.id ?? '').compare).toEqual({ rows: ['cakes'] })
  })
})

describe('a comparison’s picks', () => {
  const d = stalls([table('Sheds', 1), item('spade', 'Sheds', 0), compare({ reads: 'Stalls', compare: { rows: ['cakes'], omit: ['c1'] } })])

  it('Table › reads the table picked, every row and column of it; none (null) reads nothing', () => {
    const other = setCompareTable(d, 'k', 'Sheds')
    expect(compareOf(other)).toEqual(compare({ reads: 'Sheds' }))
    expect(compareOf(setCompareTable(d, 'k', null))).toEqual(compare())
    expect(setCompareTable(d, 'k', 'Stalls')).toBe(d)
    expect(setCompareTable(d, 'k', 'cakes')).toBe(d)
    expect(setCompareTable(d, 'Stalls', 'Sheds')).toBe(d)
  })

  it('Rows › picks rows in the table’s order; every row, or null, is no pick; none is a pick', () => {
    expect(compareOf(setCompareRows(d, 'k', ['pies', 'hoops'])).compare).toEqual({ rows: ['hoops', 'pies'], omit: ['c1'] })
    expect(compareOf(setCompareRows(d, 'k', null)).compare).toEqual({ omit: ['c1'] })
    expect(compareOf(setCompareRows(d, 'k', ['cakes', 'hoops', 'darts', 'pies'])).compare).toEqual({ omit: ['c1'] })
    expect(compareOf(setCompareRows(d, 'k', [])).compare).toEqual({ rows: [], omit: ['c1'] })
    expect(setCompareRows(d, 'k', ['cakes'])).toBe(d)
  })

  it('Columns › draws a column or leaves it out; a comparison left with nothing picked has no settings', () => {
    expect(compareOf(setCompareColumn(d, 'k', { columnId: 'c2' }, false)).compare).toEqual({ rows: ['cakes'], omit: ['c1', 'c2'] })
    const shown = setCompareColumn(d, 'k', { columnId: 'c1' }, true)
    expect(compareOf(shown).compare).toEqual({ rows: ['cakes'] })
    expect(compareOf(setCompareRows(shown, 'k', null)).compare).toBeUndefined()
    expect(setCompareColumn(d, 'k', { columnId: 'c1' }, false)).toBe(d)
    expect(setCompareColumn(d, 'k', { columnId: 'zz' }, false)).toBe(d)
  })
})

describe('a comparison is an object on the canvas', () => {
  const d = stalls([item('loose', null, 2, { at: { x: 900, y: 0 } }), compare({ reads: 'Stalls', folded: true })])

  it('is an object that reads a table, named Comparison', () => {
    expect(isMapObjectRole('comparison')).toBe(true)
    expect(isMapReaderRole('comparison')).toBe(true)
    expect(isMapReaderRole('timeline')).toBe(false)
    expect(MAP_OBJECT_NAMES.comparison).toBe('Comparison')
  })

  it('sits at the top level with a place, holds nothing and ends no line', () => {
    expect(addNode(d, { parentId: 'Stalls', role: 'comparison', at: { x: 0, y: 0 } })).toEqual({ doc: d, id: null })
    expect(addNode(d, { parentId: 'k' })).toEqual({ doc: d, id: null })
    expect(moveNode(d, 'cakes', { parentId: 'k' })).toBe(d)
    expect(checkLink(d, 'cakes', 'k')).toBe('comparison')
  })

  it('is listed for the canvas, left out of the outline and Copy as text, and found by name with its table', () => {
    expect(objectsOf(d).map((n) => n.id)).toEqual(['k'])
    const rows = outlineRows(d)
    expect([...rows.placed, ...rows.unsorted].some((r) => r.node.id === 'k')).toBe(false)
    expect(mapAsText(d, { kinds: [] })).not.toContain('Comparison')
    expect(searchMaps('comparison', { maps: [{ ...d, id: 1 }], openMapId: 1, tasks: [] })).toEqual([
      { kind: 'item', mapId: 1, mapName: 'M', nodeId: 'k', words: 'Comparison', objectKind: 'comparison', context: 'Stalls' },
    ])
  })

  it('is left folded by Collapse all, removed alone, and goes with a copy of the map', () => {
    expect(canUnfoldAll(d)).toBe(false)
    expect(compareOf(foldAll(d)).folded).toBe(true)
    expect(removeNode(d, 'k').nodes.some((n) => n.id === 'k')).toBe(false)
    expect(compareOf(removeNode(d, 'Stalls'))).toMatchObject({ role: 'comparison', reads: 'Stalls' })
    expect(duplicateMap(d, 'Copy', new Date(1)).nodes.find((n) => n.id === 'k')).toMatchObject({ role: 'comparison', reads: 'Stalls' })
  })
})
