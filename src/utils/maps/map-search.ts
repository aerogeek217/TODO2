import type { MapDoc, MapNode } from '../../models/maps/map-doc'
import { childrenOf, outlineTop } from './outline'

/** What the Maps palette's search reads: the maps in the tabs' order, the open one, and the tasks by id. */
export interface MapSearchSource {
  maps: readonly (Pick<MapDoc, 'name' | 'nodes'> & { id: number })[]
  openMapId: number | null
  /** Every task read, with its title. */
  tasks: readonly { id: number; title: string }[]
}

/** One thing the search found: an item of a map (a part, an item, a loose note, an Unsorted item), or a task on no map. */
type MapSearchHit =
  | { kind: 'item'; mapId: number; mapName: string; nodeId: string; words: string }
  | { kind: 'task'; taskId: number; title: string }

/**
 * A map's nodes in the outline's order, folded ones too: the placed nodes in
 * reading order, then Unsorted, each followed by what it holds, depth first.
 * A stored cycle can't loop: a node comes once.
 */
function nodesInOrder(doc: Pick<MapDoc, 'nodes'>): MapNode[] {
  const kids = new Map<string, MapNode[]>()
  for (const n of doc.nodes) {
    if (n.parentId === null) continue
    const list = kids.get(n.parentId)
    if (list) list.push(n)
    else kids.set(n.parentId, [n])
  }
  for (const [id, list] of kids) kids.set(id, childrenOf({ nodes: list }, id))
  const out: MapNode[] = []
  const seen = new Set<string>()
  const walk = (node: MapNode) => {
    if (seen.has(node.id)) return
    seen.add(node.id)
    out.push(node)
    for (const c of kids.get(node.id) ?? []) walk(c)
  }
  const { placed, unsorted } = outlineTop(doc)
  for (const n of [...placed, ...unsorted]) walk(n)
  return out
}

/**
 * The Maps palette's search: by `query`, matched as the Tasks palette
 * matches a task's title (case-insensitive, the words as typed anywhere in
 * the text).
 *
 * - **Items of every map** by their words: the open map's first, then the
 *   others in the tabs' order, each map in the outline's order. A task
 *   item is found by its task's title (as it is drawn); one whose task is
 *   not read draws, and is found by, its own words. Items with no words
 *   are skipped.
 * - **Then tasks that sit on no map**, by title, in the tasks' order.
 */
export function searchMaps(query: string, { maps, openMapId, tasks }: MapSearchSource): MapSearchHit[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const titles = new Map(tasks.map((t) => [t.id, t.title]))
  const ordered = [...maps.filter((m) => m.id === openMapId), ...maps.filter((m) => m.id !== openMapId)]
  const hits: MapSearchHit[] = []
  const onAMap = new Set<number>()
  for (const map of ordered) {
    for (const node of nodesInOrder(map)) {
      if (node.taskId !== undefined) onAMap.add(node.taskId)
      const words = ((node.taskId !== undefined ? titles.get(node.taskId) : undefined) ?? node.text).trim()
      if (words === '' || !words.toLowerCase().includes(q)) continue
      hits.push({ kind: 'item', mapId: map.id, mapName: map.name, nodeId: node.id, words })
    }
  }
  for (const t of tasks) {
    if (onAMap.has(t.id) || !t.title.toLowerCase().includes(q)) continue
    hits.push({ kind: 'task', taskId: t.id, title: t.title })
  }
  return hits
}
