import { decodeMarkerFlags, TODO_EVENT_TYPES, type MarkerFlags, type TodoEvent, type TodoEventType } from '../models'
import { addDays, formatDateNumeric, formatDateWith, startOfDay } from '../utils/date'
import { eventsByTask, withoutUndone } from './stats/task-history'

/**
 * History's rows (the top bar's History popover), read from the stored log
 * (`todoEvents`): one row per write — the events sharing a timestamp —,
 * newest first, each named, and whether it can be undone on its own. Pure:
 * `services/history` reads the log and the stores and writes an Undo.
 *
 * - **Hidden:** an event an Undo wrote and the change it took back
 *   (`task-history.withoutUndone`, the week load's rule; a person or tag
 *   added and removed the same way, which that rule leaves alone), and
 *   `scheduled` events (history only). A row whose tasks are all gone is
 *   skipped.
 * - **Named** by its kind, the first of {@link HISTORY_KIND_ORDER} among its
 *   events, with the task's title, or a count for several tasks.
 * - **Undoable alone** when it made no task, every task in it still exists,
 *   and no later change (an undone one aside) touched any of its fields for
 *   that task (a person or tag: the same one); and what it puts back still
 *   exists (a status, a person, a tag), and a reopened task it would
 *   complete repeats on no rule (completing it would move it to its next
 *   date instead).
 */

/** A row's kind: the type of event it is named by. */
type HistoryKind = Exclude<TodoEventType, 'scheduled'>

/** The order a row's kind is picked by: a completion that also set the status is a completion. */
const HISTORY_KIND_ORDER: readonly HistoryKind[] = [
  'completed', 'reopened', 'created', 'deadline', 'followup', 'followedUp', 'planned', 'status', 'marker', 'person', 'tag',
]

export interface HistoryRow {
  /** The write's timestamp (ISO): the row's key. */
  key: string
  at: Date
  kind: HistoryKind
  name: string
  /** Its tasks, in the order their events came. */
  todoIds: readonly number[]
  events: readonly TodoEvent[]
  undoable: boolean
  /** A completion that also set every task's status to one status: that status (its chip). */
  statusId?: number
}

/** What a row's words and its can-undo rule read from the stores. */
export interface HistoryLookups {
  /** The task's title; `undefined` when it no longer exists. */
  title: (todoId: number) => string | undefined
  /** Whether the task repeats on a rule. */
  recurring: (todoId: number) => boolean
  /** A status's, person's, tag's name; `undefined` when it was deleted. */
  statusName: (id: number) => string | undefined
  personName: (id: number) => string | undefined
  tagName: (id: number) => string | undefined
}

/**
 * The ids of the events an Undo wrote and of the changes they took back,
 * among `taskEvents` (every event of the tasks concerned):
 * `task-history.withoutUndone` per task; and, for a person or tag, an
 * Undo's event with the latest change of that person or tag on the task
 * still standing, when one added and the other removed.
 */
function undoneEventIds(taskEvents: readonly TodoEvent[]): Set<number> {
  const byTask = eventsByTask(taskEvents, new Set(taskEvents.map((e) => e.todoId)), TODO_EVENT_TYPES, new Date())
  const hidden = new Set<number>()
  for (const events of byTask.values()) {
    const kept = withoutUndone(events)
    if (kept === events) continue
    const keptIds = new Set(kept.all.map((e) => e.id))
    for (const e of events.all) if (!keptIds.has(e.id)) hidden.add(e.id)
  }
  const standing = new Map<string, TodoEvent[]>()
  const inOrder = taskEvents.filter((e) => e.type === 'person' || e.type === 'tag').sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
  for (const e of inOrder) {
    const key = `${e.todoId}|${fieldOf(e)}`
    const stack = standing.get(key) ?? []
    standing.set(key, stack)
    const last = stack.at(-1)
    if (e.undo && last && (last.toValue == null) !== (e.toValue == null)) {
      stack.pop()
      if (last.id != null) hidden.add(last.id)
      if (e.id != null) hidden.add(e.id)
    } else stack.push(e)
  }
  return hidden
}

/** What an event changes, for the can-undo rule: the completion state, a person or tag, else its type's field. */
function fieldOf(e: TodoEvent): string {
  if (e.type === 'completed' || e.type === 'reopened') return 'state'
  if (e.type === 'person' || e.type === 'tag') return `${e.type}:${String(e.toValue ?? e.fromValue)}`
  return e.type
}

function isKind(type: TodoEventType): type is HistoryKind {
  return type !== 'scheduled'
}

/**
 * The rows of `page` (a run of the log, newest first, no write split —
 * `todoEventRepository.newestBefore`), with `taskEvents` every event of
 * the tasks in it (for the hidden pairs and the later changes).
 */
export function buildHistoryRows(
  page: readonly TodoEvent[],
  taskEvents: readonly TodoEvent[],
  lookups: HistoryLookups,
): HistoryRow[] {
  const hidden = undoneEventIds(taskEvents)
  const shown = (e: TodoEvent) => isKind(e.type) && !(e.id != null && hidden.has(e.id)) && lookups.title(e.todoId) !== undefined
  const fieldTimes = new Map<string, string[]>()
  for (const e of taskEvents) {
    if (!shown(e)) continue
    const key = `${e.todoId}|${fieldOf(e)}`
    const list = fieldTimes.get(key) ?? []
    list.push(e.timestamp)
    fieldTimes.set(key, list)
  }
  const changedSince = (e: TodoEvent) => (fieldTimes.get(`${e.todoId}|${fieldOf(e)}`) ?? []).some((t) => t > e.timestamp)

  const groups = new Map<string, TodoEvent[]>()
  for (const e of page) {
    if (!shown(e)) continue
    const list = groups.get(e.timestamp) ?? []
    list.push(e)
    groups.set(e.timestamp, list)
  }
  const rows: HistoryRow[] = []
  for (const [key, events] of groups) {
    const at = new Date(key)
    if (Number.isNaN(at.getTime())) continue
    const kind = HISTORY_KIND_ORDER.find((k) => events.some((e) => e.type === k))
    if (!kind) continue
    const todoIds = [...new Set(events.map((e) => e.todoId))]
    const undoable = !events.some((e) => e.type === 'created') && events.every((e) => !changedSince(e) && canPutBack(e, lookups))
    const statusId = kind === 'completed' ? sharedStatus(events, todoIds) : undefined
    rows.push({
      key, at, kind, todoIds, events, undoable,
      name: rowName(kind, events, todoIds, lookups),
      ...(statusId != null ? { statusId } : {}),
    })
  }
  return rows
}

/** Whether what `e`'s undo writes back still exists (see the module comment). */
function canPutBack(e: TodoEvent, lookups: HistoryLookups): boolean {
  if (e.type === 'reopened') return !lookups.recurring(e.todoId)
  if (e.type === 'status') return typeof e.fromValue !== 'number' || lookups.statusName(e.fromValue) !== undefined
  if (e.type === 'person' || e.type === 'tag') {
    const id = e.toValue ?? e.fromValue
    const name = e.type === 'person' ? lookups.personName : lookups.tagName
    return typeof id === 'number' && name(id) !== undefined
  }
  return true
}

/** The status every task of a completion row was set to, when it set one for each. */
function sharedStatus(events: readonly TodoEvent[], todoIds: readonly number[]): number | undefined {
  const set = events.filter((e) => e.type === 'status')
  const first = set[0]?.toValue
  if (typeof first !== 'number' || set.length !== todoIds.length) return undefined
  return set.every((e) => e.toValue === first) ? first : undefined
}

const DATE_LABEL: Partial<Record<HistoryKind, string>> = { deadline: 'Due', followup: 'Follow-up', planned: 'Planned' }

const FLAG_NAMES: readonly [keyof MarkerFlags, string][] = [['urgent', 'Urgent'], ['important', 'Important'], ['focus', 'Focus']]

function dateWords(v: string | number | null): string {
  if (typeof v !== 'string') return 'none'
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? 'none' : formatDateNumeric(d)
}

function statusWords(v: string | number | null, lookups: HistoryLookups): string {
  if (typeof v !== 'number') return 'No status'
  return lookups.statusName(v) ?? 'a deleted status'
}

/** `from → to` when every event has the same two values; `to` alone when only the new value is shared; else nothing. */
function changeWords(events: readonly TodoEvent[], words: (v: string | number | null) => string): string {
  const froms = new Set(events.map((e) => words(e.fromValue)))
  const tos = new Set(events.map((e) => words(e.toValue)))
  const [to] = tos
  if (tos.size !== 1 || to === undefined) return ''
  const [from] = froms
  return froms.size === 1 && from !== undefined ? ` ${from} → ${to}` : ` ${to}`
}

/** A marker event's flags turned on and off: `Focus on`, `Urgent off, Important on`. */
function markerWords(events: readonly TodoEvent[]): string {
  const words = new Set<string>()
  for (const e of events) {
    const from = decodeMarkerFlags(e.fromValue)
    const to = decodeMarkerFlags(e.toValue)
    for (const [flag, name] of FLAG_NAMES) if (from[flag] !== to[flag]) words.add(`${name} ${to[flag] ? 'on' : 'off'}`)
  }
  return [...words].join(', ') || 'Priority'
}

/** People or tags added and removed: `@Ann added`, `#docs removed`, `@Ann added, @Bo removed`. */
function assignmentWords(events: readonly TodoEvent[], sign: string, name: (id: number) => string | undefined, gone: string): string {
  const names = (ids: (string | number | null)[]) => [...new Set(ids)]
    .map((id) => (typeof id === 'number' ? name(id) : undefined))
    .map((n) => (n === undefined ? gone : `${sign}${n}`))
    .join(', ')
  const added = events.filter((e) => e.toValue != null).map((e) => e.toValue)
  const removed = events.filter((e) => e.toValue == null).map((e) => e.fromValue)
  return [added.length > 0 ? `${names(added)} added` : '', removed.length > 0 ? `${names(removed)} removed` : '']
    .filter(Boolean).join(', ')
}

function rowName(kind: HistoryKind, events: readonly TodoEvent[], todoIds: readonly number[], lookups: HistoryLookups): string {
  const only = todoIds.length === 1 && todoIds[0] !== undefined ? lookups.title(todoIds[0]) : undefined
  const subject = only ?? `${todoIds.length} tasks`
  const quoted = only !== undefined ? `“${only}”` : subject
  const own = events.filter((e) => e.type === kind)
  switch (kind) {
    case 'created': return `Added ${quoted}`
    case 'completed': return `Completed ${quoted}`
    case 'reopened': return `Reopened ${quoted}`
    case 'followedUp': return `Followed up · ${subject}`
    case 'deadline':
    case 'followup':
    case 'planned': return `${DATE_LABEL[kind] ?? ''}${changeWords(own, dateWords)} · ${subject}`
    case 'status': return `Status${changeWords(own, (v) => statusWords(v, lookups))} · ${subject}`
    case 'marker': return `${markerWords(own)} · ${subject}`
    case 'person': return `${assignmentWords(own, '@', lookups.personName, 'A deleted person')} · ${subject}`
    case 'tag': return `${assignmentWords(own, '#', lookups.tagName, 'A deleted tag')} · ${subject}`
  }
}

/** One write an Undo of a row makes, through the task store's own writers (`services/history`). */
export type HistoryUndoWrite =
  | { kind: 'completion'; ids: number[]; completed: boolean }
  | { kind: 'date'; field: 'deadline' | 'followup' | 'followedUp'; ids: number[]; date: Date | null }
  | { kind: 'plan'; plans: { id: number; day: Date | null }[] }
  | { kind: 'status'; ids: number[]; statusId: number | undefined }
  | { kind: 'markers'; changes: { todoId: number; urgent?: boolean; important?: boolean; focus?: boolean }[] }
  | { kind: 'assignment'; type: 'person' | 'tag'; ids: number[]; entityId: number; assign: boolean }

function dateOf(v: string | number | null): Date | null {
  if (typeof v !== 'string') return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

/** `events` grouped by `keyOf`, each group's task ids (in order, once each). */
function idsBy<K>(events: readonly TodoEvent[], keyOf: (e: TodoEvent) => K): Map<K, number[]> {
  const out = new Map<K, number[]>()
  for (const e of events) {
    const ids = out.get(keyOf(e)) ?? []
    if (!ids.includes(e.todoId)) ids.push(e.todoId)
    out.set(keyOf(e), ids)
  }
  return out
}

/** What undoing `row` writes: each of its changes back to the value it had before, in the order of its kinds. */
export function historyUndoWrites(row: Pick<HistoryRow, 'events'>): HistoryUndoWrite[] {
  const writes: HistoryUndoWrite[] = []
  for (const kind of HISTORY_KIND_ORDER) {
    const own = row.events.filter((e) => e.type === kind)
    if (own.length === 0) continue
    switch (kind) {
      case 'created': break
      case 'completed':
      case 'reopened':
        writes.push({ kind: 'completion', ids: [...new Set(own.map((e) => e.todoId))], completed: kind === 'reopened' })
        break
      case 'deadline':
      case 'followup':
      case 'followedUp':
        for (const [from, ids] of idsBy(own, (e) => e.fromValue)) writes.push({ kind: 'date', field: kind, ids, date: dateOf(from) })
        break
      case 'planned':
        writes.push({ kind: 'plan', plans: own.map((e) => ({ id: e.todoId, day: dateOf(e.fromValue) })) })
        break
      case 'status':
        for (const [from, ids] of idsBy(own, (e) => e.fromValue)) writes.push({ kind: 'status', ids, statusId: typeof from === 'number' ? from : undefined })
        break
      case 'marker':
        writes.push({
          kind: 'markers',
          changes: own.map((e) => {
            const from = decodeMarkerFlags(e.fromValue)
            const to = decodeMarkerFlags(e.toValue)
            const change: { todoId: number; urgent?: boolean; important?: boolean; focus?: boolean } = { todoId: e.todoId }
            for (const [flag] of FLAG_NAMES) if (from[flag] !== to[flag]) change[flag] = from[flag]
            return change
          }),
        })
        break
      case 'person':
      case 'tag':
        for (const [key, ids] of idsBy(own, (e) => `${String(e.toValue ?? e.fromValue)}|${e.toValue != null ? 'added' : 'removed'}`)) {
          const [id, change] = key.split('|')
          writes.push({ kind: 'assignment', type: kind, ids, entityId: Number(id), assign: change === 'removed' })
        }
        break
    }
  }
  return writes
}

/** A day's label in History: `Today`, `Yesterday`, else the weekday and date (`Thu, Dec 3`; another year's with it). */
export function historyDayLabel(at: Date, now: Date): string {
  const day = startOfDay(at).getTime()
  if (day === startOfDay(now).getTime()) return 'Today'
  if (day === addDays(startOfDay(now), -1).getTime()) return 'Yesterday'
  return formatDateWith(at, at.getFullYear() === now.getFullYear()
    ? { weekday: 'short', month: 'short', day: 'numeric' }
    : { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

/** A row's time: `2:41 PM`. */
export function historyTime(at: Date): string {
  return formatDateWith(at, { hour: 'numeric', minute: '2-digit' })
}
