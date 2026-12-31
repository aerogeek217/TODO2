import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type ReactNode,
} from 'react'
import { MAP_OBJECT_NAMES, isMapObjectRole, type MapDoc, type MapLinkSide, type MapNode, type MapPoint, type MapTimelineScale, type PersistedMapDoc } from '../../models/maps/map-doc'
import { useSettingsStore } from '../../stores/settings-store'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useStatusStore } from '../../stores/status-store'
import { useCanvasView } from '../../hooks/maps/use-canvas-view'
import { addNode, clampNodeWidth, moveNode, removeNode, setNodeFolded, setNodeRole, setNodeText, setNodeWidth } from '../../utils/maps/map-edits'
import { CANVAS_GAP, placeClear, rectsTouched, type CanvasRect } from '../../utils/maps/canvas-push'
import { clipOf, clipText, homelessTasks, pasteClip } from '../../utils/maps/map-clip'
import { readMapClip } from '../../data/maps/map-clip-read'
import { storeTaskOf } from '../../services/maps/map-export'
import { useCanvasClipboard } from '../../hooks/maps/use-canvas-clipboard'
import { settleAside } from '../../utils/maps/pushed-aside'
import { expandedSince, readPushedAside, rememberPushedAside } from '../../hooks/maps/pushed-aside-memory'
import { groupIntoPart, noteUnderPrevious, nudgePlaces, putInUnsorted, setPlaces } from '../../utils/maps/canvas-edits'
import { canvasKey, typeOnCanvas, typedAhead, type CanvasTool, type TypedAhead } from '../../utils/maps/canvas-keys'
import { fitView, stepZoom, toCanvas, zoomAround, type CanvasView } from '../../utils/maps/canvas-view'
import { childrenOf, objectsOf, outlineRows, outlineSiblings, outlineTop } from '../../utils/maps/outline'
import { boardDefaults, boardRoom, laneColumns, readBoard } from '../../utils/maps/map-board'
import type { BoxForm } from '../../utils/maps/box-form'
import { COMPARE_OPTION_WIDTH, compareRoom, optionRows, readCompare } from '../../utils/maps/map-compare'
import { axisColumns, chartDefaults } from '../../utils/maps/map-chart'
import { ownDates, taskDates, type MapDates } from '../../utils/maps/map-dates'
import { openingSpan, spanAt, timelineChoices, timelineGroups, LOOSE_NOTES, TIMELINE_SCALES } from '../../utils/maps/map-timeline'
import { addTopNode, backspaceAtStart, emptyLeaf, enterAt, indentNode, moveAmongSiblings, outdentNode, pasteBranches, type OutlineEdit } from '../../utils/maps/outline-edits'
import { oneLine, parseOutlinePaste } from '../../utils/maps/outline-paste'
import { useQuickCapture } from '../../hooks/maps/use-quick-capture'
import {
  UNSORTED_ITEMS,
  containerRows,
  indentItems,
  itemContainer,
  itemRoots,
  livePicks,
  moveItems,
  moveItemsAmong,
  outdentItems,
  pickClick,
  pickExtend,
  removeItems,
  taskableItems,
  type ItemPicks,
} from '../../utils/maps/item-selection'
import { alignEntries, clearAction, makeTasksEntries, organizeActions, pickBarItems, pickMenuEntries } from './canvas-item-picks'
import { SNAP_DISTANCE, alignBoxes, distributeBoxes, snapMove, snapWidth, type AlignHow, type GapMark, type SnapBox, type SnapGuide } from '../../utils/maps/canvas-snap'
import { CanvasGuides } from './CanvasGuides'
import { MenuPopover, type MenuEntry } from '../shared/MenuPopover'
import { CheckCircleIcon, LinkIcon, MoreIcon, OpenIcon, TaskSquareIcon, TrashIcon } from '../shared/icons'
import { CalendarIcon } from '../shared/CommandIcons'
import { formatShortcut } from '../../utils/platform'
import { MapNotesPopover } from './MapNotesPopover'
import { TaskNotePopover } from '../task/TaskNotePopover'
import { MapDatesPopover } from './MapDatesPopover'
import { MapKindPicker } from './MapKindPicker'
import { MapKindMark } from './MapKindGlyph'
import { MapNodeColorPopover } from './MapNodeColorPopover'
import { MapChartAxesPopover } from './MapChartAxesPopover'
import { MapChartBandsPopover } from './MapChartBandsPopover'
import { BOARD_PICKS, boardBarItems, boardMenuEntries, boardPickEntries, cardMoveEntry } from './map-board-menu'
import { COMPARE_PICKS, compareBarItems, compareMenuEntries, comparePickEntries } from './map-compare-menu'
import { CHART_PICKS, chartBarItems, chartMenuEntries, chartPickEntries } from './map-chart-menu'
import { CLEAR_OF_HANDLES, CanvasFloatingBar, CanvasSelectionBar, ITEM_BAR_ATTR, LINE_BAR_ATTR, SELECTION_BAR_ATTR } from './CanvasSelectionBar'
import { CompareGlyph, FocusGlyph, ScaleGlyph, ShowsGlyph, TypeGlyph } from './MapBarGlyphs'
import { CompareDialog, MoveRowsDialog } from './MapOrganizeDialogs'
import { MapPickMenu } from './MapPickMenu'
import { addOption, moveBranches, compareOptions, comparisonName, groupRows, rowDestination } from '../../utils/maps/organize'
import { colorEntries, itemMenuEntries, kindEntries, formEntries, numberEntry, shortMenu } from './map-item-menu'
import { CanvasTop } from './CanvasNodes'
import { sideBySide } from './canvas-shape'
import { columnsOf, gridOwnerOf } from '../../utils/maps/map-grid'
import { gridValues, isFormulaOverride } from '../../utils/maps/map-cells'
import { applyRowPaste, isTableText, planItemPaste } from '../../utils/maps/map-grid-bulk'
import { UnsortedStrip } from './UnsortedStrip'
import { CanvasZoom } from './CanvasZoom'
import { CanvasTools, ToolIcon, TOOLS_ATTR } from './CanvasTools'
import { useUnsortedFolded } from '../../hooks/maps/use-unsorted-folded'
import { isMapsKeyTarget, keepsBrowserMenu } from '../../hooks/maps/map-key-target'
import { caretAt } from './canvas-caret'
import { useWheelPanZoom } from '../../hooks/maps/use-wheel-pan-zoom'
import { useZoomRequest } from '../../hooks/maps/use-zoom-request'
import { CanvasLinks, HANDLE_ATTR, LINK_ATTR, LINK_LABEL_ATTR, type CanvasPicking } from './CanvasLinks'
import { dropTargetAt, nodeUnder, yieldsTo } from './link-anchors'
import { endsEntries, lineEntries, linkMenuEntries, styleEntries, type LinkMenuActions } from './map-link-menu'
import { MapLinkPicker } from './MapLinkPicker'
import { MapLinkLabelPopover } from './MapLinkLabelPopover'
import { MapLinkColorPopover } from './MapLinkColorPopover'
import { MapMatches } from './map-matches'
import { ACTION_BAR_ATTR, MapActionBar, type ActionBarItem } from './MapActionBar'
import { LineColorGlyph, LineEndsGlyph, LineStyleGlyph, ReverseGlyph } from './MapLineGlyphs'
import { PencilIcon } from '../shared/icons'
import { linkLook } from '../../utils/maps/link-look'
import type { LinkCheck } from '../../utils/maps/map-links'
import { useTodoStore } from '../../stores/todo-store'
import { useUndoStore } from '../../stores/undo-store'
import { useMapDialogsStore, type DrawingPosition, type MapCurrentItem, type MapPaletteEntry } from '../../stores/maps/map-dialogs-store'
import { useMapPalette } from '../../hooks/maps/use-map-palette'
import { menuToPalette } from './map-palette'
import { useTaskIndex } from '../../hooks/maps/use-map-tasks'
import { parentsOf } from '../../utils/maps/map-links'
import { statusEntries, statusEntry } from './map-status'
import { mapTaskOf, onTaskControl, openTask, taskItemKey, statusOf, useMarkUntilInput, type MapTask } from './map-task'
import {
  ADD_LINE_ATTR,
  BOX_ATTR,
  CANVAS_FRAME_EVENT,
  CHILD_ATTR,
  CanvasContext,
  FIELD_ATTR,
  GRAB_ATTR,
  GRID_ATTR,
  GRID_CELL_ATTR,
  GRID_ROW_ATTR,
  NODE_ATTR,
  STACK_ATTR,
  OBJECT_ATTR,
  BOARD_ATTR,
  BOARD_CARD_ATTR,
  CHART_DOT_ATTR,
  COMPARE_OPTION_ATTR,
  COMPARE_POINT_ATTR,
  COMPARE_VALUE_ATTR,
  focusGridCell,
  nodeIdOf,
  TIMELINE_ROW_ATTR,
  TOP_ATTR,
  UNSORTED_ATTR,
  UNSORTED_ROW_ATTR,
  WORDS_ATTR,
  CANVAS_ATTR,
  CANVAS_SPACE_ATTR,
  CANVAS_TOOL_ATTR,
  type CanvasApi,
  type BoardPick,
  type ComparePick,
  type ChartCornerAsk,
  type CanvasEditing,
  type ChartPick,
  type CanvasState,
  type ClientBox,
  boxOfTops,
  mainPress,
} from './canvas-context'
import styles from './MapCanvas.module.css'


/** How far (screen pixels) a press travels before it is a drag. */
const DRAG_START = 4

/** A note's width (canvas units), as drawn. */
const NOTE_WIDTH = 196

/** Room between a note and a note made under it with Enter. */
const NOTE_STEP = 12

/** A new part's or note's height (canvas units) before it is drawn: one line. */
const NEW_NODE_HEIGHT = 46

/** The room (screen pixels) kept clear of the Unsorted strip on the canvas's right: its width and its margins. */
const STRIP_MARGIN = 32

/** The room (screen pixels) the tool palette takes at the canvas's foot: its height and its margin. */
const TOOLS_ROOM = 48

/** The item bar's key while its item is in Unsorted (its place is beside the strip). */
const UNSORTED_KEY = '\u0000unsorted'

/** How long typing pauses (ms) before the bar of the item being typed in shows again. */
const TYPING_PAUSE = 900

/** Where a thing placed by a tool sits from the pointer (canvas units): its words start under it. */
const PLACE_OFFSET = { x: 12, y: 14 }
/** How far (screen pixels) a thing placed by a tool keeps from the viewport's edges, so it lands wholly in view. */
const VIEW_MARGIN = 16

const quote = (id: string) => id.replace(/["\\]/g, '\\$&')

/** An item's words as a step names it: quoted, cut short. */
function quoted(text: string): string {
  const t = text.trim()
  if (t === '') return 'an item'
  return `“${t.length > 40 ? `${t.slice(0, 40)}…` : t}”`
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

const mod = (e: ReactKeyboardEvent, shift = false) => (e.ctrlKey || e.metaKey) && !e.altKey && e.shiftKey === shift
const plain = (e: ReactKeyboardEvent) => !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
const shiftOnly = (e: ReactKeyboardEvent) => e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey

/** Where a drag would land. */
type DropTarget =
  | { kind: 'canvas'; at: MapPoint }
  | { kind: 'stack'; parentId: string; index: number; marker: Marker }
  | { kind: 'unsorted'; index: number; marker: Marker }

/** A drop marker, in viewport pixels. */
interface Marker { x: number; y: number; length: number; upright: boolean }

/** A press on a node, until it is let go (a click) or travels (a drag). */
interface Press {
  pointerId: number
  /** Where it was pressed: on screen, and on the canvas (which a drag is measured by, so it holds through a pan or a zoom). */
  start: MapPoint
  at: MapPoint
  node: MapNode
  /** Where it came from: a top-level part or note, a line in a stack (or a part in a part), Unsorted. */
  from: 'top' | 'stack' | 'unsorted'
  grabEl: HTMLElement
  /** Shift, Ctrl or ⌘ held: a click toggles the node in the selection. */
  toggle: boolean
  /** Shift held: a click on an item selects the run to it. */
  shift: boolean
  /** The item whose words had the caret as it was pressed (the press takes the focus from them before the click). */
  caret: string | null
  /** Pressed on the node's own words (not its frame): a click on a selected part, note or timeline types there. */
  onWords: boolean
  dragging: boolean
  /** Roots and exclusions are fixed for the duration of the drag. */
  ids: string[]
  branches?: ReturnType<typeof moveBranches>
  /** The pointer's offset from the node's top-left, in canvas units. */
  offset: MapPoint
  /** The node's size, in canvas units (the ghost's). */
  size: { w: number; h: number }
  target: DropTarget | null
  cancelled: boolean
  /** Where the things moved go from where they were (canvas units, snapped): a top-level drag. */
  delta: MapPoint
  /** Snapping, for a top-level drag: the selection's box and the dragged thing's at the start, and the things in view around them. */
  snap: { bounds: SnapBox; own: SnapBox | null; others: SnapBox[] } | null
  /** The pointer last (client pixels), so Alt pressed or let go, or the canvas moved under it, places it again. */
  last: MapPoint
  /** Alt held then: not snapped. */
  alt: boolean
}

/** A drag over the empty canvas: a selection box, or a pan (the middle button, Hand, Space held). */
/** Counts the requests to name a chart's corner, so each is answered once. */
let cornerAsks = 0

interface BackgroundPress {
  pointerId: number
  /** Where it was pressed, on screen and on the canvas, and the pointer last. */
  start: MapPoint
  at: MapPoint
  last: MapPoint
  marquee: boolean
  /** Shift, Ctrl or ⌘ held: the box adds to the selection, a click keeps it. */
  adding: boolean
  moved: boolean
}

type MenuState =
  | { kind: 'item'; id: string; x: number; y: number; byKey?: boolean; board?: string; restoreColId?: string }
  | { kind: 'line'; id: string; x: number; y: number }
  | { kind: 'lineStyle' | 'lineEnds'; id: string; x: number; y: number }
  | { kind: 'selection'; x: number; y: number }
  | { kind: 'items'; x: number; y: number }
  | { kind: 'canvas'; x: number; y: number; at: MapPoint }
  | { kind: 'zoom'; x: number; y: number }
  | { kind: 'unsorted'; x: number; y: number }
  | { kind: 'shows'; id: string; x: number; y: number }
  | { kind: 'scale'; id: string; x: number; y: number }
  | { kind: 'chart'; id: string; pick: ChartPick; x: number; y: number }
  | { kind: 'board'; id: string; pick: BoardPick; x: number; y: number }
  | { kind: 'compare'; id: string; pick: ComparePick; column?: string; x: number; y: number }

/** What the overlay draws while dragging: the ghost (canvas units) and the drop marker. */
interface DragUi {
  ghost: { node: MapNode; x: number; y: number; w: number; count: number } | null
  marker: Marker | null
  intoUnsorted: boolean
  parentId?: string
  /** The alignment guides and spacing marks a top-level drag snapped to (canvas units). */
  guides: readonly SnapGuide[]
  gaps: readonly GapMark[]
}

const NO_GUIDES: readonly SnapGuide[] = []
const NO_GAPS: readonly GapMark[] = []

/** `b` moved by `dx`, `dy`. */
const shifted = (b: SnapBox, dx: number, dy: number): SnapBox => ({ ...b, x: b.x + dx, y: b.y + dy })

/** Canvas units of a rect drawn in the viewport. */
function rectOf(el: Element): DOMRect {
  return el.getBoundingClientRect()
}

/** What sits on the canvas at the top level: the placed parts and notes in reading order, then the objects (timelines, charts). */
function canvasTops(doc: Pick<MapDoc, 'nodes'>): MapNode[] {
  return [...outlineTop(doc).placed, ...objectsOf(doc)]
}

/** A timeline's size before it is drawn (canvas units): its header and the empty line. */
const NEW_TIMELINE_SIZE = { w: 260, h: 64 }
/** About the room a new chart takes: one that draws its plot at once (the map's one table read), and one with picks still to make. */
const NEW_CHART_SIZE = { w: 490, h: 390 }
const NEW_CHART_EMPTY_SIZE = { w: 260, h: 64 }
/** About the room a new table takes before it is drawn: its header, its columns' heads and Add row. */
const NEW_TABLE_ROOM = { w: 340, h: 110 }

/**
 * A map drawn on a free canvas (board 2). Parts are titled boxes that stack
 * their items; top-level items are sticky notes that may overlap; quick-typed
 * items wait in the Unsorted strip at the side. Everything is placed by hand:
 *
 * - Drag a part (by its title) or a note to place it; drag an item to
 *   reorder its stack, into another part, out onto the canvas (a note) or
 *   into Unsorted; Esc cancels a drag. A marker shows where it lands.
 * - When a part grows into a neighbor, the neighbor moves just far enough
 *   (`settleCanvas`); that push is part of the edit's undo step. What an
 *   expanded box pushed goes back once it is collapsed (`settleAside`).
 * - Drag the empty canvas or scroll to pan; Ctrl+scroll or pinch to zoom.
 *   Shift+drag draws a selection; Shift- or Ctrl-click adds to it; its menu
 *   groups notes into a part.
 * - Click words to type; inside a part Enter, Tab, Shift+Tab and Backspace
 *   are the outline's. Double-click the canvas for a note; right-click it
 *   for a new part or note there; right-click or Shift+F10 on a node for its
 *   menu.
 */
export function MapCanvas({ map, rootRef, onSelection }: {
  map: PersistedMapDoc
  rootRef: RefObject<HTMLElement | null>
  onSelection?: (selected: ReadonlySet<string>, picks: ItemPicks | null) => void
}) {
  const kinds = useMapsStore((s) => s.kinds)
  const [normalView, saveView, viewStored] = useCanvasView(map.id)
  // Focus has its own temporary camera. Panning here never overwrites the saved map view.
  const reveal = useMapDialogsStore((s) => (s.reveal?.mapId === map.id ? s.reveal : null))
  const [focus, setFocus] = useState<{ id: string; view: CanvasView } | null>(null)
  const focused = focus && map.nodes.find((n) => n.id === focus.id && n.role === 'part')
  const revealOutsideFocus = focus !== null && reveal !== null
    && reveal.nodeId !== focus.id
    && !parentsOf(map, reveal.nodeId).some((p) => p.id === focus.id)
  if (focus && (!focused || revealOutsideFocus)) setFocus(null)
  const view = focus?.view ?? normalView
  const changeFocusView = useCallback((next: CanvasView | ((v: CanvasView) => CanvasView)) => {
    setFocus((prev) => prev && { ...prev, view: typeof next === 'function' ? next(prev.view) : next })
  }, [])
  const setView = focus ? changeFocusView : saveView
  const reviewing = useMapDialogsStore((s) => s.review?.mapId === map.id)
  const [stripFolded, rememberFolded] = useUnsortedFolded(map.id)
  /**
   * Unsorted opened beside the review panel to show a result in it, until
   * the panel closes or the strip is collapsed: the panel stays open, and so
   * does the choice saved for the strip. `peeked` is the reveal last looked at.
   */
  const [peek, setPeek] = useState(false)
  const [peeked, setPeeked] = useState(0)
  if (!reviewing && peek) setPeek(false)
  if (reviewing && reveal && reveal.token !== peeked) {
    setPeeked(reveal.token)
    const top = parentsOf(map, reveal.nodeId).at(-1) ?? map.nodes.find((n) => n.id === reveal.nodeId)
    if (top && top.parentId === null && top.at === undefined) setPeek(true)
  }
  const unsortedFolded = reviewing ? !peek : stripFolded
  const setUnsortedFolded = useCallback((folded: boolean) => {
    if (reviewing && folded) {
      // Collapsing what a result opened: the saved choice is not this one.
      setPeek(false)
      return
    }
    if (reviewing) useMapDialogsStore.getState().setReview(null)
    rememberFolded(folded)
  }, [rememberFolded, reviewing])
  const matches = useContext(MapMatches)
  const matchingLines = useMemo(() => matches && new Set(map.links.filter((l) =>
    matches.has(l.from) || matches.has(l.to)).map((l) => l.id)), [matches, map.links])
  /** The tool a press on the canvas uses (Select, Hand, or one that places a thing or starts a line). */
  const [tool, setTool] = useState<CanvasTool>('select')
  /** Space held on the page: a drag pans, as with Hand. */
  const [spaceHeld, setSpaceHeld] = useState(false)
  /** A tool dragged out of the palette: where it would be dropped (canvas units). */
  const [toolDrag, setToolDrag] = useState<{ tool: CanvasTool; x: number; y: number } | null>(null)
  const [editing, setEditing] = useState<CanvasEditing | null>(null)
  const [selection, setSelection] = useState<ReadonlySet<string>>(() => new Set())
  const [lifted, setLifted] = useState<ReadonlySet<string>>(() => new Set())
  const [dragUi, setDragUi] = useState<DragUi | null>(null)
  const dropParent = dragUi?.parentId
  useLayoutEffect(() => {
    if (!dropParent) return
    const parent = viewportRef.current?.querySelector<HTMLElement>(`[${NODE_ATTR}="${quote(dropParent)}"]`)
    parent?.setAttribute('data-drop-parent', '')
    return () => parent?.removeAttribute('data-drop-parent')
  }, [dropParent])
  const [marquee, setMarquee] = useState<{ a: MapPoint; b: MapPoint } | null>(null)
  const [panning, setPanning] = useState(false)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [moveIds, setMoveIds] = useState<readonly string[] | null>(null)
  const [compare, setCompare] = useState<{ at: MapPoint } | null>(null)
  /** The type picker: under a glyph button, or the selection bar's Type (`fromBar`). */
  const [kindFor, setKindFor] = useState<{ status?: true; ids: string[]; anchor: HTMLElement; fromBar?: boolean; back?: string } | null>(null)
  const [notesFor, setNotesFor] = useState<{ id: string; anchor: HTMLElement; ref: { current: HTMLElement | null } } | null>(null)
  /** Dates…: under its thing; `back` says where the focus goes when it closes (a bar's button, the item's words), else the page. */
  const [datesFor, setDatesFor] = useState<{ id: string; others?: string[]; anchor: HTMLElement; back?: HTMLElement | { item: string } } | null>(null)
  /** A line being made by pointing (`pointing`: the palette says what it waits for) or dragging: from node `from` to the node pressed or let go on next (or a selected line's end moved). */
  const [linking, setLinking] = useState<(CanvasPicking & { arrow: boolean; pointing?: boolean }) | null>(null)
  /** A line being made by name (the menu opened by keyboard). */
  const [pickerFor, setPickerFor] = useState<{ from: string; arrow: boolean; anchor: HTMLElement } | null>(null)
  const [labelFor, setLabelFor] = useState<{ id: string; find: () => HTMLElement | null } | null>(null)
  /** Where a double-click on a line opened its label (canvas units): the label's popover opens there. */
  const [labelSpot, setLabelSpot] = useState<MapPoint | null>(null)
  /** The line selected (a click on it): lit, with its bar. Never at once with a selection of parts and notes. */
  const [selectedLine, setSelectedLine] = useState<string | null>(null)
  const [colorFor, setColorFor] = useState<{ id: string; find: () => HTMLElement | null } | null>(null)
  /** Bands › Other… of a chart: under its bar's Bands button, else its title. */
  const [bandsFor, setBandsFor] = useState<{ id: string } | null>(null)
  /** Axes… of a chart: under its bar's Axes button, else its title. */
  const [axesFor, setAxesFor] = useState<{ id: string } | null>(null)
  /** The chart corner Corner names › asked to type in. */
  const [cornerFor, setCornerFor] = useState<ChartCornerAsk | null>(null)
  /** The color picker of parts and notes (the selection bar's Color, or the menu's Custom color…). */
  const [nodeColorFor, setNodeColorFor] = useState<{ ids: readonly string[]; find: () => HTMLElement | null } | null>(null)
  /** The selection being nudged with the arrows (the bar hides until they are let go or the pointer moves). */
  const [nudging, setNudging] = useState(false)
  /** The part or note whose width is being dragged by its handle. */
  const [resizing, setResizing] = useState<string | null>(null)
  /** Whether a table column is being dragged to resize (defers canvas settling until commit). */
  const columnResizing = useRef(false)
  const [colResizing, setColResizing] = useState(false)
  /** The item whose bar holds the focus (its words left for the bar): the bar stays. */
  const [itemBarHold, setItemBarHold] = useState<string | null>(null)
  /** Typing has paused (or the pointer moved): the bar of the item being typed in shows. */
  const [typingRest, setTypingRest] = useState(true)
  const typingTimer = useRef(0)
  useEffect(() => () => window.clearTimeout(typingTimer.current), [])

  const viewportRef = useRef<HTMLDivElement>(null)
  const worldRef = useRef<HTMLDivElement>(null)
  const unsortedRef = useRef<HTMLDivElement>(null)
  const newItemRef = useRef<HTMLTextAreaElement>(null)
  const press = useRef<Press | null>(null)
  const bgPress = useRef<BackgroundPress | null>(null)
  /** A pan just ended: the click its release makes on whatever it started on is not a click on that thing. */
  const panned = useRef(false)
  /** Which press in a row the one under way is (the browser's count: 2 for a double-click's second), read from the mouse event after a pointer press. */
  const presses = useRef(1)
  /** A width handle being dragged: the node's element, where the press began, its width then (canvas units) and its inline width. */
  const resize = useRef<{ id: string; pointerId: number; el: HTMLElement; startX: number; startW: number; width: string; maxWidth: string; w: number; moved: boolean; snap: { x: number; y: number; h: number; others: SnapBox[] } | null } | null>(null)
  /** The guides a width grip's edge snapped to while it is dragged (canvas units). */
  const [resizeGuides, setResizeGuides] = useState<readonly SnapGuide[]>(NO_GUIDES)
  const tokens = useRef(0)
  /** A blank node this canvas just made: left without a word, it is taken back. */
  const fresh = useRef<string | null>(null)
  const blankOption = useRef<MapNode | undefined>(undefined)
  /** The top-level rects last measured (canvas units). */
  const rects = useRef<Map<string, CanvasRect> | null>(null)
  /**
   * Items just put on the canvas itself together (dropped there, brought out
   * of a box): once drawn they are stacked from `at` by their drawn heights,
   * clear of the boxes, in the step that put them there.
   */
  const restack = useRef<{ ids: string[]; at: MapPoint } | null>(null)
  /** The room (screen pixels) the Unsorted strip, open or a pill, takes on the canvas's right. */
  const stripRoom = () => (unsortedRef.current?.offsetWidth ?? 200) + STRIP_MARGIN

  /** Tells whatever draws over the canvas (links, next) that it drew a frame to follow. */
  const emitFrame = useCallback(() => { worldRef.current?.dispatchEvent(new CustomEvent(CANVAS_FRAME_EVENT)) }, [])
  const store = useMapsStore.getState
  /** The map as the store has it now (ahead of this render, inside an event). */
  const mapId = map.id
  const docNow = useCallback((): PersistedMapDoc => {
    const found = useMapsStore.getState().maps.find((m) => m.id === mapId)
    return found ?? map
  }, [map, mapId])
  const kids = useMemo(() => {
    const out = new Map<string | null, MapNode[]>()
    for (const n of map.nodes) {
      const list = out.get(n.parentId)
      if (list) list.push(n)
      else out.set(n.parentId, [n])
    }
    for (const list of out.values()) list.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
    return out
  }, [map])
  const top = useMemo(() => outlineTop(map), [map])
  const objects = useMemo(() => objectsOf(map), [map])
  const { tasks: taskIndex, loaded: tasksLoaded } = useTaskIndex()
  // Each task item's task as drawn, each node's notes as its glyph shows them, and each node's dates (a task item's: its task's).
  const { taskByNode, notesByNode, datesByNode } = useMemo(() => {
    const byNode = new Map<string, MapTask>()
    const notes = new Map<string, string>()
    const dates = new Map<string, MapDates>()
    for (const n of map.nodes) {
      const task = mapTaskOf(n, taskIndex, tasksLoaded)
      if (task) byNode.set(n.id, task)
      const live = task?.live ? taskIndex.get(task.id) : undefined
      const text = live ? live.notes : n.notes
      if (text) notes.set(n.id, text)
      const when = live ? taskDates(live) : task ? null : ownDates(n)
      if (when) dates.set(n.id, when)
    }
    return { taskByNode: byNode, notesByNode: notes, datesByNode: dates }
  }, [map, taskIndex, tasksLoaded])
  const taskByNodeRef = useRef(taskByNode)
  useLayoutEffect(() => { taskByNodeRef.current = taskByNode })
  /** The item Show on map came to, marked until the next press or key. */
  const marked = useMapDialogsStore((s) => (s.marked?.mapId === map.id ? s.marked.nodeId : null))
  useMarkUntilInput(marked !== null)
  // The selection holds only what is still on the canvas: parts, notes and objects.
  const shownSelection = useMemo<ReadonlySet<string>>(() => {
    const ids = new Set([...top.placed, ...objects].map((n) => n.id))
    return [...selection].every((id) => ids.has(id)) ? selection : new Set([...selection].filter((id) => ids.has(id)))
  }, [selection, top, objects])
  // The line selected, while it is there and no part or note is selected (selecting one lets go of it).
  const lineSelected = selectedLine !== null && shownSelection.size === 0 && map.links.some((l) => l.id === selectedLine) ? selectedLine : null
  // Row selections across containers are distinct from a canvas marquee.
  const [rawPicks, setPicks] = useState<ItemPicks | null>(null)
  const picks = useMemo(() => (shownSelection.size === 0 ? livePicks(map, rawPicks) : null), [map, rawPicks, shownSelection])
  const pickedSet = useMemo<ReadonlySet<string>>(() => new Set(picks?.ids ?? []), [picks])
  useLayoutEffect(() => { onSelection?.(shownSelection, picks) }, [shownSelection, picks, onSelection])
  const latest = useRef({ map, view, editing, selection: shownSelection, line: lineSelected, picks })
  useLayoutEffect(() => { latest.current = { map, view, editing, selection: shownSelection, line: lineSelected, picks } })
  const nodeOf = useCallback((id: string) => docNow().nodes.find((n) => n.id === id), [docNow])

  const edit = useCallback((id: string, caret: CanvasEditing['caret'] = 'end', end?: number) => {
    tokens.current += 1
    setEditing({ id, caret, end, token: tokens.current })
  }, [])

  // ── Measuring, and the push ────────────────────────────────────────────

  /** Measures the top-level boxes and notes; writes the places a push needs. */
  const settle = useCallback(() => {
    const world = worldRef.current
    // Not mid-drag nor mid-resize: the push follows when it is let go.
    if (!world || press.current?.dragging || resize.current || columnResizing.current) return
    const doc = docNow()
    const stack = restack.current
    if (stack) {
      const els = stack.ids.map((id) => world.querySelector<HTMLElement>(`[${TOP_ATTR}="${quote(id)}"]`))
      if (els.every((el) => el !== null)) {
        restack.current = null
        const sizes = els.map((el) => ({ w: el?.offsetWidth ?? NOTE_WIDTH, h: el?.offsetHeight ?? NEW_NODE_HEIGHT }))
        const total = sizes.reduce((s, b) => s + b.h, 0) + NOTE_STEP * (sizes.length - 1)
        const moving = new Set(stack.ids)
        const boxes = [...(rects.current?.values() ?? [])].filter((r) => r.part && !moving.has(r.id))
        const from = placeClear({ ...stack.at, w: Math.max(...sizes.map((b) => b.w)), h: total }, boxes)
        const moves = new Map<string, MapPoint>()
        let y = Math.round(from.y)
        stack.ids.forEach((id, i) => {
          const at = doc.nodes.find((n) => n.id === id)?.at
          const to = { x: Math.round(from.x), y }
          if (at && (at.x !== to.x || at.y !== to.y)) moves.set(id, to)
          y += (sizes[i]?.h ?? NEW_NODE_HEIGHT) + NOTE_STEP
        })
        // Written into the step that put them there; drawn again, the push follows.
        if (moves.size > 0) {
          store().settlePlaces(moves)
          return
        }
      }
    }
    const { editing: typing } = latest.current
    const measured: CanvasRect[] = []
    for (const n of canvasTops(doc)) {
      const el = world.querySelector<HTMLElement>(`[${TOP_ATTR}="${quote(n.id)}"]`)
      if (!el || !n.at) continue
      // The note being typed in isn't moved under the caret; it settles when the typing ends.
      if (n.role === 'item' && typing?.id !== undefined && (typing.id === n.id || el.querySelector(`[${FIELD_ATTR}]`))) continue
      // A timeline pushes as a part does. A part's + line, shown while it is pointed at, is not its size.
      const add = el.querySelector<HTMLElement>(`[${ADD_LINE_ATTR}="${quote(n.id)}"]`)?.offsetHeight ?? 0
      measured.push({ id: n.id, x: n.at.x, y: n.at.y, w: el.offsetWidth, h: el.offsetHeight - add, part: n.role !== 'item' })
    }
    const before = rects.current
    const changed = before
      ? measured.filter((r) => {
        const b = before.get(r.id)
        return r.part && (!b || b.x !== r.x || b.y !== r.y || b.w !== r.w || b.h !== r.h)
      }).map((r) => r.id)
      : []
    rects.current = new Map(measured.map((r) => [r.id, r]))
    // What a box expanded pushes is remembered, and goes back once the box is collapsed.
    const remembered = readPushedAside(doc.id)
    const { moves, aside } = settleAside(measured, changed, doc.nodes, expandedSince(doc.id, doc.nodes), remembered)
    if (aside !== null || remembered !== null) rememberPushedAside(doc.id, aside)
    if (moves.size > 0) store().settlePlaces(moves)
    emitFrame()
  }, [docNow, emitFrame, store])

  useLayoutEffect(() => { settle() }, [map, editing, settle])

  // A box that changes size without an edit (its words wrapping as fonts load) settles too.
  useEffect(() => {
    const world = worldRef.current
    if (!world || typeof ResizeObserver === 'undefined') return
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => settle())
    })
    for (const el of world.querySelectorAll(`[${TOP_ATTR}]`)) observer.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [map, settle])

  useLayoutEffect(() => { emitFrame() }, [view, emitFrame])

  // A pan or a zoom moves the canvas under whatever is open over it, and to the app's popovers that is a scroll:
  // one on an anchor (Formula…, Options…, Axes…) follows its anchor, a menu at a point of the canvas closes. The
  // world moves by a transform, which scrolls nothing, so the canvas says so itself, once the move is drawn.
  useLayoutEffect(() => { worldRef.current?.dispatchEvent(new Event('scroll')) }, [view])

  /** The size (canvas units) last measured for top-level node `id`, or its drawn size now. */
  const sizeOf = useCallback((id: string): { w: number; h: number } => {
    const r = rects.current?.get(id)
    if (r) return { w: r.w, h: r.h }
    const el = worldRef.current?.querySelector<HTMLElement>(`[${TOP_ATTR}="${quote(id)}"]`)
    return { w: el?.offsetWidth ?? 196, h: el?.offsetHeight ?? 46 }
  }, [])

  /** The parts' boxes (canvas units), but those in `except`. */
  const partBoxes = useCallback((except: ReadonlySet<string>) => {
    return canvasTops(docNow())
      .filter((n) => n.role !== 'item' && n.at && !except.has(n.id))
      .map((n) => ({ ...sizeOf(n.id), x: n.at?.x ?? 0, y: n.at?.y ?? 0 }))
  }, [docNow, sizeOf])

  // ── Coordinates ────────────────────────────────────────────────────────

  const viewportPoint = (clientX: number, clientY: number): MapPoint => {
    const r = viewportRef.current?.getBoundingClientRect()
    return { x: clientX - (r?.left ?? 0), y: clientY - (r?.top ?? 0) }
  }
  const canvasPoint = (clientX: number, clientY: number): MapPoint => toCanvas(latest.current.view, viewportPoint(clientX, clientY))

  // ── Edits ──────────────────────────────────────────────────────────────

  /** Runs an edit as one step and puts the caret where it says; the node it put the caret in, if any. */
  const run = useCallback((description: string, fn: (doc: MapDoc) => OutlineEdit, loud = false): string | null => {
    const result: Pick<OutlineEdit, 'focus' | 'notice'> = {}
    store().edit(description, (doc) => {
      const out = fn(doc)
      result.notice = out.notice
      result.focus = out.focus
      return out.doc
    }, { quiet: !loud })
    if (result.notice) useUndoStore.getState().notify(result.notice)
    // Refused (the map is full): what it would have made is not there to type in.
    const { focus: to } = result
    if (!to || !docNow().nodes.some((n) => n.id === to.id)) return null
    edit(to.id, to.caret)
    return to.id
  }, [edit, store, docNow])

  /** A new top-level node at `at` (a part or a note), its words ready to type. */
  const newAt = useCallback((at: MapPoint, role: 'part' | 'item') => {
    const made: { id: string | null } = { id: null }
    const added = store().edit(role === 'part' ? 'Added box' : 'Added note', (doc) => {
      const out = addNode(doc, { parentId: null, role, at: { x: Math.round(at.x), y: Math.round(at.y) } })
      made.id = out.id
      return out.doc
    }, { quiet: true })
    if (added && made.id) {
      fresh.current = made.id
      edit(made.id)
    }
  }, [edit, store])

  /**
   * A free place for a new top-level node about `w` × `h` (canvas units) in
   * the middle of what is on screen, clear of the Unsorted strip and of
   * everything placed.
   */
  const freePlaceInView = useCallback((w: number, h: number): MapPoint => {
    const r = viewportRef.current?.getBoundingClientRect()
    const mid = toCanvas(latest.current.view, { x: Math.max(0, (r?.width ?? 0) - stripRoom()) / 2, y: (r?.height ?? 0) / 2 })
    return placeClear({ x: mid.x - w / 2, y: mid.y - h / 2, w, h }, [...(rects.current?.values() ?? [])])
  }, [])

  /**
   * Where a new thing of `w` × `h` (canvas units) pressed at `at` (its
   * top-left) goes: there when it crowds nothing; else the nearest free room
   * beside it. What is already placed stays where it is.
   */
  const clearSpot = (at: MapPoint, w: number, h: number): MapPoint => {
    const place = placeClear({ x: at.x, y: at.y, w, h }, [...(rects.current?.values() ?? [])])
    return { x: Math.round(place.x), y: Math.round(place.y) }
  }

  /** A new part or note in the middle of what is on screen, its words ready to type. */
  const newInView = useCallback((role: 'part' | 'item') => {
    newAt(freePlaceInView(NOTE_WIDTH, NEW_NODE_HEIGHT), role)
  }, [freePlaceInView, newAt])

  /** A new timeline at `at`, named `Timeline` with its name selected, so typing renames it (left unnamed, it keeps it). */
  const newTimelineAt = (at: MapPoint) => {
    const id = store().addTimeline(at)
    if (id) edit(id, 'all')
  }

  /** The room a chart placed now would take: its plot's when it would read the map's one table, else its empty line's. */
  const newChartSize = () => (chartDefaults(map).chart?.y !== undefined ? NEW_CHART_SIZE : NEW_CHART_EMPTY_SIZE)

  /** A new chart at `at`, named `Chart` with its name selected, as a new timeline is. */
  const newChartAt = (at: MapPoint) => {
    const id = store().addChart(at)
    if (id) edit(id, 'all')
  }

  /** What a board by status or type reads beside the map. */
  const boardFacts = () => ({ statuses: useStatusStore.getState().statuses, kinds, statusOf: (n: MapNode) => statusOf(n, taskByNode.get(n.id)) })

  /** The room a board placed now would take: its lanes' when it would read the map's one table and a column with options, else its empty line's. */
  const newBoardSize = () => boardRoom(readBoard(map, kids, boardDefaults(map), boardFacts()))

  /** A new board at `at`, named `Board` with its name selected, as a new chart is. */
  const newBoardAt = (at: MapPoint) => {
    const id = store().addBoard(at)
    if (id) edit(id, 'all')
  }

  /** A new table at `at`, named `Table` with its name selected, as a new chart is. */
  const newTableAt = (at: MapPoint) => {
    const id = store().addTable(at)
    if (id) edit(id, 'all')
  }

  /** The tool letters typed on the canvas just now: a word may be starting (`typeOnCanvas`). */
  const pendingLetter = useRef<TypedAhead | null>(null)
  const prepareCapture = () => {
    pendingLetter.current = null
    setTool('select')
    setPicks(null)
    setSelectedLine(null)
    setSelection(new Set())
    setLinking(null)
    setUnsortedFolded(false)
  }
  /** The caret into Unsorted's New item line, opening the strip when it is a pill. */
  const openNewItem = () => {
    prepareCapture()
    if (!unsortedFolded) {
      newItemRef.current?.focus()
      return
    }
    requestAnimationFrame(() => newItemRef.current?.focus())
  }

  const startUnsorted = (text: string) => {
    if (text === '') return
    prepareCapture()
    const branches = parseOutlinePaste(text)
    // Notes under headings are boxes, not lines waiting to be sorted.
    if (branches?.some((b) => b.mark === 'heading')) {
      const at = freePlaceInView(300, 160)
      run('Pasted notes', (doc) => {
        const first = addNode(doc, { parentId: null, role: 'part', at })
        if (!first.id) return { doc }
        const pasted = pasteBranches(first.doc, first.id, branches, kinds)
        return pasted.notice ? { doc, notice: pasted.notice } : { doc: pasted.doc, focus: { id: first.id, caret: 0 } }
      }, true)
      return
    }
    run(branches ? 'Pasted items' : 'Added item', (doc) => {
      const out = addTopNode(doc, 'unsorted', branches ? '' : oneLine(text))
      if (!out.id) return { doc }
      if (branches) {
        const pasted = pasteBranches(out.doc, out.id, branches, kinds)
        return pasted.notice ? { doc, notice: pasted.notice } : pasted
      }
      return { doc: out.doc, focus: { id: out.id, caret: text.length } }
    }, !!branches)
  }
  useQuickCapture(rootRef, openNewItem, startUnsorted)

  /** What is selected, for the clipboard: the boxes, notes and objects, or the items picked. */
  const copySelected = () => {
    const doc = docNow()
    const { selection: sel, picks: pk } = latest.current
    const boxes = [...sel].flatMap((id) => rects.current?.get(id) ?? [])
    const x = Math.min(...boxes.map((b) => b.x))
    const y = Math.min(...boxes.map((b) => b.y))
    const size = boxes.length > 0
      ? { w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y }
      : { w: 0, h: 0 }
    const clip = clipOf(doc, pk ? pk.ids : [...sel], pk !== null, size)
    return clip && { text: clipText(clip, { kinds, taskOf: storeTaskOf() }), clip: JSON.stringify(clip) }
  }
  /**
   * What was copied, pasted: canvas things in free room in view, items into
   * the box selected, else beside the items selected, else into Unsorted.
   * One step, the copies selected.
   */
  const pasteCopied = (raw: string): boolean => {
    const clip = readMapClip(raw)
    if (!clip) return false
    const { selection: sel, picks: pk } = latest.current
    const only = sel.size === 1 ? nodeOf([...sel][0] ?? '') : undefined
    const into = only?.role === 'part' ? only.id : pk ? nodeOf(pk.head)?.parentId ?? null : null
    const to = clip.items ? { into } : { at: freePlaceInView(Math.max(NOTE_WIDTH, clip.size.w), Math.max(NEW_NODE_HEIGHT, clip.size.h)) }
    let ids: string[] = []
    let notice: string | undefined
    const name = clip.nodes.find((n) => n.id === clip.roots[0])?.text.trim()
    const what = clip.roots.length === 1 && name ? `“${name.length > 40 ? `${name.slice(0, 40)}…` : name}”` : plural(clip.roots.length, 'item')
    const made = store().edit(`Pasted ${what}`, (doc) => {
      const out = pasteClip({ ...doc, id: map.id }, clip, to, homelessTasks(clip, store().maps, (id) => useTodoStore.getState().todos.some((t) => t.id === id)))
      ids = out.ids
      notice = out.notice
      return ids.length > 0 ? out.doc : doc
    })
    if (notice) useUndoStore.getState().notify(notice)
    if (!made) return true
    setEditing(null)
    setSelectedLine(null)
    setSelection(new Set(clip.items ? [] : ids))
    setPicks(clip.items && ids.length > 1 ? { ids, anchor: ids[0] ?? '', head: ids.at(-1) ?? '' } : null)
    if (clip.items && into === null) setUnsortedFolded(false)
    rootRef.current?.focus({ preventScroll: true })
    requestAnimationFrame(() => { if (ids[0]) intoView(ids[0]) })
    return true
  }
  useCanvasClipboard(rootRef, { copy: copySelected, cut: () => { const pk = latest.current.picks; if (pk) removePicks(pk, true); else removeSelection(true) }, paste: pasteCopied, picking: () => latest.current.picks !== null })

  /**
   * Words begun with no field holding the caret (`typeOnCanvas`), kept where
   * they are meant: with one box selected, a new last item in it (a table's
   * new last row); with one note, after its own words; else in Unsorted.
   */
  const typeWords = (text: string) => {
    const { selection: sel, line, picks: pk } = latest.current
    const [id] = [...sel]
    const only = sel.size === 1 && line === null && !pk && id !== undefined ? nodeOf(id) : undefined
    const into = only?.role === 'part' ? 'box' : only?.role === 'item' && only.taskId === undefined ? 'note' : null
    if (!only || into === null) {
      startUnsorted(text)
      return
    }
    prepareCapture()
    if (into === 'box') {
      run('Added item', (doc) => {
        const out = addNode(setNodeFolded(doc, only.id, false), { parentId: only.id, role: 'item', text: oneLine(text) })
        return out.id === null ? { doc } : { doc: out.doc, focus: { id: out.id, caret: text.length } }
      })
      return
    }
    const words = only.text.trim() === '' ? text : `${only.text.trimEnd()} ${text}`
    run('Edited item', (doc) => ({ doc: setNodeText(doc, only.id, oneLine(words)), focus: { id: only.id, caret: words.length } }))
  }

  /** The top-level node node `id` sits in (itself at the top level). */
  const topOf = useCallback((id: string): MapNode | undefined => {
    const seen = new Set<string>()
    let n = nodeOf(id)
    while (n && n.parentId !== null && !seen.has(n.id)) {
      seen.add(n.id)
      n = nodeOf(n.parentId)
    }
    return n
  }, [nodeOf])

  /** The lines drawn for node `id`'s neighborhood, in order: its top-level node's (title and every unfolded line), or Unsorted's. */
  const linesAround = useCallback((id: string): string[] => {
    const doc = docNow()
    const t = topOf(id)
    if (!t) return []
    if (t.at === undefined) return outlineRows(doc).unsorted.map((r) => r.node.id)
    const out: string[] = []
    const walk = (n: MapNode, seen: Set<string>) => {
      if (seen.has(n.id)) return
      seen.add(n.id)
      out.push(n.id)
      if (n.folded) return
      for (const c of childrenOf(doc, n.id)) walk(c, seen)
    }
    walk(t, new Set())
    return out
  }, [docNow, topOf])

  const openNotesFor = (id: string) => {
    const anchor = worldRef.current?.querySelector<HTMLElement>(`[${NODE_ATTR}="${quote(id)}"]`)
      ?? unsortedRef.current?.querySelector<HTMLElement>(`[${NODE_ATTR}="${quote(id)}"]`)
    if (anchor) setNotesFor({ id, anchor, ref: { current: anchor } })
  }

  /**
   * Dates… for node `id`: the popover under its line (a part's: under its
   * title). `back`: where the focus goes when it closes (a bar's button, the
   * item's words); else the page, so the canvas's keys answer at once.
   */
  const openDatesFor = (id: string, back?: HTMLElement | { item: string }) => {
    const el = worldRef.current?.querySelector<HTMLElement>(`[${NODE_ATTR}="${quote(id)}"]`)
      ?? unsortedRef.current?.querySelector<HTMLElement>(`[${NODE_ATTR}="${quote(id)}"]`)
    const anchor = el?.hasAttribute(BOX_ATTR) ? (el.querySelector<HTMLElement>(':scope > header') ?? el) : el
    if (anchor) setDatesFor({ id, anchor, ...(back ? { back } : {}) })
  }

  /** Dates… closed: the focus where it was opened from, else the page. */
  const closeDates = () => {
    const back = datesFor?.back
    setDatesFor(null)
    if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true })
    else if (back && !(back instanceof HTMLElement)) edit(back.item)
    else rootRef.current?.focus({ preventScroll: true })
  }
  const openDatesRef = useRef(openDatesFor)
  useLayoutEffect(() => { openDatesRef.current = openDatesFor })
  // Stable for the menus built in render: each call goes to this render's handler.
  const [openDates] = useState(() => (id: string, back?: HTMLElement | { item: string }) => openDatesRef.current(id, back))
  const openNotesRef = useRef(openNotesFor)
  useLayoutEffect(() => { openNotesRef.current = openNotesFor })

  // ── The keys of a field ────────────────────────────────────────────────

  /**
   * Leaves node `id`'s words, the focus on the page: its thing stays
   * selected (a part, note or timeline on the canvas; an item in a part:
   * that part), so a second Esc lets go; an armed tool goes back to Select.
   */
  const leaveWords = (id: string) => {
    setEditing(null)
    setPicks(null)
    setItemBarHold(null)
    setTool('select')
    const t = topOf(id)
    setSelection(t && t.at !== undefined ? new Set([t.id]) : new Set())
    rootRef.current?.focus({ preventScroll: true })
  }


  const pickHandlers = useRef<{
    openType: (b: HTMLButtonElement) => void
    openDates: (b?: HTMLButtonElement) => void
    remove: () => void
    group: () => void
    focus: (id: string) => void
    depth: (node: MapNode, out: boolean, caret: number) => void
    looseNote: (node: MapNode) => void
  } | null>(null)
  // Stable for the bar and menus built in render: each call goes to this render's handler.
  const [pickApi] = useState(() => ({
    group: () => pickHandlers.current?.group(),
    focus: (id: string) => pickHandlers.current?.focus(id),
    depth: (node: MapNode, out: boolean) => pickHandlers.current?.depth(node, out, node.text.length),
    openType: (b: HTMLButtonElement) => pickHandlers.current?.openType(b),
    openDates: (b?: HTMLButtonElement) => pickHandlers.current?.openDates(b),
    remove: () => pickHandlers.current?.remove(),
    looseNote: (node: MapNode) => pickHandlers.current?.looseNote(node),
    openMenu: (b: HTMLButtonElement) => {
      const r = b.getBoundingClientRect()
      setMenu({ kind: 'items', x: r.left, y: r.bottom + 4 })
    },
  }))
  // ── A selection of items ───────────────────────────────────────────────

  /** Selects items `next` (null: none), letting go of the things on the canvas and of a line; the caret into `head`. */
  const pickItems = (next: ItemPicks | null, head?: string, caret: CanvasEditing['caret'] = 'end') => {
    setPicks(next)
    if (next) {
      setSelection(new Set())
      setSelectedLine(null)
    }
    if (head !== undefined) edit(head, caret)
  }

  /** Removes the selected items: one step, with the undo bar; the caret to the line above the first of them, else below. */
  const removePicks = (pk: ItemPicks, cut = false) => {
    const doc = docNow()
    const roots = itemRoots(doc, pk.ids)
    const container = itemContainer(doc, pk.head)
    const rows = container === null ? [] : containerRows(doc, container)
    const after = removeItems(doc, roots)
    const left = new Set(after.nodes.map((n) => n.id))
    const first = rows.findIndex((r) => !left.has(r))
    const keep = [...rows.slice(0, Math.max(0, first)).reverse(), ...rows.slice(first + 1)].find((r) => left.has(r))
    const only = roots.length === 1 ? roots[0] : undefined
    if (cut) store().cutNodes(roots)
    else if (only !== undefined) store().removeNode(only)
    else store().edit(`Removed ${plural(roots.length, 'item')}`, (d) => removeItems(d, roots))
    setPicks(null)
    if (keep !== undefined) edit(keep)
    else leaveWords(pk.head)
  }

  /**
   * Shift+Tab on the selected items: out of their parents, together. Those
   * that come out of a box or note onto the canvas itself become notes (a
   * box holding items stays a box) stacked beside the box, or under the
   * note, and are then the things selected.
   */
  const outdentPicks = (pk: ItemPicks) => {
    const doc = docNow()
    const container = itemContainer(doc, pk.head)
    const owner = container === null ? undefined : doc.nodes.find((n) => n.id === container && n.at !== undefined)
    const outs: { ids: string[] } = { ids: [] }
    store().edit(`Moved ${plural(itemRoots(doc, pk.ids).length, 'item')} out`, (d) => {
      const { doc: moved, out } = outdentItems(d, pk.ids)
      const fromOwner = owner ? out.filter((id) => d.nodes.find((n) => n.id === id)?.parentId === owner.id) : []
      outs.ids = fromOwner
      return fromOwner.reduce<MapDoc>((next, id) => (owner?.role === 'item' || !next.nodes.some((n) => n.parentId === id) ? setNodeRole(next, id, 'item') : next), moved)
    }, { quiet: true })
    if (owner?.at && outs.ids.length > 0) {
      const box = rects.current?.get(owner.id)
      restack.current = {
        ids: outs.ids,
        at: owner.role === 'item'
          ? { x: owner.at.x, y: Math.round(owner.at.y + (box?.h ?? NEW_NODE_HEIGHT) + NOTE_STEP) }
          : { x: owner.at.x + (box?.w ?? 360) + CANVAS_GAP, y: owner.at.y },
      }
    }
    if (outs.ids.length === itemRoots(doc, pk.ids).length && outs.ids.length > 0) {
      // All of them out on the canvas: they are the things selected.
      setPicks(null)
      setEditing(null)
      setSelection(new Set(outs.ids))
      rootRef.current?.focus({ preventScroll: true })
      return
    }
    edit(pk.head)
  }

  /**
   * A key in the words of item `id` (caret at `caret`) that is the
   * selection of items': whether it took the key. Esc lets go of the
   * selection; Delete / Backspace removes it; Tab / Shift+Tab indent and
   * outdent it; Alt+Shift+↑ / ↓ move it; Shift+↑ / ↓ extend it; Ctrl+A
   * selects the container's items (the words first, then all of them, then
   * every thing on the canvas); Shift+F10 opens its menu. A character, Enter
   * or a plain arrow lets go of it and does what it does.
   */
  const picksKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>, id: string, caret: number): boolean => {
    const doc = docNow()
    const pk = latest.current.picks
    const take = (fn: () => void) => {
      e.preventDefault()
      e.stopPropagation()
      fn()
      return true
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && shiftOnly(e) && itemContainer(doc, id) !== null) {
      return take(() => {
        const out = pickExtend(doc, pk, id, e.key === 'ArrowUp' ? -1 : 1)
        if (out) pickItems(out.picks, out.head)
      })
    }
    if (e.key.toLowerCase() === 'a' && mod(e)) {
      const container = itemContainer(doc, id)
      if (container === null) return false
      const rows = containerRows(doc, container)
      const field = e.currentTarget
      const allWords = field.value === '' || (field.selectionStart === 0 && field.selectionEnd === field.value.length)
      if (!pk && !allWords) return false
      return take(() => {
        if (rows.length < 2 || (pk && rows.every((row) => pk.ids.includes(row)))) {
          // Every item already: every box, note and timeline on the canvas.
          setPicks(null)
          setEditing(null)
          setSelectedLine(null)
          setSelection(new Set(canvasTops(doc).map((n) => n.id)))
          rootRef.current?.focus({ preventScroll: true })
          return
        }
        pickItems({ ids: rows, anchor: rows[0] ?? id, head: id }, id, caret)
      })
    }
    if (!pk) return false
    if (mod(e) && e.key.toLowerCase() === 'g') return take(() => pickApi.group())
    if (e.key === 'Escape' && plain(e)) return take(() => setPicks(null))
    if ((e.key === 'Delete' || e.key === 'Backspace') && plain(e)) return take(() => removePicks(pk))
    if (e.key === 'Tab' && (plain(e) || shiftOnly(e))) {
      return take(() => {
        if (e.shiftKey) outdentPicks(pk)
        else {
          store().edit(`Moved ${plural(itemRoots(doc, pk.ids).length, 'item')} in`, (d) => indentItems(d, pk.ids), { quiet: true })
          edit(pk.head, caret)
        }
      })
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
      return take(() => {
        store().edit(`Moved ${plural(itemRoots(doc, pk.ids).length, 'item')}`, (d) => moveItemsAmong(d, pk.ids, e.key === 'ArrowUp' ? -1 : 1), { quiet: true })
        edit(pk.head, caret)
      })
    }
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      return take(() => {
        const r = rectOf(e.currentTarget)
        setMenu({ kind: 'items', x: r.left, y: r.bottom + 4 })
      })
    }
    // Anything else typed in the words (a character, Enter, a plain arrow) lets go of the selection and does what it does.
    if (!['Shift', 'Control', 'Alt', 'Meta', 'F10'].includes(e.key) && !(mod(e) || mod(e, true))) setPicks(null)
    return false
  }

  /** Tab and the item's menu share the same placement and undo step. */
  const changeDepth = (node: MapNode, out: boolean, caret: number) => {
    const { id } = node
    const doc = docNow()
    if (node.parentId === null && node.at !== undefined) {
      if (!out && node.role === 'item' && noteUnderPrevious(doc, id) !== doc) {
        run(`Moved ${quoted(node.text)} in`, (d) => ({ doc: noteUnderPrevious(d, id), focus: { id, caret } }))
      }
      return
    }
    if (!out && node.parentId === null && outlineTop(doc).unsorted[0]?.id === id) return
    const parent = node.parentId === null ? undefined : nodeOf(node.parentId)
    const parentTop = parent?.parentId === null && parent.at !== undefined ? parent : undefined
    run(`Moved ${quoted(node.text)} ${out ? 'out' : 'in'}`, (d) => {
      if (!out) return { doc: indentNode(d, id), focus: { id, caret } }
      let next = outdentNode(d, id)
      const moved = next.nodes.find((n) => n.id === id)
      if (parentTop && moved && moved.parentId === null && moved.at) {
        const box = rects.current?.get(parentTop.id)
        const at = parentTop.at ?? { x: 0, y: 0 }
        if (parentTop.role === 'item') {
          // Out of a note: a note again, under it (what Tab in a note undoes).
          next = setPlaces(next, new Map([[id, { x: at.x, y: Math.round(at.y + (box?.h ?? NEW_NODE_HEIGHT) + NOTE_STEP) }]]))
          next = setNodeRole(next, id, 'item')
        } else {
          // Out of a part on the canvas: beside the part's box, a note when it holds nothing.
          next = setPlaces(next, new Map([[id, { x: at.x + (box?.w ?? 360) + CANVAS_GAP, y: at.y }]]))
          if (!next.nodes.some((n) => n.parentId === id)) next = setNodeRole(next, id, 'item')
        }
      }
      return { doc: next, focus: { id, caret } }
    })
  }

  const handlers = useRef<CanvasApi | null>(null)
  const onFieldKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>, node: MapNode) => {
    if (e.nativeEvent.isComposing) return
    const field = e.currentTarget
    const caret = field.selectionStart
    const end = field.selectionEnd
    const id = node.id
    const doc = docNow()
    const isTop = node.parentId === null
    const isNote = isTop && node.at !== undefined && node.role === 'item'
    const isTopPart = isTop && node.at !== undefined && node.role === 'part'
    const handle = (fn: () => void) => {
      e.preventDefault()
      e.stopPropagation()
      fn()
    }
    // Enter's new item: made blank with the caret in it, it is fresh, so left untouched it is taken back as a blank
    // box or note is. (A blank line made above, the caret staying here, is kept.)
    const addItem = (fn: (d: MapDoc) => OutlineEdit) => {
      const made = run('Added item', fn)
      if (made !== null && made !== id && nodeOf(made)?.text === '') fresh.current = made
    }
    if (picksKey(e, id, caret)) return
    if (e.key === 'Escape' && plain(e)) {
      // Esc leaves the words, its thing selected (an item in a part: that part); a second Esc lets go. It
      // lets go of an armed tool too.
      return handle(() => leaveWords(id))
    }
    // Alt+F10: into the bar of the item being typed in (the editors' key for a toolbar; Tab is the outline's here).
    if (e.key === 'F10' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      const button = viewportRef.current?.querySelector<HTMLButtonElement>(`[${ITEM_BAR_ATTR}]:not([hidden]) button[tabindex="0"]`)
      if (button) return handle(() => button.focus())
    }
    if (isMapObjectRole(node.role)) {
      // An object's name: Enter leaves it; Ctrl+↑ ↓ collapse and expand it; its menu; nothing else of the outline's.
      if (e.key === 'Enter' || e.key === 'Tab') {
        return handle(() => {
          if (e.key === 'Enter' && e.shiftKey) return
          leaveWords(id)
        })
      }
      if (e.key === 'ArrowUp' && mod(e)) return handle(() => store().setNodeFolded(id, true))
      if (e.key === 'ArrowDown' && mod(e)) return handle(() => store().setNodeFolded(id, false))
      if (e.key === 'Backspace' && mod(e, true)) return handle(() => { store().removeNode(id) })
      if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        return handle(() => {
          const r = rectOf(field)
          setMenu({ kind: 'item', id, x: r.left, y: r.bottom + 4, byKey: true })
        })
      }
      return
    }
    // A table row whose next row is blank (as a new table's are): Enter at its end goes down into that row, as a
    // spreadsheet's does, in place of making a row above it (a row with rows drawn under it still makes its first).
    const below = gridOwnerOf(doc, id) !== null && node.parentId !== null && (node.folded || childrenOf(doc, id).length === 0)
      ? childrenOf(doc, node.parentId)[childrenOf(doc, node.parentId).findIndex((n) => n.id === id) + 1]
      : undefined
    const blankBelow = below && below.role === 'item' && emptyLeaf(doc, below) ? below : undefined
    const task = taskByNodeRef.current.get(id)
    if (task) {
      // A task's words are its title, typed in place: F2 / Ctrl+Enter open the task; Enter adds a line below,
      // never splitting the title; Backspace at its start joins nothing.
      if (taskItemKey(e, task)) return handle(() => {})
      if (e.key === 'Backspace' && plain(e) && caret === 0 && end === 0) return handle(() => {})
      // (A task note that holds items too: the line goes under it, as under any note with items.)
      if (e.key === 'Enter' && plain(e) && (!isNote || childrenOf(doc, id).length > 0)) {
        if (blankBelow) return handle(() => edit(blankBelow.id, 'end'))
        const len = node.text.length
        return handle(() => addItem((d) => enterAt(d, id, len, len)))
      }
    }
    if (e.key === 'Enter' && plain(e)) {
      if (node.role === 'part') {
        if (node.form === 'comparison') return handle(() => handlers.current?.addOption(id))
        // A table's name with a blank first row under it (a new table's): the caret goes to that row.
        const first = node.form === 'grid' && !node.folded ? childrenOf(doc, id)[0] : undefined
        if (first && first.role === 'item' && emptyLeaf(doc, first)) return handle(() => edit(first.id, 'end'))
        // A part's title: its first item.
        return handle(() => addItem((d) => {
          const out = addNode(d, { parentId: id, index: 0, role: 'item' })
          return out.id ? { doc: setNodeFolded(out.doc, id, false), focus: { id: out.id, caret: 0 } } : { doc: d }
        }))
      }
      if (isNote && childrenOf(doc, id).length === 0) {
        // A note: a note under it, with the words after the caret (made blank and left so, it is taken back).
        return handle(() => {
          const at = node.at ?? { x: 0, y: 0 }
          const { h } = sizeOf(id)
          const made = run('Added note', (d) => {
            const head = task ? node.text : node.text.slice(0, caret)
            const tail = task ? '' : node.text.slice(end)
            const base = setNodeText(d, id, head)
            const out = addNode(base, { parentId: null, role: 'item', text: tail, at: { x: at.x, y: Math.round(at.y + h + NOTE_STEP) } })
            return out.id ? { doc: out.doc, focus: { id: out.id, caret: 0 } } : { doc: d }
          })
          if (made !== null && nodeOf(made)?.text === '') fresh.current = made
        })
      }
      if (blankBelow && caret === node.text.length && end === caret) return handle(() => edit(blankBelow.id, 'end'))
      return handle(() => addItem((d) => enterAt(d, id, caret, end)))
    }
    if (e.key === 'Enter' && shiftOnly(e)) return handle(() => openNotesRef.current(id))
    // In a grid Tab moves across the row's cells (the Item cell is the first: Shift+Tab stays): the row's next cell, a
    // heading row's first cell under an added column, if the grid has one.
    if (e.key === 'Tab' && (plain(e) || shiftOnly(e)) && gridOwnerOf(doc, id) !== null) {
      return handle(() => { if (!e.shiftKey) focusGridCell(worldRef.current, id, null) })
    }
    if (e.key === 'Tab' && (plain(e) || shiftOnly(e))) return handle(() => changeDepth(node, e.shiftKey, caret))
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const delta = e.key === 'ArrowUp' ? -1 : 1
      return handle(() => run(`Moved ${quoted(node.text)}`, (d) => ({ doc: moveAmongSiblings(d, id, delta), focus: { id, caret } })))
    }
    if (e.key === 'ArrowUp' && mod(e)) {
      return handle(() => {
        if (childrenOf(doc, id).length > 0 && !node.folded) store().setNodeFolded(id, true)
        else if (node.parentId !== null) {
          store().setNodeFolded(node.parentId, true)
          edit(node.parentId)
        }
      })
    }
    if (e.key === 'ArrowDown' && mod(e)) return handle(() => { if (node.folded) store().setNodeFolded(id, false) })
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && plain(e)) {
      const lines = linesAround(id)
      const i = lines.indexOf(id)
      const to = lines[i + (e.key === 'ArrowUp' ? -1 : 1)]
      if (to === undefined) return
      return handle(() => edit(to, caret))
    }
    if (e.key === 'Backspace' && mod(e, true)) return handle(() => { store().removeNode(id) })
    if (e.key === 'Backspace' && plain(e) && caret === 0 && end === 0) {
      if (childrenOf(doc, id).length > 0) return
      if (isNote || isTopPart || (isTop && node.text === '')) {
        if (node.text !== '') return
        if (!emptyLeaf(doc, node)) return handle(() => useUndoStore.getState().notify('This item still has details or connections. Use Remove to delete it.'))
        return handle(() => {
          fresh.current = null
          run('Removed a blank item', (d) => ({ doc: removeNode(d, id) }))
          setEditing(null)
          rootRef.current?.focus({ preventScroll: true })
        })
      }
      const lines = linesAround(id)
      const previousId = lines[lines.indexOf(id) - 1] ?? null
      if (previousId === null) return
      // Words don't join into a task's title (a blank line still goes).
      if (node.text !== '' && taskByNodeRef.current.has(previousId)) return handle(() => {})
      return handle(() => run(node.text === '' ? 'Removed a blank item' : 'Joined two items', (d) => backspaceAtStart(d, id, previousId)))
    }
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      return handle(() => {
        const r = rectOf(field)
        setMenu({ kind: 'item', id, x: r.left, y: r.bottom + 4, byKey: true })
      })
    }
  }

  // ── Lines ──────────────────────────────────────────────────────────────

  /** Connect to… / Arrow to… from node `from`: by pointing, or (the menu opened by keyboard) by name. */
  const startLink = (from: string, arrow: boolean, byKey: boolean) => {
    if (!byKey) {
      setLinking({ from, arrow, pointing: true })
      return
    }
    const anchor = worldRef.current?.querySelector<HTMLElement>(`[${NODE_ATTR}="${quote(from)}"]`)
      ?? unsortedRef.current?.querySelector<HTMLElement>(`[${NODE_ATTR}="${quote(from)}"]`)
    if (anchor) setPickerFor({ from, arrow, anchor })
  }

  /** Why a line from `from` to `to` was refused, said in the undo bar (nothing for a node to itself). */
  const sayRefused = (refused: Exclude<LinkCheck, 'ok'>, from: string, to: string) => {
    const name = (id: string) => quoted(nodeOf(id)?.text ?? '')
    const notify = useUndoStore.getState().notify
    if (refused === 'linked') notify(`${name(from)} and ${name(to)} are already connected.`)
    else if (refused === 'inside') notify('A line can’t join a box to what is inside it.')
    else if (refused !== 'self' && refused !== 'missing') notify(`A line can’t end on a ${refused}.`)
  }

  /** Makes the line (one step) and leaves it selected, its bar at hand; says why when there is none. */
  const makeLink = (from: string, to: string, arrow: boolean, sides: { fromSide?: MapLinkSide; toSide?: MapLinkSide } = {}) => {
    if (from === to) return
    const out = store().linkItems({ from, to, arrow, ...sides })
    if ('id' in out) {
      setSelection(new Set())
      setSelectedLine(out.id)
      rootRef.current?.focus({ preventScroll: true })
      return
    }
    sayRefused(out.refused, from, to)
  }

  /**
   * The label of line `id`, in its popover at `spot` (canvas units: where a
   * double-click was), else at the line's label (or its middle): found as
   * drawn, so a line just made has one.
   */
  const editLabel = (id: string, spot?: MapPoint) => {
    const world = worldRef.current
    setLabelSpot(spot ?? null)
    setLabelFor({
      id,
      find: () => (spot ? world?.querySelector<HTMLElement>('[data-map-link-spot]') : null)
        ?? world?.querySelector<HTMLElement>(`[${LINK_LABEL_ATTR}="${quote(id)}"]:not([hidden])`)
        ?? world?.querySelector<HTMLElement>(`[data-map-link-mid="${quote(id)}"]`)
        ?? null,
    })
  }

  /** Line `id`'s color picker: under the bar's Color button (the line selected), else at its label or middle. */
  const openColor = (id: string) => {
    const world = worldRef.current
    setSelection(new Set())
    setSelectedLine(id)
    setColorFor({
      id,
      find: () => viewportRef.current?.querySelector<HTMLElement>(`[${LINE_BAR_ATTR}]:not([hidden]) [data-action="color"]`)
        ?? world?.querySelector<HTMLElement>(`[${LINK_LABEL_ATTR}="${quote(id)}"]:not([hidden])`)
        ?? world?.querySelector<HTMLElement>(`[data-map-link-mid="${quote(id)}"]`)
        ?? null,
    })
  }

  /** Removes line `id` (one step, the undo bar), the focus back on the page. */
  const removeLine = (id: string) => {
    store().removeLink(id)
    setSelectedLine(null)
    rootRef.current?.focus({ preventScroll: true })
  }

  /** Where that press began (client pixels) and the node it sat on (under the handle), if any. */
  const lineStart = useRef<{ x: number; y: number; under: string | null } | null>(null)

  /**
   * Lets go of a line made by dragging from a handle, or of a selected line's
   * end being moved, at a client point: only after a real drag (the canvas's
   * 4 px), and a new line never onto the node the press sat on.
   */
  const letGoLine = (pick: CanvasPicking & { arrow: boolean }, clientX: number, clientY: number, shift: boolean) => {
    const start = lineStart.current
    lineStart.current = null
    if (start && Math.hypot(clientX - start.x, clientY - start.y) < DRAG_START) return
    const target = viewportRef.current ? dropTargetAt(viewportRef.current, clientX, clientY) : null
    if (!target) return
    if (!pick.reattach && start?.under != null && target.node === start.under && target.side === null) return
    if (pick.reattach) {
      const { id, end } = pick.reattach
      const out = store().moveLinkEnd(id, end, target.node, target.side)
      if (typeof out === 'object') sayRefused(out.refused, pick.from, target.node)
      return
    }
    makeLink(pick.from, target.node, shift || pick.arrow, { fromSide: pick.fromSide, toSide: target.side ?? undefined })
  }

  const lineHandlers = useRef<{ start: typeof startLink; editLabel: typeof editLabel; letGo: typeof letGoLine; openColor: typeof openColor } | null>(null)
  useLayoutEffect(() => { lineHandlers.current = { start: startLink, editLabel, letGo: letGoLine, openColor } })
  // Stable for the menus built in render: each call goes to this render's handler.
  const [lineApi] = useState(() => ({
    start: (from: string, arrow: boolean, byKey: boolean) => lineHandlers.current?.start(from, arrow, byKey),
    editLabel: (id: string) => lineHandlers.current?.editLabel(id),
    openColor: (id: string) => lineHandlers.current?.openColor(id),
  }))
  /** What line `linkId`'s menu opens beside it. */
  const lineActions = (linkId: string): LinkMenuActions => ({
    editLabel: () => lineApi.editLabel(linkId),
    openColor: () => lineApi.openColor(linkId),
  })

  /** A line being drawn by dragging from a node's handle (or a selected line's end being moved): let go on a node, it is made. */
  const dragLine = useRef(false)
  const startLineDrag = useCallback((from: string, side: MapLinkSide, at: MapPoint) => {
    dragLine.current = true
    lineStart.current = { ...at, under: viewportRef.current ? nodeUnder(viewportRef.current, at.x, at.y) : null }
    setMenu(null)
    setSelectedLine(null)
    setLinking({ from, arrow: false, fromSide: side })
  }, [])
  const startReattach = useCallback((id: string, end: 'from' | 'to', at: MapPoint) => {
    const link = docNow().links.find((l) => l.id === id)
    if (!link) return
    dragLine.current = true
    lineStart.current = { ...at, under: null }
    setMenu(null)
    const other = end === 'from' ? link.to : link.from
    const otherSide = end === 'from' ? link.toSide : link.fromSide
    setLinking({ from: other, arrow: false, ...(otherSide ? { fromSide: otherSide } : {}), reattach: { id, end } })
  }, [docNow])

  // Esc lets go of a line being made by pointing or dragging.
  useEffect(() => {
    if (!linking) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      dragLine.current = false
      lineStart.current = null
      setLinking(null)
    }
    // Let go of a dragged line: on a node (on a handle: kept to that side), the line is made as Connect to… makes it
    // (Shift: an arrow), or the moved end goes there; anywhere else, nothing.
    const onUp = (e: PointerEvent) => {
      if (!dragLine.current || e.button !== 0) return
      dragLine.current = false
      setLinking(null)
      lineHandlers.current?.letGo(linking, e.clientX, e.clientY, e.shiftKey)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerup', onUp)
    }
  }, [linking])

  const onFieldText = (id: string, text: string) => {
    if (fresh.current === id && text !== '') fresh.current = null
    // Characters being typed hide the item's bar until typing pauses (or the pointer moves).
    setTypingRest(false)
    window.clearTimeout(typingTimer.current)
    typingTimer.current = window.setTimeout(() => setTypingRest(true), TYPING_PAUSE)
    // A task item's words are its task's title, saved as the field is left (`Words`); the map holds a copy.
    if (taskByNodeRef.current.has(id)) return
    store().edit('Edited item', (doc) => setNodeText(doc, id, text), { mergeKey: `maps:text:${mapId}:${id}`, quiet: true })
  }

  /** Withdraws an untouched freshly-created blank node when focus leaves it (and its grid row, if any). */
  const clearFreshIfOutside = (target: EventTarget | null) => {
    const id = fresh.current
    if (!id) return
    if (target instanceof Element) {
      if (target.closest(`tr[${GRID_ROW_ATTR}="${quote(id)}"]`) || target.closest(`[${FIELD_ATTR}="${quote(id)}"]`)) return
      // Its own bar (Type, Dates…, Connect to…) acts on it: the node stays fresh until that changes it.
      if (target.closest(`[role="menu"], [role="dialog"], [data-anchored-picker], [${ITEM_BAR_ATTR}]`)) return
    }
    fresh.current = null
    const n = nodeOf(id)
    if (n && emptyLeaf(docNow(), n === blankOption.current ? { ...n, kindId: undefined } : n)) store().withdrawLastStep(id)
    blankOption.current = undefined
  }

  const onFieldBlur = (id: string, to: EventTarget | null) => {
    // Another window or app took the focus: the field still has it here, so it is not left (nor is a blank new line).
    if (to === null && !document.hasFocus()) return
    setEditing((cur) => (cur?.id === id ? null : cur))
    // Into the item's own bar (Alt+F10): the bar stays while the focus is in it.
    setItemBarHold(to instanceof Element && to.closest(`[${ITEM_BAR_ATTR}]`) ? id : null)
    const left = nodeOf(id)
    // An object left without a name keeps its own, in the same step as its typing.
    if (left && isMapObjectRole(left.role) && left.text.trim() === '') {
      const name = MAP_OBJECT_NAMES[left.role]
      store().edit('Edited item', (doc) => setNodeText(doc, id, name), { mergeKey: `maps:text:${mapId}:${id}`, quiet: true })
    }
    if (fresh.current !== id) return
    clearFreshIfOutside(to)
  }

  const toggleFold = (node: MapNode) => store().setNodeFolded(node.id, !node.folded)

  // ── Snapping ───────────────────────────────────────────────────────────

  /** Top-level thing `id`'s box as last measured (canvas units). */
  const boxOf = (id: string): SnapBox | null => {
    const r = rects.current?.get(id)
    if (r) return { x: r.x, y: r.y, w: r.w, h: r.h }
    const at = nodeOf(id)?.at
    return at ? { ...at, ...sizeOf(id) } : null
  }

  /** The boxes of the top-level things in view but `moving` (canvas units): what a drag snaps to. */
  const othersInView = (moving: ReadonlySet<string>): SnapBox[] => {
    const r = viewportRef.current?.getBoundingClientRect()
    if (!r) return []
    const v = latest.current.view
    const lo = toCanvas(v, { x: 0, y: 0 })
    const hi = toCanvas(v, { x: r.width, y: r.height })
    return [...(rects.current?.values() ?? [])]
      .filter((b) => !moving.has(b.id) && b.x < hi.x && b.x + b.w > lo.x && b.y < hi.y && b.y + b.h > lo.y)
      .map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h }))
  }

  /** What a width grip of `id` snaps against: its box at the start and the things in view. */
  const snapFrame = (moving: ReadonlySet<string>, id: string): { x: number; y: number; h: number; others: SnapBox[] } | null => {
    const b = boxOf(id)
    return b ? { x: b.x, y: b.y, h: b.h, others: othersInView(moving) } : null
  }

  // ── Width ──────────────────────────────────────────────────────────────

  /**
   * A press on the width handle of placed part or note `id`: its width
   * follows the pointer, held between the limits, set straight on the page
   * (its height follows its content, the lines following), until it is let
   * go — one step, the push after it as after a drag — or Esc puts it back.
   */
  function startResize(id: string, e: ReactPointerEvent<HTMLElement>) {
    if (!mainPress(e)) return
    e.preventDefault()
    e.stopPropagation()
    const el = e.currentTarget.parentElement
    if (!el) return
    setMenu(null)
    resize.current = {
      id,
      pointerId: e.pointerId,
      el,
      startX: canvasPoint(e.clientX, e.clientY).x,
      startW: el.offsetWidth,
      width: el.style.width,
      maxWidth: el.style.maxWidth,
      w: el.offsetWidth,
      moved: false,
      snap: snapFrame(new Set([id]), id),
    }
    setResizing(id)
  }

  /** Ends a resize: the element's own width back (the store's, once written, is drawn in its place). */
  const endResize = () => {
    const r = resize.current
    if (!r) return
    r.el.style.width = r.width
    r.el.style.maxWidth = r.maxWidth
    resize.current = null
    setResizing(null)
    setResizeGuides(NO_GUIDES)
  }

  /** Pan to a new option, box, or canvas object if it would be outside the visible area. */
  const intoView = (id: string) => {
    const el = worldRef.current?.querySelector<HTMLElement>(`[${NODE_ATTR}="${quote(id)}"], [${OBJECT_ATTR}="${quote(id)}"]`)
    const vp = viewportRef.current
    if (!el || !vp) return
    const v = rectOf(vp)
    const r = rectOf(el)
    const room = v.width - stripRoom()
    if (r.left >= v.left && r.right <= v.left + room && r.top >= v.top && r.bottom <= v.bottom - TOOLS_ROOM) return
    const dx = v.left + room / 2 - (r.left + r.width / 2)
    const dy = r.height > v.height - TOOLS_ROOM ? v.top + 16 - r.top : v.top + (v.height - TOOLS_ROOM) / 2 - (r.top + r.height / 2)
    setView((cur) => ({ ...cur, x: Math.round(cur.x + dx), y: Math.round(cur.y + dy) }))
  }

  /** Nearby free space to the right of `sourceId`'s top-level box (fallback: center of view). */
  const placeBeside = (sourceId: string, w: number, h: number): MapPoint => {
    const topNode = topOf(sourceId)
    const src = boxOf(sourceId) ?? (topNode ? boxOf(topNode.id) : null)
    if (!src) return freePlaceInView(w, h)
    return clearSpot({ x: src.x + src.w + CANVAS_GAP * 2, y: src.y }, w, h)
  }

  /** Creates a linked chart bound directly to `tableId`, placed beside it, selected and ready to rename. */
  const createChartFromTable = (tableId: string) => {
    const doc = docNow()
    const table = doc.nodes.find((n) => n.id === tableId && n.role === 'part' && n.form === 'grid')
    if (!table) return
    const values = gridValues(kids, table)
    const cols = axisColumns(table, values)
    const size = cols.length >= 2 ? NEW_CHART_SIZE : NEW_CHART_EMPTY_SIZE
    const tableName = table.text.trim()
    const name = tableName ? `${tableName} chart` : undefined
    const id = store().addChart(placeBeside(tableId, size.w, size.h), { name, reads: tableId })
    if (!id) return
    setSelection(new Set([id]))
    setSelectedLine(null)
    setPicks(null)
    edit(id, 'all')
    requestAnimationFrame(() => intoView(id))
    const made = docNow().nodes.find((n) => n.id === id)
    if (cols.length === 0) {
      useUndoStore.getState().notify(`Add a column with numbers or options to ${quoted(tableName || 'the table')} to plot a chart.`)
    } else if (made?.chart?.x === undefined || made?.chart?.y === undefined) {
      useUndoStore.getState().notify(`Pick Across and Up columns in the chart to plot ${quoted(tableName || 'the table')}.`)
    }
  }

  /** Makes a table beside chart, board or comparison `objectId`, which reads it, its name selected for typing. */
  const newTableFor = (objectId: string) => {
    const id = store().addTable(placeBeside(objectId, NEW_TABLE_ROOM.w, NEW_TABLE_ROOM.h), objectId)
    if (!id) return
    setSelectedLine(null)
    setPicks(null)
    edit(id, 'all')
    requestAnimationFrame(() => intoView(id))
  }

  /** Creates a linked board bound to box `tableId` (a table by its options `columnId`, or its first; a list by status), placed beside it, selected and ready to rename. */
  const createBoardFromTable = (tableId: string, columnId?: string) => {
    const doc = docNow()
    const table = doc.nodes.find((n) => n.id === tableId && n.role === 'part')
    if (!table) return
    const isList = table.form !== 'grid'
    const optionCols = laneColumns(table)
    const chosen = columnId !== undefined ? optionCols.find((c) => c.id === columnId) : optionCols[0]
    const tableName = table.text.trim()
    const name = columnId !== undefined && chosen ? `${chosen.name} board` : tableName ? `${tableName} board` : undefined
    const probe: MapNode = { id: '', parentId: null, role: 'board', order: 0, text: '', reads: tableId, ...(isList ? { board: { by: 'status', unassigned: true } } : chosen ? { board: { lanes: chosen.id } } : {}) }
    const size = boardRoom(readBoard(doc, kids, probe, boardFacts()))
    const id = store().addBoard(placeBeside(tableId, size.w, size.h), {
      name,
      reads: tableId,
      ...(chosen ? { lanes: chosen.id } : {}),
    })
    if (!id) return
    setSelection(new Set([id]))
    setSelectedLine(null)
    setPicks(null)
    edit(id, 'all')
    requestAnimationFrame(() => intoView(id))
    if (!isList && optionCols.length === 0) {
      useUndoStore.getState().notify(`Add options to a column in ${quoted(tableName || 'the table')} (column menu › Options…) to create lanes.`)
    }
  }

  /**
   * Creates a comparison reading table `tableId`, comparing rows `rows` of it (absent: every row), placed beside it
   * or at the clear spot nearest `at`, and selected. Named `name` (New comparison's question), or `<table> comparison`
   * with its name ready to rename.
   */
  const createCompareFromTable = (tableId: string, rows?: readonly string[], name?: string, at?: MapPoint) => {
    const doc = docNow()
    const table = doc.nodes.find((n) => n.id === tableId && n.role === 'part' && n.form === 'grid')
    if (!table) return
    const probe: MapNode = { id: '', parentId: null, role: 'comparison', order: 0, text: '', reads: tableId, ...(rows ? { compare: { rows: [...rows] } } : {}) }
    const size = compareRoom(readCompare(doc, kids, probe), kids)
    const id = store().addComparison(at ? clearSpot(at, size.w, size.h) : placeBeside(tableId, size.w, size.h), {
      name: name ?? comparisonName(table.text),
      reads: tableId,
      ...(rows ? { rows } : {}),
    })
    if (!id) return
    compareMade(id, name === undefined)
  }

  /** A comparison just made: selected, in view, its name ready to type when `naming`. */
  const compareMade = (id: string, naming: boolean) => {
    setSelection(new Set([id]))
    setSelectedLine(null)
    setPicks(null)
    if (naming) edit(id, 'all')
    else setEditing(null)
    requestAnimationFrame(() => intoView(id))
  }

  /** Box or note `boxId` as a comparison: a table, and a comparison of its rows beside it, one step (`compareBox`). A table: the comparison alone. */
  const createCompareFromBox = (boxId: string) => {
    const doc = docNow()
    const box = doc.nodes.find((n) => n.id === boxId)
    if (!box) return
    if (box.form === 'grid') { createCompareFromTable(boxId); return }
    const options = kids.get(boxId)?.length ?? 0
    const id = store().compareBox(boxId, placeBeside(topOf(boxId)?.id ?? boxId, 26 + options * COMPARE_OPTION_WIDTH, 160), comparisonName(box.text))
    if (id) compareMade(id, true)
  }

  /** Creates a timeline scoped to top-level box `boxId`, placed beside it, selected and ready to rename. */
  const createTimelineFromBox = (boxId: string) => {
    const doc = docNow()
    const box = doc.nodes.find((n) => n.id === boxId && n.role === 'part' && n.parentId === null && n.at !== undefined)
    if (!box) return
    const boxName = box.text.trim()
    const name = boxName ? `${boxName} timeline` : undefined
    const id = store().addTimeline(placeBeside(boxId, NEW_TIMELINE_SIZE.w, NEW_TIMELINE_SIZE.h), {
      name,
      shows: { parts: [boxId], loose: false },
    })
    if (!id) return
    setSelection(new Set([id]))
    setSelectedLine(null)
    setPicks(null)
    edit(id, 'all')
    requestAnimationFrame(() => intoView(id))
    const made = docNow().nodes.find((n) => n.id === id)
    if (made && timelineGroups(docNow(), made, (n) => datesByNode.get(n.id) ?? null).length === 0) {
      useUndoStore.getState().notify(`Add dates to items in ${quoted(boxName || 'the box')} (Dates… or Start/End columns) to show them on this timeline.`)
    }
  }

  const viewCreateHandlers = useRef<{
    chart: typeof createChartFromTable
    board: typeof createBoardFromTable
    compare: typeof createCompareFromTable
    timeline: typeof createTimelineFromBox
    compareBox: typeof createCompareFromBox
    table: typeof newTableFor
  } | null>(null)
  useLayoutEffect(() => {
    viewCreateHandlers.current = {
      chart: createChartFromTable,
      board: createBoardFromTable,
      compare: createCompareFromTable,
      timeline: createTimelineFromBox,
      compareBox: createCompareFromBox,
      table: newTableFor,
    }
  })
  const [viewCreateApi] = useState(() => ({
    chart: (tableId: string) => viewCreateHandlers.current?.chart(tableId),
    board: (tableId: string, columnId?: string) => viewCreateHandlers.current?.board(tableId, columnId),
    compare: (tableId: string, rows?: readonly string[], name?: string, at?: MapPoint) => viewCreateHandlers.current?.compare(tableId, rows, name, at),
    compareBox: (boxId: string) => viewCreateHandlers.current?.compareBox(boxId),
    timeline: (boxId: string) => viewCreateHandlers.current?.timeline(boxId),
    table: (objectId: string) => viewCreateHandlers.current?.table(objectId),
  }))

  /** Duplicates the selected top-level canvas items into nearby free space and selects the copies (one undo step). */
  const duplicateTopSelection = (ids: readonly string[], structureOnly = false) => {
    const doc = docNow()
    const topIds = ids.filter((id) => {
      const n = doc.nodes.find((x) => x.id === id)
      return n !== undefined && n.parentId === null && n.at !== undefined
    })
    if (topIds.length === 0) return
    const boxes = topIds.flatMap((id) => {
      const b = boxOf(id)
      return b ? [{ id, ...b }] : []
    })
    const places = new Map<string, MapPoint>()
    if (boxes.length > 0) {
      const minX = Math.min(...boxes.map((b) => b.x))
      const minY = Math.min(...boxes.map((b) => b.y))
      const maxX = Math.max(...boxes.map((b) => b.x + b.w))
      const maxY = Math.max(...boxes.map((b) => b.y + b.h))
      const groupW = Math.max(120, maxX - minX)
      const groupH = Math.max(48, maxY - minY)
      const spot = clearSpot({ x: maxX + CANVAS_GAP * 2, y: minY }, groupW, groupH)
      const dx = Math.round(spot.x - minX)
      const dy = Math.round(spot.y - minY)
      for (const id of topIds) {
        const at = doc.nodes.find((n) => n.id === id)?.at
        if (at) places.set(id, { x: Math.round(at.x + dx), y: Math.round(at.y + dy) })
      }
    }
    const out = store().duplicateSelection(topIds, { structureOnly, places })
    if (out.notice) {
      useUndoStore.getState().notify(out.notice)
      return
    }
    if (out.ids.length === 0) return
    setEditing(null)
    setPicks(null)
    setSelectedLine(null)
    setSelection(new Set(out.ids))
    rootRef.current?.focus({ preventScroll: true })
    requestAnimationFrame(() => { if (out.ids[0]) intoView(out.ids[0]) })
  }

  /** Requests a tight-framed PNG export (save or copy to clipboard) for the chosen top-level canvas items. */
  const exportSelectionPicture = (ids: readonly string[], mode: 'save' | 'copy') => {
    const doc = docNow()
    const topIds = ids.filter((id) => {
      const n = doc.nodes.find((x) => x.id === id)
      return n !== undefined && n.parentId === null && n.at !== undefined
    })
    if (topIds.length === 0) return
    const only = topIds.length === 1 ? doc.nodes.find((n) => n.id === topIds[0]) : undefined
    const label = only ? (only.text.trim() || doc.name) : `${doc.name} selection`
    useMapDialogsStore.getState().requestExport(mapId, 'picture', { mode, selectedIds: topIds, label })
  }

  const dupExportHandlers = useRef<{
    duplicate: typeof duplicateTopSelection
    exportPic: typeof exportSelectionPicture
  } | null>(null)
  useLayoutEffect(() => {
    dupExportHandlers.current = {
      duplicate: duplicateTopSelection,
      exportPic: exportSelectionPicture,
    }
  })
  const [dupExportApi] = useState(() => ({
    duplicate: (ids: readonly string[], structureOnly = false) => dupExportHandlers.current?.duplicate(ids, structureOnly),
    exportPic: (ids: readonly string[], mode: 'save' | 'copy') => dupExportHandlers.current?.exportPic(ids, mode),
  }))

  useLayoutEffect(() => {
    handlers.current = {
      onFieldKey,
      onFieldText,
      onFieldBlur,
      toggleFold,
      pickKind: (node, anchor) => setKindFor({ ids: [node.id], anchor }),
      pickStatus: (node, anchor) => setKindFor({ status: true, ids: [node.id], anchor }),
      openNotes: (id) => openNotesRef.current(id),
      editWords: (id, caret) => edit(id, caret),
      openItemMenu: (id, x, y, restoreColId) => setMenu({ kind: 'item', id, x, y, byKey: true, ...(restoreColId !== undefined ? { restoreColId } : {}) }),
      toPage: () => {
        clearFreshIfOutside(null)
        rootRef.current?.focus({ preventScroll: true })
      },
      addOption: (id) => {
        setSelection(new Set())
        setPicks(null)
        const made = run('Added option', (doc) => addOption(doc, kinds, id))
        if (made) {
          fresh.current = made
          blankOption.current = nodeOf(made)
          requestAnimationFrame(() => intoView(made))
        }
      },
      removeOption: (id) => {
        const parentId = nodeOf(id)?.parentId
        if (!parentId) return
        setPicks(null)
        setSelection(new Set())
        fresh.current = null
        rootRef.current?.focus({ preventScroll: true })
        store().edit('Removed option', (doc) => {
          const next = removeNode(doc, id)
          return { ...next, nodes: next.nodes.map((n) => n.id === parentId ? { ...n, form: 'comparison' as const } : n) }
        })
        requestAnimationFrame(() => intoView(parentId))
      },
      addItem: (id, kindId) => {
        clearFreshIfOutside(null)
        setSelection(new Set())
        setPicks(null)
        const made = run('Added item', (d) => {
          const out = addNode(d, { parentId: id, role: 'item', kindId, text: '' })
          return out.id ? { doc: setNodeFolded(out.doc, id, false), focus: { id: out.id, caret: 0 } } : { doc: d }
        })
        if (made && kindId === undefined) fresh.current = made
      },
      openDates: (id) => openDatesRef.current(id),
      startResize,
      resetWidth: (id) => { store().setNodeWidth(id, null) },
      openChartPick: (id, pick, anchor) => {
        const r = rectOf(anchor)
        setMenu({ kind: 'chart', id, pick, x: r.left, y: r.bottom + 4 })
      },
      openBoardPick: (id, pick, anchor) => {
        const r = rectOf(anchor)
        setMenu({ kind: 'board', id, pick, x: r.left, y: r.bottom + 4 })
      },
      openComparePick: (id, pick, anchor, column) => {
        const r = rectOf(anchor)
        setMenu({ kind: 'compare', id, pick, ...(column !== undefined ? { column } : {}), x: r.left, y: r.bottom + 4 })
      },
      newTableFor,
      createBoardFromColumn: (partId, columnId) => createBoardFromTable(partId, columnId),
      getZoom: () => latest.current.view.zoom,
      setColumnResizing: (active) => {
        columnResizing.current = active
        setColResizing(active)
      },
      emitFrame,
    }
  })
  // Stable for the context: each call goes to this render's handler.
  const [api] = useState<CanvasApi>(() => ({
    interactive: true,
    onFieldKey: (e, node) => handlers.current?.onFieldKey(e, node),
    onFieldText: (id, text) => handlers.current?.onFieldText(id, text),
    onFieldBlur: (id, to) => handlers.current?.onFieldBlur(id, to),
    toggleFold: (node) => handlers.current?.toggleFold(node),
    pickKind: (node, anchor) => handlers.current?.pickKind(node, anchor),
    pickStatus: (node, anchor) => handlers.current?.pickStatus(node, anchor),
    openNotes: (id) => handlers.current?.openNotes(id),
    editWords: (id, caret) => handlers.current?.editWords(id, caret),
    openItemMenu: (id, x, y, restoreColId) => handlers.current?.openItemMenu(id, x, y, restoreColId),
    toPage: () => handlers.current?.toPage(),
    addItem: (id, kind) => handlers.current?.addItem(id, kind),
    addOption: (id) => handlers.current?.addOption(id),
    removeOption: (id) => handlers.current?.removeOption(id),
    openDates: (id) => handlers.current?.openDates(id),
    startResize: (id, e) => handlers.current?.startResize(id, e),
    resetWidth: (id) => handlers.current?.resetWidth(id),
    openChartPick: (id, pick, anchor) => handlers.current?.openChartPick(id, pick, anchor),
    openBoardPick: (id, pick, anchor) => handlers.current?.openBoardPick(id, pick, anchor),
    openComparePick: (id, pick, anchor, column) => handlers.current?.openComparePick(id, pick, anchor, column),
    newTableFor: (objectId) => handlers.current?.newTableFor(objectId),
    createBoardFromColumn: (partId, columnId) => handlers.current?.createBoardFromColumn(partId, columnId),
    getZoom: () => handlers.current?.getZoom() ?? 1,
    setColumnResizing: (active) => handlers.current?.setColumnResizing(active),
    emitFrame: () => handlers.current?.emitFrame(),
  }))

  const state = useMemo<CanvasState>(
    () => ({ map, kinds, kids, editing, selection: shownSelection, picked: pickedSet, lifted, tasks: taskByNode, notes: notesByNode, dates: datesByNode, marked, corner: cornerFor, api, focusId: focus?.id }),
    [api, editing, kids, kinds, lifted, map, shownSelection, pickedSet, taskByNode, notesByNode, datesByNode, marked, cornerFor, focus?.id],
  )

  // ── Pan and zoom ───────────────────────────────────────────────────────

  useWheelPanZoom(viewportRef, unsortedRef, setView)

  const zoomBy = (dir: 1 | -1) => {
    const r = viewportRef.current?.getBoundingClientRect()
    const p = { x: (r?.width ?? 0) / 2, y: (r?.height ?? 0) / 2 }
    setView((v) => zoomAround(v, p, stepZoom(v.zoom, dir)))
  }
  const zoomTo100 = () => {
    const r = viewportRef.current?.getBoundingClientRect()
    setView((v) => zoomAround(v, { x: (r?.width ?? 0) / 2, y: (r?.height ?? 0) / 2 }, 1))
  }
  const zoomToFit = () => {
    const r = viewportRef.current?.getBoundingClientRect()
    const all = [...(rects.current?.values() ?? [])]
    if (!r || all.length === 0) return
    const x = Math.min(...all.map((a) => a.x))
    const y = Math.min(...all.map((a) => a.y))
    const right = Math.max(...all.map((a) => a.x + a.w))
    const bottom = Math.max(...all.map((a) => a.y + a.h))
    // Clear of the Unsorted strip on the right and of the tool palette at the foot.
    setView(fitView({ x, y, w: right - x, h: bottom - y }, r.width - stripRoom(), r.height - TOOLS_ROOM))
  }

  // A zoom asked from the palette (the canvas holds its own pan and zoom).
  useZoomRequest(map.id, zoomToFit, zoomTo100)

  const focusBox = (id: string) => {
    const el = worldRef.current?.querySelector<HTMLElement>(`[${BOX_ATTR}="${quote(id)}"]`)
    const vp = viewportRef.current?.getBoundingClientRect()
    if (!vp || !el) return
    const box = el.getBoundingClientRect()
    const center = toCanvas(view, { x: box.left + box.width / 2 - vp.left, y: box.top + box.height / 2 - vp.top })
    const w = vp.width - stripRoom()
    const zoom = Math.max(0.25, Math.min(2, (w - 80) / el.offsetWidth, (vp.height - 160) / el.offsetHeight))
    setFocus({ id, view: { x: Math.round(w / 2 - center.x * zoom), y: Math.round(vp.height / 2 - center.y * zoom), zoom } })
    setEditing(null)
    setPicks(null)
    setSelection(new Set())
    setSelectedLine(null)
    setTool('select')
    rootRef.current?.focus({ preventScroll: true })
  }
  const exitFocus = () => {
    setFocus(null)
    rootRef.current?.focus({ preventScroll: true })
  }
  const focusId = focus?.id
  const branch = useMemo(() => {
    if (!focusId) return null
    const nodes = new Set([focusId])
    for (const id of nodes) for (const child of kids.get(id) ?? []) nodes.add(child.id)
    const links = map.links.filter((l) => nodes.has(l.from) || nodes.has(l.to))
    const related = links.flatMap((l) => {
      const other = nodes.has(l.from) ? l.to : l.from
      if (nodes.has(other)) return []
      const text = map.nodes.find((n) => n.id === other)?.text || 'Untitled'
      return [{ id: other, label: l.label ? `${l.label} · ${text}` : text }]
    })
    return { lines: new Set(links.map((l) => l.id)), related }
  }, [focusId, kids, map])

  // ── Show on map ────────────────────────────────────────────────────────

  // An item asked for (Show on map): its folded parents unfold, it is panned into view (scrolled, in Unsorted)
  // and marked until the next press or key.
  // Restore the selection when the reveal is acknowledged, after any folds have opened.
  useLayoutEffect(() => useMapDialogsStore.subscribe((current, previous) => {
    const request = previous.reveal
    if (!request || current.reveal || request.mapId !== map.id) return
    const { position, nodeId } = request
    setPicks(position?.picks ? livePicks(map, position.picks) : null)
    setSelection(new Set(position?.selected))
    setSelectedLine(null)
    if (position?.picks || position?.start !== undefined) edit(nodeId, position.start, position.end)
  }), [map, edit])
  useLayoutEffect(() => {
    if (!reveal) return
    const id = reveal.nodeId
    const folded = parentsOf(map, id).filter((p) => p.folded)
    if (folded.length > 0) {
      for (const p of folded) store().setNodeFolded(p.id, false)
      return
    }
    // An item in Unsorted while the strip is a pill: the strip opens first.
    if (unsortedFolded && !reviewing && topOf(id)?.at === undefined) {
      rememberFolded(false)
      return
    }
    const sel = `[${NODE_ATTR}="${quote(id)}"], [${OBJECT_ATTR}="${quote(id)}"]`
    const inStrip = unsortedRef.current?.querySelector<HTMLElement>(sel) ?? null
    const el = inStrip ?? worldRef.current?.querySelector<HTMLElement>(sel) ?? null
    const vp = viewportRef.current
    if (!el || !vp) return
    useMapDialogsStore.getState().revealed(reveal.token)
    rootRef.current?.focus({ preventScroll: true })
    if (inStrip) {
      inStrip.scrollIntoView({ block: 'center' })
    } else {
      const v = rectOf(vp)
      const r = rectOf(el)
      // Clear of the Unsorted strip on the right.
      const room = v.width - stripRoom()
      const inView = r.left >= v.left && r.right <= v.left + room && r.top >= v.top && r.bottom <= v.bottom
      if (!inView) {
        const dx = v.left + room / 2 - (r.left + r.width / 2)
        const dy = v.top + v.height / 2 - (r.top + r.height / 2)
        setView((cur) => ({ ...cur, x: Math.round(cur.x + dx), y: Math.round(cur.y + dy) }))
      }
    }
  }, [reveal, map, store, setView, rootRef, unsortedFolded, reviewing, rememberFolded, topOf])

  // A map just made opens with a first part in the middle, its title ready to type (left blank, it is taken back).
  const focusFirst = useMapDialogsStore((s) => s.focusFirstLineOf === map.id)
  useLayoutEffect(() => {
    if (!focusFirst) return
    useMapDialogsStore.getState().focusFirstLine(null)
    newInView('part')
  }, [focusFirst, newInView])

  // ── Dragging ───────────────────────────────────────────────────────────

  /** The insertion line follows the pointer vertically. Moving sideways
   * changes its indent by the same 18 units as a nested row. */
  const rowDrop = (p: Press, host: Element, owner: string | null, dragged: ReadonlySet<string>,
    x: number, y: number, vp: DOMRect): DropTarget | null => {
    const doc = docNow()
    if (p.from === 'top' || itemContainer(doc, p.node.id) !== (owner ?? UNSORTED_ITEMS)) return null
    const scale = owner === null ? 1 : latest.current.view.zoom
    const steps = Math.round((x - p.start.x) / (18 * scale))
    const list = [...host.querySelectorAll<HTMLElement>(`[${GRAB_ATTR}]`)].flatMap((el) => {
      const id = el.getAttribute(GRAB_ATTR)
      if (!id || id === owner || dragged.has(id)) return []
      return [{ id, rect: rectOf(el) }]
    })
    const first = list[0]
    if (!first) return null
    const next = list.findIndex(({ rect }) => y < rect.top + rect.height / 2)
    const prev = next < 0 ? list.at(-1) : next > 0 ? list[next - 1] : undefined
    const after = next < 0 ? undefined : list[next]
    const { parentId, index, depth } = rowDestination(doc, owner, prev?.id, after?.id, p.node.id, steps, dragged)
    const left = first.rect.left + depth * 18 * scale
    const marker = { x: left - vp.left, y: (after?.rect.top ?? prev?.rect.bottom ?? y) - vp.top - 1,
      length: Math.max(12, first.rect.right - left), upright: false }
    return parentId === null ? { kind: 'unsorted', index, marker } : { kind: 'stack', parentId, index, marker }
  }

  /** Where a drag of `p` let go at a client point would land. */
  const targetAt = (p: Press, clientX: number, clientY: number): DropTarget | null => {
    const vp = viewportRef.current?.getBoundingClientRect()
    if (!vp) return null
    const toVp = (x: number, y: number) => ({ x: x - vp.left, y: y - vp.top })
    // Objects stay on the canvas. Boxes nest only at an intentional interior drop.
    const isTopPart = p.from === 'top' && p.node.role !== 'item'
    const placeOnly = p.from === 'top' && p.ids.some((id) => {
      const n = nodeOf(id)
      return !n || isMapObjectRole(n.role) || n.form === 'grid'
    })
    if (!p.branches) return null
    const dragged = p.branches.moving
    const strip = unsortedRef.current
    if (strip && !isTopPart) {
      const s = rectOf(strip)
      if (clientX >= s.left && clientX <= s.right && clientY >= s.top && clientY <= s.bottom) {
        const projected = rowDrop(p, strip, null, dragged, clientX, clientY, vp)
        if (projected) return projected
        const rows = [...strip.querySelectorAll<HTMLElement>(`[${UNSORTED_ROW_ATTR}]`)].filter((r) => !dragged.has(r.getAttribute(UNSORTED_ROW_ATTR) ?? ''))
        let index = rows.findIndex((r) => { const b = rectOf(r); return clientY < b.top + b.height / 2 })
        if (index < 0) index = rows.length
        const at = rows[index]
        const last = rows.at(-1)
        const y = at ? rectOf(at).top - 1 : last ? rectOf(last).bottom + 1 : s.top + 34
        const m = toVp(s.left + 8, y)
        return { kind: 'unsorted', index, marker: { x: m.x, y: m.y, length: s.width - 16, upright: false } }
      }
    }
    if (!placeOnly && p.ids.length >= 1) {
      for (const el of document.elementsFromPoint(clientX, clientY)) {
        if (!viewportRef.current?.contains(el)) continue
        if (el.closest(`[${UNSORTED_ATTR}]`)) break
        const box = el.closest(`[${BOX_ATTR}]`)
        const note = el.closest('[data-canvas-note]')
        if (!box && note) {
          const owner = note.getAttribute(NODE_ATTR)
          if (owner && !dragged.has(owner)) {
            const projected = rowDrop(p, note, owner, dragged, clientX, clientY, vp)
            if (projected) return projected
          }
        }
        if (!box) continue
        const boxId = box.getAttribute(BOX_ATTR) ?? ''
        if (dragged.has(boxId)) continue
        const parent = nodeOf(boxId)
        if (!parent) continue
        if (isTopPart) {
          const bounds = rectOf(box)
          if (parent.form === 'grid' || parent.form === 'comparison' ||
            clientX < bounds.left + bounds.width * 0.22 || clientX > bounds.right - bounds.width * 0.22 ||
            clientY < bounds.top + bounds.height * 0.2 || clientY > bounds.bottom - bounds.height * 0.2) continue
        }
        const stackEl = box.querySelector<HTMLElement>(`:scope > [${STACK_ATTR}]`)
        const row = stackEl?.hasAttribute('data-row') ?? false
        if (!row && parent.form !== 'grid' && !parent.folded && parent.parentId === null) {
          const projected = rowDrop(p, box, boxId, dragged, clientX, clientY, vp)
          if (projected) return projected
        }
        const children = stackEl
          ? [...stackEl.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.hasAttribute(CHILD_ATTR) && !dragged.has(c.getAttribute(CHILD_ATTR) ?? ''))
          : []
        const b = rectOf(box)
        if (parent.folded || !stackEl) {
          const head = box.querySelector(':scope > header')
          const h = head ? rectOf(head) : b
          const m = toVp(b.left + 8, h.bottom + 1)
          const count = childrenOf(docNow(), boxId).filter((c) => !dragged.has(c.id)).length
          return { kind: 'stack', parentId: boxId, index: count, marker: { x: m.x, y: m.y, length: b.width - 16, upright: false } }
        }
        let index = children.findIndex((c) => { const r = rectOf(c); return row ? clientX < r.left + r.width / 2 : clientY < r.top + r.height / 2 })
        if (index < 0) index = children.length
        const s = rectOf(stackEl)
        if (row) {
          const at = children[index]
          const last = children.at(-1)
          const x = at ? rectOf(at).left - 4 : last ? rectOf(last).right + 3 : s.left
          const m = toVp(x, s.top)
          return { kind: 'stack', parentId: boxId, index, marker: { x: m.x, y: m.y, length: s.height, upright: true } }
        }
        const at = children[index]
        const last = children.at(-1)
        const y = at ? rectOf(at).top - 1 : last ? rectOf(last).bottom : s.top
        const m = toVp(s.left, y)
        return { kind: 'stack', parentId: boxId, index, marker: { x: m.x, y: m.y, length: s.width, upright: false } }
      }
    }
    const c = canvasPoint(clientX, clientY)
    return { kind: 'canvas', at: { x: Math.round(c.x - p.offset.x), y: Math.round(c.y - p.offset.y) } }
  }

  /** Lifts a press into a drag. */
  const beginDrag = (p: Press) => {
    p.dragging = true
    if (latest.current.editing) setEditing(null)
    const { view: v, selection: sel, picks: pk } = latest.current
    const doc = docNow()
    if (pk?.ids.includes(p.node.id)) {
      // A selected item dragged carries the selection: its topmost, in order.
      p.ids = itemRoots(doc, pk.ids)
      // Grabbing a selected child still carries its selected parent to the canvas or Unsorted.
      const root = p.ids.length === 1 ? p.ids[0] : undefined
      if (root && root !== p.node.id) p.node = nodeOf(root) ?? p.node
      if (p.from === 'top') p.from = 'stack'
    } else if (pk) setPicks(null)
    if (p.from === 'top' && sel.has(p.node.id) && sel.size > 1) {
      p.ids = canvasTops(doc).filter((n) => sel.has(n.id)).map((n) => n.id)
    } else if (p.from === 'top' && !sel.has(p.node.id)) {
      // A part, note or timeline dragged is selected, as a click would select it.
      setSelection(new Set([p.node.id]))
    }
    p.branches = moveBranches(doc, p.ids)
    const r = rectOf(p.grabEl)
    if (p.from === 'top') {
      const at = p.node.at ?? { x: 0, y: 0 }
      p.offset = { x: p.at.x - at.x, y: p.at.y - at.y }
      p.size = sizeOf(p.node.id)
      // What it snaps to: the selection's box, the dragged thing's own (several moved), and the things in view.
      const mine = p.ids.map(boxOf).filter((b): b is SnapBox => b !== null)
      const own = boxOf(p.node.id)
      if (mine.length > 0 && own) {
        const x = Math.min(...mine.map((b) => b.x))
        const y = Math.min(...mine.map((b) => b.y))
        const bounds = { x, y, w: Math.max(...mine.map((b) => b.x + b.w)) - x, h: Math.max(...mine.map((b) => b.y + b.h)) - y }
        p.snap = { bounds, own: p.ids.length > 1 ? own : null, others: othersInView(new Set(p.ids)) }
      }
    } else {
      // An item is carried as the note it becomes on the canvas (a part in a part, as its box),
      // held where it was taken, so the pointer stays on it.
      const w = p.node.role === 'part' ? r.width / v.zoom : NOTE_WIDTH
      p.size = { w, h: r.height / v.zoom }
      p.offset = { x: Math.min((p.start.x - r.left) / v.zoom, w - 16), y: (p.start.y - r.top) / v.zoom }
    }
    setLifted(new Set(p.ids))
    setMenu(null)
  }

  const moveDrag = (p: Press, clientX: number, clientY: number, alt: boolean) => {
    const v = latest.current.view
    let target = targetAt(p, clientX, clientY)
    if (target?.kind === 'stack' && p.branches) {
      const doc = docNow()
      const { excluded } = p.branches
      if (excluded.has(target.parentId) || parentsOf(doc, target.parentId).some((n) => excluded.has(n.id))) target = null
    }
    p.target = target
    p.last = { x: clientX, y: clientY }
    p.alt = alt
    let guides = NO_GUIDES
    let gaps = NO_GAPS
    if (p.from === 'top') {
      // Whole canvas units, then snapped to the things in view (Alt held: not snapped).
      const now = canvasPoint(clientX, clientY)
      let dx = Math.round(now.x - p.at.x)
      let dy = Math.round(now.y - p.at.y)
      if (target?.kind === 'canvas' && p.snap && !alt) {
        const { bounds, own, others } = p.snap
        const snapped = snapMove(shifted(bounds, dx, dy), own ? shifted(own, dx, dy) : null, others, SNAP_DISTANCE / v.zoom)
        dx += snapped.dx
        dy += snapped.dy
        guides = snapped.guides
        gaps = snapped.gaps
      }
      p.delta = { x: dx, y: dy }
      for (const id of p.ids) {
        const el = worldRef.current?.querySelector<HTMLElement>(`[${TOP_ATTR}="${quote(id)}"]`)
        if (el) el.style.transform = `translate(${dx}px, ${dy}px)`
      }
    }
    const c = canvasPoint(clientX, clientY)
    const ghost = p.from === 'top' ? null : { node: p.node, x: c.x - p.offset.x, y: c.y - p.offset.y, w: p.size.w, count: p.ids.length }
    setDragUi({
      ghost,
      marker: target && target.kind !== 'canvas' ? target.marker : null,
      parentId: target?.kind === 'stack' ? target.parentId : undefined,
      intoUnsorted: target?.kind === 'unsorted',
      guides,
      gaps,
    })
    emitFrame()
  }

  /** The canvas moved under a drag (a scroll, a zoom): what is dragged stays under the pointer, a selection box from where it began. */
  const followView = () => {
    const p = press.current
    if (p?.dragging && !p.cancelled) moveDrag(p, p.last.x, p.last.y, p.alt)
    const b = bgPress.current
    if (b?.marquee && b.moved) setMarquee({ a: b.at, b: canvasPoint(b.last.x, b.last.y) })
  }

  const follow = useRef<(() => void) | null>(null)
  useLayoutEffect(() => { follow.current = followView })
  useLayoutEffect(() => { follow.current?.() }, [view])

  /** Ends a drag: the lifted nodes go back to their places (a drop then moves them). */
  const endDrag = (p: Press, dropped = false) => {
    for (const id of p.ids) {
      const el = worldRef.current?.querySelector<HTMLElement>(`[${TOP_ATTR}="${quote(id)}"]`)
      if (!el) continue
      if (!dropped) {
        el.style.transform = ''
        continue
      }
      // Dropped: held where it was let go until its new place is drawn, so it doesn't glide back from the old one.
      el.style.transition = 'none'
      requestAnimationFrame(() => {
        el.style.transform = ''
        requestAnimationFrame(() => { el.style.transition = '' })
      })
    }
    setLifted(new Set())
    setDragUi(null)
    press.current = null
  }

  const drop = (p: Press) => {
    const target = p.target
    const doc = docNow()
    const name = quoted(p.node.text)
    if (!target) return
    if (target.kind === 'canvas') {
      if (p.from === 'top') {
        // Where the drag (snapped) left it; the push then runs from there.
        const { x: dx, y: dy } = p.delta
        if (dx === 0 && dy === 0) return
        const moving = new Set(p.ids)
        const obstacles = partBoxes(moving)
        const moves = new Map<string, MapPoint>()
        for (const n of canvasTops(doc).filter((x) => moving.has(x.id))) {
          const at = n.at ?? { x: 0, y: 0 }
          const size = sizeOf(n.id)
          // A part (or a timeline) dropped onto another settles beside it; a note dropped on a part, off it.
          const want = { x: at.x + dx, y: at.y + dy }
          const place = placeClear({ ...want, ...size }, obstacles)
          // Left where it crowds nothing: exactly there (a snapped center may be a half unit).
          moves.set(n.id, place.x === want.x && place.y === want.y ? want : { x: Math.round(place.x), y: Math.round(place.y) })
          if (n.role !== 'item') obstacles.push({ ...place, ...size })
        }
        store().edit(p.ids.length > 1 ? `Moved ${plural(p.ids.length, 'item')}` : `Moved ${name}`, (d) => setPlaces(d, moves), { quiet: true })
        return
      }
      if (p.ids.length > 1) {
        // Several items: notes in a stack from where they were let go, set by their drawn heights once drawn.
        const places = new Map<string, MapPoint>()
        p.ids.forEach((id, i) => places.set(id, { x: target.at.x, y: target.at.y + i * (NEW_NODE_HEIGHT + NOTE_STEP) }))
        store().edit(`Moved ${plural(p.ids.length, 'item')} onto the canvas`, (d) => moveItems(d, p.ids, { kind: 'canvas', places }), { quiet: p.from === 'unsorted' })
        restack.current = { ids: p.ids, at: target.at }
        setPicks(null)
        setSelection(new Set(p.ids))
        rootRef.current?.focus({ preventScroll: true })
        return
      }
      const place = placeClear({ ...target.at, ...p.size }, partBoxes(new Set()))
      const at = { x: Math.round(place.x), y: Math.round(place.y) }
      store().edit(p.from === 'unsorted' ? `Moved ${name} out of Unsorted` : `Moved ${name} onto the canvas`, (d) => moveNode(d, p.node.id, { parentId: null, at }), { quiet: p.from === 'unsorted' })
      return
    }
    // Several (a selection of items, or of notes) go in together, keeping their order.
    const picked = p.from !== 'top' ? latest.current.picks : null
    const keepPicks = () => { if (picked) pickItems(picked, picked.head) }
    if (target.kind === 'unsorted') {
      store().edit(`Moved ${p.ids.length > 1 ? plural(p.ids.length, 'item') : name} to Unsorted`, (d) => {
        if (p.ids.length > 1) return moveItems(d, p.ids, { kind: 'unsorted', index: target.index })
        return putInUnsorted(d, p.node.id, target.index)
      }, { quiet: p.from === 'unsorted' })
      keepPicks()
      return
    }
    const parent = nodeOf(target.parentId)
    const sameParent = p.ids.length === 1 && p.node.parentId === target.parentId
    store().edit(
      sameParent ? `Moved ${name}` : `Moved ${p.ids.length > 1 ? plural(p.ids.length, 'item') : name} into ${quoted(parent?.text ?? '')}`,
      (d) => {
        const moved = moveItems(d, p.ids, { kind: 'stack', parentId: target.parentId, index: target.index })
        return setNodeFolded(moved, target.parentId, false)
      },
      { quiet: sameParent },
    )
    keepPicks()
  }

  /** Whether node `id` is a part, note or timeline on the canvas itself (what a click selects). */
  const isCanvasTop = (id: string): boolean => {
    const n = nodeOf(id)
    return n !== undefined && n.parentId === null && n.at !== undefined
  }

  /** Puts the caret in selected thing `id`'s words (a task note's are its task's title, typed in place). */
  const editSelected = (id: string, caret: CanvasEditing['caret'] = 'end') => {
    setSelection(new Set())
    edit(id, caret)
  }

  /**
   * A click on a node (no drag). Shift / Ctrl toggles a part, note or
   * timeline in the selection; a plain click selects it, and a click on the
   * words of the one thing selected types there. An item in a stack or in
   * Unsorted takes the caret where clicked, as in the outline.
   */
  const clickNode = (p: Press, clientX: number, clientY: number) => {
    const isTop = p.from === 'top'
    const { selection, picks } = latest.current
    // Loose notes can join a row selection. Keep canvas-only gestures (including Shift) intact.
    const joinRows = isTop && !p.shift && p.node.role === 'item' && (picks || (p.caret && itemContainer(docNow(), p.caret)))
    if (isTop) setPicks(null)
    if (p.toggle && (!isTop || joinRows)) {
      const notes = !p.shift && !isTop && [...selection].every((id) => nodeOf(id)?.role === 'item') ? [...selection] : []
      const first = notes[0]
      const current = first && notes.length > 1 ? { ids: notes, anchor: first, head: first } : picks
      const next = pickClick(docNow(), current, first ?? p.caret, p.node.id, p.shift ? 'run' : 'toggle')
      if (next) {
        pickItems(next, p.node.id, caretAt(clientX, clientY, p.node))
        return
      }
    }
    if (p.toggle && isTop) {
      setSelection((cur) => {
        const next = new Set(cur)
        if (next.has(p.node.id)) next.delete(p.node.id)
        else next.add(p.node.id)
        return next
      })
      return
    }
    if (isTop) {
      const sel = latest.current.selection
      if (p.onWords && sel.size === 1 && sel.has(p.node.id)) {
        // A double-click's second press on a task note opens its task (`onDoubleClick`): a caret here would
        // take the words out from under the press, and the browser then sends no double-click at all.
        if (presses.current >= 2 && taskByNodeRef.current.get(p.node.id)) return
        editSelected(p.node.id, caretAt(clientX, clientY, p.node))
        return
      }
      setSelection(new Set([p.node.id]))
      rootRef.current?.focus({ preventScroll: true })
      return
    }
    setPicks(null)
    setSelection(new Set())
    edit(p.node.id, caretAt(clientX, clientY, p.node))
  }

  /** Whether a press, click or right-click at `target` is on a control floating over the canvas (not the canvas's). */
  const onControl = (target: Element) => target.closest(`[${UNSORTED_ATTR}], [data-canvas-zoom], [${TOOLS_ATTR}], [${ACTION_BAR_ATTR}]`) !== null

  /**
   * Top-left `at` of a new thing `w` × `h` (canvas units) moved just enough to
   * be wholly on screen: inside the viewport, clear of the Unsorted strip's
   * room, `VIEW_MARGIN` screen pixels from the edges (a thing larger than
   * the view keeps its top-left in it).
   */
  const inView = (at: MapPoint, w: number, h: number): MapPoint => {
    const r = viewportRef.current?.getBoundingClientRect()
    if (!r) return at
    const v = latest.current.view
    const lo = toCanvas(v, { x: VIEW_MARGIN, y: VIEW_MARGIN })
    const hi = toCanvas(v, { x: r.width - stripRoom() - VIEW_MARGIN, y: r.height - VIEW_MARGIN })
    return {
      x: Math.round(Math.max(lo.x, Math.min(at.x, hi.x - w))),
      y: Math.round(Math.max(lo.y, Math.min(at.y, hi.y - h))),
    }
  }

  /** Places what tool `t` makes with its top-left near canvas point `at` (moved to be wholly on screen), its words ready to type; then back to Select. */
  const placeTool = (t: CanvasTool, at: MapPoint) => {
    const near = { x: Math.round(at.x - PLACE_OFFSET.x), y: Math.round(at.y - PLACE_OFFSET.y) }
    const size = t === 'table' ? NEW_TABLE_ROOM : t === 'timeline' ? NEW_TIMELINE_SIZE : t === 'chart' ? newChartSize() : t === 'board' ? newBoardSize() : { w: NOTE_WIDTH, h: NEW_NODE_HEIGHT }
    const spot = inView(near, size.w, size.h)
    setTool('select')
    if (t === 'part') newAt(clearSpot(spot, NOTE_WIDTH, NEW_NODE_HEIGHT), 'part')
    else if (t === 'note') newAt(clearSpot(spot, NOTE_WIDTH, NEW_NODE_HEIGHT), 'item')
    else if (t === 'table') newTableAt(clearSpot(spot, size.w, size.h))
    else if (t === 'timeline') newTimelineAt(clearSpot(spot, size.w, size.h))
    else if (t === 'chart') newChartAt(clearSpot(spot, size.w, size.h))
    else if (t === 'board') newBoardAt(clearSpot(spot, size.w, size.h))
  }

  /** A tool dragged out of the palette and let go: placed there when it is over the canvas itself. */
  const dropTool = (t: CanvasTool, clientX: number, clientY: number) => {
    const vp = viewportRef.current
    const over = document.elementFromPoint(clientX, clientY)
    if (!vp || !over || !vp.contains(over) || onControl(over)) return
    placeTool(t, canvasPoint(clientX, clientY))
  }

  /** The part or object whose frame `target` is (a part's padding, a timeline's or a chart's body), when it is not an item's. */
  const frameAt = (target: Element): string | null => {
    if (target.closest(`[${GRID_ATTR}]`)) return null
    const object = target.closest(`[${OBJECT_ATTR}]`)
    if (object) return object.getAttribute(OBJECT_ATTR)
    const box = target.closest(`[${BOX_ATTR}]`)
    if (!box) return null
    const top = topOf(box.getAttribute(BOX_ATTR) ?? '')
    return top && top.at !== undefined ? top.id : null
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    let target = e.target as HTMLElement
    // A handle over another thing's content yields to it: the press is that thing's, as if the handle were not there.
    const handle = target.closest<HTMLElement>(`[${HANDLE_ATTR}]`)
    const under = handle?.dataset.node && viewportRef.current ? yieldsTo(viewportRef.current, e.clientX, e.clientY, handle.dataset.node) : null
    if (under instanceof HTMLElement) target = under
    // The selected line's bar is its own (its menus and picker close themselves on a press elsewhere).
    if (target.closest(`[${ACTION_BAR_ATTR}], [data-focus-bar]`)) return
    // A press on the canvas is a click away from an open popover: the press's own default (and so
    // the `mousedown` a popover listens for) is held back below, so it is closed here (keeping what was typed).
    if (labelFor) setLabelFor(null)
    if (notesFor) setNotesFor(null)
    if (datesFor) setDatesFor(null)
    if (pickerFor) setPickerFor(null)
    if (colorFor) setColorFor(null)
    if (nodeColorFor) setNodeColorFor(null)
    // The type picker too; a press on the glyph it hangs under is that button's own.
    if (kindFor && !kindFor.anchor.contains(target)) setKindFor(null)
    if (linking) {
      // Making a line: a press on a node takes it (on its handle: kept to that side); anywhere else lets go.
      e.preventDefault()
      e.stopPropagation()
      const to = mainPress(e) && viewportRef.current ? dropTargetAt(viewportRef.current, e.clientX, e.clientY) : null
      setLinking(null)
      if (to !== null) makeLink(linking.from, to.node, linking.arrow, { fromSide: linking.fromSide, toSide: to.side ?? undefined })
      return
    }
    // A right-click (on a Mac, Ctrl-click too) opens the menu alone.
    if (e.button === 2 || (e.button === 0 && !mainPress(e))) return
    // The palette and the zoom readout are their own; Unsorted's lines are dragged as ever, and nothing else of it pans or places.
    const inStrip = target.closest(`[${UNSORTED_ATTR}]`) !== null
    if (target.closest(`[data-canvas-zoom], [${TOOLS_ATTR}]`) || (inStrip && tool !== 'select')) return
    const startBackground = (marquee: boolean) => {
      e.preventDefault()
      setPicks(null)
      rootRef.current?.focus({ preventScroll: true })
      // A press on the empty canvas lets go of the item the palette would act on.
      useMapDialogsStore.getState().setCurrent(null)
      bgPress.current = {
        pointerId: e.pointerId,
        start: { x: e.clientX, y: e.clientY },
        at: canvasPoint(e.clientX, e.clientY),
        last: { x: e.clientX, y: e.clientY },
        marquee,
        adding: e.shiftKey || e.ctrlKey || e.metaKey,
        moved: false,
      }
    }
    // Hand, Space held, or the middle button: a drag pans, wherever it starts (but in Unsorted).
    if (!inStrip && (e.button === 1 || (e.button === 0 && (tool === 'hand' || spaceHeld)))) {
      setMenu(null)
      startBackground(false)
      return
    }
    if (e.button !== 0) return
    // A line (or its label) pressed with Select: it is selected, lit with its bar; nothing else of the canvas's.
    const line = tool === 'select' ? target.closest(`[${LINK_ATTR}], [${LINK_LABEL_ATTR}]`) : null
    if (line) {
      if (!target.closest(`[${LINK_LABEL_ATTR}]`)) e.preventDefault()
      setMenu(null)
      setPicks(null)
      setSelection(new Set())
      setSelectedLine(line.getAttribute(LINK_ATTR) ?? line.getAttribute(LINK_LABEL_ATTR))
      rootRef.current?.focus({ preventScroll: true })
      return
    }
    setSelectedLine(null)
    if (tool !== 'select') setPicks(null)
    if (tool === 'part' || tool === 'note' || tool === 'table' || tool === 'timeline' || tool === 'chart' || tool === 'board') {
      // An armed tool places its thing at the press.
      e.preventDefault()
      setMenu(null)
      placeTool(tool, canvasPoint(e.clientX, e.clientY))
      return
    }
    if (tool === 'line') {
      // Line: the node pressed (on a handle: that side) is the line's first end; then Connect to…'s pointing mode takes the other.
      e.preventDefault()
      setMenu(null)
      setTool('select')
      const from = viewportRef.current ? dropTargetAt(viewportRef.current, e.clientX, e.clientY) : null
      if (from === null) {
        // Pressed off any box or note: the tool lets go, and says what it was waiting for.
        useUndoStore.getState().notify('Line: click a box or note, then the one to connect it to.')
        return
      }
      const role = nodeOf(from.node)?.role
      if (role !== undefined && isMapObjectRole(role)) useUndoStore.getState().notify(`A line can’t end on a ${role}.`)
      else setLinking({ from: from.node, arrow: false, pointing: true, ...(from.side ? { fromSide: from.side } : {}) })
      return
    }
    // Ctrl-click in the words with the caret takes that item out of a selection of items (or adds it).
    const caretField = target.closest(`textarea[${FIELD_ATTR}]`)?.getAttribute(FIELD_ATTR)
    if (caretField && (e.ctrlKey || e.metaKey) && !e.shiftKey && latest.current.picks) {
      const next = pickClick(docNow(), latest.current.picks, caretField, caretField, 'toggle')
      if (next || itemContainer(docNow(), caretField) !== null) {
        e.preventDefault()
        setPicks(next)
        return
      }
    }
    if (target.closest('button, textarea, input, [role="menu"], [role="dialog"]')) return
    setMenu(null)
    const grab = target.closest<HTMLElement>(`[${GRAB_ATTR}]`)
    // A part's padding or a timeline's body is its frame: pressed, it is the part's or timeline's.
    const frame = grab ? null : frameAt(target)
    const id = grab?.getAttribute(GRAB_ATTR) ?? frame
    if (id !== null && id !== undefined) {
      const node = nodeOf(id)
      if (!node) return
      const t = topOf(id)
      const from: Press['from'] = node.parentId === null && node.at !== undefined ? 'top' : t?.at === undefined ? 'unsorted' : 'stack'
      const el = grab ?? worldRef.current?.querySelector<HTMLElement>(`[${TOP_ATTR}="${quote(id)}"]`) ?? target
      // A part inside a part is lifted whole, by its title.
      const grabEl = node.role === 'part' && from !== 'top' ? (el.closest<HTMLElement>(`[${BOX_ATTR}]`) ?? el) : el
      press.current = {
        pointerId: e.pointerId,
        start: { x: e.clientX, y: e.clientY },
        at: canvasPoint(e.clientX, e.clientY),
        node,
        from,
        grabEl,
        toggle: e.shiftKey || e.ctrlKey || e.metaKey,
        shift: e.shiftKey,
        caret: latest.current.editing?.id ?? null,
        onWords: frame === null && target.closest(`[${WORDS_ATTR}="${quote(id)}"]`) !== null,
        dragging: false,
        ids: [id],
        offset: { x: 0, y: 0 },
        size: { w: 0, h: 0 },
        target: null,
        cancelled: false,
        delta: { x: 0, y: 0 },
        snap: null,
        last: { x: e.clientX, y: e.clientY },
        alt: false,
      }
      return
    }
    // A grid's cells keep their own presses (a click selects a cell); Unsorted's header and its blank line are its own.
    setPicks(null)
    if (inStrip || target.closest(`[${GRID_ATTR}]`)) return
    // The empty canvas: a drag draws the selection box.
    startBackground(true)
  }

  // The window follows a press until it is let go (so a drag can leave the canvas and come back).
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (nudging) setNudging(false)
      if (!typingRest) setTypingRest(true)
      const r = resize.current
      if (r && r.pointerId === e.pointerId) {
        // The width follows the pointer (canvas units), held between the limits.
        e.preventDefault()
        const dx = canvasPoint(e.clientX, e.clientY).x - r.startX
        if (!r.moved && Math.abs(dx) * latest.current.view.zoom < 2) return
        r.moved = true
        r.w = clampNodeWidth(r.startW + dx)
        // Its edge snaps to the upright lines of the things in view (Alt: not this time).
        let guides = NO_GUIDES
        if (r.snap && !e.altKey) {
          const snapped = snapWidth({ x: r.snap.x, y: r.snap.y, w: r.w, h: r.snap.h }, r.snap.others, SNAP_DISTANCE / latest.current.view.zoom)
          if (clampNodeWidth(snapped.w) === Math.round(snapped.w)) {
            r.w = clampNodeWidth(snapped.w)
            guides = snapped.guides
          }
        }
        setResizeGuides((cur) => (cur.length === guides.length && cur.every((g, i) => g.at === guides[i]?.at && g.from === guides[i]?.from && g.to === guides[i]?.to) ? cur : guides))
        r.el.style.width = `${r.w}px`
        r.el.style.maxWidth = 'none'
        emitFrame()
        return
      }
      const p = press.current
      if (p && p.pointerId === e.pointerId && !p.cancelled) {
        if (!p.dragging) {
          if (Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) < DRAG_START) return
          beginDrag(p)
        }
        e.preventDefault()
        moveDrag(p, e.clientX, e.clientY, e.altKey)
        return
      }
      const b = bgPress.current
      if (!b || b.pointerId !== e.pointerId) return
      if (!b.moved && Math.hypot(e.clientX - b.start.x, e.clientY - b.start.y) < DRAG_START) return
      b.moved = true
      b.last = { x: e.clientX, y: e.clientY }
      if (b.marquee) {
        setMarquee({ a: b.at, b: canvasPoint(e.clientX, e.clientY) })
        return
      }
      setPanning(true)
      // What was pressed stays under the pointer.
      const to = viewportPoint(e.clientX, e.clientY)
      setView((v) => ({ ...v, x: to.x - b.at.x * v.zoom, y: to.y - b.at.y * v.zoom }))
    }
    const onUp = (e: PointerEvent) => {
      const r = resize.current
      if (r && r.pointerId === e.pointerId) {
        const { id, w, moved } = r
        endResize()
        // One step; the push follows it (as after a drag) when its new size is measured.
        if (moved && e.type === 'pointerup') store().setNodeWidth(id, w)
        return
      }
      const p = press.current
      if (p && p.pointerId === e.pointerId) {
        if (p.cancelled) press.current = null
        else if (p.dragging) {
          moveDrag(p, e.clientX, e.clientY, e.altKey)
          endDrag(p, true)
          drop(p)
        } else {
          press.current = null
          clickNode(p, e.clientX, e.clientY)
        }
        return
      }
      const b = bgPress.current
      if (!b || b.pointerId !== e.pointerId) return
      bgPress.current = null
      setPanning(false)
      if (!b.marquee && b.moved) {
        panned.current = true
        window.setTimeout(() => { panned.current = false }, 0)
      }
      if (b.marquee && b.moved) {
        const a = b.at
        const z = canvasPoint(e.clientX, e.clientY)
        const hit = rectsTouched(rects.current?.values() ?? [], { x: Math.min(a.x, z.x), y: Math.min(a.y, z.y), w: Math.abs(a.x - z.x), h: Math.abs(a.y - z.y) })
        setSelection((cur) => new Set(b.adding ? [...cur, ...hit] : hit))
        setMarquee(null)
        return
      }
      if (b.marquee && !b.moved && !b.adding) setSelection(new Set())
    }
    // Alt pressed or let go mid-drag: snapping off or on where the pointer is (and never the browser's menu key).
    const onAlt = (e: KeyboardEvent) => {
      const p = press.current
      if (e.key !== 'Alt' || !(p?.dragging && !p.cancelled) && !resize.current) return
      e.preventDefault()
      if (p?.dragging && !p.cancelled) moveDrag(p, p.last.x, p.last.y, e.type === 'keydown')
    }
    const onKey = (e: KeyboardEvent) => {
      const p = press.current
      if (e.key === 'Alt') {
        onAlt(e)
        return
      }
      if (e.key !== 'Escape') return
      if (resize.current) {
        // Esc mid-resize: its width back as it was.
        e.preventDefault()
        e.stopPropagation()
        endResize()
        emitFrame()
        return
      }
      if (p?.dragging && !p.cancelled) {
        e.preventDefault()
        e.stopPropagation()
        p.cancelled = true
        endDrag(p)
        press.current = p
        return
      }
      if (bgPress.current?.marquee) {
        e.preventDefault()
        bgPress.current = null
        setMarquee(null)
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onAlt, true)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onAlt, true)
    }
  })

  // Keys on the page itself (nothing typed in): Esc lets go of the selection; Shift+F10 opens its menu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target !== rootRef.current || e.defaultPrevented) return
      const sel = latest.current.selection
      if (e.key === 'Escape' && sel.size > 0) {
        e.preventDefault()
        setSelection(new Set())
      } else if ((e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) && sel.size > 0) {
        e.preventDefault()
        const first = [...sel][0]
        const el = first ? worldRef.current?.querySelector(`[${TOP_ATTR}="${quote(first)}"]`) : null
        const r = el ? rectOf(el) : null
        if (sel.size === 1 && first !== undefined) setMenu({ kind: 'item', id: first, x: r?.left ?? 100, y: (r?.bottom ?? 100) + 4, byKey: true })
        else setMenu({ kind: 'selection', x: r?.left ?? 100, y: (r?.bottom ?? 100) + 4 })
      } else if ((e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey)) && sel.size === 0 && latest.current.line === null) {
        // Nothing selected: the canvas's own menu, at the middle of the view (what a right-click there opens).
        const vp = viewportRef.current?.getBoundingClientRect()
        if (!vp) return
        e.preventDefault()
        const x = Math.round(vp.left + vp.width / 2)
        const y = Math.round(vp.top + vp.height / 2)
        setMenu({ kind: 'canvas', x, y, at: toCanvas(latest.current.view, { x: vp.width / 2, y: vp.height / 2 }) })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [rootRef])

  // ── The canvas's own keys ──────────────────────────────────────────────

  /** A run of arrow-key nudges is one undo step: a new run starts when the selection changes. */
  const nudgeRun = useRef(0)
  useEffect(() => { nudgeRun.current += 1 }, [shownSelection])

  /** The button of the bar shown over the canvas (the selection's or a line's) that Tab reaches, if a bar is shown. */
  const shownBarButton = (): HTMLButtonElement | null => {
    for (const bar of viewportRef.current?.querySelectorAll<HTMLElement>(`[${ACTION_BAR_ATTR}]`) ?? []) {
      if (bar.closest('[hidden]')) continue
      return bar.querySelector<HTMLButtonElement>('button[tabindex="0"]') ?? bar.querySelector('button')
    }
    return null
  }

  /** Removes the selected things: one step, with the undo bar. */
  const removeSelection = (cut = false) => {
    const ids = [...latest.current.selection]
    if (ids.length === 0) return
    const only = ids.length === 1 ? ids[0] : undefined
    if (cut) store().cutNodes(ids)
    else if (only !== undefined) store().removeNode(only)
    else store().edit(`Removed ${plural(ids.length, 'item')}`, (doc) => ids.reduce<MapDoc>((d, id) => removeNode(d, id), doc))
    setSelection(new Set())
  }

  /** Moves the selected things by `dx`, `dy` canvas units: one step a run, the push following as after a drag. */
  const nudge = (dx: number, dy: number) => {
    const ids = [...latest.current.selection]
    const only = ids.length === 1 ? nodeOf(ids[0] ?? '') : undefined
    store().edit(only ? `Moved ${quoted(only.text)}` : `Moved ${plural(ids.length, 'item')}`, (doc) => nudgePlaces(doc, ids, dx, dy), {
      quiet: true,
      mergeKey: `maps:nudge:${mapId}:${nudgeRun.current}`,
    })
  }

  /** The selected notes grouped into a new part where the first sat (one step), its title taking the caret. */
  const groupSelection = () => {
    const notes = top.placed.filter((n) => shownSelection.has(n.id) && n.role === 'item')
    if (notes.length === 0) return
    const made: { id: string | null } = { id: null }
    const grouped = store().edit(`Grouped ${plural(notes.length, 'note')} into a box`, (doc) => {
      const out = groupIntoPart(doc, notes.map((n) => n.id))
      made.id = out.id
      return out.doc
    })
    setSelection(new Set())
    if (grouped && made.id) edit(made.id)
  }

  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {})
  useLayoutEffect(() => {
    keyHandler.current = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      // Esc mid-drag or mid-resize is the drag's (it puts things back), never the selection's.
      if (e.key === 'Escape' && ((press.current?.dragging && !press.current.cancelled) || resize.current || columnResizing.current)) return
      const root = rootRef.current
      const target = e.target
      // Esc belongs to an open popover or picker first (the innermost thing closes, nothing else).
      if (e.key === 'Escape' && (colorFor || nodeColorFor || labelFor || notesFor || datesFor || kindFor || pickerFor || bandsFor || axesFor || menu)) return
      // The focus fallen to the page's body (a popover closed under it) is the page's.
      const onBody = (target === document.body || target === document.documentElement) && isMapsKeyTarget(root, root)
      if (onBody) root?.focus({ preventScroll: true })
      const onPage = target === root || onBody
      // The focus bar's buttons are as the tool palette's: Esc (it leaves the focus), the zooms and the tools' letters.
      const onTools = target instanceof Element && target.closest(`[${TOOLS_ATTR}], [data-focus-bar]`) !== null && root?.contains(target) === true
      if (!onPage && !onTools && !isMapsKeyTarget(target, root)) return
      const sel = latest.current.selection
      const take = () => {
        e.preventDefault()
        e.stopPropagation()
      }
      // The selected line: Delete / Backspace removes it (one step, the undo bar), Enter / F2 its label, Esc lets go.
      const line = latest.current.line
      const bare = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
      // A selection of items with the focus on the page (its bar or a picker just left): Esc lets go, Delete removes it.
      const pk = latest.current.picks
      if ((onPage || onTools) && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'g') {
        if (pk) { take(); pickApi.group() }
        else if (sel.size > 1 && [...sel].every((id) => nodeOf(id)?.role === 'item')) { take(); groupSelection() }
        return
      }
      if (onPage && pk && bare && (e.key === 'Escape' || e.key === 'Delete' || e.key === 'Backspace')) {
        take()
        if (e.key === 'Escape') setPicks(null)
        else removePicks(pk)
        return
      }
      if (onPage && line !== null && bare) {
        if (e.key === 'Delete' || e.key === 'Backspace') {
          take()
          removeLine(line)
          return
        }
        if (e.key === 'Enter' || e.key === 'F2') {
          take()
          editLabel(line)
          return
        }
        if (e.key === 'Escape' && tool === 'select') {
          take()
          setSelectedLine(null)
          return
        }
      }
      // Tab on the page with a bar shown (the selection's, a line's): into the bar.
      if (onPage && e.key === 'Tab' && bare) {
        const button = shownBarButton()
        if (button) {
          take()
          button.focus()
          return
        }
      }
      const key = canvasKey(e, onPage ? sel.size : 0)
      // A tool's letter arms its tool; tool letters in a row only switch tools. A word typed is kept, the
      // tool letters it began with included (`typeOnCanvas`, `typeWords`).
      const waiting = pendingLetter.current
      // A letter held down (it repeats) is one letter, and Space held after one pans.
      if (e.repeat && waiting && (key?.kind === 'tool' || key?.kind === 'space')) {
        take()
        return
      }
      if (e.key !== 'Shift') pendingLetter.current = null
      if (onPage && !linking && (!spaceHeld || typedAhead(waiting, e.timeStamp)) && !press.current &&
        e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const does = key?.kind === 'tool' ? (key.tool === 'select' && tool !== 'select' ? 'select' : 'tool')
          : key?.kind === 'space' ? 'space' : key ? 'other' : 'nothing'
        const typed = typeOnCanvas(waiting, e.key, does, e.timeStamp)
        pendingLetter.current = typed.ahead
        if (typed.capture !== null) {
          take()
          setSpaceHeld(false)
          typeWords(typed.capture)
          return
        }
      }
      if (!key) return
      switch (key.kind) {
        case 'space':
          // Space on a tab or a button is its press.
          if (!onPage) return
          take()
          if (!e.repeat) setSpaceHeld(true)
          return
        case 'escape':
          if (focus && tool === 'select' && !linking) {
            take()
            exitFocus()
            return
          }
          if (tool === 'select') return
          take()
          setTool('select')
          return
        case 'fit':
          take()
          zoomToFit()
          return
        case 'actual':
          take()
          zoomTo100()
          return
        case 'selectAll':
          if (!onPage) return
          take()
          setSelectedLine(null)
          setSelection(new Set(canvasTops(docNow()).map((n) => n.id)))
          return
        case 'duplicate':
          take()
          duplicateTopSelection([...sel])
          return
        case 'remove':
          take()
          removeSelection()
          return
        case 'nudge':
          take()
          setNudging(true)
          nudge(key.dx, key.dy)
          return
        case 'edit': {
          const only = [...sel][0]
          if (only === undefined) return
          take()
          editSelected(only)
          return
        }
        case 'tool':
          take()
          setTool(key.tool)
      }
    }
  })
  // On the window, ahead of the page's own keys (a key that starts an Unsorted item, Undo).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandler.current(e)
    const onUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === ' ') setSpaceHeld(false)
      // The arrows let go: the nudge is over, the selection's bar shows again.
      if (e.key.startsWith('Arrow')) setNudging(false)
    }
    const clearLetter = () => { pendingLetter.current = null }
    const onBlur = () => { clearLetter(); setSpaceHeld(false) }
    window.addEventListener('pointerdown', clearLetter, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onUp, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', clearLetter, true)
      window.removeEventListener('keyup', onUp, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  // A map opened for the first time in this browser (no view remembered) opens fitted.
  const fitFirst = useRef(!viewStored)
  useLayoutEffect(() => {
    if (!fitFirst.current) return
    fitFirst.current = false
    if ((rects.current?.size ?? 0) > 0 && useMapDialogsStore.getState().focusFirstLineOf === null) zoomToFit()
  })

  // ── Right-click ────────────────────────────────────────────────────────

  /** Node `id`'s menu at a point, or the selection's when it is one of several selected. */
  const menuFor = (id: string, x: number, y: number) => {
    const sel = latest.current.selection
    if (latest.current.picks?.ids.includes(id)) setMenu({ kind: 'items', x, y })
    else if (sel.has(id) && sel.size > 1) setMenu({ kind: 'selection', x, y })
    else setMenu({ kind: 'item', id, x, y })
  }

  /**
   * A right-click anywhere on the canvas opens the menu of the thing under
   * the pointer: a line's; an item's (its words, a field with the caret, the
   * row past its words, its dot, a grid's or a timeline's row); else the
   * part's or timeline's it is in (a padding, a grid's edge, an axis); else
   * Unsorted's or the zoom's; else the canvas's. The browser's own menu is
   * left only to a field holding selected text, for Copy and Paste.
   */
  const onContextMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    if (keepsBrowserMenu(target)) return
    e.preventDefault()
    const { clientX: x, clientY: y } = e
    if (target.closest('[data-canvas-zoom]')) {
      setMenu({ kind: 'zoom', x, y })
      return
    }
    // The tool palette is its own: no menu (nor the browser's).
    if (target.closest(`[${TOOLS_ATTR}]`)) return
    if (target.closest(`[${ITEM_BAR_ATTR}]`) && picks) {
      setMenu({ kind: 'items', x, y })
      return
    }
    // The selection's bar: the selection's menu, or the one thing's (as its More… opens it).
    if (target.closest(`[${SELECTION_BAR_ATTR}]`)) {
      openSelectionMenu(x, y, false)
      return
    }
    // A line, its label, or its bar: the line's menu (the line selected, its bar at hand).
    const line = target.closest(`[${LINK_ATTR}], [${LINK_LABEL_ATTR}]`)
    const lineId = line ? (line.getAttribute(LINK_ATTR) ?? line.getAttribute(LINK_LABEL_ATTR) ?? '') : target.closest(`[${ACTION_BAR_ATTR}]`) ? latest.current.line : null
    if (lineId) {
      setSelection(new Set())
      setSelectedLine(lineId)
      setMenu({ kind: 'line', id: lineId, x, y })
      return
    }
    // An item's dot: its item's menu.
    const handle = target.closest<HTMLElement>(`[${HANDLE_ATTR}]`)
    if (handle?.dataset.node) {
      menuFor(handle.dataset.node, x, y)
      return
    }
    // A timeline's row, a chart's dot, a board's card, a comparison's option or point, or a grid's row: its item's own menu (Dates… at hand).
    const row = target.closest(`[${TIMELINE_ROW_ATTR}], [${CHART_DOT_ATTR}], [${BOARD_CARD_ATTR}], [${COMPARE_OPTION_ATTR}], [${COMPARE_POINT_ATTR}], [${GRID_ROW_ATTR}]`)
    if (row) {
      const rowId = row.getAttribute(TIMELINE_ROW_ATTR) ?? row.getAttribute(CHART_DOT_ATTR) ?? row.getAttribute(BOARD_CARD_ATTR) ?? row.getAttribute(COMPARE_OPTION_ATTR) ?? row.getAttribute(COMPARE_POINT_ATTR) ?? row.getAttribute(GRID_ROW_ATTR) ?? ''
      // A card's menu moves it between the lanes of the board it was opened on.
      const board = row.hasAttribute(BOARD_CARD_ATTR) ? row.closest(`[${BOARD_ATTR}]`)?.getAttribute(BOARD_ATTR) ?? undefined : undefined
      // If right-clicked on a grid cell (or a comparison's value, the same cell) that overrides its column formula, offer Restore column formula at top of the menu.
      let restoreColId: string | undefined
      const cellEl = target.closest(`[${GRID_CELL_ATTR}]`)
      const colAttr = cellEl?.getAttribute(GRID_CELL_ATTR)
      const colId = colAttr?.startsWith('c:') ? colAttr.slice(2) : row.getAttribute(COMPARE_VALUE_ATTR)
      if (colId) {
        const doc = docNow()
        const ownerId = gridOwnerOf(doc, rowId)
        const part = ownerId ? doc.nodes.find((n) => n.id === ownerId) : undefined
        const rowNode = doc.nodes.find((n) => n.id === rowId)
        if (part && rowNode && isFormulaOverride(part, rowNode, colId) !== null) restoreColId = colId
      }
      if (row.hasAttribute(GRID_ROW_ATTR) && latest.current.picks?.ids.includes(rowId)) setMenu({ kind: 'items', x, y })
      else setMenu({ kind: 'item', id: rowId, x, y, ...(board !== undefined ? { board } : {}), ...(restoreColId !== undefined ? { restoreColId } : {}) })
      return
    }
    const grab = target.closest<HTMLElement>(`[${GRAB_ATTR}]`)
    if (grab) {
      menuFor(grab.getAttribute(GRAB_ATTR) ?? '', x, y)
      return
    }
    if (target.closest(`[${UNSORTED_ATTR}]`)) {
      setMenu({ kind: 'unsorted', x, y })
      return
    }
    const object = target.closest(`[${OBJECT_ATTR}]`)
    const box = object ? null : target.closest(`[${BOX_ATTR}]`)
    const owner = object?.getAttribute(OBJECT_ATTR) ?? box?.getAttribute(BOX_ATTR)
    if (owner) {
      menuFor(owner, x, y)
      return
    }
    setMenu({ kind: 'canvas', x, y, at: canvasPoint(x, y) })
  }

  /**
   * A double-click on a task item's words or row (not its square, type, date
   * mark or details glyph) opens the task, as on a task row; on a part, note
   * or object it puts the caret in its words (never on a chart's dot or a
   * board's card, which a click has already answered); on the empty canvas
   * it makes a note there.
   */
  const onDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (tool !== 'select' || spaceHeld) return
    const target = e.target as HTMLElement
    const taskLine = target.closest(`[${GRAB_ATTR}]`)?.getAttribute(GRAB_ATTR)
    const task = taskLine ? taskByNodeRef.current.get(taskLine) : undefined
    if (task && !onTaskControl(target)) {
      setEditing(null)
      if (task.live) openTask(task.id)
      return
    }
    // A double-click on a line opens its label there, whether it has one yet or not.
    const line = target.closest(`[${LINK_ATTR}]`)?.getAttribute(LINK_ATTR)
    if (line) {
      setSelection(new Set())
      setSelectedLine(line)
      editLabel(line, canvasPoint(e.clientX, e.clientY))
      return
    }
    if (onControl(target) || target.closest(`[${LINK_LABEL_ATTR}], [${GRID_ATTR}], [${CHART_DOT_ATTR}], [${BOARD_CARD_ATTR}], button, textarea, input`)) return
    const grabbed = target.closest(`[${GRAB_ATTR}]`)?.getAttribute(GRAB_ATTR) ?? frameAt(target)
    if (grabbed) {
      const node = nodeOf(grabbed)
      if (node && isCanvasTop(grabbed)) editSelected(grabbed, caretAt(e.clientX, e.clientY, node))
      return
    }
    if (target.closest(`[${BOX_ATTR}], [${OBJECT_ATTR}]`)) return
    newAt(clearSpot(canvasPoint(e.clientX, e.clientY), NOTE_WIDTH, NEW_NODE_HEIGHT), 'item')
  }

  // ── Menus ──────────────────────────────────────────────────────────────

  /** The selected nodes' own color while they share one (null: none of their own), else '' (marks no choice). */
  const selectionColor = (ids: readonly string[]): string | null => {
    const colors = new Set(map.nodes.filter((n) => ids.includes(n.id)).map((n) => n.color ?? null))
    return colors.size === 1 ? ([...colors][0] ?? null) : ''
  }

  /** The color nodes `ids` are drawn in (each its own, else its type's) while they share one, else null. */
  const shownColor = (ids: readonly string[]): string | null => {
    const colors = new Set(map.nodes.filter((n) => ids.includes(n.id)).map((n) => n.color ?? kinds.find((k) => k.id === n.kindId)?.color ?? null))
    return colors.size === 1 ? ([...colors][0] ?? null) : null
  }

  /** The selected parts and notes (a timeline takes no type and no color). */
  const typedSelection = (): string[] => top.placed.filter((n) => shownSelection.has(n.id)).map((n) => n.id)
  const onlyNotesSelected = (typed: string[]) => typed.length === shownSelection.size &&
    top.placed.every((n) => !shownSelection.has(n.id) || n.role === 'item')

  /** The selected things' boxes as last measured (canvas units). */
  const selectionBoxes = () => [...shownSelection].flatMap((id) => {
    const b = boxOf(id)
    return b ? [{ id, ...b }] : []
  })

  /** Lines the selected things up (one step, the undo bar); the push follows. */
  const alignSelection = (how: AlignHow) => {
    const moves = alignBoxes(selectionBoxes(), how)
    if (moves.size > 0) store().edit(`Aligned ${plural(shownSelection.size, 'item')}`, (d) => setPlaces(d, moves))
  }

  /** Spaces the selected things evenly (one step, the undo bar); the push follows. */
  const distributeSelection = (axis: 'x' | 'y') => {
    const moves = distributeBoxes(selectionBoxes(), axis)
    if (moves.size > 0) store().edit(`Spaced ${plural(shownSelection.size, 'item')} evenly`, (d) => setPlaces(d, moves))
  }

  const alignHandlers = useRef<{ align: typeof alignSelection; distribute: typeof distributeSelection } | null>(null)
  useLayoutEffect(() => { alignHandlers.current = { align: alignSelection, distribute: distributeSelection } })
  // Stable for the menu built in render: each call goes to this render's handler.
  const [alignApi] = useState(() => ({
    align: (how: AlignHow) => alignHandlers.current?.align(how),
    distribute: (axis: 'x' | 'y') => alignHandlers.current?.distribute(axis),
  }))

  /** Picture ›: the things named, drawn alone, to the clipboard or a file. */
  const pictureEntry = (ids: readonly string[]): MenuEntry => ({
    kind: 'item',
    label: 'Picture',
    childrenWidth: 190,
    children: [
      { kind: 'item', label: 'Copy as picture', onSelect: () => dupExportApi.exportPic([...ids], 'copy') },
      { kind: 'item', label: 'Save as picture', onSelect: () => dupExportApi.exportPic([...ids], 'save') },
    ],
  })

  /** Make tasks… on `ids`, the selection `position` back once it closes; null when none of them can be a task. */
  const makeTasksOf = (ids: readonly string[], nodeId: string | undefined, position: DrawingPosition): (() => void) | null => {
    if (nodeId === undefined || taskableItems(map, ids).length === 0) return null
    return () => useMapDialogsStore.getState().openMakeTasks({ mapId: map.id, ids, back: { nodeId, position } })
  }

  const selectionEntries = (): MenuEntry[] => {
    const ids = [...shownSelection]
    const typed = typedSelection()
    const notesOnly = onlyNotesSelected(typed)
    return [
      ...makeTasksEntries(makeTasksOf(ids, ids[0], { selected: ids })),
      ...(notesOnly ? [{ kind: 'item', label: 'Group into a box', kbd: formatShortcut('Mod-G'), onSelect: groupSelection } satisfies MenuEntry] : []),
      // Objects go to another map only.
      ...(typed.length === ids.length || store().maps.length > 1 ? [{ kind: 'item', label: 'Move to…', onSelect: () => setMoveIds(ids) } satisfies MenuEntry] : []),
      ...alignEntries(ids.length, alignApi.align, alignApi.distribute),
      ...(typed.length > 0
        ? [
          { kind: 'item', label: 'Type', children: kindEntries(typed, null, kinds), childrenWidth: 200 } satisfies MenuEntry,
          statusEntry(map.nodes.filter((n) => typed.includes(n.id))),
          { kind: 'item', label: 'Color', children: colorEntries(typed, selectionColor(typed), openNodeColor), childrenWidth: 200 } satisfies MenuEntry,
        ]
        : []),
      { kind: 'separator' },
      { kind: 'item', label: 'Duplicate', kbd: formatShortcut('Mod-D'), onSelect: () => dupExportApi.duplicate(ids) },
      pictureEntry(ids),
      { kind: 'separator' },
      {
        kind: 'item',
        label: 'Remove',
        icon: <TrashIcon />,
        danger: true,
        onSelect: () => {
          store().edit(`Removed ${plural(ids.length, 'item')}`, (doc) => ids.reduce<MapDoc>((d, id) => removeNode(d, id), doc))
          setSelection(new Set())
        },
      },
    ]
  }

  /**
   * The color picker of parts and notes `ids` (the app's, with Same as type
   * first): under the selection bar's Color button while it shows, else at
   * the first thing.
   */
  function openNodeColor(ids: readonly string[]) {
    const world = worldRef.current
    const vp = viewportRef.current
    const first = ids[0]
    setNodeColorFor({
      ids,
      find: () => vp?.querySelector<HTMLElement>(`[${SELECTION_BAR_ATTR}]:not([hidden]) [data-action="color"]`)
        ?? (first !== undefined ? world?.querySelector<HTMLElement>(`[${NODE_ATTR}="${quote(first)}"]`) : null)
        ?? null,
    })
  }

  /** The selection's menu (several) or the one thing's, at a point: what the bar's More… and a right-click on the bar open. */
  const openSelectionMenu = (x: number, y: number, byKey: boolean) => {
    const sel = latest.current.selection
    const only = sel.size === 1 ? [...sel][0] : undefined
    if (only !== undefined) setMenu({ kind: 'item', id: only, x, y, byKey })
    else if (sel.size > 1) setMenu({ kind: 'selection', x, y })
  }

  /**
   * Node `node`'s menu (`byKey`: Connect to… names the other end in a picker,
   * as Shift+F10's menu does); `collapse` adds Collapse / Expand before
   * Remove for a node with children, as its chevron does (the palette's).
   */
  /**
   * A timeline's menu: Boxes shown › (a check row per top-level box, then
   * Notes when the map has any; each toggle one step) and Remove (the object
   * alone; the items stay as they are). Its name is typed in place.
   */
  const timelineEntries = (node: MapNode, collapse = false): MenuEntry[] => {
    const shows = showsOf(node)
    return [
      { kind: 'item', label: 'Boxes shown', children: shows, childrenWidth: 240 },
      { kind: 'item', label: 'Scale', children: scaleOf(node) },
      ...(collapse ? [{ kind: 'item', label: node.folded ? 'Expand' : 'Collapse', onSelect: () => store().setNodeFolded(node.id, !node.folded) } satisfies MenuEntry] : []),
      { kind: 'separator' },
      { kind: 'item', label: 'Duplicate', kbd: formatShortcut('Mod-D'), onSelect: () => dupExportApi.duplicate([node.id]) },
      pictureEntry([node.id]),
      { kind: 'separator' },
      { kind: 'item', label: 'Remove', icon: <TrashIcon />, danger: true, kbd: formatShortcut('Mod-Shift-Backspace'), onSelect: () => { store().removeNode(node.id) } },
    ]
  }

  /**
   * A chart's menu: its six picks (`map-chart-menu`), each naming its choice
   * and opening its rows, Axes… after Up, Corner names › at 2 by 2 (a row
   * puts the caret in that corner, so its name is typed where it sits), then
   * Duplicate, Copy and Save as picture, and Remove (the object alone; its
   * table stays as it is). Its name is typed in place.
   */
  const chartEntries = (node: MapNode, collapse = false): MenuEntry[] => [
    ...chartMenuEntries(
      map,
      kids,
      node,
      () => setBandsFor({ id: node.id }),
      () => setAxesFor({ id: node.id }),
      (index) => setCornerFor({ id: node.id, index, token: ++cornerAsks }),
      () => viewCreateApi.table(node.id),
    ),
    ...(collapse ? [{ kind: 'item', label: node.folded ? 'Expand' : 'Collapse', onSelect: () => store().setNodeFolded(node.id, !node.folded) } satisfies MenuEntry] : []),
    { kind: 'separator' },
    { kind: 'item', label: 'Duplicate', kbd: formatShortcut('Mod-D'), onSelect: () => dupExportApi.duplicate([node.id]) },
    pictureEntry([node.id]),
    { kind: 'separator' },
    { kind: 'item', label: 'Remove', icon: <TrashIcon />, danger: true, kbd: formatShortcut('Mod-Shift-Backspace'), onSelect: () => { store().removeNode(node.id) } },
  ]

  const chartNode = (id: string): MapNode | undefined => map.nodes.find((n) => n.id === id && n.role === 'chart')

  /**
   * A board's menu: its picks (`map-board-menu`), plus Duplicate, Copy/Save
   * as picture, and Remove.
   */
  const boardEntries = (node: MapNode, collapse = false): MenuEntry[] => [
    ...boardMenuEntries(map, kids, node, () => viewCreateApi.table(node.id)),
    ...(collapse ? [{ kind: 'item', label: node.folded ? 'Expand' : 'Collapse', onSelect: () => store().setNodeFolded(node.id, !node.folded) } satisfies MenuEntry] : []),
    { kind: 'separator' },
    { kind: 'item', label: 'Duplicate', kbd: formatShortcut('Mod-D'), onSelect: () => dupExportApi.duplicate([node.id]) },
    pictureEntry([node.id]),
    { kind: 'separator' },
    { kind: 'item', label: 'Remove', icon: <TrashIcon />, danger: true, kbd: formatShortcut('Mod-Shift-Backspace'), onSelect: () => { store().removeNode(node.id) } },
  ]

  const boardNode = (id: string): MapNode | undefined => map.nodes.find((n) => n.id === id && n.role === 'board')

  /** A comparison's menu: its picks (`map-compare-menu`), plus Duplicate, Copy/Save as picture, and Remove, as a board's. */
  const compareEntries = (node: MapNode, collapse = false): MenuEntry[] => [
    ...compareMenuEntries(map, kids, node, () => viewCreateApi.table(node.id)),
    ...(collapse ? [{ kind: 'item', label: node.folded ? 'Expand' : 'Collapse', onSelect: () => store().setNodeFolded(node.id, !node.folded) } satisfies MenuEntry] : []),
    { kind: 'separator' },
    { kind: 'item', label: 'Duplicate', kbd: formatShortcut('Mod-D'), onSelect: () => dupExportApi.duplicate([node.id]) },
    pictureEntry([node.id]),
    { kind: 'separator' },
    { kind: 'item', label: 'Remove', icon: <TrashIcon />, danger: true, kbd: formatShortcut('Mod-Shift-Backspace'), onSelect: () => { store().removeNode(node.id) } },
  ]

  const compareNode = (id: string): MapNode | undefined => map.nodes.find((n) => n.id === id && n.role === 'comparison')

  /** The rows of one pick of comparison `id` (its bar's menus, a pick named in its empty state, and a column's name: its best value). */
  const comparePickRows = (id: string, pick: ComparePick, column?: string): MenuEntry[] => {
    const node = compareNode(id)
    return node ? comparePickEntries(map, kids, node, pick, () => viewCreateApi.table(id), column) : []
  }

  /** The rows of one pick of board `id` (its bar's menus, and a pick named in its empty state). */
  const boardPickRows = (id: string, pick: BoardPick): MenuEntry[] => {
    const node = boardNode(id)
    return node ? boardPickEntries(map, kids, node, pick, () => viewCreateApi.table(id)) : []
  }

  /** The rows of one pick of chart `id` (its bar's menus, and a pick named in its empty state). */
  const chartPickRows = (id: string, pick: ChartPick): MenuEntry[] => {
    const node = chartNode(id)
    return node ? chartPickEntries(map, kids, node, pick, () => setBandsFor({ id }), () => viewCreateApi.table(id)) : []
  }

  /** Timeline `id`'s Boxes shown › rows (its bar's Boxes shown menu). */
  const showsEntries = (id: string): MenuEntry[] => {
    const node = map.nodes.find((n) => n.id === id)
    return node ? showsOf(node) : []
  }

  /**
   * Timeline `node`'s Scale rows: Fit all dates or a scale (the one it has, checked), then Today. A scale picked
   * while it fitted its dates opens on today when its dates reach round today, else on its first date; picked over
   * another, it keeps its first day. Each one step.
   */
  const scaleOf = (node: MapNode): MenuEntry[] => {
    const weekStartsOn = useSettingsStore.getState().weekStartsOn
    const today = new Date()
    const span = node.span
    const pick = (scale: MapTimelineScale) => {
      const groups = timelineGroups(map, node, (n) => datesByNode.get(n.id) ?? null)
      store().setTimelineSpan(node.id, span ? { scale, start: span.start } : openingSpan(groups, scale, today, weekStartsOn) ?? spanAt(scale, today, weekStartsOn))
    }
    return [
      { kind: 'item', label: 'Fit all dates', radio: true, checked: span === undefined, onSelect: () => { store().setTimelineSpan(node.id, null) } },
      ...TIMELINE_SCALES.map(({ scale, label }): MenuEntry => ({ kind: 'item', label, radio: true, checked: span?.scale === scale, onSelect: () => pick(scale) })),
      { kind: 'separator' },
      {
        kind: 'item',
        label: 'Today',
        disabled: span === undefined,
        title: span === undefined ? 'Fit all dates shows every date' : undefined,
        onSelect: () => { if (span) store().setTimelineSpan(node.id, spanAt(span.scale, today, weekStartsOn)) },
      },
    ]
  }

  /** A check row per top-level box, then Notes when the map has any; each toggle one step. */
  const showsOf = (node: MapNode): MenuEntry[] => {
    const { parts, loose } = timelineChoices(map, node)
    const shows: MenuEntry[] = [
      ...parts.map(({ node: part, on }): MenuEntry => ({
        kind: 'item',
        label: part.text.trim() || 'Box',
        checkbox: true,
        checked: on,
        keepOpen: true,
        onSelect: () => { store().setTimelineShown(node.id, { part: part.id }, !on) },
      })),
      ...(loose ? [{ kind: 'item', label: LOOSE_NOTES, checkbox: true, checked: loose.on, keepOpen: true, onSelect: () => { store().setTimelineShown(node.id, 'loose', !loose.on) } } satisfies MenuEntry] : []),
    ]
    return shows.length > 0 ? shows : [{ kind: 'item', label: 'No boxes yet', disabled: true }]
  }

  /**
   * A part on the canvas made a loose item: the note keeps the box's width
   * (held in its limits), so it is about as tall as the box was and nothing
   * pushes it off the screen; if it ends out of view all the same, it is
   * brought into view.
   */
  const makeLooseNote = (node: MapNode) => {
    const w = clampNodeWidth(sizeOf(node.id).w)
    store().edit(`Made ${quoted(node.text)} a note`, (d) => setNodeWidth(setNodeRole(d, node.id, 'item'), node.id, w))
    // Once it is drawn, settled and its glide over: into view if it is not.
    window.setTimeout(() => intoView(node.id), 400)
  }

  /**
   * Show as › for a box or a note on the canvas: Box, Note, Table and Comparison (a box inside a box: no Note, and
   * Comparison only where its boxes are drawn side by side), then Number the items. Comparison makes the box a table with
   * a comparison that reads it; a table, and a box drawn side by side, has it as Comparison beside it. None for a task, an object or a heading row of a table.
   */
  const showAsOf = (node: MapNode): MenuEntry[] | undefined => {
    const loose = isCanvasTop(node.id) && node.parentId === null
    if (isMapObjectRole(node.role) || taskByNode.has(node.id) || (node.role === 'item' && !loose) || gridOwnerOf(map, node.id) !== null) return undefined
    const beside = node.form !== 'grid' && (node.form === 'comparison' || sideBySide(node, kids.get(node.id) ?? [], kinds))
    const current: BoxForm = node.role === 'item' ? 'note' : node.form === 'grid' ? 'table' : beside ? 'comparison' : 'box'
    const forms: BoxForm[] = ['box', ...(loose ? ['note' as const] : []), 'table', ...((loose && node.form !== 'grid') || beside ? ['comparison' as const] : [])]
    return formEntries(forms, current, (form) => {
      if (form === 'comparison') viewCreateApi.compareBox(node.id)
      else if (form === 'note' && !beside) pickApi.looseNote(node)
      else store().showAs(node.id, form, beside)
    }, [
      ...(node.form === 'grid' || beside ? [{ kind: 'item', label: 'Comparison beside it', icon: <CompareGlyph />, onSelect: () => viewCreateApi.compareBox(node.id) } satisfies MenuEntry] : []),
      ...(node.role === 'part' || kids.has(node.id) ? [numberEntry(node)] : []),
    ])
  }

  const itemEntries = (node: MapNode, byKey: boolean, collapse = false, boardId?: string, restoreColId?: string): MenuEntry[] => {
    if (node.role === 'timeline') return timelineEntries(node, collapse)
    if (node.role === 'chart') return chartEntries(node, collapse)
    if (node.role === 'board') return boardEntries(node, collapse)
    if (node.role === 'comparison') return compareEntries(node, collapse)
    const entries = itemMenuEntries(node, map, kinds, api.openNotes, {
      start: (arrow) => lineApi.start(node.id, arrow, byKey),
      lines: lineEntries(map, node.id, lineActions),
    }, {
      isTask: taskByNode.has(node.id),
      hasNotes: notesByNode.has(node.id),
      openTask: () => { const task = taskByNode.get(node.id); if (task?.live) openTask(task.id) },
      makeTask: () => useMapDialogsStore.getState().openMakeTask(map.id, node.id),
      addTasks: () => useMapDialogsStore.getState().openAddTasks(map.id, { parentId: node.id }),
    }, openDates, showAsOf(node), openNodeColor).map((entry) => {
      if (entry.kind !== 'item' || !isCanvasTop(node.id)) return entry
      // A box or note on the canvas is removed by Delete once selected (the long key is a line's, being typed in).
      if (entry.label === 'Remove') return { ...entry, kbd: 'Del' }
      return entry
    })
    if (restoreColId !== undefined) {
      entries.unshift(
        { kind: 'item', label: 'Restore column formula', onSelect: () => { store().setCell(node.id, restoreColId, '') } },
        { kind: 'separator' },
      )
    }
    if (node.role === 'part' && topOf(node.id)?.at && !gridOwnerOf(map, node.id)) {
      entries.splice(1, 0, { kind: 'item', label: 'Focus on box', icon: <FocusGlyph />, onSelect: () => pickApi.focus(node.id) })
    }
    // Linked views created directly from a table or top-level box.
    const isTable = node.role === 'part' && node.form === 'grid' && gridOwnerOf(map, node.id) === null
    const isTopBox = node.role === 'part' && node.parentId === null && node.at !== undefined
    if (isTable || isTopBox) {
      const view = (label: string, icon: ReactNode, create: () => void): MenuEntry => ({ kind: 'item', label, ariaLabel: `Create ${label.toLowerCase()}`, icon, onSelect: create })
      entries.splice(-2, 0, {
        kind: 'item',
        label: 'New view',
        childrenWidth: 180,
        children: [
          ...(isTable
            ? [
              view('Chart', <ToolIcon tool="chart" />, () => viewCreateApi.chart(node.id)),
              view('Comparison', <CompareGlyph />, () => viewCreateApi.compare(node.id)),
            ]
            : []),
          view('Board', <ToolIcon tool="board" />, () => viewCreateApi.board(node.id)),
          ...(isTopBox ? [view('Timeline', <ToolIcon tool="timeline" />, () => viewCreateApi.timeline(node.id))] : []),
        ],
      })
    }
    if (isCanvasTop(node.id)) {
      const topActions: MenuEntry[] = [
        { kind: 'separator' },
        { kind: 'item', label: 'Duplicate', kbd: formatShortcut('Mod-D'), onSelect: () => dupExportApi.duplicate([node.id]) },
        ...(isTable
          ? [{ kind: 'item' as const, label: 'Duplicate structure', onSelect: () => dupExportApi.duplicate([node.id], true) }]
          : []),
        pictureEntry([node.id]),
      ]
      entries.splice(-2, 0, ...topActions)
    }
    // A row of a table a board draws: its lanes, before Move to… (another box).
    const lanes = cardMoveEntry(map, kids, node, boardId)
    if (lanes) entries.splice(-2, 0, lanes)
    if (!isCanvasTop(node.id) && gridOwnerOf(map, node.id) === null) {
      const siblings = node.parentId === null ? outlineTop(map).unsorted : outlineSiblings(map, node)
      if (siblings[0]?.id !== node.id) entries.splice(-2, 0, {
        kind: 'item', label: 'Indent', kbd: 'Tab', onSelect: () => pickApi.depth(node, false),
      })
      if (node.parentId !== null) entries.splice(-2, 0, {
        kind: 'item', label: 'Outdent', kbd: formatShortcut('Shift-Tab'), onSelect: () => pickApi.depth(node, true),
      })
    }
    entries.splice(-2, 0, { kind: 'item', label: 'Move to…', onSelect: () => setMoveIds([node.id]) })
    // The palette (`collapse`) lists every one.
    if (!collapse) return shortMenu(entries)
    if (!kids.has(node.id)) return entries
    const fold: MenuEntry = { kind: 'item', label: node.folded ? 'Expand' : 'Collapse', onSelect: () => store().setNodeFolded(node.id, !node.folded) }
    return [...entries.slice(0, -2), fold, ...entries.slice(-2)]
  }

  /** What the selection of items offers (its bar, its menu, the palette): each over all of them, one step. */
  useLayoutEffect(() => {
    pickHandlers.current = {
      focus: focusBox,
      depth: changeDepth,
      looseNote: makeLooseNote,
      group: () => {
        if (!picks) return
        const at = freePlaceInView(300, 160)
        setPicks(null)
        const id = run('Grouped items into a box', (doc) => groupRows(doc, picks.ids, at), true)
        if (id) requestAnimationFrame(() => intoView(id))
      },
      openType: (b) => { if (picks) setKindFor({ ids: [...picks.ids], anchor: b, fromBar: true, back: picks.head }) },
      openDates: (b) => {
        if (!picks) return
        const [first, ...rest] = picks.ids.filter((id) => !taskByNode.has(id))
        if (first === undefined) return
        const anchor = b ?? worldRef.current?.querySelector<HTMLElement>(`[${NODE_ATTR}="${quote(first)}"]`)
          ?? unsortedRef.current?.querySelector<HTMLElement>(`[${NODE_ATTR}="${quote(first)}"]`)
        if (anchor) setDatesFor({ id: first, others: rest, anchor, back: { item: picks.head } })
      },
      remove: () => { if (picks) removePicks(picks) },
    }
  })
  /**
   * Compare rows for picked items `ids`: two or more rows of one table, each under no other row of it, compared side
   * by side beside it. Null for anything else.
   */
  const compareRowsOf = (ids: readonly string[]): (() => void) | null => {
    if (ids.length < 2) return null
    const owner = gridOwnerOf(map, ids[0] ?? '')
    const table = owner === null ? undefined : map.nodes.find((n) => n.id === owner)
    if (!table) return null
    const options = new Set(optionRows(kids, table).map((n) => n.id))
    if (!ids.every((id) => options.has(id))) return null
    return () => viewCreateApi.compare(table.id, ids)
  }
  const pickActions = picks
    ? {
      ...pickApi,
      move: () => setMoveIds(picks.ids),
      compare: compareRowsOf(picks.ids),
      makeTasks: makeTasksOf(picks.ids, picks.head, { picks }),
      ids: picks.ids,
      nodes: map.nodes.filter((n) => picks.ids.includes(n.id)),
      kinds,
      kindOf: (id: string) => map.nodes.find((n) => n.id === id)?.kindId,
      dated: picks.ids.filter((id) => !taskByNode.has(id)),
      typeOpen: kindFor !== null && kindFor.back === picks.head && kindFor.ids.length > 1,
      menuOpen: menu?.kind === 'items',
    }
    : null

  // ── The palette ────────────────────────────────────────────────────────

  /**
   * The palette's commands from the canvas: the selection's menu (several
   * selected), else the current item's — the one that had the caret, or the
   * one node selected — then New Box, New Note, New Timeline, New Chart and New Unsorted Item.
   */
  const paletteEntries = (cur: MapCurrentItem | null): MapPaletteEntry[] => {
    const out: MapPaletteEntry[] = []
    const toPage = () => rootRef.current?.focus({ preventScroll: true })
    const line = lineSelected ? map.links.find((l) => l.id === lineSelected) : undefined
    if (line && !(cur?.mapId === map.id && cur.nodeId)) {
      // The line selected: its menu (Style, Ends, Color…, Edit label…, Reverse, Remove).
      out.push(...menuToPalette(linkMenuEntries(line, lineActions(line.id)), `line-${line.id}`, toPage))
    } else if (shownSelection.size > 1) {
      out.push(...menuToPalette(selectionEntries(), 'selection', toPage))
    } else if (pickActions && picks) {
      out.push(...menuToPalette(pickMenuEntries(pickActions), 'items', () => edit(picks.head)))
    } else {
      const caretId = cur?.mapId === map.id ? cur.nodeId : null
      const id = caretId ?? [...shownSelection][0]
      const node = id === undefined ? undefined : map.nodes.find((n) => n.id === id)
      if (node) out.push(...menuToPalette(itemEntries(node, true, true), `item-${node.id}`, caretId !== null ? () => edit(node.id) : toPage))
    }
    out.push(
      { id: 'new-part', name: 'New Box', run: () => newInView('part') },
      { id: 'new-note', name: 'New Note', run: () => newInView('item') },
      { id: 'new-timeline', name: 'New Timeline', run: () => newTimelineAt(freePlaceInView(NEW_TIMELINE_SIZE.w, NEW_TIMELINE_SIZE.h)) },
      { id: 'new-chart', name: 'New Chart', run: () => { const size = newChartSize(); newChartAt(freePlaceInView(size.w, size.h)) } },
      { id: 'new-board', name: 'New Board', run: () => { const size = newBoardSize(); newBoardAt(freePlaceInView(size.w, size.h)) } },
      { id: 'new-comparison', name: 'New Comparison…', run: () => setCompare({ at: freePlaceInView(470, 155) }) },
      { id: 'new-unsorted', name: 'New Unsorted Item', run: openNewItem },
    )
    if (focus) out.push({ id: 'exit-focus', name: 'Exit Focus', run: exitFocus })
    return out
  }
  // The current item: the one whose words have the caret, or whose grid cell (or value in a comparison) is selected.
  useMapPalette(rootRef, map.id, (el) => el.closest(`[${FIELD_ATTR}]`)?.getAttribute(FIELD_ATTR) ?? (el.closest(`[${GRID_CELL_ATTR}]`) ? nodeIdOf(el) : el.closest(`[${COMPARE_VALUE_ATTR}]`)?.getAttribute(COMPARE_OPTION_ATTR) ?? null), paletteEntries)

  const menuNode = menu?.kind === 'item' ? map.nodes.find((n) => n.id === menu.id) : undefined
  const axesChart = axesFor ? chartNode(axesFor.id) : undefined
  const axesTable = axesChart?.reads !== undefined ? map.nodes.find((n) => n.id === axesChart.reads && n.role === 'part' && n.form === 'grid') : undefined
  const axesCols = axesTable ? columnsOf(axesTable) : []
  const axesXCol = axesChart?.chart?.x !== undefined ? axesCols.find((c) => c.id === axesChart.chart?.x) ?? null : null
  const axesYCol = axesChart?.chart?.y !== undefined ? axesCols.find((c) => c.id === axesChart.chart?.y) ?? null : null
  const menuLine = menu?.kind === 'line' || menu?.kind === 'lineStyle' || menu?.kind === 'lineEnds' ? map.links.find((l) => l.id === menu.id) : undefined
  const selectedLineObj = lineSelected ? map.links.find((l) => l.id === lineSelected) : undefined

  /** The selected line's bar: Style, Ends, Color, Label, Reverse, Remove — each as its menu entry does. */
  const lineBarItems = (id: string): ActionBarItem[] => {
    const link = map.links.find((l) => l.id === id)
    const look = link ? linkLook(link) : null
    const below = (b: HTMLElement) => b.getBoundingClientRect()
    return [
      { id: 'style', label: 'Style', popup: 'menu', icon: <LineStyleGlyph style={look?.style ?? 'dashed'} />, onPress: (b) => setMenu({ kind: 'lineStyle', id, x: below(b).left, y: below(b).bottom + 4 }) },
      { id: 'ends', label: 'Ends', popup: 'menu', icon: <LineEndsGlyph ends={look?.ends ?? 'none'} />, onPress: (b) => setMenu({ kind: 'lineEnds', id, x: below(b).left, y: below(b).bottom + 4 }) },
      { id: 'color', label: 'Color', popup: 'dialog', icon: <LineColorGlyph color={look?.color ?? null} />, onPress: () => openColor(id) },
      { id: 'label', label: 'Label', popup: 'dialog', icon: <PencilIcon />, onPress: () => editLabel(id), divided: true },
      { id: 'reverse', label: 'Reverse', icon: <ReverseGlyph />, onPress: () => { store().reverseLink(id) } },
      {
        id: 'remove',
        label: 'Remove',
        icon: <TrashIcon />,
        danger: true,
        divided: true,
        onPress: () => removeLine(id),
      },
    ]
  }

  const clearMulti = () => {
    setPicks(null)
    setSelection(new Set())
    rootRef.current?.focus({ preventScroll: true })
  }
  const barHandlers = useRef<{ more: typeof openSelectionMenu; remove: () => void; group: () => void; clear: () => void } | null>(null)
  useLayoutEffect(() => { barHandlers.current = { more: openSelectionMenu, remove: removeSelection, group: groupSelection, clear: clearMulti } })
  // Stable for the bar built in render: each call goes to this render's handler.
  const [barApi] = useState(() => ({
    more: (x: number, y: number, byKey: boolean) => barHandlers.current?.more(x, y, byKey),
    remove: () => barHandlers.current?.remove(),
    group: () => barHandlers.current?.group(),
    clear: () => barHandlers.current?.clear(),
  }))

  /** A task item's bar's Open (the task menu's word for it): the task details, as a double-click opens them. */
  const openTaskItem = (id: string): ActionBarItem => ({
    id: 'open',
    label: 'Open',
    shortcut: 'F2',
    icon: <OpenIcon />,
    onPress: () => {
      const task = taskByNode.get(id)
      if (task?.live) openTask(task.id)
    },
  })

  /**
   * The selection's bar: a visible place for what its menu holds (no action
   * of its own). One part: Type, Color, Dates, Link, More…; one note: Type,
   * Color, Dates, Link, Make a task, More… (a task note: no Dates, no Make a
   * task — they are its task's — and Open). Several share the tools' slot
   * with Group, Move to…, Type and More… where applicable. More… opens the menu a
   * right-click would, at the bar.
   */
  const selectionBarItems = (): { label: string; items: ActionBarItem[] } | null => {
    const ids = [...shownSelection]
    if (ids.length === 0) return null
    const below = (b: HTMLElement) => b.getBoundingClientRect()
    const typed = typedSelection()
    const only = ids.length === 1 ? map.nodes.find((n) => n.id === ids[0]) : undefined
    const typeOf = only ? kinds.find((k) => k.id === only.kindId) : undefined
    const typeItem: ActionBarItem = {
      id: 'type',
      label: 'Type',
      popup: 'menu',
      expanded: kindFor !== null && kindFor.fromBar === true,
      icon: typeOf ? <span style={{ color: typeOf.color, display: 'inline-flex' }}><MapKindMark kind={typeOf} /></span> : <TypeGlyph />,
      onPress: (b) => setKindFor({ ids: typed, anchor: b, fromBar: true }),
    }
    const colorItem: ActionBarItem = {
      id: 'color',
      label: 'Color',
      popup: 'dialog',
      expanded: nodeColorFor !== null,
      // The color they show (their own, else their type's) while they share one.
      icon: <LineColorGlyph color={shownColor(typed)} />,
      onPress: () => openNodeColor(typed),
    }
    const moreItem: ActionBarItem = {
      id: 'more',
      label: 'More…',
      shortcut: formatShortcut('Shift-F10'),
      popup: 'menu',
      expanded: menu?.kind === 'item' || menu?.kind === 'selection',
      icon: <MoreIcon />,
      divided: true,
      onPress: (b, byKey) => barApi.more(below(b).left, below(b).bottom + 4, byKey),
    }
    const removeItem: ActionBarItem = { id: 'remove', label: 'Remove', shortcut: 'Del', icon: <TrashIcon />, danger: true, onPress: () => barApi.remove() }
    if (only?.role === 'timeline') {
      return {
        label: 'Timeline',
        items: [
          { id: 'shows', label: 'Boxes shown', popup: 'menu', expanded: menu?.kind === 'shows', icon: <ShowsGlyph />, onPress: (b) => setMenu({ kind: 'shows', id: only.id, x: below(b).left, y: below(b).bottom + 4 }) },
          { id: 'scale', label: 'Scale', popup: 'menu', expanded: menu?.kind === 'scale', icon: <ScaleGlyph />, onPress: (b) => setMenu({ kind: 'scale', id: only.id, x: below(b).left, y: below(b).bottom + 4 }) },
          { ...removeItem, divided: true },
        ],
      }
    }
    if (only?.role === 'chart') {
      return {
        label: 'Chart',
        items: [
          ...chartBarItems(
            menu?.kind === 'chart' && menu.id === only.id
              ? menu.pick
              : bandsFor?.id === only.id
                ? 'bands'
                : axesFor?.id === only.id
                  ? 'axes'
                  : null,
            (pick, b) => setMenu({ kind: 'chart', id: only.id, pick, x: below(b).left, y: below(b).bottom + 4 }),
            () => setAxesFor({ id: only.id }),
          ),
          { ...removeItem, divided: true },
        ],
      }
    }
    if (only?.role === 'board') {
      return {
        label: 'Board',
        items: [
          ...boardBarItems(menu?.kind === 'board' && menu.id === only.id ? menu.pick : null, (pick, b) => setMenu({ kind: 'board', id: only.id, pick, x: below(b).left, y: below(b).bottom + 4 })),
          { ...removeItem, divided: true },
        ],
      }
    }
    if (only?.role === 'comparison') {
      return {
        label: 'Comparison',
        items: [
          ...compareBarItems(menu?.kind === 'compare' && menu.id === only.id ? menu.pick : null, (pick, b) => setMenu({ kind: 'compare', id: only.id, pick, x: below(b).left, y: below(b).bottom + 4 })),
          { ...removeItem, divided: true },
        ],
      }
    }
    if (only) {
      const isTask = taskByNode.has(only.id)
      const isNote = only.role === 'item'
      return {
        label: isNote ? 'Note' : 'Box',
        items: [
          typeItem,
          colorItem,
          ...(!isTask ? [{ id: 'dates', label: 'Dates…', popup: 'dialog', icon: <CalendarIcon />, onPress: () => openDates(only.id) } satisfies ActionBarItem] : []),
          { id: 'link', label: 'Connect to…', icon: <LinkIcon size={14} />, onPress: (_b, byKey) => lineApi.start(only.id, false, byKey) },
          ...(isNote && !isTask ? [{ id: 'task', label: 'Make a task', icon: <CheckCircleIcon />, onPress: () => useMapDialogsStore.getState().openMakeTask(map.id, only.id) } satisfies ActionBarItem] : []),
          ...(isTask ? [openTaskItem(only.id)] : []),
          moreItem,
        ],
      }
    }
    const notesOnly = onlyNotesSelected(typed)
    return {
      label: 'Selection',
      items: [
        ...(typed.length === ids.length || store().maps.length > 1 ? organizeActions(notesOnly ? barApi.group : null, () => setMoveIds(ids)) : []),
        ...(typed.length > 0 ? [typeItem] : []),
        moreItem,
      ],
    }
  }
  /** Line `id`'s label as drawn (client pixels), else a small box round its middle. */
  const lineBox = (id: string): ClientBox | null => {
    const world = worldRef.current
    const label = world?.querySelector<HTMLElement>(`[${LINK_LABEL_ATTR}="${quote(id)}"]:not([hidden])`)
    if (label) return label.getBoundingClientRect()
    const mid = world?.querySelector<HTMLElement>(`[data-map-link-mid="${quote(id)}"]`)?.getBoundingClientRect()
    return mid ? { left: mid.left - 9, top: mid.top - 9, right: mid.left + 9, bottom: mid.top + 9 } : null
  }

  /**
   * Where the bar of item `id` is placed for: on the canvas, its outermost
   * top-level part or note (the selection bar's slot, so it stays put as the
   * caret moves down a list and covers none of its rows); in Unsorted, its
   * line's height at the strip's left edge (the bar sits beside the strip).
   */
  const itemBarBox = (id: string): ClientBox | null => {
    const t = topOf(id)
    if (t?.at !== undefined) return boxOfTops(worldRef.current, [t.id])
    const strip = unsortedRef.current
    const row = strip?.querySelector<HTMLElement>(`[${NODE_ATTR}="${quote(id)}"]`)
    if (!strip || !row) return null
    const s = strip.getBoundingClientRect()
    const r = row.getBoundingClientRect()
    return { left: s.left, right: s.left, top: r.top, bottom: r.bottom }
  }

  /**
   * The bar of the item being typed in — an item in a part or a note, a
   * part in a part, a grid row's Item cell, an Unsorted line (never a part,
   * note or timeline on the canvas itself, which have the selection's bar) —
   * in its top-level thing's selection-bar slot, or beside the Unsorted strip:
   * Type · Dates… · Connect to… · Make a task · More…, leaving out what does
   * not apply as the menu does. Each does what its menu entry does.
   */
  const itemBarItems = (node: MapNode): ActionBarItem[] => {
    const isTask = taskByNode.has(node.id)
    const typeOf = kinds.find((k) => k.id === node.kindId)
    const below = (b: HTMLElement) => b.getBoundingClientRect()
    return [
      {
        id: 'type',
        label: 'Type',
        popup: 'menu',
        expanded: kindFor?.back === node.id,
        icon: typeOf ? <span style={{ color: typeOf.color, display: 'inline-flex' }}><MapKindMark kind={typeOf} /></span> : <TypeGlyph />,
        onPress: (b) => setKindFor({ ids: [node.id], anchor: b, fromBar: true, back: node.id }),
      },
      ...(!isTask ? [{ id: 'dates', label: 'Dates…', popup: 'dialog', icon: <CalendarIcon />, onPress: () => openDates(node.id, { item: node.id }) } satisfies ActionBarItem] : []),
      { id: 'link', label: 'Connect to…', icon: <LinkIcon size={14} />, onPress: (_b, byKey) => lineApi.start(node.id, false, byKey) },
      ...(node.role === 'item' && !isTask ? [{ id: 'task', label: 'Make a task', icon: <CheckCircleIcon />, onPress: () => useMapDialogsStore.getState().openMakeTask(map.id, node.id) } satisfies ActionBarItem] : []),
      ...(isTask ? [openTaskItem(node.id)] : []),
      {
        id: 'more',
        label: 'More…',
        shortcut: formatShortcut('Shift-F10'),
        popup: 'menu',
        expanded: menu?.kind === 'item' && menu.id === node.id,
        icon: <MoreIcon />,
        divided: true,
        onPress: (b, byKey) => setMenu({ kind: 'item', id: node.id, x: below(b).left, y: below(b).bottom + 4, byKey }),
      },
    ]
  }

  const labelLine = labelFor ? map.links.find((l) => l.id === labelFor.id) : undefined
  const notesNode = notesFor ? map.nodes.find((n) => n.id === notesFor.id) : undefined
  const kindNodes = kindFor ? map.nodes.filter((n) => kindFor.ids.includes(n.id)) : []
  const scaleNode = menu?.kind === 'scale' ? map.nodes.find((n) => n.id === menu.id && n.role === 'timeline') : undefined

  const lifting = lifted.size > 0
  // The item whose words have the caret (or whose bar has the focus), when it is one the item bar is for; with
  // items selected, the one last clicked.
  const itemBarNode = (() => {
    // A Type list opened from the bar takes the focus from the words: the bar stays under it, its button the list's anchor.
    const id = picks?.head ?? editing?.id ?? itemBarHold ?? kindFor?.back ?? null
    const node = id === null ? undefined : map.nodes.find((n) => n.id === id)
    if (!node || isMapObjectRole(node.role)) return undefined
    const t = topOf(node.id)
    return node.parentId !== null || t?.at === undefined ? node : undefined
  })()
  const itemBarTop = itemBarNode ? (topOf(itemBarNode.id)?.at !== undefined ? (topOf(itemBarNode.id)?.id ?? UNSORTED_KEY) : UNSORTED_KEY) : UNSORTED_KEY
  // Multi-selection actions occupy the tool slot so they stay reachable across boxes.
  const itemBar = itemBarNode && !pickActions && !lifting && marquee === null && !linking && toolDrag === null && tool === 'select' && (typingRest || itemBarHold !== null || kindFor?.back !== undefined)
    ? { node: itemBarNode, items: itemBarItems(itemBarNode), label: itemBarNode.role === 'part' ? 'Box' : 'Item' }
    : null
  // The selection's bar: hidden while dragging, nudging, resizing, typing, drawing a box, making a line or placing a thing.
  const bar = !lifting && !nudging && resizing === null && !colResizing && editing === null && marquee === null && !linking && toolDrag === null && tool === 'select'
    ? selectionBarItems()
    : null
  const multi = !lifting && !marquee && !linking && !toolDrag && tool === 'select' && picks && pickActions
    ? { label: 'Items', attr: ITEM_BAR_ATTR, count: picks.ids.length, items: pickBarItems(pickActions) }
    : bar && shownSelection.size > 1
      ? { ...bar, attr: SELECTION_BAR_ATTR, count: shownSelection.size }
      : null
  const dots = 24 * view.zoom
  const handHeld = tool === 'hand' || spaceHeld
  const placing = tool === 'part' || tool === 'note' || tool === 'table' || tool === 'timeline' || tool === 'chart' || tool === 'board' || tool === 'line'
  return (
    <CanvasContext.Provider value={state}>
      <div
        ref={viewportRef}
        className={[
          styles.viewport,
          panning ? styles.panning : '',
          lifting ? styles.dragging : '',
          linking || placing ? styles.picking : '',
          handHeld ? styles.hand : '',
          resizing !== null || colResizing ? styles.resizing : '',
        ].join(' ')}
        style={{ backgroundSize: `${dots}px ${dots}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
        {...{ [CANVAS_ATTR]: map.id, [CANVAS_TOOL_ATTR]: tool, [CANVAS_SPACE_ATTR]: spaceHeld ? '' : undefined }}
        data-focused-box={focus?.id}
        data-filtering={matches ? '' : undefined}
        onPaste={(e) => {
          const field = e.target
          if (e.defaultPrevented || !(field instanceof HTMLTextAreaElement)) return
          const id = field.getAttribute(FIELD_ATTR)
          const role = id ? nodeOf(id)?.role : undefined
          if (field !== newItemRef.current && (role === undefined || isMapObjectRole(role))) return
          const text = e.clipboardData.getData('text/plain')
          // Rows of a spreadsheet on a table's Item cell: rows of the table.
          const table = id ? nodeOf(gridOwnerOf(docNow(), id) ?? '') : undefined
          if (id && table && isTableText(text)) {
            e.preventDefault()
            const plan = planItemPaste(docNow(), table, id, text, { statuses: useStatusStore.getState().statuses, kinds })
            const { added } = plan.ok ? plan : {}
            if (!plan.ok || !added) {
              if (!plan.ok) useUndoStore.getState().notify(plan.error)
              return
            }
            setPicks(null)
            run(`Pasted ${plural(plan.rowCount, 'row')}`, (doc) => {
              const out = applyRowPaste(doc, added, plan.edits, plan.into)
              return { doc: out.doc, ...(out.last !== null ? { focus: { id: out.last, caret: out.doc.nodes.find((n) => n.id === out.last)?.text.length ?? 0 } } : {}) }
            }, true)
            return
          }
          const branches = parseOutlinePaste(text)
          if (!branches) return
          e.preventDefault()
          if (!id) return startUnsorted(text)
          setPicks(null)
          run('Pasted items', (doc) => pasteBranches(doc, id, branches, kinds), true)
        }}
        data-linking={linking ? '' : undefined}
        onPointerDown={(e) => {
          presses.current = 1
          clearFreshIfOutside(e.target)
          onPointerDown(e)
        }}
        onMouseDownCapture={(e) => { presses.current = e.detail }}
        onFocusCapture={(e) => clearFreshIfOutside(e.target)}
        // A pan's end makes no click of its own: what the drag started on (a row's words, a dot, a card, a chevron) is not clicked.
        onClickCapture={(e) => {
          if (!panned.current) return
          panned.current = false
          e.stopPropagation()
          e.preventDefault()
        }}
        onContextMenu={onContextMenu}
        onDoubleClick={onDoubleClick}
        onClick={(e) => {
          const label = (e.target as HTMLElement).closest(`[${LINK_LABEL_ATTR}]`)
          if (label) editLabel(label.getAttribute(LINK_LABEL_ATTR) ?? '')
        }}
      >
        {/* The canvas is drawn for the pointer: its boxes and notes take no Tab stop. Its first Tab stop, shown only
            while it has the focus (a skip link), opens the Outline, the same map line by line, its caret in the first line. */}
        <button
          type="button"
          className={styles.toOutline}
          data-canvas-to-outline=""
          onClick={() => {
            useMapsStore.getState().setView('outline')
            useMapDialogsStore.getState().focusFirstLine(map.id)
          }}
        >
          Keyboard or screen reader? Open the Outline
        </button>
        {focused && branch && (
          <div className={styles.focusBar} data-focus-bar="" onDoubleClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={exitFocus} data-tooltip="Exit focus · Esc">← Exit focus</button>
            <button type="button" className={styles.focusName} onClick={() => focusBox(focused.id)} data-tooltip="Center on box">{focused.text || 'Untitled box'}</button>
            {branch.related.length > 0 && (
              <MapPickMenu
                label="Connected items"
                text={`Connected (${branch.related.length})`}
                entries={branch.related.map((r) => ({
                  kind: 'item' as const,
                  label: r.label,
                  onSelect: () => useMapDialogsStore.getState().revealNode(map.id, r.id, true),
                }))}
              />
            )}
          </div>
        )}
        {map.nodes.length === 0 && !toolDrag && (
          <div className={styles.emptyHint} data-canvas-hint="">
            <p>Double-click anywhere to write a note, or just start typing to capture an item.</p>
            <p>Press B for a box, or paste notes you already have: each heading becomes a box.</p>
          </div>
        )}
        <div
          ref={worldRef}
          className={styles.world}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, '--map-inv-zoom': 1 / view.zoom } as CSSProperties}
          data-canvas-world=""
        >
          {top.placed.map((n) => <CanvasTop key={n.id} node={n} lifted={lifted.has(n.id)} />)}
          {objects.map((n) => <CanvasTop key={n.id} node={n} lifted={lifted.has(n.id)} />)}
          <CanvasLinks
            map={map}
            focusLines={matchingLines ?? branch?.lines}
            worldRef={worldRef}
            stripRef={unsortedRef}
            viewportRef={viewportRef}
            zoom={view.zoom}
            picking={linking}
            onStartLine={tool === 'select' && !spaceHeld ? startLineDrag : undefined}
            selectedLine={lineSelected}
            selectedNode={shownSelection.size === 1 ? ([...shownSelection][0] ?? null) : null}
            onStartReattach={tool === 'select' && !spaceHeld ? startReattach : undefined}
          />
          {labelSpot && <span className={styles.linkMid} style={{ left: labelSpot.x, top: labelSpot.y }} data-map-link-spot="" />}
          <CanvasGuides guides={resizeGuides.length > 0 ? resizeGuides : (dragUi?.guides ?? NO_GUIDES)} gaps={dragUi?.gaps ?? NO_GAPS} />
          {dragUi?.ghost && (
            <div className={`${styles.ghost} ${styles.note}`} style={{ left: dragUi.ghost.x, top: dragUi.ghost.y, width: dragUi.ghost.w }} data-canvas-ghost="">
              {taskByNode.get(dragUi.ghost.node.id)?.title ?? (dragUi.ghost.node.text || ' ')}
              {/* Several carried: how many go. */}
              {dragUi.ghost.count > 1 && <span className={styles.count} data-canvas-ghost-count="">{dragUi.ghost.count}</span>}
            </div>
          )}
          {toolDrag && (
            // A tool dragged out of the palette: where its thing would land.
            <div
              className={`${styles.ghost} ${toolDrag.tool === 'note' ? styles.note : styles.box} ${styles.toolGhost}`}
              style={{ left: toolDrag.x - PLACE_OFFSET.x, top: toolDrag.y - PLACE_OFFSET.y, width: toolDrag.tool === 'table' || toolDrag.tool === 'timeline' || toolDrag.tool === 'chart' || toolDrag.tool === 'board' ? NEW_TIMELINE_SIZE.w : NOTE_WIDTH }}
              data-canvas-tool-ghost={toolDrag.tool}
            >
              <span className={styles.placeholder}>{toolDrag.tool === 'part' ? 'Box' : toolDrag.tool === 'note' ? 'Note' : toolDrag.tool === 'table' ? 'Table' : toolDrag.tool === 'chart' ? 'Chart' : toolDrag.tool === 'board' ? 'Board' : 'Timeline'}</span>
            </div>
          )}
          {marquee && (
            <div
              className={styles.marquee}
              style={{
                left: Math.min(marquee.a.x, marquee.b.x),
                top: Math.min(marquee.a.y, marquee.b.y),
                width: Math.abs(marquee.a.x - marquee.b.x),
                height: Math.abs(marquee.a.y - marquee.b.y),
              }}
              data-canvas-marquee=""
            />
          )}
        </div>

        <UnsortedStrip
          stripRef={unsortedRef}
          newItemRef={newItemRef}
          rootRef={rootRef}
          unsorted={top.unsorted}
          folded={unsortedFolded}
          dropInto={dragUi?.intoUnsorted === true}
          onStart={startUnsorted}
          onFold={setUnsortedFolded}
        />

        {dragUi?.marker && (
          <div
            className={`${styles.marker} ${dragUi.marker.upright ? styles.upright : ''}`}
            style={dragUi.marker.upright
              ? { left: dragUi.marker.x, top: dragUi.marker.y, height: dragUi.marker.length }
              : { left: dragUi.marker.x, top: dragUi.marker.y, width: dragUi.marker.length }}
            data-canvas-marker=""
          />
        )}

        <CanvasTools
          tool={tool}
          hint={tool === 'line' ? 'Click a box or note to start a line' : linking?.pointing ? (linking.arrow ? 'Click the box or note the arrow points to' : 'Click the box or note to connect to') : undefined}
          actions={multi && (
            <div {...{ [multi.attr]: '' }}>
              <MapActionBar label={multi.label} count={multi.count} items={[...multi.items, clearAction(barApi.clear)]}
                onEscape={() => picks ? edit(picks.head) : rootRef.current?.focus({ preventScroll: true })} />
            </div>
          )}
          onTool={(t) => {
            setLinking(null)
            setTool(t)
          }}
          onDrag={(t, at) => setToolDrag(at ? { tool: t, ...canvasPoint(at.x, at.y) } : null)}
          onDrop={(t, at) => dropTool(t, at.x, at.y)}
        />

        <CanvasZoom zoom={view.zoom} onStep={zoomBy} onMenu={(r) => setMenu({ kind: 'zoom', x: r.left, y: r.top - 4 })} />

        {selectedLineObj && !lifting && !panning && !linking && (
          // The selected line's bar: above its label (or its middle), placed as the selection's is.
          <CanvasFloatingBar
            key={selectedLineObj.id}
            viewportRef={viewportRef}
            worldRef={worldRef}
            findBox={() => lineBox(selectedLineObj.id)}
            gap={10}
            attr={LINE_BAR_ATTR}
            label="Line"
            items={lineBarItems(selectedLineObj.id)}
            onEscape={() => rootRef.current?.focus({ preventScroll: true })}
          />
        )}

        {itemBar && (
          // The bar of the item being typed in: where its top-level thing's selection bar goes (one slot for the
          // whole part, so it stays put as the caret moves), or beside the Unsorted strip, level with the line.
          <CanvasFloatingBar
            key={itemBarTop}
            viewportRef={viewportRef}
            worldRef={worldRef}
            findBox={() => itemBarBox(itemBar.node.id)}
            gap={itemBarTop === UNSORTED_KEY ? 8 : CLEAR_OF_HANDLES}
            beside={itemBarTop === UNSORTED_KEY}
            attr={ITEM_BAR_ATTR}
            label={itemBar.label}
            items={itemBar.items}
            onEscape={() => edit(itemBar.node.id)}
            onLeave={() => setItemBarHold(null)}
          />
        )}

        {bar && !multi && (
          <CanvasSelectionBar
            viewportRef={viewportRef}
            worldRef={worldRef}
            ids={[...shownSelection]}
            handles={shownSelection.size === 1 && !objects.some((t) => shownSelection.has(t.id))}
            label={bar.label}
            items={bar.items}
            onEscape={() => rootRef.current?.focus({ preventScroll: true })}
          />
        )}
      </div>

      {moveIds && (
        <MoveRowsDialog map={map} ids={moveIds} newPlace={() => freePlaceInView(300, 160)}
          onClose={() => setMoveIds(null)}
          onMoved={() => { setPicks(null); setSelection(new Set()) }} />
      )}
      {compare && (
        <CompareDialog map={map} onClose={() => setCompare(null)}
          onCompare={(question, names) => {
            const w = 26 + names.length * COMPARE_OPTION_WIDTH
            const at = clearSpot(compare.at, w, 160)
            const result = compareOptions(docNow(), kinds, at, clearSpot({ x: at.x, y: at.y + 160 + CANVAS_GAP * 2 }, w, 80 + names.length * 26), question, names)
            if (result.notice) return result.notice
            const id = result.focus?.id
            if (!id) return 'The comparison could not be made.'
            store().edit('Compared options', () => result.doc)
            setCompare(null)
            compareMade(id, false)
          }}
          onCompareRows={(question, tableId, rows) => {
            setCompare(null)
            createCompareFromTable(tableId, rows ?? undefined, question.trim(), compare.at)
          }} />
      )}
      {menu?.kind === 'item' && menuNode && (
        <MenuPopover
          point={{ x: menu.x, y: menu.y }}
          width={240}
          label={`Item ${menuNode.text}`}
          entries={itemEntries(menuNode, menu.byKey === true, false, menu.board, menu.restoreColId)}
          restoreFocus
          closeOnScroll
          onClose={() => setMenu(null)}
        />
      )}
      {menu?.kind === 'line' && menuLine && (
        <MenuPopover
          point={{ x: menu.x, y: menu.y }}
          width={200}
          label={menuLine.arrow ? 'Arrow' : 'Line'}
          entries={linkMenuEntries(menuLine, lineActions(menuLine.id))}
          restoreFocus
          closeOnScroll
          onClose={() => setMenu(null)}
        />
      )}
      {(menu?.kind === 'lineStyle' || menu?.kind === 'lineEnds') && menuLine && (
        <MenuPopover
          point={{ x: menu.x, y: menu.y }}
          width={170}
          label={menu.kind === 'lineStyle' ? 'Style' : 'Ends'}
          entries={menu.kind === 'lineStyle' ? styleEntries(menuLine) : endsEntries(menuLine)}
          restoreFocus
          closeOnScroll
          onClose={() => setMenu(null)}
        />
      )}
      {colorFor && map.links.some((l) => l.id === colorFor.id) && (
        <MapLinkColorPopover key={colorFor.id} mapId={map.id} linkId={colorFor.id} findAnchor={colorFor.find} onClose={() => setColorFor(null)} />
      )}
      {pickerFor && (
        <MapLinkPicker
          map={map}
          from={pickerFor.from}
          arrow={pickerFor.arrow}
          anchor={pickerFor.anchor}
          onPick={(to) => {
            setPickerFor(null)
            makeLink(pickerFor.from, to, pickerFor.arrow)
          }}
          onClose={() => setPickerFor(null)}
        />
      )}
      {labelFor && labelLine && (
        <MapLinkLabelPopover key={labelFor.id} mapId={map.id} linkId={labelFor.id} findAnchor={labelFor.find} onClose={() => setLabelFor(null)} />
      )}
      {menu?.kind === 'items' && pickActions && (
        <MenuPopover point={{ x: menu.x, y: menu.y }} width={220} label="Items" entries={pickMenuEntries(pickActions)} restoreFocus closeOnScroll onClose={() => setMenu(null)} />
      )}
      {menu?.kind === 'selection' && (
        <MenuPopover point={{ x: menu.x, y: menu.y }} width={220} label="Selection" entries={selectionEntries()} restoreFocus closeOnScroll onClose={() => setMenu(null)} />
      )}
      {menu?.kind === 'canvas' && (
        <MenuPopover
          point={{ x: menu.x, y: menu.y }}
          width={200}
          label="Canvas"
          closeOnScroll
          // What a press makes, under one New heading (each named in full for a screen reader), then Add tasks….
          entries={[
            { kind: 'label', text: 'New' },
            { kind: 'item', label: 'Box', ariaLabel: 'New box', icon: <ToolIcon tool="part" />, onSelect: () => newAt(clearSpot(menu.at, NOTE_WIDTH, NEW_NODE_HEIGHT), 'part') },
            { kind: 'item', label: 'Note', ariaLabel: 'New note', icon: <ToolIcon tool="note" />, onSelect: () => newAt(clearSpot(menu.at, NOTE_WIDTH, NEW_NODE_HEIGHT), 'item') },
            { kind: 'item', label: 'Table', ariaLabel: 'New table', icon: <ToolIcon tool="table" />, onSelect: () => newTableAt(clearSpot(menu.at, NEW_TABLE_ROOM.w, NEW_TABLE_ROOM.h)) },
            { kind: 'item', label: 'Timeline', ariaLabel: 'New timeline', icon: <ToolIcon tool="timeline" />, onSelect: () => newTimelineAt(clearSpot(menu.at, NEW_TIMELINE_SIZE.w, NEW_TIMELINE_SIZE.h)) },
            { kind: 'item', label: 'Chart', ariaLabel: 'New chart', icon: <ToolIcon tool="chart" />, onSelect: () => { const size = newChartSize(); newChartAt(clearSpot(menu.at, size.w, size.h)) } },
            { kind: 'item', label: 'Board', ariaLabel: 'New board', icon: <ToolIcon tool="board" />, onSelect: () => { const size = newBoardSize(); newBoardAt(clearSpot(menu.at, size.w, size.h)) } },
            { kind: 'item', label: 'Comparison…', ariaLabel: 'New comparison…', icon: <CompareGlyph />, onSelect: () => setCompare({ at: clearSpot(menu.at, 470, 155) }) },
            { kind: 'separator' },
            { kind: 'item', label: 'Add tasks…', icon: <TaskSquareIcon />, onSelect: () => useMapDialogsStore.getState().openAddTasks(map.id, { parentId: null, at: { x: Math.round(menu.at.x), y: Math.round(menu.at.y) } }) },
          ]}
          onClose={() => setMenu(null)}
        />
      )}
      {menu?.kind === 'zoom' && (
        <MenuPopover
          point={{ x: menu.x, y: menu.y }}
          width={180}
          label="Zoom"
          entries={[
            { kind: 'item', label: 'Zoom to 100%', kbd: formatShortcut('Shift-0'), onSelect: zoomTo100 },
            { kind: 'item', label: 'Zoom to fit', kbd: formatShortcut('Shift-1'), onSelect: zoomToFit },
          ]}
          onClose={() => setMenu(null)}
        />
      )}
      {menu?.kind === 'unsorted' && (
        <MenuPopover
          point={{ x: menu.x, y: menu.y }}
          width={180}
          label="Unsorted"
          entries={[
            { kind: 'item', label: 'Add tasks…', icon: <CheckCircleIcon />, onSelect: () => useMapDialogsStore.getState().openAddTasks(map.id, { parentId: null }) },
            { kind: 'item', label: unsortedFolded ? 'Expand' : 'Collapse', onSelect: () => setUnsortedFolded(!unsortedFolded) },
          ]}
          restoreFocus
          onClose={() => setMenu(null)}
        />
      )}
      {menu?.kind === 'shows' && map.nodes.some((n) => n.id === menu.id && n.role === 'timeline') && (
        <MenuPopover
          point={{ x: menu.x, y: menu.y }}
          width={240}
          label="Boxes shown"
          entries={showsEntries(menu.id)}
          restoreFocus
          closeOnScroll
          onClose={() => setMenu(null)}
        />
      )}
      {menu?.kind === 'scale' && scaleNode && (
        <MenuPopover
          point={{ x: menu.x, y: menu.y }}
          width={200}
          label="Scale"
          entries={scaleOf(scaleNode)}
          focusChecked
          restoreFocus
          closeOnScroll
          onClose={() => setMenu(null)}
        />
      )}
      {menu?.kind === 'chart' && chartNode(menu.id) && (
        <MenuPopover
          point={{ x: menu.x, y: menu.y }}
          width={220}
          label={CHART_PICKS.find((p) => p.pick === menu.pick)?.label ?? 'Chart'}
          entries={chartPickRows(menu.id, menu.pick)}
          focusChecked
          restoreFocus
          closeOnScroll
          onClose={() => setMenu(null)}
        />
      )}
      {menu?.kind === 'board' && boardNode(menu.id) && (
        <MenuPopover
          point={{ x: menu.x, y: menu.y }}
          width={220}
          label={BOARD_PICKS.find((p) => p.pick === menu.pick)?.label ?? 'Board'}
          entries={boardPickRows(menu.id, menu.pick)}
          focusChecked
          restoreFocus
          closeOnScroll
          onClose={() => setMenu(null)}
        />
      )}
      {menu?.kind === 'compare' && compareNode(menu.id) && (
        <MenuPopover
          point={{ x: menu.x, y: menu.y }}
          width={230}
          label={COMPARE_PICKS.find((p) => p.pick === menu.pick)?.label ?? 'Comparison'}
          entries={comparePickRows(menu.id, menu.pick, menu.column)}
          focusChecked
          restoreFocus
          closeOnScroll
          onClose={() => setMenu(null)}
        />
      )}
      {bandsFor && chartNode(bandsFor.id) && (
        <MapChartBandsPopover
          key={bandsFor.id}
          mapId={map.id}
          chartId={bandsFor.id}
          bands={chartNode(bandsFor.id)?.chart?.bands}
          findAnchor={() => viewportRef.current?.querySelector<HTMLElement>(`[${SELECTION_BAR_ATTR}] [data-action="chart-bands"]`)
            ?? worldRef.current?.querySelector<HTMLElement>(`[${OBJECT_ATTR}="${quote(bandsFor.id)}"] > header`) ?? null}
          onClose={() => {
            setBandsFor(null)
            rootRef.current?.focus({ preventScroll: true })
          }}
        />
      )}
      {axesFor && axesChart && (
        <MapChartAxesPopover
          key={axesFor.id}
          mapId={map.id}
          chartId={axesFor.id}
          xColumn={axesXCol}
          yColumn={axesYCol}
          xAxis={axesChart.chart?.xAxis}
          yAxis={axesChart.chart?.yAxis}
          findAnchor={() => viewportRef.current?.querySelector<HTMLElement>(`[${SELECTION_BAR_ATTR}] [data-action="chart-axes"]`)
            ?? worldRef.current?.querySelector<HTMLElement>(`[${OBJECT_ATTR}="${quote(axesFor.id)}"] > header`) ?? null}
          onClose={() => {
            setAxesFor(null)
            rootRef.current?.focus({ preventScroll: true })
          }}
        />
      )}
      {nodeColorFor && map.nodes.some((n) => nodeColorFor.ids.includes(n.id)) && (
        <MapNodeColorPopover key={nodeColorFor.ids.join()} mapId={map.id} ids={nodeColorFor.ids} findAnchor={nodeColorFor.find} onClose={() => setNodeColorFor(null)} />
      )}
      {kindFor && kindNodes.length > 0 && (
        <MapKindPicker
          anchor={kindFor.anchor}
          label={kindFor.status ? 'Status' : 'Type'}
          entries={kindFor.status ? statusEntries(kindNodes) : kindEntries(kindFor.ids, kindNodes.length === 1 ? kindNodes[0]?.kindId : null, kinds)}
          onClose={() => {
            const back = kindFor.back
            setKindFor(null)
            // Opened from the item's bar: the caret back in its words.
            if (back !== undefined) requestAnimationFrame(() => { if (isMapsKeyTarget(rootRef.current, rootRef.current)) edit(back) })
          }}
        />
      )}
      {notesFor && notesNode && (taskByNode.get(notesNode.id)?.live && notesNode.taskId !== undefined
        // A task item's notes are its task's: the app's own notes popover (its Status line, the Markdown notes).
        ? <TaskNotePopover key={notesNode.id} todoId={notesNode.taskId} anchorRef={notesFor.ref} onClose={() => setNotesFor(null)} />
        : (
          <MapNotesPopover
            mapId={map.id}
            nodeId={notesNode.id}
            anchor={notesFor.anchor}
            onClose={() => setNotesFor(null)}
          />
        ))}
      {datesFor && map.nodes.some((n) => n.id === datesFor.id) && (
        <MapDatesPopover key={datesFor.id} mapId={map.id} nodeId={datesFor.id} others={datesFor.others} anchor={datesFor.anchor} onClose={closeDates} />
      )}
    </CanvasContext.Provider>
  )
}
