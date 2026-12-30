import { useCallback, useEffect, useRef, useState } from 'react'
import { onPageHide } from '../../utils/page-hide'

/** How long after the last character what was typed is written (ms). */
const WRITE_AFTER_MS = 500

/**
 * The words typed in a popover's field (an item's details, a line's label),
 * kept whatever happens next: `write` gets them a moment after the typing
 * stops, when the page is hidden or closed, and as the popover goes. It is
 * called only with words it hasn't been given. The last `write` given is the
 * one called.
 */
export function useTypedDraft(initial: string, write: (text: string) => void): { text: string; type: (text: string) => void } {
  const [text, setText] = useState(initial)
  const typed = useRef(initial)
  const written = useRef(initial)
  const timer = useRef<number | undefined>(undefined)
  const latest = useRef(write)
  useEffect(() => { latest.current = write })

  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    if (typed.current === written.current) return
    written.current = typed.current
    latest.current(typed.current)
  }, [])
  useEffect(() => {
    const stop = onPageHide(flush)
    return () => {
      stop()
      flush()
    }
  }, [flush])

  const type = useCallback((next: string) => {
    typed.current = next
    setText(next)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, WRITE_AFTER_MS)
  }, [flush])
  return { text, type }
}
