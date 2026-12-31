import { create } from 'zustand'
import { mapRepository } from '../../data/maps/map-repository'
import { MAP_NAME_MAX, type MapBoardField, type MapBoardTotal, type MapChartAxis, type MapChartBands, type MapColumnColors, type MapCompareBest, type MapDoc, type MapFixedColumnKey, type MapGridColumn, type MapLink, type MapLinkEnds, type MapLinkSide, type MapLinkStyle, type MapNode, type MapNodeRole, type MapObjectRole, type MapPoint, type MapTimelineShows, type MapTimelineSpan, type MapView, type PersistedMapDoc } from '../../models/maps/map-doc'
import { MAP_KIND_NAME_MAX, type MapKind, type PersistedMapKind } from '../../models/maps/map-kind'
import { sameIcon } from '../../models/icon'
import {
  addLink,
  addNode,
  dropLostTasks,
  duplicateMap,
  emptyMap,
  moveNode,
  removeLink,
  removeNode,
  moveLinkEnd,
  pointLink,
  reverseLink,
  setLinkColor,
  setLinkEnds,
  setLinkLabel,
  setLinkStyle,
  setNodeFolded,
  setNodeKind,
  setNodesStatus,
  setNodesColor,
  setNodeNotes,
  setNodeRole,
  setNodeSteps,
  setNodeTask,
  setNodeText,
  setNodeWidth,
  addTaskItems,
  addTimeline,
  oneTaskPlace,
  setNodeDates,
  setTimelineShown,
  setTimelineSpan,
  type TimelineShowKey,
  withKindRestored,
  withoutKind,
  withoutTask,
  withTaskTitles,
  withMapLook,
  type MapLook,
  type MapNodeTarget,
  type TaskItemsTarget,
  type NewMapLink,
  type NewMapNode,
  pastMapLimit,
  withFoldsOf,
} from '../../utils/maps/map-edits'
import { setPlaces } from '../../utils/maps/canvas-edits'
import { mapBeside } from '../../utils/maps/map-tabs'
import { leftReading, linesGone, moveToMap } from '../../utils/maps/map-transfer'
import { itemRoots } from '../../utils/maps/item-selection'
import { plural } from '../../utils/text'
import { addComparison, compareBox, setCompareBest, setCompareColumn, setCompareRows, setCompareTable } from '../../utils/maps/compare-edits'
import { addBoard, moveBoardCard, setBoardField, setBoardLanes, setBoardRows, setBoardTable, setBoardTotal, setBoardUnassigned, type BoardRows } from '../../utils/maps/board-edits'
import { addChart, setChartAxes, setChartBands, setChartColumn, setChartCorner, setChartTable, type ChartColumnKey } from '../../utils/maps/chart-edits'
import { addColumn, fixedColumnName, moveColumn, removeColumn, renameColumn, renameColumnOption, setCell, setColumnFormula, setColumnOptions, setColumnsHidden, setColumnWidth, setFixedColumnName, setPartForm, type CellColumnKey, type GridColumnWidthKey, type HideableColumnKey, hideableColumnName } from '../../utils/maps/map-grid'
import { applyBulkCellEdits, type BulkCellEdit } from '../../utils/maps/map-grid-bulk'
import { addColumnFromTemplate, applyColumnTemplate, duplicateColumn, duplicateSelection, type CopiedColumnTemplate, type DuplicateSelectionOptions } from '../../utils/maps/map-duplicate'
import { setColumnColors } from '../../utils/maps/map-colors'
import type { MapDates } from '../../utils/maps/map-dates'
import type { BoardFacts } from '../../utils/maps/map-board'
import { sortGrid, type GridSortBy } from '../../utils/maps/map-sort'
import { foldAll, unfoldAll } from '../../utils/maps/fold-all'
import { checkLink, type LinkCheck } from '../../utils/maps/map-links'
import { linkEnds } from '../../utils/maps/link-look'
import { registerModuleReset, registerModuleSettle } from '../../utils/module-reset'
import { onPageHide } from '../../utils/page-hide'
import { undoable } from '../undoable'
import { UndoGone, UndoRefused, useUndoStore } from '../undo-store'
import { assertNoReplaceHold, refusedByReplaceHold, registerReplaceSettle, replaceHoldActive } from '../replace-hold'
import { useNoteStore } from '../note-store'
import { withIdsKept, withIdsNoted } from '../../utils/maps/map-ids'
import { UNASSIGNED_LANE } from '../../utils/maps/map-board'
import { showNodeAs, type BoxForm } from '../../utils/maps/box-form'

/**
 * The Maps store: the maps (one document each), their kinds, and which map
 * is open. As layouts: every edit is a pure function over the open map's
 * document (`utils/maps/map-edits`), applied here, written at once and
 * recorded with `undoable` as one step holding the documents before and
 * after. Its undo and redo write those documents back; they are refused
 * while another map is open (`Open map “…” to undo …`) or a data replace
 * holds writes, and dropped once their map is gone. Map edits are not
 * History rows: History reads the task log.
 *
 * The drawing (`view`) and a node's fold are view state: written, never a
 * step.
 *
 * Writes run one at a time, in the order made (`queueWrite`), so the
 * database ends as the screen does; a load waits for them and reads again
 * when one started during its read. A failed write says so and reloads the
 * maps from the database.
 *
 * The open map is remembered in this browser (`localStorage`,
 * `OPEN_MAP_KEY`), not in the data: it is not part of an export.
 */

/** The `localStorage` key of the map last open. */
const OPEN_MAP_KEY = 'todo2-maps-open-map'

/** The name a new table gets, selected so typing renames it. */
const NEW_TABLE_NAME = 'Table'
/** The blank rows a new table starts with. */
const NEW_TABLE_ROWS = 3

function rememberedOpenMap(): number | null {
  try {
    const n = Number(localStorage.getItem(OPEN_MAP_KEY))
    return Number.isSafeInteger(n) && n > 0 ? n : null
  } catch {
    return null
  }
}

function rememberOpenMap(id: number | null): void {
  try {
    if (id === null) localStorage.removeItem(OPEN_MAP_KEY)
    else localStorage.setItem(OPEN_MAP_KEY, String(id))
  } catch {
    // Storage off (a private window): the first map opens next time.
  }
}

// ── Writes, one at a time ───────────────────────────────────────────────

/** The writes queued so far (each starts once the one before has settled); never rejects. */
let writing: Promise<void> = Promise.resolve()
/** Bumped when a write is queued: a load that saw it change reads again. */
let writesQueued = 0
let writtenSinceReset = false
registerModuleReset(() => {
  writing = Promise.resolve()
  writesQueued = 0
  writtenSinceReset = false
})
/**
 * The tasks let go because they were gone, and the item each left (`syncTasks`):
 * a task that returns while the page runs (its delete undone: the same id) is
 * taken by that item again. Forgotten when the data is replaced (an id may
 * then name another task).
 */
const lostTasks = new Map<number, { mapId: number; nodeId: string }>()
/**
 * From the start of a data replace until the maps are read again (or the
 * replace ends without writing): the tasks may already be the new data's
 * while the maps are still the old, so `syncTasks` waits (it would let go
 * of every task the old maps hold).
 */
let tasksStale = false
/**
 * Whether the replace under way reached Maps' reload (`reloadAfterReplace`,
 * an `onDataReplaced` listener). One that never does failed before its
 * write landed (the tasks and the maps are both still the old data), so the
 * sync comes back on as it ends.
 */
let replaceReachedMaps = false
registerModuleReset(() => {
  lostTasks.clear()
  tasksStale = false
  replaceReachedMaps = false
})

// The test setup waits for them after each test; a data replace before its write.
registerModuleSettle(() => writing, () => writtenSinceReset)
registerReplaceSettle(() => {
  // Called as a replace begins (under its hold): the maps are of the old data until read again.
  tasksStale = true
  replaceReachedMaps = false
  lostTasks.clear()
  return writing
})

/** Queues `write` after the writes before it; resolves or rejects with it. */
function queueWrite<T>(write: () => Promise<T>): Promise<T> {
  writtenSinceReset = true
  writesQueued++
  const run = writing.then(write)
  writing = run.then(() => {}, () => {})
  return run
}

/** The maps whose newest write hasn't finished, as they are to be stored. */
const unsaved = new Map<number, PersistedMapDoc>()
registerModuleReset(() => { unsaved.clear() })

/** Queues a write of `docs`, kept in `unsaved` until it is through. */
function putMaps(docs: readonly PersistedMapDoc[]): Promise<void> {
  for (const d of docs) unsaved.set(d.id, d)
  return queueWrite(() => mapRepository.putAll(docs)).finally(() => {
    for (const d of docs) if (unsaved.get(d.id) === d) unsaved.delete(d.id)
  })
}

// Hidden or closed right after an edit: what is not stored yet is written now, past the queue (which writes the same
// again if the page stays). After the fields' own saves, which run in the same event: a microtask.
onPageHide(() => queueMicrotask(() => {
  if (unsaved.size === 0 || replaceHoldActive()) return
  mapRepository.putAllOnClose([...unsaved.values()])
}))

/** How many times a load reads again while writes keep landing. */
const MAX_LOAD_READS = 5

/** Numbers the merge keys of steps made without one. */
let stepSerial = 0

/**
 * The newest step made here: the open map as it left it, and how it was
 * recorded. A push the canvas finds on exactly that map joins the step.
 */
let lastStep: { doc: PersistedMapDoc; mergeKey: string; description: string; openId: number | undefined; showed: boolean; before: readonly PersistedMapDoc[]; others: readonly number[] } | null = null
registerModuleReset(() => {
  stepSerial = 0
  lastStep = null
})

/** The merge key of the step that made line `linkId`: its label, typed straight after, joins that step. */
const linkStepKey = (mapId: number | null, linkId: string) => `maps:link:${mapId}:${linkId}`

/** The load in flight (`ensureLoaded` shares it). */
let loading: Promise<void> | null = null
registerModuleReset(() => { loading = null })

// ── The store ───────────────────────────────────────────────────────────

/** How an edit is recorded. */
interface MapEditOptions {
  /** Merges a run of edits under one key into one step (an item's words typed letter by letter). */
  mergeKey?: string
  /** No snackbar for the step. */
  quiet?: boolean
  /** The map to edit (default: the open one). Its undo needs that map open. */
  mapId?: number
}

interface MapsState {
  /** Every map, in the tabs' order. */
  maps: PersistedMapDoc[]
  /** Every kind, in order. */
  kinds: PersistedMapKind[]
  /** The map open (on the Maps page); null with no map. */
  openMapId: number | null
  /** Whether the maps have been read since the page loaded (or the data was replaced). */
  loaded: boolean

  /** Reads the maps and the kinds (writing the starter kinds when there are neither) and opens the map last open, else the first. */
  load: () => Promise<void>
  /** `load` once; later calls do nothing (a failed load is tried again). */
  ensureLoaded: () => Promise<void>
  /** After a data replace: reads again, if the maps had been read. */
  reloadAfterReplace: () => Promise<void>

  openMap: (id: number) => void
  /** A new, empty map after the others, opened; its id, or null when it wasn't stored. */
  createMap: (name: string, look?: MapLook) => Promise<number | null>
  /**
   * A copy of map `id` after the others, opened (its items are plain items: a task sits on one map), with its
   * icon and color unless `look` says otherwise; its id, or null.
   */
  duplicateMap: (id: number, name: string, look?: MapLook) => Promise<number | null>
  /** Renames a map, and with `look` sets its icon and color in the same write (Name, icon and color…): one step. */
  renameMap: (id: number, name: string, look?: MapLook) => boolean
  /** Moves things or items of the open map to another map, into its box `into` when given, tasks staying tasks: one step over both. */
  moveToMap: (ids: readonly string[], toId: number, into?: string) => boolean
  /** Archives a map (its tab goes; open, the map beside it opens) or restores it: one step. */
  setMapArchived: (id: number, archived: boolean) => boolean
  /** Removes a map: one step (its undo puts the map back). */
  removeMap: (id: number) => Promise<boolean>
  /** Puts the maps in this order: one step. */
  reorderMaps: (orderedIds: readonly number[]) => Promise<boolean>
  /** Switches the open map's drawing (view state, no step). */
  setView: (view: MapView) => void

  /**
   * Applies `fn` to the open map's document (or `opts.mapId`'s), writes the
   * result and records it as one step named `description`; whether it
   * changed (`fn` returning its argument changes nothing). An edit that
   * takes the map past what one map holds is refused, with a notice.
   */
  edit: (description: string, fn: (doc: PersistedMapDoc) => MapDoc, opts?: MapEditOptions) => boolean

  /** The open map's edits, each one step (`utils/maps/map-edits` says what each does). */
  addNode: (spec?: NewMapNode) => string | null
  setNodeText: (id: string, text: string) => boolean
  setNodeRole: (id: string, role: Exclude<MapNodeRole, MapObjectRole>) => boolean
  setNodeKind: (id: string, kindId: number | null) => boolean
  /** Gives plain nodes `ids` status `statusId` (null: none): one step. A task item's status is its task's (`services/maps/map-status`). */
  setNodesStatus: (ids: readonly string[], statusId: number | null) => boolean
  /** Sets an item's or a part's dates (`YYYY-MM-DD`; null and null clear them): one step, `Set the dates of “…”`. */
  setNodeDates: (id: string, start: string | null, end: string | null) => boolean
  /** A new timeline at `at` on the canvas, named `Timeline` (or `opts.name`), showing every part (or `opts.shows`): one step; its id. */
  addTimeline: (at: MapPoint, opts?: { name?: string; shows?: MapTimelineShows }) => string | null
  /** Shows or hides a part (or the loose notes) in timeline `id`: one step. */
  setTimelineShown: (id: string, key: TimelineShowKey, on: boolean) => boolean
  /** Gives timeline `id` a window (its scale and first day; null: it fits its dates again): one step. */
  setTimelineSpan: (id: string, span: MapTimelineSpan | null) => boolean
  /** A new chart at `at` on the canvas, named `Chart` (or `opts.name`), reading `opts.reads` or the map's sole table: one quiet step; its id. */
  addChart: (at: MapPoint, opts?: { name?: string; reads?: string }) => string | null
  /** Has chart `id` read table `tableId` (null: none), its first two columns of numbers across and up: one step. */
  setChartTable: (id: string, tableId: string | null) => boolean
  /** Sets the column chart `id` draws across (`x`) or up (`y`), colors its dots by or shades its bands by (null: none): one step. */
  setChartColumn: (id: string, key: ChartColumnKey, columnId: string | null) => boolean
  /** Cuts chart `id` into bands across and up (null: none): one step. */
  setChartBands: (id: string, bands: MapChartBands | null) => boolean
  /** Sets chart `id`'s Across/Up axis bounds and reversal: one step. */
  setChartAxes: (id: string, axes: { xAxis?: MapChartAxis | null; yAxis?: MapChartAxis | null }) => boolean
  /** Names corner `index` of chart `id` (blank: unnamed): one step. */
  setChartCorner: (id: string, index: number, name: string) => boolean
  /** A new board at `at` on the canvas, named `Board` (or `opts.name`), reading `opts.reads` (and optional `opts.lanes`) or the map's sole table: one quiet step; its id. */
  addBoard: (at: MapPoint, opts?: { name?: string; reads?: string; lanes?: string }) => string | null
  /**
   * A new table at `at` on the canvas, named `Table`, with Item, one column of its own and three blank rows,
   * read by chart, board or comparison `readBy` when one is named: one quiet step; its id.
   */
  addTable: (at: MapPoint, readBy?: string) => string | null
  /** Has board `id` read table `tableId` (null: none), its lanes that table's first column with options: one step. */
  setBoardTable: (id: string, tableId: string | null) => boolean
  /** Makes board `id`'s lanes from column `columnId` of its table (null: none): one step. */
  setBoardLanes: (id: string, columnId: string | null) => boolean
  /** Makes board `id`'s lanes the cards' statuses or types: one step. */
  setBoardField: (id: string, by: MapBoardField) => boolean
  /** Sets board `id`'s rows, the boxes inside its table or one row: one step. */
  setBoardRows: (id: string, rows: BoardRows) => boolean
  /** Shows or hides the Unassigned lane on board `id`: one step. */
  setBoardUnassigned: (id: string, on: boolean) => boolean
  /** Sets or clears board `id`'s lane total metric (Sum or Average of a numeric column): one step. */
  setBoardTotal: (id: string, total: MapBoardTotal | null) => boolean
  /** Moves item row `itemId`'s card on board `id` to the lane of `option` (the row's cell says it): one step, `Moved “…” to …`. */
  moveBoardCard: (id: string, itemId: string, option: string | null) => boolean
  /** A new comparison at `at` on the canvas, named `Comparison` (or `opts.name`), comparing `opts.rows` (else every row) of `opts.reads` or the map's sole table: one quiet step; its id. */
  addComparison: (at: MapPoint, opts?: { name?: string; reads?: string; rows?: readonly string[] }) => string | null
  /** Has comparison `id` read table `tableId` (null: none), comparing every row of it: one step. */
  setCompareTable: (id: string, tableId: string | null) => boolean
  /** Has comparison `id` compare rows `rows` of its table (null: every row): one step. */
  setCompareRows: (id: string, rows: readonly string[] | null) => boolean
  /** Has comparison `id` draw its table's column `key` (Start, End or an added one) or leave it out: one step. */
  setCompareColumn: (id: string, key: CellColumnKey, shown: boolean) => boolean
  /** Has comparison `id` mark the best value of its table's column `key`: the highest, the lowest or none (null): one step. */
  setCompareBest: (id: string, key: CellColumnKey, best: MapCompareBest | null) => boolean
  /** Shows part `id` as a grid or as its list (its columns and cells kept): one step. */
  /** Shows a box or a note as `form` (`utils/maps/box-form`); `sideBySide`: it is drawn as a comparison now. */
  showAs: (id: string, form: Exclude<BoxForm, 'comparison'>, sideBySide?: boolean) => boolean
  /** A box or a note made a table with a comparison of its rows at `at` (`compare-edits.compareBox`), one step; the comparison's id. */
  compareBox: (id: string, at: MapPoint, name?: string) => string | null
  /** Adds a column named `Column` to part `id` (its name is typed after): one quiet step; its id. */
  addColumn: (id: string) => string | null
  /** Renames a column of part `id` (blank: `Column`): one quiet step. */
  renameColumn: (id: string, columnId: string, name: string) => boolean
  /** Names built-in column `key` of part `id`'s table (blank: Item, Start or End again): one quiet step. */
  renameFixedColumn: (id: string, key: MapFixedColumnKey, name: string) => boolean
  /** Leaves date column `key` out of part `id`'s table, or draws it again (the items' dates stay): one step. */
  /** Leaves columns `keys` out of table `id`, or draws them again: one undo step. */
  setColumnsHidden: (id: string, keys: readonly HideableColumnKey[], hidden: boolean) => boolean
  /** Sets a column's formula from what was typed, or takes it off (null or blank): one step, `Set the formula of column “…”`. */
  setColumnFormula: (id: string, columnId: string, formula: string | null) => boolean
  /**
   * Sets a column's options in the order given, or takes them off (null or none): one step, named for what
   * changed (`Added option “…” to column “…”`, `Removed option …`, `Reordered the options of column “…”`).
   */
  setColumnOptions: (id: string, columnId: string, options: readonly string[] | null) => boolean
  /**
   * Renames an option, and with it every cell that holds it and every color rule on it: one step,
   * `Renamed option “…” to “…”`. `base`: the column's options set to that list in the same step.
   */
  renameColumnOption: (id: string, columnId: string, from: string, to: string, base?: readonly string[]) => boolean
  /**
   * Sets a column's color rules or its scale, or takes its colors off (null): one step; edits under one
   * `mergeKey` (a value typed, a color dragged in the picker) are one.
   */
  setColumnColors: (id: string, columnId: string, colors: MapColumnColors | null, mergeKey?: string) => boolean
  /**
   * Sorts table `id` by a column, ascending or descending (`utils/maps/map-sort`): one step, `Sorted “…” by …`.
   * `dates`: the rows' dates where they are not the nodes' own (a task item's are its task's).
   */
  sortGrid: (id: string, by: GridSortBy, direction: 'asc' | 'desc', dates?: ReadonlyMap<string, MapDates>, facts?: BoardFacts) => boolean
  /** Moves a column of part `id` one place left or right: one quiet step. */
  moveColumn: (id: string, columnId: string, delta: -1 | 1) => boolean
  /** Resizes a table column (`item`, `start`, `end` or `{ columnId }`), or resets to auto (`null`): one step. */
  setColumnWidth: (id: string, key: GridColumnWidthKey, width: number | null, mergeKey?: string) => boolean
  /** Removes a column of part `id` and every cell under it: one step. */
  removeColumn: (id: string, columnId: string) => boolean
  /** Duplicates a table column (formula, options, color rules, width) beside it: one step. */
  duplicateColumn: (id: string, columnId: string) => string | null
  /** Adds a new column to table `id` from a copied column template: one step. */
  addColumnFromTemplate: (id: string, template: CopiedColumnTemplate) => string | null
  /** Applies a copied column template's formula, options, colors, and width to column `columnId`: one step. */
  applyColumnTemplate: (id: string, columnId: string, template: CopiedColumnTemplate) => boolean
  /** Duplicates top-level canvas selection `ids` (boxes, notes, comparisons, tables, charts, boards, timelines) in one step. */
  duplicateSelection: (ids: readonly string[], opts?: DuplicateSelectionOptions) => { ids: string[]; notice?: string }
  /** Sets node `id`'s text in column `columnId` (blank clears it): one quiet step, merged with the next to the same cell. */
  setCell: (id: string, columnId: string, text: string) => boolean
  /** Applies a validated batch of bulk cell / date edits in one atomic undo step. */
  applyBulkCells: (description: string, edits: readonly BulkCellEdit[]) => boolean
  /** Gives nodes `ids` their own color (null: their type's again), one step. */
  /** `mergeKey`: a custom color dragged in an open picker is one step. */
  setNodesColor: (ids: readonly string[], color: string | null, mergeKey?: string) => boolean
  /** A placed part's or note's width (null: its own again); one step. */
  setNodeWidth: (id: string, width: number | null) => boolean
  setNodeNotes: (id: string, notes: string) => boolean
  setNodeSteps: (id: string, on: boolean) => boolean
  moveNode: (id: string, to: MapNodeTarget) => boolean
  removeNode: (id: string) => boolean
  /** Takes `ids` off the map after they were copied (Cut): one step, saying how many lines to what stays went. */
  cutNodes: (ids: readonly string[]) => boolean
  /**
   * Joins two nodes of the open map (items, notes, parts) with a cross-link
   * or an arrow (from `from` to `to`), keeping to the sides asked for: one
   * step, named `Connected “A” to “B”` or `Drew an arrow from “A” to “B”`. The
   * new line's id, or why there is none (two nodes are joined by one line at
   * most; never an object, nor a part and what is inside it).
   */
  linkItems: (spec: NewMapLink) => { id: string } | { refused: Exclude<LinkCheck, 'ok'> }
  /** Sets a line's label, on map `mapId` (default: the open one): merged into the step that made the line while that is the newest step. */
  setLinkLabel: (id: string, label: string, mapId?: number) => boolean
  /** Draws a line solid, dashed or dotted: one step. */
  setLinkStyle: (id: string, style: MapLinkStyle) => boolean
  /** Gives a line no head, one at its end, or one at each end: one step. */
  setLinkEnds: (id: string, ends: MapLinkEnds) => boolean
  /** Gives a line its own color (null: the canvas's again): one step; edits under one `mergeKey` (a color dragged in the picker) are one. */
  setLinkColor: (id: string, color: string | null, mergeKey?: string) => boolean
  /** Swaps a line's ends: one step. */
  reverseLink: (id: string) => boolean
  /** Makes a line an arrow that starts at `from`, one of its ends, labeled `label`: one step, the line's own when it is the newest. */
  pointLink: (id: string, from: string, label: string) => boolean
  /**
   * Puts end `end` of a line on node `nodeId`, keeping to side `side` (null:
   * chosen): one step. Whether it moved, or why not (as `linkItems` refuses).
   */
  moveLinkEnd: (id: string, end: 'from' | 'to', nodeId: string, side: MapLinkSide | null) => boolean | { refused: Exclude<LinkCheck, 'ok'> }
  removeLink: (id: string) => boolean
  /** Folds or unfolds a node of the open map (view state, no step). */
  setNodeFolded: (id: string, on: boolean) => void
  /** Collapse all (`on`) or Expand all on the open map (`utils/maps/fold-all`): one quiet write, view state, no step. */
  setAllFolded: (on: boolean) => void
  /**
   * Writes new places for top-level nodes of the open map, found by the
   * canvas (its push). On the map exactly as the newest step left it, they
   * join that step (one undo puts back both); otherwise (a map grown in the
   * outline, found on opening the canvas) they are a quiet write, no step.
   */
  settlePlaces: (moves: ReadonlyMap<string, MapPoint>) => void
  /**
   * Takes back the newest step, leaving no step behind, when it is the step
   * that made node `madeId` and the open map is exactly as it left it (a
   * blank note or row made on the canvas and left without a word); whether
   * it did. Any step since, or any other change to the map, and nothing is
   * taken back.
   */
  withdrawLastStep: (madeId: string) => boolean
  /**
   * Makes a node of the open map the item of task `taskId` (null: of no
   * task). A task sits in one place on one map: any other item holding it,
   * on any map, lets it go — all one step, named `description`. With
   * `takeNotes` the item's own notes go (they went into the task).
   */
  setNodeTask: (id: string, taskId: number | null, description: string, opts?: { takeNotes?: boolean }) => boolean
  /**
   * Makes each plain item of the open map the item of its task (just
   * created), its details taken into the task's notes: one step for all.
   * False, and nothing changed, when one is gone or a task already.
   */
  setNodesTasks: (pairs: readonly { id: string; taskId: number }[], description: string) => boolean
  /**
   * Brings tasks onto the open map (`addTaskItems`): into `to`, in the order
   * given. A task on another map is let go there (its item stays, a plain
   * item); one on this map moves. One step; the items' ids.
   */
  addTasks: (tasks: readonly { id: number; title: string }[], to: TaskItemsTarget) => string[]
  /**
   * Keeps the maps' task items true to the tasks (`tasks`: every task, id →
   * title), as writes of no step: a task that is gone is let go (its item
   * stays with the same words), and is taken back by the same item if it
   * returns while this page runs (a delete undone); a task held twice keeps
   * its first place; a task item's words are its title. Does nothing before
   * the maps are read, while a data replace holds writes, or until the maps
   * are read again after one (the tasks may be the new data's then, the
   * maps the old).
   */
  syncTasks: (tasks: ReadonlyMap<number, string>) => void

  /** The Settings editor's kinds. Adding, changing and reordering are not steps; removing is. */
  addKind: (kind: Omit<MapKind, 'id' | 'sortOrder'>) => Promise<number | null>
  updateKind: (kind: PersistedMapKind) => Promise<boolean>
  removeKind: (id: number) => Promise<boolean>
  reorderKinds: (orderedIds: readonly number[]) => Promise<boolean>
}

/** A name as stored: trimmed and cut to `max`; blank → null (refused). */
function cleanName(name: string, max: number): string | null {
  const trimmed = name.trim()
  return trimmed === '' ? null : trimmed.slice(0, max)
}

/** An item's words as an undo step names it: quoted, cut short. */
function quoted(text: string): string {
  const t = text.trim()
  if (t === '') return 'item'
  return `“${t.length > 40 ? `${t.slice(0, 40)}…` : t}”`
}

function byOrder(a: PersistedMapDoc, b: PersistedMapDoc): number {
  return a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id
}

function report(message: string, err: unknown): void {
  console.warn(`[maps] ${message}`, err)
  useUndoStore.getState().notify(message)
}

export const useMapsStore = create<MapsState>((set, get) => {
  /** `maps` with each of `docs` in its place (by id). */
  function withDocs(maps: readonly PersistedMapDoc[], docs: readonly PersistedMapDoc[]): PersistedMapDoc[] {
    const byId = new Map(docs.map((d) => [d.id, d]))
    return maps.map((m) => byId.get(m.id) ?? m)
  }

  /** Shows `docs` and writes them; a failed write says so and reloads the maps from the database. */
  function commit(docs: readonly PersistedMapDoc[]): Promise<void> {
    set({ maps: withDocs(get().maps, docs) })
    const written = putMaps(docs)
    written.catch((err: unknown) => {
      report('Couldn’t save the map. It is shown as last saved.', err)
      void get().load()
    })
    return written
  }

  /**
   * An undo or redo: shows `docs` (each with the drawing and the folds of
   * now) and writes them back, in that order, so an edit made while they are
   * written is made over them. Refused while a replace holds writes, or —
   * `openId` — while another map is open; dropped once a map of it is gone.
   * A failed write shows the maps as stored and throws, so the step stays.
   */
  async function restore(docs: readonly PersistedMapDoc[], verb: 'undo' | 'redo', description: string, openId?: number): Promise<void> {
    assertNoReplaceHold()
    const { maps, openMapId } = get()
    const current = docs.map((d) => maps.find((m) => m.id === d.id))
    if (current.some((m) => m === undefined)) throw new UndoGone(`Can’t ${verb}: ${description} — its map is gone.`)
    if (openId !== undefined && openMapId !== openId) {
      const name = maps.find((m) => m.id === openId)?.name ?? 'the map'
      throw new UndoRefused(`Open map “${name}” to ${verb}: ${description}.`)
    }
    const next = docs.map((d, i) => {
      const now = current[i]
      return now ? withFoldsOf({ ...d, view: now.view }, now) : d
    })
    await showThenWrite({ maps: withDocs(maps, next) }, () => putMaps(next))
  }

  /**
   * Shows `state` and queues its write (`write`: `queueWrite` or
   * `putMaps`). What is edited meanwhile is edited over what is shown, and
   * written after it. A failed write reads the maps again and throws.
   */
  async function showThenWrite(state: Partial<Pick<MapsState, 'maps' | 'kinds'>>, write: () => Promise<void>): Promise<void> {
    set(state)
    try {
      await write()
    } catch (err) {
      await get().load()
      throw err
    }
  }

  /** Records a step (`push`) now, or once the undo or redo running is over: the undo store takes no step during one. */
  function afterUndo(push: () => void): void {
    if (!useUndoStore.getState().isPerformingUndoRedo) {
      push()
      return
    }
    const stop = useUndoStore.subscribe((s) => {
      if (s.isPerformingUndoRedo) return
      stop()
      push()
    })
  }

  /** Whether an edit from `before` to `after` is past what a map holds; says so. */
  function refusedAsFull(before: MapDoc, after: MapDoc): boolean {
    const why = pastMapLimit(before, after)
    if (why === null) return false
    useUndoStore.getState().notify(why)
    return true
  }

  /**
   * Commits `after` (the maps an edit changed, stamped now) over `before`
   * and records the step; `openId` is the map an undo needs open (none for
   * a map's name).
   */
  function commitStep(description: string, before: readonly PersistedMapDoc[], after: readonly MapDoc[], openId: number | undefined, opts: MapEditOptions = {}): void {
    const now = new Date()
    const stamped = after.map((d, i): PersistedMapDoc => {
      const was = before[i]
      return { ...(was ? withIdsKept(was, d) : d), id: was?.id ?? 0, modifiedAt: now }
    })
    void commit(stamped)
    // Every step gets a key, so the canvas's push that follows can join it (`settlePlaces`).
    const mergeKey = opts.mergeKey ?? `maps:step:${++stepSerial}`
    const showed = !opts.quiet
    afterUndo(() => undoable(
      description,
      () => restore(stamped, 'redo', description, openId),
      () => restore(before, 'undo', description, openId),
      showed,
      undefined,
      undefined,
      mergeKey,
    ))
    const shown = stamped.find((d) => d.id === get().openMapId)
    // A step joined (the push after an edit, a line's typing) keeps the documents from before its first part.
    const from = lastStep !== null && lastStep.mergeKey === mergeKey ? lastStep.before : before
    lastStep = shown ? { doc: shown, mergeKey, description, openId, showed, before: from, others: stamped.flatMap((d) => (d.id === shown.id ? [] : [d.id])) } : null
  }

  /** Map `mapId` (default: the open one), unless a replace holds writes (which says so). */
  function openMapForEdit(mapId?: number): PersistedMapDoc | null {
    const { maps, openMapId } = get()
    const doc = maps.find((m) => m.id === (mapId ?? openMapId))
    if (!doc || refusedByReplaceHold()) return null
    return doc
  }

  /** A view-state write of the open map (`fn`): shown and written, no step, nothing under a replace's hold. */
  function editView(fn: (doc: PersistedMapDoc) => MapDoc): void {
    const { maps, openMapId } = get()
    const doc = maps.find((m) => m.id === openMapId)
    if (!doc) return
    const next = fn(doc)
    if (next === doc) return
    if (refusedByReplaceHold()) return
    void commit([{ ...next, id: doc.id }])
  }

  /** Runs a pure edit that also yields an id, as one step; the id, or null when nothing changed. */
  function editWithId(description: string, fn: (doc: MapDoc) => { doc: MapDoc; id: string | null }, quiet = false): string | null {
    let id: string | null = null
    const made = get().edit(description, (doc) => {
      const out = fn(doc)
      id = out.id
      return out.doc
    }, { quiet })
    return made ? id : null
  }

  /** The text of node `id` of the open map, for a step's name. */
  function nodeName(id: string): string {
    const { maps, openMapId } = get()
    return quoted(maps.find((m) => m.id === openMapId)?.nodes.find((n) => n.id === id)?.text ?? '')
  }

  /** Node `id` of the open map. */
  function openNode(id: string): MapNode | undefined {
    const { maps, openMapId } = get()
    return maps.find((m) => m.id === openMapId)?.nodes.find((n) => n.id === id)
  }

  /** Column `columnId` of part `id` of the open map. */
  function openColumn(id: string, columnId: string): MapGridColumn | undefined {
    return openNode(id)?.columns?.find((c) => c.id === columnId)
  }

  /** Line `id` of the open map. */
  function openLink(id: string): MapLink | undefined {
    const { maps, openMapId } = get()
    return maps.find((m) => m.id === openMapId)?.links.find((l) => l.id === id)
  }

  /** Line `link` as a step names it: `the line between “A” and “B”` (no head or two), `the arrow from “A” to “B”`. */
  function lineName(link: MapLink): string {
    const ends = linkEnds(link)
    return ends === 'end'
      ? `the arrow from ${nodeName(link.from)} to ${nodeName(link.to)}`
      : `the line between ${nodeName(link.from)} and ${nodeName(link.to)}`
  }

  /** Opens `id` (or none) and remembers it. */
  function open(id: number | null): void {
    set({ openMapId: id })
    rememberOpenMap(id)
  }

  async function readAll(): Promise<{ maps: PersistedMapDoc[]; kinds: PersistedMapKind[] }> {
    for (let reads = 1; ; reads++) {
      await writing
      const queued = writesQueued
      const [read, kinds] = await Promise.all([mapRepository.getAll(), mapRepository.getKinds()])
      if (writesQueued === queued || reads >= MAX_LOAD_READS) return { maps: read.map((r) => r.map), kinds }
    }
  }

  return {
    maps: [],
    kinds: [],
    openMapId: null,
    loaded: false,

    async load() {
      let read: { maps: PersistedMapDoc[]; kinds: PersistedMapKind[] }
      try {
        read = await readAll()
      } catch (err) {
        console.error('Failed to load maps:', err)
        useUndoStore.getState().notify('Couldn’t load your maps. Reload the page to try again.')
        return
      }
      const wanted = get().openMapId ?? rememberedOpenMap()
      const openId = read.maps.some((m) => m.id === wanted) ? wanted : (read.maps.find((m) => m.archived !== true)?.id ?? null)
      // Read after any replace's write: the maps and the tasks are of the same data again.
      if (!replaceHoldActive()) tasksStale = false
      set({ maps: read.maps, kinds: read.kinds, loaded: true })
      open(openId)
    },

    ensureLoaded() {
      if (get().loaded) return Promise.resolve()
      if (loading) return loading
      const run: Promise<void> = get().load().finally(() => { if (loading === run) loading = null })
      loading = run
      return run
    },

    async reloadAfterReplace() {
      replaceReachedMaps = true
      if (!get().loaded) return
      // The open map's id may name another map, or none, in the new data.
      set({ openMapId: null })
      await get().load()
    },

    openMap(id) {
      if (get().maps.some((m) => m.id === id)) open(id)
      // Not read yet (Show on map from the Tasks side): the load opens it, if it is there.
      else if (!get().loaded) set({ openMapId: id })
    },

    async createMap(name, look) {
      const clean = cleanName(name, MAP_NAME_MAX)
      if (!clean || refusedByReplaceHold()) return null
      let stored: PersistedMapDoc
      try {
        stored = await queueWrite(() => mapRepository.insertLast(emptyMap(clean, new Date(), look)))
      } catch (err) {
        report(`Couldn’t create map “${clean}”.`, err)
        return null
      }
      set({ maps: [...get().maps.filter((m) => m.id !== stored.id), stored].sort(byOrder) })
      open(stored.id)
      return stored.id
    },

    async duplicateMap(id, name, look) {
      const clean = cleanName(name, MAP_NAME_MAX)
      const source = get().maps.find((m) => m.id === id)
      if (!clean || !source || refusedByReplaceHold()) return null
      let stored: PersistedMapDoc
      try {
        stored = await queueWrite(() => mapRepository.insertLast(duplicateMap(source, clean, new Date(), look ?? { icon: source.icon, hue: source.hue })))
      } catch (err) {
        report(`Couldn’t duplicate map “${source.name}”.`, err)
        return null
      }
      set({ maps: [...get().maps.filter((m) => m.id !== stored.id), stored].sort(byOrder) })
      open(stored.id)
      return stored.id
    },

    renameMap(id, name, look) {
      const clean = cleanName(name, MAP_NAME_MAX)
      const doc = get().maps.find((m) => m.id === id)
      if (!clean || !doc || refusedByReplaceHold()) return false
      const next = look ? withMapLook({ ...doc, name: clean }, look) : { ...doc, name: clean }
      const lookChanged = !sameIcon(next.icon, doc.icon) || (next.hue ?? null) !== (doc.hue ?? null)
      if (doc.name === clean && !lookChanged) return false
      commitStep(lookChanged ? `Changed map “${doc.name}”` : `Renamed map “${doc.name}”`, [doc], [next], undefined)
      return true
    },

    moveToMap(ids, toId, into) {
      const from = openMapForEdit()
      const to = get().maps.find((m) => m.id === toId)
      if (!from || !to || to.id === from.id) return false
      const reader = leftReading(from, ids)
      if (reader) {
        useUndoStore.getState().notify(`${quoted(reader.text.trim() || 'Untitled')} reads a table that isn’t selected. Select both to move them.`)
        return false
      }
      const first = ids.length === 1 ? nodeName(ids[0] ?? '') : `${ids.length} items`
      const out = moveToMap(from, to, ids, into)
      if (!out) {
        useUndoStore.getState().notify(`Map “${to.name}” has no room for ${first}.`)
        return false
      }
      if (refusedAsFull(to, out.to)) return false
      const box = into === undefined ? '' : `${quoted(to.nodes.find((n) => n.id === into)?.text ?? '')} on `
      commitStep(`Moved ${first} to ${box}map “${to.name}”${linesGone(from, ids)}`, [from, to], [out.from, out.to], undefined)
      return true
    },

    setMapArchived(id, archived) {
      const doc = get().maps.find((m) => m.id === id)
      if (!doc || (doc.archived === true) === archived || refusedByReplaceHold()) return false
      const { archived: _was, ...rest } = doc
      void _was
      commitStep(`${archived ? 'Archived' : 'Restored'} map “${doc.name}”`, [doc], [archived ? { ...rest, archived: true } : rest], undefined)
      if (archived && get().openMapId === id) open(mapBeside(get().maps, id))
      return true
    },

    async removeMap(id) {
      const map = get().maps.find((m) => m.id === id)
      if (!map || refusedByReplaceHold()) return false
      const description = `Removed map “${map.name}”`
      /** Removes the map (`map`, as it is now) from the database and the screen; a map open goes to the next. */
      const take = async () => {
        await queueWrite(() => mapRepository.remove(id))
        const next = mapBeside(get().maps, id)
        set({ maps: get().maps.filter((m) => m.id !== id) })
        if (get().openMapId === id) open(next)
      }
      try {
        await take()
      } catch (err) {
        report(`Couldn’t remove map “${map.name}”.`, err)
        return false
      }
      undoable(
        description,
        async () => {
          assertNoReplaceHold()
          if (!get().maps.some((m) => m.id === id)) throw new UndoGone(`Can’t redo: ${description} — the map is gone.`)
          await take()
        },
        async () => {
          assertNoReplaceHold()
          if (get().maps.some((m) => m.id === id)) return
          await putMaps([map])
          set({ maps: [...get().maps, map].sort(byOrder) })
          if (get().openMapId === null) open(id)
        },
        true,
      )
      return true
    },

    async reorderMaps(orderedIds) {
      if (refusedByReplaceHold()) return false
      const description = 'Reordered maps'
      const apply = async (ids: readonly number[]) => {
        const rank = new Map(ids.map((mapId, i) => [mapId, i]))
        await showThenWrite(
          { maps: get().maps.map((m) => ({ ...m, sortOrder: rank.get(m.id) ?? m.sortOrder })).sort(byOrder) },
          () => queueWrite(() => mapRepository.reorder(ids)),
        )
      }
      const before = get().maps.map((m) => m.id)
      const known = new Set(before)
      const after = [...orderedIds.filter((mapId) => known.has(mapId)), ...before.filter((mapId) => !orderedIds.includes(mapId))]
      if (after.every((mapId, i) => mapId === before[i])) return true
      try {
        await apply(after)
      } catch (err) {
        report('Couldn’t reorder the maps.', err)
        return false
      }
      undoable(
        description,
        async () => { assertNoReplaceHold(); await apply(after) },
        async () => { assertNoReplaceHold(); await apply(before) },
        true,
      )
      return true
    },

    setView(view) {
      editView((doc) => (doc.view === view ? doc : { ...doc, view }))
    },

    edit(description, fn, opts) {
      const doc = openMapForEdit(opts?.mapId)
      if (!doc) return false
      const noted = withIdsNoted(doc)
      const next = fn(noted)
      if (next === noted || refusedAsFull(doc, next)) return false
      commitStep(description, [doc], [next], doc.id, opts)
      return true
    },

    addNode(spec = {}) {
      return editWithId(spec.role === 'part' ? 'Added box' : 'Added item', (doc) => addNode(doc, spec))
    },

    setNodeText(id, text) {
      const openId = get().openMapId
      return get().edit('Edited item', (doc) => setNodeText(doc, id, text), { mergeKey: `maps:text:${openId}:${id}` })
    },

    setNodeRole(id, role) {
      return get().edit(role === 'part' ? `Made ${nodeName(id)} a box` : `Made ${nodeName(id)} a note`, (doc) => setNodeRole(doc, id, role))
    },

    setNodeKind(id, kindId) {
      return get().edit(`Changed the type of ${nodeName(id)}`, (doc) => setNodeKind(doc, id, kindId))
    },

    setNodesStatus(ids, statusId) {
      const [only] = ids
      const what = ids.length === 1 && only !== undefined ? nodeName(only) : `${ids.length} items`
      return get().edit(`Changed the status of ${what}`, (doc) => setNodesStatus(doc, ids, statusId))
    },

    setNodeDates(id, start, end) {
      const verb = start === null && end === null ? 'Cleared' : 'Set'
      return get().edit(`${verb} the dates of ${nodeName(id)}`, (doc) => setNodeDates(doc, id, start, end))
    },

    addTimeline(at, opts) {
      // Quiet, as a new part or note is: its name takes the caret.
      return editWithId('Added timeline', (doc) => addTimeline(
        doc,
        { x: Math.round(at.x), y: Math.round(at.y) },
        opts?.name,
        opts?.shows !== undefined ? { shows: opts.shows } : undefined,
      ), true)
    },

    setTimelineShown(id, key, on) {
      return get().edit(`Changed what ${nodeName(id)} shows`, (doc) => setTimelineShown(doc, id, key, on))
    },

    setTimelineSpan(id, span) {
      const { maps, openMapId } = get()
      const was = maps.find((m) => m.id === openMapId)?.nodes.find((n) => n.id === id)?.span
      // The same scale with another first day: the window was moved along.
      const moved = was !== undefined && span !== null && was.scale === span.scale
      return get().edit(`${moved ? 'Moved the dates' : 'Changed the scale'} of ${nodeName(id)}`, (doc) => setTimelineSpan(doc, id, span))
    },

    addChart(at, opts) {
      // Quiet, as a new timeline is: its name takes the caret.
      return editWithId('Added chart', (doc) => addChart(
        doc,
        { x: Math.round(at.x), y: Math.round(at.y) },
        opts?.name,
        opts?.reads !== undefined ? { reads: opts.reads } : undefined,
      ), true)
    },

    setChartTable(id, tableId) {
      return get().edit(`Changed the table of ${nodeName(id)}`, (doc) => setChartTable(doc, id, tableId))
    },

    setChartColumn(id, key, columnId) {
      const what = key === 'x' ? `what ${nodeName(id)} draws across` : key === 'y' ? `what ${nodeName(id)} draws up` : key === 'colorBy' ? `what colors ${nodeName(id)}` : `what shades ${nodeName(id)}`
      return get().edit(`Changed ${what}`, (doc) => setChartColumn(doc, id, key, columnId))
    },

    setChartBands(id, bands) {
      return get().edit(`${bands === null ? 'Removed' : 'Set'} the bands of ${nodeName(id)}`, (doc) => setChartBands(doc, id, bands))
    },

    setChartAxes(id, axes) {
      return get().edit(`Changed the axes of ${nodeName(id)}`, (doc) => setChartAxes(doc, id, axes))
    },

    setChartCorner(id, index, name) {
      return get().edit(`Named a corner of ${nodeName(id)}`, (doc) => setChartCorner(doc, id, index, name))
    },

    addBoard(at, opts) {
      // Quiet, as a new chart is: its name takes the caret.
      return editWithId('Added board', (doc) => addBoard(
        doc,
        { x: Math.round(at.x), y: Math.round(at.y) },
        opts?.name,
        opts?.reads !== undefined || opts?.lanes !== undefined ? { reads: opts?.reads, lanes: opts?.lanes } : undefined,
      ), true)
    },

    addTable(at, readBy) {
      // Quiet, as a new box is: its name takes the caret.
      return editWithId('Added table', (doc) => {
        const role = readBy === undefined ? undefined : doc.nodes.find((n) => n.id === readBy)?.role
        if (readBy !== undefined && role !== 'chart' && role !== 'board' && role !== 'comparison') return { doc, id: null }
        const out = addNode(doc, { parentId: null, role: 'part', text: NEW_TABLE_NAME, at: { x: Math.round(at.x), y: Math.round(at.y) } })
        if (out.id === null) return out
        // Ready to type in: a column of its own beside Item and a few blank rows (no date in it: no Start or End).
        let table = addColumn(setPartForm(out.doc, out.id, 'grid'), out.id).doc
        for (let i = 0; i < NEW_TABLE_ROWS; i++) table = addNode(table, { parentId: out.id, role: 'item' }).doc
        if (readBy === undefined) return { doc: table, id: out.id }
        const read = role === 'chart' ? setChartTable : role === 'board' ? setBoardTable : setCompareTable
        return { doc: read(table, readBy, out.id), id: out.id }
      }, true)
    },

    addComparison(at, opts) {
      // Quiet, as a new board is: its name takes the caret.
      return editWithId('Added comparison', (doc) => addComparison(
        doc,
        { x: Math.round(at.x), y: Math.round(at.y) },
        opts?.name,
        opts?.reads !== undefined ? { reads: opts.reads, rows: opts.rows } : undefined,
      ), true)
    },

    setCompareTable(id, tableId) {
      return get().edit(`Changed the table of ${nodeName(id)}`, (doc) => setCompareTable(doc, id, tableId))
    },

    setCompareRows(id, rows) {
      return get().edit(`Changed the rows of ${nodeName(id)}`, (doc) => setCompareRows(doc, id, rows))
    },

    setCompareColumn(id, key, shown) {
      return get().edit(`Changed the columns of ${nodeName(id)}`, (doc) => setCompareColumn(doc, id, key, shown))
    },

    setCompareBest(id, key, best) {
      return get().edit(`Changed the best values of ${nodeName(id)}`, (doc) => setCompareBest(doc, id, key, best))
    },

    setBoardTable(id, tableId) {
      return get().edit(`Changed the table of ${nodeName(id)}`, (doc) => setBoardTable(doc, id, tableId))
    },

    setBoardLanes(id, columnId) {
      return get().edit(`Changed the lanes of ${nodeName(id)}`, (doc) => setBoardLanes(doc, id, columnId))
    },

    setBoardField(id, by) {
      return get().edit(`Changed the lanes of ${nodeName(id)}`, (doc) => setBoardField(doc, id, by))
    },

    setBoardRows(id, rows) {
      return get().edit(`Changed the rows of ${nodeName(id)}`, (doc) => setBoardRows(doc, id, rows))
    },

    setBoardUnassigned(id, on) {
      return get().edit(`${on ? 'Showed' : 'Hid'} unassigned cards on ${nodeName(id)}`, (doc) => setBoardUnassigned(doc, id, on))
    },

    setBoardTotal(id, total) {
      return get().edit(`${total === null ? 'Cleared' : 'Set'} lane totals on ${nodeName(id)}`, (doc) => setBoardTotal(doc, id, total))
    },

    moveBoardCard(id, itemId, option) {
      return get().edit(`Moved ${nodeName(itemId)} to ${option?.trim() ?? UNASSIGNED_LANE}`, (doc) => moveBoardCard(doc, id, itemId, option))
    },

    compareBox(id, at, name) {
      return editWithId(`Showed ${nodeName(id)} as a comparison`, (doc) => compareBox(doc, id, { x: Math.round(at.x), y: Math.round(at.y) }, name))
    },

    showAs(id, form, sideBySide = false) {
      return get().edit(`Showed ${nodeName(id)} as a ${form}`, (doc) => showNodeAs(doc, id, form, sideBySide))
    },

    addColumn(id) {
      // Quiet, as a new part is: its name takes the caret.
      return editWithId(`Added a column to ${nodeName(id)}`, (doc) => addColumn(doc, id), true)
    },

    renameColumn(id, columnId, name) {
      return get().edit(`Renamed a column of ${nodeName(id)}`, (doc) => renameColumn(doc, id, columnId, name), { quiet: true })
    },

    renameFixedColumn(id, key, name) {
      return get().edit(`Renamed a column of ${nodeName(id)}`, (doc) => setFixedColumnName(doc, id, key, name), { quiet: true })
    },

    setColumnsHidden(id, keys, hidden) {
      const part = openNode(id)
      const names = keys.map((k) => quoted(part ? hideableColumnName(part, k) : ''))
      const what = names.length === 1 ? `column ${names[0] ?? ''}` : `columns ${names.join(', ')}`
      return get().edit(`${hidden ? 'Hid' : 'Showed'} ${what} of ${nodeName(id)}`, (doc) => setColumnsHidden(doc, id, keys, hidden))
    },

    setColumnFormula(id, columnId, formula) {
      const column = get().maps.find((m) => m.id === get().openMapId)?.nodes.find((n) => n.id === id)?.columns?.find((c) => c.id === columnId)
      const verb = formula === null || formula.trim().replace(/^=/, '').trim() === '' ? 'Removed' : 'Set'
      return get().edit(`${verb} the formula of column ${quoted(column?.name ?? '')}`, (doc) => setColumnFormula(doc, id, columnId, formula))
    },

    setColumnOptions(id, columnId, options) {
      const column = openColumn(id, columnId)
      const name = `column ${quoted(column?.name ?? '')}`
      const was = column?.options ?? []
      const next = options ?? []
      const has = (list: readonly string[], option: string) => list.some((o) => o.toLowerCase() === option.trim().toLowerCase())
      const added = next.filter((o) => !has(was, o))
      const removed = was.filter((o) => !has(next, o))
      const [one] = [...added, ...removed]
      const description = was.length === 0 ? `Set the options of ${name}`
        : next.length === 0 ? `Removed the options of ${name}`
          : one !== undefined && added.length + removed.length === 1
            ? (added.length === 1 ? `Added option ${quoted(one)} to ${name}` : `Removed option ${quoted(one)} from ${name}`)
            : added.length + removed.length === 0 ? `Reordered the options of ${name}` : `Changed the options of ${name}`
      return get().edit(description, (doc) => setColumnOptions(doc, id, columnId, options))
    },

    renameColumnOption(id, columnId, from, to, base) {
      return get().edit(`Renamed option ${quoted(from)} to ${quoted(to)}`, (doc) => renameColumnOption(doc, id, columnId, from, to, base))
    },

    setColumnColors(id, columnId, colors, mergeKey) {
      const name = quoted(openColumn(id, columnId)?.name ?? '')
      const description = colors === null ? `Removed the colors of column ${name}` : `Changed the colors of column ${name}`
      return get().edit(description, (doc) => setColumnColors(doc, id, columnId, colors), mergeKey ? { mergeKey } : undefined)
    },

    sortGrid(id, by, direction, dates, facts) {
      const column = typeof by === 'object' ? (openColumn(id, by.columnId)?.name ?? '') : fixedColumnName(openNode(id), by)
      return get().edit(`Sorted ${nodeName(id)} by ${column}`, (doc) => sortGrid(doc, id, by, direction, dates, facts))
    },

    moveColumn(id, columnId, delta) {
      return get().edit(`Moved a column of ${nodeName(id)}`, (doc) => moveColumn(doc, id, columnId, delta), { quiet: true })
    },

    setColumnWidth(id, key, width, mergeKey) {
      const label = typeof key === 'string'
        ? fixedColumnName(openNode(id), key)
        : (openColumn(id, key.columnId)?.name ?? 'Column')
      const description = width === null ? `Reset width of column ${quoted(label)}` : `Resized column ${quoted(label)}`
      return get().edit(description, (doc) => setColumnWidth(doc, id, key, width), mergeKey ? { mergeKey } : undefined)
    },

    removeColumn(id, columnId) {
      const name = get().maps.find((m) => m.id === get().openMapId)?.nodes.find((n) => n.id === id)?.columns?.find((c) => c.id === columnId)?.name
      return get().edit(`Removed column ${quoted(name ?? '')} from ${nodeName(id)}`, (doc) => removeColumn(doc, id, columnId))
    },

    duplicateColumn(id, columnId) {
      const name = openColumn(id, columnId)?.name ?? 'Column'
      return editWithId(`Duplicated column ${quoted(name)}`, (doc) => duplicateColumn(doc, id, columnId))
    },

    addColumnFromTemplate(id, template) {
      return editWithId(`Added column ${quoted(template.name)}`, (doc) => addColumnFromTemplate(doc, id, template, { makeUniqueName: true }))
    },

    applyColumnTemplate(id, columnId, template) {
      const name = openColumn(id, columnId)?.name ?? 'Column'
      return get().edit(`Pasted settings onto column ${quoted(name)}`, (doc) => applyColumnTemplate(doc, id, columnId, template))
    },

    duplicateSelection(ids, opts) {
      let result: { ids: string[]; notice?: string } = { ids: [] }
      const label = opts?.structureOnly
        ? 'Duplicated table structure'
        : ids.length === 1
          ? `Duplicated ${nodeName(ids[0] ?? '')}`
          : `Duplicated ${ids.length} items`
      const made = get().edit(label, (doc) => {
        const out = duplicateSelection(doc, ids, opts)
        result = { ids: out.ids, notice: out.notice }
        return out.doc
      })
      return made ? result : { ids: [], notice: result.notice }
    },

    setCell(id, columnId, text) {
      const openId = get().openMapId
      return get().edit(`Edited a cell of ${nodeName(id)}`, (doc) => setCell(doc, id, columnId, text), { mergeKey: `maps:cell:${openId}:${id}:${columnId}`, quiet: true })
    },

    applyBulkCells(description, edits) {
      return get().edit(description, (doc) => applyBulkCellEdits(doc, edits))
    },

    setNodesColor(ids, color, mergeKey) {
      const [only] = ids
      const what = ids.length === 1 && only !== undefined ? nodeName(only) : `${ids.length} items`
      return get().edit(`Changed the color of ${what}`, (doc) => setNodesColor(doc, ids, color), mergeKey ? { mergeKey } : undefined)
    },

    setNodeWidth(id, width) {
      return get().edit(width === null ? `Gave ${nodeName(id)} its own width` : `Resized ${nodeName(id)}`, (doc) => setNodeWidth(doc, id, width))
    },

    setNodeNotes(id, notes) {
      const openId = get().openMapId
      return get().edit(`Edited the details of ${nodeName(id)}`, (doc) => setNodeNotes(doc, id, notes), { mergeKey: `maps:notes:${openId}:${id}` })
    },

    setNodeSteps(id, on) {
      return get().edit(on ? `Numbered the items of ${nodeName(id)}` : `Took the numbers off ${nodeName(id)}`, (doc) => setNodeSteps(doc, id, on))
    },

    moveNode(id, to) {
      return get().edit(`Moved ${nodeName(id)}`, (doc) => moveNode(doc, id, to))
    },

    removeNode(id) {
      return get().edit(`Removed ${nodeName(id)}`, (doc) => removeNode(doc, id))
    },

    cutNodes(ids) {
      const doc = openMapForEdit()
      if (!doc) return false
      const roots = itemRoots(doc, ids)
      const what = roots.length === 1 ? nodeName(roots[0] ?? '') : plural(roots.length, 'item')
      return get().edit(`Cut ${what}${linesGone(doc, roots)}`, (d) => roots.reduce<MapDoc>((next, id) => removeNode(next, id), d))
    },

    linkItems(spec) {
      const doc = openMapForEdit()
      if (!doc) return { refused: 'missing' }
      const check = checkLink(doc, spec.from, spec.to)
      if (check !== 'ok') return { refused: check }
      const { doc: next, id } = addLink(doc, spec)
      if (id === null || next === doc) return { refused: 'missing' }
      // Said already.
      if (refusedAsFull(doc, next)) return { refused: 'missing' }
      const description = spec.arrow
        ? `Drew an arrow from ${nodeName(spec.from)} to ${nodeName(spec.to)}`
        : `Connected ${nodeName(spec.from)} to ${nodeName(spec.to)}`
      commitStep(description, [doc], [next], doc.id, { mergeKey: linkStepKey(doc.id, id) })
      return { id }
    },

    setLinkLabel(id, label, mapId = get().openMapId ?? undefined) {
      return get().edit('Labeled a line', (doc) => setLinkLabel(doc, id, label), { mergeKey: linkStepKey(mapId ?? null, id), quiet: true, mapId })
    },

    setLinkStyle(id, style) {
      const link = openLink(id)
      if (!link) return false
      return get().edit(`Made ${lineName(link)} ${style}`, (doc) => setLinkStyle(doc, id, style))
    },

    setLinkEnds(id, ends) {
      const link = openLink(id)
      if (!link) return false
      const what = ends === 'none' ? 'no heads' : ends === 'end' ? 'a head at its end' : 'heads at both ends'
      return get().edit(`Gave ${lineName(link)} ${what}`, (doc) => setLinkEnds(doc, id, ends))
    },

    setLinkColor(id, color, mergeKey) {
      const link = openLink(id)
      if (!link) return false
      return get().edit(`Changed the color of ${lineName(link)}`, (doc) => setLinkColor(doc, id, color), mergeKey ? { mergeKey } : undefined)
    },

    reverseLink(id) {
      const link = openLink(id)
      if (!link) return false
      return get().edit(`Reversed ${lineName(link)}`, (doc) => reverseLink(doc, id))
    },

    pointLink(id, from, label) {
      const link = openLink(id)
      if (!link) return false
      const to = link.from === from ? link.to : link.from
      return get().edit(`Made an arrow from ${nodeName(from)} to ${nodeName(to)}`, (doc) => setLinkLabel(pointLink(doc, id, from), id, label), { mergeKey: linkStepKey(get().openMapId, id), quiet: true })
    },

    moveLinkEnd(id, end, nodeId, side) {
      const doc = openMapForEdit()
      const link = doc?.links.find((l) => l.id === id)
      if (!doc || !link) return false
      const other = end === 'from' ? link.to : link.from
      const check = checkLink(doc, other, nodeId, id)
      if (check !== 'ok') return { refused: check }
      return get().edit(`Moved an end of ${lineName(link)}`, (d) => moveLinkEnd(d, id, end, nodeId, side))
    },

    removeLink(id) {
      const link = openLink(id)
      if (!link) return false
      return get().edit(`Removed ${lineName(link)}`, (doc) => removeLink(doc, id))
    },

    setNodeFolded(id, on) {
      editView((doc) => setNodeFolded(doc, id, on))
    },

    setAllFolded(on) {
      editView((doc) => (on ? foldAll(doc) : unfoldAll(doc)))
    },

    settlePlaces(moves) {
      const { maps, openMapId } = get()
      const doc = maps.find((m) => m.id === openMapId)
      if (!doc || moves.size === 0) return
      const step = lastStep
      const joins = step !== null && step.doc === doc && useUndoStore.getState().mergeTarget(step.mergeKey) !== null
      if (!joins) {
        editView((d) => setPlaces(d, moves))
        return
      }
      const next = setPlaces(doc, moves)
      if (next === doc || refusedByReplaceHold()) return
      // The step's undo stays (back to before the edit); its redo becomes the edit with the push.
      // Another map the step changed stays in it: its redo puts that back too.
      const others = maps.filter((m) => step.others.includes(m.id))
      commitStep(step.description, [doc, ...others], [next, ...others], step.openId, { mergeKey: step.mergeKey, quiet: !step.showed })
    },

    withdrawLastStep(madeId) {
      const { maps, openMapId } = get()
      const doc = maps.find((m) => m.id === openMapId)
      const step = lastStep
      if (!doc || !step || step.doc !== doc) return false
      // The newest step is the node's own only when the node is not in the map from before it.
      const has = (d: PersistedMapDoc) => d.nodes.some((n) => n.id === madeId)
      if (!has(doc) || step.before.some(has) || refusedByReplaceHold()) return false
      const undo = useUndoStore.getState()
      const entry = undo.mergeTarget(step.mergeKey)
      if (!entry) return false
      lastStep = null
      undo.dropNewest(entry)
      // The maps as they were before the step, shown at once (with the drawing of now) and written: a switch of
      // drawing pressed as a blank new node is taken back writes after this, over the map without the node.
      const now = get().maps
      void commit(step.before.map((d) => ({ ...d, view: now.find((m) => m.id === d.id)?.view ?? d.view })))
      return true
    },

    setNodeTask(id, taskId, description, opts = {}) {
      const doc = openMapForEdit()
      if (!doc) return false
      const tasked = setNodeTask(doc, id, taskId)
      const next = opts.takeNotes ? setNodeNotes(tasked, id, '') : tasked
      if (next === doc) return false
      const others = taskId === null ? [] : get().maps.filter((m) => m.id !== doc.id && withoutTask(m, taskId) !== m)
      commitStep(
        description,
        [doc, ...others],
        [next, ...others.map((m) => (taskId === null ? m : withoutTask(m, taskId)))],
        doc.id,
      )
      return true
    },

    setNodesTasks(pairs, description) {
      const doc = openMapForEdit()
      if (!doc || pairs.length === 0) return false
      if (!pairs.every(({ id }) => doc.nodes.some((n) => n.id === id && n.role === 'item' && n.taskId === undefined))) return false
      const next = pairs.reduce<MapDoc>((d, { id, taskId }) => setNodeNotes(setNodeTask(d, id, taskId), id, ''), doc)
      commitStep(description, [doc], [next as PersistedMapDoc], doc.id)
      return true
    },

    addTasks(tasks, to) {
      const doc = openMapForEdit()
      if (!doc || tasks.length === 0) return []
      const { doc: next, ids } = addTaskItems(doc, tasks, to)
      if (next === doc) return ids
      if (refusedAsFull(doc, next)) return []
      const others = get().maps
        .filter((m) => m.id !== doc.id)
        .map((m) => ({ before: m, after: tasks.reduce<PersistedMapDoc>((d, t) => withoutTask(d, t.id) as PersistedMapDoc, m) }))
        .filter(({ before, after }) => after !== before)
      const first = tasks[0]
      const description = tasks.length === 1 && first
        ? `Added ${quoted(first.title)} to the map`
        : `Added ${tasks.length} tasks to the map`
      commitStep(description, [doc, ...others.map((o) => o.before)], [next, ...others.map((o) => o.after)], doc.id)
      return ids
    },

    syncTasks(tasks) {
      if (!get().loaded || tasksStale || replaceHoldActive()) return
      const maps = get().maps
      // A task back (a delete undone) is taken by the item that let it go, if it is still there and nothing holds the task.
      const held = new Set(maps.flatMap((m) => m.nodes.flatMap((n) => (n.taskId === undefined ? [] : [n.taskId]))))
      const back = new Map<number, Map<string, number>>()
      for (const [taskId, place] of lostTasks) {
        if (!tasks.has(taskId)) continue
        lostTasks.delete(taskId)
        if (held.has(taskId)) continue
        const byNode = back.get(place.mapId) ?? new Map<string, number>()
        byNode.set(place.nodeId, taskId)
        back.set(place.mapId, byNode)
      }
      const live = new Set(tasks.keys())
      const synced = oneTaskPlace(maps.map((m) => {
        let next: PersistedMapDoc = m
        const returning = back.get(m.id)
        if (returning && m.nodes.some((n) => returning.has(n.id) && n.taskId === undefined)) {
          next = { ...next, nodes: next.nodes.map((n) => {
            const taskId = returning.get(n.id)
            return taskId !== undefined && n.taskId === undefined ? { ...n, taskId } : n
          }) }
        }
        for (const n of next.nodes) {
          if (n.taskId !== undefined && !live.has(n.taskId)) lostTasks.set(n.taskId, { mapId: m.id, nodeId: n.id })
        }
        return dropLostTasks(next, live) as PersistedMapDoc
      })).map((m) => withTaskTitles(m, tasks) as PersistedMapDoc)
      const changed = synced.filter((m, i) => m !== maps[i])
      if (changed.length > 0) void commit(changed).catch(() => {})
    },

    async addKind(kind) {
      const name = cleanName(kind.name, MAP_KIND_NAME_MAX)
      if (!name || refusedByReplaceHold()) return null
      try {
        // A kind the user adds means nothing to Maps (stored as none, so its glyph never gives it a meaning).
        const stored = await queueWrite(() => mapRepository.insertKindLast({ ...kind, meaning: kind.meaning ?? null, name }))
        set({ kinds: [...get().kinds, stored] })
        return stored.id
      } catch (err) {
        report(`Couldn’t add type “${name}”.`, err)
        return null
      }
    },

    async updateKind(kind) {
      const name = cleanName(kind.name, MAP_KIND_NAME_MAX)
      if (!name || !get().kinds.some((k) => k.id === kind.id) || refusedByReplaceHold()) return false
      const next = { ...kind, name }
      try {
        await queueWrite(() => mapRepository.putKind(next))
      } catch (err) {
        report(`Couldn’t save type “${name}”.`, err)
        return false
      }
      set({ kinds: get().kinds.map((k) => (k.id === next.id ? next : k)) })
      return true
    },

    async removeKind(id) {
      const kind = get().kinds.find((k) => k.id === id)
      if (!kind || refusedByReplaceHold()) return false
      const description = `Removed type “${kind.name}”`
      /** The maps' nodes that held the kind, by map: what an undo puts it back on. */
      const held = new Map<number, Set<string>>()
      /** Takes the kind away (from the table and every node); the maps it changed. */
      const take = async () => {
        const changed: PersistedMapDoc[] = []
        for (const m of get().maps) {
          const after = withoutKind(m, id)
          if (after === m) continue
          held.set(m.id, new Set([...(held.get(m.id) ?? []), ...m.nodes.filter((n) => n.kindId === id).map((n) => n.id)]))
          changed.push({ ...after, id: m.id })
        }
        await showThenWrite(
          { kinds: get().kinds.filter((k) => k.id !== id), maps: withDocs(get().maps, changed) },
          () => queueWrite(() => mapRepository.removeKind(id, changed)),
        )
      }
      try {
        await take()
      } catch (err) {
        report(`Couldn’t remove type “${kind.name}”.`, err)
        return false
      }
      undoable(
        description,
        async () => {
          assertNoReplaceHold()
          await take()
        },
        async () => {
          assertNoReplaceHold()
          const changed = get().maps
            .map((m) => ({ m, after: withKindRestored(m, id, held.get(m.id) ?? new Set()) }))
            .filter(({ m, after }) => after !== m)
            .map(({ m, after }): PersistedMapDoc => ({ ...after, id: m.id }))
          await showThenWrite({
            kinds: [...get().kinds.filter((k) => k.id !== id), kind].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id),
            maps: withDocs(get().maps, changed),
          }, () => queueWrite(() => mapRepository.restoreKind(kind, changed)))
        },
        true,
      )
      return true
    },

    async reorderKinds(orderedIds) {
      if (refusedByReplaceHold()) return false
      const known = new Set(get().kinds.map((k) => k.id))
      const ids = orderedIds.filter((id) => known.has(id))
      try {
        await queueWrite(() => mapRepository.reorderKinds(ids))
      } catch (err) {
        report('Couldn’t reorder the types.', err)
        return false
      }
      const rank = new Map(ids.map((id, i) => [id, i]))
      set({
        kinds: get().kinds
          .map((k) => ({ ...k, sortOrder: rank.get(k.id) ?? k.sortOrder }))
          .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id),
      })
      return true
    },
  }
})

// A data replace is over, whatever its end, when the note store's hold on it
// is released (`services/replace-data` holds the notes around the whole of
// it, its listeners included). One that ended without reaching Maps' reload
// failed before writing: nothing was replaced, so the sync comes back on.
useNoteStore.subscribe((state, prev) => {
  if (prev.replaceHolds > 0 && state.replaceHolds === 0 && !replaceReachedMaps) tasksStale = false
})
