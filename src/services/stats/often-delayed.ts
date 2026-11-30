import type { PersistedTodoItem, StatusUpdate, TodoEvent } from '../../models'
import { addDays } from '../../utils/calendar-grid'
import { daysUntil, type WeekStart } from '../../utils/effective-date'
import type { OftenDelayed } from '../../utils/often-delayed'
import { eventsByTask, type TaskEvents } from './task-history'
import { landingFrame, taskLandings, WEEK_LOAD_EVENT_TYPES, type LandingFrame } from './week-load'

/**
 * Often delayed: an open task with `after` or more **slips since its last
 * success**, looking back as far as the week load (this week's start, 8
 * weeks back). Pure; `hooks/use-often-delayed` hands it what `useWeekLoad`
 * reads plus the threshold ("Often delayed after", 0 = off).
 *
 * - **A slip** is a landing the week load counts as slipped
 *   (`week-load.taskLandings`: late, moved or removed), at the moment it
 *   settled. A date moved before its day never lands, so it isn't one; a task
 *   left overdue lands once, so it counts once. Today, a move or a removal
 *   counts at once; what is still on today is ahead, not a slip.
 * - **A success** resets the count:
 *   - a landing the week load counts as done (completed, followed up, or —
 *     a planned day — a status update by the day's end);
 *   - a follow-up (`week-load`'s: a `followedUp` event moving the last
 *     follow-up forward, not taken back) made on or before the next
 *     follow-up date it answered — on the day it says it happened, for a
 *     status update dated back —, or with none set (a late one doesn't);
 *   - a completion, or a repeating task's round, on or before the due date
 *     it had, or with none — not a completion reopened the same day.
 *
 * Both read the one replay, so they respect the logs' limits: before
 * `planLogSince` planned days don't place tasks, before `historyLogSince`
 * follow-ups don't (and there are no `followedUp` events).
 */

interface OftenDelayedInput {
  /** Every task (never screen-filtered); completed ones are skipped. */
  tasks: readonly PersistedTodoItem[]
  /** Their events of the week load's types from its first day on (`trend-events-store`'s `week-load` window). */
  events: readonly TodoEvent[]
  /** Status updates by task (`status-update-store.byTodo`). */
  statusUpdates: ReadonlyMap<number, readonly Pick<StatusUpdate, 'date'>[]>
  weekStartsOn: WeekStart
  planLogSince: Date | null
  historyLogSince: Date | null
  now: Date
  /** "Often delayed after": the fewest slips; 0 = off. */
  after: number
}

/** One slip: when it settled, and the day (local midnight) its date was on. */
interface Slip {
  at: number
  day: Date
}

/** The `completed` events reopened on the same local day (a check undone): no success. */
function undoneCompletions(events: TaskEvents | undefined): Set<number> {
  const out = new Set<number>()
  const states = events?.states ?? []
  states.forEach((e, i) => {
    const next = states[i + 1]
    if (e.type === 'completed' && next?.type === 'reopened' && daysUntil(new Date(next.time), new Date(e.time)) === 0) out.add(e.time)
  })
  return out
}

/** One task's slips and successes over the frame (epoch ms), oldest first. */
export function taskDelays(
  task: PersistedTodoItem,
  events: TaskEvents | undefined,
  statusUpdates: readonly Pick<StatusUpdate, 'date'>[] | undefined,
  frame: LandingFrame,
): { slips: Slip[]; successes: number[] } {
  const { landings, timeline } = taskLandings(task, events, statusUpdates, frame)
  const undone = undoneCompletions(events)
  const slips: Slip[] = []
  const successes: number[] = []
  for (const l of landings) {
    if (l.settledAt == null) continue
    if (l.outcome === 'done') {
      if (!undone.has(l.settledAt)) successes.push(l.settledAt)
    } else if (l.outcome !== 'ahead') slips.push({ at: l.settledAt, day: addDays(frame.origin, l.day) })
  }
  // A follow-up on or before the date it answered (or with none set), judged
  // on the day it says it happened (a status update dated back), counted from
  // when it was recorded.
  for (const { time, on } of timeline.followedUps) {
    const next = timeline.fieldsAt(time - 1)?.nextFollowupAt ?? null
    if (next == null || (daysUntil(next, new Date(on)) ?? 0) >= 0) successes.push(time)
  }
  // A completion, or a round, on or before the due date it had (or with none);
  // not one taken back the same day.
  for (const t of timeline.completions) {
    if (undone.has(t)) continue
    const due = timeline.fieldsAt(t - 1)?.dueDate ?? null
    if (due == null || (daysUntil(due, new Date(t)) ?? 0) >= 0) successes.push(t)
  }
  slips.sort((a, b) => a.at - b.at)
  successes.sort((a, b) => a - b)
  return { slips, successes }
}

/** The open tasks with `after` or more slips since their last success (see the module comment); empty at `after` 0. */
export function computeOftenDelayed(input: OftenDelayedInput): Map<number, OftenDelayed> {
  const out = new Map<number, OftenDelayed>()
  if (input.after <= 0) return out
  const open = input.tasks.filter((t) => !t.isCompleted)
  if (open.length === 0) return out
  const frame = landingFrame(input.now, input.weekStartsOn, input.planLogSince, input.historyLogSince)
  const byTask = eventsByTask(input.events, new Set(open.map((t) => t.id)), WEEK_LOAD_EVENT_TYPES, frame.origin)
  for (const task of open) {
    const { slips, successes } = taskDelays(task, byTask.get(task.id), input.statusUpdates.get(task.id), frame)
    if (slips.length < input.after) continue
    const last = successes.at(-1) ?? Number.NEGATIVE_INFINITY
    const counted = slips.filter((s) => s.at > last)
    const first = counted.reduce<Slip | null>((min, s) => (min == null || s.day.getTime() < min.day.getTime() ? s : min), null)
    if (counted.length >= input.after && first) out.set(task.id, { count: counted.length, since: first.day })
  }
  return out
}
