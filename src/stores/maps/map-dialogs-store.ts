import { create } from 'zustand'
import type { TaskItemsTarget } from '../../utils/maps/map-edits'
import type { CopiedColumnTemplate } from '../../utils/maps/map-duplicate'
import type { ReviewMode } from '../../utils/maps/review'
import type { ItemPicks } from '../../utils/maps/item-selection'

/** A map dialog: New map, Name, icon and color (`rename`), Duplicate map, or the Remove map confirm. */
type MapDialog =
  | { kind: 'new' }
  | { kind: 'rename'; mapId: number }
  | { kind: 'duplicate'; mapId: number }
  | { kind: 'remove'; mapId: number }

/** An item a drawing brings into view and takes the focus to; `mark`: it is marked until the next press or key. */
interface MapReveal {
  mapId: number
  nodeId: string
  mark: boolean
  position?: DrawingPosition
  /** Changes with each request, so the same item can be asked for twice. */
  token: number
}

export interface DrawingPosition {
  start?: number
  end?: number
  selected?: string[]
  picks?: ItemPicks
}

/** Make tasks… asked for items `ids` of map `mapId`; `back`: what takes the focus once it closes, and the selection to put back. */
export interface MakeTasksRequest {
  mapId: number
  ids: readonly string[]
  back: { nodeId: string; position: DrawingPosition }
}

/** A zoom the canvas of map `mapId` is asked for (the palette's Zoom to Fit / Zoom to 100%); `token` as a reveal's. */
interface CanvasZoomRequest {
  mapId: number
  to: 'fit' | 'actual'
  token: number
}

/** An export asked of the Maps page for map `mapId` (Save picture, Copy picture, Print); `token` as a reveal's. */
interface MapExportRequest {
  mapId: number
  kind: 'picture' | 'print'
  /** For picture exports: save to file (default) or copy PNG to clipboard. */
  mode?: 'save' | 'copy'
  /** Top-level node IDs to export; omitted = whole map. */
  selectedIds?: readonly string[]
  /** Optional filename stem (defaults to map name). */
  label?: string
  token: number
}

/**
 * One of the open drawing's palette commands, built by the drawing (it holds
 * the caret, the selection and the places): a leaf runs `run`; one with
 * `step` opens those, as the palette's `Command.step`.
 */
export interface MapPaletteEntry {
  id: string
  name: string
  current?: boolean
  run?: () => void
  step?: readonly MapPaletteEntry[]
}

/** The item that had the caret last on the Maps page, on map `mapId`. */
export interface MapCurrentItem {
  mapId: number
  nodeId: string
}

/** Builds the open drawing's palette commands for the current item (none: no item's). */
export type MapPaletteSource = (current: MapCurrentItem | null) => MapPaletteEntry[]

interface MapDialogsState {
  /**
   * The item that had the caret last on the Maps page, kept while the focus
   * is outside it (the palette's field), so the palette's item commands act
   * on it. Set as the focus moves inside the page; none on the page itself.
   */
  current: MapCurrentItem | null
  /** The open drawing's palette commands for the current item, read as the palette opens (none with no map drawn). */
  paletteSource: MapPaletteSource | null
  setCurrent: (current: MapCurrentItem | null) => void
  setPaletteSource: (source: MapPaletteSource | null) => void
  /** The map dialog open, if any (one at a time). */
  dialog: MapDialog | null
  /** A map just made, whose outline takes the caret into its first line once drawn. */
  focusFirstLineOf: number | null
  /** Make a task: Quick Add open on this item's words. */
  makeTask: { mapId: number; nodeId: string } | null
  /** Make tasks…: the preview open on these items. */
  makeTasks: MakeTasksRequest | null
  /** Add tasks: the panel open, bringing tasks into `to` on map `mapId`. */
  addTasks: { mapId: number; to: TaskItemsTarget } | null
  /** The item to bring into view (Show on map; the item a closed Quick Add was opened on). */
  reveal: MapReveal | null
  review: { mapId: number; mode: ReviewMode } | null
  setReview: (review: MapDialogsState['review']) => void
  /** Last boxes used in Move to, per map for this session. */
  destinations: Record<number, string[]>
  rememberDestination: (mapId: number, id: string) => void
  /** The item Show on map came to: marked until the next press or key (`unmark`). */
  marked: { mapId: number; nodeId: string } | null
  /** A zoom asked of the canvas, which holds its pan and zoom itself. */
  canvasZoom: CanvasZoomRequest | null
  /** An export the Maps page is asked for (it draws the map light, off screen, to save or print it). */
  exportRequest: MapExportRequest | null
  /** The open map's tab menu asked at a point (a right-click on the Maps top row past its tabs); `token` as a reveal's. */
  tabMenu: { x: number; y: number; token: number } | null
  /** Last copied table column settings (formula, options, color rules, width) for reuse across tables. */
  copiedColumn: CopiedColumnTemplate | null
  setCopiedColumn: (template: CopiedColumnTemplate | null) => void
  openDialog: (dialog: MapDialog) => void
  closeDialog: () => void
  focusFirstLine: (mapId: number | null) => void
  openMakeTask: (mapId: number, nodeId: string) => void
  closeMakeTask: () => void
  openMakeTasks: (request: MakeTasksRequest) => void
  closeMakeTasks: () => void
  openAddTasks: (mapId: number, to: TaskItemsTarget) => void
  closeAddTasks: () => void
  revealNode: (mapId: number, nodeId: string, mark: boolean, position?: DrawingPosition) => void
  /** The drawing took the request (`token`): it is not taken again, and its item is marked if it asked. */
  revealed: (token: number) => void
  unmark: () => void
  zoomCanvas: (mapId: number, to: CanvasZoomRequest['to']) => void
  /** The canvas took the zoom (`token`). */
  canvasZoomed: (token: number) => void
  requestExport: (mapId: number, kind: MapExportRequest['kind'], opts?: { mode?: 'save' | 'copy'; selectedIds?: readonly string[]; label?: string }) => void
  /** The Maps page took the export (`token`). */
  exportTaken: (token: number) => void
  askTabMenu: (x: number, y: number) => void
  /** The map tabs opened the menu (`token`). */
  tabMenuTaken: (token: number) => void
}

let revealSerial = 0
let zoomSerial = 0
let exportSerial = 0
let tabMenuSerial = 0

/**
 * Which map dialog is open, and the map a New map just made (its outline
 * puts the caret in its first line, ready to type). The map tabs (in the
 * Maps top row) and the Maps page (its empty state's New map) both open
 * them; the top row shows them. Also what the Maps page shows over a map
 * for its tasks (Quick Add for Make a task, the Make tasks… preview, the Add tasks panel) and the
 * item a drawing brings into view, a zoom the palette asks of the canvas,
 * and an export (Save picture, Print) asked of the Maps page.
 */
export const useMapDialogsStore = create<MapDialogsState>((set, get) => ({
  current: null,
  paletteSource: null,
  setCurrent: (current) => {
    const now = get().current
    if (now?.mapId === current?.mapId && now?.nodeId === current?.nodeId) return
    set({ current })
  },
  setPaletteSource: (paletteSource) => set({ paletteSource }),
  dialog: null,
  focusFirstLineOf: null,
  makeTask: null,
  makeTasks: null,
  addTasks: null,
  reveal: null,
  review: null,
  setReview: (review) => set({ review }),
  destinations: {},
  rememberDestination: (mapId, id) => set(({ destinations }) => ({
    destinations: { ...destinations, [mapId]: [id, ...(destinations[mapId] ?? []).filter((x) => x !== id)].slice(0, 4) },
  })),
  marked: null,
  canvasZoom: null,
  exportRequest: null,
  tabMenu: null,
  copiedColumn: null,
  setCopiedColumn: (copiedColumn) => set({ copiedColumn }),
  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null }),
  focusFirstLine: (mapId) => set({ focusFirstLineOf: mapId }),
  openMakeTask: (mapId, nodeId) => set({ makeTask: { mapId, nodeId } }),
  closeMakeTask: () => set({ makeTask: null }),
  openMakeTasks: (makeTasks) => set({ makeTasks }),
  closeMakeTasks: () => set({ makeTasks: null }),
  openAddTasks: (mapId, to) => set({ addTasks: { mapId, to } }),
  closeAddTasks: () => set({ addTasks: null }),
  revealNode: (mapId, nodeId, mark, position) => set({ reveal: { mapId, nodeId, mark, position, token: ++revealSerial } }),
  revealed: (token) => {
    const reveal = get().reveal
    if (reveal?.token !== token) return
    set({ reveal: null, ...(reveal.mark ? { marked: { mapId: reveal.mapId, nodeId: reveal.nodeId } } : {}) })
  },
  unmark: () => { if (get().marked) set({ marked: null }) },
  zoomCanvas: (mapId, to) => set({ canvasZoom: { mapId, to, token: ++zoomSerial } }),
  canvasZoomed: (token) => { if (get().canvasZoom?.token === token) set({ canvasZoom: null }) },
  requestExport: (mapId, kind, opts) => set({ exportRequest: { mapId, kind, ...opts, token: ++exportSerial } }),
  exportTaken: (token) => { if (get().exportRequest?.token === token) set({ exportRequest: null }) },
  askTabMenu: (x, y) => set({ tabMenu: { x, y, token: ++tabMenuSerial } }),
  tabMenuTaken: (token) => { if (get().tabMenu?.token === token) set({ tabMenu: null }) },
}))
