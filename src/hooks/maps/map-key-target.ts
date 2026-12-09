import { attrSelector, SHORTCUT_SCOPE_ATTR } from '../../utils/dom-contract'

/** Marks the Maps top row: its controls take Maps' own keys, as the page does. */
export const MAPS_TOP_ROW_ATTR = 'data-maps-top-row'

/** A field that keeps its own keys (a name being typed). */
function isTextEntry(el: Element): boolean {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)
}

/**
 * Whether a right-click at `target` is left to the browser's own menu: in a
 * text field only while text is selected in it, so Copy / Paste by mouse
 * stays. Anywhere else on the Maps page a right-click opens the menu of the
 * thing under the pointer.
 */
export function keepsBrowserMenu(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    const { selectionStart, selectionEnd } = target
    return selectionStart !== null && selectionEnd !== null && selectionStart !== selectionEnd
  }
  if (target instanceof HTMLElement && target.isContentEditable) {
    const sel = window.getSelection()
    return sel !== null && !sel.isCollapsed && target.contains(sel.anchorNode)
  }
  return false
}

/**
 * Whether a key landed where nothing of its own takes it, so Maps' keys
 * (Undo / Redo, a key that starts an Unsorted item) apply: the Maps page
 * itself (`root`), or a control of the Maps top row (a map tab, `+`) —
 * never a field being typed in, a menu or dialog (they are portaled out of
 * the row), nor while a modal is open.
 */
export function isMapsKeyTarget(target: EventTarget | null, root: HTMLElement | null): boolean {
  if (!(target instanceof Element)) return false
  if (document.querySelector(attrSelector(SHORTCUT_SCOPE_ATTR, 'modal')) !== null) return false
  if (target === root) return true
  return target.closest(`[${MAPS_TOP_ROW_ATTR}]`) !== null && !isTextEntry(target)
}
