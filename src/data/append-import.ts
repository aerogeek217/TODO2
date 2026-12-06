import { db } from './database'
import type { ArchiveLogSince } from './import-pipeline'
import type { ImportData } from './import-validation'
import type {
  TodoItem, TodoEvent, StatusUpdate, Subtask, Person, Tag, Status,
} from '../models'
import { newTodoUid } from '../utils/todo-uid'
import { SETTING_KEYS } from './setting-keys'

/** Per incoming task: `import` (default) or `skip`. Keyed by the incoming `uid`. */
export type AppendChoice = 'skip' | 'import'

export interface AppendImportResult {
  imported: number
  skipped: number
  /** New database ids of the imported tasks, in file order. */
  todoIds: number[]
  /** Names of entities created because no existing one matched. */
  created: { people: string[]; tags: string[]; statuses: string[] }
}

/** Name key for by-name matching: trimmed, case-insensitive. */
export function nameKey(name: string): string {
  return name.trim().toLowerCase()
}

/**
 * The name a created entity is stored under: trimmed — unless that leaves
 * nothing, since an empty name is one no import accepts (every later
 * export, backup and the sync file would then be refused).
 */
function storedName(name: string): string {
  return name.trim() || name
}

function byNameIndex<T extends { id?: number; name: string }>(rows: readonly T[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const r of rows) {
    if (r.id == null) continue
    const k = nameKey(r.name)
    if (!out.has(k)) out.set(k, r.id)
  }
  return out
}

/** A stored stamp as a date; `null` for none or one that doesn't read. */
function stampOf(value: string | undefined): Date | null {
  if (value == null) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * The history log's follow-ups, priority flags, people and tags are
 * exact from `historyLogSince` on — for every task here — and the planned
 * days from `planLogSince` on. Appended tasks were logged only as far back
 * as their file's log reaches (its own stamp; a task archive or an older
 * file says none, and their people and tags arrive as rows, not logged
 * adds): when that is later than ours, ours moves to it (none: to now), so
 * a past day before it reads ≈ rather than exact. Each stamp on its own.
 * Inside the append's transaction.
 */
async function coverAppendedHistory(data: ImportData, archiveSince?: ArchiveLogSince): Promise<void> {
  for (const key of [SETTING_KEYS.historyLogSince, SETTING_KEYS.planLogSince] as const) {
    const ours = stampOf((await db.settings.get(key))?.value)
    if (ours == null) continue
    const envelopeValue = key === SETTING_KEYS.historyLogSince
      ? archiveSince?.historyLogSince
      : archiveSince?.planLogSince
    const theirs = stampOf((data.settings ?? []).find((r) => r.key === key)?.value ?? envelopeValue)
    if (theirs != null && theirs.getTime() <= ours.getTime()) continue
    const now = new Date()
    const since = theirs != null && theirs.getTime() < now.getTime() ? theirs : now
    await db.settings.put({ key, value: since.toISOString() })
  }
}

/**
 * Appends tasks from a validated import (task archive or full export —
 * `prepareImport(…, { purpose: 'append' })`) to the current database.
 * One read-write transaction:
 *
 * - **New ids** for every task (ids are never reused); the incoming `uid` is
 *   kept unless a task in the database already has it, then a fresh one is
 *   minted.
 * - People / tags / statuses are matched to existing rows **by name**
 *   (trimmed, case-insensitive); missing ones are created from the file's
 *   row.
 * - Join rows (`todoPeople` / `todoTags`), the tasks' `todoEvents` history
 *   (status-change event values at the resolved status ids, person / tag
 *   events at the resolved people and tags — one naming neither is left
 *   out), their
 *   `statusUpdates` and their `subtasks` are re-pointed at the new ids.
 * - Tasks whose `choices` entry is `skip` are left out with their rows.
 *
 * - The history log's start (`historyLogSince`) and the plan log's
 *   (`planLogSince`) move to where the file's logs began when that is later
 *   (`coverAppendedHistory`).
 *
 * No backup snapshot and no store refresh — the caller does both.
 */
export async function appendImportTasks(
  data: ImportData,
  choices: ReadonlyMap<string, AppendChoice>,
  archiveSince?: ArchiveLogSince,
): Promise<AppendImportResult> {
  const selected = data.todos.filter((t) => (choices.get(t.uid) ?? 'import') === 'import')
  const skipped = data.todos.length - selected.length
  const created: AppendImportResult['created'] = { people: [], tags: [], statuses: [] }

  const tables = [
    db.todos, db.todoPeople, db.todoTags, db.todoEvents, db.statusUpdates, db.subtasks,
    db.people, db.tags, db.statuses, db.settings,
  ]
  const todoIds = await db.transaction('rw', tables, async () => {
    // --- Entity resolution (by name; create missing) ---
    const peopleByName = byNameIndex(await db.people.toArray())
    const tagsByName = byNameIndex(await db.tags.toArray())
    const existingStatuses = await db.statuses.toArray()
    const statusesByName = byNameIndex(existingStatuses)
    let nextStatusSort = existingStatuses.reduce((m, s) => Math.max(m, s.sortOrder), 0) + 1

    const incomingPeople = new Map(data.people.map((p) => [p.id, p]))
    const incomingTags = new Map((data.tags ?? []).map((t) => [t.id, t]))
    const incomingStatuses = new Map(data.statuses.map((s) => [s.id, s]))

    // incoming id → resolved id (memoized so each entity resolves once)
    const personMap = new Map<number, number>()
    const tagMap = new Map<number, number>()
    const statusMap = new Map<number, number>()

    const resolvePerson = async (incomingId: number): Promise<number | undefined> => {
      const hit = personMap.get(incomingId)
      if (hit != null) return hit
      const row = incomingPeople.get(incomingId)
      if (!row) return undefined
      let id = peopleByName.get(nameKey(row.name))
      if (id == null) {
        const person: Person = { name: storedName(row.name), initials: row.initials }
        if (row.color != null) person.color = row.color
        id = await db.people.add(person) as number
        peopleByName.set(nameKey(row.name), id)
        created.people.push(storedName(row.name))
      }
      personMap.set(incomingId, id)
      return id
    }
    const resolveTag = async (incomingId: number): Promise<number | undefined> => {
      const hit = tagMap.get(incomingId)
      if (hit != null) return hit
      const row = incomingTags.get(incomingId)
      if (!row) return undefined
      let id = tagsByName.get(nameKey(row.name))
      if (id == null) {
        id = await db.tags.add({ name: storedName(row.name), color: row.color } as Tag) as number
        tagsByName.set(nameKey(row.name), id)
        created.tags.push(storedName(row.name))
      }
      tagMap.set(incomingId, id)
      return id
    }
    const resolveStatus = async (incomingId: number | undefined): Promise<number | undefined> => {
      if (incomingId == null) return undefined
      const hit = statusMap.get(incomingId)
      if (hit != null) return hit
      const row = incomingStatuses.get(incomingId)
      if (!row) return undefined
      let id = statusesByName.get(nameKey(row.name))
      if (id == null) {
        const status: Status = { name: storedName(row.name), color: row.color, sortOrder: nextStatusSort++ }
        if (row.icon != null) status.icon = row.icon
        if (row.emoji != null) {
          status.emoji = row.emoji
          if (row.emojiShow === 'color') status.emojiShow = 'color'
        }
        id = await db.statuses.add(status) as number
        statusesByName.set(nameKey(row.name), id)
        created.statuses.push(status.name)
      }
      statusMap.set(incomingId, id)
      return id
    }
    // --- Tasks ---
    let nextSort = (await db.todos.toArray()).reduce((m, t) => Math.max(m, t.sortOrder), 0) + 1
    const todoIdMap = new Map<number, number>() // incoming id → new id
    const newIds: number[] = []
    for (const t of selected) {
      const uidTaken = (await db.todos.where('uid').equals(t.uid).count()) > 0
      const row: TodoItem = {
        uid: uidTaken ? newTodoUid() : t.uid,
        title: t.title,
        isCompleted: t.isCompleted,
        createdAt: t.createdAt,
        modifiedAt: t.modifiedAt,
        sortOrder: nextSort++,
      }
      if (t.notes != null) row.notes = t.notes
      if (t.isCompleted && t.completedAt != null) row.completedAt = t.completedAt
      if (t.dueDate != null) row.dueDate = t.dueDate
      if (t.lastFollowupAt != null) row.lastFollowupAt = t.lastFollowupAt
      if (t.nextFollowupAt != null) row.nextFollowupAt = t.nextFollowupAt
      if (t.doDate != null) row.doDate = t.doDate
      if (t.recurrenceRule != null) row.recurrenceRule = t.recurrenceRule
      if (t.focus === true) row.focus = true
      if (t.urgent === true) row.urgent = true
      if (t.important === true) row.important = true
      const statusId = await resolveStatus(t.statusId)
      if (statusId != null) row.statusId = statusId
      const id = await db.todos.add(row) as number
      if (t.id != null) todoIdMap.set(t.id, id)
      newIds.push(id)
    }

    // --- Joins (deduplicated per resolved pair) ---
    const seen = new Set<string>()
    const once = (key: string) => (seen.has(key) ? false : (seen.add(key), true))
    for (const r of data.todoPeople) {
      const todoId = todoIdMap.get(r.todoId)
      const personId = todoId != null ? await resolvePerson(r.personId) : undefined
      if (todoId == null || personId == null || !once(`p:${todoId}:${personId}`)) continue
      await db.todoPeople.add({ todoId, personId })
    }
    for (const r of data.todoTags ?? []) {
      const todoId = todoIdMap.get(r.todoId)
      const tagId = todoId != null ? await resolveTag(r.tagId) : undefined
      if (todoId == null || tagId == null || !once(`t:${todoId}:${tagId}`)) continue
      await db.todoTags.add({ todoId, tagId })
    }

    // --- History ---
    // Lookup only — a status that only appears in history isn't worth
    // creating; an unresolvable value becomes null ("no status").
    const remapStatusValue = (v: string | number | null): string | number | null => {
      if (typeof v !== 'number') return v
      const resolved = statusMap.get(v)
      if (resolved != null) return resolved
      const row = incomingStatuses.get(v)
      return (row && statusesByName.get(nameKey(row.name))) ?? null
    }
    // A person / tag event's id resolves the same way (lookup only); one
    // that resolves to nothing is left out — an add or remove of nobody
    // says nothing.
    const remapEntityValue = (
      v: string | number | null,
      resolved: ReadonlyMap<number, number>,
      incoming: ReadonlyMap<number | undefined, { name: string }>,
      byName: ReadonlyMap<string, number>,
    ): number | null => {
      if (typeof v !== 'number') return null
      const hit = resolved.get(v)
      if (hit != null) return hit
      const row = incoming.get(v)
      return (row && byName.get(nameKey(row.name))) ?? null
    }
    const events: TodoEvent[] = []
    for (const e of data.todoEvents) {
      const todoId = todoIdMap.get(e.todoId)
      if (todoId == null) continue
      if (e.type === 'person' || e.type === 'tag') {
        const [resolved, incoming, byName] = e.type === 'person'
          ? [personMap, incomingPeople, peopleByName] as const
          : [tagMap, incomingTags, tagsByName] as const
        const id = remapEntityValue(e.toValue ?? e.fromValue, resolved, incoming, byName)
        if (id == null) continue
        const added = e.toValue != null
        events.push({ todoId, type: e.type, fromValue: added ? null : id, toValue: added ? id : null, timestamp: e.timestamp })
        continue
      }
      const isStatus = e.type === 'status'
      events.push({
        todoId,
        type: e.type,
        fromValue: isStatus ? remapStatusValue(e.fromValue) : e.fromValue,
        toValue: isStatus ? remapStatusValue(e.toValue) : e.toValue,
        timestamp: e.timestamp,
        ...(e.undo ? { undo: true as const } : {}),
      })
    }
    if (events.length > 0) await db.todoEvents.bulkAdd(events)

    // --- Status updates ---
    const updates: StatusUpdate[] = []
    for (const u of data.statusUpdates) {
      const todoId = todoIdMap.get(u.todoId)
      if (todoId == null) continue
      const row: StatusUpdate = { todoId, date: u.date, text: u.text, createdAt: u.createdAt }
      if (u.followedUp === true) row.followedUp = true
      updates.push(row)
    }
    if (updates.length > 0) await db.statusUpdates.bulkAdd(updates)

    // --- Subtasks ---
    const subtasks: Subtask[] = []
    for (const s of data.subtasks) {
      const todoId = todoIdMap.get(s.todoId)
      if (todoId == null) continue
      subtasks.push({ todoId, title: s.title, isCompleted: s.isCompleted, sortOrder: s.sortOrder, createdAt: s.createdAt })
    }
    if (subtasks.length > 0) await db.subtasks.bulkAdd(subtasks)

    if (newIds.length > 0) await coverAppendedHistory(data, archiveSince)
    return newIds
  })

  return { imported: todoIds.length, skipped, todoIds, created }
}
