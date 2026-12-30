import type { MapDoc, MapNode } from '../../models/maps/map-doc'
import { mapKindMeaning, type MapKind } from '../../models/maps/map-kind'
import { linkRefs } from './map-links'
import { outlineTop } from './outline'
import { escapeWords, refText, type WrittenNode } from './outline-words'

/**
 * A map as a plain text outline (Copy as text, board 5), for an email or a
 * document — and to paste back into a map's outline, which rebuilds the
 * same branches (`outline-paste`, `pasteBranches`). Pure.
 *
 * - The parts and loose notes in the order read off the canvas, a blank line
 *   between them; Unsorted last, under its own heading. Folds are ignored:
 *   the text is the whole map. Notes are left out.
 * - Two spaces a level. A part is a line of its own (a heading at the top);
 *   an item starts with `- `, a sequence's items with their numbers (`1. `).
 * - A kind is a word before the words (`Question: …`), except For and
 *   Against, which are the item's mark: `+ ` and `– `.
 * - A task shows its state as a list box after the mark: `[x]` done, `[ ]`
 *   open.
 * - A cross-link is a `see also:` line under each of its items, an arrow a
 *   `then:` line under the item it starts from, each with the other item's
 *   words and the line's label in brackets.
 * - Words a paste would read as something else are marked as words, and an
 *   end whose words others share says which it is (`outline-words`).
 */

/** One level of the outline. */
const INDENT = '  '

/** A task item's title and state as drawn (`mapTaskOf`); null for a plain item. */
export interface MapTextTask {
  title: string
  done: boolean
}

/** A kind as the text names it. */
type MapTextKind = Pick<MapKind, 'id' | 'name' | 'icon' | 'meaning'>

export interface MapTextOptions {
  kinds: readonly MapTextKind[]
  /** The task a node is, as drawn. */
  taskOf?: (node: MapNode) => MapTextTask | null
}

/** The heading Unsorted's items go under. */
const UNSORTED_HEADING = 'Unsorted'

/** `doc` as text: one line per node (and one per reference), ending with a line break; empty for an empty map. */
export function mapAsText(doc: Pick<MapDoc, 'nodes' | 'links'>, { kinds, taskOf = () => null }: MapTextOptions): string {
  const kids = new Map<string, MapNode[]>()
  for (const n of doc.nodes) {
    if (n.parentId === null) continue
    const list = kids.get(n.parentId)
    if (list) list.push(n)
    else kids.set(n.parentId, [n])
  }
  for (const list of kids.values()) list.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const kindOf = (n: MapNode) => (n.kindId === undefined ? undefined : kinds.find((k) => k.id === n.kindId))
  const wordsOf = (n: MapNode) => {
    const words = (taskOf(n)?.title ?? n.text).replace(/\s+/g, ' ').trim()
    return words === '' ? (n.role === 'part' ? 'Box' : 'Item') : words
  }

  const { placed, unsorted } = outlineTop(doc)
  // Every node in the order it is written, Unsorted's heading among them: a paste makes a box of it.
  const order: WrittenNode[] = []
  const seen = new Set<string>()
  const list = (node: MapNode) => {
    if (seen.has(node.id)) return
    seen.add(node.id)
    order.push({ id: node.id, words: wordsOf(node) })
    for (const c of kids.get(node.id) ?? []) list(c)
  }
  placed.forEach(list)
  if (unsorted.length > 0) order.push({ id: '', words: UNSORTED_HEADING })
  unsorted.forEach(list)
  // A paste reads one line as it is.
  const single = order.length === 1
  const kindNames = kinds.map((k) => k.name)

  const lines: string[] = []
  const written = new Set<string>()
  const write = (node: MapNode, depth: number, step?: number) => {
    // A stored cycle can't loop: a node is written once.
    if (written.has(node.id)) return
    written.add(node.id)
    const kind = kindOf(node)
    const mark = step !== undefined
      ? `${step}. `
      : node.role === 'part'
        ? ''
        : mapKindMeaning(kind) === 'for' ? '+ ' : mapKindMeaning(kind) === 'against' ? '– ' : '- '
    // For and Against are shown by the mark; any other kind, and these where a number is the mark, by name.
    const kindWord = kind && mark !== '+ ' && mark !== '– ' ? `${kind.name}: ` : ''
    const task = taskOf(node)
    const box = task ? (task.done ? '[x] ' : '[ ] ') : ''
    const pad = INDENT.repeat(depth)
    const words = wordsOf(node)
    const asWords = single || kindWord !== '' ? words : escapeWords(words, { marked: mark !== '' && box === '', kindNames })
    lines.push(`${pad}${mark}${box}${kindWord}${asWords}`)
    for (const { link, other } of linkRefs(doc, node.id)) {
      lines.push(`${pad}${INDENT}${INDENT}${link.arrow ? 'then' : 'see also'}: ${refText({ id: other.id, words: wordsOf(other) }, link.label?.replace(/\s+/g, ' ').trim(), order)}`)
    }
    const children = kids.get(node.id) ?? []
    children.forEach((c, i) => write(c, depth + 1, node.steps ? i + 1 : undefined))
  }

  for (const node of placed) {
    if (lines.length > 0) lines.push('')
    write(node, 0)
  }
  if (unsorted.length > 0) {
    if (lines.length > 0) lines.push('')
    lines.push(UNSORTED_HEADING)
    for (const node of unsorted) write(node, 1)
  }
  return lines.length > 0 ? `${lines.join('\n')}\n` : ''
}
