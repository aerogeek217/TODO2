import type { MapDoc, MapObjectRole } from '../../models/maps/map-doc'
import { reviewIndex } from './review'

/** What the Maps palette's search reads: the maps in the tabs' order, the open one, and the tasks by id. */
export interface MapSearchSource {
  maps: readonly (Pick<MapDoc, 'name' | 'nodes' | 'manualOrder'> & Partial<Pick<MapDoc, 'links' | 'archived'>> & { id: number })[]
  openMapId: number | null
  /** Every task read, with its title. */
  tasks: readonly { id: number; title: string; notes?: string }[]
}

/** One thing the search found: an item or named canvas object of a map, or a task on no map. */
type MapSearchHit =
  | { kind: 'item'; mapId: number; mapName: string; nodeId: string; words: string; objectKind?: MapObjectRole; context?: string }
  | { kind: 'task'; taskId: number; title: string }

/**
 * The Maps palette's search: by `query`, matched as the Tasks palette
 * matches a task's title (case-insensitive, the words as typed anywhere in
 * the text).
 *
 * - **Items and named canvas objects of every map** by their words: the open
 *   map's first, then the others in the tabs' order and the archived ones last, each map in the outline's
 *   order followed by its named charts, boards and timelines. A task item is
 *   found by its task's title (as it is drawn); one whose task is not read
 *   draws, and is found by, its own words. Details, line labels and cell text
 *   also match.
 * - **Then tasks that sit on no map**, by title, in the tasks' order.
 */
export function searchMaps(query: string, { maps, openMapId, tasks }: MapSearchSource): MapSearchHit[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const taskIndex = new Map(tasks.map((t) => [t.id, t]))
  const ordered = [...maps.filter((m) => m.id === openMapId), ...[false, true].flatMap((archived) => maps.filter((m) => m.id !== openMapId && (m.archived === true) === archived))]
  const hits: MapSearchHit[] = []
  const onAMap = new Set<number>()
  for (const map of ordered) {
    for (const { node, fields, objectKind, parent } of reviewIndex(map, [], (id) => taskIndex.get(id))) {
      if (node.taskId !== undefined) onAMap.add(node.taskId)
      const match = fields.find((field) => field.text.toLowerCase().includes(q))
      if (!match) continue
      const title = fields[0]?.text.trim() || 'Untitled'
      const words = match.label ? `${title} · ${match.label} · ${match.text.slice(0, 100)}` : title
      hits.push({
        kind: 'item',
        mapId: map.id,
        mapName: map.name,
        nodeId: node.id,
        words,
        ...(objectKind !== undefined ? { objectKind } : {}),
        ...(objectKind !== undefined && parent ? { context: parent } : {}),
      })
    }
  }
  for (const t of tasks) {
    if (onAMap.has(t.id) || !t.title.toLowerCase().includes(q)) continue
    hits.push({ kind: 'task', taskId: t.id, title: t.title })
  }
  return hits
}
