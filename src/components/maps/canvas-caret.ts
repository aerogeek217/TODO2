import type { MapNode } from '../../models/maps/map-doc'
import { WORDS_ATTR } from './canvas-context'

/**
 * Where in node `node`'s drawn words a click at a client point falls ('end'
 * off its words): the caret a click puts in them on the Canvas.
 */
export function caretAt(clientX: number, clientY: number, node: MapNode): number | 'end' {
  type CaretDoc = Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
    caretRangeFromPoint?: (x: number, y: number) => Range | null
  }
  const d = document as CaretDoc
  const pos = d.caretPositionFromPoint?.(clientX, clientY)
  const range = pos ? null : d.caretRangeFromPoint?.(clientX, clientY)
  const textNode = pos?.offsetNode ?? range?.startContainer
  const offset = pos?.offset ?? range?.startOffset
  if (!textNode || offset === undefined || textNode.nodeType !== Node.TEXT_NODE) return 'end'
  const words = textNode.parentElement?.closest(`[${WORDS_ATTR}]`)
  if (!words || words.getAttribute(WORDS_ATTR) !== node.id) return 'end'
  return Math.min(offset, node.text.length)
}
