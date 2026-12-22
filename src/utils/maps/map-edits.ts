import { normalDates } from './map-dates'
import { withoutGrid } from './map-grid'
import {
  DEFAULT_MAP_VIEW,
  DEFAULT_TIMELINE_NAME,
  MAP_LINK_LABEL_MAX,
  MAP_LINK_LIMIT,
  MAP_NODE_LIMIT,
  MAP_NODE_WIDTH_MAX,
  MAP_NODE_WIDTH_MIN,
  MAP_NOTES_MAX,
  MAP_TEXT_MAX,
  isMapObjectRole,
  type MapDoc,
  type MapLink,
  type MapLinkEnds,
  type MapLinkSide,
  type MapLinkStyle,
  type MapNode,
  type MapNodeRole,
  type MapObjectRole,
  type MapPoint,
  type MapTimelineShows,
  type MapTimelineSpan,
} from '../../models/maps/map-doc'
import { linkLook, sameLook, withLook, type LinkLook } from './link-look'

/**
 * The edits of a map, each a pure function over the map document: it
 * returns a new document, or the same one (`===`) when nothing changes (an
 * unknown node, a move into its own branch, a value already set). The Maps
 * store applies one, writes the result at once and records the documents
 * before and after as one undo step.
 *
 * Siblings (the nodes with one parent) keep their `order` as 0, 1, 2, … in
 * the order they are drawn: every edit that adds, moves or removes a node
 * numbers the siblings it touched again.
 */

/** The map's node `id`, if any. */
function nodeOf(doc: MapDoc, id: string): MapNode | undefined {
  return doc.nodes.find((n) => n.id === id)
}

/** The children of `parentId` (null: the top level), in order. */
function childrenOf(doc: MapDoc, parentId: string | null): MapNode[] {
  return doc.nodes.filter((n) => n.parentId === parentId).sort((a, b) => a.order - b.order)
}

/** The ids of `id` and every node under it. */
function branchIds(doc: MapDoc, id: string): Set<string> {
  const ids = new Set<string>([id])
  // Breadth first; a node already taken is not taken again, so a stored cycle can't loop.
  for (let grew = true; grew;) {
    grew = false
    for (const n of doc.nodes) {
      if (n.parentId !== null && ids.has(n.parentId) && !ids.has(n.id)) {
        ids.add(n.id)
        grew = true
      }
    }
  }
  return ids
}

/** A fresh id for this map: `prefix` and one past the highest number that ids of that shape have. */
function freshId(taken: readonly { id: string }[], prefix: string): string {
  const shape = new RegExp(`^${prefix}(\\d+)$`)
  let next = 1
  for (const { id } of taken) {
    const n = shape.exec(id)?.[1]
    if (n !== undefined) next = Math.max(next, Number(n) + 1)
  }
  return `${prefix}${next}`
}

/** A fresh node id for `doc`. */
function freshNodeId(doc: Pick<MapDoc, 'nodes'>): string {
  return freshId(doc.nodes, 'n')
}

/** A fresh link id for `doc`. */
function freshLinkId(doc: Pick<MapDoc, 'links'>): string {
  return freshId(doc.links, 'l')
}

/** `doc` with its node `id` replaced by `fn(node)`; the same `doc` when there is no such node or `fn` returns it unchanged. */
function withNode(doc: MapDoc, id: string, fn: (node: MapNode) => MapNode): MapDoc {
  const node = nodeOf(doc, id)
  if (!node) return doc
  const next = fn(node)
  if (next === node) return doc
  return { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? next : n)) }
}

/** `nodes` with the children of each parent in `parents` numbered 0, 1, 2, … in `ordered`'s order for that parent, else their own. */
function renumber(nodes: MapNode[], parents: ReadonlySet<string | null>, ordered?: ReadonlyMap<string | null, readonly string[]>): MapNode[] {
  const orderOf = new Map<string, number>()
  for (const parentId of parents) {
    const ids = ordered?.get(parentId)
      ?? nodes.filter((n) => n.parentId === parentId).sort((a, b) => a.order - b.order).map((n) => n.id)
    ids.forEach((id, i) => orderOf.set(id, i))
  }
  return nodes.map((n) => {
    const order = orderOf.get(n.id)
    return order === undefined || order === n.order ? n : { ...n, order }
  })
}

/** Whether node `node` can hold nodes: a part or an item (an object holds nothing). */
function holds(node: MapNode | undefined): node is MapNode {
  return node !== undefined && !isMapObjectRole(node.role)
}

/** `text` as stored on a node: cut to `MAP_TEXT_MAX`. */
function nodeText(text: string): string {
  return text.length > MAP_TEXT_MAX ? text.slice(0, MAP_TEXT_MAX) : text
}

/** What a new node is. */
export interface NewMapNode {
  /** The node it goes in; null (the default) = the top level. */
  parentId?: string | null
  /** Its place among its new siblings; past the end or absent = last. */
  index?: number
  role?: MapNodeRole
  text?: string
  kindId?: number
  /** Where it sits on the canvas, at the top level only; absent = in Unsorted. */
  at?: MapPoint
}

/**
 * Adds a node; returns the map and the new node's id, or the same map and
 * null when its parent isn't in the map.
 */
export function addNode(doc: MapDoc, spec: NewMapNode = {}): { doc: MapDoc; id: string | null } {
  const parentId = spec.parentId ?? null
  if (parentId !== null && !holds(nodeOf(doc, parentId))) return { doc, id: null }
  // An object sits on the canvas, at the top level.
  if (spec.role !== undefined && isMapObjectRole(spec.role) && (parentId !== null || !spec.at)) return { doc, id: null }
  const id = freshNodeId(doc)
  const siblings = childrenOf(doc, parentId).map((n) => n.id)
  const index = Math.max(0, Math.min(siblings.length, spec.index ?? siblings.length))
  siblings.splice(index, 0, id)
  const node: MapNode = {
    id,
    parentId,
    order: index,
    role: spec.role ?? 'item',
    text: nodeText(spec.text ?? ''),
    ...(spec.kindId !== undefined ? { kindId: spec.kindId } : {}),
    ...(parentId === null && spec.at ? { at: { x: spec.at.x, y: spec.at.y } } : {}),
  }
  const nodes = renumber([...doc.nodes, node], new Set([parentId]), new Map([[parentId, siblings]]))
  return { doc: { ...doc, nodes }, id }
}

/** Sets a node's words (cut to `MAP_TEXT_MAX`). */
export function setNodeText(doc: MapDoc, id: string, text: string): MapDoc {
  const next = nodeText(text)
  return withNode(doc, id, (n) => (n.text === next ? n : { ...n, text: next }))
}

/** Makes a node a part or an item (an object stays one; nothing becomes one). An item has no grid: its form, columns and their cells go. */
export function setNodeRole(doc: MapDoc, id: string, role: Exclude<MapNodeRole, MapObjectRole>): MapDoc {
  const next = withNode(doc, id, (n) => (n.role === role || isMapObjectRole(n.role) ? n : { ...n, role }))
  return next !== doc && role === 'item' ? withoutGrid(next, id) : next
}

/** Sets a node's kind; null = none. An object has none. */
export function setNodeKind(doc: MapDoc, id: string, kindId: number | null): MapDoc {
  return withNode(doc, id, (n) => ((n.kindId ?? null) === kindId || isMapObjectRole(n.role) ? n : withKindOf(n, kindId)))
}

/**
 * Sets an item's or a part's dates (`map-dates.normalDates`: one date alone
 * stays a start or an end; an end before its start swaps with it); null and null clear
 * them. A task item (its dates are its task's) and an object have none.
 */
export function setNodeDates(doc: MapDoc, id: string, start: string | null, end: string | null): MapDoc {
  const next = normalDates(start, end)
  return withNode(doc, id, (n) => {
    if (isMapObjectRole(n.role) || n.taskId !== undefined) return n
    if ((n.start ?? null) === (next?.start ?? null) && (n.end ?? null) === (next?.end ?? null)) return n
    return { ...withoutDates(n), ...(next?.start ? { start: next.start } : {}), ...(next?.end ? { end: next.end } : {}) }
  })
}

/** `node` without dates of its own. */
function withoutDates(node: MapNode): MapNode {
  if (node.start === undefined && node.end === undefined) return node
  const { start: _s, end: _e, ...rest } = node
  void _s
  void _e
  return rest
}

/**
 * Adds a timeline named `name` at `at` on the canvas; the map and its id.
 * With `opts.shows`, scopes the timeline to the valid top-level parts named
 * (and `loose`); otherwise it shows every part.
 */
export function addTimeline(
  doc: MapDoc,
  at: MapPoint,
  name = DEFAULT_TIMELINE_NAME,
  opts?: { shows?: MapTimelineShows },
): { doc: MapDoc; id: string | null } {
  const out = addNode(doc, { parentId: null, role: 'timeline', text: name, at })
  if (out.id === null || !opts?.shows) return out
  const topParts = new Set(childrenOf(doc, null).filter((n) => n.role === 'part').map((n) => n.id))
  const shows: MapTimelineShows = {
    parts: opts.shows.parts.filter((id) => topParts.has(id)),
    loose: opts.shows.loose,
  }
  return {
    doc: { ...out.doc, nodes: out.doc.nodes.map((n) => (n.id === out.id ? { ...n, shows } : n)) },
    id: out.id,
  }
}

/** What a timeline's Shows › row toggles: a top-level part, or the loose notes. */
export type TimelineShowKey = { part: string } | 'loose'

/**
 * Shows or hides one part (or the loose notes) in timeline `id`. Every part
 * on is stored as no list, so a part made later shows too.
 */
export function setTimelineShown(doc: MapDoc, id: string, key: TimelineShowKey, on: boolean): MapDoc {
  const parts = childrenOf(doc, null).filter((n) => n.role === 'part').map((n) => n.id)
  return withNode(doc, id, (n) => {
    if (n.role !== 'timeline') return n
    const shown = new Set(n.shows ? n.shows.parts.filter((p) => parts.includes(p)) : parts)
    let loose = n.shows ? n.shows.loose : true
    if (key === 'loose') loose = on
    else if (!parts.includes(key.part)) return n
    else if (on) shown.add(key.part)
    else shown.delete(key.part)
    const all = loose && parts.every((p) => shown.has(p))
    const { shows: _old, ...rest } = n
    void _old
    const next: MapNode = all ? rest : { ...rest, shows: { parts: parts.filter((p) => shown.has(p)), loose } }
    const same = JSON.stringify(next.shows ?? null) === JSON.stringify(n.shows ?? null)
    return same ? n : next
  })
}

/** Gives timeline `id` window `span` (null: none, it fits its dates again). The doc itself when nothing changes. */
export function setTimelineSpan(doc: MapDoc, id: string, span: MapTimelineSpan | null): MapDoc {
  return withNode(doc, id, (n) => {
    if (n.role !== 'timeline') return n
    if ((n.span?.scale ?? null) === (span?.scale ?? null) && (n.span?.start ?? null) === (span?.start ?? null)) return n
    const { span: _old, ...rest } = n
    void _old
    return span ? { ...rest, span: { scale: span.scale, start: span.start } } : rest
  })
}

/** Gives the nodes `ids` the app's status `statusId` (null: none). A task item's is its task's, so it and an object stay as they are. */
export function setNodesStatus(doc: MapDoc, ids: readonly string[], statusId: number | null): MapDoc {
  const takes = (n: MapNode) => ids.includes(n.id) && n.taskId === undefined && !isMapObjectRole(n.role) && (n.statusId ?? null) !== statusId
  if (!doc.nodes.some(takes)) return doc
  return { ...doc, nodes: doc.nodes.map((n) => (takes(n) ? { ...withoutStatus(n), ...(statusId === null ? {} : { statusId }) } : n)) }
}

function withoutStatus(node: MapNode): MapNode {
  const { statusId: _old, ...rest } = node
  void _old
  return rest
}

/** `node` with kind `kindId` (null: none). */
function withKindOf(node: MapNode, kindId: number | null): MapNode {
  const { kindId: _old, ...rest } = node
  void _old
  return kindId === null ? rest : { ...rest, kindId }
}

/** Gives each of nodes `ids` its own color (a hex); null = its type's again. */
export function setNodesColor(doc: MapDoc, ids: readonly string[], color: string | null): MapDoc {
  const wanted = new Set(doc.nodes.filter((n) => ids.includes(n.id) && !isMapObjectRole(n.role)).map((n) => n.id))
  if (!doc.nodes.some((n) => wanted.has(n.id) && (n.color ?? null) !== color)) return doc
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (!wanted.has(n.id) || (n.color ?? null) === color) return n
      const { color: _old, ...rest } = n
      void _old
      return color === null ? rest : { ...rest, color }
    }),
  }
}

/** Width `w` as stored: a whole number held between `MAP_NODE_WIDTH_MIN` and `MAP_NODE_WIDTH_MAX`. */
export function clampNodeWidth(w: number): number {
  return Math.round(Math.min(MAP_NODE_WIDTH_MAX, Math.max(MAP_NODE_WIDTH_MIN, w)))
}

/**
 * Sets a placed part's or note's width (canvas units, held between
 * `MAP_NODE_WIDTH_MIN` and `MAP_NODE_WIDTH_MAX`); null = its own width
 * again. A node in a parent, in Unsorted, or an object has none.
 */
export function setNodeWidth(doc: MapDoc, id: string, width: number | null): MapDoc {
  const next = width === null || !Number.isFinite(width) ? null : clampNodeWidth(width)
  return withNode(doc, id, (n) => {
    if (isMapObjectRole(n.role) || n.parentId !== null || n.at === undefined) return n
    if ((n.width ?? null) === next) return n
    const { width: _old, ...rest } = n
    void _old
    return next === null ? rest : { ...rest, width: next }
  })
}

/** Sets a node's notes (cut to `MAP_NOTES_MAX`); blank = none. */
export function setNodeNotes(doc: MapDoc, id: string, notes: string): MapDoc {
  const next = notes.trim() === '' ? undefined : notes.slice(0, MAP_NOTES_MAX)
  return withNode(doc, id, (n) => {
    if (n.notes === next) return n
    const { notes: _old, ...rest } = n
    void _old
    return next === undefined ? rest : { ...rest, notes: next }
  })
}

/** Marks a node as a sequence (its children numbered steps), or not. */
export function setNodeSteps(doc: MapDoc, id: string, on: boolean): MapDoc {
  return withNode(doc, id, (n) => {
    if ((n.steps === true) === on) return n
    const { steps: _old, ...rest } = n
    void _old
    return on ? { ...rest, steps: true } : rest
  })
}

/**
 * `doc` with each node folded or open as it is in `now` (one `now` hasn't
 * stays as `doc` has it): a fold is view state, which an undo leaves alone.
 */
export function withFoldsOf<T extends MapDoc>(doc: T, now: MapDoc): T {
  const folded = new Map(now.nodes.map((n) => [n.id, n.folded === true]))
  let changed = false
  const nodes = doc.nodes.map((n) => {
    const on = folded.get(n.id)
    if (on === undefined || on === (n.folded === true)) return n
    changed = true
    const { folded: _old, ...rest } = n
    void _old
    return on ? { ...rest, folded: true } : rest
  })
  return changed ? { ...doc, nodes } : doc
}

/**
 * Why `after` can't be stored over `before`, in words: an edit took the map
 * past what one map holds (the read rules drop what is past it). Null when
 * it can, as when a map already past it only gets smaller.
 */
export function pastMapLimit(before: MapDoc, after: MapDoc): string | null {
  if (after.nodes.length > MAP_NODE_LIMIT && after.nodes.length > before.nodes.length) {
    return `Nothing was added: a map holds at most ${MAP_NODE_LIMIT.toLocaleString('en-US')} items. Start another map for more.`
  }
  if (after.links.length > MAP_LINK_LIMIT && after.links.length > before.links.length) {
    return `Nothing was added: a map holds at most ${MAP_LINK_LIMIT.toLocaleString('en-US')} lines.`
  }
  return null
}

/** Folds a node (its children hidden), or unfolds it. */
export function setNodeFolded(doc: MapDoc, id: string, on: boolean): MapDoc {
  return withNode(doc, id, (n) => {
    if ((n.folded === true) === on) return n
    const { folded: _old, ...rest } = n
    void _old
    return on ? { ...rest, folded: true } : rest
  })
}

/** Where a node goes (`moveNode`). */
export interface MapNodeTarget {
  /** The node it goes in; null = the top level. */
  parentId: string | null
  /** Its place among its new siblings (counted without it); past the end or absent = last. */
  index?: number
  /**
   * Its place on the canvas, at the top level only: a point, or null for
   * Unsorted; absent = where it was (a node that had a parent: Unsorted).
   * A node that goes into a parent loses its place.
   */
  at?: MapPoint | null
}

/**
 * Moves a node, with everything under it, into another parent or to
 * another place among its siblings. Refused (the same map) for a node not
 * in the map, a parent not in the map, or a parent in the node's own
 * branch.
 */
export function moveNode(doc: MapDoc, id: string, to: MapNodeTarget): MapDoc {
  const node = nodeOf(doc, id)
  if (!node) return doc
  if (to.parentId !== null && (!holds(nodeOf(doc, to.parentId)) || branchIds(doc, id).has(to.parentId))) return doc
  // An object stays on the canvas: never into a part or Unsorted.
  if (isMapObjectRole(node.role) && (to.parentId !== null || to.at === null)) return doc
  const siblings = childrenOf(doc, to.parentId).map((n) => n.id).filter((s) => s !== id)
  const index = Math.max(0, Math.min(siblings.length, to.index ?? siblings.length))
  siblings.splice(index, 0, id)
  let at: MapPoint | undefined
  if (to.parentId === null) {
    if (to.at === undefined) at = node.at
    else if (to.at !== null) at = { x: to.at.x, y: to.at.y }
  }
  const { at: _old, width: _width, ...rest } = node
  void _old
  // A node that goes into a parent loses its width with its place.
  const width = to.parentId === null ? _width : undefined
  const moved: MapNode = { ...rest, parentId: to.parentId, ...(at ? { at } : {}), ...(width !== undefined ? { width } : {}) }
  const nodes = renumber(
    doc.nodes.map((n) => (n.id === id ? moved : n)),
    new Set([node.parentId, to.parentId]),
    new Map([[to.parentId, siblings]]),
  )
  const same = nodes.every((n, i) => {
    const was = doc.nodes[i]
    return was !== undefined && n.id === was.id && n.parentId === was.parentId && n.order === was.order
      && n.at?.x === was.at?.x && n.at?.y === was.at?.y
  })
  return same ? doc : { ...doc, nodes }
}

/**
 * Removes a node with everything under it, and the links that touch any of
 * them. A task item removed from a map leaves its task in Tasks.
 */
export function removeNode(doc: MapDoc, id: string): MapDoc {
  const node = nodeOf(doc, id)
  if (!node) return doc
  const gone = branchIds(doc, id)
  const nodes = renumber(doc.nodes.filter((n) => !gone.has(n.id)), new Set([node.parentId]))
  const links = doc.links.filter((l) => !gone.has(l.from) && !gone.has(l.to))
  return { ...doc, nodes, links }
}

/** `label` as stored on a link: trimmed, cut to `MAP_LINK_LABEL_MAX`; blank = none. */
function linkLabel(label: string | undefined): string | undefined {
  const trimmed = label?.trim() ?? ''
  return trimmed === '' ? undefined : trimmed.slice(0, MAP_LINK_LABEL_MAX)
}

/** What a new link is. */
export interface NewMapLink {
  from: string
  to: string
  label?: string
  /** An arrow from `from` to `to`; else a cross-link. */
  arrow?: boolean
  /** The side of `from` it leaves from (a line started from that side's handle); absent = chosen. */
  fromSide?: MapLinkSide
  /** The side of `to` it lands on (a line dropped on that side's handle); absent = chosen. */
  toSide?: MapLinkSide
}

/** The line between nodes `a` and `b`, either way and of either kind, if any (`except`: not that line). */
export function lineBetween(doc: Pick<MapDoc, 'links'>, a: string, b: string, except?: string): MapLink | undefined {
  return doc.links.find((l) => l.id !== except && ((l.from === a && l.to === b) || (l.from === b && l.to === a)))
}

/**
 * Adds a link between two nodes; returns the map and the link's id. Two
 * nodes are joined by one line at most: with a line already between them
 * (either way, a link or an arrow) nothing is added and that line's id is
 * returned with the same map. Refused (null) for an end not in the map, or
 * a link from a node to itself. A new line is a plain link or an arrow,
 * with no look of its own.
 */
export function addLink(doc: MapDoc, spec: NewMapLink): { doc: MapDoc; id: string | null } {
  if (spec.from === spec.to || !nodeOf(doc, spec.from) || !nodeOf(doc, spec.to)) return { doc, id: null }
  const arrow = spec.arrow === true
  const existing = lineBetween(doc, spec.from, spec.to)
  if (existing) return { doc, id: existing.id }
  const id = freshLinkId(doc)
  const label = linkLabel(spec.label)
  const link: MapLink = {
    id,
    from: spec.from,
    to: spec.to,
    ...(label !== undefined ? { label } : {}),
    ...(arrow ? { arrow: true } : {}),
    ...(spec.fromSide ? { fromSide: spec.fromSide } : {}),
    ...(spec.toSide ? { toSide: spec.toSide } : {}),
  }
  return { doc: { ...doc, links: [...doc.links, link] }, id }
}

/** `doc` with line `id` replaced by `fn(link)`; the same `doc` when there is no such line or nothing changes. */
function withLink(doc: MapDoc, id: string, fn: (link: MapLink) => MapLink): MapDoc {
  const link = doc.links.find((l) => l.id === id)
  if (!link) return doc
  const next = fn(link)
  if (next === link) return doc
  return { ...doc, links: doc.links.map((l) => (l.id === id ? next : l)) }
}

/** `link` with look `look` (the same link when that is its look already). */
function lookOf(link: MapLink, change: Partial<LinkLook>): MapLink {
  const now = linkLook(link)
  const next = { ...now, ...change }
  return sameLook(now, next) ? link : withLook(link, next)
}

/** Draws a line solid, dashed or dotted (its heads as they are). */
export function setLinkStyle(doc: MapDoc, id: string, style: MapLinkStyle): MapDoc {
  return withLink(doc, id, (l) => lookOf(l, { style }))
}

/**
 * Gives a line no head, one at its `to` end, or one at each end. Its stroke
 * stays as it is drawn: a dashed link given a head stays dashed.
 */
export function setLinkEnds(doc: MapDoc, id: string, ends: MapLinkEnds): MapDoc {
  return withLink(doc, id, (l) => lookOf(l, { ends }))
}

/** Gives a line its own color (a hex), or (null) the canvas's line color again. */
export function setLinkColor(doc: MapDoc, id: string, color: string | null): MapDoc {
  return withLink(doc, id, (l) => lookOf(l, { color }))
}

/** Swaps a line's ends (and the sides they keep to): an arrow then points the other way. */
export function reverseLink(doc: MapDoc, id: string): MapDoc {
  return withLink(doc, id, (l) => {
    const { fromSide, toSide, ...rest } = l
    return { ...rest, from: l.to, to: l.from, ...(toSide ? { fromSide: toSide } : {}), ...(fromSide ? { toSide: fromSide } : {}) }
  })
}

/**
 * Puts end `end` of a line on node `nodeId`, keeping to side `side` (null:
 * chosen by where the other end lies). Refused (the same map) for a node
 * not in the map, the line's other end, or a node another line already
 * joins to that other end.
 */
export function moveLinkEnd(doc: MapDoc, id: string, end: 'from' | 'to', nodeId: string, side: MapLinkSide | null): MapDoc {
  const link = doc.links.find((l) => l.id === id)
  if (!link || !nodeOf(doc, nodeId)) return doc
  const other = end === 'from' ? link.to : link.from
  if (nodeId === other || lineBetween(doc, nodeId, other, id)) return doc
  const key = end === 'from' ? 'fromSide' : 'toSide'
  if (link[end] === nodeId && (link[key] ?? null) === side) return doc
  return withLink(doc, id, (l) => {
    const { [key]: _old, ...rest } = l
    void _old
    return { ...rest, [end]: nodeId, ...(side ? { [key]: side } : {}) }
  })
}

/** Makes line `id` an arrow that starts at `from` (one of its two ends; its sides go with them). Its stroke stays as `setLinkEnds` keeps it. */
export function pointLink(doc: MapDoc, id: string, from: string): MapDoc {
  const link = doc.links.find((l) => l.id === id)
  if (!link || (link.from !== from && link.to !== from)) return doc
  return setLinkEnds(link.from === from ? doc : reverseLink(doc, id), id, 'end')
}

/** Sets a link's label; blank = none. */
export function setLinkLabel(doc: MapDoc, id: string, label: string): MapDoc {
  const link = doc.links.find((l) => l.id === id)
  const next = linkLabel(label)
  if (!link || link.label === next) return doc
  const { label: _old, ...rest } = link
  void _old
  const changed: MapLink = next === undefined ? rest : { ...rest, label: next }
  return { ...doc, links: doc.links.map((l) => (l.id === id ? changed : l)) }
}

/** Removes a link. */
export function removeLink(doc: MapDoc, id: string): MapDoc {
  const links = doc.links.filter((l) => l.id !== id)
  return links.length === doc.links.length ? doc : { ...doc, links }
}

/** `node` without its task; the same node when it has none. */
function untasked(node: MapNode): MapNode {
  if (node.taskId === undefined) return node
  const { taskId: _old, ...rest } = node
  void _old
  return rest
}

/**
 * Makes a node the item of task `taskId` (null: of no task). A task sits in
 * one place on one map: any other node of this map holding it lets it go
 * (other maps: `withoutTask`). The node keeps its words; the Maps side
 * keeps them a copy of the task's title.
 */
export function setNodeTask(doc: MapDoc, id: string, taskId: number | null): MapDoc {
  const node = nodeOf(doc, id)
  if (!node || (isMapObjectRole(node.role) && taskId !== null)) return doc
  if ((node.taskId ?? null) === taskId && (taskId === null || doc.nodes.every((n) => n.id === id || n.taskId !== taskId))) return doc
  const nodes = doc.nodes.map((n) => {
    // A task item's dates and status are its task's: its own go.
    if (n.id === id) return taskId === null ? untasked(n) : { ...withoutStatus(withoutDates(untasked(n))), taskId }
    return taskId !== null && n.taskId === taskId ? untasked(n) : n
  })
  return { ...doc, nodes }
}

/** The map with task `taskId` let go by every node holding it (its words stay). */
export function withoutTask(doc: MapDoc, taskId: number): MapDoc {
  if (!doc.nodes.some((n) => n.taskId === taskId)) return doc
  return { ...doc, nodes: doc.nodes.map((n) => (n.taskId === taskId ? untasked(n) : n)) }
}

/**
 * The map with every task that is gone (not in `liveTaskIds`) let go: its
 * item stays, a plain item with the same words.
 */
export function dropLostTasks(doc: MapDoc, liveTaskIds: ReadonlySet<number>): MapDoc {
  if (doc.nodes.every((n) => n.taskId === undefined || liveTaskIds.has(n.taskId))) return doc
  return { ...doc, nodes: doc.nodes.map((n) => (n.taskId !== undefined && !liveTaskIds.has(n.taskId) ? untasked(n) : n)) }
}

/**
 * The map with each task item's words a copy of its task's title
 * (`titles`: task id → title), cut to `MAP_TEXT_MAX`; a task not in
 * `titles` keeps its words.
 */
export function withTaskTitles(doc: MapDoc, titles: ReadonlyMap<number, string>): MapDoc {
  const titleOf = (n: MapNode): string | undefined => {
    if (n.taskId === undefined) return undefined
    const title = titles.get(n.taskId)
    return title === undefined ? undefined : nodeText(title)
  }
  if (doc.nodes.every((n) => { const t = titleOf(n); return t === undefined || t === n.text })) return doc
  return { ...doc, nodes: doc.nodes.map((n) => { const t = titleOf(n); return t === undefined || t === n.text ? n : { ...n, text: t } }) }
}

/**
 * The maps with each task in at most one place: walking them in the order
 * given, the first node holding a task keeps it and any later one lets it go
 * (its words stay). Each map comes back as itself when nothing changed.
 */
export function oneTaskPlace<T extends MapDoc>(docs: readonly T[]): T[] {
  const seen = new Set<number>()
  return docs.map((doc) => {
    let changed = false
    const nodes = doc.nodes.map((n) => {
      if (n.taskId === undefined) return n
      if (!seen.has(n.taskId)) {
        seen.add(n.taskId)
        return n
      }
      changed = true
      return untasked(n)
    })
    return changed ? { ...doc, nodes } : doc
  })
}

/** Where tasks brought onto a map go (`addTaskItems`). */
export interface TaskItemsTarget {
  /** The part (or item) they go in; null = the top level. */
  parentId: string | null
  /** At the top level: where the first sits on the canvas (the rest under it); absent = Unsorted. */
  at?: MapPoint
}

/** How far apart tasks brought onto one spot of the canvas sit, down the canvas. */
const TASK_NOTE_STEP = 56

/**
 * Brings tasks onto the map as items, in the order given, at the end of
 * `to`. A task already on this map moves there (the item it is, with its
 * notes, kind and lines); any other comes as a new item whose words are its
 * title. Returns the map and the items' ids, in order.
 */
export function addTaskItems(doc: MapDoc, tasks: readonly { id: number; title: string }[], to: TaskItemsTarget): { doc: MapDoc; ids: string[] } {
  if (to.parentId !== null && !nodeOf(doc, to.parentId)) return { doc, ids: [] }
  let next = doc
  const ids: string[] = []
  tasks.forEach((task, i) => {
    const at = to.parentId === null && to.at ? { x: to.at.x, y: to.at.y + i * TASK_NOTE_STEP } : null
    const held = next.nodes.find((n) => n.taskId === task.id)
    if (held) {
      // Not into its own branch: then it stays where it is.
      next = moveNode(next, held.id, { parentId: to.parentId, at })
      ids.push(held.id)
      return
    }
    const out = addNode(next, { parentId: to.parentId, role: 'item', text: task.title, ...(at ? { at } : {}) })
    if (!out.id) return
    next = setNodeTask(out.doc, out.id, task.id)
    ids.push(out.id)
  })
  return { doc: next, ids }
}

/** The map with kind `kindId` taken off every node (a removed kind). */
export function withoutKind(doc: MapDoc, kindId: number): MapDoc {
  if (!doc.nodes.some((n) => n.kindId === kindId)) return doc
  return { ...doc, nodes: doc.nodes.map((n) => (n.kindId === kindId ? withKindOf(n, null) : n)) }
}

/** The map with kind `kindId` put back on the nodes `ids` that are still there and have no kind (undoing `withoutKind`). */
export function withKindRestored(doc: MapDoc, kindId: number, ids: ReadonlySet<string>): MapDoc {
  if (!doc.nodes.some((n) => ids.has(n.id) && n.kindId === undefined)) return doc
  return { ...doc, nodes: doc.nodes.map((n) => (ids.has(n.id) && n.kindId === undefined ? withKindOf(n, kindId) : n)) }
}

/** A new, empty map named `name` (its id and order are given when it is stored). */
/** A map's tab look: its icon and color (absent: the map glyph, the accent). */
export type MapLook = Pick<MapDoc, 'icon' | 'hue'>

/** `doc` with its tab look replaced by `look` (absent fields: none of its own). */
export function withMapLook<T extends Pick<MapDoc, 'icon' | 'hue'>>(doc: T, look: MapLook): T {
  const next: T = { ...doc }
  delete next.icon
  delete next.hue
  return { ...next, ...(look.icon ? { icon: look.icon } : {}), ...(look.hue ? { hue: look.hue } : {}) }
}

export function emptyMap(name: string, now: Date, look: MapLook = {}): Omit<MapDoc, 'id' | 'sortOrder'> {
  const doc: Omit<MapDoc, 'id' | 'sortOrder'> = { name, view: DEFAULT_MAP_VIEW, nodes: [], links: [], createdAt: now, modifiedAt: now }
  return withMapLook(doc, look)
}

/**
 * A copy of `doc` named `name`, to be stored as a new map. Its items are
 * plain items: a task sits in one place on one map, so the copy holds none
 * (the words stay).
 */
export function duplicateMap(doc: MapDoc, name: string, now: Date, look: MapLook = { icon: doc.icon, hue: doc.hue }): Omit<MapDoc, 'id' | 'sortOrder'> {
  const copy: Omit<MapDoc, 'id' | 'sortOrder'> = {
    name,
    view: doc.view,
    nodes: doc.nodes.map(untasked),
    links: doc.links.map((l) => ({ ...l })),
    createdAt: now,
    modifiedAt: now,
  }
  return withMapLook(copy, look)
}
