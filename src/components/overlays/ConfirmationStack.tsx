import { useCallback, useLayoutEffect, useState, type ReactNode } from 'react'
import { useIsMobile } from '../../hooks/use-is-mobile'
import { useUIStore } from '../../stores/ui-store'
import { useUndoStore } from '../../stores/undo-store'
import { attrSelector, CONFIRM_STACK_ATTR, HISTORY_BUTTON_ATTR, HISTORY_POPOVER_ATTR } from '../../utils/dom-contract'
import { ConfirmAnchoredContext, UNDER_TOP_BAR_GAP_PX } from './confirm-anchor'
import styles from './ConfirmationStack.module.css'

/** The window's edge the stack keeps clear of, px. */
const EDGE_PX = 8

/** Where the stack hangs: its top, and its right edge's distance from the window's. */
interface Place {
  top: number
  right: number
}

/**
 * Under the History button (desktop): `UNDER_TOP_BAR_GAP_PX` under the top
 * bar — under History while it is open —, right edges aligned, kept inside
 * the window. `null` without the button (a phone, the layout edit mode's bar).
 */
function placeUnderHistory(): Place | null {
  const button = document.querySelector<HTMLElement>(attrSelector(HISTORY_BUTTON_ATTR))
  if (!button) return null
  const b = button.getBoundingClientRect()
  const bar = button.closest('header')?.getBoundingClientRect()
  const popover = document.querySelector<HTMLElement>(attrSelector(HISTORY_POPOVER_ATTR))?.getBoundingClientRect()
  // A popover not placed yet waits off the screen: the bar's edge until it is.
  const above = popover && popover.top >= 0 ? popover.bottom : (bar?.bottom ?? b.bottom)
  return { top: Math.round(above + UNDER_TOP_BAR_GAP_PX), right: Math.max(EDGE_PX, Math.round(window.innerWidth - b.right)) }
}

/**
 * The undo bar and the New notice (`children`, the notice first): on desktop
 * they open under the top bar's History button, the New notice on top and the
 * undo bar under it when both are up. Measured while either shows, again on
 * a window resize and as History opens, closes or changes size. Without the
 * button (a phone, the layout edit mode) the box is no box, and each keeps
 * its own place.
 */
export function ConfirmationStack({ children }: { children: ReactNode }) {
  const isMobile = useIsMobile()
  const barUp = useUndoStore((s) => s.snackbar != null)
  const noticeUp = useUIStore((s) => s.recentlyCreated != null)
  const historyOpen = useUIStore((s) => s.historyOpen)
  const active = !isMobile && (barUp || noticeUp)
  const [place, setPlace] = useState<Place | null>(null)
  const measure = useCallback(() => {
    const next = placeUnderHistory()
    setPlace((prev) => (prev && next && prev.top === next.top && prev.right === next.right ? prev : next))
  }, [])
  // Measured as each observed box is first seen (before the frame is
  // painted), and as the window or History changes size.
  useLayoutEffect(() => {
    if (!active || typeof ResizeObserver === 'undefined') return
    window.addEventListener('resize', measure)
    const observer = new ResizeObserver(measure)
    observer.observe(document.documentElement)
    const popover = historyOpen ? document.querySelector(attrSelector(HISTORY_POPOVER_ATTR)) : null
    if (popover) observer.observe(popover)
    return () => {
      window.removeEventListener('resize', measure)
      observer.disconnect()
    }
  }, [active, historyOpen, measure])
  const anchored = active && place != null
  return (
    <ConfirmAnchoredContext.Provider value={anchored}>
      <div
        className={anchored ? styles.stack : styles.loose}
        style={anchored ? { top: place.top, right: place.right } : undefined}
        {...{ [CONFIRM_STACK_ATTR]: '' }}
      >
        {children}
      </div>
    </ConfirmAnchoredContext.Provider>
  )
}
