import { useEffect, type RefObject } from 'react'
import { attrSelector, SHORTCUT_SCOPE_ATTR } from '../../utils/dom-contract'

/** Focus is nowhere: on the page itself. */
function focusOnPage(): boolean {
  const active = document.activeElement
  return active == null || active === document.body || active === document.documentElement
}

/** The controls inside `root` that Tab reaches, in order: shown, enabled, in the Tab order. */
function tabStops(root: HTMLElement): HTMLElement[] {
  const all = root.querySelectorAll<HTMLElement>('a[href], button, input, textarea, select, [tabindex]')
  return [...all].filter((el) => el.tabIndex >= 0
    && !(el as HTMLButtonElement).disabled
    && el.closest('[hidden], [inert]') === null
    && el.getClientRects().length > 0)
}

/**
 * Keeps the keyboard's focus in `rootRef` (focusable, `tabIndex={-1}`, marked
 * `shortcutScope('none')`), so the app's shortcuts see a text field there and
 * only those allowed in one reach it (Quick Add, the palette, Close, Show
 * shortcuts). It takes the focus when mounted, and back whenever it falls to
 * the page's body — a popover, a menu or a bar closing under it, its
 * control gone, a click on the page's edge — and on a key pressed while the
 * focus is nowhere, before the shortcuts read the key. Tab past the page's
 * last control goes round to its first (Shift+Tab before the first, to its
 * last), never out to the body. A click inside focuses the root by itself
 * (its nearest focusable ancestor). While a modal is open its keys and its
 * focus are its own: nothing is taken.
 */
export function useKeepFocusInside(rootRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const modalOpen = () => document.querySelector(attrSelector(SHORTCUT_SCOPE_ATTR, 'modal')) !== null
    const takeBack = () => {
      if (root.isConnected && focusOnPage() && !modalOpen()) root.focus({ preventScroll: true })
    }
    if (!modalOpen()) root.focus({ preventScroll: true })
    const onKeyDown = () => takeBack()
    // Tab past the last control (or Shift+Tab before the first) goes round inside the page. Read after the
    // page's own keys (on the window, bubbling): a field that takes Tab (the outline's indent) holds it back.
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || modalOpen()) return
      const active = document.activeElement
      if (!(active instanceof HTMLElement) || !root.contains(active)) return
      const stops = tabStops(root)
      const first = stops[0]
      const last = stops.at(-1)
      if (!first || !last) return
      if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus({ preventScroll: true })
      } else if (e.shiftKey && active === first) {
        e.preventDefault()
        last.focus({ preventScroll: true })
      }
    }
    // The focus fallen to the body: on a focus leaving for nowhere, and on a change in the page (a focused
    // control removed fires no focus event), checked once the change has settled — after the task, never
    // between a blur and the focus that follows it.
    let queued = 0
    const check = () => {
      if (queued !== 0) return
      queued = window.setTimeout(() => {
        queued = 0
        takeBack()
      }, 0)
    }
    const onFocusOut = (e: FocusEvent) => { if (e.relatedTarget === null) check() }
    const observer = new MutationObserver(check)
    observer.observe(document.body, { childList: true, subtree: true })
    // Capture, on the window: ahead of the shortcuts' own listener there.
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keydown', onTab)
    document.addEventListener('focusout', onFocusOut)
    return () => {
      window.clearTimeout(queued)
      observer.disconnect()
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keydown', onTab)
      document.removeEventListener('focusout', onFocusOut)
    }
  }, [rootRef])
}
