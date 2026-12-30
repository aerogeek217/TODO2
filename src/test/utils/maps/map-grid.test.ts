import { describe, it, expect } from 'vitest'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
import {
  addColumn,
  clampColumnWidth,
  columnFormulaReferences,
  columnWidthOf,
  dateColumnsOf,
  fixedColumnName,
  foundOptions,
  gridGroups,
  gridOwnerOf,
  moveColumn,
  optionIndex,
  removeColumn,
  renameColumn,
  renameColumnOption,
  setCell,
  setColumnFormula,
  setColumnOptions,
  setColumnWidth,
  setColumnsHidden,
  hiddenColumnRuns,
  shownColumnsOf,
  fieldColumnsOf,
  setFixedColumnName,
  setPartForm,
} from '../../../utils/maps/map-grid'
import { MAP_FORMULA_MAX, MAP_GRID_COL_WIDTH_MAX, MAP_GRID_COL_WIDTH_MIN, MAP_OPTION_LIMIT, MAP_OPTION_MAX } from '../../../models/maps/map-doc'
import { moveNode, setNodeRole } from '../../../utils/maps/map-edits'
import { rowDates, rowDay } from '../../../utils/maps/map-dates'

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

  it('a box first shown as a table leaves Start and End out unless something in it has a date or is a task', () => {
    const d = plan()
    // Nothing in Other has a date: no date columns, and the choice is stored.
    const bare = setPartForm(d, 'r', 'grid')
    expect(nodeOf(bare, 'r')).toMatchObject({ form: 'grid', hiddenColumns: ['start', 'end'] })
    expect(dateColumnsOf(nodeOf(bare, 'r') ?? {})).toEqual([])
    // A date anywhere under it, or a task, keeps both.
    const dated = doc([...d.nodes, { id: 'r1', parentId: 'r', order: 0, role: 'item', text: 'One' }, { id: 'r2', parentId: 'r1', order: 0, role: 'item', text: 'Two', start: '2027-01-18' }])
    expect(nodeOf(setPartForm(dated, 'r', 'grid'), 'r')?.hiddenColumns).toBeUndefined()
    const task = doc([...d.nodes, { id: 'r1', parentId: 'r', order: 0, role: 'item', text: 'One', taskId: 7 }])
    expect(nodeOf(setPartForm(task, 'r', 'grid'), 'r')?.hiddenColumns).toBeUndefined()
    // A choice already made is kept through List and Table, both drawn too.
    const shown = setColumnsHidden(bare, 'r', ['start', 'end'], false)
    expect(nodeOf(shown, 'r')?.hiddenColumns).toEqual([])
    const again = setPartForm(setPartForm(shown, 'r', 'list'), 'r', 'grid')
    expect(nodeOf(again, 'r')?.hiddenColumns).toEqual([])
  })

  it('hides and shows a date column: the items’ dates stay, and only a box takes it', () => {
    const d = doc([...plan().nodes, { id: 'x', parentId: 'p', order: 9, role: 'item', text: 'X', start: '2027-01-18', end: '2027-01-20' }])
    expect(dateColumnsOf(nodeOf(d, 'p') ?? {})).toEqual(['start', 'end'])
    const noEnd = setColumnsHidden(d, 'p', ['end'], true)
    expect(nodeOf(noEnd, 'p')?.hiddenColumns).toEqual(['end'])
    expect(dateColumnsOf(nodeOf(noEnd, 'p') ?? {})).toEqual(['start'])
    expect(nodeOf(noEnd, 'x')).toEqual(nodeOf(d, 'x'))
    const none = setColumnsHidden(noEnd, 'p', ['start'], true)
    expect(nodeOf(none, 'p')?.hiddenColumns).toEqual(['start', 'end'])
    expect(setColumnsHidden(none, 'p', ['start'], true)).toBe(none)
    expect(setColumnsHidden(d, 'p', ['start'], false)).toBe(d)
    expect(setColumnsHidden(d, 'a', ['start'], true)).toBe(d)
    // Made a note, the box loses the choice with its table.
    const bare = doc([{ ...(nodeOf(none, 'r') ?? plan().nodes[6]), hiddenColumns: ['start'], columnNames: { item: 'Name' } } as MapNode])
    const note = setNodeRole(bare, 'r', 'item')
    expect(nodeOf(note, 'r')?.hiddenColumns).toBeUndefined()
    expect(nodeOf(note, 'r')?.columnNames).toBeUndefined()
  })

  it('hides and shows added columns with Start and End in one step: cells kept, runs found where they were', () => {
    const d = doc([...plan().nodes.map((n) => (n.id === 'p' ? { ...n, columns: [{ id: 'c1', name: 'One' }, { id: 'c2', name: 'Two' }, { id: 'c3', name: 'Three' }] } : n))])
    expect(hiddenColumnRuns(nodeOf(d, 'p') ?? {})).toEqual([])
    const hid = setColumnsHidden(d, 'p', ['end', { columnId: 'c1' }, { columnId: 'c3' }], true)
    const p: MapNode | undefined = nodeOf(hid, 'p')
    expect(p?.hiddenColumns).toEqual(['end'])
    expect(p?.columns?.map((c) => c.hidden)).toEqual([true, undefined, true])
    expect(shownColumnsOf(p ?? {}).map((c) => c.id)).toEqual(['c2'])
    // End and One sit together before Two; Three after the last drawn column.
    expect(hiddenColumnRuns(p ?? {})).toEqual([
      { before: 'c2', keys: ['end', { columnId: 'c1' }] },
      { before: null, keys: [{ columnId: 'c3' }] },
    ])
    expect(setColumnsHidden(hid, 'p', ['end', { columnId: 'c1' }], true)).toBe(hid)
    const back = setColumnsHidden(hid, 'p', ['end', { columnId: 'c1' }, { columnId: 'c3' }], false)
    expect(nodeOf(back, 'p')?.hiddenColumns).toEqual([])
    expect(nodeOf(back, 'p')?.columns).toEqual(nodeOf(d, 'p')?.columns)
  })

  it('moves a drawn column past the hidden ones beside it', () => {
    const d = doc([...plan().nodes.map((n) => (n.id === 'p' ? { ...n, columns: [{ id: 'a', name: 'A' }, { id: 'h', name: 'H', hidden: true as const }, { id: 'b', name: 'B' }] } : n))])
    expect(nodeOf(moveColumn(d, 'p', 'a', 1), 'p')?.columns?.map((c) => c.id)).toEqual(['h', 'b', 'a'])
    expect(nodeOf(moveColumn(d, 'p', 'b', -1), 'p')?.columns?.map((c) => c.id)).toEqual(['b', 'a', 'h'])
    expect(moveColumn(d, 'p', 'a', -1)).toBe(d)
  })

  it('shows Status and Type as columns once asked, Status first, and hides them again; a table starts with neither', () => {
    const d = plan()
    const part = (m: MapDoc) => nodeOf(m, 'p') ?? {}
    expect(fieldColumnsOf(part(d))).toEqual([])
    const type = setColumnsHidden(d, 'p', ['type'], false)
    const both = setColumnsHidden(type, 'p', ['status'], false)
    expect(fieldColumnsOf(part(both))).toEqual(['status', 'type'])
    expect(setColumnsHidden(both, 'p', ['status'], false)).toBe(both)
    const none = setColumnsHidden(both, 'p', ['status', 'type'], true)
    expect(part(none)).toEqual(part(d))
    expect(hiddenColumnRuns(part(d))).toEqual(hiddenColumnRuns(part(both)))
    expect(nodeOf(setNodeRole(both, 'p', 'item'), 'p')?.fieldColumns).toBeUndefined()
  })

  it('names Item, Start and End for one table: trimmed and cut; blank or the usual name takes it off', () => {
    const d = plan()
    expect(fixedColumnName(nodeOf(d, 'p'), 'item')).toBe('Item')
    expect(fixedColumnName(undefined, 'end')).toBe('End')
    const named = setFixedColumnName(setFixedColumnName(d, 'p', 'item', '  Stall '), 'p', 'end', 'Closes')
    expect(nodeOf(named, 'p')?.columnNames).toEqual({ item: 'Stall', end: 'Closes' })
    expect(fixedColumnName(nodeOf(named, 'p'), 'item')).toBe('Stall')
    expect(fixedColumnName(nodeOf(named, 'p'), 'start')).toBe('Start')
    expect(setFixedColumnName(named, 'p', 'item', 'Stall')).toBe(named)
    expect(nodeOf(setFixedColumnName(named, 'p', 'item', 'x'.repeat(300)), 'p')?.columnNames?.item).toHaveLength(100)
    const back = setFixedColumnName(setFixedColumnName(named, 'p', 'item', '   '), 'p', 'end', 'End')
    expect(nodeOf(back, 'p')?.columnNames).toBeUndefined()
    expect(setFixedColumnName(d, 'a', 'item', 'Name')).toBe(d)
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
    const d = setColumnWidth(setColumnWidth(plan(), 'p', 'item', 240), 'p', { columnId: 'c1' }, 160)
    const out = setNodeRole(d, 'p', 'item')
    expect(nodeOf(out, 'p')).toMatchObject({ role: 'item' })
    expect(nodeOf(out, 'p')?.form).toBeUndefined()
    expect(nodeOf(out, 'p')?.columns).toBeUndefined()
    expect(nodeOf(out, 'p')?.columnWidths).toBeUndefined()
    expect(nodeOf(out, 'a')?.cells).toBeUndefined()
    expect(nodeOf(out, 'q1')?.cells).toBeUndefined()
  })

  it('persists column widths for fixed and added columns, clamps bounds, and preserves across reorder, rename and List/Table', () => {
    let d = plan()
    expect(clampColumnWidth('item', 20)).toBe(MAP_GRID_COL_WIDTH_MIN.item)
    expect(clampColumnWidth('start', 10)).toBe(MAP_GRID_COL_WIDTH_MIN.start)
    expect(clampColumnWidth({ columnId: 'c1' }, 9999)).toBe(MAP_GRID_COL_WIDTH_MAX)

    d = setColumnWidth(d, 'p', 'item', 280.4)
    d = setColumnWidth(d, 'p', 'start', 96)
    d = setColumnWidth(d, 'p', { columnId: 'c1' }, 150)
    expect(columnWidthOf(nodeOf(d, 'p')!, 'item')).toBe(280)
    expect(columnWidthOf(nodeOf(d, 'p')!, 'start')).toBe(96)
    expect(columnWidthOf(nodeOf(d, 'p')!, { columnId: 'c1' })).toBe(150)
    expect(setColumnWidth(d, 'p', 'item', 280)).toBe(d)
    expect(setColumnWidth(d, 'p', { columnId: 'c1' }, 150)).toBe(d)

    // Survives reorder, rename, and Table -> List -> Table.
    const moved = moveColumn(d, 'p', 'c1', 1)
    expect(columnWidthOf(nodeOf(moved, 'p')!, { columnId: 'c1' })).toBe(150)
    const renamed = renameColumn(moved, 'p', 'c1', 'Lead')
    expect(columnWidthOf(nodeOf(renamed, 'p')!, { columnId: 'c1' })).toBe(150)
    const asList = setPartForm(renamed, 'p', 'list')
    expect(nodeOf(asList, 'p')?.columnWidths).toEqual({ item: 280, start: 96 })
    const back = setPartForm(asList, 'p', 'grid')
    expect(columnWidthOf(nodeOf(back, 'p')!, 'item')).toBe(280)
    expect(columnWidthOf(nodeOf(back, 'p')!, { columnId: 'c1' })).toBe(150)

    // Resetting clears the width cleanly.
    const resetItem = setColumnWidth(back, 'p', 'item', null)
    expect(nodeOf(resetItem, 'p')?.columnWidths).toEqual({ start: 96 })
    const resetAll = setColumnWidth(setColumnWidth(resetItem, 'p', 'start', null), 'p', { columnId: 'c1' }, null)
    expect(nodeOf(resetAll, 'p')?.columnWidths).toBeUndefined()
    expect(columnWidthOf(nodeOf(resetAll, 'p')!, { columnId: 'c1' })).toBeUndefined()
    expect(setColumnWidth(resetAll, 'p', 'item', null)).toBe(resetAll)
    // Non-parts ignore column widths.
    expect(setColumnWidth(d, 'a', 'item', 200)).toBe(d)
  })

  it('finds affected formulas via parsed column references without false warnings on similar names', () => {
    const d = doc([
      {
        id: 'p', parentId: null, order: 0, role: 'part', text: 'Scores', at: { x: 0, y: 0 }, form: 'grid',
        columns: [
          { id: 'c1', name: 'Rate' },
          { id: 'c2', name: 'Rating' },
          { id: 'c3', name: 'Weighted', formula: '=Rating * 2' },
          { id: 'c4', name: 'Pay', formula: '=Rate * 10' },
        ],
      },
      { id: 'r1', parentId: 'p', order: 0, role: 'item', text: 'Row 1', cells: { c1: '5', c2: '4', c3: '=Rate + Rating', c4: 'Rate text' } },
    ])
    // Removing Rate affects column Pay and Row 1 · Weighted, NOT column Weighted (=Rating * 2) or plain text "Rate text".
    const rateRefs = columnFormulaReferences(d, 'p', 'c1')
    expect(rateRefs).toEqual([
      { kind: 'column', location: 'Column “Pay”', formula: '=Rate * 10' },
      { kind: 'cell', location: 'Row 1 · Weighted', formula: '=Rate + Rating' },
    ])
    // Removing Rating affects column Weighted and Row 1 · Weighted, NOT column Pay (=Rate * 10).
    const ratingRefs = columnFormulaReferences(d, 'p', 'c2')
    expect(ratingRefs).toEqual([
      { kind: 'column', location: 'Column “Weighted”', formula: '=Rating * 2' },
      { kind: 'cell', location: 'Row 1 · Weighted', formula: '=Rate + Rating' },
    ])
  })
})

describe('two columns of one table never share a name', () => {
  const names = (d: MapDoc) => nodeOf(d, 'p')?.columns?.map((c) => c.name)
  const table = doc([
    { id: 'p', parentId: null, order: 0, role: 'part', text: 'P', at: { x: 0, y: 0 }, form: 'grid', columns: [{ id: 'c1', name: 'Cost' }, { id: 'c2', name: 'Share', formula: '=Cost * 2' }] },
  ])

  it('a taken name is numbered, whatever its case, for a rename and for a new column', () => {
    const renamed = renameColumn(table, 'p', 'c2', 'cost')
    expect(names(renamed)).toEqual(['Cost', 'cost 2'])
    // The formula still reads the first.
    expect(nodeOf(renamed, 'p')?.columns?.[1]?.formula).toBe('=Cost * 2')
    expect(names(addColumn(table, 'p', 'Cost').doc)).toEqual(['Cost', 'Share', 'Cost 2'])
    expect(names(addColumn(addColumn(table, 'p').doc, 'p').doc)).toEqual(['Cost', 'Share', 'Column', 'Column 2'])
    expect(names(renameColumn(table, 'p', 'c1', 'COST'))).toEqual(['COST', 'Share'])
  })

  it('Item, Start and End count while they are drawn, and are held to it too', () => {
    expect(names(renameColumn(table, 'p', 'c1', 'Item'))).toEqual(['Item 2', 'Share'])
    expect(nodeOf(setFixedColumnName(table, 'p', 'item', 'Cost'), 'p')?.columnNames).toEqual({ item: 'Cost 2' })
    expect(names(renameColumn(setColumnsHidden(table, 'p', ['start', 'end'], true), 'p', 'c1', 'Start'))).toEqual(['Start', 'Share'])
  })

  it('the longest name still fits', () => {
    const long = 'x'.repeat(100)
    const out = names(addColumn(renameColumn(table, 'p', 'c1', long), 'p', long).doc)
    expect(out?.[2]).toBe(`${'x'.repeat(98)} 2`)
  })
})

describe('a day in the user’s row-date words', () => {
  it('relative: today, a weekday this week, else MM/DD; numeric: MM/DD; another year’s with its year', () => {
    const today = new Date(2026, 11, 8)
    expect(rowDay('2026-12-08', today, 'relative')).toBe('Today')
    expect(rowDay('2026-12-29', today, 'relative')).toBe('12/29')
    expect(rowDay('2026-12-09', today, 'numeric')).toBe('12/09')
    expect(rowDay('2028-03-01', today, 'numeric')).toBe('03/01/2028')
    expect(rowDay('2024-06-10', today, 'relative')).toBe('06/10/2024')
    expect(rowDates({ start: '2026-12-20', end: '2027-01-05' }, today, 'relative')).toBe('12/20 – 01/05/2027')
    expect(rowDay('2027-01-02', new Date(2026, 11, 30), 'relative')).toBe(new Date(2027, 0, 2).toLocaleDateString(undefined, { weekday: 'short' }))
  })
})

describe('a column’s options', () => {
  /** A table of crates with a Shelf column, two boxes inside it. */
  const crates = (): MapDoc => doc([
    { id: 'p', parentId: null, order: 0, role: 'part', text: 'Crates', at: { x: 0, y: 0 }, form: 'grid', columns: [{ id: 'c1', name: 'Shelf' }, { id: 'c2', name: 'Weight' }] },
    { id: 'h', parentId: 'p', order: 0, role: 'part', text: 'Cold', cells: { c1: 'floor' } },
    { id: 'a', parentId: 'h', order: 0, role: 'item', text: 'Pears', cells: { c1: ' Top ', c2: '12' } },
    { id: 'b', parentId: 'h', order: 1, role: 'item', text: 'Plums', cells: { c1: 'Floor', c2: '=1 + 1' } },
    { id: 'c', parentId: 'p', order: 1, role: 'item', text: 'Jars', cells: { c1: 'top' } },
    { id: 'c1x', parentId: 'c', order: 0, role: 'item', text: 'Lids', cells: { c1: 'Middle' } },
    { id: 'd', parentId: 'p', order: 2, role: 'item', text: 'Tins', cells: { c1: '=Weight', c2: 'x'.repeat(MAP_OPTION_MAX + 1) } },
    { id: 'z', parentId: null, order: 1, role: 'item', text: 'Loose', at: { x: 400, y: 0 }, cells: { c1: 'Elsewhere' } },
  ])

  it('finds the texts a column holds, each once without regard to case, in the order its rows are read', () => {
    // The heading row's first, then the rows under it; a formula is no text, nor is a row outside the table.
    expect(foundOptions(crates(), 'p', 'c1')).toEqual(['floor', 'Top', 'Middle'])
    // A number is text here; a formula and a text longer than an option are left out.
    expect(foundOptions(crates(), 'p', 'c2')).toEqual(['12'])
    expect(foundOptions(crates(), 'p', 'c9')).toEqual([])
    expect(foundOptions(crates(), 'nobody', 'c1')).toEqual([])
  })

  it('finds at most as many as a column can have', () => {
    const many = doc([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'P', at: { x: 0, y: 0 }, form: 'grid', columns: [{ id: 'c1', name: 'Bay' }] },
      ...Array.from({ length: MAP_OPTION_LIMIT + 5 }, (_, i): MapNode => ({ id: `i${i}`, parentId: 'p', order: i, role: 'item', text: `I${i}`, cells: { c1: `Bay ${i}` } })),
    ])
    expect(foundOptions(many, 'p', 'c1')).toHaveLength(MAP_OPTION_LIMIT)
  })

  it('says where a text is among them, without regard to case or the space around it', () => {
    const column = { options: ['Top', 'Middle', 'Floor'] }
    expect(optionIndex(column, 'Top')).toBe(0)
    expect(optionIndex(column, ' floor ')).toBe(2)
    expect(optionIndex(column, 'MIDDLE')).toBe(1)
    expect(optionIndex(column, 'Attic')).toBe(-1)
    expect(optionIndex(column, '')).toBe(-1)
    expect(optionIndex({}, 'Top')).toBe(-1)
  })

  it('sets them trimmed, each once, in the order given, and takes them off', () => {
    const d = crates()
    const set = setColumnOptions(d, 'p', 'c1', [' Top ', 'Middle', 'top', '', 'x'.repeat(MAP_OPTION_MAX + 20), 'Floor'])
    expect(nodeOf(set, 'p')?.columns?.[0]).toEqual({ id: 'c1', name: 'Shelf', options: ['Top', 'Middle', 'x'.repeat(MAP_OPTION_MAX), 'Floor'] })
    // The cells stay as they were, the one that is no option too.
    expect(set.nodes.slice(1)).toEqual(d.nodes.slice(1))
    expect(setColumnOptions(set, 'p', 'c1', ['Top', 'Middle', 'x'.repeat(MAP_OPTION_MAX), 'Floor'])).toBe(set)
    const moved = setColumnOptions(set, 'p', 'c1', ['Floor', 'Top', 'Middle'])
    expect(nodeOf(moved, 'p')?.columns?.[0]?.options).toEqual(['Floor', 'Top', 'Middle'])
    for (const none of [null, [], ['  ']]) expect(nodeOf(setColumnOptions(set, 'p', 'c1', none), 'p')?.columns).toEqual(nodeOf(d, 'p')?.columns)
    expect(setColumnOptions(d, 'p', 'c1', null)).toBe(d)
    expect(nodeOf(setColumnOptions(d, 'p', 'c1', Array.from({ length: MAP_OPTION_LIMIT + 3 }, (_, i) => `Bay ${i}`)), 'p')?.columns?.[0]?.options).toHaveLength(MAP_OPTION_LIMIT)
    // Not on a column or a part that is not there, nor on an item.
    expect(setColumnOptions(d, 'p', 'c9', ['Top'])).toBe(d)
    expect(setColumnOptions(d, 'nobody', 'c1', ['Top'])).toBe(d)
    expect(setColumnOptions(d, 'a', 'c1', ['Top'])).toBe(d)
  })

  it('a column has a formula or options, never both', () => {
    const withFormula = setColumnFormula(crates(), 'p', 'c2', '=1 + 1')
    expect(setColumnOptions(withFormula, 'p', 'c2', ['Light', 'Heavy'])).toBe(withFormula)
    const withOptions = setColumnOptions(crates(), 'p', 'c1', ['Top', 'Floor'])
    expect(setColumnFormula(withOptions, 'p', 'c1', '=Weight')).toBe(withOptions)
    // Taking a formula off is always allowed.
    expect(setColumnFormula(withOptions, 'p', 'c1', null)).toBe(withOptions)
  })

  it('renaming one rewrites the cells that hold it and the color rules on it, in the same edit', () => {
    let d = setColumnOptions(crates(), 'p', 'c1', ['Top', 'Middle', 'Floor'])
    d = {
      ...d,
      nodes: d.nodes.map((n) => (n.id !== 'p' ? n : {
        ...n,
        columns: n.columns?.map((c) => (c.id !== 'c1' ? c : {
          ...c,
          colors: { kind: 'rules' as const, rules: [{ test: 'is' as const, value: 'top', color: '#4fb286' }, { test: 'under' as const, value: 'Floor', color: '#e07a9a' }] },
        })),
      })),
    }
    const out = renameColumnOption(d, 'p', 'c1', 'top', ' Upper ')
    expect(nodeOf(out, 'p')?.columns?.[0]).toEqual({
      id: 'c1',
      name: 'Shelf',
      options: ['Upper', 'Middle', 'Floor'],
      colors: { kind: 'rules', rules: [{ test: 'is', value: 'Upper', color: '#4fb286' }, { test: 'under', value: 'Floor', color: '#e07a9a' }] },
    })
    expect(nodeOf(out, 'a')?.cells).toEqual({ c1: 'Upper', c2: '12' })
    expect(nodeOf(out, 'c')?.cells).toEqual({ c1: 'Upper' })
    // The others stay: another option's cells, a formula, a row outside the table that holds something else.
    for (const id of ['h', 'b', 'c1x', 'd', 'z']) expect(nodeOf(out, id), id).toBe(nodeOf(d, id))
    // A change of case alone is a rename too, and puts the cells in the new case.
    const cased = renameColumnOption(d, 'p', 'c1', 'Floor', 'FLOOR')
    expect(nodeOf(cased, 'p')?.columns?.[0]?.options).toEqual(['Top', 'Middle', 'FLOOR'])
    expect(nodeOf(cased, 'h')?.cells).toEqual({ c1: 'FLOOR' })
    expect(nodeOf(cased, 'b')?.cells).toEqual({ c1: 'FLOOR', c2: '=1 + 1' })
  })

  it('a rename that is none changes nothing', () => {
    const d = setColumnOptions(crates(), 'p', 'c1', ['Top', 'Middle', 'Floor'])
    // Blank, the same name, another option's name, an option or a column that is not there.
    expect(renameColumnOption(d, 'p', 'c1', 'Top', '  ')).toBe(d)
    expect(renameColumnOption(d, 'p', 'c1', 'Top', 'Top')).toBe(d)
    expect(renameColumnOption(d, 'p', 'c1', 'Top', 'floor')).toBe(d)
    expect(renameColumnOption(d, 'p', 'c1', 'Attic', 'Loft')).toBe(d)
    expect(renameColumnOption(d, 'p', 'c9', 'Top', 'Loft')).toBe(d)
    expect(renameColumnOption(d, 'nobody', 'c1', 'Top', 'Loft')).toBe(d)
  })

  it('a rename with a list sets the options to it in the same edit', () => {
    const d = crates()
    const out = renameColumnOption(d, 'p', 'c1', 'floor', 'Ground', ['floor', 'Top', 'Middle'])
    expect(nodeOf(out, 'p')?.columns?.[0]?.options).toEqual(['Ground', 'Top', 'Middle'])
    expect(nodeOf(out, 'h')?.cells).toEqual({ c1: 'Ground' })
    expect(nodeOf(out, 'b')?.cells).toEqual({ c1: 'Ground', c2: '=1 + 1' })
    // Refused, nothing is set either.
    expect(renameColumnOption(d, 'p', 'c1', 'floor', 'top', ['floor', 'Top', 'Middle'])).toBe(d)
  })
})
