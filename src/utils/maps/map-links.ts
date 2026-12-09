import type { MapDoc, MapLink, MapNode } from '../../models/maps/map-doc'
import { lineBetween } from './map-edits'

/**
 * What the lines of a map join, read off the document: which nodes a line
 * may join, where a line's end is drawn when its node is folded away, and
 * the references the outline shows after a node's words.
 *
 * A line joins items, notes and parts (at any depth, folded or not), never
 * a timeline, nor a part and what is inside it; two nodes are joined by one
 * line at most.
 */

/** Why a line from one node to another can't be drawn, or `ok`. */
export type LinkCheck = 'ok' | 'self' | 'inside' | 'timeline' | 'linked' | 'missing'

/** Whether a line may join `from` and `to` (`except`: as line `except` would, moved there). */
export function checkLink(doc: Pick<MapDoc, 'nodes' | 'links'>, from: string, to: string, except?: string): LinkCheck {
  const a = doc.nodes.find((n) => n.id === from)
  const b = doc.nodes.find((n) => n.id === to)
  if (!a || !b) return 'missing'
  if (from === to) return 'self'
  if (a.role === 'timeline' || b.role === 'timeline') return 'timeline'
  if (parentsOf(doc, from).some((p) => p.id === to) || parentsOf(doc, to).some((p) => p.id === from)) return 'inside'
  return lineBetween(doc, from, to, except) ? 'linked' : 'ok'
}

/** The nodes a line from `from` may go to, in the map's stored order. */
export function linkTargets(doc: Pick<MapDoc, 'nodes' | 'links'>, from: string): MapNode[] {
  return doc.nodes.filter((n) => checkLink(doc, from, n.id) === 'ok')
}

/**
 * Where node `id` is drawn: itself, or — when a parent of it is folded — the
 * outermost folded parent (the box or line it is folded into). A cycle in a
 * stored map ends the walk.
 */
export function shownEnd(doc: Pick<MapDoc, 'nodes'>, id: string): string {
  return parentsOf(doc, id).filter((p) => p.folded).at(-1)?.id ?? id
}

/** A line as one of its items shows it in the outline: the item at its other end, and which way an arrow goes. */
export interface LinkRef {
  link: MapLink
  other: MapNode
}

/**
 * The references the outline shows after item `id`'s words, in the lines'
 * order: a cross-link at both its ends, an arrow at the item it starts
 * from (board 3).
 */
export function linkRefs(doc: Pick<MapDoc, 'nodes' | 'links'>, id: string): LinkRef[] {
  const out: LinkRef[] = []
  for (const link of doc.links) {
    const otherId = link.from === id ? link.to : !link.arrow && link.to === id ? link.from : null
    if (otherId === null) continue
    const other = doc.nodes.find((n) => n.id === otherId)
    if (other) out.push({ link, other })
  }
  return out
}

/** Node `id` and its parents up to the top, the outermost last (a cycle ends it). */
export function parentsOf(doc: Pick<MapDoc, 'nodes'>, id: string): MapNode[] {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]))
  const out: MapNode[] = []
  const seen = new Set<string>([id])
  for (let p = byId.get(id)?.parentId ?? null; p !== null && !seen.has(p);) {
    seen.add(p)
    const parent = byId.get(p)
    if (!parent) break
    out.push(parent)
    p = parent.parentId
  }
  return out
}
