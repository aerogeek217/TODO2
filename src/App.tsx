import { useEffect, useRef, useState, useCallback, useMemo, useSyncExternalStore, lazy, Suspense } from 'react'
import { createHashRouter, RouterProvider, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router'
import { useTodoStore } from './stores/todo-store'
import { usePersonStore } from './stores/person-store'
import { appliedScreenFilter, useFilterStore } from './stores/filter-store'
import { useSettingsStore } from './stores/settings-store'
import { useWorkspaceStore } from './stores/workspace-store'
import { TopBar } from './components/layout/TopBar'
import { StartScreen } from './components/layout/StartScreen'
import { useUIStore } from './stores/ui-store'
import { BulkConfirmDialog } from './components/overlays/BulkConfirmDialog'
import { QuickAddBar, type QuickAddDraft, type QuickAddPreset } from './components/task/QuickAddBar'
import { RecentTaskPill } from './components/overlays/RecentTaskPill'
import { UndoSnackbar } from './components/overlays/UndoSnackbar'
import { ConfirmationStack } from './components/overlays/ConfirmationStack'
import { TooltipHost } from './components/shared/TooltipHost'
import { ConfirmPromptHost } from './components/overlays/ConfirmPromptHost'
import { FollowupPopoverHost } from './components/overlays/FollowupPopoverHost'
import { RowPopoverHost } from './components/overlays/RowPopoverHost'
import { TaskPickerHost } from './components/overlays/TaskPickerHost'
import { EntityActionHost } from './components/settings/EntityActionHost'
import { useKeyboardShortcuts } from './hooks/use-keyboard-shortcuts'
import { useIsMobile } from './hooks/use-is-mobile'
import { useOftenDelayedSync } from './hooks/use-often-delayed'
import { useStatusStore } from './stores/status-store'
import { reportUnhandledSaves } from './stores/failed-save'
import { useShortcutLabel } from './hooks/use-shortcut-label'
import { createValueStore, type ValueStore } from './utils/value-store'
import { ROUTE_MAPS, ROUTE_SETTINGS, ROUTE_WORKSPACE } from './routes'

import { createCommands, searchDynamicCommands, type Command } from './services/command-registry'
import { shortcutLabel } from './utils/shortcut-bindings'
import { currentTaskDialogEnv, screenTaskCount } from './services/task-dialog'
import type { ShortcutCallbacks } from './services/keyboard-shortcuts'
import { openTaskCounts } from './services/checkin-email/recipients'
import { backupScheduler } from './data/backup-scheduler'
import { backupFolderService } from './services/backup-folder'
import { useBackupFolderStore } from './services/backup-folder-store'
import { CURRENT_DB_VERSION, findDatabaseTooNew, findDatabaseTooOld } from './data/database'
import { runAppStartup, type LaunchStep } from './services/app-startup'
import { onDataReplaced } from './services/replace-data'
import { reloadMapsOnReplace } from './services/maps/maps-reload'
import { MapsTaskMenu } from './components/maps/MapsTaskMenu'
import { useMapsCommands } from './hooks/maps/use-maps-commands'
import { createQuickAddTask } from './services/create-task'
import { getFilterDefaults, markerFlags, withoutRemoved } from './utils/filter-defaults'
import { checkTooNewDB, checkTooOldDB } from './services/migration-check'
import type { TooNewDBInfo, TooOldDBInfo } from './services/migration-check'
import { DatabaseChangedElsewhereGuard, DatabaseTooNewDialog, DatabaseTooOldDialog } from './components/overlays/DatabaseVersionDialog'
import { PurgeNoticeHost } from './components/overlays/PurgeNoticeHost'
import { expiredCompletedUids, offerPurgeNotice } from './services/purge-completed'
import { KeyboardShortcutsModal } from './components/settings/KeyboardShortcutsModal'
import { BottomTabBar } from './components/layout/BottomTabBar'
import { FilterSheet } from './components/overlays/FilterSheet'
import { ErrorBoundary } from './components/shared/ErrorBoundary'
import { addWidgetFromPalette, openWidgetLargerFromPalette } from './components/workspace/widget-hooks'
const SettingsPage = lazy(() => import('./views/SettingsPage').then(m => ({ default: m.SettingsPage })))
const SettingsModal = lazy(() => import('./components/settings/SettingsModal').then(m => ({ default: m.SettingsModal })))
const WorkspacePage = lazy(() => import('./views/WorkspacePage').then(m => ({ default: m.WorkspacePage })))
const MapsPage = lazy(() => import('./views/MapsPage').then(m => ({ default: m.MapsPage })))
// Its own chunk in the online build (with Fuse), loaded the first time the palette opens; the offline file inlines it.
const CommandPalette = lazy(() => import('./components/overlays/CommandPalette').then(m => ({ default: m.CommandPalette })))
import styles from './App.module.css'
import './styles/fonts.css'
import './styles/tokens.css'

/**
 * The command palette, mounted while it shows (so the shell never re-renders
 * for a task write or a selection click). The command list is built from the
 * tasks, people, their assignments, statuses, the layouts and the theme, and is rebuilt when they change: a palette opened while the
 * app is still loading gains Review With › as the tasks and their people
 * arrive. Commands that act read
 * the stores when they run (`getState`). The palette itself is lazy: the
 * first open waits for its chunk, showing nothing meanwhile. `extra`: the
 * shell's own commands after the registry's (Go to Maps).
 */
export function AppCommandPalette({ onClose, shortcuts, extra }: {
  onClose: () => void
  shortcuts: ShortcutCallbacks
  extra?: readonly Command[]
}) {
  const selectionCount = useUIStore((s) => s.selectedTodoIds.size)
  const shortcutOverrides = useSettingsStore((s) => s.shortcutOverrides)
  const todos = useTodoStore((s) => s.todos)
  const people = usePersonStore((s) => s.people)
  const assignedPeopleMap = usePersonStore((s) => s.assignedPeopleMap)
  const statuses = useStatusStore((s) => s.statuses)
  // What the second steps list (Go to Layout ›, Theme ›) and mark.
  const layouts = useWorkspaceStore((s) => s.layouts)
  const activeLayoutId = useWorkspaceStore((s) => s.activeLayoutId)
  const layoutOpen = useWorkspaceStore((s) => s.working != null)
  const layoutStored = useWorkspaceStore((s) => s.saved?.id != null)
  const themeMode = useSettingsStore((s) => s.themeMode)

  const commandCtx = useMemo(
    () => ({
      shortcuts,
      selectionCount,
      bulkSetCompleted: useTodoStore.getState().bulkSetCompleted,
      bulkSetStatus: useTodoStore.getState().bulkSetStatus,
      bulkRemove: useTodoStore.getState().bulkRemove,
      getSelectedIds: () => [...useUIStore.getState().selectedTodoIds],
      clearAllFilters: useFilterStore.getState().clearAll,
      setShowCompleted: useFilterStore.getState().setShowCompleted,
      getShowCompleted: () => useFilterStore.getState().filters.showCompleted,
      setDateRange: useFilterStore.getState().setDateRange,
      getTodos: () => todos,
      focusTask: (todoId: number) => {
        useUIStore.getState().selectOneTodo(todoId)
        useUIStore.getState().openEditPopup(todoId)
      },
      getStatuses: () => statuses,
      getPeople: () => people,
      getOpenTaskCounts: () => openTaskCounts(todos, assignedPeopleMap),
      showScreenTasks: () => useUIStore.getState().openFilterPanel(),
      getScreenTaskCount: () => screenTaskCount(currentTaskDialogEnv()),
      addWidget: addWidgetFromPalette,
      openWidgetLarger: openWidgetLargerFromPalette,
      getLayouts: () => (layoutOpen ? { layouts, activeLayoutId, stored: layoutStored } : null),
      getThemeMode: () => themeMode,
    }),
    [selectionCount, shortcuts, todos, people, assignedPeopleMap, statuses,
      layouts, activeLayoutId, layoutOpen, layoutStored, themeMode],
  )

  // The palette's key hints follow the user's shortcut changes.
  const commands = useMemo(
    () => [...createCommands(commandCtx, shortcutOverrides), ...(extra ?? [])],
    [commandCtx, shortcutOverrides, extra],
  )
  const handleSearchDynamic = useCallback(
    (query: string) => searchDynamicCommands(query, commandCtx),
    [commandCtx],
  )
  return (
    <Suspense fallback={null}>
      <CommandPalette commands={commands} onSearchDynamic={handleSearchDynamic} onClose={onClose} />
    </Suspense>
  )
}

function AppBulkConfirmDialog() {
  const bulkConfirmation = useUIStore((s) => s.bulkConfirmation)
  if (!bulkConfirmation) return null
  const { clearBulkConfirmation, clearSelection, closeEditPopup } = useUIStore.getState()
  return (
    <BulkConfirmDialog
      confirmation={bulkConfirmation}
      onConfirm={() => {
        const { action, ids, onConfirm: customHandler } = bulkConfirmation
        if (action === 'custom' && customHandler) {
          customHandler()
        } else if (action === 'delete') {
          const [first] = ids
          if (ids.length === 1 && first != null) {
            useTodoStore.getState().remove(first)
            closeEditPopup()
            clearSelection()
          } else {
            // Cleared only once the delete goes ahead: cancelling at the
            // "Continue without a backup?" question keeps the selection.
            void useTodoStore.getState().bulkRemove(ids, {
              beforeDelete: () => { closeEditPopup(); clearSelection() },
            })
          }
        } else {
          useTodoStore.getState().bulkSetCompleted(ids, action === 'complete')
        }
        clearBulkConfirmation()
      }}
      onCancel={clearBulkConfirmation}
    />
  )
}

/**
 * QuickAddBar wrapper — wires the bar to ui-store visibility, the live data
 * stores, and the full-editor handoff path.
 *
 * Submit: `createQuickAddTask` with the defaults of where the bar was
 * opened.
 *
 * Details / Tab handoff: stashes `{ rawTitle }` in `ui-store.quickAddDraft`,
 * closes the bar (preserving the draft), and opens the create popup. The
 * popup reads the draft on mount and clears it via `closeEditPopup` on
 * close.
 */
export function AppQuickAddBar() {
  const open = useUIStore((s) => s.quickAddOpen)
  const close = useUIStore((s) => s.closeQuickAdd)
  const draft = useUIStore((s) => s.quickAddDraft)
  // Resolves false when the task couldn't be stored: the bar then stays open.
  const handleSubmit = useCallback(async (submitted: QuickAddDraft): Promise<boolean> => {
    // Defaults: an explicit list-predicate seed stashed on
    // `quickAddDraft.defaults` (a list widget's "+ Add task", shown as chips:
    // one whose chip was removed is not seeded), else the active top-bar
    // filter.
    const seed = useUIStore.getState().quickAddDraft?.defaults
    const id = seed
      ? await createQuickAddTask(submitted, withoutRemoved(seed, submitted.removedPreset), { shown: true })
      : await createQuickAddTask(submitted, getFilterDefaults(appliedScreenFilter(useFilterStore.getState())))
    if (id == null) return false
    useUIStore.getState().showRecentlyCreated(id)
    return true
  }, [])

  const handleOpenFullEditor = useCallback((submitted: QuickAddDraft) => {
    // Preserve-draft handoff: set the seed, flip the bar closed without
    // clearing the draft, then open the popup. `closeQuickAdd` clears the
    // draft (we don't call it); `closeEditPopup` clears the draft when the
    // popup closes. We also preserve any `defaults` already on the draft so
    // a list-widget "+ Add task" → Tab handoff carries the list's predicate
    // seed into the full editor.
    const existing = useUIStore.getState().quickAddDraft
    useUIStore.setState({
      quickAddOpen: false,
      quickAddDraft: {
        rawTitle: submitted.rawTitle,
        personIds: submitted.resolved.personIds,
        ...(existing?.defaults
          ? { defaults: withoutRemoved(existing.defaults, submitted.removedPreset) }
          : {}),
      },
    })
    useUIStore.getState().openCreatePopup()
  }, [])

  // An explicit seed (a list's "+ Add task") shows its people, tags, status
  // and markers (each with a ×) as chips.
  const preset = useMemo<QuickAddPreset | undefined>(() => {
    const fd = draft?.defaults
    if (!fd) return undefined
    return {
      ...markerFlags(fd),
      ...(fd.personIds.length > 0 ? { personIds: fd.personIds } : {}),
      ...(fd.tagIds.length > 0 ? { tagIds: fd.tagIds } : {}),
      ...(fd.statusId !== undefined ? { statusId: fd.statusId } : {}),
    }
  }, [draft])

  return (
    <QuickAddBar
      open={open}
      initialDraft={draft ?? undefined}
      preset={preset}
      onClose={close}
      onSubmit={handleSubmit}
      onOpenFullEditor={handleOpenFullEditor}
    />
  )
}

/**
 * `#/settings`: the Settings page on mobile; on desktop a deep link that
 * opens the workspace with the Settings modal open.
 */
function SettingsRoute() {
  const isMobile = useIsMobile()
  if (isMobile) return <SettingsPage />
  return <SettingsDeepLink />
}

function SettingsDeepLink() {
  useEffect(() => {
    useUIStore.getState().openSettings()
  }, [])
  return <Navigate to={ROUTE_WORKSPACE} replace />
}

/**
 * The often delayed tasks' one host (`useOftenDelayedSync`), on every route
 * once launch is done: its own component, so a recompute renders nothing else.
 */
function OftenDelayedHost() {
  useOftenDelayedSync()
  return null
}

/**
 * The Maps space's palette: Maps' commands (`hooks/maps/use-maps-commands`,
 * under its Maps heading), then Go to Tasks and Open Settings (the task,
 * layout and filter commands don't apply there); typing finds the maps'
 * items and the tasks on no map (the hook's search and field words).
 */
function MapsCommandPalette({ onClose, shortcuts, goToTasks }: {
  onClose: () => void
  shortcuts: ShortcutCallbacks
  goToTasks: Command
}) {
  const shortcutOverrides = useSettingsStore((s) => s.shortcutOverrides)
  const { commands: mapsCommands, search, placeholder } = useMapsCommands()
  const commands = useMemo<Command[]>(() => [
    ...mapsCommands,
    goToTasks,
    {
      id: 'open-settings',
      name: 'Open Settings',
      shortcut: shortcutLabel('open-settings', shortcutOverrides),
      category: 'navigation',
      action: shortcuts.openSettings,
    },
  ], [mapsCommands, goToTasks, shortcuts, shortcutOverrides])
  return (
    <Suspense fallback={null}>
      <CommandPalette commands={commands} onSearchDynamic={search} placeholder={placeholder} onClose={onClose} />
    </Suspense>
  )
}

/**
 * The command palette while `open` says so: the flag is read here, not by the
 * shell, so opening it renders nothing else. Its commands are the space's:
 * the workspace's (and Go to Maps) on `/`, Maps' on `/maps`.
 */
function PaletteHost({ open, shortcuts }: { open: ValueStore<boolean>; shortcuts: ShortcutCallbacks }) {
  const shown = useSyncExternalStore(open.subscribe, open.get)
  const navigate = useNavigate()
  const onMaps = useLocation().pathname === ROUTE_MAPS
  // A route change, so an editor holding changes asks first (`WorkspacePage`'s blocker).
  const goTo = useMemo(() => ({
    maps: [{ id: 'go-to-maps', name: 'Go to Maps', category: 'navigation', action: () => { navigate(ROUTE_MAPS) } }] satisfies Command[],
    tasks: { id: 'go-to-tasks', name: 'Go to Tasks', category: 'navigation', action: () => { navigate(ROUTE_WORKSPACE) } } satisfies Command,
  }), [navigate])
  if (!shown) return null
  return onMaps
    ? <MapsCommandPalette onClose={shortcuts.closePalette} shortcuts={shortcuts} goToTasks={goTo.tasks} />
    : <AppCommandPalette onClose={shortcuts.closePalette} shortcuts={shortcuts} extra={goTo.maps} />
}

/** The keyboard shortcuts list while `open` says so (as `PaletteHost`). */
function ShortcutsModalHost({ open }: { open: ValueStore<boolean> }) {
  const shown = useSyncExternalStore(open.subscribe, open.get)
  return shown ? <KeyboardShortcutsModal onClose={() => open.set(false)} /> : null
}

/** The Settings modal while `ui-store.settingsOpen` (as `PaletteHost`: the shell doesn't read the flag). */
function SettingsModalHost() {
  const settingsOpen = useUIStore((s) => s.settingsOpen)
  if (!settingsOpen) return null
  return (
    <Suspense fallback={null}>
      <SettingsModal />
    </Suspense>
  )
}

/** The two spaces the top row's Tasks and Maps buttons pick between. */
const SPACE_ROUTES: ReadonlySet<string> = new Set([ROUTE_WORKSPACE, ROUTE_MAPS])

/** `#/maps`: the Maps space on desktop; a phone is sent to the workspace. */
function MapsRoute() {
  const isMobile = useIsMobile()
  if (isMobile) return <Navigate to={ROUTE_WORKSPACE} replace />
  return (
    <ErrorBoundary scope="Maps">
      <MapsPage />
    </ErrorBoundary>
  )
}

function AppShell() {
  const isMobile = useIsMobile()
  const [initialized, setInitialized] = useState(false)
  /** The part of launch under way, for the start screen. */
  const [launchStep, setLaunchStep] = useState<LaunchStep>('database')
  const [initError, setInitError] = useState<string | null>(null)
  /** Launch stopped because a newer version saved the database (where the version check before it couldn't see that). */
  const [initTooNew, setInitTooNew] = useState<TooNewDBInfo | null>(null)
  /** Launch stopped because the database is below the floor (where the version check before it couldn't see that). */
  const [initTooOld, setInitTooOld] = useState<{ storedVersion: number | null } | null>(null)
  // The palette's and the shortcuts list's open flags: read by their hosts only, so opening one doesn't render the shell.
  const [overlays] = useState(() => ({ palette: createValueStore(false), shortcuts: createValueStore(false) }))
  const location = useLocation()
  // Desktop: New task leads the top bar. Mobile: a floating + above the tab bar.
  const showFab = isMobile && location.pathname !== ROUTE_SETTINGS

  // Reset filter sheet when viewport transitions from mobile to desktop; the
  // Settings modal is desktop only (mobile has the Settings page). The screen
  // filter's tasks are the top bar's panel on desktop, a task dialog on a
  // phone: the other one closes.
  useEffect(() => {
    const ui = useUIStore.getState()
    if (!isMobile) {
      ui.setFilterSheetOpen(false)
      if (ui.taskDialog?.source.kind === 'screen') ui.hideTaskDialog()
    } else {
      // Not shown on a phone (the Settings page is).
      ui.closeSettings()
      ui.closeFilterPanel()
      // The phone has no layout editing: the layout edit mode closes, its draft dropped.
      useWorkspaceStore.getState().dropEdit()
    }
  }, [isMobile])

  // The screen filter is cleared on a route change, except between the two
  // spaces (Tasks and Maps): it is still there on coming back.
  const lastPathRef = useRef(location.pathname)
  useEffect(() => {
    const last = lastPathRef.current
    if (last === location.pathname) return
    lastPathRef.current = location.pathname
    if (location.pathname === ROUTE_MAPS) {
      // What hangs from the Tasks top bar goes with it (it is not drawn there).
      useUIStore.getState().closeFilterPanel()
      useUIStore.getState().setHistoryOpen(false)
    }
    if (SPACE_ROUTES.has(last) && SPACE_ROUTES.has(location.pathname)) return
    useFilterStore.getState().clearAll()
  }, [location.pathname])

  useEffect(() => {
    runAppStartup({ onStep: setLaunchStep })
      .then(({ expiredUids }) => {
        // Completed tasks past retention are never purged silently, and
        // launch opens no dialog about them: the Settings gear's notice
        // offers any expired tasks cleanly without blocking startup.
        offerPurgeNotice(expiredUids)
        setInitialized(true)
        void useBackupFolderStore.getState().initialize()
      })
      .catch((err) => {
        console.error('App initialization failed:', err)
        const tooNew = findDatabaseTooNew(err)
        if (tooNew) setInitTooNew({ storedVersion: tooNew.storedVersion, buildVersion: CURRENT_DB_VERSION })
        const tooOld = findDatabaseTooOld(err)
        if (tooOld) setInitTooOld({ storedVersion: tooOld.storedVersion })
        setInitError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      backupScheduler.stop()
      backupFolderService.stop()
    }
  }, [])

  // A full JSON import replaces browser data: re-run the retention check so
  // imported old completed tasks are offered in the storage notice unless
  // the imported data already prompted within its interval.
  useEffect(() => {
    return onDataReplaced(async (source) => {
      if (source !== 'import') return
      try {
        offerPurgeNotice(await expiredCompletedUids())
      } catch (err) {
        console.warn('[purge] could not read expired tasks', err)
      }
    })
  }, [])

  // A change that couldn't be saved is said, whoever made it.
  useEffect(() => reportUnhandledSaves(), [])

  // Maps reads its maps again after a data replace (if it had read them).
  useEffect(() => reloadMapsOnReplace(), [])

  // What the shortcut handlers call — from a key press or a palette command.
  const shortcutCallbacks = useMemo<ShortcutCallbacks>(() => ({
    openPalette: () => overlays.palette.set(true),
    closePalette: () => overlays.palette.set(false),
    openSettings: () => useUIStore.getState().openSettings(),
    openShortcutsModal: () => overlays.shortcuts.set(true),
  }), [overlays])

  // Global keyboard shortcuts
  useKeyboardShortcuts({
    ...shortcutCallbacks,
    // Nothing to act on before launch is done (the stores load).
    enabled: !isMobile && initialized,
  })

  const quickAddKeys = useShortcutLabel('quick-add')

  if (initTooNew) return <DatabaseTooNewDialog info={initTooNew} />
  if (initTooOld) return <DatabaseTooOldDialog info={initTooOld} />

  if (initError) {
    return (
      <div className={styles.initError}>
        <h2>Failed to start TODO2</h2>
        <p>The database could not be opened. This can happen in private browsing mode, if storage is full, or if the database is corrupted.</p>
        <code>{initError}</code>
        <p>Try reloading the page. Clearing site data would delete your tasks and the backups kept in this browser.</p>
      </div>
    )
  }

  if (!initialized) return <StartScreen step={launchStep} />

  return (
    // Show on map in a task's menu (Maps' entry in `TaskMenuExtrasContext`); Maps is desktop only.
    <MapsTaskMenu enabled={!isMobile}>
    <div className={styles.app}>
      <div className={styles.mainColumn}>
        {!isMobile && <TopBar />}
        <div className={styles.content}>
        <Suspense fallback={null}>
          <Routes>
            <Route path={ROUTE_WORKSPACE} element={
              <ErrorBoundary scope="Workspace">
                <WorkspacePage />
              </ErrorBoundary>
            } />
            <Route path={ROUTE_MAPS} element={<MapsRoute />} />
            <Route path={ROUTE_SETTINGS} element={<SettingsRoute />} />
            <Route path="*" element={<Navigate to={ROUTE_WORKSPACE} replace />} />
          </Routes>
        </Suspense>
        </div>
      </div>
      {showFab && (
        <div className={styles.fabGroup}>
          <button className={styles.fab} onClick={() => useUIStore.getState().openQuickAdd()} aria-label="Quick add" data-tooltip={`Quick add (${quickAddKeys})`}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <line x1="9" y1="3" x2="9" y2="15" />
              <line x1="3" y1="9" x2="15" y2="9" />
            </svg>
          </button>
        </div>
      )}
      {!isMobile && <PaletteHost open={overlays.palette} shortcuts={shortcutCallbacks} />}
      {!isMobile && <ShortcutsModalHost open={overlays.shortcuts} />}
      {!isMobile && <SettingsModalHost />}

      <AppBulkConfirmDialog />
      <PurgeNoticeHost />
      <OftenDelayedHost />
      <AppQuickAddBar />
      {/* Under the History button on desktop: the New notice on top, the undo bar under it. */}
      <ConfirmationStack>
        <RecentTaskPill />
        <UndoSnackbar />
      </ConfirmationStack>
      {/* Every `data-tooltip` hover text, as the app's tooltip. */}
      <TooltipHost />
      {isMobile && <FilterSheet />}
      {isMobile && <BottomTabBar />}
    </div>
    </MapsTaskMenu>
  )
}

/**
 * Data router (hash history) around the whole shell: one splat route whose
 * element renders the shell's own `<Routes>`. A data router is what makes
 * `useBlocker` available (navigation prompts for unsaved changes).
 */
function createAppRouter() {
  return createHashRouter([{ path: '*', element: <AppShell /> }])
}

export default function App() {
  const [router] = useState(createAppRouter)
  const [tooOldDBInfo, setTooOldDBInfo] = useState<TooOldDBInfo | null>(null)
  const [tooNewDBInfo, setTooNewDBInfo] = useState<TooNewDBInfo | null>(null)
  const [dbVersionChecked, setDbVersionChecked] = useState(false)

  useEffect(() => {
    Promise.all([checkTooOldDB(), checkTooNewDB()])
      .then(([tooOld, tooNew]) => {
        setTooOldDBInfo(tooOld)
        setTooNewDBInfo(tooNew)
        setDbVersionChecked(true)
      })
      .catch(() => setDbVersionChecked(true))
  }, [])

  // Reading the database's version is the first part of opening it.
  if (!dbVersionChecked) return <StartScreen step="database" />

  // Saved by a newer version, or below the floor: nothing here may open it.
  if (tooNewDBInfo) return <DatabaseTooNewDialog info={tooNewDBInfo} />
  if (tooOldDBInfo) return <DatabaseTooOldDialog info={tooOldDBInfo} />

  return (
    <ErrorBoundary scope="App">
      <RouterProvider router={router} />
      <TaskPickerHost />
      <FollowupPopoverHost />
      <RowPopoverHost />
      <EntityActionHost />
      <ConfirmPromptHost />
      <DatabaseChangedElsewhereGuard />
    </ErrorBoundary>
  )
}
