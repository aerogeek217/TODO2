import { useEffect, useRef, type RefObject } from 'react'
import { useMapsStore } from '../../stores/maps/maps-store'
import { addTopNode } from '../../utils/maps/outline-edits'
import { isMapsKeyTarget } from './map-key-target'

/**
 * A printable key pressed with nothing of the map's focused — on the Maps
 * page itself (`rootRef`), or on a control of the Maps top row — starts an
 * item in Unsorted holding that key (one quiet step); `onMade` gets its id,
 * to put the caret in it. Both drawings use it.
 */
export function useStartUnsortedOnKey(rootRef: RefObject<HTMLElement | null>, onMade: (id: string) => void): void {
  const made = useRef(onMade)
  useEffect(() => { made.current = onMade })
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isMapsKeyTarget(e.target, rootRef.current) || e.defaultPrevented || e.isComposing) return
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return
      // Space on a tab or a button is its press.
      if (e.key === ' ' && e.target !== rootRef.current) return
      e.preventDefault()
      const out: { id: string | null } = { id: null }
      useMapsStore.getState().edit('Added item', (doc) => {
        const next = addTopNode(doc, 'unsorted', e.key)
        out.id = next.id
        return next.doc
      }, { quiet: true })
      if (out.id) made.current(out.id)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [rootRef])
}
