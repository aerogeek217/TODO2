import { describe, it, expect } from 'vitest'
import type { MapChart, MapColumnColors, MapDoc, MapGridColumn, MapNode } from '../../../models/maps/map-doc'
import { gridValues } from '../../../utils/maps/map-cells'
import { mixColors } from '../../../utils/maps/map-colors'
import { kidsByParent, mapTables, readTable } from '../../../utils/maps/map-tables'
import { CHART_PLOT, axisColumns, chartDefaults, cornerSlot, defaultAxes, placeDots, readChart, shadeColumns, type ChartRead } from '../../../utils/maps/map-chart'

/** What a chart reads of a table: its axes, dots, bands, shades, corners and keys, and where the dots are drawn. */

const BLUE = '#5b8def'
const GREEN = '#4fb286'
const AMBER = '#e9a23b'
const ROSE = '#e07a9a'

const item = (id: string, parentId: string, order: number, cells?: Record<string, string>, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text: id, ...(cells ? { cells } : {}), ...extra })

function doc(nodes: MapNode[]): MapDoc {
  return { name: 'M', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: new Date(0), modifiedAt: new Date(0) }
}

const SCORE_RULES: MapColumnColors = { kind: 'rules', rules: [{ test: 'atLeast', value: '12', color: ROSE }, { test: 'atLeast', value: '4', color: AMBER }] }

const COLUMNS: MapGridColumn[] = [
  { id: 'c1', name: 'Days' },
  { id: 'c2', name: 'Height' },
  { id: 'c3', name: 'Bed', options: ['North', 'South', 'East'] },
  { id: 'c4', name: 'Score', formula: '=Days * Height', colors: SCORE_RULES },
  { id: 'c5', name: 'Remark' },
]

/** A table of seedlings: one box inside it (Trays) holding two rows, four rows of its own; then a chart. */
function seedlings(chart: MapChart = { x: 'c1', y: 'c2' }, columns: MapGridColumn[] = COLUMNS, table: Partial<MapNode> = {}): MapDoc {
  return doc([
    { id: 'p', parentId: null, order: 0, role: 'part', text: 'Seedlings', at: { x: 0, y: 0 }, form: 'grid', columns, ...table },
    { id: 'h', parentId: 'p', order: 0, role: 'part', text: 'Trays', color: BLUE },
    item('basil', 'h', 0, { c1: '1', c2: '2', c3: 'North' }),
    item('mint', 'h', 1, { c1: '3', c2: '4', c3: 'South' }),
    item('sage', 'p', 1, { c1: '5', c2: '2', c3: ' east ' }),
    item('thyme', 'p', 2, { c1: '5', c2: '2', c3: 'Attic', c5: 'late' }),
    item('dill', 'p', 3, { c1: '2' }),
    item('chive', 'p', 4),
    { id: 'k', parentId: null, order: 1, role: 'chart', text: 'Chart', at: { x: 0, y: 500 }, reads: 'p', chart },
  ])
}

/** `d` with `cells` written over those of row `id`. */
const withCells = (d: MapDoc, id: string, cells: Record<string, string>): MapDoc =>
  ({ ...d, nodes: d.nodes.map((n) => (n.id === id ? { ...n, cells: { ...n.cells, ...cells } } : n)) })

const chartOf = (d: MapDoc) => d.nodes.find((n) => n.role === 'chart') as MapNode
const read = (d: MapDoc): ChartRead => readChart(d, kidsByParent(d), chartOf(d))
function drawn(d: MapDoc): Extract<ChartRead, { state: 'drawn' }> {
  const out = read(d)
  if (out.state !== 'drawn') throw new Error(`not drawn: ${out.state}`)
  return out
}
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 9)

describe('what a chart can read', () => {
  it('lists the map’s boxes shown as tables, in reading order, and never a box inside one', () => {
    const d = doc([
      { id: 'b', parentId: null, order: 1, role: 'part', text: 'Later', at: { x: 0, y: 400 }, form: 'grid' },
      { id: 'a', parentId: null, order: 0, role: 'part', text: 'First', at: { x: 0, y: 0 } },
      { id: 'a1', parentId: 'a', order: 0, role: 'part', text: 'Inner', form: 'grid' },
      { id: 'a2', parentId: 'a1', order: 0, role: 'part', text: 'Deeper', form: 'grid' },
      { id: 'l', parentId: null, order: 2, role: 'part', text: 'A list', at: { x: 400, y: 0 } },
      { id: 'c', parentId: null, order: 4, role: 'part', text: 'Compared', at: { x: 800, y: 0 }, form: 'comparison' },
      { id: 't', parentId: null, order: 3, role: 'timeline', text: 'T', at: { x: 0, y: 900 } },
    ])
    expect(mapTables(d).map((n) => n.id)).toEqual(['a1', 'b'])
  })

  it('reads the table it names while that is a box shown as a table; else none', () => {
    const d = seedlings()
    expect(readTable(d, { reads: 'p' })?.id).toBe('p')
    expect(readTable(d, {})).toBeNull()
    expect(readTable(d, { reads: 'gone' })).toBeNull()
    expect(readTable(d, { reads: 'basil' })).toBeNull()
    const compared = { ...d, nodes: d.nodes.map((n): MapNode => (n.id === 'p' ? { ...n, form: 'comparison' } : n)) }
    expect(readTable(compared, { reads: 'p' })).toBeNull()
    const asList = { ...d, nodes: d.nodes.map((n): MapNode => (n.id === 'p' ? { id: n.id, parentId: n.parentId, order: n.order, role: n.role, text: n.text, columns: n.columns } : n)) }
    expect(readTable(asList, { reads: 'p' })).toBeNull()
  })

  it('offers as an axis a column with options, or one that shows a number in some row', () => {
    const d = seedlings()
    const table = d.nodes[0] as MapNode
    expect(axisColumns(table, gridValues(kidsByParent(d), table)).map((c) => c.name)).toEqual(['Days', 'Height', 'Bed', 'Score'])
    const empty = { ...table, columns: [{ id: 'c9', name: 'Options, none', options: [] }, { id: 'c5', name: 'Remark' }] }
    expect(axisColumns(empty, gridValues(kidsByParent(d), empty))).toEqual([])
  })

  it('offers to shade by a column that has colors and a formula of the axes alone', () => {
    const table = (columns: MapGridColumn[]) => ({ columns })
    const colors = SCORE_RULES
    expect(shadeColumns(table(COLUMNS), 'c1', 'c2').map((c) => c.name)).toEqual(['Score'])
    // One of the axes is enough; the other axis's column need not be named.
    expect(shadeColumns(table([...COLUMNS, { id: 'c6', name: 'Twice', formula: '=Days * 2', colors }]), 'c1', 'c2').map((c) => c.name)).toEqual(['Score', 'Twice'])
    // A column the axes are not: out.
    expect(shadeColumns(table(COLUMNS), 'c1', 'c3')).toEqual([])
    expect(shadeColumns(table(COLUMNS), undefined, undefined)).toEqual([])
    const out: MapGridColumn[] = [
      { id: 'c6', name: 'No colors', formula: '=Days * Height' },
      { id: 'c7', name: 'No formula', colors },
      { id: 'c8', name: 'No names', formula: '=3 * 4', colors },
      { id: 'c9', name: 'Does not read', formula: '=Days *', colors },
      { id: 'c10', name: 'Names another', formula: '=Days + Remark', colors },
    ]
    expect(shadeColumns(table([...COLUMNS.slice(0, 3), COLUMNS[4] as MapGridColumn, ...out]), 'c1', 'c2')).toEqual([])
  })

  it('a chart placed on a map with one table reads it, its first two columns of numbers across and up', () => {
    const d = seedlings()
    expect(chartDefaults(d)).toEqual({ reads: 'p', chart: { x: 'c1', y: 'c2' } })
    expect(defaultAxes(d.nodes[0] as MapNode, kidsByParent(d))).toEqual({ x: 'c1', y: 'c2' })
  })

  it('reads the one table with what numbers it has; nothing on a map with no table or with several', () => {
    const oneNumber = seedlings({}, [COLUMNS[2] as MapGridColumn, COLUMNS[0] as MapGridColumn])
    expect(chartDefaults(oneNumber)).toEqual({ reads: 'p', chart: { x: 'c1' } })
    const none = seedlings({}, [COLUMNS[4] as MapGridColumn])
    expect(chartDefaults(none)).toEqual({ reads: 'p' })
    expect(chartDefaults(doc([]))).toEqual({})
    const two = seedlings()
    expect(chartDefaults({ ...two, nodes: [...two.nodes, { id: 'q', parentId: null, order: 5, role: 'part', text: 'Other', at: { x: 900, y: 0 }, form: 'grid' }] })).toEqual({})
  })
})

describe('why a chart draws nothing', () => {
  it('reads no table', () => {
    const d = seedlings()
    expect(readChart(d, kidsByParent(d), {})).toEqual({ state: 'table' })
    expect(readChart(d, kidsByParent(d), { reads: 'gone', chart: { x: 'c1', y: 'c2' } })).toEqual({ state: 'table' })
  })

  it('has a column still to pick: none picked, one picked, or one that names no column of the table', () => {
    const d = seedlings({})
    expect(read(d)).toMatchObject({ state: 'columns', x: null, y: null })
    expect(read(seedlings({ x: 'c1' }))).toMatchObject({ state: 'columns', x: { name: 'Days' }, y: null })
    expect(read(seedlings({ x: 'c1', y: 'gone' }))).toMatchObject({ state: 'columns', x: { name: 'Days' }, y: null })
  })

  it('has no row with a value in both columns', () => {
    expect(read(seedlings({ x: 'c1', y: 'c5' }))).toMatchObject({ state: 'rows', x: { name: 'Days' }, y: { name: 'Remark' } })
    const apart = doc([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'T', at: { x: 0, y: 0 }, form: 'grid', columns: COLUMNS.slice(0, 2) },
      item('a', 'p', 0, { c1: '1' }),
      item('b', 'p', 1, { c2: '2' }),
      { id: 'k', parentId: null, order: 1, role: 'chart', text: 'Chart', at: { x: 0, y: 500 }, reads: 'p', chart: { x: 'c1', y: 'c2' } },
    ])
    expect(read(apart).state).toBe('rows')
  })
})

describe('a number axis', () => {
  it('runs from the lowest to the highest number with half a unit of room for whole numbers, ticked at round numbers', () => {
    const { x, y } = drawn(seedlings())
    expect(x.kind).toBe('number')
    expect(x.ticks.map((t) => t.label)).toEqual(['1', '2', '3', '4', '5'])
    x.ticks.forEach((t, i) => near(t.at, (i + 0.5) / 5))
    expect(y.ticks.map((t) => t.label)).toEqual(['2', '3', '4'])
    y.ticks.forEach((t, i) => near(t.at, (i + 0.5) / 3))
    expect(x.bands).toEqual([])
  })

  it('takes a twenty-fifth of the range as room for numbers that are not whole, and ticks them with their decimals', () => {
    const d = doc([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'T', at: { x: 0, y: 0 }, form: 'grid', columns: COLUMNS.slice(0, 2) },
      item('a', 'p', 0, { c1: '0.5', c2: '7' }),
      item('b', 'p', 1, { c1: '1.5', c2: '7' }),
      { id: 'k', parentId: null, order: 1, role: 'chart', text: 'Chart', at: { x: 0, y: 500 }, reads: 'p', chart: { x: 'c1', y: 'c2' } },
    ])
    const { x, y, dots } = drawn(d)
    expect(x.ticks.map((t) => t.label)).toEqual(['0.5', '1.0', '1.5'])
    // From 0.46 to 1.54.
    near(x.ticks[0]?.at ?? -1, 0.04 / 1.08)
    near(dots[1]?.x ?? -1, 1.04 / 1.08)
    // One value alone sits in the middle, half a unit either side.
    expect(y.ticks.map((t) => t.label)).toEqual(['7'])
    near(y.ticks[0]?.at ?? -1, 0.5)
    near(dots[0]?.y ?? -1, 0.5)
  })

  it('steps by 2, 5 and their tens over a wider range, and never by a fraction over whole numbers', () => {
    const wide = (values: string[]) => drawn(doc([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'T', at: { x: 0, y: 0 }, form: 'grid', columns: COLUMNS.slice(0, 2) },
      ...values.map((v, i) => item(`r${i}`, 'p', i, { c1: v, c2: '1' })),
      { id: 'k', parentId: null, order: 9, role: 'chart', text: 'Chart', at: { x: 0, y: 500 }, reads: 'p', chart: { x: 'c1', y: 'c2' } },
    ])).x.ticks.map((t) => t.label)
    expect(wide(['0', '10'])).toEqual(['0', '5', '10'])
    expect(wide(['0', '1,200'])).toEqual(['0', '500', '1000'])
    expect(wide(['3', '4'])).toEqual(['3', '4'])
    expect(wide(['-4', '4'])).toEqual(['-4', '-2', '0', '2', '4'])
  })

  it('reads a number a formula worked out', () => {
    const { dots, x } = drawn(seedlings({ x: 'c4', y: 'c2' }))
    // Score: 2, 12, 10, 10 (a blank Height gives none).
    expect(dots.map((d) => [d.id, d.xText])).toEqual([['basil', '2'], ['mint', '12'], ['sage', '10'], ['thyme', '10']])
    expect(x.ticks.map((t) => t.label)).toEqual(['5', '10'])
  })
})

describe('an axis of options', () => {
  it('has a place per option in the list’s order, whatever the case; text that is no option has no dot', () => {
    const { x, dots } = drawn(seedlings({ x: 'c3', y: 'c2' }))
    expect(x.kind).toBe('options')
    expect(x.ticks.map((t) => t.label)).toEqual(['North', 'South', 'East'])
    x.ticks.forEach((t, i) => near(t.at, (i + 0.5) / 3))
    expect(dots.map((d) => d.id)).toEqual(['basil', 'mint', 'sage'])
    near(dots[2]?.x ?? -1, 2.5 / 3)
    expect(dots[2]?.xText).toBe(' east ')
  })

  it('can be both axes', () => {
    const { dots } = drawn(seedlings({ x: 'c3', y: 'c3' }))
    expect(dots.map((d) => [d.id, d.x === d.y])).toEqual([['basil', true], ['mint', true], ['sage', true]])
  })
})

describe('dots', () => {
  it('is one per item row with a value in both columns, in the table’s order, named by its words', () => {
    const { dots } = drawn(seedlings())
    expect(dots.map((d) => d.id)).toEqual(['basil', 'mint', 'sage', 'thyme'])
    expect(dots.map((d) => d.label)).toEqual(['basil', 'mint', 'sage', 'thyme'])
    const [basil, mint, sage, thyme] = dots
    near(basil?.x ?? -1, 0.1)
    near(basil?.y ?? -1, 0.5 / 3)
    near(mint?.x ?? -1, 0.5)
    near(mint?.y ?? -1, 2.5 / 3)
    expect([sage?.x, sage?.y]).toEqual([thyme?.x, thyme?.y])
    expect([basil?.xText, basil?.yText]).toEqual(['1', '2'])
  })

  it('takes its words from the caller where it is given (a task item’s title)', () => {
    const d = seedlings()
    const out = readChart(d, kidsByParent(d), chartOf(d), (n) => (n.id === 'mint' ? 'Water the mint' : n.text))
    expect(out.state === 'drawn' && out.dots.map((dot) => dot.label)).toEqual(['basil', 'Water the mint', 'sage', 'thyme'])
  })

  it('reads the table’s values it is handed, as it would work them out', () => {
    const d = seedlings()
    const kids = kidsByParent(d)
    expect(readChart(d, kids, chartOf(d), undefined, gridValues(kids, d.nodes[0] as MapNode))).toEqual(read(d))
  })
})

describe('color by', () => {
  it('with no column picked, is the box round the row: its own color, else the nearest box’s that has one, the table’s last', () => {
    const plain = drawn(seedlings())
    expect(plain.dots.map((d) => d.color)).toEqual([BLUE, BLUE, null, null])
    expect(plain.colorKey).toEqual({ entries: [{ label: 'Trays', color: BLUE }, { label: 'Seedlings', color: null }] })
    const tinted = drawn(seedlings(undefined, undefined, { color: GREEN }))
    expect(tinted.dots.map((d) => d.color)).toEqual([BLUE, BLUE, GREEN, GREEN])
  })

  it('a box with no color inside a colored one takes that one’s; a row under an item takes its item’s box', () => {
    const d = seedlings()
    const nested = {
      ...d,
      nodes: [
        ...d.nodes,
        { id: 'h2', parentId: 'h', order: 2, role: 'part' as const, text: 'Shelf' },
        item('fennel', 'h2', 0, { c1: '4', c2: '3' }),
        item('sprout', 'fennel', 0, { c1: '4', c2: '4' }),
      ],
    }
    const out = drawn(nested)
    expect(out.dots.filter((dot) => ['fennel', 'sprout'].includes(dot.id)).map((dot) => dot.color)).toEqual([BLUE, BLUE])
    expect(out.colorKey?.entries.map((e) => e.label)).toEqual(['Trays', 'Shelf', 'Seedlings'])
  })

  it('names no box when every row is in the same one', () => {
    const d = seedlings()
    const flat = { ...d, nodes: d.nodes.filter((n) => !['h', 'basil', 'mint'].includes(n.id)) }
    expect(drawn(flat).colorKey).toBeNull()
  })

  it('by a column, is the color the row’s cell has there; a cell with none has none', () => {
    const colors: MapColumnColors = { kind: 'rules', rules: [{ test: 'is', value: 'North', color: GREEN }, { test: 'is', value: 'East', color: AMBER }, { test: 'is', value: ' ', color: ROSE }] }
    const columns = COLUMNS.map((c) => (c.id === 'c3' ? { ...c, colors } : c))
    const out = drawn(seedlings({ x: 'c1', y: 'c2', colorBy: 'c3' }, columns))
    expect(out.dots.map((d) => d.color)).toEqual([GREEN, null, AMBER, null])
    expect(out.colorKey).toEqual({ name: 'Bed', entries: [{ label: 'North', color: GREEN }, { label: 'East', color: AMBER }] })
  })

  it('by a column of rules on numbers, words each rule; by a scale, gives its colors and ends', () => {
    const byScore = drawn(seedlings({ x: 'c1', y: 'c2', colorBy: 'c4' }))
    expect(byScore.dots.map((d) => d.color)).toEqual([null, ROSE, AMBER, AMBER])
    expect(byScore.colorKey).toEqual({ name: 'Score', entries: [{ label: 'at least 12', color: ROSE }, { label: 'at least 4', color: AMBER }] })
    const scale: MapColumnColors = { kind: 'scale', low: GREEN, high: ROSE }
    const scaled = drawn(seedlings({ x: 'c1', y: 'c2', colorBy: 'c1' }, COLUMNS.map((c) => (c.id === 'c1' ? { ...c, colors: scale } : c))))
    expect(scaled.dots.map((d) => d.color)).toEqual([GREEN, mixColors(GREEN, ROSE, 0.5), ROSE, ROSE])
    expect(scaled.colorKey?.scale).toMatchObject({ from: '1', to: '5' })
    expect(scaled.colorKey?.scale?.colors.at(0)).toBe(GREEN)
    expect(scaled.colorKey?.scale?.colors.at(-1)).toBe(ROSE)
    const onOptions = drawn(seedlings({ x: 'c1', y: 'c2', colorBy: 'c3' }, COLUMNS.map((c) => (c.id === 'c3' ? { ...c, colors: scale } : c))))
    expect(onOptions.colorKey?.scale).toMatchObject({ from: 'North', to: 'East' })
  })

  it('a column picked that names none of the table’s is read as the box', () => {
    expect(drawn(seedlings({ x: 'c1', y: 'c2', colorBy: 'gone' })).dots.map((d) => d.color)).toEqual([BLUE, BLUE, null, null])
  })
})

describe('bands', () => {
  it('cut a number axis into equal bands over the axis as drawn: five over 1 to 5 are centered on 1, 2, 3, 4, 5', () => {
    const { x, y } = drawn(seedlings({ x: 'c1', y: 'c2', bands: { x: 5, y: 3 } }))
    expect(x.bands.map((b) => b.middle)).toEqual([1, 2, 3, 4, 5])
    x.bands.forEach((b, i) => {
      near(b.from, i / 5)
      near(b.to, (i + 1) / 5)
    })
    expect(y.bands.map((b) => b.middle)).toEqual([2, 3, 4])
  })

  it('give an axis of options one band per option, however many are asked for', () => {
    const { x, y } = drawn(seedlings({ x: 'c3', y: 'c2', bands: { x: 7, y: 2 } }))
    expect(x.bands.length).toBe(3)
    expect(x.bands.map((b) => b.middle)).toEqual([null, null, null])
    expect(y.bands.map((b) => b.middle)).toEqual([2.25, 3.75])
    // An option that is a number has it at its band's middle.
    const numbered = COLUMNS.map((c) => (c.id === 'c3' ? { ...c, options: ['1', '2', 'Many'] } : c))
    expect(drawn(withCells(seedlings({ x: 'c3', y: 'c2', bands: { x: 2, y: 2 } }, numbered), 'basil', { c3: '1' })).x.bands.map((b) => b.middle)).toEqual([1, 2, null])
  })

  it('names four corners at 2 by 2 only: top left, top right, bottom left, bottom right, a blank one unnamed', () => {
    expect(drawn(seedlings({ x: 'c1', y: 'c2' })).corners).toBeNull()
    expect(drawn(seedlings({ x: 'c1', y: 'c2', bands: { x: 2, y: 3 } })).corners).toBeNull()
    expect(drawn(seedlings({ x: 'c1', y: 'c2', bands: { x: 2, y: 2 } })).corners).toEqual(['', '', '', ''])
    expect(drawn(seedlings({ x: 'c1', y: 'c2', bands: { x: 2, y: 2 }, corners: ['Slow', '', 'Small'] })).corners).toEqual(['Slow', '', 'Small', ''])
  })

  it('keeps a corner’s name with its quarter of the data: a reversed axis moves it with the dots', () => {
    // Kept as the corners of the chart with neither axis reversed: few and tall, many and tall, few and short, many and short.
    const corners = ['Few tall', 'Many tall', 'Few short', 'Many short']
    const read = (xAxis?: MapChart['xAxis'], yAxis?: MapChart['yAxis']) => drawn(seedlings({ x: 'c1', y: 'c2', bands: { x: 2, y: 2 }, corners, ...(xAxis ? { xAxis } : {}), ...(yAxis ? { yAxis } : {}) }))
    expect(read().corners).toEqual(['Few tall', 'Many tall', 'Few short', 'Many short'])
    // Across reversed: the low end is at the right, so left and right change places.
    expect(read({ reverse: true }).corners).toEqual(['Many tall', 'Few tall', 'Many short', 'Few short'])
    // Up reversed: top and bottom change places. Both: every corner goes to its opposite.
    expect(read(undefined, { reverse: true }).corners).toEqual(['Few short', 'Many short', 'Few tall', 'Many tall'])
    expect(read({ reverse: true }, { reverse: true }).corners).toEqual(['Many short', 'Few short', 'Many tall', 'Few tall'])

    // The name drawn where a row's dot is stays the name of that row's quarter. Sage (5, 2) is among the many and short.
    for (const [xAxis, yAxis] of [[undefined, undefined], [{ reverse: true }, undefined], [undefined, { reverse: true }], [{ reverse: true }, { reverse: true }]] as const) {
      const chart = read(xAxis, yAxis)
      const sage = chart.dots.find((d) => d.id === 'sage')
      const drawnAt = (sage && sage.x > 0.5 ? 1 : 0) + (sage && sage.y > 0.5 ? 0 : 2)
      expect(chart.corners?.[drawnAt]).toBe('Many short')
      // The corner as drawn and the place its name is kept lead to each other.
      for (const i of [0, 1, 2, 3]) expect(cornerSlot(cornerSlot(i, chart.x, chart.y), chart.x, chart.y)).toBe(i)
      expect(corners[cornerSlot(drawnAt, chart.x, chart.y)]).toBe('Many short')
    }
  })
})

describe('shade by', () => {
  const shaded = (chart: MapChart, columns: MapGridColumn[] = COLUMNS) => drawn(seedlings({ x: 'c1', y: 'c2', bands: { x: 5, y: 3 }, shadeBy: 'c4', ...chart }, columns))

  it('colors each cell by the column’s rules, its formula worked out at the middle of the cell', () => {
    const out = shaded({})
    expect(out.shadeBy?.name).toBe('Score')
    const at = (x: number, y: number) => out.shades.find((s) => s.x === x && s.y === y)?.color ?? null
    // Days 1 to 5 across, Height 2, 3, 4 up: the product at each cell's middle.
    expect(at(0, 0)).toBeNull()
    expect(at(0, 1)).toBeNull()
    expect(at(0, 2)).toBe(AMBER)
    expect(at(1, 0)).toBe(AMBER)
    expect(at(2, 2)).toBe(ROSE)
    expect(at(3, 0)).toBe(AMBER)
    expect(at(3, 1)).toBe(ROSE)
    expect(at(4, 2)).toBe(ROSE)
    expect(out.shades.length).toBe(13)
    expect(out.shadeKey).toEqual({ name: 'Score', entries: [{ label: 'at least 12', color: ROSE }, { label: 'at least 4', color: AMBER }] })
  })

  it('colors by a scale between the table’s own lowest and highest; a cell past an end takes that end’s color', () => {
    const scale: MapColumnColors = { kind: 'scale', low: GREEN, high: ROSE }
    const out = shaded({}, COLUMNS.map((c) => (c.id === 'c4' ? { ...c, colors: scale } : c)))
    const at = (x: number, y: number) => out.shades.find((s) => s.x === x && s.y === y)?.color
    // The table's Score runs from 2 to 12.
    expect(out.shades.length).toBe(15)
    expect(at(0, 0)).toBe(GREEN)
    expect(at(2, 2)).toBe(ROSE)
    expect(at(4, 2)).toBe(ROSE)
    expect(at(1, 2)).toBe(mixColors(GREEN, ROSE, 0.6))
    expect(out.shadeKey?.scale).toMatchObject({ from: '2', to: '12' })
  })

  it('a function across the rows still works across the table’s own rows', () => {
    const share: MapGridColumn = { id: 'c6', name: 'Share', formula: '=Days / sum(Days)', colors: { kind: 'rules', rules: [{ test: 'over', value: '0.25', color: ROSE }] } }
    const out = shaded({ shadeBy: 'c6' }, [...COLUMNS, share])
    // Days sum to 16: 5 / 16 is over a quarter, 4 / 16 is not.
    expect([...new Set(out.shades.map((s) => s.x))]).toEqual([4])
    expect(out.shades.length).toBe(3)
  })

  it('on an axis of options reads the number an option is, and shades nothing where it is none', () => {
    const numbered = COLUMNS.map((c) => (c.id === 'c3' ? { ...c, options: ['1', '2', 'Many'] } : c.id === 'c4' ? { ...c, formula: '=Bed * Days' } : c))
    const out = drawn(withCells(seedlings({ x: 'c3', y: 'c1', bands: { x: 2, y: 5 }, shadeBy: 'c4' }, numbered), 'basil', { c3: '2' }))
    expect(out.x.bands.length).toBe(3)
    // Bed 2 by Days 2 is 4 (amber); no cell of the option that is no number is shaded.
    expect(out.shades.find((s) => s.x === 1 && s.y === 1)?.color).toBe(AMBER)
    expect(out.shades.some((s) => s.x === 2)).toBe(false)
  })

  it('shades nothing without bands, or by a column the axes do not allow', () => {
    const noBands = drawn(seedlings({ x: 'c1', y: 'c2', shadeBy: 'c4' }))
    expect([noBands.shades, noBands.shadeBy, noBands.shadeKey]).toEqual([[], null, null])
    const otherAxes = drawn(seedlings({ x: 'c1', y: 'c3', bands: { x: 5, y: 3 }, shadeBy: 'c4' }))
    expect([otherAxes.shades, otherAxes.shadeBy, otherAxes.shadeKey]).toEqual([[], null, null])
    expect(shaded({ shadeBy: 'gone' }).shades).toEqual([])
  })
})

describe('where the dots are drawn', () => {
  const dot = (id: string, x: number, y: number, label = id) => ({ id, label, x, y, xText: '', yText: '', color: null })

  it('puts a dot at its place in the plot, up from the bottom, its words to its right', () => {
    const [mark] = placeDots([dot('a', 0.25, 0.75)])
    expect(mark).toMatchObject({ px: CHART_PLOT.w / 4, py: CHART_PLOT.h / 4, side: 'right' })
  })

  it('stacks the dots of one spot down it, centered on the spot, in their order', () => {
    const marks = placeDots([dot('a', 0.5, 0.5), dot('b', 0.5, 0.5), dot('c', 0.5, 0.5), dot('far', 0.1, 0.1)])
    expect(marks.filter((m) => m.id !== 'far').map((m) => [m.id, m.px, m.py])).toEqual([['a', 210, 136], ['b', 210, 150], ['c', 210, 164]])
    expect(marks.find((m) => m.id === 'far')).toMatchObject({ px: 42, py: 270 })
  })

  it('keeps a stack inside the plot', () => {
    const top = placeDots([dot('a', 0.5, 1), dot('b', 0.5, 1)])
    expect(top.map((m) => m.py)).toEqual([4.5, 18.5])
    const bottom = placeDots([dot('a', 0.5, 0), dot('b', 0.5, 0)])
    expect(bottom.map((m) => m.py)).toEqual([281.5, 295.5])
  })

  it('puts the words on the left where the right would run out of the plot', () => {
    const [short, long] = placeDots([dot('a', 0.9, 0.9, 'sage'), dot('b', 0.9, 0.1, 'a rather long line of words')])
    expect(short?.side).toBe('right')
    expect(long?.side).toBe('left')
  })

  it('puts the words on the left where the right would cover another dot and the left would not', () => {
    const marks = placeDots([dot('a', 0.5, 0.5, 'words'), dot('b', 0.55, 0.5, 'words')])
    expect(marks.map((m) => m.side)).toEqual(['left', 'right'])
    // Far enough apart: both to the right.
    expect(placeDots([dot('a', 0.2, 0.5, 'words'), dot('b', 0.6, 0.5, 'words')]).map((m) => m.side)).toEqual(['right', 'right'])
    // Not on the same line: both to the right.
    expect(placeDots([dot('a', 0.5, 0.5, 'words'), dot('b', 0.55, 0.7, 'words')]).map((m) => m.side)).toEqual(['right', 'right'])
  })

  it('keeps the words on the right where neither side is clear, unless the right runs out of the plot', () => {
    const crowded = placeDots([dot('l', 0.45, 0.5, 'words'), dot('a', 0.5, 0.5, 'words'), dot('r', 0.55, 0.5, 'words')])
    expect(crowded.find((m) => m.id === 'a')?.side).toBe('right')
    const narrow = placeDots([dot('a', 0.9, 0.5, 'a rather long line of words')], { w: 100, h: 100 })
    expect(narrow[0]?.side).toBe('left')
  })

  it('gives words the room up to the plot’s edge, and no more than their limit', () => {
    const [near, far] = placeDots([dot('a', 0.1, 0.9, 'sage'), dot('b', 0.9, 0.1, 'sage')])
    // 420 wide: the dot at 42, its words from 51.5; the limit is 128.
    expect(near).toMatchObject({ side: 'right', room: 128 })
    // The dot at 378, its words from 387.5 to the edge.
    expect(far).toMatchObject({ side: 'right', room: 32.5 })
  })

  it('cuts words short of the next dot on their line, staying on the right while the left has not half as much room again', () => {
    const [a, b] = placeDots([dot('a', 0.25, 0.5, 'a rather long line of words'), dot('b', 0.5, 0.5, 'sage')])
    // From 114.5 to 4 short of the dot at 210 (its edge at 205.5); the left has 95.5.
    expect(a).toMatchObject({ side: 'right', room: 87 })
    expect(b).toMatchObject({ side: 'right', room: 128 })
    // Close to the next dot, the left has far more: the words go there.
    const [c] = placeDots([dot('c', 0.4, 0.5, 'a rather long line of words'), dot('d', 0.5, 0.5, 'sage')])
    expect(c).toMatchObject({ side: 'left', room: 128 })
  })

  it('keeps the words of two dots on one line off each other', () => {
    const long = 'a rather long line of words'
    // The second has no room on its right (it would run out of the plot), and its left is taken by the first's words.
    const [a, b] = placeDots([dot('a', 0.3, 0.5, long), dot('b', 0.7, 0.5, long)])
    expect(a).toMatchObject({ px: 126, side: 'right' })
    expect(b).toMatchObject({ px: 294, side: 'right', room: 116.5 })
    // The first's words end short of the second's dot.
    expect(a?.room).toBe(128)
    expect(126 + 9.5 + (a?.room ?? 0)).toBeLessThanOrEqual(294 - 4.5 - 4)
    // Short words fit beside each other: the second's go left of its dot, the first's end before them.
    const [c, d] = placeDots([dot('c', 0.3, 0.5, 'sage'), dot('d', 0.95, 0.5, 'thyme and mint')])
    expect(c).toMatchObject({ px: 126, side: 'right', room: 128 })
    expect(d).toMatchObject({ px: 399, side: 'left', room: 128 })
  })

  it('lets words on different lines pass each other', () => {
    const long = 'a rather long line of words'
    const marks = placeDots([dot('a', 0.3, 0.5, long), dot('b', 0.4, 0.6, long)])
    expect(marks.map((m) => [m.side, m.room])).toEqual([['right', 128], ['right', 128]])
  })
})

describe('fixed axes, reversal, and missing-row coverage', () => {
  it('keeps a fixed 1–5 range with 5 bands centered on 1..5 even when data only spans 2–4', () => {
    const cols: MapGridColumn[] = [
      { id: 'c1', name: 'Effort' },
      { id: 'c2', name: 'Impact' },
      { id: 'c3', name: 'Score', formula: '=Impact - Effort', colors: { kind: 'rules', rules: [{ test: 'atLeast', value: '2', color: GREEN }] } },
    ]
    const d = doc([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'Ideas', at: { x: 0, y: 0 }, form: 'grid', columns: cols },
      item('a', 'p', 0, { c1: '2', c2: '4' }),
      item('b', 'p', 1, { c1: '3', c2: '3' }),
      item('c', 'p', 2, { c1: '4', c2: '2' }),
      {
        id: 'k', parentId: null, order: 1, role: 'chart', text: 'Matrix', at: { x: 500, y: 0 }, reads: 'p',
        chart: { x: 'c1', y: 'c2', bands: { x: 5, y: 5 }, shadeBy: 'c3', xAxis: { min: 1, max: 5 }, yAxis: { min: 1, max: 5 } },
      },
    ])
    const out = drawn(d)
    expect(out.x.bands.map((b) => b.middle)).toEqual([1, 2, 3, 4, 5])
    expect(out.y.bands.map((b) => b.middle)).toEqual([1, 2, 3, 4, 5])
    expect(out.x.ticks.map((t) => t.label)).toEqual(['1', '2', '3', '4', '5'])
    near(out.dots.find((dot) => dot.id === 'a')?.x ?? -1, 0.3)
    near(out.dots.find((dot) => dot.id === 'a')?.y ?? -1, 0.7)
    expect(out.totalItems).toBe(3)
    expect(out.omitted).toEqual([])
  })

  it('reverses numeric and option axes independently while keeping ticks, dots, and band shading aligned and preserving source option order', () => {
    const cols: MapGridColumn[] = [
      { id: 'c1', name: 'Effort' },
      { id: 'c2', name: 'Impact' },
      { id: 'c3', name: 'Tier', options: ['Low', 'Mid', 'High'] },
      { id: 'c4', name: 'Score', formula: '=Impact - Effort', colors: { kind: 'rules', rules: [{ test: 'atLeast', value: '3', color: GREEN }] } },
    ]
    const d = doc([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'Ideas', at: { x: 0, y: 0 }, form: 'grid', columns: cols },
      item('a', 'p', 0, { c1: '1', c2: '5', c3: 'Low' }),
      item('b', 'p', 1, { c1: '5', c2: '1', c3: 'High' }),
      {
        id: 'k', parentId: null, order: 1, role: 'chart', text: 'Matrix', at: { x: 500, y: 0 }, reads: 'p',
        chart: { x: 'c1', y: 'c2', bands: { x: 5, y: 5 }, shadeBy: 'c4', xAxis: { min: 1, max: 5, reverse: true }, yAxis: { min: 1, max: 5 } },
      },
    ])
    const out = drawn(d)
    expect(out.x.reversed).toBe(true)
    expect(out.y.reversed).toBe(false)
    // X runs 5 -> 1 left to right: Effort=1 sits at 0.9 (right), Effort=5 sits at 0.1 (left).
    expect(out.x.ticks.map((t) => t.label)).toEqual(['5', '4', '3', '2', '1'])
    near(out.dots.find((dot) => dot.id === 'a')?.x ?? -1, 0.9)
    near(out.dots.find((dot) => dot.id === 'b')?.x ?? -1, 0.1)
    // Band x=4 (rightmost) has middle=1, y=4 (topmost) has middle=5 -> Impact - Effort = 4 >= 3 -> shaded!
    expect(out.shades.some((s) => s.x === 4 && s.y === 4)).toBe(true)
    expect(out.shades.some((s) => s.x === 0 && s.y === 4)).toBe(false)

    // Reversed options axis keeps source column options untouched.
    const optDoc = {
      ...d,
      nodes: d.nodes.map((n) => (n.id === 'k' ? { ...n, chart: { x: 'c3', y: 'c2', xAxis: { reverse: true as const } } } : n)),
    }
    const optOut = drawn(optDoc)
    expect(optOut.x.ticks.map((t) => t.label)).toEqual(['High', 'Mid', 'Low'])
    expect(optDoc.nodes[0]?.columns?.find((c) => c.id === 'c3')?.options).toEqual(['Low', 'Mid', 'High'])
  })

  it('reports omitted items with exact reasons (missing, invalid option, formula error, out of range), counts collapsed descendants once, and excludes headings', () => {
    const cols: MapGridColumn[] = [
      { id: 'c1', name: 'Effort' },
      { id: 'c2', name: 'Risk', formula: '=1 / Effort' },
      { id: 'c3', name: 'Stage', options: ['A', 'B'] },
    ]
    const d = doc([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'Ideas', at: { x: 0, y: 0 }, form: 'grid', columns: cols },
      { id: 'h', parentId: 'p', order: 0, role: 'part', text: 'Group', folded: true },
      item('ok', 'h', 0, { c1: '2', c3: 'A' }),
      item('missing', 'p', 1, { c1: '', c3: 'A' }),
      item('badOpt', 'p', 2, { c1: '3', c3: 'Z' }),
      item('fault', 'p', 3, { c1: '0', c3: 'A' }),
      item('extreme', 'p', 4, { c1: '9', c3: 'B' }),
      {
        id: 'k', parentId: null, order: 1, role: 'chart', text: 'Chart', at: { x: 500, y: 0 }, reads: 'p',
        chart: { x: 'c1', y: 'c2', xAxis: { min: 1, max: 5 } },
      },
    ])
    const out = drawn(d)
    // 5 item rows total (heading 'h' excluded; folded child 'ok' included!).
    expect(out.totalItems).toBe(5)
    expect(out.dots.map((dot) => dot.id)).toEqual(['ok', 'badOpt'])
    expect(out.omitted.map((o) => [o.id, o.kind])).toEqual([
      ['missing', 'missing'],
      ['fault', 'formula'],
      ['extreme', 'outOfRange'],
    ])

    // When plotting Stage (options) on Y, badOpt is omitted with invalidOption.
    const optChart = drawn({
      ...d,
      nodes: d.nodes.map((n) => (n.id === 'k' ? { ...n, chart: { x: 'c1', y: 'c3', xAxis: { min: 1, max: 5 } } } : n)),
    })
    expect(optChart.omitted.find((o) => o.id === 'badOpt')?.kind).toBe('invalidOption')
    expect(optChart.omitted.find((o) => o.id === 'fault')?.kind).toBe('outOfRange')
  })
})
