import type { LayoutBody, LayoutTab } from '../models/workspace-layout'
import { layoutListRefs } from './workspace-layout-lists'
import { findNumberItem, findTab, layoutIds } from './workspace-layout-queries'
import type { IdGen } from './workspace-layout-ops'

/**
 * Move / Copy to layout (2026-11-18, `features/cross-layout-moves-2026-11-18`):
 * a widget (one tab) or a whole cell carried from the open layout to another
 * one, which opens in the layout edit mode with it **in hand** to be placed;
 * Done writes both layouts as one undo step. These are the pure parts: what
 * is carried, whether it is placed, and which of its lists go with it.
 */

/**
 * What Move / Copy to layout carries from the open layout: one widget (a
 * tab), one Number of a Numbers widget (it lands as a Numbers widget of one)
 * or a whole cell with its tabs.
 */
export type TransferWhat = { kind: 'tab'; tabId: string } | { kind: 'number'; itemId: string } | { kind: 'cell'; cellId: string }

/** The widgets in hand in the target layout's edit mode (`LayoutEditSession.incoming`). */
export interface IncomingTransfer {
  /** A copy (the source keeps them) or a move. */
  copy: boolean
  sourceLayoutId: number
  sourceName: string
  /** The source's tab ids it carries (a Number's own id, for one Number): removed from the source on Done (a move). */
  sourceTabIds: readonly string[]
  /** The tabs as they land: the source's, each given an id new to the target where its own is taken there — every one, for a copy. */
  tabs: readonly LayoutTab[]
  /** A whole cell's active tab, among `tabs`. */
  activeTabId?: string
  /** Its name in the mode bar and the undo step (`Moved “Inbox” to “Planning”`). */
  name: string
  /** The target was made for it (New layout…): Cancel deletes it again. */
  madeLayout?: boolean
}

/**
 * The tabs `what` names in `source` (a tab; a Number, as a new Numbers
 * widget of one; a cell's, in order, with its active tab), with ids
 * `target` doesn't use (`genId`, the target's generator, for each one taken)
 * — a Numbers widget's items' ids too; one id is renamed the same wherever
 * it stands — `null` when it isn't there or has no tabs. A copy (`copy`)
 * renames every id, so session state kept by tab id stays the source's.
 */
export function carriedTabs(
  source: LayoutBody,
  what: TransferWhat,
  target: LayoutBody,
  genId: IdGen,
  copy = false,
): { sourceTabIds: string[]; tabs: LayoutTab[]; activeTabId?: string } | null {
  let picked: LayoutTab[]
  let active: string | undefined
  const taken = layoutIds(target)
  if (copy) for (const id of layoutIds(source)) taken.add(id)
  if (what.kind === 'number') {
    const found = findNumberItem(source, what.itemId)
    if (!found) return null
    // Its widget: an id new to the target, and not its Number's.
    let widgetId = genId()
    while (widgetId === found.item.id || taken.has(widgetId)) widgetId = genId()
    const widget: LayoutTab = { id: widgetId, kind: 'numbers', config: { items: [found.item] } }
    return { sourceTabIds: [found.item.id], tabs: renamedTabs([widget], taken, genId).tabs }
  }
  if (what.kind === 'tab') {
    const loc = findTab(source, what.tabId)
    const tab = loc ? source.cells[loc.cellIdx]?.tabs[loc.tabIdx] : undefined
    if (!tab) return null
    picked = [tab]
  } else {
    const cell = source.cells.find((c) => c.id === what.cellId)
    if (!cell || cell.tabs.length === 0) return null
    picked = cell.tabs
    active = cell.tabs.some((t) => t.id === cell.activeTabId) ? cell.activeTabId : undefined
  }
  const { tabs, given } = renamedTabs(picked, taken, genId)
  const activeTabId = active != null ? given.get(active) ?? active : undefined
  return { sourceTabIds: picked.map((t) => t.id), tabs, ...(activeTabId != null ? { activeTabId } : {}) }
}

/**
 * `body` with every tab and every Number given a new id (`genId`, which
 * never returns one of `body`'s), each cell's active tab following
 * (Duplicate layout): session state kept by tab id is then the copy's own.
 */
export function withFreshTabIds(body: LayoutBody, genId: IdGen): LayoutBody {
  const taken = layoutIds(body)
  const cells = body.cells.map((cell) => {
    const { tabs, given } = renamedTabs(cell.tabs, taken, genId)
    const activeTabId = cell.activeTabId != null ? given.get(cell.activeTabId) ?? cell.activeTabId : undefined
    return { ...cell, tabs, ...(activeTabId != null ? { activeTabId } : {}) }
  })
  return { grid: body.grid, cells }
}

/**
 * `tabs` with each id `taken` holds renamed (`genId`), a Numbers widget's
 * items' too — one id renamed the same wherever it stands —, and the
 * renames made; every id they land with joins `taken`.
 */
function renamedTabs(tabs: readonly LayoutTab[], taken: Set<string>, genId: IdGen): { tabs: LayoutTab[]; given: Map<string, string> } {
  const given = new Map<string, string>()
  /** The id `old` lands as: its own while the target doesn't use it, else a new one — the same for every use of `old`. */
  const idFor = (old: string): string => {
    const known = given.get(old)
    if (known != null) return known
    let id = old
    while (taken.has(id)) id = genId()
    taken.add(id)
    given.set(old, id)
    return id
  }
  const out = tabs.map((tab): LayoutTab => {
    const id = idFor(tab.id)
    if (tab.kind !== 'numbers') return id === tab.id ? tab : { ...tab, id }
    const items = tab.config.items.map((item) => {
      const itemId = idFor(item.id)
      return itemId === item.id ? item : { ...item, id: itemId }
    })
    const same = id === tab.id && items.every((item, i) => item === tab.config.items[i])
    return same ? tab : { ...tab, id, config: { ...tab.config, items } }
  })
  return { tabs: out, given }
}

/** Whether every widget in hand is in `draft` (placed: Done may write the move). */
export function incomingPlaced(draft: LayoutBody | null, incoming: IncomingTransfer | null | undefined): boolean {
  if (!draft || !incoming) return false
  return incoming.tabs.every((t) => findTab(draft, t.id) != null)
}

/** The lists the widgets in hand name (their list tabs', their Numbers' that follow one): the target's edits may show them. */
export function incomingListIds(incoming: IncomingTransfer | null | undefined): Set<number> {
  if (!incoming) return new Set()
  return layoutListRefs({ grid: { columns: [], rows: [] }, cells: [{ id: '', area: { col: 0, row: 0, colSpan: 1, rowSpan: 1 }, tabs: [...incoming.tabs] }] })
}

/**
 * Which of the carried lists the target gets as they are and which as
 * copies (Done): a copy copies every one; a move hands a list over unless
 * the source still names it (`sourceAfter`: another tab, a Number following
 * it), which then keeps it and the target gets a copy. Only the lists the
 * target `draft` still shows count.
 */
export function transferListPlan(
  incoming: IncomingTransfer,
  draft: LayoutBody,
  sourceAfter: LayoutBody | null,
): { reown: number[]; copy: number[] } {
  const shown = layoutListRefs(draft)
  const carried = [...incomingListIds(incoming)].filter((id) => shown.has(id))
  if (incoming.copy || !sourceAfter) return { reown: [], copy: carried }
  const kept = layoutListRefs(sourceAfter)
  return { reown: carried.filter((id) => !kept.has(id)), copy: carried.filter((id) => kept.has(id)) }
}
