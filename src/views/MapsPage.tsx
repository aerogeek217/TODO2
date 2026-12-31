import { useCallback, useEffect, useRef, useState } from 'react'
import { shortcutScope } from '../utils/dom-contract'
import { beforePageClose } from '../utils/page-hide'
import { useKeepFocusInside } from '../hooks/maps/use-keep-focus-inside'
import { useDrawingPosition } from '../hooks/maps/use-drawing-position'
import { mapUndoAction } from '../hooks/maps/map-undo-keys'
import { isMapsKeyTarget, keepsBrowserMenu } from '../hooks/maps/map-key-target'
import { useMapsStore } from '../stores/maps/maps-store'
import { useMapDialogsStore } from '../stores/maps/map-dialogs-store'
import { useUndoStore } from '../stores/undo-store'
import { useUIStore } from '../stores/ui-store'
import { MapOutline } from '../components/maps/MapOutline'
import { MapReviewWorkspace } from '../components/maps/MapReview'
import { MapCanvas } from '../components/maps/MapCanvas'
import { EmptyState } from '../components/shared/EmptyState'
import { MenuPopover } from '../components/shared/MenuPopover'
import { TaskViewsContext } from '../components/shared/task-views'
import { MapMakeTask } from '../components/maps/MapMakeTask'
import { MapMakeTasks } from '../components/maps/MapMakeTasks'
import { MapAddTasks } from '../components/maps/MapAddTasks'
import { MapExportHost } from '../components/maps/MapExportHost'
import { TaskEditPopupHost } from '../components/task/TaskEditPopupHost'
import { useMapTaskSync } from '../hooks/maps/use-map-tasks'
import styles from './MapsPage.module.css'

/**
 * `/maps` (desktop): the Maps space under its own top row — the open map,
 * drawn as its `view` says: on the canvas or as its outline. With
 * no map yet, an empty state with New map.
 *
 * The app's shortcuts stop at its edge, as in a text field
 * (`shortcutScope('none')`), and the focus is kept inside it, so only the
 * ones allowed there reach it; Maps handles its own keys. Undo and Redo
 * (by their live keys) run here, on the shared undo store, from the page
 * itself, the top row's tabs and the lines typed in on either drawing — whose
 * typing is already an undo step a line — while the notes' field keeps the
 * browser's own text undo.
 *
 * Task items: the page loads the tasks (and what the task details popup
 * reads) and keeps the maps true to them (`useMapTaskSync`); it hosts its
 * own task details popup (`TaskEditPopupHost`, as the workspace page does),
 * Quick Add for Make a task and the Add tasks panel. It has no task dialog and
 * no Review widget, so a person's / tag's menu here leaves out Show tasks and
 * Review (`TaskViewsContext`). It also draws the open
 * map light for Save picture and Print (`MapExportHost`).
 */
export function MapsPage() {
  const rootRef = useRef<HTMLDivElement>(null)
  /** The open drawing's menu for a right-click nothing under the pointer took (the outline's: the nearest line's). */
  const menuFallback = useRef<((x: number, y: number) => void) | null>(null)
  const setMenuFallback = useCallback((open: ((x: number, y: number) => void) | null) => { menuFallback.current = open }, [])
  /** With no map: a right-click's menu (New map…). */
  const [emptyMenu, setEmptyMenu] = useState<{ x: number; y: number } | null>(null)
  useKeepFocusInside(rootRef)
  useMapTaskSync()
  const loaded = useMapsStore((s) => s.loaded)
  const map = useMapsStore((s) => s.maps.find((m) => m.id === s.openMapId))
  const rememberSelection = useDrawingPosition(rootRef, map)
  const hasMaps = useMapsStore((s) => s.maps.length > 0)

  useEffect(() => {
    void useMapsStore.getState().ensureLoaded()
  }, [])

  // A field written as it is left (a cell, a column's name, a task's title) is left as the page closes, before the
  // store writes what is not stored yet.
  useEffect(() => beforePageClose(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }), [])

  // A notice (a line refused, a write failed) does not stay over the Settings modal opened after it.
  const settingsOpen = useUIStore((s) => s.settingsOpen)
  useEffect(() => {
    if (settingsOpen && useUndoStore.getState().snackbar?.notice) useUndoStore.getState().dismissSnackbar()
  }, [settingsOpen])

  // Undo / Redo from the page, an outline line or a control of the top row.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      const target = e.target
      // A line typed in, a grid's cell or a comparison's value selected (one being typed in keeps the field's own undo),
      // or a button on the page (+ Add row, N hidden), which takes no text.
      const inLine = target instanceof HTMLElement && target.matches('[data-outline-field], [data-canvas-field], [data-grid-cell], [data-compare-value], button') && rootRef.current?.contains(target)
      if (!inLine && !isMapsKeyTarget(target, rootRef.current)) return
      const action = mapUndoAction(e)
      if (!action) return
      e.preventDefault()
      void useUndoStore.getState().pressKey(action, e.repeat)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <TaskViewsContext.Provider value={false}>
    <MapReviewWorkspace map={map} rootRef={rootRef}>
    <div
      ref={rootRef}
      className={`${styles.page} ${map?.view === 'canvas' ? styles.canvas : ''}`}
      role="region"
      aria-label="Maps"
      tabIndex={-1}
      {...shortcutScope('none')}
      onContextMenu={(e) => {
        // No right-click on the page shows the browser's own menu (but in a field holding selected text):
        // what nothing under the pointer took opens the drawing's nearest menu.
        const target = e.target
        if (e.defaultPrevented || !(target instanceof Node) || !rootRef.current?.contains(target) || keepsBrowserMenu(target)) return
        e.preventDefault()
        if (map) menuFallback.current?.(e.clientX, e.clientY)
        else if (loaded) setEmptyMenu({ x: e.clientX, y: e.clientY })
      }}
    >
      {loaded && !hasMaps && (
        <EmptyState
          illustration="layout"
          title="No maps yet"
          actions={[{ label: 'New map', onClick: () => useMapDialogsStore.getState().openDialog({ kind: 'new' }) }]}
        />
      )}
      {loaded && hasMaps && !map && (
        <EmptyState
          illustration="layout"
          title="No map open"
          text="Your maps are under All maps, beside + in the top row."
          actions={[{ label: 'New map', onClick: () => useMapDialogsStore.getState().openDialog({ kind: 'new' }) }]}
        />
      )}
      {loaded && map && map.view === 'canvas' && <MapCanvas key={map.id} map={map} rootRef={rootRef} onSelection={rememberSelection} />}
      {loaded && map && map.view !== 'canvas' && <MapOutline key={map.id} map={map} rootRef={rootRef} onMenuFallback={setMenuFallback} />}
      {loaded && map && <MapExportHost key={`export-${map.id}`} map={map} />}
      {emptyMenu && !map && (
        <MenuPopover
          point={emptyMenu}
          width={180}
          label="Maps"
          entries={[{ kind: 'item', label: 'New map…', onSelect: () => useMapDialogsStore.getState().openDialog({ kind: 'new' }) }]}
          onClose={() => setEmptyMenu(null)}
        />
      )}
      <MapMakeTask />
      <MapMakeTasks />
      <MapAddTasks />
      <TaskEditPopupHost />
    </div>
    </MapReviewWorkspace>
    </TaskViewsContext.Provider>
  )
}
