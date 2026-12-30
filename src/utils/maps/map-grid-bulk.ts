import { MAP_CELL_MAX, MAP_NODE_LIMIT, MAP_TEXT_MAX, type MapBoardField, type MapDoc, type MapNode } from '../../models/maps/map-doc'
import type { RowDates } from '../row-dates'
import { registerModuleReset } from '../module-reset'
import { formulaColumns, isFormula, isFormulaFault, parseFormula } from './map-formula'
import type { BoardFacts } from './map-board'
import { isFormulaOverride, type GridValues } from './map-cells'
import { readMapDate } from './map-date-text'
import { DATE_TEXT_HINT, isDayKey, keyOf, rowDay, type MapDates } from './map-dates'
import { addNode, setNodeDates, setNodeFolded, setNodeKind, setNodeText, setNodesStatus } from './map-edits'
import { columnsOf, dateColumnsOf, fieldColumnsOf, fixedColumnName, optionIndex, setCell, shownColumnsOf } from './map-grid'
import { childrenOf } from './outline'
import { emptyLeaf } from './outline-edits'
import { oneLine } from './outline-paste'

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
  | { kind: 'field'; nodeId: string; field: MapBoardField; id: number | null }

/** Rows a paste adds: under `parentId`, from its `index`th place (none: last), a row per entry of `texts` (its words). Edits name them by `newRowId`. */
interface AddedRows {
  parentId: string
  index?: number
  texts: string[]
}

/** What the edits of a plan call the `i`th row it adds, until the row has an id. */
const newRowId = (i: number): string => `+${i}`

type BulkPlanResult =
  | { ok: true; edits: BulkCellEdit[]; cellCount: number; rowCount: number; added?: AddedRows }
  | { ok: false; error: string }

function rowName(row: VisibleGridRow): string {
  return row.node.text.trim() || (row.heading ? 'Untitled box' : 'Untitled item')
}

function validateCellWrite(
  part: Pick<MapNode, 'columns' | 'columnNames'>,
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
    const parsed = readMapDate(rawText, now, col, row.node)
    if (parsed.kind === 'invalid') {
      const label = fixedColumnName(part, col)
      return { ok: false, error: `Invalid date “${rawText.trim()}” in ${label}. ${DATE_TEXT_HINT}.` }
    }
    return { ok: true, edit: { kind: 'date', nodeId: row.id, field: col, key: parsed.kind === 'empty' ? null : keyOf(parsed.date) } }
  }

  const columnId = col.slice(2)
  const partCols = columnsOf(part)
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
  const edits: BulkCellEdit[] = []
  const touchedRows = new Set<string>()
  for (let r = r0; r <= r1; r++) {
    const row = visibleRows[r]
    if (!row) return { ok: false, error: 'Selection is out of bounds.' }
    for (let c = c0; c <= c1; c++) {
      const col = dataCols[c]
      if (!col) return { ok: false, error: 'Selection is out of bounds.' }
      const checked = validateCellWrite(part, row, col, rawValue, now)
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
 * - Rows past the last one drawn are new rows, last in the table (`added`).
 * - Refuses blocks wider than the table, more rows than a map holds, mismatched multi-cell shapes, invalid dates,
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

  const singleValue = srcRows === 1 && srcCols === 1
  if (!singleValue && (selRows > 1 || selCols > 1) && (selRows !== srcRows || selCols !== srcCols)) {
    return {
      ok: false,
      error: `Pasted block (${srcRows}×${srcCols}) doesn’t match selection (${selRows}×${selCols}). Select one starting cell or a matching range.`,
    }
  }

  const targetRows = singleValue ? selRows : srcRows
  const targetCols = singleValue ? selCols : srcCols
  if (norm.c0 + targetCols > dataCols.length) return tooWide(targetCols, dataCols.length - norm.c0)
  // Blank rows at the block's end add none.
  const filled = singleValue ? targetRows : grid.findLastIndex((r) => r.some((v) => v.trim() !== '')) + 1
  const newRows = Math.max(0, norm.r0 + filled - visibleRows.length)
  if (newRows > MAP_NODE_LIMIT) return TOO_MANY_ROWS

  const edits: BulkCellEdit[] = []
  const touchedRows = new Set<string>()
  for (let dr = 0; dr < targetRows; dr++) {
    const past = norm.r0 + dr - visibleRows.length
    if (past >= newRows) break
    const row = visibleRows[norm.r0 + dr] ?? newRow(past, '')
    for (let dc = 0; dc < targetCols; dc++) {
      const col = dataCols[norm.c0 + dc]
      if (!col) return { ok: false, error: 'Paste destination is out of bounds.' }
      const sr = singleValue ? 0 : dr
      const sc = singleValue ? 0 : dc
      const rawVal = grid[sr]?.[sc] ?? ''
      const rich = richPayload?.cells[sr]?.[sc]
      const checked = validateCellWrite(part, row, col, rawVal, now, rich)
      if (!checked.ok) return checked
      if (checked.edit) {
        edits.push(checked.edit)
        touchedRows.add(row.id)
      }
    }
  }
  return {
    ok: true, edits, cellCount: edits.length, rowCount: touchedRows.size,
    ...(newRows > 0 ? { added: { parentId: part.id, texts: Array<string>(newRows).fill('') } } : {}),
  }
}

const TOO_MANY_ROWS = { ok: false, error: 'There’s no room for this many rows. Try a smaller paste.' } as const

function tooWide(needs: number, fits: number): { ok: false; error: string } {
  return { ok: false, error: `Pasted data needs ${needs} columns, but only ${fits} ${fits === 1 ? 'column fits' : 'columns fit'} here.` }
}

/** A row not in the map yet, as the checks read one. */
function newRow(i: number, text: string): VisibleGridRow {
  const id = newRowId(i)
  return { id, node: { id, parentId: null, order: 0, role: 'item', text }, heading: false }
}

/** The status or type called `text` (blank: none), or why there is none. */
export function readField(field: MapBoardField, text: string, facts: Pick<BoardFacts, 'statuses' | 'kinds'>): { ok: true; id: number | null } | { ok: false; error: string } {
  const want = text.trim().toLowerCase()
  if (want === '') return { ok: true, id: null }
  const list: readonly { id?: number; name: string }[] = field === 'status' ? facts.statuses : facts.kinds
  const id = list.find((x) => x.name.trim().toLowerCase() === want)?.id
  return id === undefined ? { ok: false, error: `“${text.trim()}” isn’t a ${field}.` } : { ok: true, id }
}

/** A tab after words. */
const CELL_TAB = /\S[^\S\t]*\t/
/** A list's marker and the tab after it, as a word processor copies a list. */
const MARKER_TAB = /^\s*(?:[-–*•+‣◦▪§·o]|\d{1,3}[.)])\t+/

/** Whether `text` is rows of a spreadsheet: a tab between words, not only before them or after a list's marker. */
export function isTableText(text: string): boolean {
  return text.split(/\r\n?|\n/).some((line) => CELL_TAB.test(line.replace(MARKER_TAB, '')))
}

/**
 * Plans spreadsheet rows pasted into the Item cell of row `rowId` of table
 * `part`: a new row each (one blank throughout is passed over), its first
 * value the item's words, the rest its cells from the first column drawn.
 * They go after the row, or first in a heading row's box; a blank row takes
 * the first of them. The values are held to a cell paste's rules, and
 * nothing is planned in part.
 */
export function planItemPaste(doc: MapDoc, part: MapNode, rowId: string, text: string, facts: Pick<BoardFacts, 'statuses' | 'kinds'>, now: Date = new Date()): BulkPlanResult & { into?: string } {
  const row = doc.nodes.find((n) => n.id === rowId)
  if (!row || row.parentId === null) return { ok: false, error: 'Nothing to paste.' }
  const grid = parseTsvClipboard(text).filter((r) => r.some((v) => v.trim() !== ''))
  const fields = fieldColumnsOf(part)
  const cols = [...fields, ...dateColumnsOf(part), ...shownColumnsOf(part).map((c) => `c:${c.id}`)]
  const width = grid.reduce((m, r) => Math.max(m, r.findLastIndex((v) => v.trim() !== '') + 1), 0)
  if (width > cols.length + 1) return tooWide(width, cols.length + 1)
  const into = row.role === 'item' && emptyLeaf(doc, row) ? row.id : undefined
  if (grid.length - (into ? 1 : 0) > MAP_NODE_LIMIT) return TOO_MANY_ROWS

  const edits: BulkCellEdit[] = []
  const texts: string[] = []
  for (const values of grid) {
    const words = oneLine(values[0] ?? '').trim()
    if (words.length > MAP_TEXT_MAX) return { ok: false, error: `An item’s words exceed the ${MAP_TEXT_MAX.toLocaleString('en-US')}-character limit.` }
    const target = newRow(texts.length, words)
    texts.push(words)
    for (const [i, col] of cols.entries()) {
      const value = values[i + 1] ?? ''
      if (value.trim() === '') continue
      const field = fields.find((f) => f === col)
      if (field) {
        const read = readField(field, value, facts)
        if (!read.ok) return read
        edits.push({ kind: 'field', nodeId: target.id, field, id: read.id })
        continue
      }
      const checked = validateCellWrite(part, target, col, value, now)
      if (!checked.ok) return checked
      if (checked.edit) edits.push(checked.edit)
    }
  }
  const at = row.role === 'part' ? { parentId: row.id, index: 0 } : { parentId: row.parentId, index: childrenOf(doc, row.parentId).findIndex((n) => n.id === row.id) + 1 }
  return { ok: true, edits, cellCount: edits.length, rowCount: texts.length, added: { ...at, texts }, ...(into ? { into } : {}) }
}

/** Applies a plan that adds rows, then its edits: the map after it, and the last row added or filled. `into`: the blank row that takes the first. */
export function applyRowPaste(doc: MapDoc, added: AddedRows, edits: readonly BulkCellEdit[], into?: string): { doc: MapDoc; last: string | null } {
  let next = setNodeFolded(doc, added.parentId, false)
  let last: string | null = null
  const ids = new Map<string, string>()
  added.texts.forEach((text, i) => {
    if (i === 0 && into !== undefined) {
      next = setNodeText(next, into, text)
      last = into
    } else {
      const at = added.index === undefined ? {} : { index: added.index + i - (into === undefined ? 0 : 1) }
      const out = addNode(next, { parentId: added.parentId, role: 'item', text, ...at })
      next = out.doc
      last = out.id ?? last
    }
    if (last !== null) ids.set(newRowId(i), last)
  })
  return { doc: applyBulkCellEdits(next, edits.map((e) => ({ ...e, nodeId: ids.get(e.nodeId) ?? e.nodeId }))), last }
}

/** Applies a validated batch of cell and date edits to `doc` atomically (same `doc` when nothing changes). */
export function applyBulkCellEdits(doc: MapDoc, edits: readonly BulkCellEdit[]): MapDoc {
  if (edits.length === 0) return doc
  // Coalesce start & end date edits per row so both dates apply together via `normalDates`.
  const datePatches = new Map<string, { start?: string | null; end?: string | null }>()
  const cellEdits: Array<Extract<BulkCellEdit, { kind: 'cell' }>> = []
  for (const edit of edits) {
    if (edit.kind === 'cell') cellEdits.push(edit)
    else if (edit.kind === 'date') {
      const patch = datePatches.get(edit.nodeId) ?? {}
      patch[edit.field] = edit.key
      datePatches.set(edit.nodeId, patch)
    }
  }
  let next = doc
  for (const edit of edits) {
    if (edit.kind !== 'field') continue
    next = edit.field === 'status' ? setNodesStatus(next, [edit.nodeId], edit.id) : setNodeKind(next, edit.nodeId, edit.id)
  }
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
