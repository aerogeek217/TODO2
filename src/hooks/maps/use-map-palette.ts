import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { useMapDialogsStore, type MapPaletteSource } from '../../stores/maps/map-dialogs-store'
import { MAPS_TOP_ROW_ATTR } from './map-key-target'

/**
 * What the palette offers from a drawing of map `mapId`, both drawings:
 *
 * - **The current item.** As the focus moves inside the Maps page
 *   (`rootRef`) or its top row, the item whose words take it (`nodeOf`; none
 *   for anything else) is `map-dialogs-store.current`. Focus that leaves for
 *   somewhere else — the palette's field, a popover — keeps it, so the
 *   palette knows the item that had the caret when it opened.
 * - **Its commands.** `source` builds the drawing's entries when the palette
 *   opens (`paletteSource`), from the drawing as it is then.
 *
 * Both go when the drawing does or another map is drawn.
 */
export function useMapPalette(
  rootRef: RefObject<HTMLElement | null>,
  mapId: number,
  nodeOf: (el: Element) => string | null,
  source: MapPaletteSource,
): void {
  const latest = useRef({ nodeOf, source })
  useLayoutEffect(() => { latest.current = { nodeOf, source } })

  useEffect(() => {
    const store = useMapDialogsStore.getState
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target
      if (!(target instanceof Element)) return
      const inside = rootRef.current?.contains(target) === true || target.closest(`[${MAPS_TOP_ROW_ATTR}]`) !== null
      if (!inside) return
      const nodeId = latest.current.nodeOf(target)
      // Focus coming back from nowhere (the page taking it again after the palette or a popover closed and its
      // field went) keeps the item; a move from somewhere to no item lets it go.
      if (nodeId === null && e.relatedTarget === null) return
      store().setCurrent(nodeId === null ? null : { mapId, nodeId })
    }
    // The item that has the caret as the drawing mounts (a reveal, a new map's first line) counts at once.
    const active = document.activeElement
    const first = active && rootRef.current?.contains(active) ? latest.current.nodeOf(active) : null
    store().setCurrent(first === null ? null : { mapId, nodeId: first })
    store().setPaletteSource((current) => latest.current.source(current))
    document.addEventListener('focusin', onFocusIn)
    return () => {
      document.removeEventListener('focusin', onFocusIn)
      store().setCurrent(null)
      store().setPaletteSource(null)
    }
  }, [rootRef, mapId])
}
