import type { MapDoc, MapNode } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { compareColumns, comparedRows, offeredColumns, optionRows } from '../../utils/maps/map-compare'
import { mapTables, readTable, type MapKids } from '../../utils/maps/map-tables'
import { LayoutIcon, LineIcon } from '../shared/icons'
import type { MenuEntry } from '../shared/MenuPopover'
import type { ComparePick } from './canvas-context'
import type { ActionBarItem } from './MapActionBar'
import { RowsGlyph } from './MapBarGlyphs'

/**
 * A comparison's picks, as its menu (right-click, Shift+F10, its title
 * bar's button), its bar and its empty state offer them: **Table ›** (the
 * map's boxes shown as tables), **Rows ›** (All rows, then a check per row
 * of the table under no other row) and **Columns ›** (a check per column
 * the table draws but Item). Each pick is one undo step (`maps-store`); a
 * row's or a column's check keeps the menu open for the next.
 */

/** The picks in the order they are offered, each with its name. */
export const COMPARE_PICKS: readonly { pick: ComparePick; label: string }[] = [
  { pick: 'table', label: 'Table' },
  { pick: 'rows', label: 'Rows' },
  { pick: 'columns', label: 'Columns' },
]

const tableName = (table: MapNode) => table.text.trim() || 'Box'

/** A disabled line saying why a pick has nothing to offer. */
const nothing = (label: string): MenuEntry => ({ kind: 'item', label, disabled: true })

/** The rows of one pick of comparison `node`, the current choice checked. `newTable`: makes a table it reads. */
export function comparePickEntries(map: Pick<MapDoc, 'nodes' | 'manualOrder'>, kids: MapKids, node: MapNode, pick: ComparePick, newTable: () => void): MenuEntry[] {
  const store = () => useMapsStore.getState()
  const table = readTable(map, node)
  if (pick === 'table') {
    const tables = mapTables(map, kids)
    return [
      ...(tables.length === 0 ? [nothing('No tables yet')] : tables.map((t): MenuEntry => ({ kind: 'item', label: tableName(t), radio: true, checked: t.id === table?.id, onSelect: () => { store().setCompareTable(node.id, t.id) } }))),
      { kind: 'separator' },
      { kind: 'item', label: 'New table', onSelect: newTable },
    ]
  }
  if (!table) return [nothing('Pick a table first')]
  if (pick === 'rows') {
    const all = optionRows(kids, table)
    if (all.length === 0) return [nothing('No rows in the table')]
    const picked = new Set(comparedRows(all, node).map((n) => n.id))
    const every = node.compare?.rows === undefined
    return [
      { kind: 'item', label: 'All rows', checkbox: true, checked: every, keepOpen: true, onSelect: () => { store().setCompareRows(node.id, every ? [] : null) } },
      { kind: 'separator' },
      ...all.map((row): MenuEntry => ({
        kind: 'item',
        label: row.text.trim() || 'Item',
        checkbox: true,
        checked: picked.has(row.id),
        keepOpen: true,
        onSelect: () => {
          const next = picked.has(row.id) ? [...picked].filter((id) => id !== row.id) : [...picked, row.id]
          store().setCompareRows(node.id, next)
        },
      })),
    ]
  }
  const offered = offeredColumns(table)
  if (offered.length === 0) return [nothing('No columns in the table')]
  const drawn = compareColumns(table, node)
  return offered.map((c): MenuEntry => {
    const checked = drawn.some((d) => d.kind === c.kind && d.key === c.key)
    return {
      kind: 'item',
      label: c.name,
      checkbox: true,
      checked,
      keepOpen: true,
      onSelect: () => { store().setCompareColumn(node.id, c.kind === 'date' ? c.key : { columnId: c.key }, !checked) },
    }
  })
}

/** What comparison `node` has picked for `pick`, as its menu row says it. */
function pickedName(map: Pick<MapDoc, 'nodes'>, kids: MapKids, node: MapNode, pick: ComparePick): string {
  const table = readTable(map, node)
  if (pick === 'table') return table ? tableName(table) : 'None'
  if (!table) return 'None'
  if (pick === 'rows') {
    const all = optionRows(kids, table)
    return node.compare?.rows === undefined ? 'All' : `${comparedRows(all, node).length} of ${all.length}`
  }
  const offered = offeredColumns(table).length
  const drawn = compareColumns(table, node).length
  return drawn === offered ? 'All' : `${drawn} of ${offered}`
}

/** The picks of comparison `node` as menu rows. */
export function compareMenuEntries(map: Pick<MapDoc, 'nodes' | 'manualOrder'>, kids: MapKids, node: MapNode, newTable: () => void): MenuEntry[] {
  const hasTable = readTable(map, node) !== null
  return COMPARE_PICKS.map(({ pick, label }): MenuEntry => (pick !== 'table' && !hasTable
    ? { kind: 'item', label, note: pickedName(map, kids, node, pick), disabled: true }
    : { kind: 'item', label, note: pickedName(map, kids, node, pick), children: comparePickEntries(map, kids, node, pick, newTable), childrenWidth: 230 }))
}

const PICK_ICONS: Readonly<Record<ComparePick, () => ActionBarItem['icon']>> = {
  table: () => <LineIcon name="table" />,
  rows: () => <RowsGlyph />,
  columns: () => <LayoutIcon />,
}

/** The three picks as the buttons of the selected comparison's bar: each opens its rows under itself (`open`); `expanded`: the pick whose rows are open. */
export function compareBarItems(expanded: ComparePick | null, open: (pick: ComparePick, button: HTMLButtonElement) => void): ActionBarItem[] {
  return COMPARE_PICKS.map(({ pick, label }): ActionBarItem => ({
    id: `compare-${pick}`,
    label,
    popup: 'menu',
    expanded: expanded === pick,
    icon: PICK_ICONS[pick](),
    onPress: (button) => open(pick, button),
  }))
}
