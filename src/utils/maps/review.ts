import type { MapDoc, MapNode } from '../../models/maps/map-doc'
import { mapKindMeaning, type PersistedMapKind } from '../../models/maps/map-kind'
import { outlineRows } from './outline'

export type ReviewGroup = 'Questions' | 'Decisions' | 'Risks' | 'Unsorted'
export type ReviewMode = 'all' | 'open' | 'resolved'
interface ReviewFilter {
  mode: ReviewMode
  query: string
  type: string
  color: string
  group: ReviewGroup | ''
}

/** One result per thought, even when a question is also in Unsorted. */
export function reviewIndex(doc: Pick<MapDoc, 'nodes' | 'manualOrder'> & Partial<Pick<MapDoc, 'links'>>, kinds: readonly PersistedMapKind[],
  taskOf?: (id: number) => { title: string; notes?: string } | undefined) {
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
  return [...rows.placed, ...rows.unsorted].map(({ node, section, depth }) => {
    path.length = depth
    const parent = path.slice(-2).join(' › ')
    path.push(node.text || 'Untitled')
    const kind = node.kindId !== undefined ? byKind.get(node.kindId) : undefined
    const groups: ReviewGroup[] = []
    if (node.form === 'comparison' || kind?.icon === 'decision') groups.push('Decisions')
    else if (mapKindMeaning(kind) === 'question') groups.push('Questions')
    else if (kind?.icon === 'risk') groups.push('Risks')
    if (section === 'unsorted' && depth === 0) groups.push('Unsorted')
    const task = node.taskId !== undefined ? taskOf?.(node.taskId) : undefined
    const notes = task ? task.notes : node.notes
    const fields = [
      { label: '', text: task?.title ?? node.text },
      ...(notes ? [{ label: 'Details', text: notes }] : []),
      ...(labels.get(node.id) ?? []).map((text) => ({ label: 'Connection', text })),
      ...Object.values(node.cells ?? {}).map((text) => ({ label: 'Cell', text })),
      ...(node.columns ?? []).map((c) => ({ label: 'Column', text: c.name })),
    ]
    const color = (node.color ?? kind?.color ?? '').toLowerCase()
      .replace(/^#([a-f0-9])([a-f0-9])([a-f0-9])$/, '#$1$1$2$2$3$3')
    return { node, kind, color, parent, groups, fields }
  })
}

export function reviewResults(index: ReturnType<typeof reviewIndex>, filter: ReviewFilter) {
  const query = filter.query.trim().toLowerCase()
  return index.flatMap((entry) => {
    const { node, kind, color, groups, fields } = entry
    if (filter.mode === 'open' && (!groups.length || node.resolved)) return []
    if (filter.mode === 'resolved' && !node.resolved) return []
    if (filter.group && !groups.includes(filter.group)) return []
    if (filter.type && String(kind?.id ?? 'none') !== filter.type) return []
    if (filter.color && (color || 'none') !== filter.color) return []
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
