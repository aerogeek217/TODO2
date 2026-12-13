import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import { isMapObjectRole, type PersistedMapDoc } from '../../models/maps/map-doc'
import { useMapDialogsStore, type DrawingPosition } from '../../stores/maps/map-dialogs-store'
import type { ItemPicks } from '../../utils/maps/item-selection'

interface Place extends DrawingPosition { id: string }

/** Keep transient navigation out of the map document and its undo history. */
export function useDrawingPosition(rootRef: RefObject<HTMLElement | null>, map?: PersistedMapDoc) {
  const mapId = map?.id
  const view = map?.view
  const previous = useRef({ mapId, view })
  const caret = useRef<Place | null>(null)
  const selection = useRef<Place | null>(null)
  const returning = useRef<Place | null>(null)
  const scroll = useRef(0)

  const rememberSelection = useCallback((selected: ReadonlySet<string>, picks: ItemPicks | null) => {
    const ids = [...selected]
    selection.current = picks ? { id: picks.head, picks } : ids[0] ? { id: ids[0], selected: ids } : null
  }, [])

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    const remember = (e: Event) => {
      const el = e.target
      if (!(el instanceof HTMLTextAreaElement)) return
      if (e instanceof FocusEvent && e.type === 'focusout' && e.relatedTarget === root) {
        caret.current = null
        return
      }
      const id = el.dataset.outlineField || el.dataset.canvasField
      caret.current = id ? { id, start: el.selectionStart, end: el.selectionEnd } : null
    }
    const forget = () => { caret.current = null; returning.current = null }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') returning.current = null
      if (e.target instanceof HTMLTextAreaElement && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== 'Tab') returning.current = null
    }
    const onScroll = () => { if (view === 'outline') scroll.current = root.scrollTop }
    // A search hit or connected thought supersedes the field that opened it.
    const unsubscribe = useMapDialogsStore.subscribe((next, before) => {
      const reveal = next.reveal
      if (reveal && reveal !== before.reveal && reveal.mapId === mapId && !reveal.position) {
        returning.current = null
        caret.current = { id: reveal.nodeId }
      }
    })
    root.addEventListener('focusin', remember)
    root.addEventListener('focusout', remember)
    root.addEventListener('select', remember, true)
    root.addEventListener('keydown', onKey, true)
    root.addEventListener('pointerdown', forget, true)
    root.addEventListener('scroll', onScroll)
    return () => {
      unsubscribe()
      root.removeEventListener('focusin', remember)
      root.removeEventListener('focusout', remember)
      root.removeEventListener('select', remember, true)
      root.removeEventListener('keydown', onKey, true)
      root.removeEventListener('pointerdown', forget, true)
      root.removeEventListener('scroll', onScroll)
    }
  }, [rootRef, view, mapId])

  useLayoutEffect(() => {
    const before = previous.current
    previous.current = { mapId, view }
    if (before.mapId !== mapId || !map) {
      scroll.current = 0
      caret.current = null
      returning.current = null
      return
    }
    if (before.view === view) return
    const root = rootRef.current
    if (root) root.scrollTop = view === 'outline' ? scroll.current : 0
    const dialogs = useMapDialogsStore.getState()
    const mark = dialogs.marked
    let place = caret.current
    if (view === 'outline') {
      if (!place || selection.current?.picks || (selection.current?.selected && !selection.current.selected.includes(place.id))) place = selection.current
      returning.current = place?.selected || place?.picks ? place : null
    } else if (returning.current && returning.current.id === place?.id) {
      place = returning.current
    }
    if (!place && mark?.mapId === map.id) place = { id: mark.nodeId }
    caret.current = null
    if (!place || !map.nodes.some((n) => n.id === place.id && !isMapObjectRole(n.role))) return
    dialogs.revealNode(map.id, place.id, true, place)
  }, [map, mapId, view, rootRef])
  return rememberSelection
}
