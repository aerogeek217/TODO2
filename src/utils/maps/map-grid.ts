import {
  DEFAULT_COLUMN_NAME,
  MAP_CELL_MAX,
  MAP_COLUMN_LIMIT,
  MAP_COLUMN_NAME_MAX,
  MAP_FORMULA_MAX,
  MAP_GRID_COL_WIDTH_MAX,
  MAP_GRID_COL_WIDTH_MIN,
  MAP_OPTION_LIMIT,
  MAP_OPTION_MAX,
  isMapObjectRole,
  type MapBoardField,
  type MapDateColumnKey,
  type MapDoc,
  type MapFixedColumnKey,
  type MapGridColumn,
  type MapGridColumnNames,
  type MapGridColumnWidths,
  type MapNode,
} from '../../models/maps/map-doc'
import { formulaWithColumnRenamed, isFormula, storedFormula, tokenizeFormula } from './map-formula'
import { idMaker } from './map-ids'

/**
 * A part shown as a grid, pure: which parts are drawn as one, the rows a
 * grid draws, and its edits (each returns a new map, or the same one when
 * nothing changes, as `map-edits` does).
 *
 * A part with `form: 'grid'` is drawn as a grid unless a part above it is
 * one: inside a grid a part is a heading row, its own form ignored. A grid
 * has the columns Item, Start and End, then the part's added columns; an
 * item's text in an added column is its `cells[column id]`; a part inside
 * the grid has cells too, in its heading row. A part going back to its list
 * keeps its columns and its items' cells. What a cell shows — its text, or
 * a formula's result — is `map-cells.gridValues`.
 *
 * A column can have options: what its cells can say, in order. A cell's
 * text is one of them without regard to case or the space around it
 * (`optionIndex`); text that is none is kept and shown as it is.
 */

function nodeOf(doc: Pick<MapDoc, 'nodes'>, id: string): MapNode | undefined {
  return doc.nodes.find((n) => n.id === id)
}

/** The part whose grid draws node `id` (as a row): the outermost part above it shown as a grid; null when none is. */
export function gridOwnerOf(doc: Pick<MapDoc, 'nodes'>, id: string): string | null {
  let owner: string | null = null
  const seen = new Set<string>([id])
  for (let n = nodeOf(doc, id); n && n.parentId !== null && !seen.has(n.parentId);) {
    seen.add(n.parentId)
    n = nodeOf(doc, n.parentId)
    if (n?.role === 'part' && n.form === 'grid') owner = n.id
  }
  return owner
}

/** A row of a grid: an item, or a part inside it as a heading across the grid. */
export interface GridRow {
  node: MapNode
  /** How deep it is under the grid's part (0: one of its own children). */
  depth: number
  heading: boolean
  /** Its number, when its parent is a sequence. */
  step?: number
  /** It holds nodes (drawn or collapsed away). */
  hasChildren: boolean
}

/** The rows of one child of a grid's part: the child and, unless collapsed, everything under it, depth first. */
interface GridGroup {
  child: MapNode
  rows: GridRow[]
}

/**
 * The rows grid `part` draws (`kids`: every node's children in order), one
 * group per child of the part, in order. A node is drawn once.
 */
export function gridGroups(kids: ReadonlyMap<string | null, readonly MapNode[]>, part: MapNode): GridGroup[] {
  const drawn = new Set<string>([part.id])
  const walk = (node: MapNode, depth: number, out: GridRow[], step?: number) => {
    if (drawn.has(node.id)) return
    drawn.add(node.id)
    const children = (kids.get(node.id) ?? []).filter((c) => !drawn.has(c.id))
    out.push({ node, depth, heading: node.role === 'part', hasChildren: children.length > 0, ...(step !== undefined ? { step } : {}) })
    if (node.folded) return
    children.forEach((c, i) => walk(c, depth + 1, out, node.steps ? i + 1 : undefined))
  }
  return (kids.get(part.id) ?? []).flatMap((child, i) => {
    const rows: GridRow[] = []
    walk(child, 0, rows, part.steps ? i + 1 : undefined)
    return rows.length > 0 ? [{ child, rows }] : []
  })
}

/** Identifies a table column whose width can be resized: built-in (`item`, `start`, `end`) or added (`columnId`). */
export type GridColumnWidthKey = MapFixedColumnKey | { columnId: string }

/** Narrowest allowed width for `key` (canvas units). */
export function columnWidthMin(key: GridColumnWidthKey): number {
  return typeof key === 'string' ? MAP_GRID_COL_WIDTH_MIN[key] : MAP_GRID_COL_WIDTH_MIN.added
}

/** Clamps a table column width to usable whole canvas units for `key`. */
export function clampColumnWidth(key: GridColumnWidthKey, width: number): number {
  const min = columnWidthMin(key)
  return Math.round(Math.min(MAP_GRID_COL_WIDTH_MAX, Math.max(min, width)))
}

/** Stored width of column `key` on `part`, or undefined when auto-sized. */
export function columnWidthOf(part: Pick<MapNode, 'columns' | 'columnWidths'>, key: GridColumnWidthKey): number | undefined {
  if (typeof key === 'string') return part.columnWidths?.[key]
  return part.columns?.find((c) => c.id === key.columnId)?.width
}

/** `node` with its built-in `columnWidths` (empty: the key dropped). */
function withColumnWidths(node: MapNode, widths: MapGridColumnWidths): MapNode {
  const { columnWidths: _old, ...rest } = node
  void _old
  return Object.keys(widths).length === 0 ? rest : { ...rest, columnWidths: { ...widths } }
}

/** Sets or clears (`null`) the persisted width of a table's column `key` (clamped whole canvas units). */
export function setColumnWidth(doc: MapDoc, id: string, key: GridColumnWidthKey, width: number | null): MapDoc {
  const next = width === null || !Number.isFinite(width) ? null : clampColumnWidth(key, width)
  return withNode(doc, id, (n) => {
    if (n.role !== 'part') return n
    if (typeof key === 'string') {
      if ((n.columnWidths?.[key] ?? null) === next) return n
      const widths: MapGridColumnWidths = { ...(n.columnWidths ?? {}) }
      if (next === null) delete widths[key]
      else widths[key] = next
      return withColumnWidths(n, widths)
    }
    const cols = columnsOf(n)
    if (!cols.some((c) => c.id === key.columnId && (c.width ?? null) !== next)) return n
    return withColumns(n, cols.map((c) => {
      if (c.id !== key.columnId) return c
      const { width: _old, ...rest } = c
      void _old
      return next === null ? rest : { ...rest, width: next }
    }))
  })
}

/** What the built-in columns are called until a table names its own. */
const FIXED_COLUMN_NAMES: Readonly<Record<MapFixedColumnKey, string>> = { item: 'Item', status: 'Status', type: 'Type', start: 'Start', end: 'End' }

/** What built-in column `key` is called in `part`'s table: the table's own name for it, else Item, Status, Type, Start or End. */
export function fixedColumnName(part: Pick<MapNode, 'columnNames'> | undefined, key: MapFixedColumnKey): string {
  return part?.columnNames?.[key] ?? FIXED_COLUMN_NAMES[key]
}

/**
 * Names built-in column `key` of part `id`'s table: trimmed, cut to `MAP_COLUMN_NAME_MAX`. Blank, or the name it
 * has anyway (Item, Start, End), takes the table's own name off.
 */
export function setFixedColumnName(doc: MapDoc, id: string, key: MapFixedColumnKey, name: string): MapDoc {
  const text = name.trim().slice(0, MAP_COLUMN_NAME_MAX)
  return withNode(doc, id, (n) => {
    const own = freeColumnName(text === '' ? FIXED_COLUMN_NAMES[key] : text, columnNames(n, key))
    const next = own === FIXED_COLUMN_NAMES[key] ? null : own
    if (n.role !== 'part' || (n.columnNames?.[key] ?? null) === next) return n
    const names: MapGridColumnNames = { ...(n.columnNames ?? {}) }
    if (next === null) delete names[key]
    else names[key] = next
    const { columnNames: _old, ...rest } = n
    void _old
    return Object.keys(names).length === 0 ? rest : { ...rest, columnNames: names }
  })
}

/** The date columns `part`'s table draws, in order: Start and End but for those it leaves out. */
export function dateColumnsOf(part: Pick<MapNode, 'hiddenColumns'>): MapDateColumnKey[] {
  return (['start', 'end'] as const).filter((k) => !part.hiddenColumns?.includes(k))
}

/** The status and type columns part `part`'s table draws, right after Item: none until they are shown. */
export function fieldColumnsOf(part: Pick<MapNode, 'fieldColumns'>): MapBoardField[] {
  return FIELD_COLUMNS.filter((k) => part.fieldColumns?.includes(k))
}

/** The columns that draw what an item has anyway, its status and its type: a table shows them once asked. */
export const FIELD_COLUMNS = ['status', 'type'] as const satisfies readonly MapBoardField[]
const isField = (k: HideableColumnKey): k is MapBoardField => k === 'status' || k === 'type'

/** A column whose cells are typed in: Start, End or an added column. */
export type CellColumnKey = MapDateColumnKey | { columnId: string }

/** A column a table can leave out: any but Item, the row itself. */
export type HideableColumnKey = CellColumnKey | MapBoardField

/** Part `part`'s added columns as drawn: those it does not leave out. */
export function shownColumnsOf(part: { columns?: readonly MapGridColumn[] }): readonly MapGridColumn[] {
  return (part.columns ?? []).filter((c) => !c.hidden)
}

/**
 * The columns a table leaves out, in runs: each run with the drawn column it comes just before (`before`:
 * `start`, `end` or an added column's id), or `null` for a run after the last drawn column. Item is always
 * drawn, so no run comes before it. Status and Type are not among them: a table without them leaves nothing out.
 */
export function hiddenColumnRuns(part: Pick<MapNode, 'columns' | 'hiddenColumns'>): { before: string | null; keys: CellColumnKey[] }[] {
  const order: { key: CellColumnKey; at: string; hidden: boolean }[] = [
    ...(['start', 'end'] as const).map((k) => ({ key: k, at: k as string, hidden: part.hiddenColumns?.includes(k) ?? false })),
    ...columnsOf(part).map((c) => ({ key: { columnId: c.id }, at: c.id, hidden: c.hidden === true })),
  ]
  const runs: { before: string | null; keys: CellColumnKey[] }[] = []
  let run: CellColumnKey[] = []
  for (const o of order) {
    if (o.hidden) run.push(o.key)
    else if (run.length > 0) {
      runs.push({ before: o.at, keys: run })
      run = []
    }
  }
  if (run.length > 0) runs.push({ before: null, keys: run })
  return runs
}

/** What column `key` is called in `part`'s table. */
export function hideableColumnName(part: Pick<MapNode, 'columns' | 'columnNames'>, key: HideableColumnKey): string {
  return typeof key === 'string' ? fixedColumnName(part, key) : columnsOf(part).find((c) => c.id === key.columnId)?.name ?? ''
}

/**
 * Leaves columns `keys` out of part `id`'s table, or draws them again. What they hold (the items' dates, the
 * cells, a formula, the statuses and types) is kept. Start and End both drawn is stored too (an empty list),
 * as a choice made.
 */
export function setColumnsHidden(doc: MapDoc, id: string, keys: readonly HideableColumnKey[], hidden: boolean): MapDoc {
  const dates = keys.filter((k): k is MapDateColumnKey => k === 'start' || k === 'end')
  const fields = keys.filter(isField)
  const ids = new Set(keys.flatMap((k) => (typeof k === 'string' ? [] : [k.columnId])))
  return withNode(doc, id, (n) => {
    if (n.role !== 'part') return n
    let next = n
    if (fields.some((k) => fieldColumnsOf(n).includes(k) === hidden)) {
      const { fieldColumns: _was, ...rest } = n
      void _was
      const left = FIELD_COLUMNS.filter((k) => (fields.includes(k) ? !hidden : n.fieldColumns?.includes(k)))
      next = left.length === 0 ? rest : { ...rest, fieldColumns: left }
    }
    if (dates.some((k) => (n.hiddenColumns?.includes(k) ?? false) !== hidden)) {
      const was = n.hiddenColumns ?? []
      next = { ...next, hiddenColumns: (['start', 'end'] as const).filter((k) => (dates.includes(k) ? hidden : was.includes(k))) }
    }
    if (columnsOf(n).some((c) => ids.has(c.id) && (c.hidden === true) !== hidden)) {
      next = withColumns(next, columnsOf(n).map((c) => {
        if (!ids.has(c.id) || (c.hidden === true) === hidden) return c
        if (hidden) return { ...c, hidden: true as const }
        const { hidden: _h, ...rest } = c
        void _h
        return rest
      }))
    }
    return next
  })
}

/** Something in part `id` has a date, or is a task (whose dates are its task's). */
function holdsDates(doc: Pick<MapDoc, 'nodes'>, id: string): boolean {
  const seen = new Set<string>([id])
  const queue = [id]
  for (const parent of queue) {
    for (const n of doc.nodes) {
      if (n.parentId !== parent || seen.has(n.id)) continue
      if (n.start !== undefined || n.end !== undefined || n.taskId !== undefined) return true
      seen.add(n.id)
      queue.push(n.id)
    }
  }
  return false
}

/** Part `node`'s added columns (none: empty). */
export function columnsOf(node: Pick<MapNode, 'columns'>): readonly MapGridColumn[] {
  return node.columns ?? []
}

/** Where `text` is among `column`'s options, without regard to case or the space around it; -1 when it is none of them. */
export function optionIndex(column: Pick<MapGridColumn, 'options'>, text: string): number {
  const want = text.trim().toLowerCase()
  return want === '' ? -1 : (column.options ?? []).findIndex((o) => o.toLowerCase() === want)
}

/** An option as stored: trimmed and cut to `MAP_OPTION_MAX`. */
function optionText(text: string): string {
  return text.trim().slice(0, MAP_OPTION_MAX).trim()
}

/** Options as stored: each trimmed and cut, none blank, each once without regard to case, the first `MAP_OPTION_LIMIT`. */
function storedOptions(options: readonly string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const o of options) {
    const text = optionText(o)
    const key = text.toLowerCase()
    if (text === '' || seen.has(key) || out.length >= MAP_OPTION_LIMIT) continue
    seen.add(key)
    out.push(text)
  }
  return out
}

/**
 * The texts the cells of column `columnId` hold down table `id`, each once
 * without regard to case, in the order its rows are read: what Options…
 * starts from on a column that has text and no options. Formulas are left
 * out, and a text longer than an option can be.
 */
export function foundOptions(doc: Pick<MapDoc, 'nodes'>, id: string, columnId: string): string[] {
  const kids = new Map<string, MapNode[]>()
  for (const n of doc.nodes) {
    if (n.parentId === null) continue
    const list = kids.get(n.parentId)
    if (list) list.push(n)
    else kids.set(n.parentId, [n])
  }
  const found: string[] = []
  const seen = new Set<string>([id])
  const walk = (parentId: string) => {
    const children = [...(kids.get(parentId) ?? [])].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
    for (const child of children) {
      if (seen.has(child.id) || isMapObjectRole(child.role)) continue
      seen.add(child.id)
      const stored = child.cells?.[columnId]
      const text = stored?.trim() ?? ''
      if (text !== '' && !isFormula(stored) && text.length <= MAP_OPTION_MAX) found.push(text)
      walk(child.id)
    }
  }
  walk(id)
  return storedOptions(found)
}

// ── Edits ────────────────────────────────────────────────────────────────

function withNode(doc: MapDoc, id: string, fn: (node: MapNode) => MapNode): MapDoc {
  const node = nodeOf(doc, id)
  if (!node) return doc
  const next = fn(node)
  return next === node ? doc : { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? next : n)) }
}

/** `node` with its columns `columns` (none: the key dropped). */
function withColumns(node: MapNode, columns: readonly MapGridColumn[]): MapNode {
  const { columns: _old, ...rest } = node
  void _old
  return columns.length === 0 ? rest : { ...rest, columns: [...columns] }
}

/** `node` with its cells `cells` (none: the key dropped). */
function withCells(node: MapNode, cells: Readonly<Record<string, string>>): MapNode {
  const { cells: _old, ...rest } = node
  void _old
  return Object.keys(cells).length === 0 ? rest : { ...rest, cells: { ...cells } }
}

/** The map with the cells under columns `ids` taken off every node. */
function withoutCells(doc: MapDoc, ids: ReadonlySet<string>): MapDoc {
  if (!doc.nodes.some((n) => n.cells && Object.keys(n.cells).some((k) => ids.has(k)))) return doc
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (!n.cells || !Object.keys(n.cells).some((k) => ids.has(k))) return n
      return withCells(n, Object.fromEntries(Object.entries(n.cells).filter(([k]) => !ids.has(k))))
    }),
  }
}

/**
 * Shows part `id` as a grid or as its list (its columns and cells stay either way). A part shown as a grid with
 * nothing chosen for its date columns yet, and no date in it, leaves Start and End out: a table is no schedule
 * until something in it has a date.
 */
export function setPartForm(doc: MapDoc, id: string, form: 'list' | 'grid'): MapDoc {
  return withNode(doc, id, (n) => {
    if (n.role !== 'part' || (n.form ?? 'list') === form) return n
    const { form: _old, ...rest } = n
    void _old
    if (form !== 'grid') return rest
    return n.hiddenColumns === undefined && !holdsDates(doc, id)
      ? { ...rest, form: 'grid', hiddenColumns: ['start', 'end'] }
      : { ...rest, form: 'grid' }
  })
}

/**
 * Part `id` as an item: its form, its columns and their cells go (an item
 * has no grid). The same map for a node that is no part, or has neither.
 */
export function withoutGrid(doc: MapDoc, id: string): MapDoc {
  const node = nodeOf(doc, id)
  if (!node || (node.form === undefined && node.columns === undefined && node.columnWidths === undefined && node.columnNames === undefined && node.hiddenColumns === undefined && node.fieldColumns === undefined)) return doc
  const gone = new Set(columnsOf(node).map((c) => c.id))
  const { form: _f, columns: _c, columnWidths: _w, columnNames: _n, hiddenColumns: _h, fieldColumns: _s, ...rest } = node
  void _f
  void _s
  void _c
  void _w
  void _n
  void _h
  return withoutCells({ ...doc, nodes: doc.nodes.map((n) => (n.id === id ? rest : n)) }, gone)
}

/** A column name as stored: trimmed, cut to `MAP_COLUMN_NAME_MAX`; blank = `Column`. */
function columnName(name: string): string {
  const t = name.trim()
  return t === '' ? DEFAULT_COLUMN_NAME : t.slice(0, MAP_COLUMN_NAME_MAX)
}

/** `name`, or, when one of `taken` is that name (whatever its case), the first free one numbered after it: `Cost 2`. */
export function freeColumnName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((t) => t.trim().toLowerCase()))
  let free = name
  for (let i = 2; used.has(free.toLowerCase()); i++) {
    const end = ` ${i}`
    free = `${name.slice(0, MAP_COLUMN_NAME_MAX - end.length).trimEnd()}${end}`
  }
  return free
}

/** Every name the columns of table `part` go by, but column `except`'s: its added columns', Item's, and the other built-in ones' where drawn. */
function columnNames(part: MapNode, except?: string): string[] {
  const fixed = (['item', ...fieldColumnsOf(part), ...dateColumnsOf(part)] as const).filter((k) => k !== except)
  return [...fixed.map((k) => fixedColumnName(part, k)), ...columnsOf(part).filter((c) => c.id !== except).map((c) => c.name)]
}

/** Adds a column named `name` after part `id`'s others; the map and the column's id (null: no such part, or it has `MAP_COLUMN_LIMIT`). */
export function addColumn(doc: MapDoc, id: string, name = DEFAULT_COLUMN_NAME): { doc: MapDoc; id: string | null } {
  const part = nodeOf(doc, id)
  if (!part || part.role !== 'part' || columnsOf(part).length >= MAP_COLUMN_LIMIT) return { doc, id: null }
  const column = { id: idMaker(doc, 'c')(), name: freeColumnName(columnName(name), columnNames(part)) }
  return { doc: withNode(doc, id, (n) => withColumns(n, [...columnsOf(n), column])), id: column.id }
}

/**
 * Renames column `columnId` of part `id` (blank: `Column`; a name another
 * column of the table has is numbered: `Cost 2`). The formulas of
 * the part's table that name the column — its columns' and its cells' — are
 * rewritten with the new name in the same edit, so they go on meaning it
 * (one that would grow past its limit is left as it was).
 */
export function renameColumn(doc: MapDoc, id: string, columnId: string, name: string): MapDoc {
  const part = nodeOf(doc, id)
  const cols = part ? columnsOf(part) : []
  const next = freeColumnName(columnName(name), part ? columnNames(part, columnId) : [])
  if (!part || !cols.some((c) => c.id === columnId && c.name !== next)) return doc
  const rewritten = (formula: string, max: number) => {
    const out = formulaWithColumnRenamed(formula, cols, columnId, next)
    return out.length > max ? formula : out
  }
  const ids = new Set(cols.map((c) => c.id))
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (n.id === id) {
        return withColumns(n, cols.map((c) => {
          const formula = c.formula === undefined ? undefined : rewritten(c.formula, MAP_FORMULA_MAX)
          return { ...c, ...(c.id === columnId ? { name: next } : {}), ...(formula !== undefined ? { formula } : {}) }
        }))
      }
      if (!n.cells) return n
      let cells: Record<string, string> | null = null
      for (const [key, text] of Object.entries(n.cells)) {
        if (!ids.has(key) || !isFormula(text)) continue
        const out = rewritten(text, MAP_CELL_MAX)
        if (out !== text) cells = { ...(cells ?? n.cells), [key]: out }
      }
      return cells ? withCells(n, cells) : n
    }),
  }
}

/**
 * Sets the formula of column `columnId` of part `id` from what was typed
 * (`map-formula.storedFormula`: its `=` added when left out), or takes it
 * off (null, or a blank one). The same map for one past `MAP_FORMULA_MAX`,
 * and for a column with options: it has no formula.
 */
export function setColumnFormula(doc: MapDoc, id: string, columnId: string, formula: string | null): MapDoc {
  const blank = formula === null || formula.trim().replace(/^=/, '').trim() === ''
  const next = blank ? null : storedFormula(formula)
  if (!blank && next === null) return doc
  return withNode(doc, id, (n) => {
    const cols = columnsOf(n)
    if (n.role !== 'part' || !cols.some((c) => c.id === columnId && (c.formula ?? null) !== next && (next === null || c.options === undefined))) return n
    return withColumns(n, cols.map((c) => {
      if (c.id !== columnId) return c
      const { formula: _old, ...rest } = c
      void _old
      return next === null ? rest : { ...rest, formula: next }
    }))
  })
}

/** `column` with its options `options` (none: the key dropped). */
function withOptions(column: MapGridColumn, options: readonly string[]): MapGridColumn {
  const { options: _old, ...rest } = column
  void _old
  return options.length === 0 ? rest : { ...rest, options: [...options] }
}

/**
 * Sets the options of column `columnId` of part `id`, in the order given
 * (`storedOptions`), or takes them off (null, or none): an option added,
 * removed or moved. The cells are left as they are: one holding an option
 * that is gone shows its text still. The same map for a column with a
 * formula: it has no options.
 */
export function setColumnOptions(doc: MapDoc, id: string, columnId: string, options: readonly string[] | null): MapDoc {
  const next = options === null ? [] : storedOptions(options)
  return withNode(doc, id, (n) => {
    const cols = columnsOf(n)
    const column = cols.find((c) => c.id === columnId)
    if (n.role !== 'part' || !column || column.formula !== undefined) return n
    const was = column.options ?? []
    if (was.length === next.length && was.every((o, i) => o === next[i])) return n
    return withColumns(n, cols.map((c) => (c.id === columnId ? withOptions(c, next) : c)))
  })
}

/**
 * Renames option `from` of column `columnId` of part `id` to `to`, and with
 * it, in the same edit, every cell that holds it and every color rule of
 * the column whose value it is. With `base` the column's options are set to
 * that list first (the list Options… found, not yet stored). The same map
 * when `from` is no option, `to` is blank or another option's name, or
 * nothing would change.
 */
export function renameColumnOption(doc: MapDoc, id: string, columnId: string, from: string, to: string, base?: readonly string[]): MapDoc {
  const seeded = base ? setColumnOptions(doc, id, columnId, base) : doc
  const column = columnsOf(nodeOf(seeded, id) ?? {}).find((c) => c.id === columnId)
  const name = optionText(to)
  const at = column ? optionIndex(column, from) : -1
  const was = column?.options?.[at]
  if (!column || was === undefined || name === '' || was === name) return doc
  const other = optionIndex(column, name)
  if (other >= 0 && other !== at) return doc
  const old = was.toLowerCase()
  const renamed = (c: MapGridColumn): MapGridColumn => {
    const next = withOptions(c, (c.options ?? []).map((o, i) => (i === at ? name : o)))
    if (c.colors?.kind !== 'rules' || !c.colors.rules.some((r) => r.value.trim().toLowerCase() === old)) return next
    return { ...next, colors: { kind: 'rules', rules: c.colors.rules.map((r) => (r.value.trim().toLowerCase() === old ? { ...r, value: name } : r)) } }
  }
  return {
    ...seeded,
    nodes: seeded.nodes.map((n) => {
      if (n.id === id) return withColumns(n, columnsOf(n).map((c) => (c.id === columnId ? renamed(c) : c)))
      const text = n.cells?.[columnId]
      if (text === undefined || text.trim().toLowerCase() !== old || text === name) return n
      return withCells(n, { ...n.cells, [columnId]: name })
    }),
  }
}

/** Moves column `columnId` of part `id` one place left (-1) or right (1), past hidden columns; the same map at an end. */
export function moveColumn(doc: MapDoc, id: string, columnId: string, delta: -1 | 1): MapDoc {
  return withNode(doc, id, (n) => {
    const cols = [...columnsOf(n)]
    const i = cols.findIndex((c) => c.id === columnId)
    const a = cols[i]
    if (i < 0 || !a) return n
    // A drawn column moves past the hidden ones beside it, to the other side of the next drawn column.
    let j = i + delta
    while (!a.hidden && cols[j]?.hidden) j += delta
    if (!cols[j]) return n
    cols.splice(i, 1)
    cols.splice(j, 0, a)
    return withColumns(n, cols)
  })
}

/** One formula in a table that references a column (found via parsed column tokens, never substring matching). */
export interface ColumnFormulaReference {
  kind: 'column' | 'cell'
  /** Human-readable location (column name, or row title + column name). */
  location: string
  formula: string
}

/**
 * Lists every column formula and cell formula inside table `partId` that
 * references `columnId`, using parsed tokens so similarly named columns
 * (e.g. `Rate` vs `Rating`) never trigger false warnings.
 */
export function columnFormulaReferences(doc: Pick<MapDoc, 'nodes'>, partId: string, columnId: string): ColumnFormulaReference[] {
  const part = nodeOf(doc, partId)
  if (!part || part.role !== 'part') return []
  const cols = columnsOf(part)
  if (!cols.some((c) => c.id === columnId)) return []
  const colNameById = new Map(cols.map((c) => [c.id, c.name]))
  const refsColumn = (text: string) => tokenizeFormula(text, cols).some((t) => t.kind === 'column' && t.id === columnId)
  const out: ColumnFormulaReference[] = []
  for (const col of cols) {
    if (col.id === columnId || col.formula === undefined) continue
    if (refsColumn(col.formula)) out.push({ kind: 'column', location: `Column “${col.name}”`, formula: col.formula })
  }
  const kids = new Map<string, MapNode[]>()
  for (const n of doc.nodes) {
    if (n.parentId === null) continue
    const list = kids.get(n.parentId)
    if (list) list.push(n)
    else kids.set(n.parentId, [n])
  }
  const seen = new Set<string>([partId])
  const walk = (parentId: string) => {
    const children = [...(kids.get(parentId) ?? [])].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
    for (const child of children) {
      if (seen.has(child.id) || isMapObjectRole(child.role)) continue
      seen.add(child.id)
      if (child.cells) {
        for (const col of cols) {
          if (col.id === columnId) continue
          const text = child.cells[col.id]
          if (text !== undefined && isFormula(text) && refsColumn(text)) {
            const rowName = child.text.trim() || (child.role === 'part' ? 'Untitled box' : 'Untitled item')
            out.push({ kind: 'cell', location: `${rowName} · ${colNameById.get(col.id) ?? col.name}`, formula: text })
          }
        }
      }
      walk(child.id)
    }
  }
  walk(partId)
  return out
}

/** Removes column `columnId` of part `id`, and every cell under it, in one edit. */
export function removeColumn(doc: MapDoc, id: string, columnId: string): MapDoc {
  const part = nodeOf(doc, id)
  if (!part || !columnsOf(part).some((c) => c.id === columnId)) return doc
  const next = withNode(doc, id, (n) => withColumns(n, columnsOf(n).filter((c) => c.id !== columnId)))
  return withoutCells(next, new Set([columnId]))
}

/**
 * Sets node `id`'s text in column `columnId` (cut to `MAP_CELL_MAX`); blank
 * clears it, which in an item's row brings the column's formula back. An
 * item has cells, and so has a part (its heading row in a grid); an object
 * has none.
 */
export function setCell(doc: MapDoc, id: string, columnId: string, text: string): MapDoc {
  const value = text.trim() === '' ? undefined : text.slice(0, MAP_CELL_MAX)
  return withNode(doc, id, (n) => {
    if (isMapObjectRole(n.role) || n.cells?.[columnId] === value) return n
    const cells = { ...(n.cells ?? {}) }
    if (value === undefined) delete cells[columnId]
    else cells[columnId] = value
    return withCells(n, cells)
  })
}
