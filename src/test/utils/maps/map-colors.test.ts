import { describe, it, expect } from 'vitest'
import { MAP_COLOR_RULE_LIMIT, MAP_COLOR_VALUE_MAX, type MapColorRule, type MapColumnColors, type MapDoc, type MapGridColumn, type MapNode } from '../../../models/maps/map-doc'
import { gridValues } from '../../../utils/maps/map-cells'
import { cellColor, columnColorer, mixColors, scaleColor, setColumnColors, storedColors } from '../../../utils/maps/map-colors'

/** What color a value takes in a column: rules, a scale along numbers or options, and the edit that sets them. */

const GREEN = '#4fb286'
const BLUE = '#5b8def'
const AMBER = '#e9a23b'
const ROSE = '#e07a9a'

const rules = (...list: MapColorRule[]): MapColumnColors => ({ kind: 'rules', rules: list })
const rule = (test: MapColorRule['test'], value: string, color: string): MapColorRule => ({ test, value, color })

const item = (id: string, parentId: string, order: number, cells?: Record<string, string>): MapNode =>
  ({ id, parentId, order, role: 'item', text: id, ...(cells ? { cells } : {}) })

/** A table of crates: a Shelf column, a Weight column and a Load worked out from it; one box inside with a heading cell. */
function crates(columns: MapGridColumn[]): MapNode[] {
  return [
    { id: 'p', parentId: null, order: 0, role: 'part', text: 'Crates', at: { x: 0, y: 0 }, form: 'grid', columns },
    { id: 'h', parentId: 'p', order: 0, role: 'part', text: 'Cold', cells: { c1: 'Floor', c2: '=sum(Weight)' } },
    item('pears', 'h', 0, { c1: 'Top', c2: '10' }),
    item('plums', 'h', 1, { c1: 'middle', c2: '20' }),
    item('jars', 'p', 1, { c1: 'Floor', c2: '40' }),
    item('tins', 'p', 2, { c1: 'Attic', c2: 'heavy' }),
    item('lids', 'p', 3),
    item('bad', 'p', 4, { c3: '=Weight / 0' }),
  ]
}

const columnsWith = (over: { shelf?: MapColumnColors; weight?: MapColumnColors; load?: MapColumnColors }): MapGridColumn[] => [
  { id: 'c1', name: 'Shelf', options: ['Top', 'Middle', 'Floor'], ...(over.shelf ? { colors: over.shelf } : {}) },
  { id: 'c2', name: 'Weight', ...(over.weight ? { colors: over.weight } : {}) },
  { id: 'c3', name: 'Load', formula: '=Weight * 1.5', ...(over.load ? { colors: over.load } : {}) },
]

function table(columns: MapGridColumn[]) {
  const nodes = crates(columns)
  const kids = new Map<string | null, MapNode[]>()
  for (const n of nodes) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n])
  for (const list of kids.values()) list.sort((x, y) => x.order - y.order)
  const part = nodes[0] as MapNode
  const values = gridValues(kids, part)
  const column = (id: string) => columns.find((c) => c.id === id) as MapGridColumn
  return { values, column, color: (row: string, id: string) => cellColor(column(id), values, row) }
}

describe('mixing two colors', () => {
  it('the ends are the colors themselves, as six lowercase digits', () => {
    expect(mixColors('#ABC', '#102030', 0)).toBe('#aabbcc')
    expect(mixColors('#ABC', '#102030', 1)).toBe('#102030')
    expect(mixColors('#abc', '#102030', -3)).toBe('#aabbcc')
    expect(mixColors('#abc', '#102030', 7)).toBe('#102030')
    expect(mixColors('#abc', '#102030', Number.NaN)).toBe('#aabbcc')
  })

  it('a color mixed with itself is that color, at any point', () => {
    for (const hex of [GREEN, BLUE, AMBER, ROSE, '#000000', '#ffffff', '#808080']) {
      for (const t of [0.1, 0.5, 0.9]) expect(mixColors(hex, hex, t), `${hex} at ${t}`).toBe(hex)
    }
  })

  it('black to white goes through grays, even to the eye: the middle is darker than half the digits', () => {
    const mid = mixColors('#000000', '#ffffff', 0.5)
    const [r, g, b] = [mid.slice(1, 3), mid.slice(3, 5), mid.slice(5, 7)]
    expect(r).toBe(g)
    expect(g).toBe(b)
    // OKLab's middle gray is about #636363, under the #808080 that mixing the digits gives.
    expect(parseInt(r, 16)).toBeGreaterThan(0x50)
    expect(parseInt(r, 16)).toBeLessThan(0x80)
  })

  it('goes one way: each step from one color is nearer the other', () => {
    const steps = [0, 0.25, 0.5, 0.75, 1].map((t) => mixColors(BLUE, AMBER, t))
    const red = steps.map((s) => parseInt(s.slice(1, 3), 16))
    const blue = steps.map((s) => parseInt(s.slice(5, 7), 16))
    for (let i = 1; i < steps.length; i++) {
      expect(red[i]).toBeGreaterThan(red[i - 1] as number)
      expect(blue[i]).toBeLessThan(blue[i - 1] as number)
    }
    expect(new Set(steps).size).toBe(5)
  })

  it('a hex that does not read is black, never a throw', () => {
    expect(mixColors('teal', '#ffffff', 0)).toBe('#000000')
  })
})

describe('a scale’s color', () => {
  it('runs from low to high, held at the ends', () => {
    const scale = { low: BLUE, high: AMBER }
    expect(scaleColor(scale, 0)).toBe(BLUE)
    expect(scaleColor(scale, 1)).toBe(AMBER)
    expect(scaleColor(scale, -1)).toBe(BLUE)
    expect(scaleColor(scale, 2)).toBe(AMBER)
    expect(scaleColor(scale, 0.5)).toBe(mixColors(BLUE, AMBER, 0.5))
    expect(scaleColor(scale, Number.NaN)).toBe(BLUE)
  })

  it('goes through its middle color at one half', () => {
    const scale = { low: BLUE, mid: '#ffffff', high: AMBER }
    expect(scaleColor(scale, 0.5)).toBe('#ffffff')
    expect(scaleColor(scale, 0.25)).toBe(mixColors(BLUE, '#ffffff', 0.5))
    expect(scaleColor(scale, 0.75)).toBe(mixColors('#ffffff', AMBER, 0.5))
    expect(scaleColor(scale, 0)).toBe(BLUE)
    expect(scaleColor(scale, 1)).toBe(AMBER)
  })
})

describe('rules', () => {
  it('a column without colors colors nothing', () => {
    const t = table(columnsWith({}))
    expect(t.color('pears', 'c1')).toBeNull()
    expect(columnColorer(t.column('c2'), t.values)(12)).toBeNull()
  })

  it('is: text without regard to case; the first rule that fits wins', () => {
    const t = table(columnsWith({ shelf: rules(rule('is', 'top', GREEN), rule('is', 'Middle', BLUE), rule('is', 'Top', ROSE)) }))
    expect(t.color('pears', 'c1')).toBe(GREEN)
    expect(t.color('plums', 'c1')).toBe(BLUE)
    expect(t.color('jars', 'c1')).toBeNull()
    // Text that is no option is compared as it is; a blank cell has no color.
    expect(t.color('tins', 'c1')).toBeNull()
    expect(t.color('lids', 'c1')).toBeNull()
    // A heading row's cell is colored as an item's is.
    const floor = table(columnsWith({ shelf: rules(rule('is', 'Attic', AMBER), rule('is', 'floor', ROSE)) }))
    expect(floor.color('h', 'c1')).toBe(ROSE)
    expect(floor.color('tins', 'c1')).toBe(AMBER)
  })

  it('is: numbers when both are numbers, however they are written', () => {
    const t = table(columnsWith({ weight: rules(rule('is', '10.0', GREEN), rule('is', 'heavy', ROSE)), load: rules(rule('is', '15', BLUE)) }))
    expect(t.color('pears', 'c2')).toBe(GREEN)
    expect(t.color('plums', 'c2')).toBeNull()
    expect(t.color('tins', 'c2')).toBe(ROSE)
    // A worked-out number: 10 * 1.5.
    expect(t.color('pears', 'c3')).toBe(BLUE)
    expect(t.color('plums', 'c3')).toBeNull()
  })

  it('at least, over, at most and under compare numbers, typed or worked out', () => {
    const weights = (test: MapColorRule['test'], value: string) => {
      const t = table(columnsWith({ weight: rules(rule(test, value, GREEN)) }))
      return ['pears', 'plums', 'jars', 'tins', 'lids'].filter((row) => t.color(row, 'c2') === GREEN)
    }
    expect(weights('atLeast', '20')).toEqual(['plums', 'jars'])
    expect(weights('over', '20')).toEqual(['jars'])
    expect(weights('atMost', '20')).toEqual(['pears', 'plums'])
    expect(weights('under', '20')).toEqual(['pears'])
    // Text that is no number passes none of them, and neither does a rule whose value is none.
    expect(weights('atLeast', 'heavy')).toEqual([])
    expect(weights('under', '')).toEqual([])
    const t = table(columnsWith({ weight: rules(rule('over', '50', ROSE), rule('atLeast', '30', AMBER)), load: rules(rule('atLeast', '30', ROSE), rule('under', '30', GREEN)) }))
    // The heading's sum of the rows under it (30) and the rows' own numbers.
    expect(t.color('h', 'c2')).toBe(AMBER)
    expect(t.color('jars', 'c2')).toBe(AMBER)
    expect(t.color('pears', 'c2')).toBeNull()
    expect(['pears', 'plums', 'jars'].map((row) => t.color(row, 'c3'))).toEqual([GREEN, ROSE, ROSE])
    // A formula that works out to nothing, or cannot be worked out, has no color.
    expect(t.color('tins', 'c3')).toBeNull()
    expect(t.color('bad', 'c3')).toBeNull()
    expect(t.color('lids', 'c3')).toBeNull()
  })

  it('on a column with options the ordered tests go by the list’s order', () => {
    const shelves = (test: MapColorRule['test'], value: string) => {
      const t = table(columnsWith({ shelf: rules(rule(test, value, GREEN)) }))
      return ['pears', 'plums', 'jars', 'tins'].filter((row) => t.color(row, 'c1') === GREEN)
    }
    expect(shelves('atLeast', 'Middle')).toEqual(['plums', 'jars'])
    expect(shelves('over', 'middle')).toEqual(['jars'])
    expect(shelves('atMost', 'Middle')).toEqual(['pears', 'plums'])
    expect(shelves('under', 'Middle')).toEqual(['pears'])
    // A value that is no option orders nothing.
    expect(shelves('atLeast', 'Attic')).toEqual([])
  })

  it('a bare value is colored as a cell holding it is', () => {
    const t = table(columnsWith({ shelf: rules(rule('is', 'Top', GREEN)), weight: rules(rule('atLeast', '30', AMBER)) }))
    const shelf = columnColorer(t.column('c1'), t.values)
    expect(shelf('top')).toBe(GREEN)
    expect(shelf(' Top ')).toBe(GREEN)
    expect(shelf('Floor')).toBeNull()
    expect(shelf('')).toBeNull()
    expect(shelf(null)).toBeNull()
    const weight = columnColorer(t.column('c2'), t.values)
    expect(weight(30)).toBe(AMBER)
    expect(weight('1,200')).toBe(AMBER)
    expect(weight(29.9)).toBeNull()
    expect(weight('heavy')).toBeNull()
  })
})

describe('a scale', () => {
  const scale = (over: Partial<Extract<MapColumnColors, { kind: 'scale' }>> = {}): MapColumnColors => ({ kind: 'scale', low: BLUE, high: AMBER, ...over })

  it('runs from the column’s lowest number to its highest, among item rows', () => {
    const t = table(columnsWith({ weight: scale() }))
    // Weights 10, 20 and 40.
    expect(t.color('pears', 'c2')).toBe(BLUE)
    expect(t.color('jars', 'c2')).toBe(AMBER)
    expect(t.color('plums', 'c2')).toBe(mixColors(BLUE, AMBER, 1 / 3))
    // A heading row's number (the 30 its rows add up to) is no end of the scale; it takes its place on the items'.
    expect(t.color('h', 'c2')).toBe(mixColors(BLUE, AMBER, 2 / 3))
    expect(t.color('tins', 'c2')).toBeNull()
    expect(t.color('lids', 'c2')).toBeNull()
  })

  it('runs between From and To where they are set', () => {
    const both = table(columnsWith({ weight: scale({ from: 0, to: 80 }) }))
    expect(both.color('pears', 'c2')).toBe(mixColors(BLUE, AMBER, 0.125))
    expect(both.color('jars', 'c2')).toBe(mixColors(BLUE, AMBER, 0.5))
    const from = table(columnsWith({ weight: scale({ from: 0 }) }))
    expect(from.color('plums', 'c2')).toBe(mixColors(BLUE, AMBER, 0.5))
    expect(from.color('jars', 'c2')).toBe(AMBER)
    const to = table(columnsWith({ weight: scale({ to: 30 }) }))
    expect(to.color('plums', 'c2')).toBe(mixColors(BLUE, AMBER, 0.5))
    expect(to.color('jars', 'c2')).toBe(AMBER)
    // From over To turns the scale round.
    const turned = table(columnsWith({ weight: scale({ from: 40, to: 10 }) }))
    expect(turned.color('jars', 'c2')).toBe(BLUE)
    expect(turned.color('pears', 'c2')).toBe(AMBER)
  })

  it('with one number, or ends that meet, every number takes the low color', () => {
    const t = table(columnsWith({ weight: scale({ from: 5, to: 5 }) }))
    expect(t.color('pears', 'c2')).toBe(BLUE)
    expect(t.color('jars', 'c2')).toBe(BLUE)
  })

  it('over worked-out numbers, through a middle color', () => {
    const t = table(columnsWith({ load: scale({ mid: '#ffffff' }) }))
    // Loads 15, 30 and 60.
    expect(t.color('pears', 'c3')).toBe(BLUE)
    expect(t.color('jars', 'c3')).toBe(AMBER)
    expect(t.color('plums', 'c3')).toBe(mixColors(BLUE, '#ffffff', 2 / 3))
  })

  it('on a column with options runs along the list: the first low, the last high', () => {
    const t = table(columnsWith({ shelf: scale({ from: 100, to: 200 }) }))
    expect(t.color('pears', 'c1')).toBe(BLUE)
    expect(t.color('plums', 'c1')).toBe(mixColors(BLUE, AMBER, 0.5))
    expect(t.color('jars', 'c1')).toBe(AMBER)
    expect(t.color('h', 'c1')).toBe(AMBER)
    // Text that is no option has no place on it.
    expect(t.color('tins', 'c1')).toBeNull()
    const one = columnColorer({ id: 'c9', name: 'One', options: ['Only'], colors: scale() }, t.values)
    expect(one('Only')).toBe(BLUE)
  })

  it('a bare number takes its place on the column’s scale', () => {
    const t = table(columnsWith({ weight: scale() }))
    const weight = columnColorer(t.column('c2'), t.values)
    expect(weight(10)).toBe(BLUE)
    expect(weight(25)).toBe(mixColors(BLUE, AMBER, 0.5))
    expect(weight('25')).toBe(mixColors(BLUE, AMBER, 0.5))
    expect(weight(1000)).toBe(AMBER)
    expect(weight('heavy')).toBeNull()
    expect(weight(null)).toBeNull()
  })

  it('a column that shows no number gives a bare one the low color', () => {
    const t = table([{ id: 'c1', name: 'Shelf' }, { id: 'c9', name: 'Empty', colors: scale() }])
    expect(columnColorer(t.column('c9'), t.values)(7)).toBe(BLUE)
  })
})

describe('colors as stored', () => {
  it('keeps rules that read, their values cut, the first twenty; none left is no colors', () => {
    const many = Array.from({ length: MAP_COLOR_RULE_LIMIT + 3 }, (_, i) => rule('is', String(i), GREEN))
    expect(storedColors(rules(...many))).toEqual(rules(...many.slice(0, MAP_COLOR_RULE_LIMIT)))
    expect(storedColors(rules(rule('is', 'x'.repeat(MAP_COLOR_VALUE_MAX + 9), GREEN), rule('is', '', BLUE)))).toEqual(rules(rule('is', 'x'.repeat(MAP_COLOR_VALUE_MAX), GREEN), rule('is', '', BLUE)))
    expect(storedColors(rules(rule('is', 'a', 'green'), { test: 'near', value: 'a', color: GREEN } as unknown as MapColorRule))).toBeNull()
    expect(storedColors(rules())).toBeNull()
    expect(storedColors(null)).toBeNull()
  })

  it('keeps a scale with both its colors, its middle and its ends when they read', () => {
    expect(storedColors({ kind: 'scale', low: BLUE, high: AMBER, mid: '#fff', from: 0, to: 10 })).toEqual({ kind: 'scale', low: BLUE, high: AMBER, mid: '#fff', from: 0, to: 10 })
    expect(storedColors({ kind: 'scale', low: BLUE, high: AMBER, mid: 'white', from: Number.NaN, to: Infinity })).toEqual({ kind: 'scale', low: BLUE, high: AMBER })
    expect(storedColors({ kind: 'scale', low: BLUE, high: 'amber' })).toBeNull()
  })
})

describe('setting a column’s colors', () => {
  const doc = (): MapDoc => ({ name: 'M', sortOrder: 0, view: 'canvas', nodes: crates(columnsWith({})), links: [], createdAt: new Date(0), modifiedAt: new Date(0) })
  const columnOf = (d: MapDoc, id: string) => d.nodes[0]?.columns?.find((c) => c.id === id)

  it('sets rules or a scale on the column alone, and takes them off', () => {
    const d = doc()
    const set = setColumnColors(d, 'p', 'c1', rules(rule('is', 'Top', GREEN)))
    expect(columnOf(set, 'c1')).toEqual({ id: 'c1', name: 'Shelf', options: ['Top', 'Middle', 'Floor'], colors: rules(rule('is', 'Top', GREEN)) })
    expect(columnOf(set, 'c2')).toBe(columnOf(d, 'c2'))
    expect(set.nodes.slice(1)).toEqual(d.nodes.slice(1))
    expect(setColumnColors(set, 'p', 'c1', rules(rule('is', 'Top', GREEN)))).toBe(set)
    const scaled = setColumnColors(set, 'p', 'c1', { kind: 'scale', low: BLUE, high: AMBER })
    expect(columnOf(scaled, 'c1')?.colors).toEqual({ kind: 'scale', low: BLUE, high: AMBER })
    for (const none of [null, rules()]) expect(columnOf(setColumnColors(scaled, 'p', 'c1', none), 'c1')).toEqual(columnOf(d, 'c1'))
    // A column with a formula can be colored too.
    expect(columnOf(setColumnColors(d, 'p', 'c3', { kind: 'scale', low: BLUE, high: AMBER }), 'c3')).toEqual({ id: 'c3', name: 'Load', formula: '=Weight * 1.5', colors: { kind: 'scale', low: BLUE, high: AMBER } })
  })

  it('changes nothing on a column or a part that is not there, on an item, or with no colors to take off', () => {
    const d = doc()
    expect(setColumnColors(d, 'p', 'c9', rules(rule('is', 'Top', GREEN)))).toBe(d)
    expect(setColumnColors(d, 'nobody', 'c1', rules(rule('is', 'Top', GREEN)))).toBe(d)
    expect(setColumnColors(d, 'pears', 'c1', rules(rule('is', 'Top', GREEN)))).toBe(d)
    expect(setColumnColors(d, 'p', 'c1', null)).toBe(d)
  })
})
