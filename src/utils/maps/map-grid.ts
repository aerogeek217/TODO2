import {
  DEFAULT_COLUMN_NAME,
  MAP_CELL_MAX,
  MAP_COLUMN_LIMIT,
  MAP_COLUMN_NAME_MAX,
  MAP_FORMULA_MAX,
  type MapDoc,
  type MapGridColumn,
  type MapNode,
} from '../../models/maps/map-doc'
import { formulaWithColumnRenamed, isFormula, storedFormula } from './map-formula'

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

/** Part `node`'s added columns (none: empty). */
export function columnsOf(node: Pick<MapNode, 'columns'>): readonly MapGridColumn[] {
  return node.columns ?? []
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

/** Shows part `id` as a grid or as its list (its columns and cells stay either way). */
export function setPartForm(doc: MapDoc, id: string, form: 'list' | 'grid'): MapDoc {
  return withNode(doc, id, (n) => {
    if (n.role !== 'part' || (n.form ?? 'list') === form) return n
    const { form: _old, ...rest } = n
    void _old
    return form === 'grid' ? { ...rest, form: 'grid' } : rest
  })
}

/**
 * Part `id` as an item: its form, its columns and their cells go (an item
 * has no grid). The same map for a node that is no part, or has neither.
 */
export function withoutGrid(doc: MapDoc, id: string): MapDoc {
  const node = nodeOf(doc, id)
  if (!node || (node.form === undefined && node.columns === undefined)) return doc
  const gone = new Set(columnsOf(node).map((c) => c.id))
  const { form: _f, columns: _c, ...rest } = node
  void _f
  void _c
  return withoutCells({ ...doc, nodes: doc.nodes.map((n) => (n.id === id ? rest : n)) }, gone)
}

/** A column name as stored: trimmed, cut to `MAP_COLUMN_NAME_MAX`; blank = `Column`. */
function columnName(name: string): string {
  const t = name.trim()
  return t === '' ? DEFAULT_COLUMN_NAME : t.slice(0, MAP_COLUMN_NAME_MAX)
}

/** A column id no column of the map has: `c` and one past the highest such number. */
function freshColumnId(doc: Pick<MapDoc, 'nodes'>): string {
  let next = 1
  for (const n of doc.nodes) {
    for (const c of n.columns ?? []) {
      const k = /^c(\d+)$/.exec(c.id)?.[1]
      if (k !== undefined) next = Math.max(next, Number(k) + 1)
    }
  }
  return `c${next}`
}

/** Adds a column named `name` after part `id`'s others; the map and the column's id (null: no such part, or it has `MAP_COLUMN_LIMIT`). */
export function addColumn(doc: MapDoc, id: string, name = DEFAULT_COLUMN_NAME): { doc: MapDoc; id: string | null } {
  const part = nodeOf(doc, id)
  if (!part || part.role !== 'part' || columnsOf(part).length >= MAP_COLUMN_LIMIT) return { doc, id: null }
  const column = { id: freshColumnId(doc), name: columnName(name) }
  return { doc: withNode(doc, id, (n) => withColumns(n, [...columnsOf(n), column])), id: column.id }
}

/**
 * Renames column `columnId` of part `id` (blank: `Column`). The formulas of
 * the part's table that name the column — its columns' and its cells' — are
 * rewritten with the new name in the same edit, so they go on meaning it
 * (one that would grow past its limit is left as it was).
 */
export function renameColumn(doc: MapDoc, id: string, columnId: string, name: string): MapDoc {
  const next = columnName(name)
  const part = nodeOf(doc, id)
  const cols = part ? columnsOf(part) : []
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
 * off (null, or a blank one). The same map for one past `MAP_FORMULA_MAX`.
 */
export function setColumnFormula(doc: MapDoc, id: string, columnId: string, formula: string | null): MapDoc {
  const blank = formula === null || formula.trim().replace(/^=/, '').trim() === ''
  const next = blank ? null : storedFormula(formula)
  if (!blank && next === null) return doc
  return withNode(doc, id, (n) => {
    const cols = columnsOf(n)
    if (n.role !== 'part' || !cols.some((c) => c.id === columnId && (c.formula ?? null) !== next)) return n
    return withColumns(n, cols.map((c) => {
      if (c.id !== columnId) return c
      const { formula: _old, ...rest } = c
      void _old
      return next === null ? rest : { ...rest, formula: next }
    }))
  })
}

/** Moves column `columnId` of part `id` one place left (-1) or right (1); the same map at an end. */
export function moveColumn(doc: MapDoc, id: string, columnId: string, delta: -1 | 1): MapDoc {
  return withNode(doc, id, (n) => {
    const cols = [...columnsOf(n)]
    const i = cols.findIndex((c) => c.id === columnId)
    const j = i + delta
    const a = cols[i]
    const b = cols[j]
    if (i < 0 || !a || !b) return n
    cols[i] = b
    cols[j] = a
    return withColumns(n, cols)
  })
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
 * item has cells, and so has a part (its heading row in a grid); a timeline
 * has none.
 */
export function setCell(doc: MapDoc, id: string, columnId: string, text: string): MapDoc {
  const value = text.trim() === '' ? undefined : text.slice(0, MAP_CELL_MAX)
  return withNode(doc, id, (n) => {
    if (n.role === 'timeline' || n.cells?.[columnId] === value) return n
    const cells = { ...(n.cells ?? {}) }
    if (value === undefined) delete cells[columnId]
    else cells[columnId] = value
    return withCells(n, cells)
  })
}
