import { describe, it, expect } from 'vitest'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
import {
  addColumn,
  gridGroups,
  gridOwnerOf,
  moveColumn,
  removeColumn,
  renameColumn,
  setCell,
  setColumnFormula,
  setPartForm,
} from '../../../utils/maps/map-grid'
import { MAP_FORMULA_MAX } from '../../../models/maps/map-doc'
import { moveNode, setNodeRole } from '../../../utils/maps/map-edits'
import { rowDay } from '../../../utils/maps/map-dates'

/** A part shown as a grid, pure: what is drawn as one, its rows, and its edits. */

function doc(nodes: MapNode[]): MapDoc {
  return { name: 'M', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: new Date(0), modifiedAt: new Date(0) }
}

const plan = (): MapDoc => doc([
  { id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 }, form: 'grid', steps: true, columns: [{ id: 'c1', name: 'Owner' }, { id: 'c2', name: 'Cost' }] },
  { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'A', cells: { c1: 'Me', c2: '2 days' } },
  { id: 'a1', parentId: 'a', order: 0, role: 'item', text: 'A one' },
  { id: 'q', parentId: 'p', order: 1, role: 'part', text: 'Inner', form: 'grid' },
  { id: 'q1', parentId: 'q', order: 0, role: 'item', text: 'Q one', cells: { c1: 'You' } },
  { id: 'b', parentId: 'p', order: 2, role: 'item', text: 'B' },
  { id: 'r', parentId: null, order: 1, role: 'part', text: 'Other', at: { x: 500, y: 0 } },
])

function kidsOf(d: MapDoc): Map<string | null, MapNode[]> {
  const out = new Map<string | null, MapNode[]>()
  for (const n of d.nodes) out.set(n.parentId, [...(out.get(n.parentId) ?? []), n])
  for (const list of out.values()) list.sort((x, y) => x.order - y.order)
  return out
}

const nodeOf = (d: MapDoc, id: string) => d.nodes.find((n) => n.id === id)

describe('which parts are drawn as a grid', () => {
  it('a part shown as one, inside no grid; inside a grid a part is a heading row', () => {
    const d = plan()
    expect(gridOwnerOf(d, 'a1')).toBe('p')
    expect(gridOwnerOf(d, 'q1')).toBe('p')
    expect(gridOwnerOf(d, 'p')).toBeNull()
    expect(gridOwnerOf(d, 'r')).toBeNull()
  })
})

describe('the rows of a grid', () => {
  it('one group per child, items inside items indented, a part a heading row, numbered as steps', () => {
    const d = plan()
    const groups = gridGroups(kidsOf(d), nodeOf(d, 'p')!)
    expect(groups.map((g) => g.child.id)).toEqual(['a', 'q', 'b'])
    expect(groups.flatMap((g) => g.rows.map((r) => [r.node.id, r.depth, r.heading, r.step ?? null]))).toEqual([
      ['a', 0, false, 1],
      ['a1', 1, false, null],
      ['q', 0, true, 2],
      ['q1', 1, false, null],
      ['b', 0, false, 3],
    ])
  })

  it('a collapsed node hides what is under it', () => {
    const d = plan()
    const folded = { ...d, nodes: d.nodes.map((n) => (n.id === 'a' ? { ...n, folded: true as const } : n)) }
    const rows = gridGroups(kidsOf(folded), nodeOf(folded, 'p')!).flatMap((g) => g.rows)
    expect(rows.map((r) => r.node.id)).toEqual(['a', 'q', 'q1', 'b'])
    expect(rows[0]?.hasChildren).toBe(true)
  })
})

describe('the grid’s edits', () => {
  it('Show as: grid and back to a list keeps the columns and cells; only a part takes it', () => {
    const d = plan()
    const list = setPartForm(d, 'p', 'list')
    expect(nodeOf(list, 'p')?.form).toBeUndefined()
    expect(nodeOf(list, 'p')?.columns).toEqual(nodeOf(d, 'p')?.columns)
    expect(nodeOf(list, 'a')?.cells).toEqual({ c1: 'Me', c2: '2 days' })
    expect(nodeOf(setPartForm(list, 'p', 'grid'), 'p')?.form).toBe('grid')
    expect(setPartForm(d, 'p', 'grid')).toBe(d)
    expect(setPartForm(d, 'a', 'grid')).toBe(d)
  })

  it('adds a column named Column with an id no column of the map has', () => {
    const out = addColumn(plan(), 'r')
    expect(out.id).toBe('c3')
    expect(nodeOf(out.doc, 'r')?.columns).toEqual([{ id: 'c3', name: 'Column' }])
    expect(addColumn(plan(), 'a').id).toBeNull()
  })

  it('renames a column (blank: Column), moves it, and stays put at an end', () => {
    const d = plan()
    expect(nodeOf(renameColumn(d, 'p', 'c1', '  Lead '), 'p')?.columns?.[0]).toEqual({ id: 'c1', name: 'Lead' })
    expect(nodeOf(renameColumn(d, 'p', 'c1', ''), 'p')?.columns?.[0]?.name).toBe('Column')
    expect(renameColumn(d, 'p', 'c1', 'Owner')).toBe(d)
    expect(nodeOf(moveColumn(d, 'p', 'c1', 1), 'p')?.columns?.map((c) => c.id)).toEqual(['c2', 'c1'])
    expect(moveColumn(d, 'p', 'c1', -1)).toBe(d)
    expect(moveColumn(d, 'p', 'c2', 1)).toBe(d)
  })

  it('removing a column removes its cells in the same edit, wherever its items are', () => {
    const moved = moveNode(plan(), 'a', { parentId: 'r' })
    const out = removeColumn(moved, 'p', 'c1')
    expect(nodeOf(out, 'p')?.columns).toEqual([{ id: 'c2', name: 'Cost' }])
    expect(nodeOf(out, 'a')?.cells).toEqual({ c2: '2 days' })
    expect(nodeOf(out, 'q1')?.cells).toBeUndefined()
    expect(removeColumn(out, 'p', 'c1')).toBe(out)
  })

  it('a cell travels with its item to another part', () => {
    const moved = moveNode(plan(), 'a', { parentId: 'r' })
    expect(nodeOf(moved, 'a')?.cells).toEqual({ c1: 'Me', c2: '2 days' })
  })

  it('sets a cell; blank clears it; a timeline has none', () => {
    const d = plan()
    expect(nodeOf(setCell(d, 'b', 'c1', 'Them'), 'b')?.cells).toEqual({ c1: 'Them' })
    expect(nodeOf(setCell(d, 'a', 'c1', '  '), 'a')?.cells).toEqual({ c2: '2 days' })
    expect(nodeOf(setCell(setCell(d, 'a', 'c1', ''), 'a', 'c2', ''), 'a')?.cells).toBeUndefined()
    expect(setCell(d, 'a', 'c1', 'Me')).toBe(d)
    const t = doc([{ id: 't', parentId: null, order: 0, role: 'timeline', text: 'T', at: { x: 0, y: 0 } }])
    expect(setCell(t, 't', 'c1', 'x')).toBe(t)
  })

  it('a part inside the grid has cells too (its heading row)', () => {
    const d = plan()
    const out = setCell(d, 'q', 'c2', '=sum(Cost)')
    expect(nodeOf(out, 'q')?.cells).toEqual({ c2: '=sum(Cost)' })
    expect(nodeOf(setCell(out, 'q', 'c2', ''), 'q')?.cells).toBeUndefined()
  })

  it('sets a column’s formula with its =, takes it off when blank, and leaves the other columns', () => {
    const d = plan()
    const set = setColumnFormula(d, 'p', 'c2', ' Owner * 2 ')
    expect(nodeOf(set, 'p')?.columns).toEqual([{ id: 'c1', name: 'Owner' }, { id: 'c2', name: 'Cost', formula: '=Owner * 2' }])
    expect(setColumnFormula(set, 'p', 'c2', '=Owner * 2')).toBe(set)
    for (const blank of [null, '', '  ', ' = ']) {
      expect(nodeOf(setColumnFormula(set, 'p', 'c2', blank), 'p')?.columns).toEqual(nodeOf(d, 'p')?.columns)
    }
    expect(setColumnFormula(d, 'p', 'c2', null)).toBe(d)
    // Not past its limit, not on a column or a part that is not there, not on an item.
    expect(setColumnFormula(d, 'p', 'c2', `=${'1'.repeat(MAP_FORMULA_MAX)}`)).toBe(d)
    expect(setColumnFormula(d, 'p', 'c9', '=1')).toBe(d)
    expect(setColumnFormula(d, 'nobody', 'c1', '=1')).toBe(d)
    expect(setColumnFormula(d, 'a', 'c1', '=1')).toBe(d)
  })

  it('renaming a column rewrites the formulas that name it, in its columns and its cells, in the same edit', () => {
    let d = setColumnFormula(plan(), 'p', 'c2', '=owner * 2')
    d = setCell(d, 'q', 'c2', '=sum(Owner) + max(Cost)')
    d = setCell(d, 'b', 'c1', '=Cost / 2')
    d = setCell(d, 'a', 'c2', 'Owner')
    const out = renameColumn(d, 'p', 'c1', 'Lead (first)')
    expect(nodeOf(out, 'p')?.columns).toEqual([{ id: 'c1', name: 'Lead (first)' }, { id: 'c2', name: 'Cost', formula: '=[Lead (first)] * 2' }])
    expect(nodeOf(out, 'q')?.cells).toEqual({ c2: '=sum([Lead (first)]) + max(Cost)' })
    // A formula that does not name it, and text that is no formula, stay as typed.
    expect(nodeOf(out, 'b')).toBe(nodeOf(d, 'b'))
    expect(nodeOf(out, 'a')?.cells).toEqual({ c1: 'Me', c2: 'Owner' })
    // The renamed column's own formula stays its own.
    const own = renameColumn(d, 'p', 'c2', 'Price')
    expect(nodeOf(own, 'p')?.columns?.[1]).toEqual({ id: 'c2', name: 'Price', formula: '=owner * 2' })
    expect(nodeOf(own, 'q')?.cells).toEqual({ c2: '=sum(Owner) + max(Price)' })
    expect(nodeOf(own, 'b')?.cells).toEqual({ c1: '=Price / 2' })
  })

  it('a formula a rename would grow past its limit is left as it was', () => {
    const long = `=Owner${' + 1'.repeat((MAP_FORMULA_MAX - 6) / 4)}`
    const d = setColumnFormula(plan(), 'p', 'c2', long)
    expect(nodeOf(d, 'p')?.columns?.[1]?.formula).toBe(long)
    const out = renameColumn(d, 'p', 'c1', 'A much longer name')
    expect(nodeOf(out, 'p')?.columns).toEqual([{ id: 'c1', name: 'A much longer name' }, { id: 'c2', name: 'Cost', formula: long }])
  })

  it('moving a column takes its formula with it, and removing it takes the formula too', () => {
    const d = setColumnFormula(plan(), 'p', 'c1', '=Cost + 1')
    expect(nodeOf(moveColumn(d, 'p', 'c1', 1), 'p')?.columns).toEqual([{ id: 'c2', name: 'Cost' }, { id: 'c1', name: 'Owner', formula: '=Cost + 1' }])
    expect(nodeOf(removeColumn(d, 'p', 'c1'), 'p')?.columns).toEqual([{ id: 'c2', name: 'Cost' }])
  })

  it('a part made an item loses its grid, its columns and their cells', () => {
    const d = plan()
    const out = setNodeRole(d, 'p', 'item')
    expect(nodeOf(out, 'p')).toMatchObject({ role: 'item' })
    expect(nodeOf(out, 'p')?.form).toBeUndefined()
    expect(nodeOf(out, 'p')?.columns).toBeUndefined()
    expect(nodeOf(out, 'a')?.cells).toBeUndefined()
    expect(nodeOf(out, 'q1')?.cells).toBeUndefined()
  })
})

describe('a day in the user’s row-date words', () => {
  it('relative: today, a weekday this week, else MM/DD; numeric: MM/DD', () => {
    const today = new Date(2026, 11, 8)
    expect(rowDay('2026-12-08', today, 'relative')).toBe('Today')
    expect(rowDay('2026-12-29', today, 'relative')).toBe('12/29')
    expect(rowDay('2026-12-09', today, 'numeric')).toBe('12/09')
    expect(rowDay('2028-03-01', today, 'numeric')).toBe('03/01')
  })
})
