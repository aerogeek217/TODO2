import { MAP_CELL_MAX, type MapDoc, type MapGridColumn, type MapNode } from '../../models/maps/map-doc'
import type { RowDates } from '../row-dates'
import { parseFollowupInput } from '../followup'
import { registerModuleReset } from '../module-reset'
import { formulaColumns, isFormula, isFormulaFault, parseFormula } from './map-formula'
import { isFormulaOverride, type GridValues } from './map-cells'
import { DATE_TEXT_HINT, isDayKey, keyOf, rowDay, type MapDates } from './map-dates'
import { setNodeDates } from './map-edits'
import { columnsOf, optionIndex, setCell } from './map-grid'

/**
 * Bulk table editing, pure: rectangular cell ranges over visible rows,
 * Excel/TSV clipboard parsing and serialization, Maps-to-Maps formula-aware
 * clipboard metadata, upfront validation (dates, options, formulas, heading
 * rows, protected task dates, shape and size) and atomic application.
 */

export interface CellCoord {
  rowIndex: number
  colIndex: number
}

export interface CellRange {
  anchor: CellCoord
  focus: CellCoord
}

interface NormalizedRange {
  r0: number
  r1: number
  c0: number
  c1: number
}

export interface VisibleGridRow {
  id: string
  node: MapNode
  heading: boolean
}

export function normalizeRange(range: CellRange): NormalizedRange {
  return {
    r0: Math.min(range.anchor.rowIndex, range.focus.rowIndex),
    r1: Math.max(range.anchor.rowIndex, range.focus.rowIndex),
    c0: Math.min(range.anchor.colIndex, range.focus.colIndex),
    c1: Math.max(range.anchor.colIndex, range.focus.colIndex),
  }
}

export function rangeContains(range: CellRange | null, rowIndex: number, colIndex: number): boolean {
  if (!range) return false
  const { r0, r1, c0, c1 } = normalizeRange(range)
  return rowIndex >= r0 && rowIndex <= r1 && colIndex >= c0 && colIndex <= c1
}

export function isMultiCellRange(range: CellRange | null): boolean {
  if (!range) return false
  return range.anchor.rowIndex !== range.focus.rowIndex || range.anchor.colIndex !== range.focus.colIndex
}

export function rangeDimensions(range: CellRange): { rows: number; cols: number; cells: number } {
  const { r0, r1, c0, c1 } = normalizeRange(range)
  const rows = r1 - r0 + 1
  const cols = c1 - c0 + 1
  return { rows, cols, cells: rows * cols }
}

// ── TSV clipboard ────────────────────────────────────────────────────────

/**
 * Parses tab-separated spreadsheet text (Excel, Sheets, Maps): normalizes
 * Windows (`\r\n`) and classic Mac (`\r`) line endings, trims one trailing
 * newline, preserves blank cells, and unquotes RFC-4180 quoted TSV cells.
 */
export function parseTsvClipboard(raw: string): string[][] {
  if (raw === '') return []
  const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const trimmed = text.endsWith('\n') ? text.slice(0, -1) : text
  if (trimmed === '') return []

  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false
  let i = 0

  while (i < trimmed.length) {
    const ch = trimmed.charAt(i)
    if (inQuotes) {
      if (ch === '"') {
        if (trimmed[i + 1] === '"') {
          cell += '"'
          i += 2
        } else {
          inQuotes = false
          i++
        }
      } else {
        cell += ch
        i++
      }
      continue
    }
    if (ch === '"' && cell === '') {
      inQuotes = true
      i++
      continue
    }
    if (ch === '\t') {
      row.push(cell)
      cell = ''
      i++
      continue
    }
    if (ch === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      i++
      continue
    }
    cell += ch
    i++
  }
  row.push(cell)
  rows.push(row)

  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0)
  return rows.map((r) => (r.length < maxCols ? [...r, ...Array<string>(maxCols - r.length).fill('')] : r))
}

/** Serializes a 2D table of cell strings to TSV suitable for spreadsheets. */
export function serializeTsv(rows: readonly (readonly string[])[]): string {
  const escape = (v: string) => (/[\t\n\r"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return rows.map((r) => r.map(escape).join('\t')).join('\n')
}

// ── Rich Maps cell clipboard ─────────────────────────────────────────────

export const MAP_CELLS_MIME = 'application/x-todo2-map-cells'

interface CopiedCellItem {
  displayed: string
  /** Explicit cell formula (only when the cell itself stored a formula, not an inherited column formula). */
  formula?: string
  /** Calendar date ISO key (`YYYY-MM-DD`) when copied from Start or End. */
  dateIso?: string
}

interface MapsCellClipboardPayload {
  version: 1
  tsv: string
  cells: CopiedCellItem[][]
}

let lastCopied: MapsCellClipboardPayload | null = null
registerModuleReset(() => { lastCopied = null })

export function rememberCopiedCells(payload: MapsCellClipboardPayload): void {
  lastCopied = payload
}

/** A copied cell as a clipboard gave it, when it reads as one: its text, an own formula that is text from `=`, a date that is a day. */
function readCopiedCell(value: unknown): CopiedCellItem | null {
  if (typeof value !== 'object' || value === null) return null
  const { displayed, formula, dateIso } = value as Record<string, unknown>
  if (typeof displayed !== 'string') return null
  if (formula !== undefined && (typeof formula !== 'string' || !isFormula(formula))) return null
  if (dateIso !== undefined && !isDayKey(dateIso)) return null
  return { displayed, ...(formula !== undefined ? { formula } : {}), ...(dateIso !== undefined ? { dateIso } : {}) }
}

/**
 * The Maps payload a clipboard holds, or null for anything that is not one —
 * the clipboard is another program's to write. It reads only when every part
 * does: version 1, its text, rows of cells that each read (`readCopiedCell`),
 * and cells that are that text's own (their shown values, written as TSV,
 * are it), so a formula or a date is never taken for a cell it did not come
 * with. Only what is read is kept.
 */
function readCopiedCells(raw: string): MapsCellClipboardPayload | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const { version, tsv, cells } = parsed as Record<string, unknown>
  if (version !== 1 || typeof tsv !== 'string' || !Array.isArray(cells)) return null
  const rows: CopiedCellItem[][] = []
  for (const row of cells as unknown[]) {
    if (!Array.isArray(row)) return null
    const items: CopiedCellItem[] = []
    for (const cell of row as unknown[]) {
      const item = readCopiedCell(cell)
      if (item === null) return null
      items.push(item)
    }
    rows.push(items)
  }
  if (serializeTsv(rows.map((row) => row.map((item) => item.displayed))) !== tsv) return null
  return { version: 1, tsv, cells: rows }
}

/**
 * The Maps cells behind a pasted text: the clipboard's own payload
 * (`MAP_CELLS_MIME`) when it reads and is that text's, else what this page
 * last copied when that is the text. Null — the paste is then the plain text
 * alone — for a payload that is malformed or another text's.
 */
export function matchCopiedCells(plainText: string, rawMime?: string | null): MapsCellClipboardPayload | null {
  const normalized = plainText.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const stripped = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized
  const isText = (payload: MapsCellClipboardPayload | null): payload is MapsCellClipboardPayload =>
    payload !== null && (payload.tsv === normalized || payload.tsv === stripped)
  const given = rawMime ? readCopiedCells(rawMime) : null
  if (isText(given)) return given
  return isText(lastCopied) ? lastCopied : null
}

/** Builds both TSV interchange text (displayed values) and Maps formula-preserving metadata for a range. */
export function buildRangeCopy(
  visibleRows: readonly VisibleGridRow[],
  dataCols: readonly string[],
  range: CellRange,
  values: GridValues,
  dates: ReadonlyMap<string, MapDates>,
  today: Date,
  rowMode: RowDates,
): MapsCellClipboardPayload {
  const { r0, r1, c0, c1 } = normalizeRange(range)
  const cells: CopiedCellItem[][] = []
  for (let r = r0; r <= r1; r++) {
    const row = visibleRows[r]
    if (!row) continue
    const outRow: CopiedCellItem[] = []
    for (let c = c0; c <= c1; c++) {
      const col = dataCols[c]
      if (!col) continue
      if (col === 'start' || col === 'end') {
        if (row.heading) {
          outRow.push({ displayed: '' })
        } else {
          const d = dates.get(row.id)
          const iso = col === 'start' ? d?.start : d?.end
          const displayed = iso ? rowDay(iso, today, rowMode) : ''
          outRow.push({ displayed, ...(iso ? { dateIso: iso } : {}) })
        }
      } else {
        const colId = col.slice(2)
        const own = row.node.cells?.[colId]
        const displayed = values.shown(row.id, colId)
        outRow.push({ displayed, ...(own !== undefined && isFormula(own) ? { formula: own } : {}) })
      }
    }
    cells.push(outRow)
  }
  const tsv = serializeTsv(cells.map((r) => r.map((item) => item.displayed)))
  return { version: 1, tsv, cells }
}

// ── Validation & atomic application ──────────────────────────────────────

export type BulkCellEdit =
  | { kind: 'cell'; nodeId: string; columnId: string; value: string }
  | { kind: 'date'; nodeId: string; field: 'start' | 'end'; key: string | null }

type BulkPlanResult =
  | { ok: true; edits: BulkCellEdit[]; cellCount: number; rowCount: number }
  | { ok: false; error: string }

function rowName(row: VisibleGridRow): string {
  return row.node.text.trim() || (row.heading ? 'Untitled box' : 'Untitled item')
}

function validateCellWrite(
  partCols: readonly MapGridColumn[],
  row: VisibleGridRow,
  col: string,
  rawText: string,
  now: Date,
  rich?: CopiedCellItem,
): { ok: true; edit: BulkCellEdit | null } | { ok: false; error: string } {
  if (col === 'start' || col === 'end') {
    if (row.heading) {
      if (rawText.trim() === '' && !rich?.dateIso) return { ok: true, edit: null }
      return { ok: false, error: `Can’t set dates on heading row “${rowName(row)}”.` }
    }
    if (row.node.taskId !== undefined) {
      return { ok: false, error: `Can’t edit dates on linked task “${rowName(row)}” — edit them in the task.` }
    }
    if (rich?.dateIso) {
      return { ok: true, edit: { kind: 'date', nodeId: row.id, field: col, key: rich.dateIso } }
    }
    const parsed = parseFollowupInput(rawText, now, 'future')
    if (parsed.kind === 'invalid') {
      const label = col === 'start' ? 'Start' : 'End'
      return { ok: false, error: `Invalid date “${rawText.trim()}” in ${label}. ${DATE_TEXT_HINT}.` }
    }
    return { ok: true, edit: { kind: 'date', nodeId: row.id, field: col, key: parsed.kind === 'empty' ? null : keyOf(parsed.date) } }
  }

  const columnId = col.slice(2)
  const column = partCols.find((c) => c.id === columnId)
  if (!column) return { ok: false, error: 'Target column is no longer available.' }

  // Choose explicit formula from Maps clipboard only when destination columns are compatible.
  let text = rawText
  if (rich?.formula !== undefined) {
    const parsed = parseFormula(rich.formula, partCols)
    const selfRef = !row.heading && !isFormulaFault(parsed) && formulaColumns(parsed).includes(column.id)
    if (!isFormulaFault(parsed) && !selfRef && column.options === undefined) {
      text = rich.formula
    } else {
      text = rich.displayed
    }
  }

  if (text.length > MAP_CELL_MAX) {
    return { ok: false, error: `A cell value exceeds the ${MAP_CELL_MAX}-character limit.` }
  }

  if (column.options !== undefined) {
    const trimmed = text.trim()
    if (trimmed === '') return { ok: true, edit: { kind: 'cell', nodeId: row.id, columnId, value: '' } }
    if (trimmed.startsWith('=')) {
      return { ok: false, error: `Column “${column.name}” uses options and can’t hold formulas.` }
    }
    const idx = optionIndex(column, trimmed)
    if (idx < 0) {
      return { ok: false, error: `“${trimmed}” isn’t an option in column “${column.name}”.` }
    }
    return { ok: true, edit: { kind: 'cell', nodeId: row.id, columnId, value: column.options[idx] ?? trimmed } }
  }

  if (isFormula(text)) {
    const parsed = parseFormula(text, partCols)
    if (isFormulaFault(parsed)) {
      return { ok: false, error: `Unsupported formula “${text.trim()}”: ${parsed.fault}.` }
    }
    if (!row.heading && formulaColumns(parsed).includes(column.id)) {
      return { ok: false, error: `Unsupported formula “${text.trim()}”: Refers to itself.` }
    }
  }

  return { ok: true, edit: { kind: 'cell', nodeId: row.id, columnId, value: text } }
}

/** Validates filling every cell in `range` with one `rawValue` before committing anything. */
export function validateBulkFill(
  part: MapNode,
  visibleRows: readonly VisibleGridRow[],
  dataCols: readonly string[],
  range: CellRange,
  rawValue: string,
  now: Date = new Date(),
): BulkPlanResult {
  const { r0, r1, c0, c1 } = normalizeRange(range)
  const partCols = columnsOf(part)
  const edits: BulkCellEdit[] = []
  const touchedRows = new Set<string>()
  for (let r = r0; r <= r1; r++) {
    const row = visibleRows[r]
    if (!row) return { ok: false, error: 'Selection is out of bounds.' }
    for (let c = c0; c <= c1; c++) {
      const col = dataCols[c]
      if (!col) return { ok: false, error: 'Selection is out of bounds.' }
      const checked = validateCellWrite(partCols, row, col, rawValue, now)
      if (!checked.ok) return checked
      if (checked.edit) {
        edits.push(checked.edit)
        touchedRows.add(row.id)
      }
    }
  }
  return { ok: true, edits, cellCount: edits.length, rowCount: touchedRows.size }
}

/** Validates clearing every cell in `range` (never deletes rows; restores column formulas on overrides). */
export function validateBulkClear(
  part: MapNode,
  visibleRows: readonly VisibleGridRow[],
  dataCols: readonly string[],
  range: CellRange,
): BulkPlanResult {
  return validateBulkFill(part, visibleRows, dataCols, range, '')
}

/** Validates restoring column formulas on all overridden cells in `range`. */
export function validateBulkRestoreFormula(
  part: MapNode,
  visibleRows: readonly VisibleGridRow[],
  dataCols: readonly string[],
  range: CellRange,
): BulkPlanResult {
  const { r0, r1, c0, c1 } = normalizeRange(range)
  const edits: BulkCellEdit[] = []
  const touchedRows = new Set<string>()
  for (let r = r0; r <= r1; r++) {
    const row = visibleRows[r]
    if (!row) continue
    for (let c = c0; c <= c1; c++) {
      const col = dataCols[c]
      if (!col || !col.startsWith('c:')) continue
      const columnId = col.slice(2)
      if (isFormulaOverride(part, row.node, columnId) !== null) {
        edits.push({ kind: 'cell', nodeId: row.id, columnId, value: '' })
        touchedRows.add(row.id)
      }
    }
  }
  return { ok: true, edits, cellCount: edits.length, rowCount: touchedRows.size }
}

/**
 * Validates pasting clipboard TSV (and optional Maps rich payload) into `range`:
 * - A single pasted value (1×1) fills the entire selection.
 * - A multi-cell block (`R × C`) pastes starting at a single active cell, OR
 *   into a selection of the exact same shape (`R × C`).
 * - Refuses out-of-bounds blocks, mismatched multi-cell shapes, invalid dates,
 *   invalid options, heading-row dates, protected task dates, and unsupported
 *   formulas before any write happens.
 */
export function validateBulkPaste(
  part: MapNode,
  visibleRows: readonly VisibleGridRow[],
  dataCols: readonly string[],
  range: CellRange,
  tsvText: string,
  richPayload: MapsCellClipboardPayload | null = null,
  now: Date = new Date(),
): BulkPlanResult {
  const grid = parseTsvClipboard(tsvText)
  if (grid.length === 0 || (grid[0]?.length ?? 0) === 0) {
    return { ok: false, error: 'Nothing to paste.' }
  }
  const srcRows = grid.length
  const srcCols = grid[0]?.length ?? 0
  const norm = normalizeRange(range)
  const selRows = norm.r1 - norm.r0 + 1
  const selCols = norm.c1 - norm.c0 + 1
  const partCols = columnsOf(part)

  const singleValue = srcRows === 1 && srcCols === 1
  if (!singleValue && (selRows > 1 || selCols > 1) && (selRows !== srcRows || selCols !== srcCols)) {
    return {
      ok: false,
      error: `Pasted block (${srcRows}×${srcCols}) doesn’t match selection (${selRows}×${selCols}). Select one starting cell or a matching range.`,
    }
  }

  const targetRows = singleValue ? selRows : srcRows
  const targetCols = singleValue ? selCols : srcCols
  if (norm.r0 + targetRows > visibleRows.length) {
    const avail = visibleRows.length - norm.r0
    return {
      ok: false,
      error: `Pasted data needs ${targetRows} rows, but only ${avail} visible ${avail === 1 ? 'row fits' : 'rows fit'} here.`,
    }
  }
  if (norm.c0 + targetCols > dataCols.length) {
    const avail = dataCols.length - norm.c0
    return {
      ok: false,
      error: `Pasted data needs ${targetCols} columns, but only ${avail} ${avail === 1 ? 'column fits' : 'columns fit'} here.`,
    }
  }

  const edits: BulkCellEdit[] = []
  const touchedRows = new Set<string>()
  for (let dr = 0; dr < targetRows; dr++) {
    const row = visibleRows[norm.r0 + dr]
    if (!row) return { ok: false, error: 'Paste destination is out of bounds.' }
    for (let dc = 0; dc < targetCols; dc++) {
      const col = dataCols[norm.c0 + dc]
      if (!col) return { ok: false, error: 'Paste destination is out of bounds.' }
      const sr = singleValue ? 0 : dr
      const sc = singleValue ? 0 : dc
      const rawVal = grid[sr]?.[sc] ?? ''
      const rich = richPayload?.cells[sr]?.[sc]
      const checked = validateCellWrite(partCols, row, col, rawVal, now, rich)
      if (!checked.ok) return checked
      if (checked.edit) {
        edits.push(checked.edit)
        touchedRows.add(row.id)
      }
    }
  }
  return { ok: true, edits, cellCount: edits.length, rowCount: touchedRows.size }
}

/** Applies a validated batch of cell and date edits to `doc` atomically (same `doc` when nothing changes). */
export function applyBulkCellEdits(doc: MapDoc, edits: readonly BulkCellEdit[]): MapDoc {
  if (edits.length === 0) return doc
  // Coalesce start & end date edits per row so both dates apply together via `normalDates`.
  const datePatches = new Map<string, { start?: string | null; end?: string | null }>()
  const cellEdits: Array<Extract<BulkCellEdit, { kind: 'cell' }>> = []
  for (const edit of edits) {
    if (edit.kind === 'cell') cellEdits.push(edit)
    else {
      const patch = datePatches.get(edit.nodeId) ?? {}
      patch[edit.field] = edit.key
      datePatches.set(edit.nodeId, patch)
    }
  }
  let next = doc
  for (const [nodeId, patch] of datePatches) {
    const cur = next.nodes.find((n) => n.id === nodeId)
    if (!cur) continue
    const start = 'start' in patch ? (patch.start ?? null) : (cur.start ?? null)
    const end = 'end' in patch ? (patch.end ?? null) : (cur.end ?? null)
    next = setNodeDates(next, nodeId, start, end)
  }
  for (const edit of cellEdits) {
    next = setCell(next, edit.nodeId, edit.columnId, edit.value)
  }
  return next
}
