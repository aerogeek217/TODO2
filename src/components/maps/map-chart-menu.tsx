import type { MapChartBands, MapDoc, MapNode } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { gridValues } from '../../utils/maps/map-cells'
import { axisColumns, readChart, shadeColumns } from '../../utils/maps/map-chart'
import { columnsOf } from '../../utils/maps/map-grid'
import { mapTables, readTable } from '../../utils/maps/map-tables'
import { LineIcon } from '../shared/icons'
import type { MenuEntry } from '../shared/MenuPopover'
import type { ChartPick } from './canvas-context'
import type { ActionBarItem } from './MapActionBar'
import { AcrossGlyph, AxesGlyph, BandsGlyph, UpGlyph } from './MapBarGlyphs'
import { LineColorGlyph } from './MapLineGlyphs'

/**
 * A chart's picks, as its menu (right-click, Shift+F10, its title bar's
 * button), its bar and its empty state offer them: **Table ›** (the map's
 * boxes shown as tables), **Across ›** and **Up ›** (the table's columns of
 * numbers or options), **Color by ›** (Box, or a column that has colors),
 * **Bands ›** (None, 2 by 2 to 5 by 5, Other…) and **Shade by ›** (None, or
 * a column that has colors and a formula of the two axes). Each pick is one
 * undo step (`maps-store`). At 2 by 2 its menu also has **Corner names ›**:
 * a row per corner saying its name, which puts the caret in that corner.
 */

type Kids = ReadonlyMap<string | null, readonly MapNode[]>

/** The picks in the order they are offered, each with its name. */
export const CHART_PICKS: readonly { pick: ChartPick; label: string }[] = [
  { pick: 'table', label: 'Table' },
  { pick: 'x', label: 'Across' },
  { pick: 'y', label: 'Up' },
  { pick: 'colorBy', label: 'Color by' },
  { pick: 'bands', label: 'Bands' },
  { pick: 'shadeBy', label: 'Shade by' },
]

/** The square band counts offered by name; any other is Other…. */
const SQUARE_BANDS = [2, 3, 4, 5] as const

const bandsName = (bands: MapChartBands) => `${bands.x} by ${bands.y}`
const isSquareChoice = (bands: MapChartBands) => bands.x === bands.y && (SQUARE_BANDS as readonly number[]).includes(bands.x)
const tableName = (table: MapNode) => table.text.trim() || 'Box'

/** A disabled line saying why a pick has nothing to offer. */
const nothing = (label: string): MenuEntry => ({ kind: 'item', label, disabled: true })

/**
 * The rows of one pick of chart `node`, the current choice checked.
 * `otherBands`: opens Bands › Other…. `newTable`: makes a table it reads.
 */
export function chartPickEntries(map: Pick<MapDoc, 'nodes' | 'manualOrder'>, kids: Kids, node: MapNode, pick: ChartPick, otherBands: () => void, newTable: () => void): MenuEntry[] {
  const store = () => useMapsStore.getState()
  const table = readTable(map, node)
  const chart = node.chart ?? {}
  if (pick === 'table') {
    const tables = mapTables(map, kids)
    return [
      ...(tables.length === 0 ? [nothing('No tables yet')] : tables.map((t): MenuEntry => ({ kind: 'item', label: tableName(t), radio: true, checked: t.id === table?.id, onSelect: () => { store().setChartTable(node.id, t.id) } }))),
      { kind: 'separator' },
      { kind: 'item', label: 'New table', onSelect: newTable },
    ]
  }
  if (pick === 'bands') {
    const bands = chart.bands
    return [
      { kind: 'item', label: 'None', radio: true, checked: bands === undefined, onSelect: () => { store().setChartBands(node.id, null) } },
      ...SQUARE_BANDS.map((n): MenuEntry => ({ kind: 'item', label: bandsName({ x: n, y: n }), radio: true, checked: bands?.x === n && bands.y === n, onSelect: () => { store().setChartBands(node.id, { x: n, y: n }) } })),
      {
        kind: 'item',
        label: 'Other…',
        radio: true,
        checked: bands !== undefined && !isSquareChoice(bands),
        ...(bands !== undefined && !isSquareChoice(bands) ? { note: bandsName(bands) } : {}),
        onSelect: otherBands,
      },
    ]
  }
  if (!table) return [nothing('Pick a table first')]
  if (pick === 'x' || pick === 'y') {
    const columns = axisColumns(table, gridValues(kids, table))
    if (columns.length === 0) return [nothing('No columns of numbers or options')]
    return columns.map((c): MenuEntry => ({ kind: 'item', label: c.name, radio: true, checked: chart[pick] === c.id, onSelect: () => { store().setChartColumn(node.id, pick, c.id) } }))
  }
  const columns = pick === 'colorBy' ? columnsOf(table).filter((c) => c.colors !== undefined) : shadeColumns(table, chart.x, chart.y)
  const current = columns.find((c) => c.id === chart[pick])
  return [
    { kind: 'item', label: pick === 'colorBy' ? 'Box' : 'None', radio: true, checked: current === undefined, onSelect: () => { store().setChartColumn(node.id, pick, null) } },
    ...(columns.length > 0 ? [{ kind: 'separator' } satisfies MenuEntry] : []),
    ...columns.map((c): MenuEntry => ({ kind: 'item', label: c.name, radio: true, checked: current?.id === c.id, onSelect: () => { store().setChartColumn(node.id, pick, c.id) } })),
  ]
}

/** What chart `node` has picked for `pick`, as its menu row says it. */
function pickedName(map: Pick<MapDoc, 'nodes'>, node: MapNode, pick: ChartPick): string {
  const table = readTable(map, node)
  const chart = node.chart ?? {}
  if (pick === 'table') return table ? tableName(table) : 'None'
  if (pick === 'bands') return chart.bands ? bandsName(chart.bands) : 'None'
  const columns = table ? columnsOf(table) : []
  const column = pick === 'shadeBy' && table
    ? shadeColumns(table, chart.x, chart.y).find((c) => c.id === chart.shadeBy)
    : columns.find((c) => c.id === chart[pick])
  if (column && (pick !== 'colorBy' || column.colors !== undefined)) return column.name
  return pick === 'colorBy' ? 'Box' : 'None'
}

/** Whether `pick` has nothing to choose from yet: a column before a table is picked, a shade before there are bands. */
function pickWaits(map: Pick<MapDoc, 'nodes'>, node: MapNode, pick: ChartPick): boolean {
  if (pick === 'table' || pick === 'bands') return false
  if (!readTable(map, node)) return true
  return pick === 'shadeBy' && node.chart?.bands === undefined
}

/** Summary note for a chart's custom axis settings (bounds / reversal). */
function axesSummary(node: MapNode): string {
  const x = node.chart?.xAxis
  const y = node.chart?.yAxis
  const hasBounds = x?.min !== undefined || x?.max !== undefined || y?.min !== undefined || y?.max !== undefined
  const hasReverse = x?.reverse === true || y?.reverse === true
  if (hasBounds && hasReverse) return 'Custom'
  if (hasBounds) return 'Fixed'
  if (hasReverse) return 'Reversed'
  return 'Auto'
}

/** The corners of a chart cut 2 by 2, as they are named to a reader, in the order they are drawn (`ChartRead.corners`). */
export const CHART_CORNERS = ['Top left', 'Top right', 'Bottom left', 'Bottom right'] as const

/**
 * The six picks of chart `node` as menu rows, each naming its choice and
 * opening its rows, with Axes… (`openAxes`) after Up so picking an axis and
 * setting it sit together; then, cut 2 by 2, Corner names › (`nameCorner`:
 * types in that corner), off while the chart draws no plot.
 */
export function chartMenuEntries(
  map: Pick<MapDoc, 'nodes' | 'manualOrder'>,
  kids: Kids,
  node: MapNode,
  otherBands: () => void,
  openAxes: () => void,
  nameCorner: (index: number) => void,
  newTable: () => void,
): MenuEntry[] {
  const table = readTable(map, node)
  const hasAxis = table !== null && (node.chart?.x !== undefined || node.chart?.y !== undefined)
  const picks = CHART_PICKS.map(({ pick, label }): MenuEntry => (pickWaits(map, node, pick)
    ? { kind: 'item', label, note: pickedName(map, node, pick), disabled: true }
    : { kind: 'item', label, note: pickedName(map, node, pick), children: chartPickEntries(map, kids, node, pick, otherBands, newTable), childrenWidth: 220 }))
  picks.splice(3, 0, {
    kind: 'item',
    label: 'Axes…',
    note: axesSummary(node),
    disabled: !hasAxis,
    onSelect: openAxes,
  })
  const bands = node.chart?.bands
  if (bands?.x !== 2 || bands.y !== 2) return picks
  const read = node.folded ? null : readChart(map, kids, node)
  const corners = read?.state === 'drawn' ? read.corners : null
  return [
    ...picks,
    corners === null
      ? { kind: 'item', label: 'Corner names', disabled: true }
      : {
          kind: 'item',
          label: 'Corner names',
          children: CHART_CORNERS.map((label, i): MenuEntry => ({ kind: 'item', label, ...(corners[i] ? { note: corners[i] } : {}), onSelect: () => nameCorner(i) })),
          childrenWidth: 220,
        },
  ]
}

const PICK_ICONS: Readonly<Record<ChartPick, () => ActionBarItem['icon']>> = {
  table: () => <LineIcon name="table" />,
  x: () => <AcrossGlyph />,
  y: () => <UpGlyph />,
  colorBy: () => <LineColorGlyph color={null} />,
  bands: () => <BandsGlyph />,
  shadeBy: () => <LineIcon name="wall" />,
}

/** The picks as the buttons of the selected chart's bar: each opens its rows under itself (`open`), plus Axes…. */
export function chartBarItems(
  expanded: ChartPick | 'axes' | null,
  open: (pick: ChartPick, button: HTMLButtonElement) => void,
  openAxes: () => void,
): ActionBarItem[] {
  const items = CHART_PICKS.map(({ pick, label }): ActionBarItem => ({
    id: `chart-${pick}`,
    label,
    popup: 'menu',
    expanded: expanded === pick,
    icon: PICK_ICONS[pick](),
    onPress: (button) => open(pick, button),
  }))
  items.splice(3, 0, {
    id: 'chart-axes',
    label: 'Axes…',
    popup: 'dialog',
    expanded: expanded === 'axes',
    icon: <AxesGlyph />,
    onPress: openAxes,
  })
  return items
}
