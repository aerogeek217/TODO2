import { describe, expect, it } from 'vitest'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
import { canvasKey } from '../../../utils/maps/canvas-keys'
import {
  addColumnFromTemplate,
  applyColumnTemplate,
  columnTemplateFault,
  duplicateColumn,
  duplicateSelection,
  extractColumnTemplate,
} from '../../../utils/maps/map-duplicate'
import { setColumnColors } from '../../../utils/maps/map-colors'
import { setColumnFormula, setColumnOptions } from '../../../utils/maps/map-grid'

const T0 = new Date('2026-12-01T09:00:00.000Z')

function sampleDoc(): MapDoc {
  const nodes: MapNode[] = [
    {
      id: 'T1', parentId: null, order: 0, role: 'part', text: 'Options', at: { x: 40, y: 40 }, width: 420, form: 'grid',
      columnWidths: { item: 210, start: 84 },
      columns: [
        { id: 'c1', name: 'Effort', width: 96 },
        { id: 'c2', name: 'Impact', width: 104 },
        { id: 'c3', name: 'Score', formula: '=Impact - Effort', colors: { kind: 'rules', rules: [{ test: 'atLeast', value: '2', color: '#4fb286' }] }, width: 112 },
        { id: 'c4', name: 'Stage', options: ['Queued', 'Active', 'Done'] },
      ],
    },
    { id: 'r1', parentId: 'T1', order: 0, role: 'item', text: 'Alpha', taskId: 42, cells: { c1: '2', c2: '5', c4: 'Active' }, start: '2026-12-10' },
    { id: 'r2', parentId: 'T1', order: 1, role: 'item', text: 'Beta', cells: { c1: '4', c2: '3', c4: 'Queued' } },
    {
      id: 'C1', parentId: null, order: 1, role: 'chart', text: 'Matrix', at: { x: 520, y: 40 }, reads: 'T1',
      chart: { x: 'c1', y: 'c2', colorBy: 'c3', bands: { x: 5, y: 5 }, shadeBy: 'c3', xAxis: { min: 1, max: 5, reverse: true } },
    },
    {
      id: 'B1', parentId: null, order: 2, role: 'board', text: 'Stage board', at: { x: 520, y: 460 }, reads: 'T1',
      board: { lanes: 'c4', unassigned: true, total: { columnId: 'c2', fn: 'sum' } },
    },
    {
      id: 'TL1', parentId: null, order: 3, role: 'timeline', text: 'Schedule', at: { x: 40, y: 460 },
      shows: { parts: ['T1'], loose: false },
    },
    { id: 'N1', parentId: null, order: 4, role: 'item', text: 'Side note', at: { x: 1000, y: 40 }, width: 220, taskId: 99 },
  ]
  return {
    name: 'Plan',
    sortOrder: 0,
    view: 'canvas',
    nodes,
    links: [
      { id: 'l1', from: 'r1', to: 'r2', label: 'before', arrow: true },
      { id: 'l2', from: 'r1', to: 'N1', label: 'external' },
    ],
    createdAt: T0,
    modifiedAt: T0,
  }
}

describe('duplicateSelection', () => {
  it('keeps a status: a box’s, a note’s and an item’s; and the status and type columns of a table', () => {
    const base = sampleDoc()
    const status: Record<string, number> = { T1: 3, r2: 4, N2: 5 }
    const doc: MapDoc = { ...base, nodes: [...base.nodes, { id: 'N2', parentId: null, order: 5, role: 'item' as const, text: 'Loose', at: { x: 1000, y: 300 } }]
      .map((n) => ({ ...n, ...(status[n.id] !== undefined ? { statusId: status[n.id] } : {}), ...(n.id === 'T1' ? { fieldColumns: ['status' as const] } : {}) })) }
    const out = duplicateSelection(doc, ['T1', 'N2'])
    const made = out.doc.nodes.filter((n) => !doc.nodes.some((was) => was.id === n.id))
    expect(Object.fromEntries(made.map((n) => [n.text, n.statusId]))).toEqual({ Options: 3, Alpha: undefined, Beta: 4, Loose: 5 })
    expect(made.find((n) => n.role === 'part')?.fieldColumns).toEqual(['status'])
  })

  it('a comparison copied with its table compares the copied rows and columns; alone, those it compared; with the table’s columns alone, every row', () => {
    const doc = sampleDoc()
    doc.nodes.push({
      id: 'K1', parentId: null, order: 5, role: 'comparison', text: 'Which one', at: { x: 1000, y: 460 }, reads: 'T1',
      compare: { rows: ['r2'], omit: ['c4'], omitDates: ['end'], best: { c4: 'low' }, bestDates: { start: 'high' } },
    })
    const copied = (out: ReturnType<typeof duplicateSelection>) => ({
      table: out.doc.nodes.find((n) => n.id === out.ids[0]),
      comparison: out.doc.nodes.find((n) => n.id === out.ids.at(-1)),
      beta: out.doc.nodes.find((n) => n.text === 'Beta' && n.id !== 'r2'),
    })

    const both = copied(duplicateSelection(doc, ['T1', 'K1']))
    expect(both.comparison?.reads).toBe(both.table?.id)
    const c4 = both.table?.columns?.at(3)?.id ?? ''
    expect(both.comparison?.compare).toEqual({ rows: [both.beta?.id], omit: [c4], omitDates: ['end'], best: { [c4]: 'low' }, bestDates: { start: 'high' } })
    expect(both.comparison?.compare?.omit).not.toEqual(['c4'])

    const alone = copied(duplicateSelection(doc, ['K1']))
    expect(alone.comparison).toMatchObject({ reads: 'T1', compare: { rows: ['r2'], omit: ['c4'], omitDates: ['end'], best: { c4: 'low' }, bestDates: { start: 'high' } } })

    const columnsOnly = copied(duplicateSelection(doc, ['T1', 'K1'], { structureOnly: true }))
    const c4Alone = columnsOnly.table?.columns?.at(3)?.id ?? ''
    expect(columnsOnly.comparison?.compare).toEqual({ omit: [c4Alone], omitDates: ['end'], best: { [c4Alone]: 'low' }, bestDates: { start: 'high' } })
  })

  it('duplicates a table + chart + board + timeline together with fresh IDs, remapped references, internal links only, and stripped taskIds', () => {
    const doc = sampleDoc()
    const out = duplicateSelection(doc, ['T1', 'C1', 'B1', 'TL1'])
    expect(out.ids).toHaveLength(4)
    const [newTableId, newChartId, newBoardId, newTimelineId] = out.ids
    expect(new Set([newTableId, newChartId, newBoardId, newTimelineId, 'T1', 'C1', 'B1', 'TL1']).size).toBe(8)

    const byId = new Map(out.doc.nodes.map((n) => [n.id, n]))
    const newTable = byId.get(newTableId!)!
    const newChart = byId.get(newChartId!)!
    const newBoard = byId.get(newBoardId!)!
    const newTimeline = byId.get(newTimelineId!)!

    // Preserves table widths, columnWidths, and column settings with fresh map-unique column IDs.
    expect(newTable.width).toBe(420)
    expect(newTable.columnWidths).toEqual({ item: 210, start: 84 })
    expect(newTable.columns?.map((c) => c.name)).toEqual(['Effort', 'Impact', 'Score', 'Stage'])
    const origColIds = new Set(doc.nodes[0]!.columns!.map((c) => c.id))
    for (const c of newTable.columns ?? []) expect(origColIds.has(c.id)).toBe(false)
    const [nc1, nc2, nc3, nc4] = newTable.columns!.map((c) => c.id)

    // Copied rows belong to the copied table, remap cells to fresh column IDs, and follow the one-place task rule!
    const copiedRows = out.doc.nodes.filter((n) => n.parentId === newTableId)
    expect(copiedRows).toHaveLength(2)
    const alphaCopy = copiedRows.find((r) => r.text === 'Alpha')!
    expect(alphaCopy.taskId).toBeUndefined()
    expect(alphaCopy.cells).toEqual({ [nc1!]: '2', [nc2!]: '5', [nc4!]: 'Active' })
    // Original keeps taskId=42.
    expect(byId.get('r1')?.taskId).toBe(42)

    // Copied chart, board, and timeline point to the copied table and its fresh column IDs!
    expect(newChart.reads).toBe(newTableId)
    expect(newChart.chart).toEqual({ x: nc1, y: nc2, colorBy: nc3, bands: { x: 5, y: 5 }, shadeBy: nc3, xAxis: { min: 1, max: 5, reverse: true } })
    expect(newBoard.reads).toBe(newTableId)
    expect(newBoard.board).toEqual({ lanes: nc4, unassigned: true, total: { columnId: nc2, fn: 'sum' } })
    expect(newTimeline.shows).toEqual({ parts: [newTableId], loose: false })

    // Internal link l1 (r1 -> r2) is duplicated with fresh IDs; external link l2 (r1 -> N1) is NOT duplicated!
    expect(out.doc.links).toHaveLength(3)
    const copiedLink = out.doc.links[2]!
    expect(copiedLink.id).not.toBe('l1')
    expect(copiedLink.from).toBe(alphaCopy.id)
    expect(copiedLink.to).toBe(copiedRows.find((r) => r.text === 'Beta')!.id)
  })

  it('a view copied alone keeps its original source table/box and column references', () => {
    const doc = sampleDoc()
    const out = duplicateSelection(doc, ['C1', 'B1', 'TL1'])
    const byId = new Map(out.doc.nodes.map((n) => [n.id, n]))
    const [cCopy, bCopy, tlCopy] = out.ids.map((id) => byId.get(id)!)
    expect(cCopy?.reads).toBe('T1')
    expect(cCopy?.chart).toMatchObject({ x: 'c1', y: 'c2', colorBy: 'c3', shadeBy: 'c3' })
    expect(bCopy?.reads).toBe('T1')
    expect(bCopy?.board).toMatchObject({ lanes: 'c4', total: { columnId: 'c2', fn: 'sum' } })
    expect(tlCopy?.shows).toEqual({ parts: ['T1'], loose: false })
  })

  it('duplicates table structure only (columns, formulas, options, colors, widths) with zero child rows', () => {
    const doc = sampleDoc()
    const out = duplicateSelection(doc, ['T1'], { structureOnly: true })
    expect(out.ids).toHaveLength(1)
    const copyId = out.ids[0]!
    const copy = out.doc.nodes.find((n) => n.id === copyId)!
    expect(copy.form).toBe('grid')
    expect(copy.columnWidths).toEqual({ item: 210, start: 84 })
    expect(copy.columns?.map((c) => [c.name, c.formula, c.options, c.width])).toEqual([
      ['Effort', undefined, undefined, 96],
      ['Impact', undefined, undefined, 104],
      ['Score', '=Impact - Effort', undefined, 112],
      ['Stage', undefined, ['Queued', 'Active', 'Done'], undefined],
    ])
    expect(out.doc.nodes.filter((n) => n.parentId === copyId)).toHaveLength(0)
  })

  it('strips taskId from duplicated notes while preserving words and width', () => {
    const doc = sampleDoc()
    const out = duplicateSelection(doc, ['N1'])
    const copy = out.doc.nodes.find((n) => n.id === out.ids[0])!
    expect(copy).toMatchObject({ role: 'item', text: 'Side note', width: 220 })
    expect(copy.taskId).toBeUndefined()
    expect(out.doc.nodes.find((n) => n.id === 'N1')?.taskId).toBe(99)
  })
})

describe('column duplication and settings reuse', () => {
  it('duplicates a column with formula, colors, and width right next to itself with a fresh ID', () => {
    const doc = sampleDoc()
    const out = duplicateColumn(doc, 'T1', 'c3')
    expect(out.id).not.toBeNull()
    const cols = out.doc.nodes.find((n) => n.id === 'T1')!.columns!
    expect(cols.map((c) => c.name)).toEqual(['Effort', 'Impact', 'Score', 'Score copy', 'Stage'])
    expect(cols[3]).toMatchObject({
      id: out.id,
      name: 'Score copy',
      formula: '=Impact - Effort',
      width: 112,
      colors: { kind: 'rules', rules: [{ test: 'atLeast', value: '2', color: '#4fb286' }] },
    })
  })

  it('duplicates a column’s cells with it, the original’s left as they were', () => {
    const doc = sampleDoc()
    const out = duplicateColumn(doc, 'T1', 'c4')
    const id = out.id!
    const cells = (rowId: string) => out.doc.nodes.find((n) => n.id === rowId)?.cells
    expect(cells('r1')).toEqual({ c1: '2', c2: '5', c4: 'Active', [id]: 'Active' })
    expect(cells('r2')).toEqual({ c1: '4', c2: '3', c4: 'Queued', [id]: 'Queued' })
    expect(out.doc.nodes.find((n) => n.id === 'T1')!.columns!.find((c) => c.id === id)?.options).toEqual(['Queued', 'Active', 'Done'])
    // A row with nothing in the column gets nothing in the copy; nodes outside the table are untouched.
    const blank = duplicateColumn(doc, 'T1', 'c3')
    expect(blank.doc.nodes.filter((n) => n.cells && blank.id! in n.cells)).toHaveLength(0)
    expect(out.doc.nodes.find((n) => n.id === 'C1')).toBe(doc.nodes.find((n) => n.id === 'C1'))
  })

  it('copies a column template from one table and adds or pastes it onto another table', () => {
    const doc = sampleDoc()
    const tpl = extractColumnTemplate(doc.nodes[0]!, 'c3')!
    const withSecond = duplicateSelection(doc, ['T1'], { structureOnly: true })
    const secondId = withSecond.ids[0]!
    const added = addColumnFromTemplate(withSecond.doc, secondId, tpl, { makeUniqueName: true })
    expect(added.id).not.toBeNull()
    const pasted = applyColumnTemplate(added.doc, secondId, added.doc.nodes.find((n) => n.id === secondId)!.columns![3]!.id, tpl)
    const targetCol = pasted.nodes.find((n) => n.id === secondId)!.columns![3]!
    // Applying a formula template clears options on the destination column.
    expect(targetCol.formula).toBe('=Impact - Effort')
    expect(targetCol.options).toBeUndefined()
    expect(targetCol.colors).toEqual(tpl.colors)
  })
})

describe('copied column settings follow the rules of editing a column by hand', () => {
  /** The sample with a plain column `c5` on its table and a second table `T2` whose columns have other names. */
  function twoTables(): MapDoc {
    const doc = sampleDoc()
    return {
      ...doc,
      nodes: [
        ...doc.nodes.map((n) => (n.id === 'T1' ? { ...n, columns: [...(n.columns ?? []), { id: 'c5', name: 'Spare' }] } : n)),
        { id: 'T2', parentId: null, order: 9, role: 'part', text: 'Other', at: { x: 40, y: 900 }, form: 'grid', columns: [{ id: 'c6', name: 'Weight' }, { id: 'c7', name: 'Stage', options: ['Open', 'Shut'] }] },
      ],
    }
  }
  const columnOf = (doc: MapDoc, part: string, id: string) => doc.nodes.find((n) => n.id === part)?.columns?.find((c) => c.id === id)

  it('stores a pasted formula as a typed one is stored', () => {
    const doc = twoTables()
    const pasted = applyColumnTemplate(doc, 'T1', 'c5', { name: 'Score', formula: '  Impact - Effort ' })
    expect(columnOf(pasted, 'T1', 'c5')).toEqual({ id: 'c5', name: 'Spare', formula: '=Impact - Effort' })
    expect(pasted).toEqual(setColumnFormula(doc, 'T1', 'c5', 'Impact - Effort'))
  })

  it('refuses a formula that names the column it is pasted onto, and one naming a column the table lacks', () => {
    const doc = twoTables()
    const template = { name: 'Score', formula: '=Impact - Effort' }
    expect(applyColumnTemplate(doc, 'T1', 'c1', template)).toBe(doc)
    expect(columnTemplateFault(doc, 'T1', 'c1', template)).toBe('Its formula names this column, so it would refer to itself.')
    expect(applyColumnTemplate(doc, 'T2', 'c6', template)).toBe(doc)
    expect(columnTemplateFault(doc, 'T2', 'c6', template)).toBe('Its formula doesn’t read in this table: No column named “Impact”.')
    const added = addColumnFromTemplate(doc, 'T2', template, { makeUniqueName: true })
    expect([added.doc, added.id]).toEqual([doc, null])
    expect(columnTemplateFault(doc, 'T2', null, template)).toBe('Its formula doesn’t read in this table: No column named “Impact”.')
    // Where it reads, nothing is refused.
    expect(columnTemplateFault(doc, 'T1', 'c5', template)).toBeNull()
    expect(columnTemplateFault(doc, 'T1', null, template)).toBeNull()
    expect(columnTemplateFault(doc, 'T2', 'c6', { name: 'Plain', options: ['a'] })).toBeNull()
  })

  it('stores pasted options and colors as Options… and Color rules… store them', () => {
    const doc = twoTables()
    const template = {
      name: 'Kind',
      options: [' Early ', 'early', '', 'Late'],
      colors: { kind: 'rules' as const, rules: [{ test: 'is' as const, value: 'Early', color: '#4fb286' }, { test: 'is' as const, value: 'Late', color: 'no color' }] },
    }
    const pasted = applyColumnTemplate(doc, 'T1', 'c5', template)
    expect(columnOf(pasted, 'T1', 'c5')).toEqual({
      id: 'c5',
      name: 'Spare',
      options: ['Early', 'Late'],
      colors: { kind: 'rules', rules: [{ test: 'is', value: 'Early', color: '#4fb286' }] },
    })
    const added = addColumnFromTemplate(doc, 'T2', template, { makeUniqueName: true })
    expect(columnOf(added.doc, 'T2', added.id ?? '')).toMatchObject({ name: 'Kind', options: ['Early', 'Late'], colors: { kind: 'rules', rules: [{ test: 'is', value: 'Early', color: '#4fb286' }] } })
  })

  it('on a column a board reads for its lanes, does what taking the options off by hand does: the board keeps its pick and waits', () => {
    const doc = twoTables()
    const pasted = applyColumnTemplate(doc, 'T1', 'c4', { name: 'Plain' })
    expect(pasted).toEqual(setColumnColors(setColumnOptions(doc, 'T1', 'c4', null), 'T1', 'c4', null))
    expect(columnOf(pasted, 'T1', 'c4')).toEqual({ id: 'c4', name: 'Stage' })
    expect(pasted.nodes.find((n) => n.id === 'B1')?.board).toEqual({ lanes: 'c4', unassigned: true, total: { columnId: 'c2', fn: 'sum' } })
    // The rows' cells are left as they are, as Options… leaves them.
    expect(pasted.nodes.find((n) => n.id === 'r1')?.cells).toEqual({ c1: '2', c2: '5', c4: 'Active' })
  })

  it('a formula pasted onto a column with options takes the options off first, as by hand; options onto a formula the other way', () => {
    const doc = twoTables()
    const formula = applyColumnTemplate(doc, 'T1', 'c4', { name: 'Score', formula: '=Impact - Effort' })
    expect(formula).toEqual(setColumnFormula(setColumnOptions(doc, 'T1', 'c4', null), 'T1', 'c4', '=Impact - Effort'))
    expect(columnOf(formula, 'T1', 'c4')).toEqual({ id: 'c4', name: 'Stage', formula: '=Impact - Effort' })
    const options = applyColumnTemplate(doc, 'T1', 'c3', { name: 'Stage', options: ['Queued', 'Done'] })
    expect(columnOf(options, 'T1', 'c3')).toEqual({ id: 'c3', name: 'Score', options: ['Queued', 'Done'], width: 112 })
  })

  it('is the same map when the settings are the column’s own', () => {
    const doc = twoTables()
    const own = extractColumnTemplate(doc.nodes.find((n) => n.id === 'T1') ?? {}, 'c3')
    expect(own && applyColumnTemplate(doc, 'T1', 'c3', own)).toBe(doc)
  })
})

describe('Ctrl+D canvas shortcut', () => {
  it('maps Ctrl+D / Cmd+D to duplicate only when something is selected', () => {
    const base = { key: 'd', code: 'KeyD', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }
    expect(canvasKey(base, 0)).toBeNull()
    expect(canvasKey(base, 1)).toEqual({ kind: 'duplicate' })
    expect(canvasKey({ ...base, ctrlKey: false, metaKey: true }, 2)).toEqual({ kind: 'duplicate' })
  })
})
