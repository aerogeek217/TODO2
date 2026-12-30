import { describe, it, expect } from 'vitest'
import type { MapGridColumn } from '../../../models/maps/map-doc'
import { MAP_FORMULA_MAX } from '../../../models/maps/map-doc'
import {
  evaluateFormula,
  formatColumnRef,
  formulaColumns,
  formulaDecimals,
  formulaSuggestions,
  formulaWithColumnRenamed,
  insertFormulaRef,
  isFormula,
  isFormulaFault,
  isStoredFormula,
  parseFormula,
  roundTo,
  storedFormula,
  tokenizeFormula,
  type FormulaScope,
  type FormulaValue,
} from '../../../utils/maps/map-formula'

/** A table's formulas, pure: what reads, what it works out to, and what is a fault. */

const COLUMNS: MapGridColumn[] = [
  { id: 'c1', name: 'Reach' },
  { id: 'c2', name: 'Cost' },
  { id: 'c3', name: 'Cost per head' },
  { id: 'c4', name: 'Hours (est.)' },
  { id: 'c5', name: '2nd pass' },
  { id: 'c6', name: 'sum' },
  { id: 'c7', name: 'Días' },
]

/** One row's cells and the rows a function works across, by column id. */
function scope(cells: Record<string, FormulaValue> = {}, rows: Record<string, FormulaValue[]> = {}): FormulaScope {
  return { cell: (id) => cells[id] ?? null, rows: (id) => rows[id] ?? [] }
}

/** What `text` works out to in a row with `cells` (and `rows` to work across). */
function run(text: string, cells: Record<string, FormulaValue> = {}, rows: Record<string, FormulaValue[]> = {}): FormulaValue {
  const node = parseFormula(text, COLUMNS)
  return isFormulaFault(node) ? node : evaluateFormula(node, scope(cells, rows))
}

const reason = (text: string, cells: Record<string, FormulaValue> = {}) => {
  const out = run(text, cells)
  return isFormulaFault(out) ? out.fault : null
}

describe('what is a formula', () => {
  it('text that starts with =', () => {
    expect(isFormula('=1')).toBe(true)
    expect(isFormula('  = Reach')).toBe(true)
    expect(isFormula('1 = 1')).toBe(false)
    expect(isFormula('')).toBe(false)
    expect(isFormula(undefined)).toBe(false)
  })

  it('a column’s formula is stored trimmed with its =; blank or too long is none', () => {
    expect(storedFormula('  Reach / Cost ')).toBe('=Reach / Cost')
    expect(storedFormula('= Reach')).toBe('=Reach')
    expect(storedFormula('')).toBeNull()
    expect(storedFormula(' = ')).toBeNull()
    expect(storedFormula(`=${'1'.repeat(MAP_FORMULA_MAX)}`)).toBeNull()
    expect(storedFormula(`=${'1'.repeat(MAP_FORMULA_MAX - 1)}`)).toHaveLength(MAP_FORMULA_MAX)
    expect(isStoredFormula('=Reach')).toBe(true)
    expect(isStoredFormula('Reach')).toBe(false)
    expect(isStoredFormula('=')).toBe(false)
    expect(isStoredFormula(' =Reach')).toBe(false)
    expect(isStoredFormula(7)).toBe(false)
  })
})

describe('numbers and arithmetic', () => {
  it('works out + - * / with the usual order, brackets and a leading minus', () => {
    expect(run('=1 + 2 * 3')).toBe(7)
    expect(run('=(1 + 2) * 3')).toBe(9)
    expect(run('=10 - 4 - 3')).toBe(3)
    expect(run('=8 / 4 / 2')).toBe(1)
    expect(run('=-3 + 5')).toBe(2)
    expect(run('=--3')).toBe(3)
    expect(run('=2 * -(1 + 1)')).toBe(-4)
    expect(run('=+4')).toBe(4)
    expect(run('=1.5 + .25')).toBe(1.75)
    expect(run('= 7 ')).toBe(7)
  })

  it('reads without its = too (a column’s formula as typed)', () => {
    expect(run('1 + 1')).toBe(2)
  })
})

describe('names', () => {
  it('a name alone is this row’s cell, whatever its case', () => {
    expect(run('=Reach * 2', { c1: 4 })).toBe(8)
    expect(run('=reach + COST', { c1: 4, c2: 6 })).toBe(10)
    expect(run('=Días + 1', { c7: 2 })).toBe(3)
  })

  it('the longest name that fits is meant', () => {
    expect(run('=Cost per head + Cost', { c2: 100, c3: 5 })).toBe(105)
    expect(run('=Cost per head/Cost', { c2: 100, c3: 5 })).toBe(0.05)
  })

  it('a name that clashes with the grammar is written in square brackets', () => {
    expect(run('=[Hours (est.)] * 2', { c4: 3 })).toBe(6)
    expect(run('=[2nd pass] + 1', { c5: 1 })).toBe(2)
    expect(run('=[ reach ] + 1', { c1: 1 })).toBe(2)
    // Bare, they do not read as those columns.
    expect(reason('=Hours (est.) * 2')).toBe('No column named “Hours”')
    expect(reason('=2nd pass + 1')).toBe('No column named “nd”')
  })

  it('a name with brackets of its own is that column', () => {
    const cols: MapGridColumn[] = [{ id: 'a', name: 'Cost' }, { id: 'b', name: 'Cost [est]' }, { id: 'c', name: 'Odd] one' }, { id: 'd', name: '[' }]
    const ids = (text: string) => {
      const node = parseFormula(text, cols)
      return isFormulaFault(node) ? node.fault : formulaColumns(node)
    }
    expect(ids('=[Cost [est]] * 2')).toEqual(['b'])
    expect(ids('=[ cost [EST] ] + [Cost]')).toEqual(['b', 'a'])
    expect(ids('=[Odd] one] + [[]')).toEqual(['c', 'd'])
    expect(ids('=[Price [est]] * 2')).toBe('No column named “Price [est]”')
    expect(ids('=[Cost [est]')).toBe('No column named “Cost [est”')
    for (const c of cols) expect(ids(`=${formatColumnRef(c, cols)}`)).toEqual([c.id])
    // Renamed to it, and away from it.
    expect(formulaWithColumnRenamed('=Cost * 2', [{ id: 'a', name: 'Cost' }], 'a', 'Cost [est]')).toBe('=[Cost [est]] * 2')
    expect(formulaWithColumnRenamed('=[Cost [est]] * 2', cols, 'b', 'Guess')).toBe('=Guess * 2')
    // Typed as far as its own bracket, it is still offered; whole, nothing is open.
    expect(formulaSuggestions('=[Cost [e', 9, cols)?.items.map((i) => i.insert)).toEqual(['[Cost [est]]'])
    expect(formulaSuggestions('=[Cost [e', 9, cols)?.replaceStart).toBe(1)
    expect(formulaSuggestions('=[Cost [est]]', 13, cols)).toBeNull()
  })

  it('a column named as a function is that column unless a bracket follows', () => {
    expect(run('=sum + 1', { c6: 2 })).toBe(3)
    expect(run('=sum(sum)', {}, { c6: [1, 2] })).toBe(3)
    expect(run('=[sum] * 2', { c6: 2 })).toBe(4)
  })

  it('a longer word is not a shorter column', () => {
    expect(reason('=Costs + 1')).toBe('No column named “Costs”')
    expect(reason('=Reach2')).toBe('No column named “Reach2”')
    expect(reason('=[Nothing here]')).toBe('No column named “Nothing here”')
  })

  it('of two columns with one name the first is meant', () => {
    const twice: MapGridColumn[] = [{ id: 'a', name: 'Size' }, { id: 'b', name: 'size' }]
    const node = parseFormula('=Size + [SIZE]', twice)
    expect(isFormulaFault(node) ? [] : formulaColumns(node)).toEqual(['a'])
  })

  it('lists the columns a formula names, each once', () => {
    const node = parseFormula('=round((Reach + Cost) / max(Reach, 1), 1) - Reach', COLUMNS)
    expect(isFormulaFault(node) ? [] : formulaColumns(node)).toEqual(['c1', 'c2'])
  })
})

describe('nothing', () => {
  it('a blank cell makes the result nothing, not a fault', () => {
    expect(run('=Reach + 1')).toBeNull()
    expect(run('=Reach * Cost', { c1: 3 })).toBeNull()
    expect(run('=-Reach')).toBeNull()
    expect(run('=1 / Reach')).toBeNull()
    expect(run('=round(Reach, 1)')).toBeNull()
  })
})

describe('functions', () => {
  it('with one bare name they work across the rows, skipping what is nothing', () => {
    const rows = { c1: [4, null, 6, 2] }
    expect(run('=sum(Reach)', {}, rows)).toBe(12)
    expect(run('=min(Reach)', {}, rows)).toBe(2)
    expect(run('=max(Reach)', {}, rows)).toBe(6)
    expect(run('=avg(Reach)', {}, rows)).toBe(4)
    expect(run('=count(Reach)', {}, rows)).toBe(3)
    expect(run('=SUM( reach )', {}, rows)).toBe(12)
    // The row's own cell is not what a bare name in a function reads.
    expect(run('=sum(Reach)', { c1: 100 }, rows)).toBe(12)
  })

  it('with no number among the rows: nothing, and a count of 0', () => {
    expect(run('=sum(Reach)', {}, { c1: [null, null] })).toBeNull()
    expect(run('=avg(Reach)')).toBeNull()
    expect(run('=max(Reach)')).toBeNull()
    expect(run('=count(Reach)')).toBe(0)
  })

  it('with other arguments they work across the values given', () => {
    expect(run('=max(Reach, Cost)', { c1: 3, c2: 8 })).toBe(8)
    expect(run('=min(Reach, Cost, 1)', { c1: 3, c2: 8 })).toBe(1)
    expect(run('=sum(Reach, Cost)', { c1: 3 })).toBe(3)
    expect(run('=avg(2, 4, 9)')).toBe(5)
    expect(run('=count(Reach, Cost, 5)', { c1: 3 })).toBe(2)
    // One argument that is not a bare name is one value.
    expect(run('=max(Reach + 1)', { c1: 3 }, { c1: [50] })).toBe(4)
  })

  it('round rounds a half away from zero, to no decimals unless told', () => {
    expect(run('=round(2.5)')).toBe(3)
    expect(run('=round(-2.5)')).toBe(-3)
    expect(run('=round(1.005, 2)')).toBe(1.01)
    expect(run('=round(1234.5, -2)')).toBe(1200)
    expect(run('=round(Reach / 3, 1)', { c1: 10 })).toBe(3.3)
    expect(roundTo(0.1 + 0.2, 2)).toBe(0.3)
    expect(roundTo(-0.001, 2)).toBe(0)
    expect(Object.is(roundTo(-0.001, 2), 0)).toBe(true)
    expect(roundTo(1e-9, 2)).toBe(0)
    expect(roundTo(1e21, 2)).toBe(1e21)
  })

  it('a formula that is round(…) asks for its own decimals; any other for none', () => {
    const decimals = (text: string) => {
      const node = parseFormula(text, COLUMNS)
      return isFormulaFault(node) ? 'fault' : formulaDecimals(node, scope({ c1: 3 }))
    }
    expect(decimals('=round(Reach / 7, 1)')).toBe(1)
    expect(decimals('=round(Reach / 7)')).toBe(0)
    expect(decimals('=round(Reach, 4)')).toBe(4)
    expect(decimals('=round(Reach, -2)')).toBe(0)
    expect(decimals('=round(Reach, Reach)')).toBe(3)
    expect(decimals('=round(Reach, 1) + 1')).toBeUndefined()
    expect(decimals('=Reach / 7')).toBeUndefined()
  })
})

describe('faults', () => {
  it('a division by zero', () => {
    expect(reason('=1 / 0')).toBe('Divides by zero')
    expect(reason('=Reach / (Cost - Cost)', { c1: 1, c2: 5 })).toBe('Divides by zero')
  })

  it('a fault in a cell it names is passed on', () => {
    expect(reason('=Reach + 1', { c1: { fault: 'Divides by zero' } })).toBe('Divides by zero')
    const rows = run('=sum(Reach)', {}, { c1: [1, { fault: 'Refers to itself' }] })
    expect(rows).toEqual({ fault: 'Refers to itself' })
    expect(reason('=max(1, Reach)', { c1: { fault: 'Divides by zero' } })).toBe('Divides by zero')
    expect(reason('=round(Reach)', { c1: { fault: 'Divides by zero' } })).toBe('Divides by zero')
  })

  it('a formula that does not read says why', () => {
    expect(reason('=')).toBe('Nothing to work out')
    expect(reason('=   ')).toBe('Nothing to work out')
    expect(reason('=(1 + 2')).toBe('Missing )')
    expect(reason('=max(1, 2')).toBe('Missing )')
    expect(reason('=1 +')).toBe('Ends too soon')
    expect(reason('=1 2')).toBe('Can’t read “2” there')
    expect(reason('=1 + )')).toBe('Can’t read “)” there')
    expect(reason('=* 2')).toBe('Can’t read “*” there')
    expect(reason('=1 = 1')).toBe('Can’t read “=”')
    expect(reason('=[Reach')).toBe('Missing ]')
    expect(reason('=1 . 2')).toBe('Can’t read “.”')
    expect(reason('=sum()')).toBe('sum needs a value')
    expect(reason('=round()')).toBe('round takes a value, then how many decimals')
    expect(reason('=round(1, 2, 3)')).toBe('round takes a value, then how many decimals')
    expect(reason('=sum')).toBeNull() // the column named sum, blank here
  })

  it('a number too large to be one', () => {
    expect(reason(`=${'9'.repeat(200)} * ${'9'.repeat(200)}`)).toBe('Too large to work out')
  })

  it('never throws, whatever is typed', () => {
    for (const text of ['=((((', '=))))', '=,', '=[', '=]', '=[]', '=sum(,)', '=1e5', '=\u0000', '=🙂 + 1', `=${'('.repeat(400)}1${')'.repeat(400)}`, '=-', '=1//2', '=max(,1)']) {
      expect(() => run(text)).not.toThrow()
    }
    expect(run(`=${'('.repeat(200)}1${')'.repeat(200)}`)).toBe(1)
  })
})

describe('the pieces of a formula', () => {
  it('each with its place in the text', () => {
    const tokens = tokenizeFormula('=sum(Cost per head) + [2nd pass] * 1.5 - Nope', COLUMNS)
    expect(tokens.map((t) => [t.kind, t.start, t.end])).toEqual([
      ['function', 1, 4],
      ['mark', 4, 5],
      ['column', 5, 18],
      ['mark', 18, 19],
      ['mark', 20, 21],
      ['column', 22, 32],
      ['mark', 33, 34],
      ['number', 35, 38],
      ['mark', 39, 40],
      ['unknown', 41, 45],
    ])
  })
})

describe('renaming a column', () => {
  const rename = (text: string, id: string, name: string) => formulaWithColumnRenamed(text, COLUMNS, id, name)

  it('rewrites each place that names it, leaving the rest as typed', () => {
    expect(rename('=(reach + Cost) /  Reach', 'c1', 'Audience')).toBe('=(Audience + Cost) /  Audience')
    expect(rename('=sum(Cost per head)', 'c3', 'Each')).toBe('=sum(Each)')
    expect(rename('=[Hours (est.)] * 2', 'c4', 'Hours')).toBe('=Hours * 2')
  })

  it('writes a name that clashes with the grammar in square brackets', () => {
    expect(rename('=Reach * 2', 'c1', 'Reach (k)')).toBe('=[Reach (k)] * 2')
    expect(rename('=Reach * 2', 'c1', '3rd')).toBe('=[3rd] * 2')
  })

  it('writes it in brackets when bare it would mean something else', () => {
    // `max` before a bracket is the function.
    expect(rename('=Reach(1)', 'c1', 'max')).toBe('=[max](1)')
  })

  it('leaves a formula that does not name it alone', () => {
    expect(rename('=Cost * 2', 'c1', 'Audience')).toBe('=Cost * 2')
    expect(rename('=Nope + 1', 'c1', 'Audience')).toBe('=Nope + 1')
  })
})

describe('formula suggestions and reference insertion', () => {
  it('formats column references bare when safe and bracketed when special characters or leading digits require it', () => {
    expect(formatColumnRef(COLUMNS[0]!, COLUMNS)).toBe('Reach')
    expect(formatColumnRef(COLUMNS[3]!, COLUMNS)).toBe('[Hours (est.)]')
    expect(formatColumnRef(COLUMNS[4]!, COLUMNS)).toBe('[2nd pass]')
  })

  it('suggests matching columns and supported functions while typing, excluding self when asked', () => {
    const partial = formulaSuggestions('=Co', 3, COLUMNS)
    expect(partial?.items.map((i) => i.insert)).toEqual(['Cost', 'Cost per head', 'count('])
    expect(partial?.exactColumn).toBe(false)

    const exact = formulaSuggestions('=Reach', 6, COLUMNS)
    expect(exact).toBeNull()

    const bracket = formulaSuggestions('=[Ho', 4, COLUMNS)
    expect(bracket?.items.map((i) => i.insert)).toEqual(['[Hours (est.)]'])

    const excluded = formulaSuggestions('=Re', 3, COLUMNS, { excludeColumnId: 'c1' })
    expect(excluded).toBeNull()

    const fnOnly = formulaSuggestions('=ro', 3, COLUMNS)
    expect(fnOnly?.items.map((i) => i.insert)).toEqual(['round('])
  })

  it('reads a name of several words as one name: whole, it is not offered again; part typed, all of it is replaced', () => {
    // The whole name, alone or after other pieces: nothing left to complete, so Enter and Tab are the editor's own.
    expect(formulaSuggestions('=Cost per head', 14, COLUMNS)).toBeNull()
    expect(formulaSuggestions('=Reach / cost PER head', 22, COLUMNS)).toBeNull()

    // Part of it: the one suggestion replaces every word typed of it, not the last word alone.
    const part = formulaSuggestions('=Cost per he', 12, COLUMNS)
    expect(part?.items.map((i) => i.insert)).toEqual(['Cost per head'])
    expect([part?.replaceStart, part?.replaceEnd, part?.exactColumn]).toEqual([1, 12, false])
    const after = formulaSuggestions('=Reach * (Cost p', 16, COLUMNS)
    expect(after?.items.map((i) => i.insert)).toEqual(['Cost per head'])
    expect(after?.replaceStart).toBe(10)

    // A whole name that begins another: both are offered and the fragment is the whole of what was typed.
    const both = formulaSuggestions('=Reach', 6, [...COLUMNS, { id: 'c8', name: 'Reach per day' }])
    expect([both?.exactColumn, both?.items.map((i) => i.insert)]).toEqual([true, ['Reach', 'Reach per day']])
    const longer = formulaSuggestions('=Reach per day', 14, [...COLUMNS, { id: 'c8', name: 'Reach per day' }])
    expect(longer).toBeNull()

    // Words that begin no column's name stay apart: only the last is completed.
    const apart = formulaSuggestions('=Reach Co', 9, COLUMNS)
    expect(apart?.replaceStart).toBe(7)
    // A space after a name offers nothing, and a word of a name that starts with a digit is still part of it.
    expect(formulaSuggestions('=Cost ', 6, COLUMNS)).toBeNull()
    expect(formulaSuggestions('=Stage 2', 8, [{ id: 's', name: 'Stage 2' }, { id: 't', name: 'Stage 20' }])?.exactColumn).toBe(true)
  })

  it('inserts an escaped column reference cleanly at the caret without merging tokens', () => {
    expect(insertFormulaRef('=', 1, 1, 'Reach')).toEqual({ value: '=Reach', caret: 6 })
    expect(insertFormulaRef('=Reach * ', 9, 9, '[Hours (est.)]')).toEqual({ value: '=Reach * [Hours (est.)]', caret: 23 })
    expect(insertFormulaRef('=sum()', 5, 5, 'Cost')).toEqual({ value: '=sum(Cost)', caret: 9 })
  })
})
