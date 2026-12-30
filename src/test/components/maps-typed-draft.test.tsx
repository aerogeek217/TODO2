import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, render, screen, cleanup, fireEvent } from '@testing-library/react'
import { MapNotesPopover } from '../../components/maps/MapNotesPopover'
import { MapLinkLabelPopover } from '../../components/maps/MapLinkLabelPopover'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useUndoStore } from '../../stores/undo-store'
import { settleModuleWork } from '../../utils/module-reset'
import { db } from '../../data/database'
import { EditorView } from '@codemirror/view'
import { MAP_NOTES_MAX, type MapNode } from '../../models/maps/map-doc'
import { resetDb } from '../helpers'

/**
 * Words typed on the Maps page are kept: an item's details and a line's
 * label are written as they are typed, to the map they were opened on.
 */

const T0 = new Date('2026-12-01T09:00:00.000Z')

const NODES: MapNode[] = [
  { id: 'a', parentId: null, order: 0, role: 'item', text: 'Compost', at: { x: 0, y: 0 } },
  { id: 'b', parentId: null, order: 1, role: 'item', text: 'Beds', at: { x: 400, y: 0 } },
]

const store = () => useMapsStore.getState()
const mapNow = (id: number) => store().maps.find((m) => m.id === id)
const details = () => EditorView.findFromDOM(screen.getByRole('textbox', { name: 'Details' }))!
/** The details now `text`. */
const typeAll = (text: string) => act(() => { details().dispatch({ changes: { from: 0, to: details().state.doc.length, insert: text } }) })

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  const row = (id: number, nodes: MapNode[]) => ({ id, name: `Map ${id}`, sortOrder: id, view: 'canvas' as const, nodes, links: id === 1 ? [{ id: 'l1', from: 'a', to: 'b' }] : [], createdAt: T0, modifiedAt: T0 })
  await db.maps.bulkAdd([row(1, NODES), row(2, [])])
  await store().load()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  cleanup()
})

function openDetails() {
  const anchor = document.createElement('div')
  document.body.append(anchor)
  return render(<MapNotesPopover mapId={1} nodeId="a" anchor={anchor} onClose={() => {}} />)
}

describe('an item’s details', () => {
  it('are written a moment after the typing stops, all of it one undo step', () => {
    vi.useFakeTimers()
    openDetails()
    typeAll('Turn it')
    expect(mapNow(1)?.nodes[0]?.notes).toBeUndefined()
    vi.advanceTimersByTime(600)
    expect(mapNow(1)?.nodes[0]?.notes).toBe('Turn it')
    typeAll('Turn it weekly')
    vi.advanceTimersByTime(600)
    expect(mapNow(1)?.nodes[0]?.notes).toBe('Turn it weekly')
    expect(useUndoStore.getState().undoStack.map((s) => s.description)).toEqual(['Edited the details of “Compost”'])
  })

  it('are written as the page is hidden or closed', async () => {
    openDetails()
    typeAll('Turn it')
    window.dispatchEvent(new Event('pagehide'))
    await settleModuleWork()
    expect((await db.maps.get(1))?.nodes[0]?.notes).toBe('Turn it')
  })

  it('go to the map they were opened on when another is opened before they close', () => {
    const { unmount } = openDetails()
    typeAll('Turn it')
    store().openMap(2)
    unmount()
    expect(mapNow(1)?.nodes[0]?.notes).toBe('Turn it')
    expect(mapNow(2)?.nodes).toEqual([])
  })

  it('show Markdown’s lists as a task’s notes do, their text kept as typed', () => {
    vi.useFakeTimers()
    openDetails()
    typeAll('- Turn it\n- [x] Water it\nhttps://example.com/compost')
    expect([...details().dom.querySelectorAll('[data-marker]')].map((el) => el.getAttribute('data-marker'))).toEqual(['bullet', 'done'])
    expect(screen.getByRole('toolbar', { name: 'Notes formatting' })).toBeInTheDocument()
    expect(details().dom.querySelector('a')).toBeNull()
    vi.advanceTimersByTime(600)
    expect(mapNow(1)?.nodes[0]?.notes).toBe('- Turn it\n- [x] Water it\nhttps://example.com/compost')
  })

  it('take nothing past the longest details, and say so', () => {
    openDetails()
    typeAll('x'.repeat(MAP_NOTES_MAX))
    typeAll('x'.repeat(MAP_NOTES_MAX + 1))
    expect(details().state.doc.length).toBe(MAP_NOTES_MAX)
    expect(useUndoStore.getState().snackbar?.description).toContain('at most 100,000 characters')
  })

  it('opened and closed with nothing typed make no step', () => {
    openDetails().unmount()
    expect(useUndoStore.getState().undoStack).toEqual([])
  })
})

it('a line’s label is kept when another map opens over it', () => {
  const anchor = document.createElement('div')
  document.body.append(anchor)
  const { unmount } = render(<MapLinkLabelPopover mapId={1} linkId="l1" findAnchor={() => anchor} onClose={() => {}} />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Label' }), { target: { value: 'feeds' } })
  store().openMap(2)
  unmount()
  expect(mapNow(1)?.links[0]?.label).toBe('feeds')
})
