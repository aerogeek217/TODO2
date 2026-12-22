import { MAP_NODE_LIMIT, MAP_NOTES_MAX, MAP_TEXT_MAX, isMapObjectRole, type MapDoc, type MapNode, type MapNodeRole } from '../../models/maps/map-doc'
import { mapKindMeaning, type MapKind } from '../../models/maps/map-kind'
import { addLink, addNode, moveNode, removeNode, setNodeFolded, setNodeKind, setNodeNotes, setNodeRole, setNodeSteps, setNodeText } from './map-edits'
import { checkLink } from './map-links'
import { childrenOf, outlineSiblings, outlineTop, placeAfter } from './outline'
import type { OutlineBranch, OutlineRef } from './outline-paste'

/**
 * The outline's edits: what Enter, Tab, Shift+Tab, Backspace, a move and a
 * paste do to a map, each a pure function built on `map-edits`. Each returns
 * the map (the same one, `===`, when nothing changes) and, where the typist's
 * caret goes somewhere new, the node it goes to.
 *
 * The top level follows the drawing: a placed node (a part, or a loose item
 * on the canvas) has a place (`at`), and a new one made beside it from the
 * outline gets one that reads right after it (`placeAfter`), so it never
 * falls into Unsorted; Unsorted's own items stay without one. A node moved
 * out to the top level beside a placed node becomes a part; one moved in
 * under another node, holding nothing, becomes an item.
 */

export interface OutlineEdit {
  doc: MapDoc
  notice?: string
  /** The node the caret goes to, and where in its words. */
  focus?: { id: string; caret: number }
}

function nodeOf(doc: MapDoc, id: string): MapNode | undefined {
  return doc.nodes.find((n) => n.id === id)
}

/** What a sibling made beside `node` is: where it goes, its role and, at the top level beside a placed node, its place. */
function siblingSpec(doc: MapDoc, node: MapNode, after: boolean): { parentId: string | null; index: number; role: MapNodeRole; at?: { x: number; y: number } } {
  const index = after ? node.order + 1 : node.order
  if (node.parentId !== null) return { parentId: node.parentId, index, role: 'item' }
  if (node.at === undefined) return { parentId: null, index, role: 'item' }
  const { placed } = outlineTop(doc)
  const i = placed.findIndex((n) => n.id === node.id)
  const afterId = after ? node.id : (placed[i - 1]?.id ?? null)
  return { parentId: null, index, role: node.role, at: placeAfter(doc, afterId) }
}

/**
 * Enter in node `id` with the caret at `caret` (and `selectionEnd`, the
 * selection's end): the words after the caret move into a new node below,
 * the words before stay. At the start of a line with words, a blank node
 * goes above instead and the caret stays. At the end of a node whose
 * children are drawn, the new node is its first child.
 */
export function enterAt(doc: MapDoc, id: string, caret: number, selectionEnd = caret): OutlineEdit {
  const node = nodeOf(doc, id)
  if (!node) return { doc }
  const start = Math.max(0, Math.min(caret, node.text.length))
  const end = Math.max(start, Math.min(selectionEnd, node.text.length))
  const head = node.text.slice(0, start)
  const tail = node.text.slice(end)
  if (start === 0 && end === 0 && node.text !== '') {
    const spec = siblingSpec(doc, node, false)
    const out = addNode(doc, spec)
    return out.id ? { doc: out.doc, focus: { id, caret: 0 } } : { doc }
  }
  const drawnChildren = !node.folded && childrenOf(doc, id).length > 0
  const base = setNodeText(doc, id, head)
  const out = drawnChildren && tail === ''
    ? addNode(base, { parentId: id, index: 0, role: 'item' })
    : addNode(base, { ...siblingSpec(base, node, true), text: tail })
  return out.id ? { doc: out.doc, focus: { id: out.id, caret: 0 } } : { doc }
}

/**
 * Tab: node `id` goes in under the node listed above it among its siblings
 * (for the first Unsorted item, the last placed node), as its last child,
 * which unfolds. Holding nothing, it becomes an item. Nothing above it: no change.
 */
export function indentNode(doc: MapDoc, id: string): MapDoc {
  const node = nodeOf(doc, id)
  if (!node) return doc
  const siblings = outlineSiblings(doc, node)
  const above = siblings[siblings.findIndex((n) => n.id === id) - 1]
  if (!above) return doc
  let next = moveNode(doc, id, { parentId: above.id })
  if (next === doc) return doc
  if (childrenOf(next, id).length === 0) next = setNodeRole(next, id, 'item')
  return setNodeFolded(next, above.id, false)
}

/**
 * Shift+Tab: node `id` comes out of its parent to sit right after it. Out
 * to the top level beside a placed parent it becomes a part, placed after
 * it; beside an Unsorted one it stays in Unsorted. An Unsorted item comes
 * out onto the canvas: a part, placed after the last placed node. A placed
 * node: no change.
 */
export function outdentNode(doc: MapDoc, id: string): MapDoc {
  const node = nodeOf(doc, id)
  if (!node) return doc
  if (node.parentId === null) {
    if (node.at !== undefined) return doc
    const last = outlineTop(doc).placed.at(-1)
    const moved = moveNode(doc, id, { parentId: null, at: placeAfter(doc, last?.id ?? null) })
    return moved === doc ? doc : setNodeRole(moved, id, 'part')
  }
  const parent = nodeOf(doc, node.parentId)
  if (!parent) return doc
  if (parent.parentId !== null) return moveNode(doc, id, { parentId: parent.parentId, index: parent.order + 1 })
  if (parent.at === undefined) {
    const moved = moveNode(doc, id, { parentId: null, index: parent.order + 1, at: null })
    return moved === doc ? doc : setNodeRole(moved, id, 'item')
  }
  const moved = moveNode(doc, id, { parentId: null, index: parent.order + 1, at: placeAfter(doc, parent.id) })
  return moved === doc ? doc : setNodeRole(moved, id, 'part')
}

/**
 * Alt+Shift+↑ / ↓: node `id` changes places with the sibling listed before
 * (`-1`) or after (`1`) it. Two placed nodes swap places on the canvas (so
 * they swap in the reading order); the first Unsorted item stays below the
 * placed ones. No sibling there: no change.
 */
export function moveAmongSiblings(doc: MapDoc, id: string, delta: -1 | 1): MapDoc {
  const node = nodeOf(doc, id)
  if (!node) return doc
  if (node.parentId === null) {
    const { placed, unsorted } = outlineTop(doc)
    const list = node.at !== undefined ? placed : unsorted
    const i = list.findIndex((n) => n.id === id)
    const other = list[i + delta]
    if (!other) return doc
    if (node.at !== undefined && other.at !== undefined) {
      if (doc.manualOrder) {
        return { ...doc, nodes: doc.nodes.map((n) => n === node ? { ...n, order: other.order } : n === other ? { ...n, order: node.order } : n) }
      }
      const a = node.at
      const b = other.at
      return { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? { ...n, at: { ...b } } : n.id === other.id ? { ...n, at: { ...a } } : n)) }
    }
    // Unsorted: its place among every top-level node's `order`.
    const top = childrenOf(doc, null).filter((n) => n.id !== id)
    const j = top.findIndex((n) => n.id === other.id)
    return moveNode(doc, id, { parentId: null, index: delta < 0 ? j : j + 1 })
  }
  const siblings = childrenOf(doc, node.parentId)
  const i = siblings.findIndex((n) => n.id === id)
  if (!siblings[i + delta]) return doc
  return moveNode(doc, id, { parentId: node.parentId, index: i + delta })
}

/** A blank title can still hold work. Explicit Remove remains available. */
export function emptyLeaf(doc: MapDoc, node: MapNode): boolean {
  return !node.text && !node.notes && !node.start && !node.end && !node.resolved && node.taskId === undefined && node.kindId === undefined && node.statusId === undefined &&
    !node.cells && !node.columns && !node.columnWidths && !node.columnNames && !node.hiddenColumns && !node.form && !node.color && !node.steps && !node.width &&
    !doc.nodes.some((n) => n.parentId === node.id || n.shows?.parts.includes(node.id)) &&
    !doc.links.some((l) => l.from === node.id || l.to === node.id)
}

/**
 * Backspace at the start of node `id`, with `previousId` the row drawn above
 * it: a blank node holding nothing is removed; one with words holding
 * nothing joins the end of the row above. The caret goes to the join. A
 * node holding others, or with no row above: no change.
 */
export function backspaceAtStart(doc: MapDoc, id: string, previousId: string | null): OutlineEdit {
  const node = nodeOf(doc, id)
  const previous = previousId === null ? undefined : nodeOf(doc, previousId)
  if (!node || !previous || childrenOf(doc, id).length > 0) return { doc }
  if (node.taskId !== undefined || previous.id === id) return { doc }
  const refuse = (reason: string) => ({ doc, notice: `Kept both items. ${reason}` })
  if (node.resolved !== previous.resolved && !emptyLeaf(doc, node)) return refuse('Only one item is resolved.')
  const text = previous.text + node.text
  const notes = [previous.notes, node.notes].filter(Boolean).join('\n\n')
  if (text.length > MAP_TEXT_MAX || notes.length > MAP_NOTES_MAX) return refuse('The combined text is too long.')
  if (node.form || node.columns?.length || node.columnWidths || node.columnNames || node.width || node.steps || isMapObjectRole(node.role)
    || doc.nodes.some((n) => n.shows?.parts.includes(id))) return refuse('Joining would lose the box’s settings.')
  if (previous.taskId !== undefined && (node.text || node.notes || node.start || node.end || node.statusId !== undefined)) return refuse('Joining would change a linked task.')
  if ((node.start || node.end) && (previous.start || previous.end) && (node.start !== previous.start || node.end !== previous.end)) return refuse('The dates differ.')
  if ((node.kindId !== undefined && previous.kindId !== undefined && node.kindId !== previous.kindId)
    || (node.color && previous.color && node.color !== previous.color)) return refuse('The types or colors differ.')
  if (node.statusId !== undefined && previous.statusId !== undefined && node.statusId !== previous.statusId) return refuse('The statuses differ.')
  if (node.cells && Object.entries(node.cells).some(([key, value]) => previous.cells?.[key] && previous.cells[key] !== value)) {
    return refuse('The table cells differ.')
  }
  const merged: MapNode = {
    ...previous, text,
    ...(notes ? { notes } : {}),
    ...(node.kindId !== undefined ? { kindId: node.kindId } : {}),
    ...(node.statusId !== undefined ? { statusId: node.statusId } : {}),
    ...(node.color ? { color: node.color } : {}),
    ...(node.start ? { start: node.start } : {}),
    ...(node.end ? { end: node.end } : {}),
    ...(node.cells ? { cells: { ...previous.cells, ...node.cells } } : {}),
  }
  // Validate before removing either endpoint. Never turn a line into a duplicate or a self-loop.
  const links = doc.links.map((l) => l.from === id ? { ...l, from: previous.id } : l.to === id ? { ...l, to: previous.id } : l)
  if (links.some((l, i) => l !== doc.links[i] && checkLink(doc, l.from, l.to, l.id) !== 'ok')) {
    return refuse('Joining would lose a connection.')
  }
  const joined = { ...doc, links, nodes: doc.nodes.map((n) => n === previous ? merged : n) }
  return { doc: removeNode(joined, id), focus: { id: previous.id, caret: previous.text.length } }
}

/** The kinds a paste can name: a word before the words (`Risk: …`), or For / Against by a `+` / `–` mark. */
type PasteKind = Pick<MapKind, 'id' | 'name' | 'icon' | 'meaning'>

/** What a paste reads from its lines beyond their words (Copy as text writes all of it). */
interface PasteReading {
  kinds: readonly PasteKind[]
  /** Some line has a list mark: a line without one that holds others is then a part (a heading), not an item. */
  marked: boolean
  /** References waiting for every line to be in: from node, to the words written. */
  refs: { from: string; ref: OutlineRef }[]
}

function anyMarked(branches: readonly OutlineBranch[]): boolean {
  return branches.some((b) => (b.mark !== undefined && b.mark !== 'heading') || anyMarked(b.children))
}

/** A branch's words and kind: a `+` / `–` mark names For / Against; a leading `Name: ` names the kind of that name. */
function wordsAndKind(b: OutlineBranch, kinds: readonly PasteKind[]): { text: string; kindId?: number } {
  const byMeaning = b.mark === 'for' || b.mark === 'against' ? kinds.find((k) => mapKindMeaning(k) === b.mark) : undefined
  if (byMeaning?.id !== undefined) return { text: b.text, kindId: byMeaning.id }
  const m = /^([^:]{1,100}):\s+(\S.*)$/.exec(b.text)
  const named = m ? kinds.find((k) => k.name.trim().toLowerCase() === (m[1] ?? '').trim().toLowerCase()) : undefined
  return named?.id !== undefined && m ? { text: m[2] ?? b.text, kindId: named.id } : { text: b.text }
}

/** Node `id` given what branch `b` says beyond its words: its kind, a sequence when its lines are all numbered, its references. */
function readBranchInto(doc: MapDoc, id: string, b: OutlineBranch, reading: PasteReading): MapDoc {
  let next = doc
  const { kindId } = wordsAndKind(b, reading.kinds)
  if (kindId !== undefined) next = setNodeKind(next, id, kindId)
  if (b.notes !== undefined) next = setNodeNotes(next, id, b.notes)
  if (b.children.length > 0 && b.children.every((c) => c.mark === 'number')) next = setNodeSteps(next, id, true)
  for (const ref of b.refs ?? []) reading.refs.push({ from: id, ref })
  return next
}

/** `branches` added under `parentId` from `index` on, each with its children; the last node added, in reading order. */
function addBranches(doc: MapDoc, parentId: string, index: number, branches: readonly OutlineBranch[], reading: PasteReading): { doc: MapDoc; last: string | null } {
  let next = doc
  let last: string | null = null
  branches.forEach((b, i) => {
    // A Markdown heading inside is a part. So is a heading of an outline (no mark, holding lines, in a paste that marks its items) is a part, as Copy as text writes one.
    const role: MapNodeRole = b.mark === 'heading' || reading.marked && b.mark === undefined && b.children.length > 0 ? 'part' : 'item'
    const out = addNode(next, { parentId, index: index + i, role, text: wordsAndKind(b, reading.kinds).text })
    if (!out.id) return
    next = readBranchInto(out.doc, out.id, b, reading)
    last = out.id
    const inner = addBranches(next, out.id, 0, b.children, reading)
    next = inner.doc
    last = inner.last ?? last
  })
  return { doc: next, last }
}

/**
 * The item a reference names, by its words: one this paste made first, then
 * any other; the words may end in the line's label in brackets.
 */
function resolveRef(doc: MapDoc, made: ReadonlySet<string>, text: string): { to: string; label?: string } | null {
  const find = (words: string) => {
    // An item first, then a part (a line may end on either), never an object.
    const all = doc.nodes.filter((n) => !isMapObjectRole(n.role) && n.text === words)
    const items = all.filter((n) => n.role === 'item')
    const matches = items.length > 0 ? items : all
    return (matches.find((n) => made.has(n.id)) ?? matches[0])?.id
  }
  const whole = find(text)
  if (whole !== undefined) return { to: whole }
  const m = /^(.*\S)\s+\(([^()]*)\)$/.exec(text)
  const to = m ? find(m[1] ?? '') : undefined
  return to !== undefined && m ? { to, label: m[2] } : null
}

/** The references read from a paste, made into lines where both ends are items and not yet joined. */
function addRefs(doc: MapDoc, made: ReadonlySet<string>, refs: PasteReading['refs']): MapDoc {
  let next = doc
  for (const { from, ref } of refs) {
    const found = resolveRef(next, made, ref.text)
    if (!found || checkLink(next, from, found.to) !== 'ok') continue
    next = addLink(next, { from, to: found.to, arrow: ref.arrow, ...(found.label ? { label: found.label } : {}) }).doc
  }
  return next
}

/**
 * A pasted outline at node `id`: its branches become siblings after it,
 * nested as pasted (a blank node holding nothing takes the first line's
 * words and its children). Beside a placed node each top branch is placed
 * after the one before it, with that node's role. The caret goes to the end
 * of the last line pasted.
 *
 * What Copy as text writes comes back with it (`kinds`: the kinds a line may
 * name): a kind named before the words or by a `+` / `–` mark, a sequence
 * whose lines are numbered, a heading inside a part as a part, a marked line
 * among the top headings as a loose note, and `see also` / `then`
 * references as lines to the item of those words.
 */
export function pasteBranches(doc: MapDoc, id: string, branches: readonly OutlineBranch[], kinds: readonly PasteKind[] = []): OutlineEdit {
  const node = nodeOf(doc, id)
  if (!node || branches.length === 0) return { doc }
  const reading: PasteReading = { kinds, marked: anyMarked(branches), refs: [] }
  // At the top, headings mixed with bulleted lines: the bulleted ones are loose notes.
  const heads = (b: OutlineBranch) => b.mark === undefined || b.mark === 'heading'
  const notesAmongHeadings = branches.some(heads) && branches.some((b) => !heads(b) && b.mark !== 'number')
  let next = doc
  let last: string | null = null
  let rest = branches
  let after = node
  const first = branches[0]
  const reuse = emptyLeaf(doc, node)
  const pending = [...branches]
  for (const branch of pending) {
    pending.push(...branch.children)
    if (doc.nodes.length + pending.length - Number(reuse) > MAP_NODE_LIMIT) {
      return { doc, notice: 'There’s no room for this many items. Try a smaller paste.' }
    }
  }
  if (first && reuse) {
    next = setNodeText(next, id, wordsAndKind(first, kinds).text)
    next = readBranchInto(next, id, first, reading)
    const inner = addBranches(next, id, 0, first.children, reading)
    next = inner.doc
    last = inner.last ?? id
    rest = branches.slice(1)
  }
  for (const b of rest) {
    const current = nodeOf(next, after.id) ?? after
    const spec = siblingSpec(next, current, true)
    const role: MapNodeRole = spec.at !== undefined && notesAmongHeadings
      ? (!heads(b) && b.mark !== 'number' ? 'item' : 'part')
      : spec.role
    const out = addNode(next, { ...spec, role, text: wordsAndKind(b, kinds).text })
    if (!out.id) break
    next = readBranchInto(out.doc, out.id, b, reading)
    const made = nodeOf(next, out.id)
    if (!made) break
    after = made
    const inner = addBranches(next, out.id, 0, b.children, reading)
    next = inner.doc
    last = inner.last ?? out.id
  }
  if (next === doc || last === null) return { doc }
  const before = new Set(doc.nodes.map((n) => n.id))
  next = addRefs(next, new Set(next.nodes.filter((n) => !before.has(n.id)).map((n) => n.id)), reading.refs)
  const lastNode = nodeOf(next, last)
  return { doc: next, focus: { id: last, caret: lastNode?.text.length ?? 0 } }
}

/** A new top-level node: placed (a part, after every placed node) or in Unsorted (an item, last). */
export function addTopNode(doc: MapDoc, section: 'placed' | 'unsorted', text = ''): { doc: MapDoc; id: string | null } {
  if (section === 'unsorted') return addNode(doc, { parentId: null, role: 'item', text })
  const last = outlineTop(doc).placed.at(-1)
  return addNode(doc, { parentId: null, role: 'part', text, at: placeAfter(doc, last?.id ?? null) })
}
