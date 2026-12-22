import type { MapGridColumn, MapNode } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { dateCellText, keyOf, type MapDates } from '../../utils/maps/map-dates'
import { readMapDate } from '../../utils/maps/map-date-text'
import { optionIndex, type HideableColumnKey } from '../../utils/maps/map-grid'
import type { RowDates } from '../../utils/row-dates'
import type { MenuEntry } from '../shared/MenuPopover'

/**
 * A table's cell as it is typed in, for whatever draws one (the table, a
 * comparison of its rows): what it opens with, and its one write to the
 * open map. A cell is Start, End or an added column (`HideableColumnKey`)
 * of an item or a heading row.
 */

/** Node `id` of the open map as it is now. */
export function nodeNow(id: string): MapNode | undefined {
  const { maps, openMapId } = useMapsStore.getState()
  return maps.find((m) => m.id === openMapId)?.nodes.find((n) => n.id === id)
}

/** A task item's dates are its task's: read-only on a map. */
export function cellLocked(node: Pick<MapNode, 'taskId'> | undefined, key: HideableColumnKey): boolean {
  return typeof key === 'string' && node?.taskId !== undefined
}

/**
 * Cell `key` of `node` (dated `dates`) as it opens for typing: a date in the
 * user's row-date words; an added column's own text (its formula as typed;
 * empty when it shows its column's result).
 */
export function cellOwnText(node: Pick<MapNode, 'cells'>, key: HideableColumnKey, dates: MapDates | undefined, today: Date, mode: RowDates): string {
  return typeof key === 'string' ? dateCellText(dates, key, today, mode) : node.cells?.[key.columnId] ?? ''
}

/** Writes day `date` (null: none) in date cell `key` of row `id`: one step. */
export function writeCellDate(id: string, key: 'start' | 'end', date: Date | null): void {
  const node = nodeNow(id)
  if (!node) return
  const day = date ? keyOf(date) : null
  useMapsStore.getState().setNodeDates(id, key === 'start' ? day : (node.start ?? null), key === 'end' ? day : (node.end ?? null))
}

/** Writes `text` in cell `key` of row `id` (a date cell: typed as Dates… takes it): one step; false when a date does not read. */
export function writeCell(id: string, key: HideableColumnKey, text: string): boolean {
  const node = nodeNow(id)
  if (!node) return true
  if (typeof key !== 'string') {
    useMapsStore.getState().setCell(id, key.columnId, text)
    return true
  }
  const parsed = readMapDate(text, new Date(), key, node)
  if (parsed.kind === 'invalid') return false
  writeCellDate(id, key, parsed.kind === 'empty' ? null : parsed.date)
  return true
}

/** The list of a cell in a column with options: an entry per option, the cell's own (`held`: its text) checked. */
export function cellOptionEntries(column: Pick<MapGridColumn, 'options'>, held: string, pick: (option: string) => void): MenuEntry[] {
  const at = optionIndex(column, held)
  return (column.options ?? []).map((option, i) => ({
    kind: 'item',
    label: option,
    radio: true,
    checked: i === at,
    onSelect: () => pick(option),
  }))
}

/** Opens the browser's date picker of a date cell being typed in (its calendar button's own hidden input). */
export function openDatePicker(cell: Element | null): void {
  const picker = cell?.querySelector<HTMLInputElement>('input[type="date"]')
  if (!picker) return
  try {
    if (typeof picker.showPicker === 'function') picker.showPicker()
    else picker.focus()
  } catch {
    picker.focus()
  }
}
