import type { MapDoc } from '../../models/maps/map-doc'
import { setNodeRole } from './map-edits'
import { setPartForm } from './map-grid'

/**
 * What a box or a note on the canvas is shown as. One thing in four looks,
 * by the names the canvas's New menu gives them: a note, a box (its list),
 * a table, or a comparison (what it holds side by side, as options: a box
 * of an older map drawn so). Pure.
 */
export type BoxForm = 'note' | 'box' | 'table' | 'comparison'

/**
 * Node `id` shown as `form`, with all it holds. Out of a box whose boxes are
 * drawn side by side (`sideBySide`), an option that is no table is a line
 * again. A table's columns and cells are kept while it is a box. No change
 * for a task or an object. A comparison is an object that reads a table:
 * `compare-edits.compareBox` makes one.
 */
export function showNodeAs(doc: MapDoc, id: string, form: Exclude<BoxForm, 'comparison'>, sideBySide: boolean): MapDoc {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node || (node.role !== 'part' && node.role !== 'item') || node.taskId !== undefined) return doc
  let next = setNodeRole(doc, id, form === 'note' ? 'item' : 'part')
  if (sideBySide) {
    for (const child of next.nodes.filter((n) => n.parentId === id)) {
      if (child.form === undefined && child.columns === undefined) next = setNodeRole(next, child.id, 'item')
    }
  }
  return form === 'note' ? next : setPartForm(next, id, form === 'table' ? 'grid' : 'list')
}
