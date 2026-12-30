import { createContext, useContext, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import type { MapNode, MapPoint, PersistedMapDoc } from '../../models/maps/map-doc'
import type { PersistedMapKind } from '../../models/maps/map-kind'
import type { MapDates } from '../../utils/maps/map-dates'
import { isMacLike } from '../../utils/platform'
import type { MapTask } from './map-task'

/** What the canvas's parts, items and notes call back (stable across renders). */
export interface CanvasApi {
  onFieldKey: (e: ReactKeyboardEvent<HTMLTextAreaElement>, node: MapNode) => void
  onFieldText: (id: string, text: string) => void
  /** The field of node `id` left, the focus going to `to` (null: nowhere). */
  onFieldBlur: (id: string, to: EventTarget | null) => void
  toggleFold: (node: MapNode) => void
  pickKind: (node: MapNode, anchor: HTMLElement) => void
  pickStatus: (node: MapNode, anchor: HTMLElement) => void
  openNotes: (id: string) => void
  /** Puts the caret in node `id`'s words (a grid's Item cell). */
  editWords: (id: string, caret: CanvasEditing['caret']) => void
  /** Opens node `id`'s menu at a point, as Shift+F10 does (a grid's cell); `restoreColId` offers Restore column formula. */
  openItemMenu: (id: string, x: number, y: number, restoreColId?: string) => void
  /** Gives the focus back to the Maps page (Esc on a grid's cell). */
  toPage: () => void
  /** Adds an item at the end of part `id`'s stack, the caret in it (the part's + line). */
  addItem: (id: string, kindId?: number) => void
  addOption: (id: string) => void
  removeOption: (id: string) => void
  interactive?: boolean
  /** Opens Dates… for node `id` (its date mark). */
  openDates: (id: string) => void
  /** A press on the width handle of placed part or note `id`: its width follows the pointer until let go. */
  startResize: (id: string, e: ReactPointerEvent<HTMLElement>) => void
  /** A double-click on that handle: its own width again. */
  resetWidth: (id: string) => void
  /** Opens one of chart `id`'s picks as a menu under `anchor` (a pick named in its empty state). */
  openChartPick: (id: string, pick: ChartPick, anchor: HTMLElement) => void
  /** Opens one of board `id`'s picks as a menu under `anchor` (a pick named in its empty state). */
  openBoardPick: (id: string, pick: BoardPick, anchor: HTMLElement) => void
  /** Opens one of comparison `id`'s picks as a menu under `anchor` (a pick named in its empty state). */
  openComparePick: (id: string, pick: ComparePick, anchor: HTMLElement, column?: string) => void
  /** Makes a table beside chart, board or comparison `objectId`, which reads it, its name taking the caret. */
  newTableFor: (objectId: string) => void
  /** Creates a linked board reading `partId` with lanes from options column `columnId`. */
  createBoardFromColumn: (partId: string, columnId: string) => void
  /** Current canvas zoom factor (1 = 100%). */
  getZoom: () => number
  /** Marks a table column resize drag in progress so canvas settling waits until commit. */
  setColumnResizing: (active: boolean) => void
  /** Notifies overlays (links, bars) after a live layout preview frame. */
  emitFrame: () => void
}

/** What a chart's menu picks: its table, the column across or up, what colors its dots, its bands, what shades them. */
export type ChartPick = 'table' | 'x' | 'y' | 'colorBy' | 'bands' | 'shadeBy'

/** What a board's menu picks: its table, the column its lanes come from, its rows, its lane total. */
export type BoardPick = 'table' | 'lanes' | 'rows' | 'total'

/** What a comparison's menu picks: its table, the rows it compares, the columns it draws. */
export type ComparePick = 'table' | 'rows' | 'columns' | 'best'

/** Marks a task item's node (its task's id). */
export const TASK_ATTR = 'data-map-task'

/** The line being typed in, and where its caret goes (`all`: its words selected, so typing replaces them; `token` changes with each request). */
export interface CanvasEditing {
  id: string
  caret: number | 'end' | 'all'
  end?: number
  token: number
}

export interface CanvasState {
  focusId?: string
  map: PersistedMapDoc
  kinds: readonly PersistedMapKind[]
  /** Every node's children, in order (the top level under `null`). */
  kids: ReadonlyMap<string | null, readonly MapNode[]>
  editing: CanvasEditing | null
  /** The top-level nodes selected. */
  selection: ReadonlySet<string>
  /** The items selected inside one box, note or Unsorted (each row marked as a selected task row is). */
  picked: ReadonlySet<string>
  /** The nodes being dragged (drawn faded where they were, or lifted). */
  lifted: ReadonlySet<string>
  /** Each task item's task as drawn (`mapTaskOf`), by node id; plain items are not in it. */
  tasks: ReadonlyMap<string, MapTask>
  /** Each node's notes as its glyph shows them (a task item's: its task's), by node id. */
  notes: ReadonlyMap<string, string>
  /** Each dated node's dates (a task item's: its task's planned day to its due date), by node id: what a timeline draws. */
  dates: ReadonlyMap<string, MapDates>
  /** The item Show on map came to, marked until the next press or key. */
  marked: string | null
  /** The corner of a chart whose name its menu asked to type (`token` changes with each request). */
  corner?: ChartCornerAsk | null
  api: CanvasApi
}

/** A chart (its id) and one of its four corners (0 to 3: top left, top right, bottom left, bottom right). */
export interface ChartCornerAsk {
  id: string
  index: number
  token: number
}

export const CanvasContext = createContext<CanvasState | null>(null)

export function useCanvas(): CanvasState {
  const state = useContext(CanvasContext)
  if (!state) throw new Error('useCanvas outside the canvas')
  return state
}

/** Marks what a press can lift: a top-level part or note, an item in a stack, a part in a part, an Unsorted line. */
export const GRAB_ATTR = 'data-canvas-grab'
/** Marks a row of an item in a selection of items. */
export const PICKED_ATTR = 'data-item-selected'
/** Marks a part's + line (the part's id): drawn while it is pointed at or selected, never measured. */
export const ADD_LINE_ATTR = 'data-canvas-add'
/** Marks the one selected part's or note's width handle (its id). */
export const WIDTH_HANDLE_ATTR = 'data-map-width-handle'
/** Marks a part's stack: its direct children are `CHILD_ATTR`. */
export const STACK_ATTR = 'data-canvas-stack'
export const CHILD_ATTR = 'data-canvas-child'
/** Marks a box (a part, at any depth). */
export const BOX_ATTR = 'data-canvas-box'
/** Marks a top-level part or note (what the push measures). */
export const TOP_ATTR = 'data-canvas-top'
/** Marks every drawn node, and its words: where links will leave from (phase 5). */
export const NODE_ATTR = 'data-map-node'
export const WORDS_ATTR = 'data-map-words'
/** Marks a node's run after its glyphs: its words, a task's square and its date mark, which drops under the words when there is no room. */
export const RUN_ATTR = 'data-canvas-run'
/** Marks the Unsorted strip, and each of its lines. */
export const UNSORTED_ATTR = 'data-canvas-unsorted'
export const UNSORTED_ROW_ATTR = 'data-canvas-unsorted-row'
/** Marks a field being typed in on the canvas. */
export const FIELD_ATTR = 'data-canvas-field'
/** Marks an object on the canvas (a timeline, a chart: its id): its body is its frame, and no line ends on it. */
export const OBJECT_ATTR = 'data-map-object'
/** Marks a timeline (its id), and each of its rows (the item's id). */
export const TIMELINE_ATTR = 'data-map-timeline'
export const TIMELINE_ROW_ATTR = 'data-timeline-row'
/** Marks the item an object's row, dot or card is pointed at: drawn as a lit line's end. */
const OBJECT_LIT_ATTR = 'data-object-lit'
/** Marks a chart (its id), and each of its dots (the item's id). */
export const CHART_ATTR = 'data-map-chart'
export const CHART_DOT_ATTR = 'data-chart-dot'
/** Marks a board (its node's id) and each card it draws (its item's id). */
export const BOARD_ATTR = 'data-map-board'
export const BOARD_CARD_ATTR = 'data-board-card'
/** Marks a comparison (its node's id), each option's head and value it draws (the row's id; a value also its column: `start`, `end` or an added column's id), and each point under an option (the point's id). */
export const COMPARE_ATTR = 'data-map-comparison'
export const COMPARE_OPTION_ATTR = 'data-compare-option'
export const COMPARE_VALUE_ATTR = 'data-compare-value'
export const COMPARE_POINT_ATTR = 'data-compare-point'

/**
 * Lights node `id` where it is drawn on the canvas `from` is on, as a lit
 * line's end (`OBJECT_LIT_ATTR`), and puts out whatever was lit before;
 * null lights nothing. What an object's row, dot or card does while it is
 * pointed at.
 */
export function lightNode(from: Element, id: string | null): void {
  const world = from.closest(`[${TOP_ATTR}]`)?.parentElement
  if (!world) return
  for (const el of world.querySelectorAll(`[${OBJECT_LIT_ATTR}]`)) el.removeAttribute(OBJECT_LIT_ATTR)
  if (id !== null) world.querySelector(`[${NODE_ATTR}="${id.replace(/["\\]/g, '\\$&')}"]`)?.setAttribute(OBJECT_LIT_ATTR, '')
}

/** Marks the canvas (its map's id), and on it the armed tool and Space held. */
export const CANVAS_ATTR = 'data-map-canvas'
export const CANVAS_TOOL_ATTR = 'data-tool'
export const CANVAS_SPACE_ATTR = 'data-space'

/**
 * Whether a press on `el` pans its canvas: the Hand tool is armed, or Space
 * is held. A drag then pans wherever it starts, so a mark, a dot or a card
 * leaves such a press to the canvas.
 */
export function pressPans(el: Element): boolean {
  return el.closest(`[${CANVAS_ATTR}]:is([${CANVAS_TOOL_ATTR}="hand"], [${CANVAS_SPACE_ATTR}])`) !== null
}

/**
 * Whether press `e` is the main button's own: not Ctrl-click on a Mac, which
 * is a right-click there and opens the menu alone.
 */
export function mainPress(e: { button: number; ctrlKey: boolean }): boolean {
  return e.button === 0 && !(e.ctrlKey && isMacLike())
}

/** Client point `x`, `y` in `el`'s own units (canvas units), so a drag measured by it holds through a pan or a zoom. */
export function pointIn(el: HTMLElement, x: number, y: number): MapPoint {
  const r = el.getBoundingClientRect()
  const zoom = el.offsetWidth > 0 ? r.width / el.offsetWidth || 1 : 1
  return { x: (x - r.left) / zoom, y: (y - r.top) / zoom }
}

/**
 * Marks a part drawn as a grid (its table: the part's id), each row (an item's or, for a heading row, a part's
 * id), and each cell (its column: `start`, `end`, `c:<column id>`; a heading row has the added columns' only).
 */
export const GRID_ATTR = 'data-grid'
export const GRID_ROW_ATTR = 'data-grid-row'
export const GRID_CELL_ATTR = 'data-grid-cell'

/** The node an element is part of on the canvas: its drawn node, or the grid row it is in. */
export function nodeIdOf(el: Element): string | null {
  const found = el.closest(`[${NODE_ATTR}], [${GRID_ROW_ATTR}]`)
  if (!found) return null
  return found.getAttribute(NODE_ATTR) ?? found.getAttribute(GRID_ROW_ATTR)
}

/** Focuses the cell of grid row `rowId` in column `column` (null: the row's first cell) under `root`; whether there was one. */
export function focusGridCell(root: ParentNode | null | undefined, rowId: string, column: string | null): boolean {
  const q = (v: string) => v.replace(/["\\]/g, '\\$&')
  const cell = root?.querySelector<HTMLElement>(`tr[${GRID_ROW_ATTR}="${q(rowId)}"] > td[${GRID_CELL_ATTR}${column === null ? '' : `="${q(column)}"`}]`)
  cell?.focus({ preventScroll: true })
  return cell != null
}

/**
 * Fired on the canvas's scaled layer (`[data-canvas-world]`) after each frame
 * whatever draws over the canvas should follow: a drag frame, a push or edit
 * drawn, a pan or zoom. An item's anchor is read from the page then: its
 * words (`WORDS_ATTR`) inside its node (`NODE_ATTR`), or the nearest drawn
 * node it is folded into, converted to canvas units by the layer's own box
 * and the zoom.
 */
export const CANVAS_FRAME_EVENT = 'mapcanvasframe'

/** A box in client pixels. */
export interface ClientBox { left: number; top: number; right: number; bottom: number }

/** The box round the top-level things `ids` as drawn now (client pixels), or null when none is drawn. */
export function boxOfTops(world: HTMLElement | null, ids: readonly string[]): ClientBox | null {
  let box: ClientBox | null = null
  for (const id of ids) {
    const el = world?.querySelector<HTMLElement>(`[${TOP_ATTR}="${id.replace(/["\\]/g, '\\$&')}"]`)
    if (!el) continue
    const r = el.getBoundingClientRect()
    box = box
      ? { left: Math.min(box.left, r.left), top: Math.min(box.top, r.top), right: Math.max(box.right, r.right), bottom: Math.max(box.bottom, r.bottom) }
      : { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  }
  return box
}

