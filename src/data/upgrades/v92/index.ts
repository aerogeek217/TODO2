import type { Transaction } from 'dexie'
import type { DataRow, DataSet } from '../../schema-upgrades'

/**
 * v92 does three things. The first two are the transform below, which an
 * import runs too; the third is the browser database's alone
 * (`retagRetiredBackups`).
 *
 * Every calendar stores whether it shows plans. A calendar saved before
 * calendars showed plans has `config.dateTypes` without `plan`; it showed
 * them, so this step writes `plan: true` into it. The layout check then
 * wants `plan` like `due` and `followup`. Only a calendar tab
 * (`kind: 'calendar'`) whose `config.dateTypes` is an object without a
 * `plan` key changes. One whose `plan` is there, of any value, and one
 * without readable date types are the layout repair's.
 *
 * The priority cues hold no glow. The `priorityCues` setting stored each
 * priority's glow beside its semibold switch; a task row has no glow now,
 * so the row is rewritten to each priority's `semibold` alone, as the
 * settings write it. A value that isn't JSON giving each of Focus, Urgent
 * and Important a boolean `semibold` is left as it is: the settings load
 * reads an unreadable value as the defaults.
 *
 * Every backup is of a kind the app makes. The browser's `backups` table
 * still held copies of a file the app once synced to (`sync-file`,
 * `sync-file-original`); each becomes a `manual` backup, the rest of its row
 * as it was, so it is listed, restored and kept as one (the newest ten).
 * The transform registry skips `backups` and no file carries them, so this
 * runs only in the database's `version(92)` upgrade.
 *
 * Follows the transform contract (`schema-upgrades`): pure, idempotent
 * (data where every calendar has `plan` and the cues hold only `semibold`
 * comes back as the same object, an unchanged table, row, cell or tab as
 * the same one), tolerant of a missing table and of malformed rows, cells,
 * tabs and settings (skipped); dates are carried as they are.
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

/** The priorities as v92 found them, in the order the settings write them. */
const CUE_KEYS = ['focus', 'urgent', 'important'] as const

/** The `priorityCues` value as each priority's `semibold` alone; `undefined` when it can't be read as that. */
function cuesWithoutGlow(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  let raw: unknown
  try {
    raw = JSON.parse(value)
  } catch {
    return undefined
  }
  if (!isRecord(raw)) return undefined
  const out: Record<string, { semibold: boolean }> = {}
  for (const key of CUE_KEYS) {
    const cue = raw[key]
    if (!isRecord(cue) || typeof cue.semibold !== 'boolean') return undefined
    out[key] = { semibold: cue.semibold }
  }
  return JSON.stringify(out)
}

/** `row` with the glows dropped when it is the `priorityCues` setting (the same object when nothing changes). */
function settingOf(row: unknown): unknown {
  if (!isRecord(row) || row.key !== 'priorityCues') return row
  const next = cuesWithoutGlow(row.value)
  return next === undefined || next === row.value ? row : { ...row, value: next }
}

/** `rows` with `of` applied to each (the same array when none changes; a table that isn't a list as it is). */
function tableOf(rows: DataRow[] | undefined, of: (row: unknown) => unknown): DataRow[] | undefined {
  if (!Array.isArray(rows)) return rows
  const next = (rows as unknown[]).map(of)
  return next.every((row, i) => row === rows[i]) ? rows : (next as DataRow[])
}

export function upgradeV92(data: DataSet): DataSet {
  const layouts = tableOf(data.layouts, layoutOf)
  const settings = tableOf(data.settings, settingOf)
  if (layouts === data.layouts && settings === data.settings) return data
  const out: DataSet = { ...data }
  if (layouts && layouts !== data.layouts) out.layouts = layouts
  if (settings && settings !== data.settings) out.settings = settings
  return out
}

/** The backup kinds no longer made, re-tagged `manual` by v92. */
const RETIRED_TRIGGERS = ['sync-file', 'sync-file-original']

/** v92 on the browser database: every backup of a retired kind becomes a manual one. Idempotent. */
export async function retagRetiredBackups(tx: Transaction): Promise<void> {
  await tx.table('backups').where('trigger').anyOf(RETIRED_TRIGGERS).modify({ trigger: 'manual' })
}
