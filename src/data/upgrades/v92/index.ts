import type { DataRow, DataSet } from '../../schema-upgrades'

/**
 * v92 — every calendar stores whether it shows plans. A calendar saved
 * before calendars showed plans has `config.dateTypes` without `plan`; it
 * showed them, so this step writes `plan: true` into it. The layout check
 * then wants `plan` like `due` and `followup`.
 *
 * Only a calendar tab (`kind: 'calendar'`) whose `config.dateTypes` is an
 * object without a `plan` key changes. One whose `plan` is there, of any
 * value, and one without readable date types are the layout repair's.
 * Nothing outside a layout row holds a calendar, so no other table is
 * touched.
 *
 * Follows the transform contract (`schema-upgrades`): pure, idempotent
 * (data where every calendar has `plan` comes back as the same object, an
 * unchanged row, cell or tab as the same one), tolerant of a missing table
 * and of malformed rows, cells and tabs (skipped); dates are carried as
 * they are.
 */

type Obj = Record<string, unknown>

const isRecord = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** `tab` with `plan: true` in its date types when it is a calendar stored without one, else `tab`. */
function withPlan(tab: unknown): unknown {
  if (!isRecord(tab) || tab.kind !== 'calendar' || !isRecord(tab.config)) return tab
  const types = tab.config.dateTypes
  if (!isRecord(types) || 'plan' in types) return tab
  return { ...tab, config: { ...tab.config, dateTypes: { ...types, plan: true } } }
}

/** `cell` with its calendars given `plan` (the same object when none lacks it). */
function cellOf(cell: unknown): unknown {
  if (!isRecord(cell) || !Array.isArray(cell.tabs)) return cell
  const tabs = cell.tabs as unknown[]
  const next = tabs.map(withPlan)
  return next.every((tab, i) => tab === tabs[i]) ? cell : { ...cell, tabs: next }
}

/** `row` with its calendars given `plan` (the same object when none lacks it). */
function layoutOf(row: unknown): unknown {
  if (!isRecord(row) || !Array.isArray(row.cells)) return row
  const cells = row.cells as unknown[]
  const next = cells.map(cellOf)
  return next.every((cell, i) => cell === cells[i]) ? row : { ...row, cells: next }
}

export function upgradeV92(data: DataSet): DataSet {
  const layouts = data.layouts
  if (!Array.isArray(layouts)) return data
  const rows = layouts as unknown[]
  const next = rows.map(layoutOf)
  if (next.every((row, i) => row === rows[i])) return data
  return { ...data, layouts: next as DataRow[] }
}
