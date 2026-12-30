import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import type { PersistedTodoItem } from '../../models'
import type { PersistedMapDoc } from '../../models/maps/map-doc'
import { ROUTE_MAPS } from '../../routes'
import { mapRepository } from '../../data/maps/map-repository'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { startOfToday } from '../../utils/date'
import type { MenuEntry } from '../shared/MenuPopover'
import { TaskMenuExtrasContext } from '../task/task-menu-extras'
import { planForDayEntries } from '../task/plan-menu'
import { MapGlyph } from './MapKindGlyph'

/** The key of Show on map's request in the navigation's state. */
const SHOW_ON_MAP = 'mapsShowOnMap'

type ShowOnMapState = { [SHOW_ON_MAP]: { mapId: number; nodeId: string } }

/** The item a navigation's state asks Maps to show, if it asks. */
function showOnMapOf(state: unknown): { mapId: number; nodeId: string } | null {
  if (typeof state !== 'object' || state === null || !(SHOW_ON_MAP in state)) return null
  const asked: unknown = (state as Record<string, unknown>)[SHOW_ON_MAP]
  if (typeof asked !== 'object' || asked === null) return null
  const { mapId, nodeId } = asked as Record<string, unknown>
  return typeof mapId === 'number' && typeof nodeId === 'string' ? { mapId, nodeId } : null
}

/**
 * Show on map, in the task's menu (README › Risk › decided: a task leads back
 * to its map through its menu, not a line in its popup): Maps supplies it
 * through the task menu's surface entries (`TaskMenuExtrasContext`), for a
 * task that sits on a map. Those entries take the place of the menu's own
 * Plan for day ›, so it is given here too, as the menu gives it.
 *
 * Choosing it goes to `/maps` (`navigate`, so an editor holding changes asks
 * first) carrying the item in the navigation's own state; arriving there
 * opens the map, and the drawing unfolds the item's parents, brings it into
 * view and marks it (`map-dialogs-store.revealNode`). A navigation cancelled
 * at the question (Keep editing) never arrives, so its request goes with it:
 * a later visit to Maps opens on the map last open. A Planner row
 * has its own entries (its provider is nearer), so its menu has no Show on
 * map.
 *
 * Which tasks sit on a map: the Maps store's maps once Maps has read them;
 * before that (Maps not opened since the page loaded) a copy read here at
 * each change of route, so the Tasks side never loads the Maps store.
 */
export function MapsTaskMenu({ enabled, children }: {
  /** Off (a phone: Maps is desktop only), the menu is left as it is. */
  enabled: boolean
  children: ReactNode
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const { pathname } = location
  // Arriving on `/maps` by Show on map: once per navigation (coming back to that history entry asks nothing again).
  const shownKey = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!enabled || pathname !== ROUTE_MAPS || shownKey.current === location.key) return
    const asked = showOnMapOf(location.state)
    if (!asked) return
    shownKey.current = location.key
    useMapsStore.getState().openMap(asked.mapId)
    useMapDialogsStore.getState().revealNode(asked.mapId, asked.nodeId, true)
  }, [enabled, pathname, location.key, location.state])
  const readRef = useRef<readonly PersistedMapDoc[]>([])
  useEffect(() => {
    if (!enabled || useMapsStore.getState().loaded) return
    let live = true
    void mapRepository.getAll()
      .then((rows) => { if (live) readRef.current = rows.map((r) => r.map) })
      .catch(() => {})
    return () => { live = false }
  }, [enabled, pathname])
  const extras = useCallback((todo: PersistedTodoItem): readonly MenuEntry[] => {
    const plan = planForDayEntries(todo, startOfToday())
    const store = useMapsStore.getState()
    for (const m of store.loaded ? store.maps : readRef.current) {
      const node = m.nodes.find((n) => n.taskId === todo.id)
      if (!node) continue
      const showOnMap: MenuEntry = {
        kind: 'item',
        label: 'Show on map',
        icon: <MapGlyph size={14} />,
        note: m.name,
        onSelect: () => {
          const state: ShowOnMapState = { [SHOW_ON_MAP]: { mapId: m.id, nodeId: node.id } }
          void navigate(ROUTE_MAPS, { state })
        },
      }
      return [...plan, showOnMap]
    }
    return plan
  }, [navigate])
  return <TaskMenuExtrasContext.Provider value={enabled ? extras : null}>{children}</TaskMenuExtrasContext.Provider>
}
