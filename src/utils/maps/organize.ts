import { MAP_NODE_LIMIT, MAP_TEXT_MAX, type MapDoc, type MapPoint } from '../../models/maps/map-doc'
import { mapKindMeaning, type PersistedMapKind } from '../../models/maps/map-kind'
import { itemRoots, moveItems } from './item-selection'
import { addNode, setNodeFolded } from './map-edits'
import { parentsOf } from './map-links'
import { childrenOf } from './outline'
import type { OutlineEdit } from './outline-edits'

/** A group stays in the common stack, or gets a free place when gathered from Unsorted. */
export function groupRows(doc: MapDoc, ids: readonly string[], at: MapPoint): OutlineEdit {
  const roots = itemRoots(doc, ids)
  const first = doc.nodes.find((n) => n.id === roots[0])
  if (!first || doc.nodes.length >= MAP_NODE_LIMIT) return { doc, notice: 'No room for another box on this map.' }
  const same = first.parentId !== null && roots.every((id) => doc.nodes.find((n) => n.id === id)?.parentId === first.parentId)
  const target = same ? { parentId: first.parentId, index: first.order } : { at }
  const made = addNode(doc, { ...target, role: 'part' })
  if (!made.id) return { doc }
  const next = moveItems(made.doc, roots, { kind: 'stack', parentId: made.id, index: 0 })
  return { doc: next, focus: { id: made.id, caret: 0 } }
}

/** Exclude descendants and destinations that would turn a line into an ancestor link. */
export function moveBranches(doc: MapDoc, ids: readonly string[]) {
  const moving = new Set(ids)
  for (const id of moving) for (const n of doc.nodes) if (n.parentId === id) moving.add(n.id)
  const excluded = new Set(moving)
  for (const line of doc.links) {
    if (moving.has(line.from)) excluded.add(line.to)
    if (moving.has(line.to)) excluded.add(line.from)
  }
  return { moving, excluded }
}

/** Project the gap between two visible rows onto a legal indent. A gap
 * inside a branch cannot pull its remaining children out of that branch. */
export function rowDestination(doc: MapDoc, owner: string | null, before: string | undefined, after: string | undefined,
  source: string, steps: number, dragged: ReadonlySet<string>) {
  const path = (id?: string) => {
    if (!id) return []
    const parents = parentsOf(doc, id).map((n) => n.id)
    return (owner === null ? parents : parents.slice(0, parents.indexOf(owner))).reverse()
  }
  const trail = before ? [...path(before), before] : []
  const depth = Math.max(path(after).length, Math.min(trail.length, path(source).length + steps))
  const parentId = depth ? trail[depth - 1] ?? owner : owner
  const siblings = childrenOf(doc, parentId).filter((n) => !dragged.has(n.id) && (parentId !== null || !n.at))
  const next = siblings.findIndex((n) => n.id === after)
  return { parentId, index: next < 0 ? siblings.length : next, depth }
}

export function moveChoices(doc: MapDoc, ids: readonly string[]) {
  const { excluded } = moveBranches(doc, ids)
  return doc.nodes.flatMap((n) => {
    if (n.role !== 'part' || excluded.has(n.id)) return []
    const path = parentsOf(doc, n.id).reverse()
    if (path.some((p) => excluded.has(p.id))) return []
    const name = [...path, n].map((p) => p.text || 'Untitled').join(' › ')
    return [{ id: n.id, name }]
  })
}

/** A new destination lives on the canvas even when the rows share a parent. */
export function createAndMove(doc: MapDoc, ids: readonly string[], name: string, at: MapPoint) {
  const text = name.trim()
  if (!text || text.length > MAP_TEXT_MAX || !ids.length) return { doc, id: null }
  const made = addNode(doc, { role: 'part', text, at })
  if (!made.id) return { doc, id: null }
  return { doc: moveItems(made.doc, ids, { kind: 'stack', parentId: made.id, index: 0 }), id: made.id }
}

export function moveRows(doc: MapDoc, ids: readonly string[], to: string | null): MapDoc {
  if (to === null) return moveItems(doc, ids, { kind: 'unsorted', index: Infinity })
  if (!moveChoices(doc, ids).some((n) => n.id === to)) return doc
  const next = moveItems(doc, ids, { kind: 'stack', parentId: to, index: Infinity })
  return [to, ...parentsOf(doc, to).map((n) => n.id)].reduce((d, id) => setNodeFolded(d, id, false), next)
}

export type CompareTarget = { id: string } | { at: MapPoint }

/** Keep the comparison controls available even after its last alternative is removed. */
export function addOption(doc: MapDoc, kinds: readonly PersistedMapKind[], id: string): OutlineEdit {
  const box = doc.nodes.find((n) => n.id === id)
  if (box?.role !== 'part' || box.form === 'grid') return { doc }
  const kindId = kinds.find((k) => mapKindMeaning(k) === 'option')?.id
  const out = addNode(doc, { parentId: id, role: 'part', kindId })
  if (!out.id) return { doc, notice: 'No room for another option on this map.' }
  const nodes = out.doc.nodes.map((n) => n.id === id ? { ...n, form: 'comparison' as const } : n)
  return { doc: setNodeFolded({ ...out.doc, nodes }, id, false), focus: { id: out.id, caret: 0 } }
}

/** Keep existing alternatives in place, including their branches, links, dates and details. */
export function compareOptions(doc: MapDoc, kinds: readonly PersistedMapKind[], target: CompareTarget, question: string, names: string[]): OutlineEdit {
  const parent = 'id' in target ? doc.nodes.find((n) => n.id === target.id) : undefined
  if ('id' in target && (!parent || parent.role !== 'part' || parent.form === 'grid')) return { doc }
  const options = parent ? childrenOf(doc, parent.id) : []
  if (!question.trim() || names.length + options.length < 2 || names.some((name) => !name.trim())) {
    return { doc, notice: 'Enter a question and at least two options.' }
  }
  if (question.length > MAP_TEXT_MAX || names.some((name) => name.length > MAP_TEXT_MAX)
    || doc.nodes.length + names.length + (parent ? 0 : 1) > MAP_NODE_LIMIT) return { doc, notice: 'The comparison exceeds the map’s size limit.' }
  if (options.some((n) => n.taskId !== undefined)) return { doc, notice: 'Move linked tasks under an option before comparing.' }
  const questionKind = kinds.find((k) => mapKindMeaning(k) === 'question')?.id
  const optionKind = kinds.find((k) => mapKindMeaning(k) === 'option')?.id
  const made = 'at' in target ? addNode(doc, { role: 'part', at: target.at }) : { doc, id: target.id }
  if (!made.id) return { doc }
  const id = made.id
  const nodes = made.doc.nodes.map((n) => {
    if (n.id === id) return { ...n, text: question.trim(), form: 'comparison' as const, kindId: n.kindId ?? questionKind }
    if (n.parentId === id) return { ...n, role: 'part' as const, kindId: n.kindId ?? optionKind }
    return n
  })
  let next = setNodeFolded({ ...made.doc, nodes }, id, false)
  for (const name of names) {
    next = addNode(next, { parentId: id, text: name.trim(), role: 'part', kindId: optionKind }).doc
  }
  return { doc: next, focus: { id, caret: question.trim().length } }
}
