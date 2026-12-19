import { useRef, useCallback, useMemo } from 'react'
import { useLocation } from 'react-router'
import { ROUTE_MAPS, ROUTE_WORKSPACE } from '../../routes'
import { useFilterStore } from '../../stores/filter-store'
import { criteriaToPredicate, predicateToCriteria } from '../../utils/filter-criteria'
import type { TodoPredicate } from '../../models'
import { useUIStore } from '../../stores/ui-store'
import { FilterChipBar } from '../shared/filters/FilterChipBar'
import { LayoutControls } from '../workspace/LayoutControls'
import { useWorkspaceStore } from '../../stores/workspace-store'
import { PlusIcon } from '../shared/icons'
import { useShortcutLabel } from '../../hooks/use-shortcut-label'
import styles from './TopBar.module.css'
import { FOLD_PART, FOLD_SEARCH_ATTR, tabsFolded, useTopBarFold } from './use-top-bar-fold'
import { useTopBarCentre } from './use-top-bar-centre'
import { ShowFilteredTasksButton } from './ShowFilteredTasksButton'
import { TopBarFilterField } from './TopBarFilterField'
import { FilterFunnelButton } from './FilterFunnelButton'
import { FILTER_ROW_ATTR } from '../../utils/dom-contract'
import { FilteredTasksPanel } from '../overlays/FilteredTasksPanel'
import { tabAcross } from '../../utils/focusables'
import { AmbienceSky } from '../ambience/AmbienceSky'
import { TallyMarks } from './TallyMarks'
import { LayoutEditBar } from './LayoutEditBar'
import { HistoryButton } from './HistoryButton'
import { MapsTopBar } from '../maps/MapsTopBar'
import { SpaceGear, SpaceNav } from './SpaceNav'

/**
 * The most layouts shown as tabs: more than a bar can hold anyway, so past
 * it the picker shows from the start and no tab per layout is mounted.
 */
const MAX_LAYOUT_TABS = 30

/**
 * What the layout tabs show, for their width (not their order): the names,
 * the open one, and the `Couldn't save · Retry` control while it shows. Past
 * `MAX_LAYOUT_TABS` the names don't matter (the picker shows).
 */
function layoutTabsKey(s: ReturnType<typeof useWorkspaceStore.getState>): string {
  const open = String(s.activeLayoutId)
  if (s.layouts.length > MAX_LAYOUT_TABS) return `many|${open}`
  const names = [...s.layouts.map((l) => l.name)].sort().join('/')
  return `${s.layouts.length}|${names}|${open}|${s.writeFailed ? 'failed' : ''}`
}

/**
 * The app's top bar (desktop): at rest the layout tabs, the screen-filter
 * tray and the right zone (`RestingTopBar`); while the layout edit mode is
 * on, the mode's bar in its place (`LayoutEditBar`). In the Maps space, Maps'
 * own top row (`MapsTopBar`). Each starts with the same group, the spaces
 * (`SpaceNav`), and ends with the Settings gear (`SpaceGear`), both handed to
 * Maps' row as nodes.
 */
export function TopBar() {
  const editing = useWorkspaceStore((s) => s.editing != null)
  const pathname = useLocation().pathname
  if (pathname === ROUTE_MAPS) return <MapsTopBar start={<SpaceNav />} end={<SpaceGear />} />
  return editing && pathname === ROUTE_WORKSPACE ? <LayoutEditBar /> : <RestingTopBar />
}

function RestingTopBar() {
  const quickAddKeys = useShortcutLabel('quick-add')
  const filters = useFilterStore((s) => s.filters)
  const isActive = useFilterStore((s) => s.isActive)
  // Paused (the funnel), the filter stays but applies nothing: the tray isn't red.
  const paused = useFilterStore((s) => s.paused)
  const filtering = isActive && !paused
  // The filtered-tasks panel: while it is open the tray — the field, the
  // Filter menu — is its filter editor.
  const panelOpen = useUIStore((s) => s.filterPanelOpen)
  const trayRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const filterPredicate = useMemo<TodoPredicate>(() => criteriaToPredicate(filters), [filters])
  const handleFilterChange = useCallback((next: TodoPredicate) => {
    useFilterStore.getState().setAllFilters(predicateToCriteria(next))
  }, [])

  const location = useLocation()
  const isWorkspace = location.pathname === ROUTE_WORKSPACE
  // The bar never wraps or overflows: measured, the field narrows first
  // (its pills fade with `+N more`), then the layout tabs fold into the
  // layout picker, then the field narrows further. The filtered-tasks panel
  // changes none of it.
  const barRef = useRef<HTMLElement | null>(null)
  const tabsKey = useWorkspaceStore(layoutTabsKey)
  const manyLayouts = useWorkspaceStore((s) => s.layouts.length > MAX_LAYOUT_TABS)
  // The counter shows while a filter is on, or the panel is open (it stays
  // the panel's toggle when Clear all empties the filter).
  const showTasksButton = isActive || panelOpen
  // The tray gains or loses Show N tasks, or its counter says paused: measured again then.
  const { fold, search } = useTopBarFold(barRef, tabsKey, `${isWorkspace}|${showTasksButton}|${paused}`)
  // The tray: in the middle of the bar at rest; grown by the counter it
  // keeps its left edge (nothing moves under the caret) until it would
  // reach the right zone.
  const spacerRef = useRef<HTMLDivElement>(null)
  const rightRef = useRef<HTMLDivElement>(null)
  // New task and History, right after the tray: centred with it.
  const actionsRef = useRef<HTMLDivElement>(null)
  const centre = useTopBarCentre(barRef, spacerRef, trayRef, rightRef, actionsRef)

  return (
    <>
      <header
        ref={barRef}
        className={styles.topBar}
        data-fold={fold}
        // A press on the bar outside the tray closes the panel first; the
        // press then does its own thing. (In the page, not in a layer the
        // bar's controls portaled out: a picker, a menu.)
        onMouseDownCapture={(e) => {
          const target = e.target as Node
          if (panelOpen && e.currentTarget.contains(target) && !trayRef.current?.contains(target)) {
            useUIStore.getState().closeFilterPanel()
          }
        }}
      >
        {/* Ambience: the sky over the glass, under the controls (absolute: the fold skips it). */}
        <AmbienceSky />
        {/* The spaces: no fold part, so the fold counts them in its base. */}
        <SpaceNav />
        {isWorkspace && (
          <div className={styles.layoutSlot} data-fold-part={FOLD_PART.layout}>
            <LayoutControls mode={tabsFolded(fold) || manyLayouts ? 'menu' : 'tabs'} />
          </div>
        )}
        {/* The centring gap: puts the filter tray in the middle of the bar
            (`useTopBarCentre`); free space to the fold. */}
        <div ref={spacerRef} className={styles.centreGap} style={{ width: centre }} data-fold-part={FOLD_PART.centre} aria-hidden="true" />

        <div
          ref={trayRef}
          className={`${styles.tray} ${filtering ? styles.trayActive : ''} ${panelOpen ? styles.trayPanelOpen : ''}`}
          data-fold-part={FOLD_PART.tray}
          role="group"
          aria-label="Screen filters — apply to every widget"
          {...{ [FILTER_ROW_ATTR]: '' }}
          data-filtered={filtering || undefined}
          data-filter-paused={paused || undefined}
          onKeyDown={panelOpen ? (e) => tabAcross(e, trayRef.current, panelRef.current) : undefined}
        >
          <FilterFunnelButton active={isActive} />
          <TopBarFilterField width={search} panelOpen={panelOpen} foldAttr={FOLD_SEARCH_ATTR} />
          <FilterChipBar
            predicate={filterPredicate}
            onChange={handleFilterChange}
            onClearAll={() => useFilterStore.getState().clearAll()}
            consumeEscape={panelOpen}
          />
          {showTasksButton && <ShowFilteredTasksButton open={panelOpen} />}
        </div>

        {/* New task, then History: beside the filter, centred with it; no fold part, so the fold counts them in its base. */}
        <div ref={actionsRef} className={styles.actions}>
          <button
            type="button"
            className={styles.newTask}
            onClick={() => useUIStore.getState().openQuickAdd()}
            aria-label="New task"
            data-tooltip="New task"
            data-tooltip-shortcut={quickAddKeys}
          >
            <PlusIcon size={14} strokeWidth={2} />
          </button>
          <HistoryButton barRef={barRef} className={styles.gear} openClassName={styles.gearOpen} />
        </div>

        {/* Today's tally: in the free stretch after New task and History (absolute: the fold and the centring skip it). */}
        <TallyMarks barRef={barRef} spacerRef={spacerRef} trayRef={trayRef} afterRef={actionsRef} rightRef={rightRef} />

        {/* The gear, at the row's end. */}
        <div ref={rightRef} className={styles.right} data-fold-part={FOLD_PART.spring}>
          <SpaceGear />
        </div>
      </header>
      {panelOpen && <FilteredTasksPanel trayRef={trayRef} topBarRef={barRef} panelRef={panelRef} />}
    </>
  )
}
