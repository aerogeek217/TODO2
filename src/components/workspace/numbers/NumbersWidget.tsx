import { useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, rectSortingStrategy } from '@dnd-kit/sortable'
import { DRAG_ACTIVATION_DISTANCE_PX } from '../../../constants'
import { numberEntryOf, type NumberItem } from '../../../models/glance-widgets'
import { numberTitle, type NumbersTab } from '../../../models/workspace-layout'
import { useIsMobile } from '../../../hooks/use-is-mobile'
import { useSortableRow } from '../../../hooks/use-sortable-row'
import { WidgetFaceContext } from '../../../hooks/use-widget-face'
import { afterLeavingEditors } from '../../../stores/editor-leave'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { trackHot } from '../../../utils/hot-attr'
import type { WidgetFace } from '../../../utils/widget-face'
import { panelOfTab } from '../../../utils/workspace-layout-queries'
import { RemoveButton } from '../../shared/RemoveButton'
import { CellControlsContext, type CellControlsValue } from '../cell-controls'
import { smallFaceClick, useCellFace, useHeldBodyHeight } from '../cell-face'
import type { GlanceResult } from '../glance/glance-hooks'
import type { GlanceSummary } from '../glance/glance-summary'
import { OpenLargerPlaceholder } from '../OpenLargerPlaceholder'
import { CellControls } from '../WidgetTopLine'
import { useWorkspaceDrag } from '../workspace-drag'
import { NumberBody } from './NumberBody'
import { showNumberDrill } from './number-drill'
import { NUMBER_MENU_LABEL, numberMenuEntries, type NumberMenuParts } from './number-menu'
import { useTransferMenu } from '../cell-menu'
import { MenuPopover } from '../../shared/MenuPopover'
import styles from './NumbersWidget.module.css'

/** A Number never collapses on its own (its cell's row does): no Expand. */
const NOOP = () => {}

/** On a Number while hovered or holding the focus: its own controls show by it (not the whole cell's hover). */
const NUMBER_HOT_ATTR = 'data-number-hot'

/** Marks a Number of a Numbers widget with its id: its right-click and Shift+F10 open its own menu. */
const NUMBER_ITEM_ATTR = 'data-number-item'

/** Whether a key opens a context menu (Shift+F10, the Menu key). */
const isMenuKey = (e: KeyboardEvent) => e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)

/**
 * A Numbers widget (Numbers widget C3): its Numbers side by side,
 * evenly divided — wrapping onto another line when they can't each keep
 * their 72px —, with no top line of its own.
 *
 * - Of two or more (`SeveralNumbers`): alone in its cell, the cell's
 *   controls (its ⋯: Add number, Name and icon…, Move / Copy to layout,
 *   Remove widget, Collapse, Edit layout) float over the widget's corner,
 *   in a gutter clear of every Number. Each Number has its own face, its
 *   own ⋯ and Open larger (shown on its own hover) and its ×; its ⋯ — and
 *   a right-click or Shift+F10 on it — opens its own menu (C4,
 *   `number-menu`). A fit row (or a collapsed one, `WidgetFaceContext`'s
 *   forced small face) draws every Number at its small face. A Number
 *   drags to reorder inside its widget only (C5: its own `DndContext`, as
 *   the List board's tiles; not on touch, nor in the layout edit mode,
 *   where the card drags whole), one undo step `Moved “Open”`; Move out is
 *   its way out.
 * - Of one: drawn as its Number, as a lone Number always was — its face
 *   is the cell's (`FilledCell` opens it larger, its placeholder in the
 *   cell's body), and the cell's ⋯ holds its entries with the widget's;
 *   its lines go to the cell (`onResult`, the menu's Copy).
 */
export function NumbersWidget({ tab, onResult }: { tab: NumbersTab; onResult?: (result: GlanceResult) => void }) {
  const only = tab.config.items.length === 1 ? tab.config.items[0] : undefined
  if (only) {
    return (
      <div className={styles.strip} data-numbers-widget={tab.id} data-single="">
        <div className={styles.slot} {...{ [NUMBER_ITEM_ATTR]: only.id }}>
          <NumberBody item={only} onResult={onResult} onDrill={showNumberDrill} />
        </div>
      </div>
    )
  }
  return <SeveralNumbers tab={tab} />
}

function SeveralNumbers({ tab }: { tab: NumbersTab }) {
  const smallFaces = useContext(WidgetFaceContext).forced === 'small'
  const dragging = useWorkspaceDrag() != null
  const editing = useWorkspaceStore((s) => s.editing != null)
  const cellId = useWorkspaceStore((s) => (s.working ? panelOfTab(s.working, tab.id)?.id : undefined)) ?? ''
  const items = tab.config.items
  const [menu, setMenu] = useState<{ itemId: string; at: { x: number; y: number } | null } | null>(null)
  const moreButtons = useRef(new Map<string, HTMLButtonElement>())
  const menuAnchor = useMemo(() => ({
    get current(): HTMLElement | null {
      return menu ? moreButtons.current.get(menu.itemId) ?? null : null
    },
  }), [menu])
  /** What each Number last reported (its lines, for Copy) and the face it shows (Open larger), by id. */
  const [summaries, setSummaries] = useState<Readonly<Record<string, GlanceSummary>>>({})
  const [faces, setFaces] = useState<Readonly<Record<string, WidgetFace>>>({})
  const onResult = useCallback((id: string, result: GlanceResult) => setSummaries((r) => (r[id] === result.summary ? r : { ...r, [id]: result.summary })), [])
  const onFace = useCallback((id: string, face: WidgetFace) => setFaces((f) => (f[id] === face ? f : { ...f, [id]: face })), [])
  /** A Number's ⋯ (pressed again: closed) or its right-click / Shift+F10. */
  const openMenu = useCallback((itemId: string, at: { x: number; y: number } | null) => {
    setMenu((m) => (m && m.itemId === itemId && at == null && m.at == null ? null : { itemId, at }))
  }, [])
  const setMoreButton = useCallback((itemId: string, el: HTMLButtonElement | null) => {
    if (el) moreButtons.current.set(itemId, el)
    else moreButtons.current.delete(itemId)
  }, [])
  const menuItem = menu ? items.find((i) => i.id === menu.itemId) : undefined
  const touch = useIsMobile()
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: DRAG_ACTIVATION_DISTANCE_PX } }))
  // A press that ended a drag is no click: the Number it ends on doesn't open.
  const sorted = useRef(false)
  const stripRef = useRef<HTMLDivElement | null>(null)
  // Only over the widget is a drop a place: dragged out of it, a Number goes back (Move out is its way out).
  const collision = useCallback<CollisionDetection>((args) => {
    const p = args.pointerCoordinates
    const r = stripRef.current?.getBoundingClientRect()
    if (!p || !r || p.x < r.left || p.x > r.right || p.y < r.top || p.y > r.bottom) return []
    return closestCenter(args)
  }, [])
  const endSort = () => { window.setTimeout(() => { sorted.current = false }, 0) }
  const onDragEnd = (e: DragEndEvent) => {
    endSort()
    if (!e.over || e.active.id === e.over.id) return
    const [itemId, overId] = [String(e.active.id), String(e.over.id)]
    afterLeavingEditors(() => useWorkspaceStore.getState().moveNumber(itemId, overId))
  }

  return (
    <div ref={stripRef} className={styles.strip} data-numbers-widget={tab.id}>
      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        autoScroll={false}
        onDragStart={() => {
          sorted.current = true
          setMenu(null)
        }}
        onDragEnd={onDragEnd}
        onDragCancel={endSort}
      >
        <SortableContext items={items.map((i) => i.id)} strategy={rectSortingStrategy}>
          {items.map((item) => (
            <NumberSlot
              key={item.id}
              cellId={cellId}
              item={item}
              smallFaces={smallFaces}
              dragging={dragging}
              editing={editing}
              sortable={!touch && !editing && !dragging}
              sorted={sorted}
              menuOpen={menu?.itemId === item.id}
              onMenu={openMenu}
              setMoreButton={setMoreButton}
              onResult={onResult}
              onFace={onFace}
            />
          ))}
        </SortableContext>
      </DndContext>
      {menu && menuItem && !editing && (
        <NumberMenu
          item={menuItem}
          hasOthers={items.length > 1}
          face={faces[menuItem.id] ?? 'large'}
          summary={summaries[menuItem.id]}
          at={menu.at}
          anchorRef={menuAnchor}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  )
}

function NumberSlot({ cellId, item, smallFaces, dragging, editing, sortable, sorted, menuOpen, onMenu, setMoreButton, onResult, onFace }: {
  cellId: string
  item: NumberItem
  smallFaces: boolean
  dragging: boolean
  /** The layout edit mode: the Number takes no presses (its card does). */
  editing: boolean
  /** Whether a press drags the Number to reorder it in its widget. */
  sortable: boolean
  /** Set while a reorder drag is on (and its release's click): no click opens anything then. */
  sorted: RefObject<boolean>
  menuOpen: boolean
  onMenu: (itemId: string, at: { x: number; y: number } | null) => void
  setMoreButton: (itemId: string, el: HTMLButtonElement | null) => void
  onResult: (itemId: string, result: GlanceResult) => void
  onFace: (itemId: string, face: WidgetFace) => void
}) {
  const number = numberEntryOf(item)
  const title = numberTitle(item)
  const itemId = item.id
  const face = useCellFace(number, { forced: smallFaces ? 'small' : undefined })
  useEffect(() => { onFace(itemId, face.face) }, [onFace, itemId, face.face])
  const [setHeldBody, heldHeight] = useHeldBodyHeight(itemId, smallFaces)
  const sort = useSortableRow(item.id)
  const setSortNode = sort.setNodeRef
  const setSlot = useCallback((el: HTMLDivElement | null) => {
    setSortNode(el)
    const stopHot = trackHot(el, NUMBER_HOT_ATTR, { hover: true, focus: true })
    return () => {
      stopHot?.()
      setSortNode(null)
    }
  }, [setSortNode])

  /** The Number's top lines mounted: with none (a compact placeholder), its controls stand for it. */
  const [lines, setLines] = useState(0)
  const claim = useCallback(() => {
    setLines((n) => n + 1)
    return () => setLines((n) => n - 1)
  }, [])
  // Memoized, as FilledCell's: every consumer of the context re-renders when it changes.
  const opensLarger = face.opensLarger
  const openLarger = face.openLarger
  const icon = item.icon
  const controls = useMemo<CellControlsValue>(() => ({
    cellId,
    tabs: [{ id: itemId, ...(icon ? { icon } : {}) }],
    tabId: itemId,
    title,
    touch: false,
    setMoreButton: (el) => {
      setMoreButton(itemId, el)
      return undefined
    },
    menuOpen,
    onMore: () => onMenu(itemId, null),
    moreLabel: NUMBER_MENU_LABEL,
    ...(opensLarger ? { onOpenLarger: openLarger } : {}),
    collapsed: false,
    onExpand: NOOP,
    claim,
  }), [cellId, itemId, icon, title, menuOpen, onMenu, setMoreButton, opensLarger, openLarger, claim])
  const report = useCallback((result: GlanceResult) => onResult(itemId, result), [onResult, itemId])
  const small = face.face === 'small'

  /** A right-click on the Number: its own menu there (the cell's goes no further). */
  const onContextMenu = (e: MouseEvent<HTMLDivElement>) => {
    if (editing || e.defaultPrevented) return
    e.preventDefault()
    onMenu(itemId, { x: e.clientX, y: e.clientY })
  }
  /** Shift+F10 / the Menu key in the Number: its own menu, under its ⋯. */
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (editing || e.defaultPrevented || !isMenuKey(e)) return
    e.preventDefault()
    onMenu(itemId, null)
  }

  return (
    <div
      ref={setSlot}
      className={styles.slot}
      {...{ [NUMBER_ITEM_ATTR]: itemId }}
      data-dragging={sort.isDragging ? 'true' : undefined}
      style={sortable ? sort.style : undefined}
      {...(sortable ? sort.listeners : undefined)}
      onClickCapture={(e) => {
        if (!sorted.current) return
        e.preventDefault()
        e.stopPropagation()
      }}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
    >
      <div
        ref={setHeldBody}
        className={`${styles.body} ${small ? styles.bodySmall : ''}`}
        // A small face opens its Number larger (the Number's own click goes first).
        onClick={dragging ? undefined : smallFaceClick(face)}
      >
        <CellControlsContext.Provider value={controls}>
          <WidgetFaceContext.Provider value={face.host}>
            {face.open ? (
              // The popup shows this Number: its one live face is there.
              <OpenLargerPlaceholder tabId={itemId} title={title} compact={small} minHeight={heldHeight} />
            ) : (
              <NumberBody item={item} onResult={report} onDrill={showNumberDrill} />
            )}
          </WidgetFaceContext.Provider>
        </CellControlsContext.Provider>
      </div>
      <CellControls value={controls} floating standsForTab={lines === 0} />
      <RemoveButton
        className={styles.close}
        iconSize={10}
        label={`Remove “${title}”`}
        tooltip
        onClick={(e) => {
          e.preventDefault()
          afterLeavingEditors(() => useWorkspaceStore.getState().removeWidget(itemId))
        }}
      />
    </div>
  )
}

/** A Number's menu, open: at a point (a right-click) or under its ⋯ (`anchorRef`). */
function NumberMenu({ at, anchorRef, onClose, ...parts }: Omit<NumberMenuParts, 'transfer'> & {
  at: { x: number; y: number } | null
  anchorRef: RefObject<HTMLElement | null>
  onClose: () => void
}) {
  const transfer = useTransferMenu('number', parts.item.id)
  const entries = numberMenuEntries({ ...parts, transfer })
  return (
    <MenuPopover
      {...(at ? { point: at, restoreFocus: true } : { anchorRef, placement: 'bottom-end' as const })}
      width={248}
      label={NUMBER_MENU_LABEL}
      entries={entries}
      onClose={onClose}
    />
  )
}
