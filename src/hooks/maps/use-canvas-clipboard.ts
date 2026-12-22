import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { MAP_CLIP_MIME } from '../../utils/maps/map-clip'
import { isMapsKeyTarget } from './map-key-target'

/**
 * Copy, Cut and Paste on the Canvas of what is selected, by the browser's own
 * events, so no permission is asked. `copy` gives the clipboard's text and
 * clip (null: nothing selected, and the clipboard keeps what it holds);
 * Cut is Copy, then `cut`, which takes what was copied off the map.
 * `paste` takes a clip, and says whether it did: else the paste is text
 * (`useQuickCapture`, a field's own). `picking`: several items are selected,
 * which a field holding the caret with no words selected stands for.
 */
export function useCanvasClipboard(
  rootRef: RefObject<HTMLElement | null>,
  handlers: { copy: () => { text: string; clip: string } | null; cut: () => void; paste: (raw: string) => boolean; picking: () => boolean },
) {
  const latest = useRef(handlers)
  useLayoutEffect(() => { latest.current = handlers })
  useEffect(() => {
    const applies = (e: ClipboardEvent): boolean => {
      const root = rootRef.current
      if (e.defaultPrevented || !root) return false
      // With nothing focused, or the page itself, a browser may send the event to the body.
      const target = e.target === document.body || e.target === document.documentElement ? document.activeElement ?? root : e.target
      if (target instanceof HTMLTextAreaElement && root.contains(target)) {
        return latest.current.picking() && target.selectionStart === target.selectionEnd && isMapsKeyTarget(root, root)
      }
      return isMapsKeyTarget(target === document.body ? root : target, root)
    }
    const onCopy = (e: ClipboardEvent) => {
      if (!e.clipboardData || !applies(e)) return
      // Words selected on the page are what is copied.
      if (!(e.target instanceof HTMLTextAreaElement) && window.getSelection()?.isCollapsed === false) return
      const out = latest.current.copy()
      if (!out) return
      e.clipboardData.setData('text/plain', out.text)
      e.clipboardData.setData(MAP_CLIP_MIME, out.clip)
      e.preventDefault()
      e.stopPropagation()
      if (e.type === 'cut') latest.current.cut()
    }
    const onPaste = (e: ClipboardEvent) => {
      const raw = e.clipboardData?.getData(MAP_CLIP_MIME)
      if (!raw || !applies(e) || !latest.current.paste(raw)) return
      e.preventDefault()
      e.stopPropagation()
    }
    // Ahead of the page's own paste of text.
    window.addEventListener('copy', onCopy, { capture: true })
    window.addEventListener('cut', onCopy, { capture: true })
    window.addEventListener('paste', onPaste, { capture: true })
    return () => {
      window.removeEventListener('copy', onCopy, { capture: true })
      window.removeEventListener('cut', onCopy, { capture: true })
      window.removeEventListener('paste', onPaste, { capture: true })
    }
  }, [rootRef])
}
