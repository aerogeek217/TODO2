import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'
import { getActiveTab, isGlanceKind } from '../../models/workspace-layout'
import { numberEntryOf } from '../../models/glance-widgets'
import { afterLeavingEditors, editorsHoldChanges } from '../../stores/editor-leave'
import { useWorkspaceStore } from '../../stores/workspace-store'
import { OPEN_LARGER_LABEL, widgetKindMenuEntries, type WidgetKindMenuContent } from '../shared/widget-kind-menu-entries'
import { CellTabStrip, JoinPreviewStrip } from './CellTabStrip'
import { WidgetBody, type WidgetResult } from './WidgetBody'
import { AddWidgetFlow } from './AddWidgetFlow'
import { addTabToCell, useCardName, useTabTitle } from './widget-hooks'
import { MenuPopover } from '../shared/MenuPopover'
import { ChevronUpIcon, ExpandIcon, MoreIcon } from '../shared/icons'
import { useWorkspaceDrag } from './workspace-drag'
import { TrackExpandButton } from './TrackExpandButton'
import styles from './WorkspaceCell.module.css'
import type { WorkspaceCellProps } from './WorkspaceCell'
import { trackScrollEdges } from '../../utils/scroll-edges'
import { WidgetFaceContext } from '../../hooks/use-widget-face'
import { smallFaceClick, useCellFace, useHeldBodyHeight } from './cell-face'
import { SmallFaceOpener } from './CellFaceParts'
import { OpenLargerPlaceholder } from './OpenLargerPlaceholder'
import { openWidgetLarger } from '../../services/widget-popup'
import { tabOpensLarger } from '../../utils/widget-face'
import { transitionName, withViewTransition } from '../shared/view-transition'
import { cellMenuFor, useTransferMenu, useWidgetMenuContent, type CellMenuPart } from './cell-menu'
import { CELL_OPTIONS_LABEL, CellControlsContext, TOP_LINE_ATTR, type CellControlsValue } from './cell-controls'
import { trackCellHot } from './cell-hot'
import { CellControls } from './WidgetTopLine'
import { EditBlueprint, EditCardControls, EditCardMenu, EditCardSurface } from './EditCard'
import { TabNameIconPopover } from './TabNameIconPopover'

function anchorBelow(ref: RefObject<HTMLElement | null>): { x: number; y: number } {
  const r = ref.current?.getBoundingClientRect()
  return r ? { x: r.left, y: r.bottom + 4 } : { x: 100, y: 100 }
}

/** The strip header's empty space: the strip measures it as its room; nothing drags (in the layout edit mode a press there reaches the card's surface). */
function StillRoom() {
  return <div className={styles.fill} data-strip-room="" aria-hidden="true" />
}

/**
 * After a tab switch that waited on an editor's question: the focus, back on
 * the strip's tab the key was pressed on (the question took it, so the
 * strip's own move to the new tab found it elsewhere), goes to the new tab —
 * where an arrow key leaves it when nothing asks. Only from another tab of
 * this cell's strip: a click's focus, or one that went elsewhere, stays.
 */
function focusSwitchedTab(cell: HTMLElement | null, tabId: string): void {
  const focused = document.activeElement
  if (!cell || !(focused instanceof HTMLElement) || focused.getAttribute('role') !== 'tab' || !cell.contains(focused)) return
  const next = document.getElementById(`ws-tab-${tabId}`)
  if (next && next !== focused && cell.contains(next) && !next.hasAttribute('data-ws-tab-folded')) next.focus()
}

/** Before any menu is open: the widget part builds nothing. */
const NO_WIDGET_MENU: WidgetKindMenuContent = { onChangeKind: () => {} }

/** Where a menu opens: under its button (`null`: the ⋯ — in the layout edit mode the card's), or at a point (a right-click). */
type MenuAt = { x: number; y: number } | null

/**
 * The buttons of one kind a cell draws (the strip's header's, a top line's
 * slot, the cell's own while no top line holds one — briefly two; in the
 * layout edit mode the card's ⋯ beside a hidden one): a menu anchors to the
 * one still in the page and drawn.
 */
function useButtonSet() {
  const [els] = useState(() => new Set<HTMLButtonElement>())
  const ref = useMemo(() => ({
    get current(): HTMLButtonElement | null {
      // One drawn first (the layout edit mode hides the cell's own ⋯ for the card's).
      let connected: HTMLButtonElement | null = null
      for (const el of els) {
        if (!el.isConnected) continue
        if (el.getClientRects().length > 0) return el
        connected ??= el
      }
      return connected
    },
  }), [els])
  const set = useCallback((el: HTMLButtonElement | null) => {
    if (!el) return undefined
    els.add(el)
    return () => { els.delete(el) }
  }, [els])
  return [ref, set] as const
}

/**
 * Whether `target` is in a widget top line of `cell` — or, with `holding`
 * (the focused element, for the keyboard), holds one: a Number's button
 * holds its label row (a Numbers widget's Numbers open their own menus first).
 */
function onTopLine(cell: HTMLElement, target: EventTarget | null, holding = false): boolean {
  if (!(target instanceof Element) || !cell.contains(target)) return false
  const line = target.closest(`[${TOP_LINE_ATTR}]`)
  if (line && cell.contains(line)) return true
  return holding && target.querySelector(`[${TOP_LINE_ATTR}]`) != null
}

/**
 * A cell of the layout's table holding tabs (D26 AA1): with one widget no
 * tab strip — the widget's own top line names it and holds the controls
 * slot (Open larger and ⋯, `CellControlsContext`); with two or more, the
 * tab strip, Open larger (the active widget's), collapse and the ⋯ in its
 * header. The rule (layout edit mode E4): edit mode changes the grid;
 * what's inside a cell changes in place. Outside the mode the ⋯ — and a
 * right-click or Shift+F10 — opens the widget's own entries, Add widget as
 * tab ›, Remove widget (a lone widget's cell stays, empty), Collapse /
 * Expand row and column and Edit layout (`cell-menu`); tabs reorder only in their own
 * strip. In the mode (E3) the cell is a card (`EditCard`): its surface,
 * under the dimmed content, drags it from anywhere and selects it on a
 * click; its tabs drag on their own to another card or slot; its ⋯, a right-click on it and Enter open its menu (Cell layout:
 * Move to, Swap with, Split, Merge with, Stretch, Remove widget, Close
 * cell); its corner stretches it. The
 * active widget's body shows at its face (D25 R) — while the widget popup
 * shows that tab (Open larger), a placeholder in its place: a tab has one
 * live widget at a time (`OpenLargerPlaceholder`).
 */
/** No column tracks given: the ⋯ has no Collapse column. */
const NO_TRACKS: readonly string[] = []

export function FilledCell({ cell, rowTrackIds, collapsed, columnTrackIds = NO_TRACKS, columnCollapsed = false, fitRow = false, style }: WorkspaceCellProps) {
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab)
  const removeWidget = useWorkspaceStore((s) => s.removeWidget)
  const setTrackCollapsed = useWorkspaceStore((s) => s.setTrackCollapsed)
  /** The layout edit mode is on: the cell is a card (E3), its one menu the card's (Cell layout). */
  const editing = useWorkspaceStore((s) => s.editing != null)
  /** The cell the mode selected (its ⋯ › Edit layout): ringed. */
  const editSelected = useWorkspaceStore((s) => s.editing?.selectedCellId === cell.id)
  /** In the mode, unless its Content toggle is on: the card is a blueprint (round two, concept A). */
  const showContent = useWorkspaceStore((s) => s.editing?.showContent ?? false)
  const drag = useWorkspaceDrag()
  /**
   * Whatever here can take a widget off the screen — a tab switched or
   * closed, the row collapsed (or expanded: its neighbours shrink), the
   * menu's split, merge, insert and Close cell — asks an open editor holding
   * changes first (Edit list, a widget editor): Save / Discard / Keep editing
   * (`editor-leave`), as on every other way out of it; Save or Discard, then
   * it is done; Keep editing, nothing. With none it runs at once, in the same
   * tick. A press elsewhere has asked already (the editors' own rule): this
   * is the keyboard's way here, and a menu's. Removing a widget keeps its
   * cell (an empty cell when it was alone there, E4).
   */
  const closeTabAsked = useCallback((tabId: string) => afterLeavingEditors(() => removeWidget(tabId)), [removeWidget])
  const setRowCollapsed = useCallback((next: boolean) => afterLeavingEditors(() => { void setTrackCollapsed(rowTrackIds, next) }), [setTrackCollapsed, rowTrackIds])
  const setColumnCollapsed = useCallback((next: boolean) => afterLeavingEditors(() => { void setTrackCollapsed(columnTrackIds, next) }), [setTrackCollapsed, columnTrackIds])
  const active = getActiveTab(cell)
  const activeTitle = useTabTitle(active)
  // The card's name in the layout edit mode (Swap with ▸, a swap's ghost, the armed move's hint).
  const cardName = useCardName(cell)
  /** Tabs only when there's a choice (D26 AA1): one widget's top line names it. */
  const stripShown = cell.tabs.length > 1
  /**
   * A Numbers widget of two or more: each Number shows its own face and opens
   * larger on its own (`NumbersWidget`). A widget of one is drawn as its
   * Number (`faced`): the cell shows that Number's face and opens it larger.
   */
  const numbers = active?.kind === 'numbers' && active.config.items.length > 1
  const onlyNumber = active?.kind === 'numbers' && active.config.items.length === 1 ? active.config.items[0] : undefined
  const faced = onlyNumber ? numberEntryOf(onlyNumber) : active
  // The active widget's face (D25 R): a fit row's is small; a collapsed
  // one-widget cell shows its top line, which is its large face's first line
  // — a Numbers widget's Numbers, their small faces.
  const cellFace = useCellFace(faced, { forced: fitRow || (collapsed && numbers) ? 'small' : collapsed && !stripShown ? 'large' : undefined })
  const smallFace = cellFace.face === 'small' && !collapsed && !numbers
  const cellRef = useRef<HTMLElement | null>(null)
  // The cell's element: kept for the focus hand-back, and marked `data-cell-hot` while hovered or holding
  // the focus — its hover-only controls show by that (`cell-hot`).
  const setCell = useCallback((el: HTMLElement | null) => {
    cellRef.current = el
    const stop = trackCellHot(el)
    return () => {
      cellRef.current = null
      stop?.()
    }
  }, [])
  // A fit row's height is its content's: the placeholder keeps the height its widget had.
  const [setHeldBody, heldHeight] = useHeldBodyHeight(faced?.id, fitRow)
  const setBody = useCallback((el: HTMLDivElement | null) => {
    setHeldBody(el)
    const stop = collapsed ? undefined : trackScrollEdges(el)
    return () => {
      setHeldBody(null)
      stop?.()
    }
  }, [setHeldBody, collapsed])
  /** What each mounted widget last reported (any kind), by tab: its count label, shown sections or summary. */
  const [widgetResults, setWidgetResults] = useState<Readonly<Record<string, WidgetResult>>>({})
  const setWidgetResult = useCallback((tabId: string, result: WidgetResult) => setWidgetResults((r) => (r[tabId] === result ? r : { ...r, [tabId]: result })), [])
  const [menu, setMenu] = useState<{ tabId: string; at: MenuAt; part: CellMenuPart } | null>(null)
  const [addFlow, setAddFlow] = useState<{ anchor: { x: number; y: number } } | null>(null)
  /** Name and icon… (items 11, 14): the tab, and what its popover opens under (the tab, or the top line standing for it). */
  const [labelEdit, setLabelEdit] = useState<{ tabId: string; anchor: RefObject<HTMLElement | null> | { x: number; y: number } } | null>(null)
  const [moreRef, setMoreButton] = useButtonSet()
  /**
   * The widget's top lines mounted, and those holding the controls slot: with
   * none holding it, the cell draws its own (a face without one); with no top
   * line at all, that one stands for the tab too.
   */
  const [claims, setClaims] = useState({ lines: 0, slots: 0 })
  const claim = useCallback((holdsSlot: boolean) => {
    const step = (d: number) => setClaims((c) => ({ lines: c.lines + d, slots: c.slots + (holdsSlot ? d : 0) }))
    step(1)
    return () => step(-1)
  }, [])

  const activeResult = active ? widgetResults[active.id] : undefined
  const activeCount = activeResult?.countLabel


  const hit = drag?.hit
  const stripHit = hit?.kind === 'tab-strip' && hit.cellId === cell.id && drag?.accepts ? hit : null
  // Joining it (its body's middle — not a whole card's swap —, or a one-widget
  // card's tab area in the layout edit mode): the tabs show in its strip as
  // ghosts — a one-widget cell's in the strip it will have, over its top line.
  const joinTarget = drag?.target?.kind === 'cell' && drag.target.cellId === cell.id
  const joining = drag?.accepts === true && joinTarget && (
    (hit?.kind === 'cell-body' && hit.zone === 'middle') || (hit?.kind === 'tab-strip' && !stripShown)
  )
  const ghosts = joining ? drag.tabs : null
  const isDragSource = drag?.source.type === 'panel' && drag.source.panelId === cell.id

  /** Opens Name and icon… for tab `tabId`: under the element standing for it in this cell (its tab, or its top line), else where the menu was. */
  const openLabelEdit = useCallback((tabId: string, at: MenuAt) => {
    const cellEl = document.querySelector(`[data-ws-cell="${CSS.escape(cell.id)}"]`)
    const el = cellEl?.querySelector<HTMLElement>(`[data-ws-tab="${CSS.escape(tabId)}"]:not([aria-hidden="true"])`) ?? null
    setLabelEdit({ tabId, anchor: el ? { current: el } : at ?? anchorBelow(moreRef) })
  }, [moreRef, cell.id])

  // ── The ⋯'s menu, the whole one (outside the mode) ──
  const menuTab = menu ? cell.tabs.find((t) => t.id === menu.tabId) : undefined
  const menuTitle = useTabTitle(menuTab)
  // Only the active tab's widget is mounted: another tab's result is what it showed when last in sight.
  const widgetContent = useWidgetMenuContent(menuTab, menuTab && menuTab.id === active?.id ? widgetResults[menuTab.id] : undefined)
  // Open larger for the menu's tab: by the face it shows (the active tab's), a tab out of sight by its large face.
  const menuFace = menuTab == null ? 'large' : menuTab.id === active?.id ? cellFace.face : 'large'
  // A Numbers widget of one opens its Number larger.
  const menuOnly = menuTab?.kind === 'numbers' && menuTab.config.items.length === 1 ? menuTab.config.items[0] : undefined
  const menuOpened = menuOnly ? numberEntryOf(menuOnly) : menuTab
  const menuOpensLarger = menuOpened != null && tabOpensLarger(menuOpened, menuFace)
  const transferMenu = useTransferMenu('tab', menuTab?.id)
  const menuEntries = menu && menuTab && !editing
    ? cellMenuFor(widgetKindMenuEntries({
        ...(widgetContent ?? NO_WIDGET_MENU),
        onOpenLarger: menuOpensLarger && menuOpened ? () => { void openWidgetLarger(menuOpened.id) } : undefined,
        onNameAndIcon: () => openLabelEdit(menuTab.id, menu.at),
      }), {
        cell,
        tab: menuTab,
        tabTitle: menuTitle,
        collapsed,
        onCollapse: setRowCollapsed,
        ...(columnTrackIds.length > 0 ? { columnCollapsed, onCollapseColumn: setColumnCollapsed } : {}),
        onCloseTab: closeTabAsked,
        onAddTab: (kind, preset) => addTabToCell(cell.id, kind, preset),
        onEditLayout: () => { void useWorkspaceStore.getState().enterEdit({ cellId: cell.id }) },
        ...(transferMenu ? { transfer: transferMenu } : {}),
      })
    : null
  /** The whole menu (a right-click, Shift+F10 / the Menu key): at a point, or under the ⋯. */
  const openMenu = useCallback((tabId: string, at: MenuAt) => setMenu({ tabId, at, part: 'all' }), [])
  /** The ⋯'s menu for tab `tabId` (in the mode the card's), under its button; pressed again, closed. */
  const toggleMenu = useCallback((tabId: string | undefined) => {
    setMenu((m) => (m && m.at === null && m.part === 'widget' ? null : tabId != null ? { tabId, at: null, part: 'widget' } : null))
  }, [])
  const menuOpen = menu != null || addFlow != null

  // A one-widget cell's controls slot, lent to its widget's top line.
  const activeId = active?.id
  // Not in the layout edit mode: nothing opens over the draft.
  const onOpenLarger = cellFace.opensLarger && !editing ? cellFace.openLarger : undefined
  const controls = useMemo<CellControlsValue | null>(() => (stripShown || activeId == null ? null : {
    cellId: cell.id,
    tabs: cell.tabs,
    tabId: activeId,
    title: activeTitle,
    touch: false,
    setMoreButton,
    menuOpen,
    onMore: () => toggleMenu(activeId),
    onOpenLarger,
    collapsed,
    onExpand: () => setRowCollapsed(false),
    claim,
  }), [stripShown, activeId, cell.id, cell.tabs, activeTitle, menuOpen, onOpenLarger, collapsed, setRowCollapsed, claim, setMoreButton, toggleMenu])

  /**
   * A right-click on the top line (a glance widget's: anywhere on it — a
   * Numbers widget's Number opens its own menu first) opens the ⋯ menu there
   * — in the mode, anywhere on the card its menu.
   */
  const onContextMenu = (e: MouseEvent<HTMLElement>) => {
    const tab = active
    if (editing) {
      if (e.defaultPrevented || !tab || !(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return
      e.preventDefault()
      useWorkspaceStore.getState().selectEditCell(cell.id)
      openMenu(tab.id, { x: e.clientX, y: e.clientY })
      return
    }
    if (stripShown || e.defaultPrevented || !tab) return
    // Only one from inside the cell's own element.
    if (!(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return
    if (!isGlanceKind(tab.kind) && !onTopLine(e.currentTarget, e.target)) return
    e.preventDefault()
    openMenu(tab.id, { x: e.clientX, y: e.clientY })
  }
  /** Shift+F10 / the Menu key on the top line opens the ⋯ menu under the ⋯ (a widget's own menu, e.g. a row's, goes first). */
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const tab = active
    // In the mode the card's surface takes the keys (Enter, Shift+F10: its menu).
    if (stripShown || editing || e.defaultPrevented || !tab) return
    if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return
    if (!onTopLine(e.currentTarget, e.target, true)) return
    e.preventDefault()
    openMenu(tab.id, null)
  }

  return (
    <section
      ref={setCell}
      className={[
        styles.cell,
        collapsed ? styles.collapsed : '',
        isDragSource ? styles.dragSource : '',
      ].join(' ')}
      style={{ ...style, viewTransitionName: transitionName('ws-cell', cell.id) }}
      data-ws-cell={cell.id}
      data-edit-selected={editSelected ? '' : undefined}
      data-blueprint={editing && !showContent ? '' : undefined}
      data-ws-cell-title={activeTitle}
      data-ws-card-name={editing ? cardName : undefined}
      data-face={!collapsed && active ? cellFace.face : undefined}
      aria-label={`${activeTitle} cell`}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
    >
      {/* The layout edit mode (E3): the card's surface, under everything else. */}
      {editing && active && <EditCardSurface cell={cell} title={activeTitle} name={cardName} onMenu={(at) => openMenu(active.id, at)} />}
      {stripShown && (
        <div
          className={[styles.header, menuOpen ? styles.headerMenuOpen : ''].join(' ')}
          data-ws-cell-header={cell.id}
          data-edit-layer={editing ? '' : undefined}
        >
          <CellTabStrip
            cell={cell}
            collapsed={collapsed}
            activeCount={activeCount}
            ghosts={ghosts}
            partsKey={editing ? 'edit' : undefined}
            onActivate={(tabId) => {
              const show = () => withViewTransition(() => {
                void setActiveTab(tabId)
                if (collapsed) setRowCollapsed(false)
              })
              // The tab already shown changes nothing: nothing to ask about.
              if ((tabId === active?.id && !collapsed) || !editorsHoldChanges()) show()
              else afterLeavingEditors(() => { show(); focusSwitchedTab(cellRef.current, tabId) })
            }}
            onClose={closeTabAsked}
            onOpenTabMenu={(tabId, p) => openMenu(tabId, p)}
            // In the mode a card takes a new tab from the tray (a chip dragged onto it, or clicked with it selected).
            onAddTab={editing ? undefined : (ref) => setAddFlow({ anchor: anchorBelow(ref) })}
          />
          {stripHit && drag?.insertLeft != null && (
            <span className={styles.insertLine} style={{ left: drag.insertLeft }} aria-hidden="true" data-testid="ws-tab-insert-line" />
          )}
          <StillRoom />
          {/* In the mode the card's ⋯ stands for these (the rulers collapse and expand rows): its room kept here. */}
          {editing ? <span className={styles.editMoreRoom} aria-hidden="true" /> : collapsed ? (
            <TrackExpandButton axis="rows" className={styles.expand} onClick={() => setRowCollapsed(false)} />
          ) : (
            <div className={styles.actions}>
              {onOpenLarger && (
                <button
                  type="button"
                  className={`${styles.action} ${styles.openLarger}`}
                  aria-label={OPEN_LARGER_LABEL}
                  aria-haspopup="dialog"
                  data-tooltip={OPEN_LARGER_LABEL}
                  data-testid="open-larger"
                  onClick={onOpenLarger}
                >
                  <ExpandIcon size={13} />
                </button>
              )}
              <button
                type="button"
                className={styles.action}
                aria-label="Collapse row"
                aria-expanded={true}
                data-tooltip="Collapse"
                onClick={() => setRowCollapsed(true)}
              >
                <ChevronUpIcon />
              </button>
              <button
                ref={setMoreButton}
                type="button"
                className={`${styles.action} ${menu?.at === null ? styles.actionPressed : ''}`}
                aria-label={CELL_OPTIONS_LABEL}
                aria-haspopup="menu"
                aria-expanded={menu != null}
                data-tooltip={CELL_OPTIONS_LABEL}
                onClick={() => toggleMenu(active?.id)}
              >
                <MoreIcon />
              </button>
            </div>
          )}
        </div>
      )}
      {!stripShown && active && ghosts && <JoinPreviewStrip tab={active} ghosts={ghosts} />}
      {(!collapsed || !stripShown) && active && (
        <div className={styles.bodyFrame} data-edit-layer={editing ? '' : undefined}>
          <div
            ref={setBody}
            className={`${styles.body} ${smallFace ? styles.bodySmall : ''}`}
            role={stripShown ? 'tabpanel' : undefined}
            aria-labelledby={stripShown ? `ws-tab-${active.id}` : undefined}
            data-ws-cell-body={cell.id}
            // The cell's controls float over the body's top-right corner (no top line holds them): a face keeps
            // what it must reach out of that corner (`--cell-controls-reserve`).
            data-controls-floating={controls && claims.slots === 0 ? '' : undefined}
            // A small face opens its widget larger (a widget's own click goes first).
            onClick={drag || collapsed ? undefined : smallFaceClick(cellFace)}
          >
            {smallFace && !drag && cellFace.opensLarger && <SmallFaceOpener title={activeTitle} open={cellFace.open} onOpen={cellFace.openLarger} />}
            <CellControlsContext.Provider value={controls}>
              <WidgetFaceContext.Provider value={cellFace.host}>
                {cellFace.open ? (
                  // The popup shows this tab: its one live widget is there.
                  <OpenLargerPlaceholder tabId={faced?.id ?? active.id} title={activeTitle} compact={smallFace} minHeight={heldHeight} />
                ) : (
                  <WidgetBody
                    key={active.id}
                    tab={active}
                    onResult={(result) => setWidgetResult(active.id, result)}
                  />
                )}
              </WidgetFaceContext.Provider>
            </CellControlsContext.Provider>
          </div>
        </div>
      )}
      {controls && claims.slots === 0 && <CellControls value={controls} floating standsForTab={claims.lines === 0} />}
      {editing && !showContent && active && <EditBlueprint tab={active} title={activeTitle} belowStrip={stripShown} />}
      {editing && active && (
        <EditCardControls
          cell={cell}
          name={cardName}
          selected={editSelected && drag == null}
          label={stripShown ? null : activeTitle}
          stripLabel={stripShown ? activeTitle : undefined}
          labelTab={active}
          menuOpen={menu != null}
          setMoreButton={setMoreButton}
          onMore={() => toggleMenu(active.id)}
        />
      )}

      {menu && editing && (
        <EditCardMenu cell={cell} tab={menuTab} at={menu.at} anchorRef={moreRef} onClose={() => setMenu(null)} />
      )}
      {menu && menuEntries && (
        <MenuPopover
          {...(menu.at ? { point: menu.at, restoreFocus: true } : { anchorRef: moreRef, placement: 'bottom-end' as const })}
          width={248}
          label={CELL_OPTIONS_LABEL}
          entries={menuEntries}
          onClose={() => setMenu(null)}
        />
      )}
      {labelEdit && (
        <TabNameIconPopover tabId={labelEdit.tabId} anchor={labelEdit.anchor} onClose={() => setLabelEdit(null)} />
      )}
      {addFlow && (
        <AddWidgetFlow
          cellId={cell.id}
          anchor={addFlow.anchor}
          onClose={() => setAddFlow(null)}
        />
      )}
    </section>
  )
}
