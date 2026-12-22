import {
  DEFAULT_COLUMN_NAME,
  MAP_COLUMN_LIMIT,
  MAP_COLUMN_NAME_MAX,
  MAP_LINK_LIMIT,
  MAP_NODE_LIMIT,
  type MapBoard,
  type MapChart,
  type MapColumnColors,
  type MapCompare,
  type MapDoc,
  type MapGridColumn,
  type MapLink,
  type MapNode,
  type MapPoint,
} from '../../models/maps/map-doc'
import { setColumnColors } from './map-colors'
import { FORMULA_CYCLE, readColumnFormula } from './map-formula'
import { columnsOf, setColumnFormula, setColumnOptions, setColumnWidth } from './map-grid'

/**
 * Duplicating canvas selections and reusing column settings, pure over `MapDoc`.
 *
 * - Allocates fresh map-unique IDs for every copied node (`n#`), column (`c#`),
 *   and internal link (`l#`).
 * - Preserves widths, column widths, formulas, options, color rules, chart/board/
 *   comparison/timeline settings, folds, steps, dates, notes, and colors.
 * - Remaps descendants, cells, internal links (only when both ends are in the
 *   copied set), and view references (`reads`, chart/board/comparison column refs,
 *   a comparison's rows, timeline `shows.parts`) when the referenced source is copied in the same selection;
 *   a view copied alone keeps its original source.
 * - Follows Duplicate map's one-place rule for tasks: copies strip `taskId` while
 *   keeping the item's words, leaving the original task linked where it was.
 */

export interface DuplicateSelectionOptions {
  /** For tables in `rootIds`, copy only the table box and its column definitions/widths without child rows. */
  structureOnly?: boolean
  /** Explicit top-left canvas positions keyed by original root node id (default: offset `{ x: 40, y: 40 }`). */
  places?: ReadonlyMap<string, MapPoint>
  /**
   * Copies from these nodes and lines (a paste) instead of `doc`'s own. `foreign`: they are another map's, so what a
   * view reads and isn't copied with it is let go (its id may name something else here).
   */
  from?: Pick<MapDoc, 'nodes' | 'links'> & { foreign: boolean }
  /** The tasks that stay tasks in the copy: those on no map once it is made (a move). Default: none. */
  keepTask?: (taskId: number) => boolean
}

interface DuplicateSelectionResult {
  doc: MapDoc
  /** Newly created top-level root IDs, in the same order as the copied source roots. */
  ids: string[]
  /** Optional user-facing notice when a limit refuses duplication. */
  notice?: string
}

/** Reusable column settings snapshot (formula, options, color rules, and width). */
export interface CopiedColumnTemplate {
  name: string
  formula?: string
  options?: string[]
  colors?: MapColumnColors
  width?: number
}

function makeIdAllocator(existing: Iterable<string>, prefix: string): () => string {
  const shape = new RegExp(`^${prefix}(\\d+)$`)
  const used = new Set<string>()
  let next = 1
  for (const id of existing) {
    used.add(id)
    const m = shape.exec(id)?.[1]
    if (m !== undefined) next = Math.max(next, Number(m) + 1)
  }
  return () => {
    while (used.has(`${prefix}${next}`)) next++
    const id = `${prefix}${next}`
    used.add(id)
    next++
    return id
  }
}

function cloneColors(colors: MapColumnColors | undefined): MapColumnColors | undefined {
  if (!colors) return undefined
  if (colors.kind === 'rules') return { kind: 'rules', rules: colors.rules.map((r) => ({ ...r })) }
  return { ...colors }
}

function cloneColumn(col: MapGridColumn, id: string, name = col.name): MapGridColumn {
  return {
    id,
    name,
    ...(col.formula !== undefined ? { formula: col.formula } : {}),
    ...(col.options !== undefined ? { options: [...col.options] } : {}),
    ...(col.colors !== undefined ? { colors: cloneColors(col.colors) } : {}),
    ...(col.width !== undefined ? { width: col.width } : {}),
    ...(col.hidden ? { hidden: true as const } : {}),
  }
}

/** Collects all existing column IDs across every node in `doc`. */
function allColumnIds(doc: Pick<MapDoc, 'nodes'>): string[] {
  const out: string[] = []
  for (const n of doc.nodes) {
    for (const c of n.columns ?? []) out.push(c.id)
  }
  return out
}

/** Duplicates the selected top-level canvas nodes `rootIds` in one pure edit. */
export function duplicateSelection(
  doc: MapDoc,
  rootIds: readonly string[],
  opts: DuplicateSelectionOptions = {},
): DuplicateSelectionResult {
  const source = opts.from ?? doc
  const foreign = opts.from?.foreign === true
  const wanted = new Set(rootIds)
  const roots = source.nodes
    .filter((n) => wanted.has(n.id) && n.parentId === null && n.at !== undefined)
    .sort((a, b) => a.order - b.order)
  if (roots.length === 0) return { doc, ids: [] }

  const childrenByParent = new Map<string, MapNode[]>()
  for (const n of source.nodes) {
    if (n.parentId === null) continue
    const list = childrenByParent.get(n.parentId)
    if (list) list.push(n)
    else childrenByParent.set(n.parentId, [n])
  }
  for (const list of childrenByParent.values()) list.sort((a, b) => a.order - b.order)

  const toCopy: MapNode[] = []
  const copiedSet = new Set<string>()
  const walk = (node: MapNode, isRoot: boolean) => {
    if (copiedSet.has(node.id)) return
    copiedSet.add(node.id)
    toCopy.push(node)
    if (isRoot && opts.structureOnly && node.role === 'part' && node.form === 'grid') return
    for (const child of childrenByParent.get(node.id) ?? []) walk(child, false)
  }
  for (const r of roots) walk(r, true)

  if (doc.nodes.length + toCopy.length > MAP_NODE_LIMIT) {
    return { doc, ids: [], notice: `Can’t ${opts.from ? 'paste' : 'duplicate'}: a map can hold at most ${MAP_NODE_LIMIT} items.` }
  }

  const nextNodeId = makeIdAllocator(doc.nodes.map((n) => n.id), 'n')
  const nextColId = makeIdAllocator(allColumnIds(doc), 'c')
  const nextLinkId = makeIdAllocator(doc.links.map((l) => l.id), 'l')

  const nodeIdMap = new Map<string, string>()
  const colIdMap = new Map<string, string>()
  for (const n of toCopy) {
    nodeIdMap.set(n.id, nextNodeId())
    for (const col of n.columns ?? []) {
      colIdMap.set(col.id, nextColId())
    }
  }

  let nextTopOrder = doc.nodes.filter((n) => n.parentId === null).reduce((m, n) => Math.max(m, n.order + 1), 0)

  const copiedNodes: MapNode[] = toCopy.flatMap((n) => {
    // Every node copied was given an id above; one without is left out.
    const id = nodeIdMap.get(n.id)
    if (id === undefined) return []
    const isRoot = n.parentId === null
    const parentId = n.parentId === null ? null : (nodeIdMap.get(n.parentId) ?? null)
    const order = isRoot ? nextTopOrder++ : n.order

    // Strip taskId per Duplicate map's one-place rule (keep the item's words).
    const { taskId, ...untied } = n
    const base: Omit<MapNode, 'taskId'> & { taskId?: number } = taskId !== undefined && opts.keepTask?.(taskId) ? { ...untied, taskId } : untied

    const at = isRoot && n.at
      ? (opts.places?.get(n.id) ?? { x: Math.round(n.at.x + 40), y: Math.round(n.at.y + 40) })
      : undefined

    const columns = n.columns ? n.columns.map((c) => cloneColumn(c, colIdMap.get(c.id) ?? nextColId())) : undefined
    const columnWidths = n.columnWidths ? { ...n.columnWidths } : undefined
    const columnNames = n.columnNames ? { ...n.columnNames } : undefined
    const hiddenColumns = n.hiddenColumns ? [...n.hiddenColumns] : undefined

    let cells: Record<string, string> | undefined
    if (n.cells) {
      cells = {}
      for (const [k, v] of Object.entries(n.cells)) {
        cells[colIdMap.get(k) ?? k] = v
      }
    }

    const copiedSource = n.reads !== undefined && nodeIdMap.has(n.reads)
    const reads = n.reads !== undefined ? (copiedSource ? nodeIdMap.get(n.reads) : foreign ? undefined : n.reads) : undefined
    // What it picked are the columns of a table that isn't here.
    const picksKept = copiedSource || !foreign

    let chart: MapChart | undefined
    if (n.chart && picksKept) {
      const remapCol = (cid: string | undefined) => (cid !== undefined && copiedSource ? (colIdMap.get(cid) ?? cid) : cid)
      const x = remapCol(n.chart.x)
      const y = remapCol(n.chart.y)
      const colorBy = remapCol(n.chart.colorBy)
      const shadeBy = remapCol(n.chart.shadeBy)
      chart = {
        ...(x !== undefined ? { x } : {}),
        ...(y !== undefined ? { y } : {}),
        ...(colorBy !== undefined ? { colorBy } : {}),
        ...(n.chart.bands ? { bands: { ...n.chart.bands } } : {}),
        ...(shadeBy !== undefined ? { shadeBy } : {}),
        ...(n.chart.corners ? { corners: [...n.chart.corners] } : {}),
        ...(n.chart.xAxis ? { xAxis: { ...n.chart.xAxis } } : {}),
        ...(n.chart.yAxis ? { yAxis: { ...n.chart.yAxis } } : {}),
      }
    }

    let board: MapBoard | undefined
    if (n.board && picksKept) {
      const lanes = n.board.lanes !== undefined && copiedSource ? (colIdMap.get(n.board.lanes) ?? n.board.lanes) : n.board.lanes
      const total = n.board.total
        ? { columnId: copiedSource ? (colIdMap.get(n.board.total.columnId) ?? n.board.total.columnId) : n.board.total.columnId, fn: n.board.total.fn }
        : undefined
      board = {
        ...(lanes !== undefined ? { lanes } : {}),
        ...(n.board.by !== undefined ? { by: n.board.by } : {}),
        ...(n.board.rows !== undefined ? { rows: n.board.rows } : {}),
        ...(n.board.unassigned === true ? { unassigned: true as const } : {}),
        ...(total !== undefined ? { total } : {}),
      }
    }

    let compare: MapCompare | undefined
    if (n.compare && picksKept) {
      const { rows, omit, best } = n.compare
      // The rows of a table copied by its columns alone are not copied: the copy compares every row it is given.
      const copiedRows = copiedSource ? rows?.flatMap((rid) => nodeIdMap.get(rid) ?? []) : rows
      const keptRows = rows !== undefined && rows.length > 0 && copiedRows?.length === 0 ? undefined : copiedRows
      const { rows: _rows, omit: _omit, best: _best, ...others } = n.compare
      void _rows
      void _omit
      void _best
      const columnNow = (cid: string) => (copiedSource ? colIdMap.get(cid) ?? cid : cid)
      compare = {
        ...others,
        ...(keptRows !== undefined ? { rows: [...keptRows] } : {}),
        ...(omit !== undefined ? { omit: omit.map(columnNow) } : {}),
        ...(best !== undefined ? { best: Object.fromEntries(Object.entries(best).map(([cid, end]) => [columnNow(cid), end])) } : {}),
      }
    }

    const shows = n.shows
      ? { parts: n.shows.parts.flatMap((pid) => nodeIdMap.get(pid) ?? (foreign ? [] : pid)), loose: n.shows.loose }
      : undefined

    const { compare: _compare, reads: _reads, chart: _chart, board: _board, ...rest } = base
    void _compare
    void _reads
    void _chart
    void _board
    const nextNode: MapNode = {
      ...rest,
      id,
      parentId,
      order,
      ...(at ? { at: { x: Math.round(at.x), y: Math.round(at.y) } } : {}),
      ...(columns ? { columns } : {}),
      ...(columnWidths ? { columnWidths } : {}),
      ...(columnNames ? { columnNames } : {}),
      ...(hiddenColumns ? { hiddenColumns } : {}),
      ...(cells ? { cells } : {}),
      ...(reads !== undefined ? { reads } : {}),
      ...(chart ? { chart } : {}),
      ...(board ? { board } : {}),
      ...(compare && Object.keys(compare).length > 0 ? { compare } : {}),
      ...(shows ? { shows } : {}),
    }
    if (!at) delete nextNode.at
    return [nextNode]
  })

  // Copy internal links whose BOTH ends are in the copied group.
  const copiedLinks: MapLink[] = []
  for (const l of source.links) {
    const from = nodeIdMap.get(l.from)
    const to = nodeIdMap.get(l.to)
    if (from === undefined || to === undefined) continue
    if (doc.links.length + copiedLinks.length >= MAP_LINK_LIMIT) break
    copiedLinks.push({ ...l, id: nextLinkId(), from, to })
  }

  return {
    doc: {
      ...doc,
      nodes: [...doc.nodes, ...copiedNodes],
      links: copiedLinks.length > 0 ? [...doc.links, ...copiedLinks] : doc.links,
    },
    ids: roots.flatMap((r) => nodeIdMap.get(r.id) ?? []),
  }
}

/** Extracts a reusable settings template from column `columnId` of table `part`. */
export function extractColumnTemplate(part: Pick<MapNode, 'columns'>, columnId: string): CopiedColumnTemplate | null {
  const col = columnsOf(part).find((c) => c.id === columnId)
  if (!col) return null
  return {
    name: col.name,
    ...(col.formula !== undefined ? { formula: col.formula } : {}),
    ...(col.options !== undefined ? { options: [...col.options] } : {}),
    ...(col.colors !== undefined ? { colors: cloneColors(col.colors) } : {}),
    ...(col.width !== undefined ? { width: col.width } : {}),
  }
}

/** Generates a unique column name within `columns` when duplicating (e.g. `Score` -> `Score copy`, `Score copy 2`). */
function uniqueCopyName(baseName: string, columns: readonly MapGridColumn[]): string {
  const taken = new Set(columns.map((c) => c.name.trim().toLowerCase()))
  const stem = baseName.trim() || DEFAULT_COLUMN_NAME
  if (!taken.has(stem.toLowerCase())) return stem.slice(0, MAP_COLUMN_NAME_MAX)
  const first = `${stem} copy`.slice(0, MAP_COLUMN_NAME_MAX)
  if (!taken.has(first.toLowerCase())) return first
  for (let i = 2; i < 1000; i++) {
    const candidate = `${stem} copy ${i}`.slice(0, MAP_COLUMN_NAME_MAX)
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
  return first
}

/**
 * Table `part`'s columns with a plain new one for `template` among them
 * (after `afterColumnId`, else last), and that column's id and name. Null at
 * `MAP_COLUMN_LIMIT`.
 */
function withNewColumn(
  doc: Pick<MapDoc, 'nodes'>,
  part: MapNode,
  template: CopiedColumnTemplate,
  opts: { afterColumnId?: string; makeUniqueName?: boolean },
): { id: string; columns: MapGridColumn[] } | null {
  const existing = columnsOf(part)
  if (existing.length >= MAP_COLUMN_LIMIT) return null
  const id = makeIdAllocator(allColumnIds(doc), 'c')()
  const name = opts.makeUniqueName
    ? uniqueCopyName(template.name, existing)
    : (template.name.trim() || DEFAULT_COLUMN_NAME).slice(0, MAP_COLUMN_NAME_MAX)
  const afterIdx = opts.afterColumnId !== undefined ? existing.findIndex((c) => c.id === opts.afterColumnId) : -1
  const columns = afterIdx >= 0
    ? [...existing.slice(0, afterIdx + 1), { id, name }, ...existing.slice(afterIdx + 1)]
    : [...existing, { id, name }]
  return { id, columns }
}

/**
 * Why `template` cannot be the settings of a column of table `partId`
 * (`columnId`: the column pasted onto; null: a new column made from it), as
 * a sentence; null when it can. A copied formula is held to the rule of one
 * typed in Formula… (`map-formula.readColumnFormula`): it must read in this
 * table (every name a column here) and not name its own column.
 */
export function columnTemplateFault(
  doc: Pick<MapDoc, 'nodes'>,
  partId: string,
  columnId: string | null,
  template: CopiedColumnTemplate,
  opts: { afterColumnId?: string; makeUniqueName?: boolean } = { makeUniqueName: true },
): string | null {
  if (template.formula === undefined) return null
  const part = doc.nodes.find((n) => n.id === partId && n.role === 'part')
  if (!part) return null
  const made = columnId === null ? withNewColumn(doc, part, template, opts) : null
  const id = columnId ?? made?.id
  if (id === undefined) return null
  const read = readColumnFormula(template.formula, id, made?.columns ?? columnsOf(part))
  if (!('fault' in read)) return null
  return read.fault === FORMULA_CYCLE
    ? 'Its formula names this column, so it would refer to itself.'
    : `Its formula doesn’t read in this table: ${read.fault}.`
}

/**
 * Column `columnId` of table `partId` given `template`'s settings, each
 * through the edit that sets it by hand (`setColumnFormula`,
 * `setColumnOptions`, `setColumnColors`, `setColumnWidth`), so each is
 * stored as that edit stores it. A column has a formula or options, never
 * both: the one the template lacks is taken off first. A template without a
 * width leaves the column's own.
 */
function withTemplateSettings(doc: MapDoc, partId: string, columnId: string, template: CopiedColumnTemplate): MapDoc {
  let next = doc
  if (template.formula !== undefined) {
    next = setColumnOptions(next, partId, columnId, null)
    next = setColumnFormula(next, partId, columnId, template.formula)
  } else {
    next = setColumnFormula(next, partId, columnId, null)
    next = setColumnOptions(next, partId, columnId, template.options ?? null)
  }
  next = setColumnColors(next, partId, columnId, template.colors ?? null)
  if (template.width !== undefined) next = setColumnWidth(next, partId, { columnId }, template.width)
  return next
}

/**
 * Adds a new column to table `partId` with `template`'s settings (formula or
 * options, colors, width), set as editing the column by hand sets them. The
 * same map, and no id, at the column limit and for a template whose formula
 * does not read in this table (`columnTemplateFault`).
 */
export function addColumnFromTemplate(
  doc: MapDoc,
  partId: string,
  template: CopiedColumnTemplate,
  opts: { afterColumnId?: string; makeUniqueName?: boolean } = {},
): { doc: MapDoc; id: string | null } {
  const part = doc.nodes.find((n) => n.id === partId && n.role === 'part')
  if (!part) return { doc, id: null }
  const made = withNewColumn(doc, part, template, opts)
  if (!made || columnTemplateFault(doc, partId, null, template, opts) !== null) return { doc, id: null }
  const placed: MapDoc = { ...doc, nodes: doc.nodes.map((n) => (n.id === partId ? { ...n, columns: made.columns } : n)) }
  return { doc: withTemplateSettings(placed, partId, made.id, template), id: made.id }
}

/**
 * Duplicates column `columnId` right next to itself inside table `partId`:
 * its formula, options, colors and width, and every cell it holds (a formula
 * column's typed-over cells too), as a spreadsheet's duplicate does. Copy
 * column settings is the way to take the settings alone.
 */
export function duplicateColumn(doc: MapDoc, partId: string, columnId: string): { doc: MapDoc; id: string | null } {
  const part = doc.nodes.find((n) => n.id === partId && n.role === 'part')
  if (!part) return { doc, id: null }
  const template = extractColumnTemplate(part, columnId)
  if (!template) return { doc, id: null }
  const out = addColumnFromTemplate(doc, partId, template, { afterColumnId: columnId, makeUniqueName: true })
  const id = out.id
  if (id === null) return out
  const nodes = out.doc.nodes.map((n) => {
    const text = n.cells?.[columnId]
    return text === undefined ? n : { ...n, cells: { ...n.cells, [id]: text } }
  })
  return { doc: { ...out.doc, nodes }, id }
}

/**
 * Gives existing column `columnId` of table `partId` a copied template's
 * formula or options, colors and width, set as editing the column by hand
 * sets them. The same map for a template whose formula does not read in
 * this table or names the column itself (`columnTemplateFault`), and when
 * nothing would change.
 */
export function applyColumnTemplate(doc: MapDoc, partId: string, columnId: string, template: CopiedColumnTemplate): MapDoc {
  const part = doc.nodes.find((n) => n.id === partId && n.role === 'part')
  if (!part || !columnsOf(part).some((c) => c.id === columnId)) return doc
  if (columnTemplateFault(doc, partId, columnId, template) !== null) return doc
  return withTemplateSettings(doc, partId, columnId, template)
}
