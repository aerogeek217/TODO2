import type { MapDoc } from '../../models/maps/map-doc'
import { setNodeRole } from './map-edits'
import { setPartForm } from './map-grid'

/**
 * What a box or a note on the canvas is shown as. One thing in four looks,
 * by the names the canvas's New menu gives them: a note, a box (its list),
 * a table, or a comparison (what it holds side by side, as options). Pure.
 */
export type BoxForm = 'note' | 'box' | 'table' | 'comparison'

/** Whether node `id` can be shown as a comparison: what it holds become boxes, and a task never is one. */
export function canShowSideBySide(doc: Pick<MapDoc, 'nodes'>, id: string): boolean {
  return !doc.nodes.some((n) => n.parentId === id && n.taskId !== undefined)
}

/**
 * Node `id` shown as `form`, with all it holds. Shown as a comparison, each
 * thing in it is an option, a box of its own; out of one (`sideBySide`:
 * drawn so now), an option that is no table is a line again. A table's
 * columns and cells are kept while it is a box or a comparison. No change
 * for a task or an object, or for a comparison of tasks.
 */
export function showNodeAs(doc: MapDoc, id: string, form: BoxForm, sideBySide: boolean): MapDoc {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node || (node.role !== 'part' && node.role !== 'item') || node.taskId !== undefined) return doc
  if (form === 'comparison' && !canShowSideBySide(doc, id)) return doc
  let next = setNodeRole(doc, id, form === 'note' ? 'item' : 'part')
  if (sideBySide !== (form === 'comparison')) {
    for (const child of next.nodes.filter((n) => n.parentId === id)) {
      if (form === 'comparison') next = setNodeRole(next, child.id, 'part')
      else if (child.form === undefined && child.columns === undefined) next = setNodeRole(next, child.id, 'item')
    }
  }
  if (form === 'comparison') return { ...next, nodes: next.nodes.map((n) => (n.id === id ? { ...n, form: 'comparison' as const } : n)) }
  return form === 'note' ? next : setPartForm(next, id, form === 'table' ? 'grid' : 'list')
}
