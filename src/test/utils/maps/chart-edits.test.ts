import { describe, it, expect } from 'vitest'
import { MAP_CHART_CORNER_MAX, isMapNodeRole, isMapObjectRole, type MapDoc, type MapGridColumn, type MapNode } from '../../../models/maps/map-doc'
import { addChart, setChartBands, setChartColumn, setChartCorner, setChartTable } from '../../../utils/maps/chart-edits'
import { addNode, duplicateMap, moveNode, removeNode, setNodeDates, setNodeKind, setNodeRole, setNodeTask, setNodeWidth, setNodesColor } from '../../../utils/maps/map-edits'
import { setCell } from '../../../utils/maps/map-grid'
import { canUnfoldAll, foldAll, unfoldAll } from '../../../utils/maps/fold-all'
import { checkLink, linkTargets } from '../../../utils/maps/map-links'
import { itemContainer } from '../../../utils/maps/item-selection'
import { objectsOf, outlineRows, outlineTop } from '../../../utils/maps/outline'
import { mapAsText } from '../../../utils/maps/map-text'
import { searchMaps } from '../../../utils/maps/map-search'

/** A chart's edits, and the chart as an object on the canvas: everything that reads a map's nodes leaves it out as it does a timeline. */

const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })

function doc(nodes: MapNode[]): MapDoc {
  return { name: 'M', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: new Date(0), modifiedAt: new Date(0) }
}

const RULES = { kind: 'rules' as const, rules: [{ test: 'atLeast' as const, value: '6', color: '#e07a9a' }] }

const COLUMNS: MapGridColumn[] = [
  { id: 'c1', name: 'Kind', options: ['Root', 'Leaf'] },
  { id: 'c2', name: 'Rows' },
  { id: 'c3', name: 'Yield' },
  { id: 'c4', name: 'Load', formula: '=Rows * Yield', colors: RULES },
  { id: 'c5', name: 'Remark' },
]

const table = (id: string, order: number, columns: MapGridColumn[] = COLUMNS): MapNode =>
  ({ id, parentId: null, order, role: 'part', text: id, at: { x: order * 500, y: 0 }, form: 'grid', columns })

const beds = (extra: MapNode[] = []): MapDoc => doc([
  table('Beds', 0),
  item('carrot', 'Beds', 0, { cells: { c1: 'Root', c2: '2', c3: '3' } }),
  item('chard', 'Beds', 1, { cells: { c1: 'Leaf', c2: '4', c3: '1' } }),
  ...extra,
])

const chart = (extra: Partial<MapNode> = {}): MapNode => ({ id: 'k', parentId: null, order: 5, role: 'chart', text: 'Chart', at: { x: 0, y: 400 }, ...extra })
const chartOf = (d: MapDoc, id = 'k') => d.nodes.find((n) => n.id === id) as MapNode

describe('placing a chart', () => {
  it('on a map with one table: named Chart, reading it, its first two columns of numbers across and up', () => {
    const { doc: d, id } = addChart(beds(), { x: 10, y: 20 })
    expect(id).toBe('n1')
    expect(chartOf(d, 'n1')).toEqual({ id: 'n1', parentId: null, order: 1, role: 'chart', text: 'Chart', at: { x: 10, y: 20 }, reads: 'Beds', chart: { x: 'c2', y: 'c3' } })
  })

  it('on a map with no table, or with several: reading nothing yet', () => {
    expect(chartOf(addChart(doc([]), { x: 0, y: 0 }).doc, 'n1')).toEqual({ id: 'n1', parentId: null, order: 0, role: 'chart', text: 'Chart', at: { x: 0, y: 0 } })
    const two = beds([table('Sheds', 1)])
    const made = addChart(two, { x: 0, y: 0 }, 'Plots')
    expect(chartOf(made.doc, made.id ?? '')).toMatchObject({ role: 'chart', text: 'Plots' })
    expect(chartOf(made.doc, made.id ?? '').reads).toBeUndefined()
  })
})

describe('Table ›', () => {
  it('reads the table picked, its first two columns of numbers across and up; the bands and the corners’ names stay', () => {
    const d = beds([table('Sheds', 1, [{ id: 's1', name: 'Width' }, { id: 's2', name: 'Depth' }]), item('tool', 'Sheds', 0, { cells: { s1: '2', s2: '3' } }),
      chart({ reads: 'Beds', chart: { x: 'c2', y: 'c3', colorBy: 'c4', shadeBy: 'c4', bands: { x: 2, y: 2 }, corners: ['Few', '', '', 'Many'] } })])
    const next = setChartTable(d, 'k', 'Sheds')
    expect(chartOf(next)).toMatchObject({ reads: 'Sheds', chart: { x: 's1', y: 's2', bands: { x: 2, y: 2 }, corners: ['Few', '', '', 'Many'] } })
    expect(Object.keys(chartOf(next).chart ?? {}).sort()).toEqual(['bands', 'corners', 'x', 'y'])
  })

  it('reads none (null); the same map for the table it reads already, for a box that is no table, for what is no chart', () => {
    const d = beds([item('note', null, 2, { at: { x: 900, y: 0 } }), { id: 'list', parentId: null, order: 3, role: 'part', text: 'List', at: { x: 0, y: 900 } }, chart({ reads: 'Beds', chart: { x: 'c2', y: 'c3' } })])
    expect(chartOf(setChartTable(d, 'k', null))).toEqual(chart())
    expect(setChartTable(d, 'k', 'Beds')).toBe(d)
    expect(setChartTable(d, 'k', 'list')).toBe(d)
    expect(setChartTable(d, 'k', 'gone')).toBe(d)
    expect(setChartTable(d, 'note', 'Beds')).toBe(d)
  })
})

describe('a chart’s columns', () => {
  const d = beds([chart({ reads: 'Beds', chart: { x: 'c2', y: 'c3', bands: { x: 3, y: 3 }, shadeBy: 'c4' } })])

  it('sets and takes off each: across, up, color by, shade by', () => {
    expect(chartOf(setChartColumn(d, 'k', 'colorBy', 'c4')).chart?.colorBy).toBe('c4')
    expect(chartOf(setChartColumn(setChartColumn(d, 'k', 'colorBy', 'c4'), 'k', 'colorBy', null)).chart).toEqual(chartOf(d).chart)
    expect(chartOf(setChartColumn(d, 'k', 'shadeBy', null)).chart).toEqual({ x: 'c2', y: 'c3', bands: { x: 3, y: 3 } })
  })

  it('an axis changed takes with it a column to shade by that the new axes do not allow', () => {
    expect(chartOf(setChartColumn(d, 'k', 'x', 'c1')).chart).toEqual({ x: 'c1', y: 'c3', bands: { x: 3, y: 3 } })
    // The two axes swapped: the formula still names them both.
    const swapped = setChartColumn(setChartColumn({ ...d, nodes: d.nodes.map((n) => (n.id === 'k' ? { ...n, chart: { ...n.chart, x: 'c3' } } : n)) }, 'k', 'y', 'c2'), 'k', 'x', 'c3')
    expect(chartOf(swapped).chart?.shadeBy).toBe('c4')
  })

  it('refuses a column to shade by that the axes do not allow, and any column that is not the table’s', () => {
    const plain = beds([chart({ reads: 'Beds', chart: { x: 'c1', y: 'c3' } })])
    expect(setChartColumn(plain, 'k', 'shadeBy', 'c4')).toBe(plain)
    expect(setChartColumn(d, 'k', 'x', 'gone')).toBe(d)
    expect(setChartColumn(d, 'k', 'x', 'c2')).toBe(d)
    expect(setChartColumn(beds([chart()]), 'k', 'x', 'c2').nodes.at(-1)).toEqual(chart())
  })

  it('a chart left with nothing picked has no settings', () => {
    const one = beds([chart({ reads: 'Beds', chart: { x: 'c2' } })])
    expect(chartOf(setChartColumn(one, 'k', 'x', null))).toEqual(chart({ reads: 'Beds' }))
  })
})

describe('Bands ›', () => {
  const d = beds([chart({ reads: 'Beds', chart: { x: 'c2', y: 'c3' } })])

  it('sets them, held from 2 to 12 each way and whole; None takes them off', () => {
    expect(chartOf(setChartBands(d, 'k', { x: 5, y: 5 })).chart?.bands).toEqual({ x: 5, y: 5 })
    expect(chartOf(setChartBands(d, 'k', { x: 1, y: 40 })).chart?.bands).toEqual({ x: 2, y: 12 })
    expect(chartOf(setChartBands(d, 'k', { x: 3.4, y: Number.NaN })).chart?.bands).toEqual({ x: 3, y: 2 })
    const banded = setChartBands(d, 'k', { x: 4, y: 3 })
    expect(setChartBands(banded, 'k', { x: 4, y: 3 })).toBe(banded)
    expect(chartOf(setChartBands(banded, 'k', null)).chart).toEqual({ x: 'c2', y: 'c3' })
    expect(setChartBands(d, 'k', null)).toBe(d)
    expect(setChartBands(d, 'carrot', { x: 2, y: 2 })).toBe(d)
  })
})

describe('a corner’s name', () => {
  const d = beds([chart({ reads: 'Beds', chart: { x: 'c2', y: 'c3', bands: { x: 2, y: 2 } } })])

  it('is kept at its place among the four, trimmed and cut to the limit', () => {
    const named = setChartCorner(d, 'k', 3, '  Plant more  ')
    expect(chartOf(named).chart?.corners).toEqual(['', '', '', 'Plant more'])
    expect(chartOf(setChartCorner(named, 'k', 0, 'x'.repeat(MAP_CHART_CORNER_MAX + 9))).chart?.corners).toEqual(['x'.repeat(MAP_CHART_CORNER_MAX), '', '', 'Plant more'])
    expect(setChartCorner(named, 'k', 3, 'Plant more')).toBe(named)
  })

  it('the last name blanked leaves no names; a place that is none changes nothing', () => {
    const named = setChartCorner(d, 'k', 1, 'Keep')
    expect(chartOf(setChartCorner(named, 'k', 1, ' ')).chart).toEqual({ x: 'c2', y: 'c3', bands: { x: 2, y: 2 } })
    expect(setChartCorner(d, 'k', 4, 'No')).toBe(d)
    expect(setChartCorner(d, 'k', -1, 'No')).toBe(d)
    expect(setChartCorner(d, 'k', 0, '')).toBe(d)
  })
})

describe('a chart is an object on the canvas', () => {
  const d = beds([item('loose', null, 2, { at: { x: 900, y: 0 } }), chart({ reads: 'Beds', chart: { x: 'c2', y: 'c3' }, folded: true })])

  it('is a role of its own, and an object as a timeline is', () => {
    expect(isMapNodeRole('chart')).toBe(true)
    expect(['part', 'item', 'timeline', 'chart'].filter((r) => isMapNodeRole(r) && isMapObjectRole(r))).toEqual(['timeline', 'chart'])
  })

  it('sits at the top level with a place, and holds nothing', () => {
    expect(addNode(d, { parentId: 'Beds', role: 'chart', at: { x: 0, y: 0 } })).toEqual({ doc: d, id: null })
    expect(addNode(d, { parentId: null, role: 'chart' })).toEqual({ doc: d, id: null })
    expect(addNode(d, { parentId: 'k' })).toEqual({ doc: d, id: null })
    expect(moveNode(d, 'k', { parentId: 'Beds' })).toBe(d)
    expect(moveNode(d, 'carrot', { parentId: 'k' })).toBe(d)
  })

  it('is listed for the canvas, left out of the outline and Copy as text, and found by name in search', () => {
    expect(objectsOf(d).map((n) => n.id)).toEqual(['k'])
    expect(outlineTop(d).placed.map((n) => n.id)).toEqual(['Beds', 'loose'])
    const rows = outlineRows(d)
    expect([...rows.placed, ...rows.unsorted].some((r) => r.node.id === 'k')).toBe(false)
    expect(mapAsText(d, { kinds: [] })).not.toContain('Chart')
    expect(searchMaps('chart', { maps: [{ ...d, id: 1 }], openMapId: 1, tasks: [] })).toEqual([
      { kind: 'item', mapId: 1, mapName: 'M', nodeId: 'k', words: 'Chart', objectKind: 'chart', context: 'Beds' },
    ])
  })

  it('addChart binds directly to opts.reads even when several tables exist', () => {
    const second = table('Pots', 3, [
      { id: 'p1', name: 'Cost' },
      { id: 'p2', name: 'Yield' },
    ])
    const two = beds([
      second,
      item('pot1', 'Pots', 0, { cells: { p1: '10', p2: '40' } }),
    ])
    const out = addChart(two, { x: 800, y: 0 }, 'Pots chart', { reads: 'Pots' })
    expect(out.id).not.toBeNull()
    const created = out.doc.nodes.find((n) => n.id === out.id)
    expect(created).toMatchObject({ role: 'chart', text: 'Pots chart', reads: 'Pots', chart: { x: 'p1', y: 'p2' } })
  })

  it('takes no type, color, dates, width, cells or task, and never becomes a box or a note', () => {
    expect(setNodeKind(d, 'k', 1)).toBe(d)
    expect(setNodesColor(d, ['k'], '#5b8def')).toBe(d)
    expect(setNodeDates(d, 'k', '2027-01-04', null)).toBe(d)
    expect(setNodeWidth(d, 'k', 300)).toBe(d)
    expect(setCell(d, 'k', 'c2', '5')).toBe(d)
    expect(setNodeTask(d, 'k', 7)).toBe(d)
    expect(setNodeRole(d, 'k', 'part')).toBe(d)
    expect(setNodeRole(d, 'k', 'item')).toBe(d)
    expect(itemContainer(d, 'k')).toBeNull()
  })

  it('ends no line', () => {
    expect(checkLink(d, 'carrot', 'k')).toBe('chart')
    expect(checkLink(d, 'k', 'Beds')).toBe('chart')
    expect(linkTargets(d, 'carrot').some((n) => n.id === 'k')).toBe(false)
  })

  it('is left as it is by Collapse all and Expand all', () => {
    expect(canUnfoldAll(d)).toBe(false)
    expect(unfoldAll(d)).toBe(d)
    expect(chartOf(foldAll(d)).folded).toBe(true)
    const open = { ...d, nodes: d.nodes.map((n) => (n.id === 'k' ? chart({ reads: 'Beds' }) : n)) }
    expect(chartOf(foldAll(open)).folded).toBeUndefined()
  })

  it('is removed alone, and its table removed leaves it reading nothing drawn', () => {
    expect(removeNode(d, 'k').nodes.map((n) => n.id)).toEqual(['Beds', 'carrot', 'chard', 'loose'])
    const without = removeNode(d, 'Beds')
    expect(chartOf(without)).toMatchObject({ role: 'chart', reads: 'Beds' })
    expect(without.nodes.some((n) => n.id === 'Beds')).toBe(false)
  })

  it('goes with a copy of the map, still reading its table', () => {
    const copy = duplicateMap(d, 'Copy', new Date(1))
    expect(copy.nodes.find((n) => n.id === 'k')).toMatchObject({ role: 'chart', reads: 'Beds', chart: { x: 'c2', y: 'c3' } })
  })
})
