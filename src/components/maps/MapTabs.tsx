import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent, type Modifier } from '@dnd-kit/core'
import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { PersistedMapDoc } from '../../models/maps/map-doc'
import { DRAG_ACTIVATION_DISTANCE_PX } from '../../constants'
import { useMapsStore } from '../../stores/maps/maps-store'
import { tabbedMaps } from '../../utils/maps/map-tabs'
import { toggleOutlineOrder } from '../../utils/maps/outline'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { copyMapAsText, exportMap } from '../../services/maps/map-export'
import { MenuPopover, type MenuEntry } from '../shared/MenuPopover'
import { CheckCircleIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, CopyIcon, PencilIcon, PlusIcon, TrashIcon } from '../shared/icons'
import { AppIcon } from '../shared/AppIcon'
import { hueAttr, hueColor } from '../../utils/layout-hue'
import { MapGlyph } from './MapKindGlyph'
import { MapList } from './MapList'
import styles from './MapTabs.module.css'

/** Only sideways: the tabs reorder along the bar. */
const horizontalOnly: Modifier = ({ transform }) => ({ ...transform, y: 0 })

const dragIdOf = (id: number) => `map-${id}`

/** A tab's place for its menu: under it (keyboard) or at the pointer. */
type MenuPoint = { x: number; y: number }

/**
 * The maps as tabs in the Maps top row (an archived one only while it is
 * open), then `+` (New map) and All maps (`MapList`), drawn and
 * handled as the layout tabs are: a click or Enter / Space opens a map;
 * ← → / Home / End move the focus; right-click or Shift+F10 / the
 * context-menu key opens the tab's menu (Add tasks… into its Unsorted;
 * Copy as text, Save picture, Print / Save as PDF…; Name, icon and color…,
 * Duplicate map…, Move left / right, Archive map or Restore map, Remove map…); a drag sideways reorders.
 * A tab draws its map's icon (the map glyph until one is picked; none for
 * No icon), in the map's color while open, as a layout's tab draws its
 * hue. The open map is remembered in this browser.
 */
export function MapTabs() {
  const all = useMapsStore((s) => s.maps)
  const openMapId = useMapsStore((s) => s.openMapId)
  const maps = tabbedMaps(all, openMapId)
  const loaded = useMapsStore((s) => s.loaded)
  const openDialog = useMapDialogsStore((s) => s.openDialog)
  const [menu, setMenu] = useState<{ id: number | null } & MenuPoint | null>(null)
  const [list, setList] = useState<HTMLElement | null>(null)
  const tabEls = useRef(new Map<string, HTMLDivElement>())
  // The open map's tab is in view, however many there are.
  const tabCount = maps.length
  useLayoutEffect(() => {
    if (loaded && openMapId !== null && tabCount > 0) tabEls.current.get(dragIdOf(openMapId))?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [loaded, openMapId, tabCount])
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: DRAG_ACTIVATION_DISTANCE_PX } }))
  // A right-click on the top row past the tabs: the open map's menu (with none, New map…).
  const asked = useMapDialogsStore((s) => s.tabMenu)
  if (!loaded) return null
  const shownMenu = menu ?? (asked ? { id: openMapId, x: asked.x, y: asked.y } : null)

  const store = useMapsStore.getState
  const ids = maps.map((m) => dragIdOf(m.id))
  const focusKey = openMapId != null ? dragIdOf(openMapId) : ids[0]
  const indexOf = (id: number) => maps.findIndex((m) => m.id === id)
  const nameOf = (id: number) => maps.find((m) => m.id === id)?.name ?? ''

  const focusSibling = (from: string, delta: 1 | -1 | 'first' | 'last') => {
    const i = ids.indexOf(from)
    const n = ids.length
    const next = delta === 'first' ? 0 : delta === 'last' ? n - 1 : (i + delta + n) % n
    const key = ids[next]
    if (key) tabEls.current.get(key)?.focus()
  }

  const move = (id: number, to: number) => {
    const order = maps.map((m) => m.id).filter((m) => m !== id)
    order.splice(Math.max(0, Math.min(order.length, to)), 0, id)
    void store().reorderMaps(order)
  }

  const onDragEnd = (e: DragEndEvent) => {
    const to = e.over ? ids.indexOf(String(e.over.id)) : -1
    const moved = maps[ids.indexOf(String(e.active.id))]
    if (moved && to >= 0 && e.active.id !== e.over?.id) move(moved.id, to)
  }

  const menuEntries = (id: number | null): MenuEntry[] => {
    if (id === null || indexOf(id) < 0) return [{ kind: 'item', label: 'New map…', icon: <PlusIcon />, onSelect: () => openDialog({ kind: 'new' }) }]
    const index = indexOf(id)
    const doc = maps.find((m) => m.id === id)
    const empty = (doc?.nodes.length ?? 0) === 0
    return [
      {
        kind: 'item',
        label: 'Add tasks…',
        icon: <CheckCircleIcon />,
        onSelect: () => {
          // Into the map's Unsorted, which shows the map first.
          store().openMap(id)
          useMapDialogsStore.getState().openAddTasks(id, { parentId: null })
        },
      },
      { kind: 'separator' },
      { kind: 'item', label: 'Copy as text', icon: <CopyIcon />, disabled: empty, onSelect: () => { void copyMapAsText(id) } },
      { kind: 'item', label: 'Save picture', disabled: empty, onSelect: () => exportMap(id, 'picture') },
      { kind: 'item', label: 'Print / Save as PDF…', onSelect: () => exportMap(id, 'print') },
      { kind: 'separator' },
      {
        // Off, the Outline reads the boxes as the Canvas lays them out; on, in an order of its own (Alt+Shift+↑ / ↓ there).
        kind: 'item',
        label: 'Outline’s own order',
        checkbox: true,
        checked: doc?.manualOrder === true,
        onSelect: () => {
          store().openMap(id)
          store().edit('Changed outline order', toggleOutlineOrder)
        },
      },
      { kind: 'item', label: 'Name, icon and color…', icon: <PencilIcon />, onSelect: () => openDialog({ kind: 'rename', mapId: id }) },
      { kind: 'item', label: 'Duplicate map…', icon: <CopyIcon />, onSelect: () => openDialog({ kind: 'duplicate', mapId: id }) },
      { kind: 'item', label: 'Move left', icon: <ChevronLeftIcon />, disabled: index <= 0, onSelect: () => move(id, index - 1) },
      { kind: 'item', label: 'Move right', icon: <ChevronRightIcon />, disabled: index < 0 || index >= maps.length - 1, onSelect: () => move(id, index + 1) },
      { kind: 'separator' },
      { kind: 'item', label: doc?.archived ? 'Restore map' : 'Archive map', onSelect: () => { store().setMapArchived(id, doc?.archived !== true) } },
      { kind: 'item', label: 'Remove map…', icon: <TrashIcon />, danger: true, onSelect: () => openDialog({ kind: 'remove', mapId: id }) },
    ]
  }

  return (
    <div className={styles.tabStrip}>
      <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[horizontalOnly]} autoScroll={false} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
          <div
            className={styles.tabs}
            role="tablist"
            aria-label="Maps"
            // More tabs than there is room for: the wheel moves along them.
            onWheel={(e) => { if (e.deltaX === 0) e.currentTarget.scrollLeft += e.deltaY }}
          >
            {maps.map((m) => {
              const key = dragIdOf(m.id)
              return (
                <SortableMapTab
                  key={m.id}
                  dragId={key}
                  map={m}
                  active={m.id === openMapId}
                  focusable={key === focusKey}
                  onActivate={() => store().openMap(m.id)}
                  onOpenMenu={(p) => setMenu({ id: m.id, ...p })}
                  onFocusSibling={(d) => focusSibling(key, d)}
                  setRef={(el) => {
                    if (el) tabEls.current.set(key, el)
                    else tabEls.current.delete(key)
                  }}
                />
              )
            })}
          </div>
        </SortableContext>
      </DndContext>
      <button
        type="button"
        className={styles.add}
        aria-label="New map"
        data-tooltip="New map"
        onClick={() => openDialog({ kind: 'new' })}
      >
        <PlusIcon />
      </button>
      {(all.length > 1 || all.length > maps.length) && (
        <button
          type="button"
          className={styles.add}
          aria-label="All maps"
          aria-haspopup="dialog"
          aria-expanded={list !== null}
          data-tooltip="All maps"
          onClick={(e) => { const el = e.currentTarget; setList((was) => (was ? null : el)) }}
        >
          <ChevronDownIcon />
        </button>
      )}
      {list && <MapList anchor={list} onClose={() => setList(null)} />}
      {shownMenu && (
        <MenuPopover
          point={{ x: shownMenu.x, y: shownMenu.y }}
          width={220}
          label={shownMenu.id === null ? 'Maps' : `Map ${nameOf(shownMenu.id)}`}
          entries={menuEntries(shownMenu.id)}
          restoreFocus
          closeOnScroll
          onClose={() => {
            setMenu(null)
            if (asked) useMapDialogsStore.getState().tabMenuTaken(asked.token)
          }}
        />
      )}
    </div>
  )
}

interface MapTabProps {
  map: PersistedMapDoc
  active: boolean
  /** The tab the Tab key reaches (roving focus). */
  focusable: boolean
  onActivate: () => void
  onOpenMenu: (point: MenuPoint) => void
  onFocusSibling: (delta: 1 | -1 | 'first' | 'last') => void
  setRef: (el: HTMLDivElement | null) => void
}

function SortableMapTab({ dragId, map, active, focusable, onActivate, onOpenMenu, onFocusSibling, setRef }: MapTabProps & { dragId: string }) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id: dragId })
  return (
    <div
      ref={(el) => { setNodeRef(el); setRef(el) }}
      {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition, '--map-hue': hueColor(map.hue) } as CSSProperties}
      role="tab"
      aria-selected={active}
      tabIndex={focusable ? 0 : -1}
      data-map-tab={map.id}
      data-map-hue={hueAttr(map.hue)}
      className={[styles.tab, active ? styles.tabActive : '', isDragging ? styles.tabDragging : ''].join(' ')}
      data-tooltip={map.name}
      onClick={() => { if (!active) onActivate() }}
      onContextMenu={(e) => {
        e.preventDefault()
        onOpenMenu({ x: e.clientX, y: e.clientY })
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') { if (!active) onActivate() }
        else if (e.key === 'ArrowRight') onFocusSibling(1)
        else if (e.key === 'ArrowLeft') onFocusSibling(-1)
        else if (e.key === 'Home') onFocusSibling('first')
        else if (e.key === 'End') onFocusSibling('last')
        else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
          const r = e.currentTarget.getBoundingClientRect()
          onOpenMenu({ x: r.left, y: r.bottom + 4 })
        } else return
        // A key the tab handles is the tab's: the app's shortcuts never see it.
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {map.icon?.kind !== 'none' && (
        <span className={styles.tabIcon} data-map-tab-icon="">{map.icon ? <AppIcon icon={map.icon} size={12} /> : <MapGlyph />}</span>
      )}
      <span className={styles.tabName}>{map.name}</span>
      {map.archived && <span className={styles.tabNote}>Archived</span>}
    </div>
  )
}
