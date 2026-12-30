import type { Command } from '../command-registry'
import type { MapView } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore, type MapPaletteEntry } from '../../stores/maps/map-dialogs-store'
import { useUIStore } from '../../stores/ui-store'
import { searchMaps, type MapSearchSource } from '../../utils/maps/map-search'
import { OBJECT_KIND_LABEL } from '../../utils/maps/review'
import { copyMapAsText, exportMap } from './map-export'

/** The Maps palette field's words: what typing finds there. */
export const MAPS_PALETTE_PLACEHOLDER = 'Find items, tasks, commands… (> for commands only)'

/**
 * What the Maps palette finds as it is typed in (`utils/maps/map-search`),
 * as the palette's search results: the items of every map (the open map's
 * first; each named by its map on the right), then tasks on no map (`Task`
 * on the right). An item goes to it: its map opened if it is another, then
 * revealed as Show on map reveals it — its parents unfolded, brought into
 * view, the focus there, marked (`map-dialogs-store.revealNode`). A task
 * opens in the task details popup the Maps page hosts.
 */
export function searchMapsCommands(query: string, source: MapSearchSource): Command[] {
  return searchMaps(query, source).map((hit): Command => {
    if (hit.kind === 'task') {
      const id = hit.taskId
      return { id: `maps-find-task-${id}`, name: hit.title, hint: 'Task', category: 'search-results', action: () => useUIStore.getState().openEditPopup(id) }
    }
    const { mapId, nodeId, objectKind, context } = hit
    const hint = objectKind !== undefined
      ? [OBJECT_KIND_LABEL[objectKind], context, hit.mapName].filter(Boolean).join(' · ')
      : hit.mapName
    return {
      id: `maps-find-item-${mapId}-${nodeId}`,
      name: hit.words,
      hint,
      category: 'search-results',
      action: () => {
        const mapsStore = useMapsStore.getState()
        if (mapsStore.openMapId !== mapId) mapsStore.openMap(mapId)
        if (objectKind !== undefined) {
          const target = useMapsStore.getState().maps.find((m) => m.id === mapId)
          if (target && target.view !== 'canvas') useMapsStore.getState().setView('canvas')
        }
        useMapDialogsStore.getState().revealNode(mapId, nodeId, true)
      },
    }
  })
}

/** What the Maps palette's commands are built from: the maps (in the tabs' order), the open one and its drawing. */
interface MapsCommandContext {
  maps: readonly { id: number; name: string; archived?: true }[]
  openMapId: number | null
  /** The open map's drawing; null with no map open. */
  view: MapView | null
  /** What Collapse All and Expand All would change on the open map (absent: neither is offered). */
  folds?: { canFold: boolean; canUnfold: boolean }
  /** The open drawing's own commands (`map-dialogs-store.paletteSource`): the current item's, then New Box / Note / Timeline / Unsorted Item. */
  drawing?: readonly MapPaletteEntry[]
}

/** A drawing's entry as a command (its steps too). */
function drawingCommand(e: MapPaletteEntry): Command {
  return {
    id: `maps-${e.id}`,
    name: e.name,
    category: 'maps',
    ...(e.current ? { current: true } : {}),
    action: e.run ?? (() => {}),
    ...(e.step ? { step: e.step.map(drawingCommand) } : {}),
  }
}

const DRAWINGS: readonly { view: MapView; name: string }[] = [
  { view: 'canvas', name: 'Canvas' },
  { view: 'outline', name: 'Outline' },
]

/**
 * The command palette's Maps commands, for the Maps space (as
 * `command-registry.createCommands` is the Tasks space's). Each does what
 * the Maps UI does, through the same store calls:
 *
 * - First the open drawing's own (`drawing`): the current item's menu —
 *   the item that had the caret when the palette opened, or the canvas's
 *   selection — then **New Box**, **New Note**, **New Timeline** and **New Unsorted Item**.
 * - **Go to Map ›** each map, the open one marked (as Go to Layout ›): a
 *   map tab's click.
 * - **New Map…**, and for the open map **Map Name, Icon and Color…**, **Duplicate Map…**
 *   and **Remove Map…**: the map tabs' name dialogs and confirm; **Archive
 *   Map** or **Restore Map**, as its tab's menu.
 * - **Drawing ›** Canvas / Outline, the open one marked: the top row's
 *   switch.
 * - **Zoom to Fit**, **Zoom to 100%** while the open map is on the canvas:
 *   the zoom readout's menu, asked of the canvas, which holds its own pan
 *   and zoom (`map-dialogs-store.zoomCanvas`).
 * - **Collapse All** / **Expand All**, each while it would change
 *   something: the top row's Collapse all (view state, no undo step).
 * - **Copy Map as Text**, **Save Map Picture**, **Print Map…**: the map
 *   tab's menu's exports.
 * - **Add Tasks…**: the Add tasks panel into the open map's Unsorted, as a
 *   map tab's menu opens it.
 * - **Map Types…**: Settings › Maps.
 *
 * They sit under the palette's Maps heading (category `maps`).
 */
export function createMapsCommands({ maps, openMapId, view, folds, drawing = [] }: MapsCommandContext): Command[] {
  const dialogs = () => useMapDialogsStore.getState()
  const open = maps.find((m) => m.id === openMapId)
  const commands: Command[] = open ? drawing.map(drawingCommand) : []
  if (maps.length > 0) {
    commands.push({
      id: 'maps-go-to-map',
      name: 'Go to Map',
      category: 'maps',
      action: () => {},
      step: maps.map((m): Command => ({
        id: `maps-go-to-map-${m.id}`,
        name: m.name,
        category: 'maps',
        ...(m.id === openMapId ? { current: true } : {}),
        ...(m.archived ? { hint: 'Archived' } : {}),
        action: () => useMapsStore.getState().openMap(m.id),
      })),
    })
  }
  commands.push({ id: 'maps-new', name: 'New Map…', category: 'maps', action: () => dialogs().openDialog({ kind: 'new' }) })
  if (open) {
    const id = open.id
    commands.push(
      { id: 'maps-rename', name: 'Map Name, Icon and Color…', category: 'maps', action: () => dialogs().openDialog({ kind: 'rename', mapId: id }) },
      { id: 'maps-duplicate', name: 'Duplicate Map…', category: 'maps', action: () => dialogs().openDialog({ kind: 'duplicate', mapId: id }) },
      { id: 'maps-archive', name: open.archived ? 'Restore Map' : 'Archive Map', category: 'maps', action: () => { useMapsStore.getState().setMapArchived(id, open.archived !== true) } },
      { id: 'maps-remove', name: 'Remove Map…', category: 'maps', action: () => dialogs().openDialog({ kind: 'remove', mapId: id }) },
      {
        id: 'maps-drawing',
        name: 'Drawing',
        category: 'maps',
        action: () => {},
        step: DRAWINGS.map((d): Command => ({
          id: `maps-drawing-${d.view}`,
          name: d.name,
          category: 'maps',
          ...(d.view === view ? { current: true } : {}),
          action: () => useMapsStore.getState().setView(d.view),
        })),
      },
    )
    if (view === 'canvas') {
      commands.push(
        { id: 'maps-zoom-fit', name: 'Zoom to Fit', category: 'maps', action: () => dialogs().zoomCanvas(id, 'fit') },
        { id: 'maps-zoom-100', name: 'Zoom to 100%', category: 'maps', action: () => dialogs().zoomCanvas(id, 'actual') },
      )
    }
    if (folds?.canFold) commands.push({ id: 'maps-fold-all', name: 'Collapse All', category: 'maps', action: () => useMapsStore.getState().setAllFolded(true) })
    if (folds?.canUnfold) commands.push({ id: 'maps-unfold-all', name: 'Expand All', category: 'maps', action: () => useMapsStore.getState().setAllFolded(false) })
    commands.push(
      { id: 'maps-copy-text', name: 'Copy Map as Text', category: 'maps', action: () => { void copyMapAsText(id) } },
      { id: 'maps-save-picture', name: 'Save Map Picture', category: 'maps', action: () => exportMap(id, 'picture') },
      { id: 'maps-print', name: 'Print Map…', category: 'maps', action: () => exportMap(id, 'print') },
    )
    commands.push({ id: 'maps-add-tasks', name: 'Add Tasks…', category: 'maps', action: () => dialogs().openAddTasks(id, { parentId: null }) })
  }
  commands.push({ id: 'maps-kinds', name: 'Map Types…', category: 'maps', action: () => useUIStore.getState().openSettings('maps') })
  return commands
}
