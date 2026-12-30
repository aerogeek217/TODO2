import { MAP_CELL_MAX } from '../../models/maps/map-doc'
import type { MapClip } from '../../utils/maps/map-clip'
import { readMap } from './map-rules'

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** The cells that are text, cut to `MAP_CELL_MAX`. */
function cellsOf(v: unknown): MapClip['cells'] {
  if (typeof v !== 'object' || v === null) return {}
  return Object.fromEntries(Object.entries(v).map(([id, row]: [string, unknown]) => [
    id,
    Object.fromEntries(Object.entries(row ?? {}).flatMap(([c, text]: [string, unknown]) => (typeof text === 'string' ? [[c, text.slice(0, MAP_CELL_MAX)]] : []))),
  ]))
}

/**
 * A clip off the clipboard (`MAP_CLIP_MIME`), which any page may have
 * written: its nodes and lines through the repair a stored map gets, and
 * only what stands at its top level pasted. Null when it doesn't read.
 */
export function readMapClip(raw: string): MapClip | null {
  try {
    const v = JSON.parse(raw) as Partial<MapClip> | null
    if (v?.version !== 1 || !Array.isArray(v.roots) || !isNum(v.map?.id) || !isNum(v.map.made)) return null
    const { row } = readMap({ name: 'Copied', nodes: v.nodes, links: v.links })
    const tops = new Set(row.nodes.filter((n) => n.parentId === null && n.at !== undefined).map((n) => n.id))
    const roots = v.roots.filter((id) => tops.has(id))
    if (roots.length === 0) return null
    const items = v.items === true
    if (items && row.nodes.some((n) => roots.includes(n.id) && n.role !== 'item' && n.role !== 'part')) return null
    return {
      version: 1,
      map: { id: v.map.id, made: v.map.made },
      roots,
      items,
      from: typeof v.from === 'string' ? v.from : null,
      cells: cellsOf(v.cells),
      size: isNum(v.size?.w) && isNum(v.size.h) ? { w: v.size.w, h: v.size.h } : { w: 0, h: 0 },
      nodes: row.nodes,
      links: row.links,
    }
  } catch {
    return null
  }
}
