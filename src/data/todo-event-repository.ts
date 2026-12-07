import { db } from './database'
import type { TodoEvent, TodoEventType } from '../models'

/**
 * Append-only `todoEvents` repository. Events are written in the same
 * transaction as the change they log: a task's fields by `todo-repository`,
 * its people and tags by the assignment writes (`join-helpers`, the person /
 * tag deletes and their undo, `entity-removal`) through
 * `logAssignmentEvents`. The rows are an append-only history that travels
 * with exports and task archives.
 */
export const todoEventRepository = {
  /**
   * Events at or after `from` (one indexed range read on `timestamp`),
   * optionally only of `types`.
   */
  async since(from: Date, types?: readonly TodoEventType[]): Promise<TodoEvent[]> {
    let collection = db.todoEvents.where('timestamp').aboveOrEqual(from.toISOString())
    if (types && types.length > 0) {
      const typeSet = new Set<TodoEventType>(types)
      collection = collection.filter((e) => typeSet.has(e.type))
    }
    return collection.toArray()
  },

  /**
   * The newest events written before `before` (an ISO timestamp; `null`:
   * from the newest), newest first, by the `timestamp` index: at least
   * `limit` of them when the log holds that many, and every event at the
   * timestamp of the last one, so a write's events are never split (History
   * pages through the log with it).
   */
  async newestBefore(before: string | null, limit: number): Promise<TodoEvent[]> {
    const range = before == null ? db.todoEvents.orderBy('timestamp') : db.todoEvents.where('timestamp').below(before)
    const page = await range.reverse().limit(limit).toArray()
    const last = page.at(-1)
    if (!last || page.length < limit) return page
    const rest = await db.todoEvents.where('timestamp').equals(last.timestamp).toArray()
    const seen = new Set(page.map((e) => e.id))
    return [...page, ...rest.filter((e) => !seen.has(e.id))]
  },

  /** Every event of `todoIds` (one indexed read on `todoId`). */
  async forTodos(todoIds: readonly number[]): Promise<TodoEvent[]> {
    if (todoIds.length === 0) return []
    return db.todoEvents.where('todoId').anyOf([...todoIds]).toArray()
  },

  /** The newest event's id; 0 while the log is empty. */
  async newestId(): Promise<number> {
    return (await db.todoEvents.orderBy(':id').last())?.id ?? 0
  },

  /**
   * Marks as an Undo's (`TodoEvent.undo`) every event of `todoIds` written
   * after the event `afterId`: what History's Undo of a row just logged, so
   * each pairs with the change it took back and the two leave the list.
   */
  async markUndo(todoIds: readonly number[], afterId: number): Promise<void> {
    if (todoIds.length === 0) return
    await db.todoEvents.where('todoId').anyOf([...todoIds]).filter((e) => (e.id ?? 0) > afterId).modify({ undo: true })
  },

  /**
   * Each of `todoIds`' latest `completed` event before `before` (one indexed
   * read on `todoId`): for a task a window first sees reopened, when it was
   * done (`trend-events-store`).
   */
  async lastCompletionsBefore(before: Date, todoIds: readonly number[]): Promise<TodoEvent[]> {
    if (todoIds.length === 0) return []
    const iso = before.toISOString()
    const rows = await db.todoEvents.where('todoId').anyOf([...todoIds]).filter((e) => e.type === 'completed' && e.timestamp < iso).toArray()
    const latest = new Map<number, TodoEvent>()
    for (const e of rows) {
      const kept = latest.get(e.todoId)
      if (!kept || e.timestamp > kept.timestamp || (e.timestamp === kept.timestamp && (e.id ?? 0) > (kept.id ?? 0))) latest.set(e.todoId, e)
    }
    return [...latest.values()]
  },

  /**
   * Calls `listener` whenever an event row is added, changed or deleted
   * (Dexie table hooks; it runs inside the writing transaction, so it must
   * not touch the database itself). A table `clear()` does not notify.
   * Returns the unsubscribe function.
   */
  onChange(listener: () => void): () => void {
    const table = db.todoEvents
    const notify = () => { listener() }
    table.hook('creating').subscribe(notify)
    table.hook('updating').subscribe(notify)
    table.hook('deleting').subscribe(notify)
    return () => {
      table.hook('creating').unsubscribe(notify)
      table.hook('updating').unsubscribe(notify)
      table.hook('deleting').unsubscribe(notify)
    }
  },
}

/** Encode a `Date | undefined` into the `fromValue` / `toValue` column shape. */
export function encodeDateValue(d: Date | undefined | null): string | null {
  if (d == null) return null
  if (d instanceof Date && !isNaN(d.getTime())) return d.toISOString()
  if (typeof d === 'string') {
    const t = Date.parse(d)
    return isNaN(t) ? null : new Date(t).toISOString()
  }
  return null
}

/** The event types of a task's assignments. */
export type AssignmentEventType = 'person' | 'tag'

/**
 * One `person` / `tag` event per assignment in `rows` (`id` = the person's /
 * tag's id): an add logs the id as `toValue`, a remove as `fromValue`
 * (`models/todo-event`).
 */
export function assignmentEvents(
  type: AssignmentEventType,
  rows: readonly { todoId: number; id: number }[],
  change: 'add' | 'remove',
  timestamp: string,
): Omit<TodoEvent, 'id'>[] {
  return rows.map(({ todoId, id }) => ({
    todoId,
    type,
    fromValue: change === 'remove' ? id : null,
    toValue: change === 'add' ? id : null,
    timestamp,
  }))
}

/**
 * Logs `rows`' assignment changes now — only for the tasks that exist (an
 * assignment row can outlive its task until the audit). Runs inside the
 * caller's transaction, which must hold `todos` and `todoEvents`.
 */
export async function logAssignmentEvents(
  type: AssignmentEventType,
  rows: readonly { todoId: number; id: number }[],
  change: 'add' | 'remove',
  at: Date = new Date(),
): Promise<void> {
  if (rows.length === 0) return
  const todoIds = [...new Set(rows.map((r) => r.todoId))]
  const present = new Set((await db.todos.bulkGet(todoIds)).flatMap((t) => (t?.id != null ? [t.id] : [])))
  const events = assignmentEvents(type, rows.filter((r) => present.has(r.todoId)), change, at.toISOString())
  if (events.length > 0) await db.todoEvents.bulkAdd(events as TodoEvent[])
}
