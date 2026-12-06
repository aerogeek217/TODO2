import type { DataRow, DataSet } from '../../schema-upgrades'

/**
 * v91 — no two layouts share a tab id. A layout duplicated by an older
 * build kept its original's tab ids, so the session state kept by tab id
 * (a list's prompt picks, collapsed groups, a Review's filter and where it
 * stands, zoom) was shared by the two. Duplicate layout now gives the copy
 * new ids (`utils/layout-transfer.withFreshTabIds`); this step does the same
 * for the layouts already stored.
 *
 * The ids that count are a tab's and, in a Numbers widget, each item's
 * (what `withFreshTabIds` renames). The layouts are read lowest `id` first
 * (the earliest made keeps its ids; a row without a numeric id after them,
 * in array order). An id a layout read before already holds as a tab or an
 * item is renamed in the later one: `<id>-2`, `-3`, … (the id cut to 90
 * characters first, so it stays within the 100 a layout keeps), numbered
 * past every id of every layout row (tracks, cells, tabs, items) and every
 * one already handed out. Within one layout an old id is renamed the same
 * wherever it stands: a tab, an item, a cell's `activeTabId`. Nothing
 * outside a layout row names a tab id, so no other table is touched. An id
 * repeated inside one layout is the layout repair's, not this step's.
 *
 * Follows the transform contract (`schema-upgrades`): pure, idempotent
 * (data where no two layouts share an id comes back as the same object, an
 * unchanged row as the same row), tolerant of a missing table and of
 * malformed rows, cells and tabs (skipped); dates are carried as they are.
 */

type Obj = Record<string, unknown>

const isRecord = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

const cellsOf = (row: DataRow): unknown[] => (Array.isArray(row.cells) ? row.cells as unknown[] : [])
const tabsOf = (cell: unknown): unknown[] => (isRecord(cell) && Array.isArray(cell.tabs) ? cell.tabs as unknown[] : [])

/** A Numbers widget's items, when `tab` is one that reads. */
function itemsOf(tab: unknown): unknown[] {
  return isRecord(tab) && tab.kind === 'numbers' && isRecord(tab.config) && Array.isArray(tab.config.items) ? tab.config.items as unknown[] : []
}

const idOf = (v: unknown): string | undefined => (isRecord(v) && typeof v.id === 'string' ? v.id : undefined)

/** Every id a layout row uses (tracks, cells, tabs, items), as far as it reads. */
function idsOf(row: DataRow): Set<string> {
  const ids = new Set<string>()
  const add = (v: unknown) => { const id = idOf(v); if (id !== undefined) ids.add(id) }
  const grid = row.grid
  if (isRecord(grid)) for (const axis of [grid.columns, grid.rows]) if (Array.isArray(axis)) axis.forEach(add)
  for (const cell of cellsOf(row)) {
    add(cell)
    for (const tab of tabsOf(cell)) {
      add(tab)
      itemsOf(tab).forEach(add)
    }
  }
  return ids
}

/** The ids that count in a layout row: its tabs' and its Numbers widgets' items'. */
function tabIdsOf(row: DataRow): string[] {
  const ids: string[] = []
  for (const cell of cellsOf(row)) {
    for (const tab of tabsOf(cell)) {
      const id = idOf(tab)
      if (id !== undefined) ids.push(id)
      for (const item of itemsOf(tab)) {
        const itemId = idOf(item)
        if (itemId !== undefined) ids.push(itemId)
      }
    }
  }
  return ids
}

/** `v` with its id renamed by `given`, or `v` itself. */
function renamed<T>(v: T, given: ReadonlyMap<string, string>): T {
  const id = idOf(v)
  const to = id !== undefined ? given.get(id) : undefined
  return to !== undefined ? { ...(v as Obj), id: to } as T : v
}

/** `row` with the ids `given` names renamed (the same object when none stands in it). */
function layoutOf(row: DataRow, given: ReadonlyMap<string, string>): DataRow {
  const cells = cellsOf(row)
  const next = cells.map((cell) => {
    if (!isRecord(cell) || !Array.isArray(cell.tabs)) return cell
    const tabs = cell.tabs as unknown[]
    const out = tabs.map((tab) => {
      const items = itemsOf(tab)
      const nextItems = items.map((item) => renamed(item, given))
      const changedItems = nextItems.some((item, i) => item !== items[i])
      const base = renamed(tab, given)
      if (!changedItems) return base
      const t = base as Obj
      return { ...t, config: { ...(t.config as Obj), items: nextItems } }
    })
    const active = typeof cell.activeTabId === 'string' ? given.get(cell.activeTabId) : undefined
    if (active === undefined && out.every((tab, i) => tab === tabs[i])) return cell
    return { ...cell, tabs: out, ...(active !== undefined ? { activeTabId: active } : {}) }
  })
  if (next.every((cell, i) => cell === cells[i])) return row
  return { ...row, cells: next }
}

export function upgradeV91(data: DataSet): DataSet {
  const layouts = data.layouts
  if (!Array.isArray(layouts)) return data
  const rows = layouts as unknown[]
  // Lowest numeric id first, the rest after in array order (the sort is stable).
  const numericId = (i: number): number | undefined => {
    const row = rows[i]
    return isRecord(row) && typeof row.id === 'number' && Number.isFinite(row.id) ? row.id : undefined
  }
  const order = rows.map((_, i) => i).sort((a, b) => {
    const x = numericId(a)
    const y = numericId(b)
    if (x !== undefined && y !== undefined) return x - y
    if (x !== undefined) return -1
    if (y !== undefined) return 1
    return 0
  })

  const taken = new Set<string>()
  for (const row of rows) if (isRecord(row)) for (const id of idsOf(row)) taken.add(id)
  /** The tab and item ids the layouts read so far hold. */
  const held = new Set<string>()
  const next: unknown[] = [...rows]
  for (const i of order) {
    const row = rows[i]
    if (!isRecord(row)) continue
    const own = tabIdsOf(row)
    const given = new Map<string, string>()
    for (const old of own) {
      if (!held.has(old) || given.has(old)) continue
      // Within the longest id a layout keeps (100), its number suffix included.
      const base = old.slice(0, 90)
      let n = 2
      while (taken.has(`${base}-${n}`)) n++
      const id = `${base}-${n}`
      taken.add(id)
      given.set(old, id)
    }
    for (const old of own) held.add(given.get(old) ?? old)
    if (given.size > 0) next[i] = layoutOf(row, given)
  }
  if (next.every((row, i) => row === rows[i])) return data
  return { ...data, layouts: next as DataRow[] }
}
