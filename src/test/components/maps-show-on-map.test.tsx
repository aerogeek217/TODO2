import { describe, it, expect, afterEach } from 'vitest'
import { useContext, useEffect, useState } from 'react'
import { render, cleanup, act } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, useBlocker, useNavigate } from 'react-router'
import { MapsTaskMenu } from '../../components/maps/MapsTaskMenu'
import { TaskMenuExtrasContext } from '../../components/task/task-menu-extras'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import type { PersistedTodoItem } from '../../models'
import type { MenuEntry } from '../../components/shared/MenuPopover'

/**
 * Show on map travels with its navigation: arriving on `/maps` opens the
 * map and marks the item; a navigation cancelled at the leave question
 * never arrives, and a later plain visit to Maps asks nothing.
 */

afterEach(cleanup)

const AT = new Date('2026-12-07T10:00:00.000Z')
const TASK = { id: 9, title: 'Hire a caterer' } as PersistedTodoItem

/** What the Tasks side hands the test, set after each render. */
const handles: { showOnMap: (() => void) | null; goToMaps: (() => void) | null; blocker: ReturnType<typeof useBlocker> | null } = {
  showOnMap: null, goToMaps: null, blocker: null,
}

/** The Tasks side: a menu's extras for TASK, and an editor that blocks leaving while `holding`. */
function TasksSide() {
  const extras = useContext(TaskMenuExtrasContext)
  const navigate = useNavigate()
  const [holding] = useState(true)
  const blocker = useBlocker(() => holding)
  const entry = extras?.(TASK).find((e): e is Extract<MenuEntry, { kind: 'item' }> => e.kind === 'item' && e.label === 'Show on map')
  useEffect(() => {
    handles.blocker = blocker
    handles.showOnMap = entry ? () => entry.onSelect?.() : null
    handles.goToMaps = () => { void navigate('/maps') }
  })
  return null
}

function setup(): ReturnType<typeof createMemoryRouter> {
  useMapsStore.setState({
    loaded: true,
    openMapId: 1,
    maps: [1, 2].map((id) => ({
      id, name: `Map ${id}`, sortOrder: id, view: 'outline' as const, links: [], createdAt: AT, modifiedAt: AT,
      nodes: id === 2 ? [{ id: 'n', parentId: null, order: 0, role: 'item' as const, text: 'Hire a caterer', taskId: 9 }] : [],
    })),
  })
  const router = createMemoryRouter([{
    path: '*',
    element: <MapsTaskMenu enabled><Routes /></MapsTaskMenu>,
  }])
  render(<RouterProvider router={router} />)
  return router
}

function Routes() {
  return <TasksSide />
}

describe('Show on map', () => {
  it('a navigation cancelled at the leave question takes its request with it', async () => {
    const router = setup()
    expect(handles.showOnMap).not.toBeNull()
    await act(async () => { handles.showOnMap?.() })
    expect(handles.blocker?.state).toBe('blocked')
    await act(async () => { handles.blocker?.reset?.() })
    expect(router.state.location.pathname).toBe('/')
    expect(useMapsStore.getState().openMapId).toBe(1)
    expect(useMapDialogsStore.getState().reveal).toBeNull()

    // Later, a plain visit to Maps (the editor let go): nothing is replayed.
    await act(async () => { handles.goToMaps?.() })
    await act(async () => { handles.blocker?.proceed?.() })
    expect(router.state.location.pathname).toBe('/maps')
    expect(useMapsStore.getState().openMapId).toBe(1)
    expect(useMapDialogsStore.getState().reveal).toBeNull()
  })

  it('a navigation let through opens the map at the item, marked, once', async () => {
    const router = setup()
    await act(async () => { handles.showOnMap?.() })
    await act(async () => { handles.blocker?.proceed?.() })
    expect(router.state.location.pathname).toBe('/maps')
    expect(useMapsStore.getState().openMapId).toBe(2)
    expect(useMapDialogsStore.getState().reveal).toMatchObject({ mapId: 2, nodeId: 'n', mark: true })
  })
})
