import { describe, it, expect, vi, afterEach } from 'vitest'
import { copyAddress, copyMapAsText, exportMap, nodeAddresses } from '../../services/maps/map-export'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useTodoStore } from '../../stores/todo-store'
import { useUndoStore } from '../../stores/undo-store'
import type { PersistedMapDoc } from '../../models/maps/map-doc'
import type { PersistedTodoItem } from '../../models'

/** A map's exports from its menu and the palette: Copy as text on the clipboard, and Save picture / Print asked of the Maps page. */

const AT = new Date('2026-12-08T09:00:00.000Z')

function map(id: number, nodes: PersistedMapDoc['nodes']): PersistedMapDoc {
  return { id, name: `Plan ${id}`, sortOrder: id, view: 'canvas', nodes, links: [], createdAt: AT, modifiedAt: AT }
}

function useClipboard(write: (text: string) => Promise<void>) {
  const writeText = vi.fn(write)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  return writeText
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard')
})

describe('copyMapAsText', () => {
  it('puts the map on the clipboard as text, a task item with its live title and state, and says so', async () => {
    useTodoStore.setState({ loaded: true, todos: [{ id: 5, title: 'Book the room', isCompleted: true } as PersistedTodoItem] })
    useMapsStore.setState({
      loaded: true,
      openMapId: 1,
      kinds: [{ id: 1, name: 'Risk', icon: 'risk', color: '#e9a23b', sortOrder: 0 }],
      maps: [map(1, [
        { id: 'P', parentId: null, order: 0, role: 'part', text: 'Launch', at: { x: 0, y: 0 } },
        { id: 'a', parentId: 'P', order: 0, role: 'item', text: 'Old title', taskId: 5 },
        { id: 'b', parentId: 'P', order: 1, role: 'item', text: 'Venue falls through', kindId: 1, notes: 'Not copied' },
      ])],
    })
    const writeText = useClipboard(() => Promise.resolve())
    expect(await copyMapAsText(1)).toBe(true)
    expect(writeText).toHaveBeenCalledWith('Launch\n  - [x] Book the room\n  - Risk: Venue falls through\n')
    expect(useUndoStore.getState().snackbar?.description).toBe('Copied “Plan 1” as text')
  })

  it('an empty map copies nothing; a refused clipboard says so', async () => {
    useMapsStore.setState({ loaded: true, openMapId: 1, kinds: [], maps: [map(1, []), map(2, [{ id: 'u', parentId: null, order: 0, role: 'item', text: 'Loose' }])] })
    const writeText = useClipboard(() => Promise.reject(new Error('denied')))
    expect(await copyMapAsText(1)).toBe(false)
    expect(writeText).not.toHaveBeenCalled()
    expect(await copyMapAsText(2)).toBe(false)
    expect(useUndoStore.getState().snackbar?.description).toBe('Couldn’t copy: the browser didn’t allow access to the clipboard.')
  })
})

describe('Copy link', () => {
  it('reads an item’s words and details, a task item’s from its task, and copies one address', async () => {
    useTodoStore.setState({ loaded: true, todos: [{ id: 5, title: 'Book', notes: 'https://example.com/room', isCompleted: false } as PersistedTodoItem] })
    expect(nodeAddresses({ id: 'a', parentId: null, order: 0, role: 'item', text: 'See www.example.org', notes: 'https://example.com/x' })).toEqual(['www.example.org', 'https://example.com/x'])
    expect(nodeAddresses({ id: 'b', parentId: null, order: 1, role: 'item', text: 'Book', taskId: 5 })).toEqual(['https://example.com/room'])
    const writeText = useClipboard(() => Promise.resolve())
    await copyAddress('https://example.com/x')
    expect(writeText).toHaveBeenCalledWith('https://example.com/x')
    expect(useUndoStore.getState().snackbar?.description).toBe('Copied the link')
  })
})

describe('exportMap', () => {
  it('opens the map and asks the Maps page for the picture or the print', () => {
    useMapsStore.setState({ loaded: true, openMapId: 1, kinds: [], maps: [map(1, []), map(2, [])] })
    exportMap(2, 'picture')
    expect(useMapsStore.getState().openMapId).toBe(2)
    expect(useMapDialogsStore.getState().exportRequest).toMatchObject({ mapId: 2, kind: 'picture' })
    exportMap(2, 'print')
    expect(useMapDialogsStore.getState().exportRequest).toMatchObject({ mapId: 2, kind: 'print' })
  })
})
