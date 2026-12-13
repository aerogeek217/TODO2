import { isMapObjectRole, type MapNode } from '../../models/maps/map-doc'
import {
  FORMULA_CYCLE,
  evaluateFormula,
  formulaDecimals,
  isFormula,
  isFormulaFault,
  parseFormula,
  roundTo,
  type FormulaFault,
  type FormulaNode,
  type FormulaScope,
  type FormulaValue,
} from './map-formula'
import { columnsOf } from './map-grid'

/**
 * What the cells of a table's added columns show, pure (`gridValues`).
 *
 * A cell shows its own text; or, when that text is a formula, what it works
 * out to; or, in an item's row whose own cell is blank, what the column's
 * formula works out to there. A box inside the table (a heading row) has
 * cells of its own and takes no column formula.
 *
 * A formula's names are the table's columns. `sum(Name)` in a heading row's
 * cell works across the item rows under that box, at any depth; anywhere
 * else, across every item row of the table, collapsed away or not. A cell
 * that is worked out can be named by another; one that leads back to itself
 * is a fault, as is every cell that names it.
 *
 * Worked-out numbers are shown with the decimals they need, two at most,
 * and the same number of them down a column; a formula that is `round(x,
 * digits)` asks for its own count.
 */

/** What a cell shows, and where it came from. */
type GridCell =
  | { kind: 'blank' }
  /** Its own text; `number` when the text is one. */
  | { kind: 'text'; text: string; number: number | null }
  /** A formula's result (`value` null: nothing, an empty cell), `from` the cell's own formula or its column's. */
  | { kind: 'result'; value: number | null; decimals?: number; from: 'cell' | 'column' }
  /** A formula that cannot be worked out, and why. */
  | { kind: 'fault'; reason: string; from: 'cell' | 'column' }

/** The cells of one table, worked out as they are asked for. */
export interface GridValues {
  /** The table's item rows, in reading order, collapsed away or not: what a function works across, and a color scale runs over. */
  items: readonly string[]
  /** What the cell of row `rowId` (an item or a box inside the table) in column `columnId` shows. */
  cell: (rowId: string, columnId: string) => GridCell
  /** The number in that cell, typed or worked out; null when it shows none. */
  number: (rowId: string, columnId: string) => number | null
  /** The cell as written in the table: its text, or its number with the column's decimals; a fault or nothing is blank. */
  shown: (rowId: string, columnId: string) => string
  /** How many decimals the worked-out numbers of column `columnId` are written with. */
  decimals: (columnId: string) => number
}

const BLANK: GridCell = { kind: 'blank' }

/** The most decimals a worked-out number shows unless its formula rounds it. */
const SHOWN_DECIMALS = 2

/**
 * The number a cell's text is: digits with an optional sign, decimal point
 * and commas between thousands (`12`, `-3.5`, `1,200`). Null for anything
 * else.
 */
export function cellNumber(text: string): number | null {
  const t = text.trim().replace(/^−/, '-')
  if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?$/.test(t) || !/\d/.test(t)) return null
  const n = Number(t.replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

/** The fewest decimals, `SHOWN_DECIMALS` at most, that write `value` as it rounds to that many. */
function decimalsOf(value: number): number {
  const full = roundTo(value, SHOWN_DECIMALS)
  for (let d = 0; d < SHOWN_DECIMALS; d++) if (roundTo(value, d) === full) return d
  return SHOWN_DECIMALS
}

/** `value` written with `decimals` decimals (never a negative zero). */
export function formatCellNumber(value: number, decimals: number): string {
  const text = roundTo(value, decimals).toFixed(decimals)
  return Number(text) === 0 ? text.replace(/^-/, '') : text
}

/** The number a formula reads from a cell: nothing from a blank or a cell that is no number, a fault passed on. */
function valueOf(cell: GridCell): FormulaValue {
  if (cell.kind === 'text') return cell.number
  if (cell.kind === 'result') return cell.value
  if (cell.kind === 'fault') return { fault: cell.reason }
  return null
}

/**
 * The values of grid `part` (`kids`: every node's children in order). Each
 * cell is worked out once, when first asked for.
 */
export function gridValues(kids: ReadonlyMap<string | null, readonly MapNode[]>, part: MapNode): GridValues {
  const columns = columnsOf(part)
  const columnById = new Map(columns.map((c) => [c.id, c]))
  /** Every row: the items and boxes under the table's box. */
  const rows = new Map<string, MapNode>()
  /** Every item row, in reading order: what a function works across from an item's row. */
  const items: string[] = []
  /** The item rows under each box inside the table: what a function works across from its heading row. */
  const under = new Map<string, string[]>()
  const walk = (node: MapNode, boxes: readonly string[]) => {
    for (const child of kids.get(node.id) ?? []) {
      if (child.id === part.id || rows.has(child.id) || isMapObjectRole(child.role)) continue
      rows.set(child.id, child)
      if (child.role === 'part') {
        under.set(child.id, [])
        walk(child, [...boxes, child.id])
      } else {
        items.push(child.id)
        for (const box of boxes) under.get(box)?.push(child.id)
        walk(child, boxes)
      }
    }
  }
  walk(part, [])

  const read = new Map<string, FormulaNode | FormulaFault>()
  const parse = (formula: string) => {
    let node = read.get(formula)
    if (node === undefined) {
      node = parseFormula(formula, columns)
      read.set(formula, node)
    }
    return node
  }

  const cells = new Map<string, GridCell>()
  /** The cells being worked out now: one met again leads back to itself. */
  const working = new Set<string>()
  const across = new Map<string, readonly FormulaValue[]>()

  const cell = (rowId: string, columnId: string): GridCell => {
    const key = `${rowId}\n${columnId}`
    const known = cells.get(key)
    if (known) return known
    const node = rows.get(rowId)
    const column = columnById.get(columnId)
    if (!node || !column) return BLANK
    const stored = node.cells?.[columnId]
    const own = stored !== undefined && stored.trim() !== '' ? stored : undefined
    let out: GridCell
    if (own !== undefined && !isFormula(own)) {
      out = { kind: 'text', text: own, number: cellNumber(own) }
    } else {
      const formula = own ?? (node.role === 'item' ? column.formula : undefined)
      if (formula === undefined) return BLANK
      const from = own !== undefined ? 'cell' : 'column'
      if (working.has(key)) return { kind: 'fault', reason: FORMULA_CYCLE, from }
      working.add(key)
      const parsed = parse(formula)
      if (isFormulaFault(parsed)) {
        out = { kind: 'fault', reason: parsed.fault, from }
      } else {
        const scope: FormulaScope = {
          cell: (id) => valueOf(cell(rowId, id)),
          rows: (id) => {
            const scopeKey = `${node.role === 'part' ? node.id : ''}\n${id}`
            let values = across.get(scopeKey)
            if (values === undefined) {
              values = (node.role === 'part' ? under.get(node.id) ?? [] : items).map((row) => valueOf(cell(row, id)))
              across.set(scopeKey, values)
            }
            return values
          },
        }
        const value = evaluateFormula(parsed, scope)
        if (isFormulaFault(value)) {
          out = { kind: 'fault', reason: value.fault, from }
        } else {
          const decimals = value === null ? undefined : formulaDecimals(parsed, scope)
          out = { kind: 'result', value, from, ...(decimals !== undefined ? { decimals } : {}) }
        }
      }
      working.delete(key)
    }
    cells.set(key, out)
    return out
  }

  const columnDecimals = new Map<string, number>()
  const decimals = (columnId: string): number => {
    const known = columnDecimals.get(columnId)
    if (known !== undefined) return known
    let most = 0
    for (const rowId of rows.keys()) {
      const c = cell(rowId, columnId)
      if (c.kind === 'result' && c.value !== null) most = Math.max(most, c.decimals ?? decimalsOf(c.value))
    }
    columnDecimals.set(columnId, most)
    return most
  }

  const number = (rowId: string, columnId: string): number | null => {
    const c = cell(rowId, columnId)
    return c.kind === 'text' ? c.number : c.kind === 'result' ? c.value : null
  }

  const shown = (rowId: string, columnId: string): string => {
    const c = cell(rowId, columnId)
    if (c.kind === 'text') return c.text
    if (c.kind === 'result' && c.value !== null) return formatCellNumber(c.value, decimals(columnId))
    return ''
  }

  return { items, cell, number, shown, decimals }
}
