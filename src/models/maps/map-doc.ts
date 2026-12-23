/**
 * A map: one row of the `maps` table holding its nodes and links, as a
 * layout is one row holding its cells. A map is items inside items: a node
 * with a parent sits in that parent (a part's box, or an item under an
 * item); a node with no parent sits on the canvas where it was dropped
 * (`at`), or, with no `at` either, in Unsorted.
 */

import type { IconValue } from '../icon'

/** How a map is drawn: as boxes and loose notes on a canvas, or as a folding outline. */
export type MapView = 'canvas' | 'outline'

const MAP_VIEWS: readonly MapView[] = ['canvas', 'outline']

export function isMapView(v: unknown): v is MapView {
  return typeof v === 'string' && (MAP_VIEWS as readonly string[]).includes(v)
}

/** The drawing a new map opens in, and a stored map whose drawing does not read. */
export const DEFAULT_MAP_VIEW: MapView = 'canvas'

/**
 * A part is a titled box that holds items; an item is a line of text, which
 * can hold items too. A timeline, a chart, a board and a comparison are
 * objects placed on the canvas (`isMapObjectRole`): always at the top level
 * with a place, holding nothing, and not in the outline. A timeline draws
 * the dates of the items of the parts it shows; a chart draws the rows of
 * one table as dots, by two of its columns; a board draws them as cards, in
 * lanes made from one column's options; a comparison draws them side by
 * side, with their cells and the rows under them.
 */
export type MapNodeRole = 'part' | 'item' | 'timeline' | 'chart' | 'board' | 'comparison'

export function isMapNodeRole(v: unknown): v is MapNodeRole {
  return v === 'part' || v === 'item' || isMapObjectRole(v as MapNodeRole)
}

/** The roles that are objects on the canvas. */
export type MapObjectRole = 'timeline' | 'chart' | 'board' | 'comparison'

/** Whether a node of role `role` is an object on the canvas: placed at the top level, holding nothing, read by no outline, the end of no line. */
export function isMapObjectRole(role: MapNodeRole): role is MapObjectRole {
  return role === 'timeline' || role === 'chart' || role === 'board' || role === 'comparison'
}

/** The roles of the objects that read a table: a chart, a board, a comparison. */
type MapReaderRole = 'chart' | 'board' | 'comparison'

/** Whether a node of role `role` reads a table (`MapNode.reads`). */
export function isMapReaderRole(role: MapNodeRole): role is MapReaderRole {
  return role === 'chart' || role === 'board' || role === 'comparison'
}

/** Which parts a timeline shows: the top-level parts named (by id), and the loose notes or not. */
export interface MapTimelineShows {
  parts: string[]
  loose: boolean
}

/** How much time a timeline with a window of its own shows: a week wide, narrower, narrowest. */
export type MapTimelineScale = 'weeks' | 'months' | 'quarters'

export function isMapTimelineScale(v: unknown): v is MapTimelineScale {
  return v === 'weeks' || v === 'months' || v === 'quarters'
}

/** A timeline’s window: its scale and the first day it shows (`YYYY-MM-DD`, drawn from that day’s week). */
export interface MapTimelineSpan {
  scale: MapTimelineScale
  start: string
}

/** The name a new timeline gets, and one left unnamed keeps. */
export const DEFAULT_TIMELINE_NAME = 'Timeline'

/** The name a new chart gets, and one left unnamed keeps. */
export const DEFAULT_CHART_NAME = 'Chart'

/** The name a new board gets, and one left unnamed keeps. */
export const DEFAULT_BOARD_NAME = 'Board'

/** The name a new comparison of a table's rows gets, and one left unnamed keeps. */
export const DEFAULT_COMPARISON_NAME = 'Comparison'

/** The name an object of role `role` gets, and keeps when left unnamed. */
export const MAP_OBJECT_NAMES: Readonly<Record<MapObjectRole, string>> = { timeline: DEFAULT_TIMELINE_NAME, chart: DEFAULT_CHART_NAME, board: DEFAULT_BOARD_NAME, comparison: DEFAULT_COMPARISON_NAME }

/**
 * What a comparison draws of its table (`MapNode.reads`): the rows it
 * compares, by id (absent: every row of the table that is under no other
 * row), drawn in the table's order whatever order they are stored in; and
 * the columns it leaves out, the added ones by id and Start and End by key
 * (absent: none, so it draws every column the table draws); and the columns
 * whose best value it marks, by the same two names, with which end is best.
 */
export interface MapCompare {
  rows?: string[]
  omit?: string[]
  omitDates?: MapDateColumnKey[]
  best?: Record<string, MapCompareBest>
  bestDates?: Partial<Record<MapDateColumnKey, MapCompareBest>>
}

/** Which of a column's values is its best in a comparison: the highest number (the latest day), or the lowest (the earliest). */
export type MapCompareBest = 'high' | 'low'

/** How many bands a chart is cut into, across and up. */
export interface MapChartBands {
  x: number
  y: number
}

/** The fewest and the most bands a chart has either way, and the longest name of one of its corners. */
export const MAP_CHART_BANDS_MIN = 2
export const MAP_CHART_BANDS_MAX = 12
export const MAP_CHART_CORNER_MAX = 60

/** How a board aggregates a numeric column across cards in each lane. */
export type MapBoardTotalFn = 'sum' | 'avg'

/** Optional lane total metric on a board: a numeric column and aggregation function. */
export interface MapBoardTotal {
  columnId: string
  fn: MapBoardTotalFn
}

/** What a board's lanes come from when it is no column: a card's status, or its type. */
export type MapBoardField = 'status' | 'type'

/**
 * What a board draws of its table (`MapNode.reads`): the column whose
 * options are its lanes, by its id (absent, or naming no column with
 * options: no lanes), its rows (absent: one per box inside the table,
 * the item rows directly in the table first; `none`: one row), whether an
 * Unassigned lane is shown for blank/unrecognized values (`unassigned`),
 * and an optional numeric total beside each lane's card count (`total`).
 */
export interface MapBoard {
  lanes?: string
  /** Lanes by the cards' own status or type instead of a column (`lanes` is then not read); the board can then read any box. */
  by?: MapBoardField
  rows?: 'none'
  unassigned?: true
  total?: MapBoardTotal
}

/** Per-axis range and direction settings on a chart (absent = auto bounds, normal direction). */
export interface MapChartAxis {
  min?: number
  max?: number
  reverse?: true
}

/**
 * What a chart draws of its table (`MapNode.reads`), each column by its id:
 * the column across and the column up, the column its dots are colored by
 * (absent: by the box inside the table each row is in), its bands (absent:
 * none), the column its bands are shaded by (absent: lines only), the
 * names of its four corners at 2 by 2 (top left, top right, bottom left,
 * bottom right; a blank one unnamed), and optional per-axis bounds/reversal.
 */
export interface MapChart {
  x?: string
  y?: string
  colorBy?: string
  bands?: MapChartBands
  shadeBy?: string
  corners?: string[]
  xAxis?: MapChartAxis
  yAxis?: MapChartAxis
}

/** A box can display a table or a side-by-side comparison instead of its usual list. */
export type MapPartForm = 'grid' | 'comparison'

/** The built-in columns of a table (before the added columns). */
export type MapFixedColumnKey = 'item' | MapBoardField | MapDateColumnKey

/** The built-in columns that hold an item's dates: a table can leave either out (Item, the row itself, never). */
export type MapDateColumnKey = 'start' | 'end'

/** Stored widths (canvas units) for a table's built-in columns; absent = auto width. */
export type MapGridColumnWidths = Partial<Record<MapFixedColumnKey, number>>

/** The names a table gives its built-in columns (trimmed, at most `MAP_COLUMN_NAME_MAX`); absent = Item, Status, Type, Start, End. */
export type MapGridColumnNames = Partial<Record<MapFixedColumnKey, string>>

/** Narrowest usable widths (canvas units) for table columns by kind, and widest width for any column. */
export const MAP_GRID_COL_WIDTH_MIN: Readonly<Record<MapFixedColumnKey | 'added', number>> = {
  item: 100,
  status: 72,
  type: 72,
  start: 64,
  end: 64,
  added: 72,
}
export const MAP_GRID_COL_WIDTH_MAX = 600

/** A column added to a part shown as a grid (after Item, Start and End): its id (unique in its map) and name. */
export interface MapGridColumn {
  id: string
  name: string
  /**
   * One formula for every item row whose own cell in the column is blank
   * (`utils/maps/map-formula`): text that starts with `=`, at most
   * `MAP_FORMULA_MAX` long. Absent: a plain column.
   */
  formula?: string
  /**
   * What its cells can say, in order (a cell then opens this list instead of
   * a text field): at most `MAP_OPTION_LIMIT` of them, each trimmed, at most
   * `MAP_OPTION_MAX` long and once in the list without regard to case. Never
   * with `formula`. Absent: any text.
   */
  options?: string[]
  /** How its cells are colored (`utils/maps/map-colors`). Absent: not at all. */
  colors?: MapColumnColors
  /** Column width in canvas units (whole number in bounds); absent = auto width. */
  width?: number
  /** Left out of the table as drawn (its cells and formulas kept, still named in formulas); absent = drawn. */
  hidden?: true
}

/** How a color rule tests a cell against its value. */
export type MapColorTest = 'is' | 'atLeast' | 'over' | 'atMost' | 'under'

export const MAP_COLOR_TESTS: readonly MapColorTest[] = ['is', 'atLeast', 'over', 'atMost', 'under']

export function isMapColorTest(v: unknown): v is MapColorTest {
  return typeof v === 'string' && (MAP_COLOR_TESTS as readonly string[]).includes(v)
}

/** One color rule: cells that pass `test` against `value` (a number, an option, text) take `color`, a hex. */
export interface MapColorRule {
  test: MapColorTest
  value: string
  color: string
}

/**
 * A column's colors. Rules are discrete: the first that fits a cell colors
 * it (at most `MAP_COLOR_RULE_LIMIT`, never none). A scale is continuous:
 * from `low` to `high`, through `mid` when it has one, along the column's
 * numbers from `from` to `to` (absent: its lowest and highest) or along its
 * options' order.
 */
export type MapColumnColors =
  | { kind: 'rules'; rules: MapColorRule[] }
  | { kind: 'scale'; low: string; high: string; mid?: string; from?: number; to?: number }

/** A column's most options, and an option's longest text. */
export const MAP_OPTION_LIMIT = 50
export const MAP_OPTION_MAX = 100

/** A column's most color rules, and a rule's longest value. */
export const MAP_COLOR_RULE_LIMIT = 20
export const MAP_COLOR_VALUE_MAX = 100

/** The name a new column gets, and one left unnamed keeps. */
export const DEFAULT_COLUMN_NAME = 'Column'

/** A column name's longest length. */
export const MAP_COLUMN_NAME_MAX = 100

/** A part's most added columns. */
export const MAP_COLUMN_LIMIT = 50

/** A cell's longest text. */
export const MAP_CELL_MAX = 2000

/** A column formula's longest text, its `=` included. */
export const MAP_FORMULA_MAX = 500

/** A place on the canvas, in canvas units. */
export interface MapPoint {
  x: number
  y: number
}

export interface MapNode {
  /** Unique within its map (not across maps): links and children name it. */
  id: string
  /** The node it sits in; null at the top level. */
  parentId: string | null
  /** Its place among its siblings (the nodes with the same parent), lowest first. */
  order: number
  role: MapNodeRole
  /** The words. An item that is a task keeps a copy of the task's title here, so the words outlive the task. */
  text: string
  /** Its kind (`mapKinds`); absent = none. One that names no kind is drawn as none. */
  kindId?: number
  /**
   * Its status, one of the app's own (`statuses`); absent = none. One that names no status is drawn as none. A task
   * item has none: its status is its task's.
   */
  statusId?: number
  /** Its own color, a hex as a type's is (a part's tint, a note's); absent = its type's. */
  color?: string
  /** The notes behind it, opened on demand. */
  notes?: string
  /** Reviewed and resolved on this map. Independent of any linked task's status. */
  resolved?: true
  /**
   * The task this item is (`todos.id`). Optional and never named `todoId`:
   * the table registry treats a row type with a required `todoId` as a
   * task's own rows, which a task's delete takes with it. A task sits in at
   * most one place on one map.
   */
  taskId?: number
  /** Where a top-level node sits on the canvas; absent with no parent = in Unsorted. */
  at?: MapPoint
  /** Folded: its children are hidden. Only `true` is stored. */
  folded?: true
  /** A sequence: its children are numbered steps. Only `true` is stored. */
  steps?: true
  /**
   * Its start date, a calendar day as `YYYY-MM-DD` (an item or a part; a
   * task item has none: its dates are its task's). One date alone, a start or an end, is one day.
   */
  start?: string
  /** Its end date, as `start` is; with a start, after it. */
  end?: string
  /** A timeline's parts (absent: every top-level part and the loose notes). */
  shows?: MapTimelineShows
  /** A timeline’s window (absent: it fits every date it shows). */
  span?: MapTimelineSpan
  /** A chart's, a board's or a comparison's table: the id of a part shown as a grid. Absent, or naming none: the object reads nothing. */
  reads?: string
  /** What a chart draws of its table. */
  chart?: MapChart
  /** What a board draws of its table. */
  board?: MapBoard
  /** What a comparison draws of its table. */
  compare?: MapCompare
  /** A table or an explicit side-by-side comparison. */
  form?: MapPartForm
  /** A part's added columns, in order; kept while it is shown as a list. */
  columns?: MapGridColumn[]
  /** A table's stored widths for Item, Start and End (canvas units); kept while it is shown as a list. */
  columnWidths?: MapGridColumnWidths
  /** A table's own names for Item, Start and End; kept while it is shown as a list. */
  columnNames?: MapGridColumnNames
  /**
   * The date columns a table leaves out, each once. Absent: both are drawn, and nothing was chosen yet (a box
   * first shown as a table leaves both out when nothing in it has a date); empty: both, chosen.
   */
  hiddenColumns?: MapDateColumnKey[]
  /** The items' status and type drawn as columns of the table, each once. Absent: neither. */
  fieldColumns?: MapBoardField[]
  /**
   * The text of its cells in added columns, by column id (an item, as a row
   * of a grid). A cell travels with its item; where no column has its id it
   * is not drawn. Blank cells are not stored.
   */
  cells?: Record<string, string>
  /**
   * A placed part's or note's width on the canvas (canvas units, a whole
   * number from `MAP_NODE_WIDTH_MIN` to `MAP_NODE_WIDTH_MAX`), set by its
   * width handle; absent = its own width. Its height follows its content.
   * Not drawn on a part shown as a grid or side by side.
   */
  width?: number
}

/** A part's or note's narrowest and widest width set by hand (canvas units). */
export const MAP_NODE_WIDTH_MIN = 140
export const MAP_NODE_WIDTH_MAX = 720

/** How a line is drawn: a solid, dashed or dotted stroke. */
export type MapLinkStyle = 'solid' | 'dashed' | 'dotted'

export const MAP_LINK_STYLES: readonly MapLinkStyle[] = ['solid', 'dashed', 'dotted']

export function isMapLinkStyle(v: unknown): v is MapLinkStyle {
  return typeof v === 'string' && (MAP_LINK_STYLES as readonly string[]).includes(v)
}

/** Where a line has heads: at neither end, at its `to` end, or at both. */
export type MapLinkEnds = 'none' | 'end' | 'both'

export const MAP_LINK_ENDS: readonly MapLinkEnds[] = ['none', 'end', 'both']

export function isMapLinkEnds(v: unknown): v is MapLinkEnds {
  return typeof v === 'string' && (MAP_LINK_ENDS as readonly string[]).includes(v)
}

/** A side of a node a line's end keeps to. An item in a part has a left and a right; a part and a note all four. */
export type MapLinkSide = 'left' | 'right' | 'top' | 'bottom'

const MAP_LINK_SIDES: readonly MapLinkSide[] = ['left', 'right', 'top', 'bottom']

export function isMapLinkSide(v: unknown): v is MapLinkSide {
  return typeof v === 'string' && (MAP_LINK_SIDES as readonly string[]).includes(v)
}

/**
 * A line between two nodes (items, notes or parts; never an object): a
 * cross-link, or with `arrow` an arrow from `from` to `to`. Its look is
 * stored only where it differs from what its heads imply, so a line written
 * before lines had a look reads as it always drew: a cross-link dashed with
 * no head, an arrow solid with one (`utils/maps/link-look.linkLook`).
 */
export interface MapLink {
  /** Unique within its map. */
  id: string
  from: string
  to: string
  /** The words the user typed on it. */
  label?: string
  /** A head at `to`: an arrow from `from` to `to` (order across parts). Only `true` is stored, never with `ends`. */
  arrow?: true
  /** Heads at both ends. Only `both` is stored (one head is `arrow`, none is neither). */
  ends?: 'both'
  /** Its stroke, stored only when it is not its heads' own: dashed with none, solid with one or two. */
  style?: MapLinkStyle
  /** Its own color, a hex; absent = the canvas's line color. */
  color?: string
  /** The side of `from` it leaves from; absent = chosen by where the other end lies. */
  fromSide?: MapLinkSide
  /** The side of `to` it lands on; absent = chosen by where the other end lies. */
  toSide?: MapLinkSide
}

/** The highest number given to a node, a column and a line, where the one that had it was removed (`map-ids`). */
export interface MapLastIds {
  n?: number
  c?: number
  l?: number
}

export interface MapDoc {
  id?: number
  name: string
  /**
   * Its tab's icon, as a layout's (`IconValue`): absent, never picked (the
   * map glyph); `{ kind: 'none' }`, No icon. Set in Name, icon and color….
   */
  icon?: IconValue
  /**
   * Its color, as a layout's hue (`utils/layout-hue.isLayoutHue`): a preset's
   * name or a hex; absent, the accent. Its open tab glows in it, and a line
   * icon or a muted emoji takes it there.
   */
  hue?: string
  /** The map tabs' order, lowest first. */
  sortOrder: number
  view: MapView
  /** Read placed branches by their sibling order, independent of Canvas positions. */
  manualOrder?: true
  /** Put away: no tab while it is closed; still found, exported and backed up. */
  archived?: true
  /** The last ids given, so a removed one is never given again. */
  lastIds?: MapLastIds
  nodes: MapNode[]
  links: MapLink[]
  createdAt: Date
  modifiedAt: Date
}

export type PersistedMapDoc = MapDoc & { id: number }

/** The name a map with none gets. */
export const DEFAULT_MAP_NAME = 'Map'

/** A map's longest name. */
export const MAP_NAME_MAX = 200

/**
 * A map's most nodes and most links. A map holds about 50 items; past these
 * the rest of a stored or imported map is dropped (a repair, with a
 * warning), as a layout's parts past `LAYOUT_PART_LIMIT` are.
 */
export const MAP_NODE_LIMIT = 2000
export const MAP_LINK_LIMIT = 2000

/** An item's longest words: an item is a short line; a longer one is cut to this. */
export const MAP_TEXT_MAX = 2000

/** An item's longest notes. */
export const MAP_NOTES_MAX = 100_000

/** A link's longest label. */
export const MAP_LINK_LABEL_MAX = 200

/** A node or link id's longest length. */
export const MAP_ID_MAX = 64

/** How far from the origin a canvas place may be, either way, on either axis. */
export const MAP_COORD_MAX = 1_000_000
