import type { MapBoardField, MapDoc, MapNode } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { gridValues } from '../../utils/maps/map-cells'
import { cardBoard, laneColumns, lanesColumn, restLaneName, totalColumns, UNASSIGNED_LANE } from '../../utils/maps/map-board'
import { columnsOf } from '../../utils/maps/map-grid'
import { boardBoxes, mapTables, readBox, readTable, type MapKids } from '../../utils/maps/map-tables'
import { LayoutIcon, LineIcon } from '../shared/icons'
import type { MenuEntry } from '../shared/MenuPopover'
import type { BoardPick } from './canvas-context'
import type { ActionBarItem } from './MapActionBar'
import { RowsGlyph, TotalGlyph } from './MapBarGlyphs'

/**
 * A board's picks, as its menu (right-click, Shift+F10, its title bar's
 * button), its bar and its empty state offer them: **Cards from ›** (the
 * map's tables, then its other boxes), **Lanes from ›** (Status, Type, or a
 * column of the table that has options), **Rows from ›** (Boxes, None), **Lane total ›** (None, Sum or
 * Average of a numeric column), and **Show Unassigned lane**. Each pick is
 * one undo step (`maps-store`). And **Move to lane ›** in the menu of an
 * item that is a card: the lanes, the one it is in checked.
 */

/** The picks in the order they are offered, each with its name. */
export const BOARD_PICKS: readonly { pick: BoardPick; label: string }[] = [
  { pick: 'table', label: 'Cards from' },
  { pick: 'lanes', label: 'Lanes from' },
  { pick: 'rows', label: 'Rows from' },
  { pick: 'total', label: 'Lane total' },
]

const tableName = (table: MapNode) => table.text.trim() || 'Box'

/** Lanes that are no column, as the menu names them. */
const FIELD_NAMES: Readonly<Record<MapBoardField, string>> = { status: 'Status', type: 'Type' }

/** A disabled line saying why a pick has nothing to offer. */
const nothing = (label: string): MenuEntry => ({ kind: 'item', label, disabled: true })

/** The rows of one pick of board `node`, the current choice checked. `newTable`: makes a table it reads. */
export function boardPickEntries(map: Pick<MapDoc, 'nodes' | 'manualOrder'>, kids: MapKids, node: MapNode, pick: BoardPick, newTable: () => void): MenuEntry[] {
  const store = () => useMapsStore.getState()
  const table = readBox(map, node)
  if (pick === 'table') {
    const row = (t: MapNode): MenuEntry => ({ kind: 'item', label: tableName(t), radio: true, checked: t.id === table?.id, onSelect: () => { store().setBoardTable(node.id, t.id) } })
    const tables = mapTables(map, kids)
    const boxes = boardBoxes(map)
    return [
      ...tables.map(row),
      ...(tables.length > 0 && boxes.length > 0 ? [{ kind: 'separator' } satisfies MenuEntry] : []),
      ...boxes.map(row),
      ...(tables.length + boxes.length === 0 ? [nothing('No boxes yet')] : []),
      { kind: 'separator' },
      { kind: 'item', label: 'New table', onSelect: newTable },
    ]
  }
  if (pick === 'rows') {
    const none = node.board?.rows === 'none'
    return [
      { kind: 'item', label: 'Boxes', radio: true, checked: !none, onSelect: () => { store().setBoardRows(node.id, 'boxes') } },
      { kind: 'item', label: 'None', radio: true, checked: none, onSelect: () => { store().setBoardRows(node.id, 'none') } },
    ]
  }
  if (!table) return [nothing('Pick a box first')]
  if (pick === 'total') {
    const active = node.board?.total
    const values = gridValues(kids, table)
    const columns = totalColumns(table, values, active?.columnId)
    const activeValid = active !== undefined && columns.some((c) => c.id === active.columnId)
    return [
      { kind: 'item', label: 'None', radio: true, checked: !activeValid, onSelect: () => { store().setBoardTotal(node.id, null) } },
      ...(columns.length === 0
        ? [{ kind: 'separator' } satisfies MenuEntry, nothing('No numeric columns')]
        : [
          { kind: 'separator' } satisfies MenuEntry,
          ...columns.flatMap((c): MenuEntry[] => [
            {
              kind: 'item',
              label: `Sum of ${c.name}`,
              radio: true,
              checked: active?.columnId === c.id && active.fn === 'sum',
              onSelect: () => { store().setBoardTotal(node.id, { columnId: c.id, fn: 'sum' }) },
            },
            {
              kind: 'item',
              label: `Average of ${c.name}`,
              radio: true,
              checked: active?.columnId === c.id && active.fn === 'avg',
              onSelect: () => { store().setBoardTotal(node.id, { columnId: c.id, fn: 'avg' }) },
            },
          ]),
        ]),
    ]
  }
  const columns = laneColumns(table)
  const by = node.board?.by
  const current = by === undefined ? lanesColumn(table, node) : null
  const fields = (['status', 'type'] as const).map((f): MenuEntry => ({ kind: 'item', label: FIELD_NAMES[f], radio: true, checked: by === f, onSelect: () => { store().setBoardField(node.id, f) } }))
  if (table.form !== 'grid') return fields
  return [...fields, { kind: 'separator' }, ...(columns.length === 0 ? [nothing('No column has options')] : []), ...columns.map((c): MenuEntry => ({ kind: 'item', label: c.name, radio: true, checked: current?.id === c.id, onSelect: () => { store().setBoardLanes(node.id, c.id) } }))]
}

/** What board `node` has picked for `pick`, as its menu row says it. */
function pickedName(map: Pick<MapDoc, 'nodes'>, node: MapNode, pick: BoardPick): string {
  if (pick === 'rows') return node.board?.rows === 'none' ? 'None' : 'Boxes'
  const table = readBox(map, node)
  if (pick === 'table') return table ? tableName(table) : 'None'
  if (pick === 'total') {
    const total = node.board?.total
    const col = total && table ? columnsOf(table).find((c) => c.id === total.columnId && (c.options?.length ?? 0) === 0) : undefined
    return total && col ? `${total.fn === 'sum' ? 'Sum' : 'Avg'} · ${col.name}` : 'None'
  }
  if (node.board?.by !== undefined) return FIELD_NAMES[node.board.by]
  return (table ? lanesColumn(table, node)?.name : undefined) ?? 'None'
}

/** The picks of board `node` as menu rows, plus the Show Unassigned lane toggle. */
export function boardMenuEntries(map: Pick<MapDoc, 'nodes' | 'manualOrder'>, kids: MapKids, node: MapNode, newTable: () => void): MenuEntry[] {
  const hasTable = readBox(map, node) !== null
  const hasNumbers = readTable(map, node) !== null
  return [
    ...BOARD_PICKS.map(({ pick, label }): MenuEntry => ((pick === 'lanes' && !hasTable) || (pick === 'total' && !hasNumbers)
      ? { kind: 'item', label, note: pickedName(map, node, pick), disabled: true }
      : { kind: 'item', label, note: pickedName(map, node, pick), children: boardPickEntries(map, kids, node, pick, newTable), childrenWidth: 230 })),
    {
      kind: 'item',
      label: `Show ${restLaneName(node.board?.by)} lane`,
      checkbox: true,
      checked: node.board?.unassigned === true,
      disabled: !hasTable,
      onSelect: () => { useMapsStore.getState().setBoardUnassigned(node.id, node.board?.unassigned !== true) },
    },
  ]
}

const PICK_ICONS: Readonly<Record<BoardPick, () => ActionBarItem['icon']>> = {
  table: () => <LineIcon name="table" />,
  lanes: () => <LayoutIcon />,
  rows: () => <RowsGlyph />,
  total: () => <TotalGlyph />,
}

/** The three picks as the buttons of the selected board's bar: each opens its rows under itself (`open`); `expanded`: the pick whose rows are open. */
export function boardBarItems(expanded: BoardPick | null, open: (pick: BoardPick, button: HTMLButtonElement) => void): ActionBarItem[] {
  return BOARD_PICKS.map(({ pick, label }): ActionBarItem => ({
    id: `board-${pick}`,
    label,
    popup: 'menu',
    expanded: expanded === pick,
    icon: PICK_ICONS[pick](),
    onPress: (button) => open(pick, button),
  }))
}

/**
 * Move to lane › for item `item`, when it is a row of a table some board
 * draws in lanes (`boardId`: the board whose card was right-clicked; else
 * the map's first such board): a row per lane and Unassigned, the item's own checked, a
 * pick one undo step as a drag of its card is. Null when no board draws it.
 */
export function cardMoveEntry(map: Pick<MapDoc, 'nodes'>, kids: MapKids, item: MapNode, boardId?: string): MenuEntry | null {
  const found = cardBoard(map, kids, item, boardId)
  if (!found) return null
  return {
    kind: 'item',
    label: 'Move to lane',
    childrenWidth: 220,
    children: [...found.lanes, null].map((option, i): MenuEntry => ({
      kind: 'item',
      label: option ?? UNASSIGNED_LANE,
      radio: true,
      checked: option === null ? found.lane < 0 : i === found.lane,
      onSelect: () => { useMapsStore.getState().moveBoardCard(found.board.id, item.id, option) },
    })),
  }
}
