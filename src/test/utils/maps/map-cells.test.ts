import { describe, it, expect } from 'vitest'
import type { MapGridColumn, MapNode } from '../../../models/maps/map-doc'
import { cellNumber, formatCellNumber, gridValues, isFormulaOverride, previewCellFormula, previewColumnFormula } from '../../../utils/maps/map-cells'

/** What a table's cells show: their own text, a formula's result, or the column's; faults; decimals down a column. */

const COLUMNS: MapGridColumn[] = [
  { id: 'c1', name: 'Seats' },
  { id: 'c2', name: 'Price' },
  { id: 'c3', name: 'Takings', formula: '=Seats * Price' },
  { id: 'c4', name: 'Share', formula: '=Takings / sum(Takings)' },
]

const table = (columns: MapGridColumn[] = COLUMNS): MapNode => ({ id: 'p', parentId: null, order: 0, role: 'part', text: 'Venues', at: { x: 0, y: 0 }, form: 'grid', columns })
const item = (id: string, parentId: string, order: number, cells?: Record<string, string>, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text: id, ...(cells ? { cells } : {}), ...extra })
const box = (id: string, parentId: string, order: number, cells?: Record<string, string>): MapNode =>
  ({ id, parentId, order, role: 'part', text: id, ...(cells ? { cells } : {}) })

function kidsOf(nodes: MapNode[]): Map<string | null, MapNode[]> {
  const out = new Map<string | null, MapNode[]>()
  for (const n of nodes) out.set(n.parentId, [...(out.get(n.parentId) ?? []), n])
  for (const list of out.values()) list.sort((x, y) => x.order - y.order)
  return out
}

function values(nodes: MapNode[]) {
  const part = nodes.find((n) => n.id === 'p')
  if (!part) throw new Error('no table')
  return gridValues(kidsOf(nodes), part)
}

/** A table with two boxes inside it, an item under an item and a row outside any box. */
const venues = (columns: MapGridColumn[] = COLUMNS): MapNode[] => [
  table(columns),
  box('hall', 'p', 0, { c1: '=sum(Seats)', c3: '=sum(Takings)' }),
  item('stalls', 'hall', 0, { c1: '200', c2: '10' }),
  item('circle', 'hall', 1, { c1: '100', c2: '15' }),
  item('boxes', 'circle', 0, { c1: '20', c2: '40' }),
  box('tent', 'p', 1, { c1: '=sum(Seats)' }),
  item('benches', 'tent', 0, { c1: '80', c2: '5' }, { folded: true }),
  item('standing', 'tent', 1, { c2: '3' }),
  item('door', 'p', 2, { c1: '10', c2: 'free' }),
]

describe('a cell’s number', () => {
  it('digits with a sign, a decimal point and commas between thousands', () => {
    expect(cellNumber('12')).toBe(12)
    expect(cellNumber(' -3.5 ')).toBe(-3.5)
    expect(cellNumber('+4')).toBe(4)
    expect(cellNumber('.5')).toBe(0.5)
    expect(cellNumber('1,200')).toBe(1200)
    expect(cellNumber('1,234,567.25')).toBe(1234567.25)
    expect(cellNumber('−7')).toBe(-7)
    expect(cellNumber('0')).toBe(0)
  })

  it('with a currency sign, and a percentage as its share', () => {
    expect(cellNumber('$500')).toBe(500)
    expect(cellNumber('$1,200.50')).toBe(1200.5)
    expect(cellNumber('-$3')).toBe(-3)
    expect(cellNumber('$-3')).toBe(-3)
    expect(cellNumber('€20')).toBe(20)
    expect(cellNumber('20 €')).toBe(20)
    expect(cellNumber('50%')).toBe(0.5)
    expect(cellNumber('-2.5 %')).toBe(-0.025)
  })

  it('anything else is no number', () => {
    for (const text of ['', ' ', 'free', '2 days', '1,20', '5 kg', '$', '%', '$5%', '-$-5', '$5 $', '50% off', '5.', '.', '+', '1e3', '1 2', '0x10', '=5']) {
      expect(cellNumber(text)).toBeNull()
    }
  })

  it('is written with the decimals asked for, never as a negative zero', () => {
    expect(formatCellNumber(2.875, 2)).toBe('2.88')
    expect(formatCellNumber(13, 1)).toBe('13.0')
    expect(formatCellNumber(1.005, 2)).toBe('1.01')
    expect(formatCellNumber(-0.001, 2)).toBe('0.00')
    expect(formatCellNumber(-4.5, 0)).toBe('-5')
  })
})

describe('what a cell shows', () => {
  it('its own text; a number when the text is one', () => {
    const v = values(venues())
    expect(v.cell('stalls', 'c1')).toEqual({ kind: 'text', text: '200', number: 200 })
    expect(v.cell('door', 'c2')).toEqual({ kind: 'text', text: 'free', number: null })
    expect(v.shown('door', 'c2')).toBe('free')
    expect(v.number('door', 'c2')).toBeNull()
    expect(v.number('stalls', 'c1')).toBe(200)
  })

  it('in an item’s row with a blank cell, the column’s formula worked out there', () => {
    const v = values(venues())
    expect(v.cell('stalls', 'c3')).toEqual({ kind: 'result', value: 2000, from: 'column' })
    expect(v.shown('stalls', 'c3')).toBe('2000')
    expect(v.number('circle', 'c3')).toBe(1500)
    // An item under an item is a row as any other.
    expect(v.number('boxes', 'c3')).toBe(800)
  })

  it('a blank or non-numeric cell makes the result nothing: an empty cell, not a fault', () => {
    const v = values(venues())
    expect(v.cell('standing', 'c3')).toEqual({ kind: 'result', value: null, from: 'column' })
    expect(v.shown('standing', 'c3')).toBe('')
    expect(v.cell('door', 'c3')).toEqual({ kind: 'result', value: null, from: 'column' })
    expect(v.number('door', 'c3')).toBeNull()
  })

  it('its own text over the column’s formula, and its own formula over both', () => {
    const nodes = venues().map((n) => (n.id === 'stalls' ? { ...n, cells: { ...n.cells, c3: '1750' } } : n.id === 'circle' ? { ...n, cells: { ...n.cells, c3: '=Seats * 20' } } : n))
    const v = values(nodes)
    expect(v.cell('stalls', 'c3')).toEqual({ kind: 'text', text: '1750', number: 1750 })
    expect(v.cell('circle', 'c3')).toEqual({ kind: 'result', value: 2000, from: 'cell' })
    // What is worked out from them follows.
    expect(v.number('hall', 'c3')).toBe(1750 + 2000 + 800)
  })

  it('a blank cell of a plain column, a column that is not the table’s and a row that is not in it', () => {
    const v = values(venues())
    expect(v.cell('standing', 'c1')).toEqual({ kind: 'blank' })
    expect(v.shown('standing', 'c1')).toBe('')
    expect(v.cell('stalls', 'c9')).toEqual({ kind: 'blank' })
    expect(v.cell('nobody', 'c1')).toEqual({ kind: 'blank' })
    expect(v.cell('p', 'c1')).toEqual({ kind: 'blank' })
  })
})

describe('functions across rows', () => {
  it('in a heading row’s cell: the item rows under that box, at any depth, collapsed or not', () => {
    const v = values(venues())
    expect(v.number('hall', 'c1')).toBe(320)
    expect(v.number('tent', 'c1')).toBe(80)
    expect(v.number('hall', 'c3')).toBe(2000 + 1500 + 800)
    expect(v.cell('hall', 'c1')).toEqual({ kind: 'result', value: 320, from: 'cell' })
  })

  it('anywhere else: every item row of the table', () => {
    const v = values(venues())
    const total = 2000 + 1500 + 800 + 400
    expect(v.number('stalls', 'c4')).toBeCloseTo(2000 / total)
    expect(v.number('benches', 'c4')).toBeCloseTo(400 / total)
    // A row with no takings has no share.
    expect(v.number('door', 'c4')).toBeNull()
  })

  it('a box inside a box sums its own rows, and the outer one all of them', () => {
    const nodes: MapNode[] = [
      table([{ id: 'c1', name: 'Seats' }]),
      box('outer', 'p', 0, { c1: '=sum(Seats)' }),
      item('a', 'outer', 0, { c1: '1' }),
      box('inner', 'outer', 1, { c1: '=sum(Seats)' }),
      item('b', 'inner', 0, { c1: '2' }),
      item('c', 'inner', 1, { c1: '4' }),
    ]
    const v = values(nodes)
    expect(v.number('inner', 'c1')).toBe(6)
    expect(v.number('outer', 'c1')).toBe(7)
  })

  it('a heading row takes no column formula, and a bare name there is its own cell', () => {
    const nodes = venues().map((n) => (n.id === 'tent' ? { ...n, cells: { c1: '5', c2: '=Seats * 2' } } : n))
    const v = values(nodes)
    expect(v.cell('tent', 'c3')).toEqual({ kind: 'blank' })
    expect(v.number('tent', 'c2')).toBe(10)
    // A heading row is no item row: the table's sums leave it out.
    expect(v.number('stalls', 'c4')).toBeCloseTo(2000 / 4700)
  })
})

describe('faults', () => {
  it('a formula that leads back to itself, and every cell that names it', () => {
    const columns: MapGridColumn[] = [
      { id: 'c1', name: 'A', formula: '=B + 1' },
      { id: 'c2', name: 'B', formula: '=A + 1' },
      { id: 'c3', name: 'C', formula: '=A * 2' },
      { id: 'c4', name: 'D', formula: '=D' },
      { id: 'c5', name: 'E', formula: '=sum(E)' },
      { id: 'c6', name: 'F' },
    ]
    const nodes = [table(columns), item('x', 'p', 0, { c6: '3' }), item('y', 'p', 1, { c1: '1' })]
    const v = values(nodes)
    for (const col of ['c1', 'c2', 'c3', 'c4', 'c5']) {
      expect(v.cell('x', col)).toEqual({ kind: 'fault', reason: 'Refers to itself', from: 'column' })
      expect(v.shown('x', col)).toBe('')
      expect(v.number('x', col)).toBeNull()
    }
    // A typed value breaks the chain for its own row.
    expect(v.cell('y', 'c1')).toEqual({ kind: 'text', text: '1', number: 1 })
    expect(v.number('y', 'c2')).toBe(2)
    expect(v.number('y', 'c3')).toBe(2)
    // Asked for in another order, the same cells are faults.
    const again = values(nodes)
    expect(again.cell('x', 'c3').kind).toBe('fault')
    expect(again.cell('x', 'c2').kind).toBe('fault')
    expect(again.cell('x', 'c1').kind).toBe('fault')
  })

  it('a name that is no column, a division by zero, a formula that does not read', () => {
    const nodes = [
      table([{ id: 'c1', name: 'Seats' }, { id: 'c2', name: 'Each', formula: '=100 / Seats' }, { id: 'c3', name: 'Gone', formula: '=Rows * 2' }]),
      item('a', 'p', 0, { c1: '0' }),
      item('b', 'p', 1, { c1: '4', c3: '=(1 + 2' }),
    ]
    const v = values(nodes)
    expect(v.cell('a', 'c2')).toEqual({ kind: 'fault', reason: 'Divides by zero', from: 'column' })
    expect(v.number('b', 'c2')).toBe(25)
    expect(v.cell('a', 'c3')).toEqual({ kind: 'fault', reason: 'No column named “Rows”', from: 'column' })
    expect(v.cell('b', 'c3')).toEqual({ kind: 'fault', reason: 'Missing )', from: 'cell' })
  })

  it('a fault in one row is in every sum over it', () => {
    const nodes = [
      table([{ id: 'c1', name: 'Seats' }, { id: 'c2', name: 'Each', formula: '=100 / Seats' }]),
      box('h', 'p', 0, { c2: '=sum(Each)' }),
      item('a', 'h', 0, { c1: '0' }),
      item('b', 'h', 1, { c1: '4' }),
    ]
    expect(values(nodes).cell('h', 'c2')).toEqual({ kind: 'fault', reason: 'Divides by zero', from: 'cell' })
  })
})

describe('decimals down a column', () => {
  const shownIn = (formula: string, seats: string[], heading?: string) => {
    const nodes: MapNode[] = [
      table([{ id: 'c1', name: 'Seats' }, { id: 'c2', name: 'Out', formula }]),
      box('h', 'p', 0, heading ? { c2: heading } : undefined),
      ...seats.map((s, i) => item(`r${i}`, 'h', i, { c1: s })),
    ]
    const v = values(nodes)
    return { rows: seats.map((_, i) => v.shown(`r${i}`, 'c2')), heading: v.shown('h', 'c2'), decimals: v.decimals('c2') }
  }

  it('whole numbers show none', () => {
    expect(shownIn('=Seats * 2', ['1', '2'])).toMatchObject({ rows: ['2', '4'], decimals: 0 })
  })

  it('as many as the column needs, two at most, the same on every row', () => {
    expect(shownIn('=Seats / 2', ['1', '2', '3'])).toMatchObject({ rows: ['0.5', '1.0', '1.5'], decimals: 1 })
    expect(shownIn('=Seats / 3', ['1', '3', '23'])).toMatchObject({ rows: ['0.33', '1.00', '7.67'], decimals: 2 })
    expect(shownIn('=Seats / 8', ['23'])).toMatchObject({ rows: ['2.88'] })
    expect(shownIn('=Seats + 0.1 + 0.2', ['0'])).toMatchObject({ rows: ['0.3'] })
  })

  it('round(…) as the whole formula shows its own count', () => {
    expect(shownIn('=round(Seats / 3, 1)', ['1', '3'])).toMatchObject({ rows: ['0.3', '1.0'], decimals: 1 })
    expect(shownIn('=round(Seats / 3)', ['1', '5'])).toMatchObject({ rows: ['0', '2'], decimals: 0 })
    expect(shownIn('=round(Seats / 3, 4)', ['1'])).toMatchObject({ rows: ['0.3333'], decimals: 4 })
  })

  it('a heading row’s result is written as the column is', () => {
    expect(shownIn('=round(Seats / 3, 1)', ['1', '3'], '=max(Out)')).toMatchObject({ heading: '1.0' })
    expect(shownIn('=Seats * 2', ['1', '2'], '=avg(Out)')).toMatchObject({ rows: ['2', '4'], heading: '3' })
    expect(shownIn('=Seats * 2', ['1', '2', '2'], '=avg(Out)')).toMatchObject({ rows: ['2.00', '4.00', '4.00'], heading: '3.33', decimals: 2 })
  })

  it('typed text is shown as typed', () => {
    const nodes = [table([{ id: 'c1', name: 'Seats' }, { id: 'c2', name: 'Out', formula: '=Seats / 3' }]), item('a', 'p', 0, { c1: '1' }), item('b', 'p', 1, { c1: '2', c2: '7' })]
    const v = values(nodes)
    expect(v.shown('a', 'c2')).toBe('0.33')
    expect(v.shown('b', 'c2')).toBe('7')
    expect(v.shown('a', 'c1')).toBe('1')
  })
})

describe('odd shapes', () => {
  it('a table with no columns or no rows has nothing to show', () => {
    const empty = values([table([])])
    expect(empty.cell('a', 'c1')).toEqual({ kind: 'blank' })
    expect(empty.decimals('c1')).toBe(0)
    const noRows = values([table()])
    expect(noRows.decimals('c3')).toBe(0)
  })

  it('a node met twice among the children is one row', () => {
    const part = table([{ id: 'c1', name: 'Seats' }])
    const a = item('a', 'p', 0, { c1: '2' })
    const h = box('h', 'p', 1, { c1: '=sum(Seats)' })
    const kids = new Map<string | null, MapNode[]>([[null, [part]], ['p', [a, h]], ['h', [a, part]]])
    const v = gridValues(kids, part)
    expect(v.number('h', 'c1')).toBeNull()
    expect(v.number('a', 'c1')).toBe(2)
  })
})

describe('formula overrides and live previews', () => {
  it('identifies manual and individual-formula overrides on item rows only', () => {
    const part = table([{ id: 'c1', name: 'Seats' }, { id: 'c2', name: 'Double', formula: '=Seats * 2' }])
    expect(isFormulaOverride(part, item('a', 'p', 0, { c1: '3' }), 'c2')).toBeNull()
    expect(isFormulaOverride(part, item('a', 'p', 0, { c1: '3', c2: '99' }), 'c2')).toBe('manual')
    expect(isFormulaOverride(part, item('a', 'p', 0, { c1: '3', c2: '=Seats * 5' }), 'c2')).toBe('formula')
    expect(isFormulaOverride(part, box('h', 'p', 0, { c2: '99' }), 'c2')).toBeNull()
    expect(isFormulaOverride(part, item('a', 'p', 0, { c1: '3' }), 'c1')).toBeNull()
  })

  it('previews cell and column formulas with labeled sample rows without mutating the map', () => {
    const part = table([{ id: 'c1', name: 'Seats' }, { id: 'c2', name: 'Rate' }, { id: 'c3', name: 'Total' }])
    const a = { ...item('a', 'p', 0, { c1: '4', c2: '15' }), text: 'Alpha' }
    const b = { ...item('b', 'p', 1, { c1: '2', c2: '0' }), text: 'Beta' }
    const kids = new Map<string | null, MapNode[]>([[null, [part]], ['p', [a, b]]])

    expect(previewCellFormula(kids, part, 'a', 'c3', '=Seats * Rate')).toEqual({ kind: 'result', text: '60' })
    expect(previewCellFormula(kids, part, 'b', 'c3', '=Seats / Rate')).toEqual({ kind: 'fault', reason: 'Divides by zero' })
    expect(previewCellFormula(kids, part, 'a', 'c3', 'plain')).toBeNull()

    expect(previewColumnFormula(kids, part, 'c3', '=Seats * Rate')).toEqual({ kind: 'result', text: '60', sampleRow: 'Alpha' })
    expect(previewColumnFormula(kids, part, 'c3', '=Seats / Rate')).toEqual({ kind: 'result', text: '0.27', sampleRow: 'Alpha' })
    expect(previewColumnFormula(kids, part, 'c3', '=Total + 1')).toEqual({ kind: 'fault', reason: 'Refers to itself', sampleRow: 'Alpha' })
    expect(previewColumnFormula(kids, part, 'c3', '=Seats *')).toEqual({ kind: 'fault', reason: 'Ends too soon' })
    // Original map nodes stay untouched.
    expect(a.cells).toEqual({ c1: '4', c2: '15' })
    expect(part.columns?.[2]?.formula).toBeUndefined()
  })
})
