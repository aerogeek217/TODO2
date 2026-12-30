import { describe, it, expect } from 'vitest'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
import { gridValues } from '../../../utils/maps/map-cells'
import { gridGroups, setColumnsHidden } from '../../../utils/maps/map-grid'
import {
  applyBulkCellEdits,
  buildRangeCopy,
  matchCopiedCells,
  parseTsvClipboard,
  rememberCopiedCells,
  serializeTsv,
  validateBulkClear,
  validateBulkFill,
  validateBulkPaste,
  applyRowPaste,
  isTableText,
  planItemPaste,
  validateBulkRestoreFormula,
  type VisibleGridRow,
} from '../../../utils/maps/map-grid-bulk'
import { DATE_TEXT_HINT } from '../../../utils/maps/map-dates'

const FACTS = { statuses: [{ id: 4, name: 'Open' }] as never, kinds: [{ id: 2, name: 'Risk' }] as never }

function makeDoc(nodes: MapNode[]): MapDoc {
  return { name: 'Bulk', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: new Date(0), modifiedAt: new Date(0) }
}

function kidsOf(d: MapDoc): Map<string | null, MapNode[]> {
  const out = new Map<string | null, MapNode[]>()
  for (const n of d.nodes) out.set(n.parentId, [...(out.get(n.parentId) ?? []), n])
  for (const list of out.values()) list.sort((a, b) => a.order - b.order)
  return out
}

function visibleRowsOf(d: MapDoc, partId: string): VisibleGridRow[] {
  const part = d.nodes.find((n) => n.id === partId)!
  return gridGroups(kidsOf(d), part).flatMap((g) => g.rows).map((r) => ({ id: r.node.id, node: r.node, heading: r.heading }))
}

function sampleDoc(): MapDoc {
  return makeDoc([
    {
      id: 'T1', parentId: null, order: 0, role: 'part', text: 'Ideas', at: { x: 0, y: 0 }, form: 'grid',
      columns: [
        { id: 'c1', name: 'Impact' },
        { id: 'c2', name: 'Effort' },
        { id: 'c3', name: 'Score', formula: '=Impact * 2' },
        { id: 'c4', name: 'Stage', options: ['Draft', 'Ready', 'Done'] },
      ],
    },
    { id: 'a', parentId: 'T1', order: 0, role: 'item', text: 'Alpha', folded: true, cells: { c1: '3', c2: '2', c3: '99', c4: 'Draft' } },
    { id: 'a_hidden', parentId: 'a', order: 0, role: 'item', text: 'Hidden child', cells: { c1: '10' } },
    { id: 'b', parentId: 'T1', order: 1, role: 'item', text: 'Beta', cells: { c1: '4', c2: '1', c3: '=Impact + Effort', c4: 'Ready' } },
    { id: 'h', parentId: 'T1', order: 2, role: 'part', text: 'Group' },
    { id: 'c', parentId: 'h', order: 0, role: 'item', text: 'Gamma', taskId: 42, cells: { c1: '5' } },
    {
      id: 'T2', parentId: null, order: 1, role: 'part', text: 'Target', at: { x: 600, y: 0 }, form: 'grid',
      columns: [
        { id: 'c10', name: 'Impact' },
        { id: 'c11', name: 'Effort' },
        { id: 'c12', name: 'Score' },
      ],
    },
    { id: 'x', parentId: 'T2', order: 0, role: 'item', text: 'X', cells: { c10: '10', c11: '2' } },
    { id: 'y', parentId: 'T2', order: 1, role: 'item', text: 'Y', cells: { c10: '20', c11: '5' } },
  ])
}

const DATA_COLS = ['start', 'end', 'c:c1', 'c:c2', 'c:c3', 'c:c4']

describe('TSV clipboard parsing', () => {
  it('handles Windows CRLF line endings, blank cells, trailing newline and quoted fields', () => {
    expect(parseTsvClipboard('1\t\t3\r\n4\t5\t\r\n')).toEqual([['1', '', '3'], ['4', '5', '']])
    expect(parseTsvClipboard('10\r\n\r\n')).toEqual([['10'], ['']])
    expect(parseTsvClipboard('"hello\tworld"\t"a""b"\r\n')).toEqual([['hello\tworld', 'a"b']])
    expect(parseTsvClipboard('')).toEqual([])
    expect(serializeTsv([['1', 'a\tb'], ['2', 'x"y']])).toBe('1\t"a\tb"\n2\t"x""y"')
  })
})

describe('bulk table validation and atomic edits', () => {
  it('fills a range with one value, sets an option across rows, clears without deleting rows, and skips folded descendants', () => {
    const d = sampleDoc()
    const part = d.nodes.find((n) => n.id === 'T1')!
    const rows = visibleRowsOf(d, 'T1')
    // Folded descendant a_hidden is not in visible rows.
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'h', 'c'])

    // Fill Impact across visible rows a and b.
    const fill = validateBulkFill(part, rows, DATA_COLS, { anchor: { rowIndex: 0, colIndex: 2 }, focus: { rowIndex: 1, colIndex: 2 } }, '7')
    expect(fill.ok).toBe(true)
    if (!fill.ok) return
    const filled = applyBulkCellEdits(d, fill.edits)
    expect(filled.nodes.find((n) => n.id === 'a')?.cells?.c1).toBe('7')
    expect(filled.nodes.find((n) => n.id === 'b')?.cells?.c1).toBe('7')
    expect(filled.nodes.find((n) => n.id === 'a_hidden')?.cells?.c1).toBe('10')

    // Set option across rows a and b (case-insensitive canonicalization).
    const opt = validateBulkFill(part, rows, DATA_COLS, { anchor: { rowIndex: 0, colIndex: 5 }, focus: { rowIndex: 1, colIndex: 5 } }, ' done ')
    expect(opt.ok).toBe(true)
    if (!opt.ok) return
    const withOpt = applyBulkCellEdits(filled, opt.edits)
    expect(withOpt.nodes.find((n) => n.id === 'a')?.cells?.c4).toBe('Done')
    expect(withOpt.nodes.find((n) => n.id === 'b')?.cells?.c4).toBe('Done')

    // Clear range restores inherited column formula on Score and never deletes rows.
    const clear = validateBulkClear(part, rows, DATA_COLS, { anchor: { rowIndex: 0, colIndex: 4 }, focus: { rowIndex: 1, colIndex: 4 } })
    expect(clear.ok).toBe(true)
    if (!clear.ok) return
    const cleared = applyBulkCellEdits(withOpt, clear.edits)
    expect(cleared.nodes.find((n) => n.id === 'a')?.cells?.c3).toBeUndefined()
    expect(cleared.nodes.find((n) => n.id === 'b')?.cells?.c3).toBeUndefined()
    expect(cleared.nodes.map((n) => n.id)).toEqual(d.nodes.map((n) => n.id))

    // Restore column formula only touches overridden cells.
    const restore = validateBulkRestoreFormula(part, rows, DATA_COLS, { anchor: { rowIndex: 0, colIndex: 4 }, focus: { rowIndex: 3, colIndex: 4 } })
    expect(restore.ok).toBe(true)
    if (!restore.ok) return
    expect(restore.cellCount).toBe(2)
  })

  it('validates dates, options, heading rows, protected task dates, unsupported formulas, shape and bounds before writing', () => {
    const d = sampleDoc()
    const part = d.nodes.find((n) => n.id === 'T1')!
    const rows = visibleRowsOf(d, 'T1')
    const now = new Date(2026, 11, 13)

    // Invalid option refused.
    const badOpt = validateBulkFill(part, rows, DATA_COLS, { anchor: { rowIndex: 0, colIndex: 5 }, focus: { rowIndex: 1, colIndex: 5 } }, 'Unknown', now)
    expect(badOpt.ok).toBe(false)

    // Invalid date refused.
    const badDate = validateBulkFill(part, rows, DATA_COLS, { anchor: { rowIndex: 0, colIndex: 0 }, focus: { rowIndex: 1, colIndex: 0 } }, 'not-a-date', now)
    expect(badDate.ok).toBe(false)

    // Non-empty date on heading row refused; blank clear allowed.
    const headingDate = validateBulkFill(part, rows, DATA_COLS, { anchor: { rowIndex: 2, colIndex: 0 }, focus: { rowIndex: 2, colIndex: 0 } }, '2026-12-20', now)
    expect(headingDate.ok).toBe(false)
    const headingBlank = validateBulkClear(part, rows, DATA_COLS, { anchor: { rowIndex: 2, colIndex: 0 }, focus: { rowIndex: 2, colIndex: 0 } })
    expect(headingBlank.ok).toBe(true)

    // Protected task item date refused.
    const taskDate = validateBulkFill(part, rows, DATA_COLS, { anchor: { rowIndex: 3, colIndex: 0 }, focus: { rowIndex: 3, colIndex: 0 } }, '2026-12-20', now)
    expect(taskDate.ok).toBe(false)

    // Unsupported external formula distinguished from blank and refused.
    const badFormula = validateBulkPaste(part, rows, DATA_COLS, { anchor: { rowIndex: 0, colIndex: 2 }, focus: { rowIndex: 0, colIndex: 2 } }, '=VLOOKUP(A1,B1:C5,2,FALSE)\r\n', null, now)
    expect(badFormula.ok).toBe(false)
    if (!badFormula.ok) expect(badFormula.error).toContain('Unsupported formula')

    // Shape mismatch (2x1 block pasted into 3x1 selection) refused.
    const shapeErr = validateBulkPaste(part, rows, DATA_COLS, { anchor: { rowIndex: 0, colIndex: 2 }, focus: { rowIndex: 2, colIndex: 2 } }, '1\r\n2\r\n', null, now)
    expect(shapeErr.ok).toBe(false)

    // A block wider than the table refused (no silent truncation).
    const boundsErr = validateBulkPaste(part, rows, DATA_COLS, { anchor: { rowIndex: 3, colIndex: 5 }, focus: { rowIndex: 3, colIndex: 5 } }, 'Draft\tReady\r\n', null, now)
    expect(boundsErr.ok).toBe(false)

    // Single pasted value fills a multi-cell selection.
    const singleFill = validateBulkPaste(part, rows, DATA_COLS, { anchor: { rowIndex: 0, colIndex: 2 }, focus: { rowIndex: 1, colIndex: 3 } }, '5\r\n', null, now)
    expect(singleFill.ok).toBe(true)
    if (singleFill.ok) expect(singleFill.cellCount).toBe(4)

    // Valid date pair paste commits both Start and End together.
    const datesPaste = validateBulkPaste(part, rows, DATA_COLS, { anchor: { rowIndex: 0, colIndex: 0 }, focus: { rowIndex: 0, colIndex: 0 } }, '2026-12-20\t2026-12-25\r\n', null, now)
    expect(datesPaste.ok).toBe(true)
    if (datesPaste.ok) {
      const next = applyBulkCellEdits(d, datesPaste.edits)
      expect(next.nodes.find((n) => n.id === 'a')).toMatchObject({ start: '2026-12-20', end: '2026-12-25' })
    }
  })

  it('adds the rows a paste needs past the last one, last in the table; a value that does not read there writes nothing', () => {
    const d = sampleDoc()
    const part = d.nodes.find((n) => n.id === 'T1')!
    const rows = visibleRowsOf(d, 'T1')
    const now = new Date(2026, 11, 13)
    const at = (rowIndex: number, colIndex: number) => ({ anchor: { rowIndex, colIndex }, focus: { rowIndex, colIndex } })
    const plan = validateBulkPaste(part, rows, DATA_COLS, at(3, 2), '1\t2\r\n3\t4\r\n\t6\r\n\t\r\n', null, now)
    if (!plan.ok || !plan.added) throw new Error('refused')
    expect(plan.added.texts).toHaveLength(2)
    const next = applyRowPaste(d, plan.added, plan.edits).doc
    expect(next.nodes.find((n) => n.id === 'c')?.cells).toMatchObject({ c1: '1', c2: '2' })
    expect(visibleRowsOf(next, 'T1').slice(4).map((r) => [r.node.parentId, r.node.role, r.node.cells])).toEqual([
      ['T1', 'item', { c1: '3', c2: '4' }], ['T1', 'item', { c2: '6' }],
    ])
    const own = visibleRowsOf({ ...d, nodes: d.nodes.map((n) => (n.id === 'c' ? { ...n, taskId: undefined } : n)) }, 'T1')
    const dated = validateBulkPaste(part, own, DATA_COLS, at(3, 1), '\t1\r\nsoonish\t2\r\n', null, now)
    expect(dated).toMatchObject({ ok: false, error: expect.stringContaining('Invalid date “soonish”') as string })
    const many = validateBulkPaste(part, rows, DATA_COLS, at(3, 2), '1\n'.repeat(3000), null, now)
    expect(many).toMatchObject({ ok: false, error: expect.stringContaining('no room') as string })
  })

  it('makes rows of what is pasted into the Item column: after the row, first in a heading, a blank row taking the first', () => {
    const d = sampleDoc()
    const now = new Date(2026, 11, 13)
    const paste = (doc: MapDoc, id: string, text: string) => {
      const plan = planItemPaste(doc, doc.nodes.find((n) => n.id === 'T1')!, id, text, FACTS, now)
      if (!plan.ok || !plan.added) return plan.ok ? 'nothing' : plan.error
      const out = applyRowPaste(doc, plan.added, plan.edits, plan.into)
      return { doc: out.doc, rows: visibleRowsOf(out.doc, 'T1').map((r) => r.node.text), last: out.doc.nodes.find((n) => n.id === out.last) }
    }
    const after = paste(d, 'a', 'Oak\t2026-12-20\t\t5\r\n\t\r\n"Elm\ntree"\t\t\t\t7\r\n')
    expect(after).toMatchObject({ rows: ['Alpha', 'Oak', 'Elm tree', 'Beta', 'Group', 'Gamma'], last: { cells: { c2: '7' } } })
    expect(typeof after === 'string' ? undefined : after.doc.nodes.find((n) => n.text === 'Oak')).toMatchObject({ start: '2026-12-20', cells: { c1: '5' } })
    expect(paste(d, 'h', 'Oak\t')).toMatchObject({ rows: ['Alpha', 'Beta', 'Group', 'Oak', 'Gamma'] })
    const blank = { ...d, nodes: [...d.nodes, { id: 'z', parentId: 'T1', order: 3, role: 'item' as const, text: '' }] }
    expect(paste(blank, 'z', 'Oak\t\t\t1\nElm\t\t\t2')).toMatchObject({ rows: ['Alpha', 'Beta', 'Group', 'Gamma', 'Oak', 'Elm'] })
    expect(paste(d, 'a', 'Oak\tsoonish')).toContain('Invalid date')
    // Status and Type are columns too, while they are shown.
    const shown = setColumnsHidden(d, 'T1', ['status', 'type'], false)
    expect(paste(shown, 'a', 'Oak\topen\tRisk\t2026-12-20')).toMatchObject({ last: { text: 'Oak', statusId: 4, kindId: 2, start: '2026-12-20' } })
    expect(paste(shown, 'a', 'Oak\tLost')).toBe('“Lost” isn’t a status.')
    expect(paste(d, 'a', 'Oak\t1/2\t1/3\t1\t1\t1\tDraft\t9')).toContain('needs 8 columns, but only 7')
  })

  it('knows a spreadsheet’s rows from an indented or a bulleted list', () => {
    expect(isTableText('Oak\t12\nElm\t9')).toBe(true)
    expect(isTableText('1\tOak\t12')).toBe(true)
    expect(isTableText('Trees\n\tOak\n\t\tRed oak')).toBe(false)
    expect(isTableText('•\tOak\n1.\tElm')).toBe(false)
  })

  it('copies displayed values for interchange and preserves explicit formulas across compatible Maps tables', () => {
    const d = sampleDoc()
    const t1 = d.nodes.find((n) => n.id === 'T1')!
    const t2 = d.nodes.find((n) => n.id === 'T2')!
    const rows1 = visibleRowsOf(d, 'T1')
    const rows2 = visibleRowsOf(d, 'T2')
    const vals1 = gridValues(kidsOf(d), t1)
    const today = new Date(2026, 11, 13)

    // Copy Score of rows a (manual 99) and b (explicit formula =Impact + Effort -> displayed 5).
    const payload = buildRangeCopy(rows1, DATA_COLS, { anchor: { rowIndex: 0, colIndex: 4 }, focus: { rowIndex: 1, colIndex: 4 } }, vals1, new Map(), today, 'relative')
    expect(payload.tsv).toBe('99\n5')
    rememberCopiedCells(payload)
    const matched = matchCopiedCells('99\r\n5\r\n')
    expect(matched).not.toBeNull()

    // Pasting into T2 (which also has Impact and Effort columns) preserves the explicit formula!
    const t2Cols = ['start', 'end', 'c:c10', 'c:c11', 'c:c12']
    const pasteCompat = validateBulkPaste(t2, rows2, t2Cols, { anchor: { rowIndex: 0, colIndex: 4 }, focus: { rowIndex: 0, colIndex: 4 } }, payload.tsv, matched, today)
    expect(pasteCompat.ok).toBe(true)
    if (!pasteCompat.ok) return
    const pastedCompat = applyBulkCellEdits(d, pasteCompat.edits)
    expect(pastedCompat.nodes.find((n) => n.id === 'x')?.cells?.c12).toBe('99')
    expect(pastedCompat.nodes.find((n) => n.id === 'y')?.cells?.c12).toBe('=Impact + Effort')

    // Pasting into a table without Effort falls back to the displayed value (5).
    const t3: MapNode = { ...t2, columns: [{ id: 'c10', name: 'Impact' }, { id: 'c12', name: 'Score' }] }
    const pasteIncompat = validateBulkPaste(t3, rows2, ['start', 'end', 'c:c10', 'c:c12'], { anchor: { rowIndex: 0, colIndex: 3 }, focus: { rowIndex: 0, colIndex: 3 } }, payload.tsv, matched, today)
    expect(pasteIncompat.ok).toBe(true)
    if (!pasteIncompat.ok) return
    const pastedIncompat = applyBulkCellEdits(d, pasteIncompat.edits)
    expect(pastedIncompat.nodes.find((n) => n.id === 'y')?.cells?.c12).toBe('5')
  })

  it('reads the clipboard’s own Maps payload only when every part of it reads and it is the pasted text’s; anything else is the plain text', () => {
    const d = sampleDoc()
    const t2 = d.nodes.find((n) => n.id === 'T2')!
    const rows2 = visibleRowsOf(d, 'T2')
    const now = new Date(2026, 11, 13)
    const t2Cols = ['start', 'end', 'c:c10', 'c:c11', 'c:c12']
    const good = { version: 1, tsv: '5', cells: [[{ displayed: '5', formula: '=Impact + Effort' }]] }
    const mime = (payload: unknown) => matchCopiedCells('5', typeof payload === 'string' ? payload : JSON.stringify(payload))

    // One that reads is taken, and only what was read of it is kept.
    expect(mime({ ...good, extra: 1, cells: [[{ ...good.cells[0]?.[0], headingDateGap: true, more: {} }]] })).toEqual(good)
    expect(matchCopiedCells('5\r\n', JSON.stringify(good))).toEqual(good)

    // Not a payload at all.
    for (const raw of ['{not json', 'null', '7', '"text"', '[]']) expect(mime(raw), raw).toBeNull()
    // A part that does not read: the version, the text, the rows, a cell, a cell's formula or date.
    const broken: unknown[] = [
      { ...good, version: 2 },
      { ...good, tsv: 5 },
      { ...good, cells: 'rows' },
      { ...good, cells: [null] },
      { ...good, cells: ['5'] },
      { ...good, cells: [[null]] },
      { ...good, cells: [['5']] },
      { ...good, cells: [[{ displayed: 5 }]] },
      { ...good, cells: [[{ displayed: '5', formula: 42 }]] },
      { ...good, cells: [[{ displayed: '5', formula: 'Impact + Effort' }]] },
      { ...good, cells: [[{ displayed: '5', dateIso: 20261220 }]] },
      { ...good, cells: [[{ displayed: '5', dateIso: '2026-02-30' }]] },
      { ...good, cells: [[{ displayed: '5', dateIso: 'soon' }]] },
    ]
    for (const payload of broken) expect(mime(payload), JSON.stringify(payload)).toBeNull()
    // Cells that are not the text's: another shape, other values, or a payload of another text.
    expect(mime({ ...good, cells: [[{ displayed: '5' }, { displayed: '6' }]] })).toBeNull()
    expect(mime({ ...good, cells: [[{ displayed: '9', formula: '=Impact + Effort' }]] })).toBeNull()
    expect(mime({ ...good, cells: [] })).toBeNull()
    expect(matchCopiedCells('8', JSON.stringify(good))).toBeNull()

    // A malformed payload leaves the paste to the plain text: a date that is no day is never written.
    const plain = '2026-12-20'
    const bad = JSON.stringify({ version: 1, tsv: plain, cells: [[{ displayed: plain, dateIso: 'soon' }]] })
    const paste = validateBulkPaste(t2, rows2, t2Cols, { anchor: { rowIndex: 0, colIndex: 0 }, focus: { rowIndex: 0, colIndex: 0 } }, plain, matchCopiedCells(plain, bad), now)
    expect(paste).toMatchObject({ ok: true, edits: [{ kind: 'date', field: 'start', key: '2026-12-20' }] })

    // What this page copied last stands in when the clipboard's payload does not read, and only for its own text.
    rememberCopiedCells({ version: 1, tsv: '5', cells: [[{ displayed: '5', formula: '=Impact * 2' }]] })
    expect(mime('{not json')?.cells[0]?.[0]?.formula).toBe('=Impact * 2')
    expect(matchCopiedCells('8', '{not json')).toBeNull()
  })

  it('says what to try, in the date cell’s own words, when a pasted date is no date', () => {
    const d = sampleDoc()
    const part = d.nodes.find((n) => n.id === 'T1')!
    const paste = validateBulkPaste(part, visibleRowsOf(d, 'T1'), DATA_COLS, { anchor: { rowIndex: 0, colIndex: 0 }, focus: { rowIndex: 0, colIndex: 0 } }, 'whenever', null, new Date(2026, 11, 13))
    expect(paste).toEqual({ ok: false, error: `Invalid date “whenever” in Start. ${DATE_TEXT_HINT}.` })
    expect(DATE_TEXT_HINT).toBe('Try 2w, fri, 1/18 or Jan 18')
  })
})
