/**
 * A task's `modifiedAt` across undo / redo: **an undo puts back the
 * stamp the task had before the step, a redo the stamp the step wrote** —
 * each only where the task still holds the stamp the other left (nothing
 * touched the task since; a newer stamp stays). The same rule for every
 * undoable task write — a field edit, a completion, a follow-up, a status
 * update, a subtask, an assignment.
 *
 * A step keeps the `StampChanges` its own write made (each task's stamp
 * before → after); its undo writes them inverted (`undoStamps`), its redo as
 * they are, both as a guarded `Stamp` (`stampAfter`), in the database (in the
 * write's transaction) and in the store alike.
 */

/** One task's `modifiedAt` before a write and after it. */
export interface StampChange {
  readonly before: Date
  readonly after: Date
}

/** Task id → the stamp change a write made on it. */
export type StampChanges = ReadonlyMap<number, StampChange>

/**
 * How a write moves its tasks' `modifiedAt`. A `Date`: a new write — every
 * task it touches gets that stamp. A `StampChanges`: an undo / redo putting
 * back a step's stamps — each task listed moves from `before` to `after`
 * only while it still holds `before`; every other task keeps its own.
 */
export type Stamp = Date | StampChanges

/**
 * The no-stamp write: a `Stamp` that lists no task, so every task a write
 * touches keeps the `modifiedAt` it holds — in the store and in the
 * database, on the write and on its undo and redo (a step made with it
 * records each task's stamp as unchanged, which is what both put back). For
 * a write that is not activity on the task: its plan state in the Planner
 * (`todo-store.setPlans`).
 */
export const KEEP_STAMPS: StampChanges = new Map<number, StampChange>()

const sameTime = (a: Date | undefined, b: Date | undefined): boolean => a?.getTime() === b?.getTime()

/** The `modifiedAt` task `todoId` holds after a write with `stamp`, given the one it holds now (`current`, returned when unchanged). */
export function stampAfter(stamp: Stamp, todoId: number, current: Date): Date {
  if (stamp instanceof Date) return stamp
  const change = stamp.get(todoId)
  return change && sameTime(change.before, current) ? change.after : current
}

/** The stamps an undo writes (`undoStamps`): a write stamped with them is an undo's (`isUndoStamp`). */
class UndoStamps extends Map<number, StampChange> {}

/** What an undo of the step that made `step` writes: each task back from `after` to `before`. */
export function undoStamps(step: StampChanges): Map<number, StampChange> {
  const inverted = new UndoStamps()
  for (const [id, { before, after }] of step) inverted.set(id, { before: after, after: before })
  return inverted
}

/** Whether `stamp` is an undo's (made by `undoStamps`): the repository marks the events of such a write (`TodoEvent.undo`). */
export function isUndoStamp(stamp: Stamp): boolean {
  return stamp instanceof UndoStamps
}
