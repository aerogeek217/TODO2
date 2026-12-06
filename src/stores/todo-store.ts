import { create } from 'zustand'
import type { NewTodoItem, PersistedTodoItem, TaskPlan, TaskPlanChange, TodoChanges, TodoEvent } from '../models'
import { todoRepository } from '../data'
import { undoable } from './undoable'
import { useUndoStore } from './undo-store'
import { advanceRecurring } from '../utils/recurrence'
import { loadFresh, mutate, optimistic, captureAssignments, bulkUpdateField, bulkUpdateTasks, makeEnsureLoaded, trackWrite, type CapturedAssignments } from './store-helpers'
import { autoNextFollowup, useSettingsStore } from './settings-store'
import { captureDependents, forgetDependents, restoreDependents, type TaskDependents } from './task-dependents'
import { useStatusUpdateStore } from './status-update-store'
import { statusUpdateRepository } from '../data/status-update-repository'
import { useSubtaskStore } from './subtask-store'
import { subtaskRepository } from '../data/subtask-repository'
import { onTasksStamped, registerCompleteTask, registerTaskOpen, statusExists } from './task-hooks'
import { compareSubtasks } from '../utils/subtasks'
import { takeSafetySnapshot } from './safety-snapshot'
import { guardTasks } from './task-undo-guard'
import { usePersonStore } from './person-store'
import { useTagStore } from './tag-store'
import { resolveCompletedAt } from '../utils/completed-at'
import { formatFollowupDate, nextAfterFollowup } from '../utils/followup'
import { fieldsOf, revertChanges, todoChanges, withOrphanedRuleDropped } from '../utils/todo-changes'
import { compareStatusUpdates } from '../utils/status-updates'
import { KEEP_STAMPS, stampAfter, undoStamps, type Stamp, type StampChanges } from '../utils/task-stamps'
import { startOfDay } from '../utils/date'
import { shortTitle } from '../utils/text'

/** A task to create with the people and tags it starts with (`addMany`). */
interface NewTaskWithAssignments {
  todo: Omit<NewTodoItem, 'sortOrder'>
  personIds: readonly number[]
  tagIds: readonly number[]
}

/** One task's Urgent / Important / Focus writes (`setMarkerFlags`): only the flags that change. */
interface MarkerFlagChange {
  todoId: number
  urgent?: boolean
  important?: boolean
  focus?: boolean
}

/** `markFollowedUp`'s options. */
export interface MarkFollowedUpOptions {
  /**
   * The next follow-up to set on every task (`null` = none). Omitted = per
   * task, a next follow-up after today is kept, else the automatic rule
   * (`nextAfterFollowup` over `autoNextFollowup`).
   */
  next?: Date | null
  /**
   * The day the follow-up happened, when not today (a status update dated
   * back): `lastFollowupAt` is it, and the per-task rule counts from it — a
   * next follow-up after it is kept, else it + the Settings interval.
   */
  at?: Date
}

/**
 * Mark followed up's default undo name over `count` tasks, `kept` of them
 * keeping their own (future) next follow-up and the rest getting `next`:
 * `Followed up · next follow-up Tue 10 Nov` · `Followed up · no next
 * follow-up` · `Followed up · next follow-up kept` (every task kept; `…
 * follow-ups kept` for several) · mixed, the rest's words + `· 2 kept`.
 */
export function followedUpName(count: number, kept: number, next: Date | null, now: Date): string {
  if (kept >= count) return `Followed up · next follow-up${count === 1 ? '' : 's'} kept`
  const rest = next ? `next follow-up ${formatFollowupDate(next, now)}` : 'no next follow-up'
  return kept > 0 ? `Followed up · ${rest} · ${kept} kept` : `Followed up · ${rest}`
}

/**
 * `purgeCompleted`'s outcome. `cancelled`: the backup snapshot failed and the
 * user didn't continue without one — nothing was deleted. `noBackup`: deleted
 * without that snapshot (the user chose to continue).
 */
type PurgeOutcome =
  | { status: 'done'; deleted: number; noBackup: boolean }
  | { status: 'cancelled' }

/** A bulk delete of more tasks than this is backed up first. */
const BULK_DELETE_SNAPSHOT_MIN = 5

const NO_ASSIGNMENTS: CapturedAssignments = { personIds: [], tagIds: [] }

/**
 * Tasks taken out (`takeTasks`) with everything that puts them back as they
 * were: each row with its people, tags and events, and their dependent rows.
 */
interface TakenTasks {
  rows: { todo: PersistedTodoItem; personIds: readonly number[]; tagIds: readonly number[]; events: readonly TodoEvent[] }[]
  dependents: TaskDependents
}

/**
 * Runs `fn` as one undo step named `description` — a group, unless one is
 * already open (a check-in reply: its group takes the
 * writes; a second group would wait on it and never start) or an undo /
 * redo is running (nothing is pushed then). `completes`: the step is a
 * completion, whose snackbar offers the tasks' status (`runGroup`).
 */
function asOneStep<T>(description: string, fn: () => Promise<T>, completes = false): Promise<T> {
  const undo = useUndoStore.getState()
  if (undo.groupToken != null || undo.isPerformingUndoRedo) return fn()
  return undo.runGroup(description, fn, completes)
}

/** A status written with a completion (`statusId: undefined` clears it). */
type StatusWrite = Pick<PersistedTodoItem, 'statusId'>

/**
 * The status Settings' Status on completion gives `todo` as it is completed,
 * or `null` for none: No change, a status that no longer exists, or a task
 * that has it already.
 */
function completionStatusWrite(todo: PersistedTodoItem): StatusWrite | null {
  const setting = useSettingsStore.getState().completionStatus
  if (setting == null) return null
  const statusId = setting === 'none' ? undefined : setting
  if (statusId !== undefined && !statusExists(statusId)) return null
  return (todo.statusId ?? undefined) === statusId ? null : { statusId }
}

/** The stored form of a flag: only `true` is kept. */
function flagValue(on: boolean): true | undefined {
  return on ? true : undefined
}

/** Reloads the people / tag assignment caches for every loaded task. */
async function reloadAssignments(todoIds: number[]): Promise<void> {
  await usePersonStore.getState().loadAssignments(todoIds)
  await useTagStore.getState().loadAssignments(todoIds)
}

interface TodoState {
  todos: PersistedTodoItem[]
  /**
   * Monotonic counter bumped on every mutation that changes the id-set
   * (add / remove / bulkRemove / restore / purge). Callers that previously
   * derived cache keys via `todos.map(t => t.id).sort().join(',')` can use
   * `${todos.length}:${todosVersion}` instead — O(1) and stable.
   * Not bumped on pure-field edits (update, toggleComplete,
   * bulkSetStatus/Deadline) because those keep the same
   * ids.
   */
  todosVersion: number
  /** A load has read the rows (a failed load leaves it false, so `ensureAllLoaded` retries). */
  loaded: boolean

  loadAll: () => Promise<void>
  ensureAllLoaded: () => Promise<void>
  /**
   * Creates several tasks, with their people and tags, in one transaction
   * and as one undo step (`description`; `snackbar` shows the undo
   * snackbar). New tasks go last. Returns their ids in input order.
   */
  addMany: (
    items: readonly NewTaskWithAssignments[],
    options: { description: string; snackbar?: boolean },
  ) => Promise<number[]>
  /**
   * Saves an edit to a task: `changes` holds just the fields the caller
   * changed, and only those are written (fields that already hold the value
   * are skipped). One undo step; undo restores only those fields. No change
   * → no write and no undo step. Never rejects: a failed write is rolled
   * back, the snackbar says so, and it resolves `false` (otherwise `true`).
   */
  update: (id: number, changes: TodoChanges) => Promise<boolean>
  toggleComplete: (id: number) => Promise<void>
  remove: (id: number) => Promise<void>
  bulkSetCompleted: (ids: number[], completed: boolean) => Promise<void>
  bulkSetStatus: (ids: number[], statusId: number | undefined) => Promise<void>
  bulkSetDeadline: (ids: number[], date: Date | null) => Promise<void>
  /** Sets (or, with `null`, clears) `nextFollowupAt` on every task in `ids`. */
  bulkSetFollowup: (ids: number[], date: Date | null) => Promise<void>
  /** Sets (or, with `null`, clears) `lastFollowupAt` on every task in `ids`. */
  bulkSetLastFollowup: (ids: number[], date: Date | null) => Promise<void>
  /**
   * Sets the plan state (`TaskPlan`) of every task in `ids` — `setPlans`
   * with the same plan for each.
   */
  setPlan: (ids: number[], plan: TaskPlan, description?: string, snackbar?: boolean) => Promise<boolean>
  /**
   * Sets each task's **plan state** in the Planner: a planned day
   * (`doDate`, its day at local midnight), or — `null` — none. One task
   * write and one undo step for all of them — with the snackbar and its
   * Undo only when `snackbar` says so (the Planner's bulk actions: Reset
   * plan, Clear Delayed plans; a plan that takes a task out of a Planner) —,
   * named `description` (default: `Planned “Title”`, `Cleared the plan of
   * “Title”`, `Changed the plan of 3 tasks`). Planning is not an edit: the
   * write, its undo and its redo leave every task's `modifiedAt` as it is
   * (`KEEP_STAMPS`) — each still logs a `planned` history event — and no due date or
   * follow-up is ever written. Only the tasks whose plan changes are
   * written. **It never rejects**: a write that fails is taken back (only
   * where the task still holds this write's day), the tasks are read back
   * from the database, the user is told (`Couldn't save the plan of
   * “Title”.` / `… of 3 tasks.`), and it resolves `false`; `true` otherwise.
   */
  setPlans: (plans: readonly TaskPlanChange[], description?: string, snackbar?: boolean) => Promise<boolean>
  /** Puts every task in `ids` in focus (`on`) or takes it out. One undo step. */
  bulkSetFocus: (ids: number[], on: boolean) => Promise<void>
  /** Flags every task in `ids` urgent (`on`) or clears the flag. One undo step. */
  bulkSetUrgent: (ids: number[], on: boolean) => Promise<void>
  /** Flags every task in `ids` important (`on`) or clears the flag. One undo step. */
  bulkSetImportant: (ids: number[], on: boolean) => Promise<void>
  /**
   * Writes per-task Urgent / Important / Focus changes (e.g. a Priority drop) as
   * one undo step with the undo snackbar (`description`).
   */
  setMarkerFlags: (changes: readonly MarkerFlagChange[], description: string) => Promise<void>
  /**
   * "Mark followed up" on every task in `ids`: `lastFollowupAt = now` (or the option's `at`), and
   * `nextFollowupAt` = the option's `next` when given (a date, or `null` =
   * none — the follow-up popover's edited field), else per task: one after
   * today is kept (not written), one today / past / none gets the automatic
   * rule (`autoNextFollowup`: today + the Settings interval, or none while
   * that is off) — `nextAfterFollowup`. One undo step with the undo snackbar
   * — named by {@link followedUpName}; undo restores only what was written, redo
   * re-applies the rule from its own now. The timestamps are resolved once
   * and shared by the store and the DB write.
   */
  markFollowedUp: (ids: number[], options?: MarkFollowedUpOptions) => Promise<void>
  /**
   * Deletes `ids` as one undo step (with the snackbar). More than
   * `BULK_DELETE_SNAPSHOT_MIN` tasks are backed up first; if that backup
   * fails and the user cancels, nothing is deleted. `beforeDelete` runs
   * once the delete is going ahead (not on cancel) — e.g. to clear the
   * selection, which a cancel keeps.
   */
  bulkRemove: (ids: number[], opts?: { beforeDelete?: () => void }) => Promise<void>
  /**
   * Deletes the given completed tasks (snapshot first, `takeSafetySnapshot`).
   * Never called without the user's say-so: the launch prompt and Settings
   * cleanup pick the ids (`selectExpiredCompleted`) and ask before calling
   * this. Ids that are no longer completed are skipped.
   */
  purgeCompleted: (ids: number[]) => Promise<PurgeOutcome>
  duplicate: (id: number) => Promise<number | undefined>
}

export const useTodoStore = create<TodoState>((set, get) => {
  const allEnsure = makeEnsureLoaded(() => get().loadAll(), () => get().loaded)

  /**
   * Writes `changes` to one task as an undoable edit (`description`). Only
   * the fields that differ from the task's current row are written — in the
   * store and in the database — so an edit never puts back an older value of
   * a field it didn't change. Undo writes back just those fields.
   * `stamp`: an undo / redo's — the step's stamp put back
   * (`utils/task-stamps`); without it the edit stamps now.
   */
  function patchTodo(id: number, changes: Partial<PersistedTodoItem>, description: string, stamp?: StampChanges): Promise<void> {
    const prev = get().todos.find((t) => t.id === id)
    if (!prev) return Promise.resolve()
    const edit = todoChanges(prev, { ...prev, ...changes })
    if (Object.keys(edit).length === 0) return Promise.resolve()
    // As the repository writes it: a rule left without a due date goes (undo puts it back).
    const effective = withOrphanedRuleDropped({ ...prev, ...edit }, edit)
    const before = fieldsOf(prev, effective)
    const write: Stamp = stamp ?? new Date()
    const modifiedAt = stampAfter(write, id, prev.modifiedAt)
    const step: StampChanges = new Map([[id, { before: prev.modifiedAt, after: modifiedAt }]])
    return optimistic(
      () => set({
        todos: get().todos.map((t) => (t.id === id ? { ...t, ...effective, modifiedAt } : t)),
      }),
      () => todoRepository.update(id, effective, write),
      // Field by field: a field another edit changed meanwhile keeps its value.
      () => set({
        todos: get().todos.map((t) => (t.id === id
          ? {
              ...t,
              ...revertChanges(t, effective, before),
              ...(t.modifiedAt === modifiedAt ? { modifiedAt: prev.modifiedAt } : {}),
            }
          : t)),
      }),
      'Failed to update task',
      {
        description,
        redo: guardTasks([id], () => patchTodo(id, effective, description, step)),
        undo: guardTasks([id], () => patchTodo(id, before, description, undoStamps(step))),
      },
    )
  }

  /**
   * Sets one task's completion to `isCompleted` with `completedAt` (undo /
   * redo of a toggle, `stamp` the step's stamp put back), and `status` with
   * it (the toggle's Status on completion, or what it replaced): no undo
   * entry, nothing written when the task already has that completion and status.
   */
  async function writeCompletion(id: number, isCompleted: boolean, completedAt: Date | undefined, stamp: StampChanges, status: StatusWrite | null): Promise<void> {
    const current = get().todos.find((t) => t.id === id)
    if (!current) return
    const nextAt = resolveCompletedAt(current, { isCompleted, completedAt }, new Date())
    const sameStatus = status == null || (current.statusId ?? undefined) === status.statusId
    if (current.isCompleted === isCompleted && current.completedAt?.getTime() === nextAt?.getTime() && sameStatus) return
    await todoRepository.complete(id, isCompleted, nextAt, stamp, status ?? undefined)
    set({
      todos: get().todos.map((t) => (t.id === id
        ? { ...t, isCompleted, completedAt: nextAt, ...status, modifiedAt: stampAfter(stamp, id, t.modifiedAt) }
        : t)),
    })
  }

  /** `todos` with each task in `stamp` stamped by it (an undo / redo's, as its database write does). */
  function restamped(todos: PersistedTodoItem[], stamp: StampChanges): PersistedTodoItem[] {
    return todos.map((t) => (stamp.has(t.id) ? { ...t, modifiedAt: stampAfter(stamp, t.id, t.modifiedAt) } : t))
  }

  /** Deletes `ids` and their dependent rows, in the database and the stores; resolves the deleted events. */
  async function dropTasks(ids: readonly number[]): Promise<TodoEvent[]> {
    const events = await todoRepository.bulkDelete(ids)
    forgetDependents(ids)
    const idSet = new Set(ids)
    set({ todos: get().todos.filter((t) => !idSet.has(t.id)), todosVersion: get().todosVersion + 1 })
    return events
  }

  /**
   * Deletes `ids` (those that exist) and resolves what puts them back as
   * they are now: each row (the store's copy, the database's for a task not
   * loaded) with its people, tags and events, and their dependent rows
   * (`task-dependents`). Every delete, a delete's redo and a create's undo
   * run through here, so each captures afresh: a change made meanwhile
   * without an undo step of its own (a manual-order move, a data replace)
   * survives the round trip.
   */
  async function takeTasks(ids: readonly number[]): Promise<TakenTasks> {
    const loaded = new Map(get().todos.map((t) => [t.id, t]))
    const missing = ids.filter((id) => !loaded.has(id))
    const stored = new Map((missing.length > 0 ? await todoRepository.getByIds(missing) : []).map((t) => [t.id, t]))
    const todos = [...new Set(ids)].flatMap((id) => {
      const todo = loaded.get(id) ?? stored.get(id)
      return todo ? [{ ...todo }] : []
    })
    const present = todos.map((t) => t.id)
    const dependents = await captureDependents(present)
    const events = await dropTasks(present)
    return {
      rows: todos.map((todo) => ({
        todo,
        ...(dependents.assignments.get(todo.id) ?? NO_ASSIGNMENTS),
        events: events.filter((e) => e.todoId === todo.id),
      })),
      dependents,
    }
  }

  /** Puts tasks taken by `takeTasks` back: rows, people, tags and events in one transaction, then their dependent rows. */
  async function putBackTasks(taken: TakenTasks): Promise<void> {
    if (taken.rows.length === 0) return
    await todoRepository.restoreManyWithAssignments(taken.rows)
    const ids = new Set(taken.rows.map((r) => r.todo.id))
    set({
      todos: [...get().todos.filter((t) => !ids.has(t.id)), ...taken.rows.map((r) => r.todo)],
      todosVersion: get().todosVersion + 1,
    })
    // Refresh assignment caches (they keep the entries the delete left).
    await reloadAssignments(get().todos.map((t) => t.id))
    await restoreDependents(taken.dependents)
  }

  /**
   * The undo step of tasks just created (`ids`): undo takes them out
   * (`takeTasks`), redo puts them back as they were when undone.
   */
  function registerCreated(description: string, ids: readonly number[], snackbar = false): void {
    let taken: TakenTasks | null = null
    undoable(
      description,
      () => trackWrite(async () => { if (taken) await putBackTasks(taken) }),
      guardTasks(ids, () => trackWrite(async () => { taken = await takeTasks(ids) })),
      snackbar,
    )
  }

  /**
   * `write`, and after a failed one the tasks read back from the database —
   * the rollback put back what the store had, this makes sure it matches
   * what is stored. Outside the tracked write: the load waits for writes in
   * flight, `write` included.
   */
  async function reloadOnFailure(write: Promise<void>): Promise<void> {
    try {
      await write
    } catch (e) {
      await get().loadAll().catch(() => {})
      throw e
    }
  }

  /**
   * `bulkSetCompleted`, stamping now — or, given `stamp` (a redo), the
   * step's stamp put back, and `redoStatuses`, the step's Status on
   * completion writes (instead of reading the setting again).
   */
  async function setCompleted(ids: number[], completed: boolean, stamp?: StampChanges, redoStatuses?: ReadonlyMap<number, StatusWrite>): Promise<void> {
    // Split recurring tasks (advance their due date) from normal tasks (toggle completion)
    const allTodos = get().todos.filter((t) => ids.includes(t.id))
    // The next occurrence: its due date advanced and its planned day (the
    // occurrence just done was the one planned) cleared; `prev` puts them back.
    type OccurrenceFields = Pick<PersistedTodoItem, 'dueDate' | 'doDate'>
    type RecurringAdvance = {
      id: number
      prev: OccurrenceFields
      nextChanges: OccurrenceFields
    }
    const recurringAdvances: RecurringAdvance[] = []
    if (completed) {
      for (const t of allTodos) {
        if (t.isCompleted || !t.recurrenceRule) continue
        const advance = advanceRecurring(t)
        if (!advance) continue
        recurringAdvances.push({
          id: t.id,
          prev: { dueDate: t.dueDate, doDate: t.doDate },
          nextChanges: { dueDate: advance.dueDate, doDate: undefined },
        })
      }
    }
    const recurringIds = new Set(recurringAdvances.map((r) => r.id))
    const normalIds = ids.filter((id) => !recurringIds.has(id))

    const recurringMutations = recurringAdvances.map((r) => ({ todoId: r.id, changes: r.nextChanges }))
    const prevStates = get().todos
      .filter((t) => normalIds.includes(t.id))
      .map((t) => ({ id: t.id, wasCompleted: t.isCompleted, prevCompletedAt: t.completedAt, prevRule: t.recurrenceRule, prevStatusId: t.statusId }))
    const normalIdSet = new Set(normalIds)
    // Status on completion for each task this completes, in the same write and step.
    const statusWrites = new Map<number, StatusWrite>()
    if (completed) {
      for (const t of get().todos) {
        if (!normalIdSet.has(t.id) || t.isCompleted) continue
        const status = redoStatuses ? redoStatuses.get(t.id) : completionStatusWrite(t)
        if (status && (t.statusId ?? undefined) !== status.statusId) statusWrites.set(t.id, status)
      }
    }
    // A rule without a due date to advance from: the write drops it
    // (`withOrphanedRuleDropped`, as the repository does), the undo puts it back.
    const ruleDropped = new Set(prevStates
      .filter((s) => s.prevRule != null && 'recurrenceRule' in withOrphanedRuleDropped(get().todos.find((t) => t.id === s.id) ?? {}, {}))
      .map((s) => s.id))
    const recurringNextMap = new Map(recurringAdvances.map((r) => [r.id, r.nextChanges]))
    const recurringPrevMap = new Map(recurringAdvances.map((r) => [r.id, r]))

    // One completedAt per task, shared by the optimistic state and the DB write.
    const now = new Date()
    const stampBy: Stamp = stamp ?? now
    // Each task's stamp after the write, and the step's stamps (its undo puts back each `before`).
    const stampOf = new Map(allTodos.map((t) => [t.id, stampAfter(stampBy, t.id, t.modifiedAt)]))
    const step: StampChanges = new Map(allTodos.map((t) => [t.id, { before: t.modifiedAt, after: stampOf.get(t.id) ?? now }]))
    const completedAtById = new Map(
      allTodos
        .filter((t) => normalIdSet.has(t.id))
        .map((t) => [t.id, resolveCompletedAt(t, { isCompleted: completed }, now)]),
    )

    const label = completed ? 'Complete' : 'Uncomplete'
    const description = `${label} ${ids.length} tasks`
    const write = () => reloadOnFailure(optimistic(
      () => {
        set({
          todos: get().todos.map((t) => {
            const next = recurringNextMap.get(t.id)
            if (next) return { ...t, ...next, modifiedAt: stampOf.get(t.id) ?? t.modifiedAt }
            if (normalIdSet.has(t.id)) {
              return {
                ...t,
                isCompleted: completed,
                completedAt: completedAtById.get(t.id),
                ...statusWrites.get(t.id),
                ...(ruleDropped.has(t.id) ? { recurrenceRule: undefined } : {}),
                modifiedAt: stampOf.get(t.id) ?? t.modifiedAt,
              }
            }
            return t
          }),
        })
      },
      // One transaction: every task changes, or none does.
      () => todoRepository.bulkUpdate([
        ...recurringMutations,
        ...normalIds.map((id) => ({ todoId: id, changes: { isCompleted: completed, completedAt: completedAtById.get(id), ...statusWrites.get(id) } })),
      ], stampBy),
      () => {
        const prevCompletedMap = new Map(prevStates.map(s => [s.id, s]))
        const prevModified = new Map(allTodos.map((t) => [t.id, t.modifiedAt]))
        const keepStamp = (t: PersistedTodoItem) =>
          t.modifiedAt === stampOf.get(t.id) ? { modifiedAt: prevModified.get(t.id) ?? t.modifiedAt } : {}
        set({
          todos: get().todos.map((t) => {
            const r = recurringPrevMap.get(t.id)
            if (r) return { ...t, ...r.prev, ...keepStamp(t) }
            const prevState = prevCompletedMap.get(t.id)
            if (prevState) {
              const rule = ruleDropped.has(t.id) && t.recurrenceRule == null ? { recurrenceRule: prevState.prevRule } : {}
              const status = statusWrites.has(t.id) ? { statusId: prevState.prevStatusId } : {}
              return { ...t, isCompleted: prevState.wasCompleted, completedAt: prevState.prevCompletedAt, ...rule, ...status, ...keepStamp(t) }
            }
            return t
          }),
        })
      },
      `Failed to ${label.toLowerCase()} tasks`,
      {
        description,
        redo: guardTasks(ids, (present) => setCompleted(present, completed, step, statusWrites)),
        undo: guardTasks(ids, async () => {
          // One transaction for every write of the undo, in the store and
          // the DB: the recurring advances go back (the due date and the plan
          // state), and the completions (re-completing restores the original
          // completion time, resolved once per task); every task written
          // gets its earlier stamp back.
          const undoNow = new Date()
          const back = undoStamps(step)
          const reverts = prevStates.map(s => {
            const current = get().todos.find(t => t.id === s.id)
            const changes: Partial<PersistedTodoItem> = {}
            if (s.wasCompleted !== completed) {
              const next = { isCompleted: s.wasCompleted, completedAt: s.prevCompletedAt }
              changes.isCompleted = s.wasCompleted
              changes.completedAt = resolveCompletedAt(current, next, undoNow)
            }
            if (ruleDropped.has(s.id)) changes.recurrenceRule = s.prevRule
            // The status Status on completion replaced.
            if (statusWrites.has(s.id)) changes.statusId = s.prevStatusId
            return { id: s.id, changes }
          })
          if (recurringAdvances.length === 0 && reverts.length === 0) return
          await todoRepository.bulkUpdate([
            ...recurringAdvances.map(r => ({ todoId: r.id, changes: r.prev })),
            ...reverts.map(r => ({ todoId: r.id, changes: r.changes })),
          ], back)
          const revertMap = new Map(reverts.map(r => [r.id, r.changes]))
          set({
            todos: restamped(get().todos.map((t) => {
              const r = recurringPrevMap.get(t.id)
              if (r) return { ...t, ...r.prev }
              const c = revertMap.get(t.id)
              return c ? { ...t, ...c } : t
            }), back),
          })
        }),
        showSnackbar: true,
        // The tasks this completed (not those moved to their next date): the snackbar offers their status.
        ...(completed ? { completed: prevStates.filter((s) => !s.wasCompleted).map((s) => s.id) } : {}),
      },
    ))
    // The recurring tasks' checklists with done lines start over, in the same undo step.
    const byTodo = useSubtaskStore.getState().byTodo
    const resets = recurringAdvances.map((r) => r.id).filter((id) => (byTodo.get(id) ?? []).some((s) => s.isCompleted))
    if (resets.length === 0) return write()
    return asOneStep(description, async () => {
      await write()
      for (const id of resets) await useSubtaskStore.getState().resetDone(id)
    }, completed)
  }

  /**
   * `setMarkerFlags`, stamping now — or, given `stamp` (a redo), the step's
   * stamp put back.
   */
  function writeMarkerFlags(changes: readonly MarkerFlagChange[], description: string, stamp?: StampChanges): Promise<void> {
    const byId = new Map(changes.map((c) => [c.todoId, c]))
    const targets = get().todos.filter((t) => byId.has(t.id))
    if (targets.length === 0) return Promise.resolve()
    const prev = new Map(targets.map((t) => [t.id, { urgent: t.urgent, important: t.important, focus: t.focus, modifiedAt: t.modifiedAt }]))
    const patch = (c: MarkerFlagChange): Partial<PersistedTodoItem> => ({
      ...(c.urgent !== undefined ? { urgent: flagValue(c.urgent) } : {}),
      ...(c.important !== undefined ? { important: flagValue(c.important) } : {}),
      ...(c.focus !== undefined ? { focus: flagValue(c.focus) } : {}),
    })
    const FLAGS = ['urgent', 'important', 'focus'] as const
    /** The flags change `c` writes, at the values the task had before it. */
    const before = (c: MarkerFlagChange, p: Pick<PersistedTodoItem, 'urgent' | 'important' | 'focus'>): Partial<PersistedTodoItem> =>
      Object.fromEntries(FLAGS.filter((k) => c[k] !== undefined).map((k) => [k, p[k]]))
    const write: Stamp = stamp ?? new Date()
    const stampOf = new Map(targets.map((t) => [t.id, stampAfter(write, t.id, t.modifiedAt)]))
    const step: StampChanges = new Map(targets.map((t) => [t.id, { before: t.modifiedAt, after: stampOf.get(t.id) ?? t.modifiedAt }]))
    return optimistic(
      () => {
        set({
          todos: get().todos.map((t) => {
            const c = byId.get(t.id)
            return c ? { ...t, ...patch(c), modifiedAt: stampOf.get(t.id) ?? t.modifiedAt } : t
          }),
        })
      },
      () => todoRepository.bulkUpdate(targets.flatMap((t) => {
        const c = byId.get(t.id)
        return c ? [{ todoId: t.id, changes: patch(c) }] : []
      }), write),
      // Only the flags this write set, and only where they still hold its
      // value (an edit that landed meanwhile stays); the stamp only where no
      // later write stamped the task.
      () => set({
        todos: get().todos.map((t) => {
          const c = byId.get(t.id)
          const p = prev.get(t.id)
          if (!c || !p) return t
          const own = patch(c)
          const back = Object.fromEntries(FLAGS.filter((k) => k in own && t[k] === own[k]).map((k) => [k, p[k]]))
          return { ...t, ...back, ...(t.modifiedAt === stampOf.get(t.id) ? { modifiedAt: p.modifiedAt } : {}) }
        }),
      }),
      'Failed to update the priority flags',
      {
        description,
        redo: guardTasks(byId.keys(), () => writeMarkerFlags(changes, description, step)),
        // The flags this step changed back, with the earlier modifiedAt, in the database and the store.
        undo: guardTasks(byId.keys(), async () => {
          const back = undoStamps(step)
          const reverts = targets.flatMap((t) => {
            const c = byId.get(t.id)
            const p = prev.get(t.id)
            return c && p ? [{ todoId: t.id, changes: before(c, p) }] : []
          })
          await todoRepository.bulkUpdate(reverts, back)
          const byTodo = new Map(reverts.map((r) => [r.todoId, r.changes]))
          set({ todos: restamped(get().todos.map((t) => { const r = byTodo.get(t.id); return r ? { ...t, ...r } : t }), back) })
        }),
        showSnackbar: true,
      },
    )
  }

  /**
   * `markFollowedUp`, stamping now — or, given `stamp` (a redo), the step's
   * stamp put back.
   */
  function followUp(ids: number[], options: MarkFollowedUpOptions, stamp?: StampChanges): Promise<void> {
    const targets = get().todos.filter((t) => ids.includes(t.id))
    if (targets.length === 0) return Promise.resolve()
    const now = new Date()
    const at = options.at ?? now
    // What every task not kept gets: the given date, else the automatic rule.
    const given = options.next !== undefined
    const next = given ? (options.next ?? null) : autoNextFollowup(at)
    // Per task: a next follow-up after today is kept unless a date was given
    // (`nextAfterFollowup`); a kept one isn't written, so an edit of it that
    // lands meanwhile — or after, before an undo — stays.
    const kept = new Set(given ? [] : targets
      .filter((t) => t.nextFollowupAt && nextAfterFollowup(t.nextFollowupAt, at, next) === t.nextFollowupAt)
      .map((t) => t.id))
    const changesFor = (id: number): Partial<PersistedTodoItem> => (kept.has(id)
      ? { lastFollowupAt: at }
      : { lastFollowupAt: at, nextFollowupAt: next ?? undefined })
    const prev = new Map(targets.map((t) => [t.id, {
      lastFollowupAt: t.lastFollowupAt,
      nextFollowupAt: t.nextFollowupAt,
      modifiedAt: t.modifiedAt,
    }]))
    const targetIds = targets.map((t) => t.id)
    const write: Stamp = stamp ?? now
    const stampOf = new Map(targets.map((t) => [t.id, stampAfter(write, t.id, t.modifiedAt)]))
    const step: StampChanges = new Map(targets.map((t) => [t.id, { before: t.modifiedAt, after: stampOf.get(t.id) ?? now }]))
    const name = followedUpName(targets.length, kept.size, next, now)
    return optimistic(
      () => set({
        todos: get().todos.map((t) => (prev.has(t.id) ? { ...t, ...changesFor(t.id), modifiedAt: stampOf.get(t.id) ?? t.modifiedAt } : t)),
      }),
      () => todoRepository.bulkUpdate(targetIds.map((todoId) => ({ todoId, changes: changesFor(todoId) })), write),
      // Each follow-up date back where it still holds what this write set (an
      // edit of it that landed meanwhile stays; a kept one was never set); the
      // modifiedAt only where no later write stamped it.
      () => set({
        todos: get().todos.map((t) => {
          const p = prev.get(t.id)
          if (!p) return t
          return {
            ...t,
            ...(t.lastFollowupAt?.getTime() === at.getTime() ? { lastFollowupAt: p.lastFollowupAt } : {}),
            ...(!kept.has(t.id) && t.nextFollowupAt?.getTime() === next?.getTime() ? { nextFollowupAt: p.nextFollowupAt } : {}),
            ...(t.modifiedAt === stampOf.get(t.id) ? { modifiedAt: p.modifiedAt } : {}),
          }
        }),
      }),
      'Failed to mark tasks followed up',
      {
        description: name,
        // The same next follow-up when it was given; else the rule again, per
        // task, from the redo's now — with the step's stamp put back.
        redo: guardTasks(targetIds, (present) => followUp(present, options, step)),
        undo: guardTasks(targetIds, async () => {
          const back = undoStamps(step)
          const restored = (todoId: number): Partial<PersistedTodoItem> => {
            const p = prev.get(todoId)
            return kept.has(todoId)
              ? { lastFollowupAt: p?.lastFollowupAt }
              : { lastFollowupAt: p?.lastFollowupAt, nextFollowupAt: p?.nextFollowupAt }
          }
          await todoRepository.bulkUpdate(targetIds.map((todoId) => ({ todoId, changes: restored(todoId) })), back)
          set({
            todos: restamped(get().todos.map((t) => (prev.has(t.id) ? { ...t, ...restored(t.id) } : t)), back),
          })
        }),
        showSnackbar: true,
      },
    )
  }

  return {
  todos: [],
  todosVersion: 0,
  loaded: false,

  async loadAll() {
    const todos = await loadFresh(() => todoRepository.getAll(), 'tasks')
    if (todos) set({ todos, todosVersion: get().todosVersion + 1, loaded: true })
  },
  ensureAllLoaded: allEnsure,

  async addMany(items, { description, snackbar = false }) {
    if (items.length === 0) return []
    return mutate(async () => {
      // The one step that can fail: once its transaction has committed the
      // tasks exist, so nothing after it may turn this into a reported
      // failure (a create surface stays open on failure, and a retry would
      // add the tasks twice). The rows come back from the insert itself.
      const created = await todoRepository.insertManyWithAssignments(items)
      const ids = created.map((t) => t.id)
      const show = () => {
        const present = new Set(get().todos.map((t) => t.id))
        set({
          todos: [...get().todos, ...created.filter((t) => !present.has(t.id))],
          todosVersion: get().todosVersion + 1,
        })
      }
      show()
      // Best effort: a failed cache reload leaves rows without their chips
      // until the next load, never an "add failed" for tasks that exist.
      await reloadAssignments(get().todos.map((t) => t.id)).catch((e: unknown) => {
        console.warn('[todo-store] reloading assignments after adding tasks failed', e)
      })
      registerCreated(description, ids, snackbar)
      return ids
    }, 'Failed to add tasks')
  },

  async update(id: number, changes: TodoChanges) {
    const prev = get().todos.find((t) => t.id === id)
    if (!prev) return true
    // Resolve completedAt once and hand the same value to the repository, so
    // the store and the DB never hold two independently minted timestamps.
    const patch = changes.isCompleted === undefined ? changes : {
      ...changes,
      completedAt: resolveCompletedAt(prev, { isCompleted: changes.isCompleted, completedAt: changes.completedAt }, new Date()),
    }
    try {
      await patchTodo(id, patch, `Edit "${changes.title ?? prev.title}"`)
      return true
    } catch {
      // Rolled back and logged by `patchTodo`; most callers fire and forget.
      useUndoStore.getState().notify(`Couldn't save your change to "${prev.title}".`)
      return false
    }
  },

  async toggleComplete(id: number) {
    const todo = get().todos.find((t) => t.id === id)
    if (!todo) return

    // Recurring task: advance its due date instead of completing — the next
    // occurrence isn't planned, so its planned day goes — and the checklist starts over (one undo step with
    // the advance).
    if (!todo.isCompleted && todo.recurrenceRule) {
      const advance = advanceRecurring(todo)
      if (advance) {
        const description = `Advance recurring "${todo.title}"`
        const nextChanges = { dueDate: advance.dueDate, doDate: undefined }
        const prevChanges = { dueDate: todo.dueDate, doDate: todo.doDate }
        // An undo / redo: the due date and the planned day, and the step's stamp put back.
        const write = async (changes: Pick<PersistedTodoItem, 'dueDate' | 'doDate'>, stamp: StampChanges) => {
          await todoRepository.bulkUpdate([{ todoId: id, changes }], stamp)
          set({ todos: restamped(get().todos.map((t) => (t.id === id ? { ...t, ...changes } : t)), stamp) })
        }
        const now = new Date()
        const step: StampChanges = new Map([[id, { before: todo.modifiedAt, after: now }]])
        // A checklist with done lines starts over, in the same step; without one the advance is the step.
        const resets = (useSubtaskStore.getState().byTodo.get(id) ?? []).some((s) => s.isCompleted)
        const run = async () => {
          await optimistic(
            () => set({
              todos: get().todos.map((t) =>
                t.id === id ? { ...t, ...nextChanges, modifiedAt: now } : t
              ),
            }),
            () => todoRepository.bulkUpdate([{ todoId: id, changes: nextChanges }], now),
            () => set({
              todos: get().todos.map((t) =>
                t.id === id ? { ...t, ...prevChanges, ...(t.modifiedAt === now ? { modifiedAt: todo.modifiedAt } : {}) } : t
              ),
            }),
            'Failed to advance recurring task',
            {
              description,
              redo: guardTasks([id], () => write(nextChanges, step)),
              undo: guardTasks([id], () => write(prevChanges, undoStamps(step))),
              showSnackbar: true,
            },
          )
          if (resets) await useSubtaskStore.getState().resetDone(id)
        }
        return resets ? asOneStep(description, run) : run()
      }
    }

    const completed = !todo.isCompleted
    const label = completed ? 'Complete' : 'Uncomplete'
    // One completion timestamp, shared by the optimistic state and the DB write.
    const now = new Date()
    const completedAt = resolveCompletedAt(todo, { isCompleted: completed }, now)
    const step: StampChanges = new Map([[id, { before: todo.modifiedAt, after: now }]])
    // Status on completion, in the same write and step; the status it replaces goes back with the undo.
    const status = completed ? completionStatusWrite(todo) : null
    const statusBefore: StatusWrite | null = status ? { statusId: todo.statusId } : null
    return optimistic(
      () => set({
        todos: get().todos.map((t) =>
          t.id === id ? { ...t, isCompleted: completed, completedAt, ...status, modifiedAt: now } : t
        ),
      }),
      () => todoRepository.complete(id, completed, completedAt, now, status ?? undefined),
      () => set({
        todos: get().todos.map((t) =>
          t.id === id
            ? { ...t, isCompleted: !completed, completedAt: todo.completedAt, ...statusBefore, ...(t.modifiedAt === now ? { modifiedAt: todo.modifiedAt } : {}) }
            : t
        ),
      }),
      'Failed to toggle task completion',
      {
        description: `${label} "${todo.title}"`,
        // Both write the completion this toggle went from / to — never a
        // second toggle from whatever the task is by then (which would
        // advance a recurring task, or re-complete with a fresh time).
        redo: guardTasks([id], () => writeCompletion(id, completed, completedAt, step, status)),
        undo: guardTasks([id], () => writeCompletion(id, todo.isCompleted, todo.completedAt, undoStamps(step), statusBefore)),
        // Every completion offers its undo (the row may fold out of
        // its list) and the task's status; reopening a task stays quiet.
        showSnackbar: completed,
        ...(completed ? { completed: [id] } : {}),
      },
    )
  },

  async remove(id: number) {
    return mutate(async () => {
      const todo = get().todos.find((t) => t.id === id)
      if (!todo) return
      let taken = await takeTasks([id])
      undoable(
        `Delete "${todo.title}"`,
        // A redo captures afresh: what changed after the undo goes back with it.
        guardTasks([id], () => trackWrite(async () => { taken = await takeTasks([id]) })),
        () => trackWrite(() => putBackTasks(taken)),
        true,
      )
    }, 'Failed to delete task')
  },

  bulkSetCompleted(ids: number[], completed: boolean) {
    return setCompleted(ids, completed)
  },

  async bulkSetStatus(ids: number[], statusId: number | undefined) {
    await bulkUpdateField(ids, 'statusId', statusId, `Set status on ${ids.length} tasks`, get, set)
  },

  async bulkSetDeadline(ids: number[], date: Date | null) {
    await bulkUpdateField(ids, 'dueDate', date ?? undefined, `Set due date on ${ids.length} tasks`, get, set)
  },

  async bulkSetFollowup(ids: number[], date: Date | null) {
    const label = date ? `Set follow-up on ${ids.length} tasks` : `Clear follow-up on ${ids.length} tasks`
    await bulkUpdateField(ids, 'nextFollowupAt', date ?? undefined, label, get, set)
  },

  async bulkSetLastFollowup(ids: number[], date: Date | null) {
    const label = date ? `Set last follow-up on ${ids.length} tasks` : `Clear last follow-up on ${ids.length} tasks`
    await bulkUpdateField(ids, 'lastFollowupAt', date ?? undefined, label, get, set)
  },

  setPlan(ids: number[], plan: TaskPlan, description?: string, snackbar?: boolean) {
    return get().setPlans(ids.map((id) => ({ id, plan })), description, snackbar)
  },

  async setPlans(plans: readonly TaskPlanChange[], description?: string, snackbar = false) {
    if (plans.length === 0) return true
    const fields = (plan: TaskPlan): Pick<PersistedTodoItem, 'doDate'> => ({ doDate: plan ? startOfDay(plan.day) : undefined })
    const changes = new Map(plans.map((p) => [p.id, fields(p.plan)]))
    let label = description
    if (!label) {
      const first = plans[0]
      const only = plans.length === 1 && first ? get().todos.find((t) => t.id === first.id) : undefined
      if (only && first) {
        const title = `“${shortTitle(only.title)}”`
        label = first.plan ? `Planned ${title}` : `Cleared the plan of ${title}`
      } else {
        label = `Changed the plan of ${plans.length} tasks`
      }
    }
    try {
      await reloadOnFailure(bulkUpdateTasks(changes, label, get, set, { stamp: KEEP_STAMPS, showSnackbar: snackbar }))
      return true
    } catch {
      // Rolled back and logged by `bulkUpdateTasks`, and the tasks read back; most callers fire and forget.
      const only = plans.length === 1 ? get().todos.find((t) => t.id === plans[0]?.id) : undefined
      useUndoStore.getState().notify(`Couldn't save the plan of ${only ? `“${shortTitle(only.title)}”` : `${plans.length} tasks`}.`)
      return false
    }
  },

  async bulkSetFocus(ids: number[], on: boolean) {
    if (ids.length === 0) return
    const what = ids.length === 1 ? 'task' : `${ids.length} tasks`
    const label = on ? `Add ${what} to Focus` : `Remove ${what} from Focus`
    await bulkUpdateField(ids, 'focus', on ? true : undefined, label, get, set)
  },

  async bulkSetUrgent(ids: number[], on: boolean) {
    if (ids.length === 0) return
    const what = ids.length === 1 ? 'task' : `${ids.length} tasks`
    const label = on ? `Flag ${what} urgent` : `Clear urgent on ${what}`
    await bulkUpdateField(ids, 'urgent', on ? true : undefined, label, get, set)
  },

  async bulkSetImportant(ids: number[], on: boolean) {
    if (ids.length === 0) return
    const what = ids.length === 1 ? 'task' : `${ids.length} tasks`
    const label = on ? `Flag ${what} important` : `Clear important on ${what}`
    await bulkUpdateField(ids, 'important', on ? true : undefined, label, get, set)
  },

  setMarkerFlags(changes, description) {
    return writeMarkerFlags(changes, description)
  },

  markFollowedUp(ids: number[], options: MarkFollowedUpOptions = {}) {
    return followUp(ids, options)
  },

  async bulkRemove(ids: number[], opts?: { beforeDelete?: () => void }) {
    // Backup gate outside the tracked write: it may wait on the user. A redo
    // skips it — the first run already backed up this data — so a redo
    // always does what the undo stack expects.
    let noBackup = false
    if (ids.length > BULK_DELETE_SNAPSHOT_MIN && !useUndoStore.getState().isPerformingUndoRedo) {
      const snapshot = await takeSafetySnapshot(`deleting ${ids.length} tasks`)
      if (snapshot === 'cancelled') return
      noBackup = snapshot === 'without-backup'
    }
    opts?.beforeDelete?.()
    return mutate(async () => {
      let taken = await takeTasks(ids)
      undoable(
        noBackup ? `Delete ${ids.length} tasks — no backup was taken` : `Delete ${ids.length} tasks`,
        // A redo captures afresh (and skips the backup gate: the first run took it).
        guardTasks(ids, () => trackWrite(async () => { taken = await takeTasks(ids) })),
        () => trackWrite(() => putBackTasks(taken)),
        true,
      )
    }, 'Failed to delete tasks')
  },

  async duplicate(id: number) {
    return mutate(async () => {
      const todo = get().todos.find((t) => t.id === id)
      if (!todo) return undefined
      const now = new Date()
      const assignments = await captureAssignments(id)
      // The copy, its people and its tags in one transaction.
      const [newTodo] = await todoRepository.insertManyWithAssignments([{
        todo: {
          title: todo.title,
          isCompleted: false,
          createdAt: now,
          modifiedAt: now,
          dueDate: todo.dueDate,
          nextFollowupAt: todo.nextFollowupAt,
          notes: todo.notes,
          statusId: todo.statusId,
          recurrenceRule: todo.recurrenceRule,
          ...(todo.urgent === true ? { urgent: true } : {}),
          ...(todo.important === true ? { important: true } : {}),
        },
        personIds: assignments.personIds,
        tagIds: assignments.tagIds,
      }])
      if (!newTodo) throw new Error('The copy was not stored')
      set({ todos: [...get().todos, newTodo], todosVersion: get().todosVersion + 1 })
      // The copy's status updates: the task's, same days and texts, written
      // now (oldest first, so they keep their order). Best effort: the copy
      // exists; a failed write only leaves it without them.
      await statusUpdateRepository.getByTodos([id])
        .then((updates) => useStatusUpdateStore.getState().addRows(
          [...updates].sort(compareStatusUpdates).reverse()
            .map((u) => ({ todoId: newTodo.id, date: u.date, text: u.text, createdAt: now })),
        ))
        .catch((e: unknown) => {
          console.warn('[todo-store] copying the status updates of a duplicated task failed', e)
        })
      // The copy's checklist: the task's subtasks in order, all unchecked.
      await subtaskRepository.getByTodos([id])
        .then((subtasks) => useSubtaskStore.getState().addRows(
          [...subtasks].sort(compareSubtasks)
            .map((s, i) => ({ todoId: newTodo.id, title: s.title, isCompleted: false, sortOrder: i, createdAt: now })),
        ))
        .catch((e: unknown) => {
          console.warn('[todo-store] copying the subtasks of a duplicated task failed', e)
        })
      // Best effort: the copy exists; a failed cache reload only leaves its
      // chips missing until the next load.
      if (assignments.personIds.length > 0 || assignments.tagIds.length > 0) {
        await reloadAssignments(get().todos.map((t) => t.id)).catch((e: unknown) => {
          console.warn('[todo-store] reloading assignments after duplicating a task failed', e)
        })
      }
      registerCreated(`Duplicate "${todo.title}"`, [newTodo.id])
      return newTodo.id
    }, 'Failed to duplicate task')
  },

  async purgeCompleted(ids: number[]): Promise<PurgeOutcome> {
    // Only rows that are still completed — the caller's list came from a
    // prompt the user answered, and a task reopened meanwhile must survive.
    // Checked against the database, not `todos` (which may not be loaded yet).
    const stillCompleted = async () =>
      (await todoRepository.getByIds(ids)).filter((t) => t.isCompleted).map((t) => t.id)
    const candidates = await stillCompleted()
    if (candidates.length === 0) return { status: 'done', deleted: 0, noBackup: false }
    // Backup gate outside the tracked write: it may wait on the user.
    const snapshot = await takeSafetySnapshot(
      `deleting ${candidates.length} completed task${candidates.length === 1 ? '' : 's'}`,
    )
    if (snapshot === 'cancelled') return { status: 'cancelled' }
    return trackWrite(async () => {
      // Read again: a task may have been reopened while the backup ran.
      const doomed = await stillCompleted()
      if (doomed.length > 0) await dropTasks(doomed)
      return { status: 'done', deleted: doomed.length, noBackup: snapshot === 'without-backup' } as const
    })
  },

  }
})

// A write outside this store (a status update, a subtask, a person or tag
// assigned) stamped these tasks' `modifiedAt` in the database — each counts
// as activity on its task, and its undo / redo puts a step's stamp back: the
// copies here follow.
onTasksStamped((stamped) => {
  useTodoStore.setState((s) => ({
    todos: s.todos.map((t) => {
      const change = stamped.get(t.id)
      return change ? { ...t, modifiedAt: change.after } : t
    }),
  }))
})

// The offer a checklist's last check makes ("Complete task"): completes the
// task as its checkbox would — only while it is still open.
registerCompleteTask(async (todoId) => {
  const todo = useTodoStore.getState().todos.find((t) => t.id === todoId)
  if (todo && !todo.isCompleted) await useTodoStore.getState().toggleComplete(todoId)
})
registerTaskOpen((todoId) => {
  const todo = useTodoStore.getState().todos.find((t) => t.id === todoId)
  return todo !== undefined && !todo.isCompleted
})
