import type { DataRow, DataSet } from '../../schema-upgrades'

/**
 * v94 — the priorities are Urgent and Important: Focus goes, and what was in
 * Focus is Important.
 *
 * - **Tasks**: a task with `focus: true` gets `important: true`; `focus` is
 *   deleted from every row that has it. No stamp changes.
 * - **Filters**: Focus reads as Important wherever a predicate is stored — a
 *   list's, a layout tab's config (any depth), the `checkinTaskFilter`
 *   setting's JSON — in a Priority condition's `values` and in an
 *   expression's `priority` atoms. What that makes say the same thing twice
 *   is said once (`/focus or /important` is `/important`). A filter for
 *   Important that also said "not Focus" (or for Focus, "not Important")
 *   would keep nothing: its "not" goes, so it keeps the Important tasks.
 * - **History**: a `marker` event's values name Important for Focus; an
 *   event left changing nothing (Focus put on an Important task) goes.
 * - **Settings**: Focus's own theme colours (`color.<theme>.focus`) are
 *   deleted, and its entry in `priorityCues`.
 *
 * A Planner that stored no Unplanned filter stores none still: it reads
 * Important, as it read Focus (`plannerUnplannedFilter`).
 *
 * Follows the transform contract (`schema-upgrades`): pure, idempotent (a row
 * with nothing to change comes back as the same object, a table with
 * nothing to change as the same array), tolerant of missing tables and of
 * malformed rows (left as they are, for validation and the repair).
 */

type Obj = Record<string, unknown>

const isRecord = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

const FOCUS = 'focus'
const IMPORTANT = 'important'

/** `row` without `key`. */
function without(row: Obj, key: string): Obj {
  const out: Obj = {}
  for (const [k, value] of Object.entries(row)) if (k !== key) out[k] = value
  return out
}

/** A task row without `focus`, Important when it was in Focus (the same object without the key). */
function todoOf(row: DataRow): DataRow {
  if (!(FOCUS in row)) return row
  const out = without(row, FOCUS)
  return row.focus === true ? { ...out, important: true } : out
}

// ── Stored predicates ───────────────────────────────────────────────────────

/** A Priority condition as stored: `values` any of which (or, `not`, none of which) the task has. */
type Clause = Obj & { values: unknown[] }
const isClause = (v: unknown): v is Clause => isRecord(v) && Array.isArray(v.values)

/** The first of each of `items` that read the same. */
function unique<T>(items: readonly T[]): T[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = JSON.stringify(item)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** A Priority filter with Important for Focus (the same array when it names no Focus). */
function markersOf(markers: unknown[]): unknown[] {
  if (!markers.some((c) => isClause(c) && c.values.includes(FOCUS))) return markers
  const named = markers.map((c) => (isClause(c) ? { ...c, values: unique(c.values.map((v) => (v === FOCUS ? IMPORTANT : v))) } : c))
  const wantsImportant = named.some((c) => isClause(c) && c.not !== true && c.values.length === 1 && c.values[0] === IMPORTANT)
  if (!wantsImportant) return unique(named)
  return unique(named.flatMap((c) => {
    if (!isClause(c) || c.not !== true || !c.values.includes(IMPORTANT)) return [c]
    const values = c.values.filter((v) => v !== IMPORTANT)
    return values.length > 0 ? [{ ...c, values }] : []
  }))
}

const isImportantAtom = (v: unknown): boolean => isRecord(v) && v.kind === 'priority' && v.value === IMPORTANT

/** An `and`'s item beside an Important one: `not` of Important goes (no item), `not (Important or x)` is `not x`; any other as it is. */
function besideImportant(item: unknown): unknown[] {
  if (!isRecord(item) || item.kind !== 'not') return [item]
  const denied = item.item
  if (isImportantAtom(denied)) return []
  if (!isRecord(denied) || denied.kind !== 'or' || !Array.isArray(denied.items) || !denied.items.some(isImportantAtom)) return [item]
  const rest = (denied.items as unknown[]).filter((v) => !isImportantAtom(v))
  if (rest.length === 0) return []
  return [{ ...item, item: rest.length === 1 ? rest[0] : { ...denied, items: rest } }]
}

/** `value` with Important for Focus in every predicate it holds (the same reference when none names Focus). */
function walk(value: unknown): unknown {
  if (Array.isArray(value)) {
    const next = value.map(walk)
    return next.every((v, i) => v === value[i]) ? value : next
  }
  if (!isRecord(value)) return value
  if (value.kind === 'priority' && value.value === FOCUS) return { ...value, value: IMPORTANT }
  let changed = false
  const out: Obj = {}
  for (const [key, child] of Object.entries(value)) {
    const next = key === 'markers' && Array.isArray(child) ? markersOf(child) : walk(child)
    if (next !== child) changed = true
    out[key] = next
  }
  if (!changed) return value
  if ((value.kind === 'and' || value.kind === 'or') && Array.isArray(out.items)) {
    let items = unique(out.items as unknown[])
    if (value.kind === 'and' && items.some(isImportantAtom)) items = items.flatMap(besideImportant)
    return items.length === 1 ? items[0] : { ...out, items }
  }
  return out
}

/** A stored row with no Focus in its predicates (the same object when it had none). */
const rowOf = (row: DataRow): DataRow => walk(row) as DataRow

// ── History ─────────────────────────────────────────────────────────────────

/** A `marker` event's value with Important for Focus, in the order the log writes them; `null` for none. */
function flagsOf(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const names = value.split(',')
  if (!names.includes(FOCUS)) return value
  return names.includes('urgent') ? `urgent,${IMPORTANT}` : IMPORTANT
}

/** An event with no Focus in it (the same object when it had none); no event when nothing is left changed. */
function eventOf(row: DataRow): DataRow[] {
  if (row.type !== 'marker') return [row]
  const fromValue = flagsOf(row.fromValue)
  const toValue = flagsOf(row.toValue)
  if (fromValue === row.fromValue && toValue === row.toValue) return [row]
  return fromValue === toValue ? [] : [{ ...row, fromValue, toValue }]
}

// ── Settings ────────────────────────────────────────────────────────────────

/** The settings whose value is JSON naming Focus, and what takes it out of the parsed value. */
const JSON_SETTINGS: ReadonlyMap<unknown, (parsed: unknown) => unknown> = new Map<unknown, (parsed: unknown) => unknown>([
  ['checkinTaskFilter', walk],
  ['priorityCues', (cues) => (isRecord(cues) && FOCUS in cues ? without(cues, FOCUS) : cues)],
])

/** A settings row with no Focus in it (the same row when it had none, or its value can't be read); no row for Focus's colours. */
function settingOf(row: DataRow): DataRow[] {
  if (row.key === 'color.dark.focus' || row.key === 'color.light.focus') return []
  const step = JSON_SETTINGS.get(row.key)
  if (!step || typeof row.value !== 'string') return [row]
  let parsed: unknown
  try {
    parsed = JSON.parse(row.value)
  } catch {
    return [row]
  }
  const next = step(parsed)
  return next === parsed ? [row] : [{ ...row, value: JSON.stringify(next) }]
}

// ── The step ────────────────────────────────────────────────────────────────

/** `rows` with `of` applied to each record (the same array when no row changes; a table that isn't a list stays as it is). */
function tableOf(rows: DataRow[] | undefined, of: (row: DataRow) => DataRow[]): DataRow[] | undefined {
  if (!Array.isArray(rows)) return rows
  const next = rows.flatMap((row) => (isRecord(row) ? of(row) : [row]))
  return next.length === rows.length && next.every((row, i) => row === rows[i]) ? rows : next
}

export function upgradeV94(data: DataSet): DataSet {
  const out: DataSet = { ...data }
  let changed = false
  const step = (table: string, of: (row: DataRow) => DataRow[]) => {
    const rows = data[table]
    const next = tableOf(rows, of)
    if (next !== rows && next) {
      out[table] = next
      changed = true
    }
  }
  step('todos', (row) => [todoOf(row)])
  step('listDefinitions', (row) => [rowOf(row)])
  step('layouts', (row) => [rowOf(row)])
  step('todoEvents', eventOf)
  step('settings', settingOf)
  return changed ? out : data
}
