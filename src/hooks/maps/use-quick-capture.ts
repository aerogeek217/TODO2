import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { isMapsKeyTarget } from './map-key-target'

/** Alt+I works even while editing a line. A paste on the page goes straight into Unsorted. */
export function useQuickCapture(rootRef: RefObject<HTMLElement | null>, open: () => void, paste: (text: string) => void) {
  const latest = useRef({ open, paste })
  useLayoutEffect(() => { latest.current = { open, paste } })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || !e.altKey || e.shiftKey || e.ctrlKey || e.metaKey || e.code !== 'KeyI') return
      const root = rootRef.current
      const line = e.target instanceof HTMLElement && e.target.matches('[data-outline-field], [data-canvas-field]') && root?.contains(e.target)
      if (!isMapsKeyTarget(line ? root : e.target, root)) return
      e.preventDefault()
      latest.current.open()
    }
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || !isMapsKeyTarget(e.target, rootRef.current)) return
      if (e.target instanceof Element && e.target.closest('[data-grid]')) return
      const text = e.clipboardData?.getData('text/plain')
      if (!text?.trim()) return
      e.preventDefault()
      latest.current.paste(text)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', onPaste)
    }
  }, [rootRef])
}
