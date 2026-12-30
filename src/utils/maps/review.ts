import { isMapObjectRole, isMapReaderRole, type MapDoc, type MapNode, type MapObjectRole } from '../../models/maps/map-doc'
import { mapKindMeaning, type PersistedMapKind } from '../../models/maps/map-kind'
import { objectsOf, outlineRows } from './outline'
import { readTable } from './map-tables'

/** Display label for each canvas object role in Find in map and palette search. */
export const OBJECT_KIND_LABEL: Readonly<Record<MapObjectRole, string>> = {
  chart: 'Chart',
  board: 'Board',
  comparison: 'Comparison',
  timeline: 'Timeline',
}

/** What Unresolved collects: Question items and boxes, boxes whose options are compared, and Risk items. */
export type ReviewGroup = 'Questions' | 'Decisions' | 'Risks'
export type ReviewMode = 'all' | 'open' | 'resolved'
interface ReviewFilter {
  mode: ReviewMode
  query: string
  type: string
  color: string
  /** A status's id, `none` for those without one, or empty: any. */
  status?: string
  group: ReviewGroup | ''
}

/** The group Unresolved files node `node` in, by its form and its type's meaning (never the type's icon or name); none: null. */
function groupOf(node: MapNode, kind: Pick<PersistedMapKind, 'icon' | 'meaning'> | undefined): ReviewGroup | null {
  if (node.form === 'comparison') return 'Decisions'
  const meaning = mapKindMeaning(kind)
  return meaning === 'question' ? 'Questions' : meaning === 'risk' ? 'Risks' : null
}

/** Whether Unresolved lists node `node` until it is resolved: the item's menu offers Resolved then. */
export function isOpenMatter(node: MapNode, kinds: readonly PersistedMapKind[]): boolean {
  return groupOf(node, node.kindId !== undefined ? kinds.find((k) => k.id === node.kindId) : undefined) !== null
}

/** Source context for a canvas object (its table or single scoped box), so equal names stay distinguishable. */
function objectContext(doc: Pick<MapDoc, 'nodes'>, node: MapNode): string {
  if (isMapReaderRole(node.role)) {
    const table = readTable(doc, node)
    return table ? (table.text.trim() || 'Box') : ''
  }
  if (node.role === 'timeline' && node.shows && !node.shows.loose && node.shows.parts.length === 1) {
    const part = doc.nodes.find((n) => n.id === node.shows?.parts[0])
    return part ? (part.text.trim() || 'Box') : ''
  }
  return ''
}

/**
 * Every item, box, note and named canvas object (chart, board, comparison, timeline) of a
 * map as Find in map reads it, folded ones too: what it is under, the group
 * Unresolved files it in (by its type's meaning, never its icon), its color
 * and the texts a search reads. Objects are indexed separately from
 * `outlineTop` / `outlineRows` so Outline structure stays untouched.
 */
export function reviewIndex(doc: Pick<MapDoc, 'nodes' | 'manualOrder'> & Partial<Pick<MapDoc, 'links'>>, kinds: readonly PersistedMapKind[],
  taskOf?: (id: number) => { title: string; notes?: string; statusId?: number } | undefined) {
  const labels = new Map<string, string[]>()
  for (const link of doc.links ?? []) {
    if (!link.label) continue
    for (const id of [link.from, link.to]) {
      const list = labels.get(id) ?? []
      list.push(link.label)
      labels.set(id, list)
    }
  }
  // Find hidden items without changing the user's folds.
  const rows = outlineRows({ ...doc, nodes: doc.nodes.map((n) => n.folded ? { ...n, folded: undefined } : n) })
  const byKind = new Map(kinds.map((k) => [k.id, k]))
  const path: string[] = []
  const itemEntries = [...rows.placed, ...rows.unsorted].map(({ node, section, depth }) => {
    path.length = depth
    const parent = path.slice(-2).join(' › ')
    path.push(node.text || 'Untitled')
    const kind = node.kindId !== undefined ? byKind.get(node.kindId) : undefined
    const group = groupOf(node, kind)
    const groups: ReviewGroup[] = group ? [group] : []
    const task = node.taskId !== undefined ? taskOf?.(node.taskId) : undefined
    const notes = task ? task.notes : node.notes
    const title = task?.title ?? node.text
    const fields = [
      { label: '', text: title },
      ...(notes ? [{ label: 'Details', text: notes }] : []),
      ...(labels.get(node.id) ?? []).map((text) => ({ label: 'Connection', text })),
      ...Object.values(node.cells ?? {}).map((text) => ({ label: 'Cell', text })),
      ...(node.columns ?? []).map((c) => ({ label: 'Column', text: c.name })),
    ]
    const color = (node.color ?? kind?.color ?? '').toLowerCase()
      .replace(/^#([a-f0-9])([a-f0-9])([a-f0-9])$/, '#$1$1$2$2$3$3')
    const statusId = task ? task.statusId : node.statusId
    return { node, kind, title, color, statusId, parent, groups, unsorted: section === 'unsorted', fields, objectKind: undefined as MapObjectRole | undefined }
  })
  const objectEntries = objectsOf(doc).flatMap((node) => {
    if (!isMapObjectRole(node.role)) return []
    const title = node.text.trim()
    if (!title) return []
    return [{
      node,
      kind: undefined as PersistedMapKind | undefined,
      title,
      color: '',
      statusId: undefined as number | undefined,
      parent: objectContext(doc, node),
      groups: [] as ReviewGroup[],
      unsorted: false,
      fields: [{ label: '', text: title }],
      objectKind: node.role as MapObjectRole | undefined,
    }]
  })
  return [...itemEntries, ...objectEntries]
}

/** `statuses`: those there are now; an item naming another has none. */
export function reviewResults(index: ReturnType<typeof reviewIndex>, filter: ReviewFilter, statuses: readonly { id?: number }[] = []) {
  const query = filter.query.trim().toLowerCase()
  return index.flatMap((entry) => {
    const { node, kind, color, groups, fields, objectKind } = entry
    if (filter.mode === 'open' && (!groups.length || node.resolved)) return []
    if (filter.mode === 'resolved' && !node.resolved) return []
    if (filter.group && !groups.includes(filter.group)) return []
    if (filter.type && (objectKind !== undefined || String(kind?.id ?? 'none') !== filter.type)) return []
    if (filter.color && (objectKind !== undefined || (color || 'none') !== filter.color)) return []
    if (filter.status) {
      const held = statuses.some((s) => s.id === entry.statusId) ? String(entry.statusId) : 'none'
      if (objectKind !== undefined || held !== filter.status) return []
    }
    const field = fields.find((f) => f.text.toLowerCase().includes(query))
    if (!field) return []
    const at = field.text.toLowerCase().indexOf(query)
    const from = Math.max(0, at - 22)
    const snippet = query && (field.label || from) ? (from ? '…' : '') + field.text.slice(from, at + query.length + 64) : ''
    return [{ ...entry, snippet, source: field.label }]
  })
}

export function setResolved(doc: MapDoc, id: MapNode['id'], resolved: boolean): MapDoc {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node || Boolean(node.resolved) === resolved) return doc
  const updated = { ...node }
  if (resolved) updated.resolved = true
  else delete updated.resolved
  return { ...doc, nodes: doc.nodes.map((n) => n === node ? updated : n) }
}
