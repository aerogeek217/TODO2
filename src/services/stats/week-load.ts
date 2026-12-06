import type { PersistedTodoItem, StatusUpdate, TodoEvent, TodoEventType } from '../../models'
import { addDays, weekStartOf } from '../../utils/calendar-grid'
import { startOfDay } from '../../utils/date'
import { daysUntil, type WeekStart } from '../../utils/effective-date'
import { computeNextDueDate } from '../../utils/recurrence'
import { WEEK_LOAD_PAST_WEEKS } from '../../utils/trend-window'
import { completionsNotReopened, eventsByTask, taskFieldReplayAt, withoutUndone, type DatedEvent, type TaskEvents, type TaskFields } from './task-history'

/**
 * The week load: how the dates that put tasks on each day — due, follow-up,
 * planned — fared, week by week, against the usual week. Pure: the hook
 * (`hooks/use-week-load`) hands it every task (the screen filter is never
 * applied), their events, their status updates, the first day of the week,
 * the two log stamps and now.
 *
 * **Where a date lands.** A task's Planner day at a moment is its planned
 * day if it has one, else the earlier of its due date and next follow-up
 * (the due date's on a tie) — `utils/planner.plannerNaturalDay`'s rule
 * without its clamps. Its kind is the date that put it there. A task lands
 * on day D when, open, its Planner day was D at D's start or became D
 * during D; once per day, under the kind that put it there first. The
 * fields come from the one replay (`task-history.taskFieldReplayAt`), read
 * at D's start and after each change during D.
 *
 * **What became of it.** Done when, by D's end, the task was completed
 * (a repeating task's advance counts: a `deadline` event to exactly the
 * date its rule advances to that day), or — follow-up and planned — followed
 * up (a `followedUp` event moving the last follow-up forward; one taken
 * back by an undo counts as neither, `followedUpsOf`), or — planned only —
 * had a status update dated
 * from the day it was planned for D (or D itself) through D. Otherwise,
 * scanning the changes after the landing: a done signal later → **late**;
 * the Planner day leaving D → **removed** when the date that put it there
 * was cleared, else **moved**; nothing → **late** (still on D). Today, what
 * isn't done, moved or removed is still **ahead**; days to come count the
 * tasks' current dates, all ahead.
 *
 * **Before the logs reach back.** A day before `planLogSince`'s day places
 * tasks without their planned day, one before `historyLogSince`'s without
 * their follow-up; such a week carries a note naming the stamp.
 *
 * **The usual week.** The median number of dates kept (landings done) per
 * week over the `WEEK_LOAD_PAST_WEEKS` full weeks before this one, and each
 * weekday's share of those weeks' dates kept: the load's own unit. A landing
 * done only by a completion later reopened is none.
 *
 * **Undo.** A change an Undo took back is left out with its undo
 * (`task-history.withoutUndone`): a date set and undone never landed, a
 * completion undone is none.
 */

/** The kinds of date, in the order a day's boxes stack. */
export type WeekLoadKind = 'due' | 'followup' | 'planned'
export const WEEK_LOAD_KINDS: readonly WeekLoadKind[] = ['due', 'followup', 'planned']

/** Weeks after this one the week load shows. */
const WEEK_LOAD_FUTURE_WEEKS = 6

/** What became of one day's landings of one kind. `late` + `moved` + `removed` slipped; `ahead` is still to come. */
export interface WeekLoadCounts {
  done: number
  late: number
  moved: number
  removed: number
  ahead: number
}

export interface WeekLoadDay {
  /** The day (local midnight). */
  date: Date
  /** Gone by, today (done so far, the rest ahead) or to come (all ahead). */
  when: 'past' | 'today' | 'future'
  kinds: Record<WeekLoadKind, WeekLoadCounts>
  /** The tasks behind each count: `taskIds[kind][outcome]` holds as many ids as `kinds[kind][outcome]` counts. */
  taskIds: Record<WeekLoadKind, Record<WeekLoadOutcome, readonly number[]>>
}

interface WeekLoadTotals {
  /** Every landing of the week. */
  load: number
  done: number
  /** `late` + `moved` + `removed`. */
  slipped: number
  ahead: number
  late: number
  moved: number
  removed: number
}

/** A week reaching back before a log began: `planned` — before `planLogSince`; `followup` — before `historyLogSince`. */
interface WeekLoadNote {
  log: 'planned' | 'followup'
  /** When that log began (now, while not stamped). */
  since: Date
}

export interface WeekLoadWeek {
  /** The week's first day (`weekStartsOn`). */
  start: Date
  /** Weeks from this one: -8 … 6, 0 = this week. */
  offset: number
  /** Its 7 days, from `start`. */
  days: readonly WeekLoadDay[]
  totals: WeekLoadTotals
  /** `slipped / (done + slipped)` as a whole percentage; `null` when nothing has closed. */
  slipPct: number | null
  notes: readonly WeekLoadNote[]
}

interface UsualWeek {
  /** The median dates kept (landings done) per week over the full weeks read (may be a half). */
  perWeek: number
  /** Each day of the week's share of those dates kept, indexed as a week's `days` (from `weekStartsOn`); sums to 1 (even shares when there were none). */
  weekdayShares: readonly number[]
}

export interface WeekLoad {
  /** From `WEEK_LOAD_PAST_WEEKS` weeks back to `WEEK_LOAD_FUTURE_WEEKS` ahead, oldest first, this week included. */
  weeks: readonly WeekLoadWeek[]
  usual: UsualWeek
}

interface WeekLoadInput {
  /** Every task (never screen-filtered). */
  tasks: readonly PersistedTodoItem[]
  /** Their events of `WEEK_LOAD_EVENT_TYPES` from `trend-window.weekLoadEventsStart` on (more is fine). */
  events: readonly TodoEvent[]
  /** Status updates by task (`status-update-store.byTodo`). */
  statusUpdates: ReadonlyMap<number, readonly Pick<StatusUpdate, 'date'>[]>
  weekStartsOn: WeekStart
  planLogSince: Date | null
  historyLogSince: Date | null
  now: Date
}

/** The event types the week load replays. */
export const WEEK_LOAD_EVENT_TYPES: readonly TodoEventType[] = ['created', 'completed', 'reopened', 'deadline', 'followup', 'followedUp', 'planned']

/** What became of a landing: a key of `WeekLoadCounts`. */
export type WeekLoadOutcome = keyof WeekLoadCounts
type Outcome = WeekLoadOutcome

interface Placed {
  day: number
  kind: WeekLoadKind
}

/** Which dates place a task on a day: the planned day only once its log began, the follow-up likewise. */
interface PlaceMode {
  planned: boolean
  followup: boolean
}

const ALL_DATES: PlaceMode = { planned: true, followup: true }

type PlacedFields = Pick<TaskFields, 'dueDate' | 'nextFollowupAt' | 'doDate'>

/** The task's Planner day (in days from `origin`) and the kind that put it there; null when nothing does. */
function plannerDayOf(f: PlacedFields, mode: PlaceMode, origin: Date): Placed | null {
  const planned = mode.planned ? daysUntil(f.doDate, origin) : null
  if (planned != null) return { day: planned, kind: 'planned' }
  const due = daysUntil(f.dueDate, origin)
  const followup = mode.followup ? daysUntil(f.nextFollowupAt, origin) : null
  if (due != null && (followup == null || due <= followup)) return { day: due, kind: 'due' }
  return followup != null ? { day: followup, kind: 'followup' } : null
}

function kindDate(f: PlacedFields, kind: WeekLoadKind): Date | null {
  if (kind === 'planned') return f.doDate
  return kind === 'due' ? f.dueDate : f.nextFollowupAt
}

function dateOf(v: string | number | null): Date | null {
  if (typeof v !== 'string') return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

function emptyIds(): Record<Outcome, number[]> {
  return { done: [], late: [], moved: [], removed: [], ahead: [] }
}

function emptyCounts(): WeekLoadCounts {
  return { done: 0, late: 0, moved: 0, removed: 0, ahead: 0 }
}

/** A repeating task's advance: a `deadline` event to exactly the day its rule advances the old date to on the event's day. */
function isRepeatAdvance(task: Pick<PersistedTodoItem, 'recurrenceRule'>, e: DatedEvent): boolean {
  if (e.type !== 'deadline' || !task.recurrenceRule) return false
  const from = dateOf(e.fromValue)
  const to = dateOf(e.toValue)
  if (!from || !to || to.getTime() <= from.getTime()) return false
  const next = computeNextDueDate(from, task.recurrenceRule, startOfDay(new Date(e.time)))
  return daysUntil(to, next) === 0
}

/** One task's history, read for the week load. */
interface TaskTimeline {
  fieldsAt: (time: number) => TaskFields | null
  /** Every moment something changed, oldest first (event times, and an unlogged completion's). */
  times: readonly number[]
  /** Completions, a repeating task's advances included. */
  completions: readonly number[]
  /** The same without a completion a later reopen took back (`completionsNotReopened`): what keeps a date for the usual week. */
  lastingCompletions: readonly number[]
  /**
   * The follow-ups (`followedUpsOf`): when each was recorded (`time`), and
   * when it says it happened (`on`: the earlier of that and the date it set,
   * so a status update dated back is a follow-up on its own day).
   */
  followedUps: readonly { time: number; on: number }[]
  /** `planned` events: when, and the day (from `origin`) they planned. */
  plans: readonly { time: number; day: number | null }[]
  /** Status updates' days (from `origin`). */
  statusDays: readonly number[]
}

/**
 * The follow-ups a task's `followedUp` events record. One is a follow-up
 * when it moves the last follow-up forward (from none, or to a later date):
 * Mark followed up, a status update entered after the last follow-up, a
 * redo. One that moves it back (to an earlier date, or to none) is not: it
 * takes back the latest follow-up still standing that set the date it moves
 * from — an undo, or the date edited back by hand — and the two are left out
 * together, with the moments they were written (`undone`), so the replay
 * reads past them as though neither happened.
 */
function followedUpsOf(events: readonly DatedEvent[]): { followedUps: { time: number; on: number }[]; undone: Set<number> } {
  const standing: { time: number; on: number; value: string | number | null }[] = []
  const undone = new Set<number>()
  for (const e of events) {
    if (e.type !== 'followedUp') continue
    const from = dateOf(e.fromValue)
    const to = dateOf(e.toValue)
    if (to && (!from || to.getTime() > from.getTime())) {
      standing.push({ time: e.time, on: Math.min(e.time, to.getTime()), value: e.toValue })
      continue
    }
    let i = standing.length - 1
    while (i >= 0 && standing[i]?.value !== e.fromValue) i--
    const taken = standing[i]
    if (!taken) continue
    standing.splice(i, 1)
    undone.add(taken.time).add(e.time)
  }
  return { followedUps: standing.map(({ time, on }) => ({ time, on })), undone }
}

/** The types a follow-up and its undo write (`todo-store.followUp`): the last and the next follow-up. */
const FOLLOW_UP_TYPES: ReadonlySet<string> = new Set(['followedUp', 'followup'])

function timelineOf(
  task: PersistedTodoItem,
  events: readonly DatedEvent[],
  statusUpdates: readonly Pick<StatusUpdate, 'date'>[] | undefined,
  fieldsAt: (time: number) => TaskFields | null,
  origin: Date,
): TaskTimeline {
  const completions: number[] = []
  const lastingCompletions: number[] = []
  const lasting = new Set(completionsNotReopened(events))
  const plans: { time: number; day: number | null }[] = []
  for (const e of events) {
    if (e.type === 'completed' || isRepeatAdvance(task, e)) {
      completions.push(e.time)
      if (e.type !== 'completed' || lasting.has(e)) lastingCompletions.push(e.time)
    } else if (e.type === 'planned') plans.push({ time: e.time, day: daysUntil(dateOf(e.toValue), origin) })
  }
  const { followedUps, undone } = followedUpsOf(events)
  // A follow-up taken back, and its taking back, are no moments of change (when nothing else was written then).
  const otherWrites = new Set(events.filter((e) => !FOLLOW_UP_TYPES.has(e.type)).map((e) => e.time))
  const times = new Set(events.filter((e) => !undone.has(e.time) || otherWrites.has(e.time)).map((e) => e.time))
  // Completed now with no completion logged after its last state event (an import, a gap): its own time.
  const lastState = events.filter((e) => e.type === 'created' || e.type === 'completed' || e.type === 'reopened').at(-1)
  if (task.isCompleted && lastState?.type !== 'completed') {
    const at = new Date(task.completedAt ?? task.modifiedAt).getTime()
    if (!Number.isNaN(at)) {
      completions.push(at)
      lastingCompletions.push(at)
      times.add(at)
    }
  }
  return {
    fieldsAt,
    times: [...times].sort((a, b) => a - b),
    completions,
    lastingCompletions,
    followedUps,
    plans,
    statusDays: (statusUpdates ?? []).flatMap((u) => {
      const day = daysUntil(u.date, origin)
      return day == null ? [] : [day]
    }),
  }
}

/**
 * What became of a landing on day `d` (see the module comment), and when it
 * settled (`at`): the done signal's time (a status update's: D's end), the
 * change that moved or removed it, D's end when late; `null` while ahead.
 * `today` is `d === todayIndex`. `lasting`: done by something other than a
 * completion a later reopen took back (what the usual week counts).
 */
function outcomeOf(
  t: TaskTimeline,
  landing: { time: number; kind: WeekLoadKind },
  d: number,
  dayEnd: number,
  mode: PlaceMode,
  origin: Date,
  today: boolean,
): { outcome: Outcome; at: number | null; lasting?: boolean } {
  const late: { outcome: Outcome; at: number | null } = today ? { outcome: 'ahead', at: null } : { outcome: 'late', at: dayEnd }
  const { kind } = landing
  const signals = kind === 'due' ? t.completions : [...t.completions, ...t.followedUps.map((f) => f.time)]
  let from = landing.time
  if (kind === 'planned') {
    // From when the task was planned for this day, if the log says.
    const set = t.plans.filter((p) => p.day === d && p.time <= landing.time).at(-1)
    if (set) from = Math.min(from, set.time)
  }
  const within = (s: number) => s >= from && s < dayEnd
  let signal: number | null = null
  for (const s of signals) if (within(s) && (signal == null || s < signal)) signal = s
  const fromDay = daysUntil(new Date(from), origin) ?? d
  const updated = kind === 'planned' && t.statusDays.some((s) => s >= fromDay && s <= d)
  if (signal != null) {
    const lasting = updated || t.lastingCompletions.some(within) || (kind !== 'due' && t.followedUps.some((f) => within(f.time)))
    return { outcome: 'done', at: signal, lasting }
  }
  if (updated) return { outcome: 'done', at: dayEnd, lasting: true }
  let current = kind
  for (const time of t.times) {
    if (time <= landing.time) continue
    if (signals.includes(time)) return late
    const f = t.fieldsAt(time)
    if (!f || f.state === 'done') return late
    const placed = plannerDayOf(f, mode, origin)
    if (placed?.day === d) {
      current = placed.kind
      continue
    }
    return { outcome: kindDate(f, current) == null ? 'removed' : 'moved', at: time }
  }
  return late
}

/** The days the week load reads, in days from `origin` (this week's start, `WEEK_LOAD_PAST_WEEKS` weeks back). */
export interface LandingFrame {
  origin: Date
  todayIndex: number
  /** Every day of the week load's weeks, past and to come. */
  dayCount: number
  /** Each day's start (epoch ms), `dayCount + 1` of them (the last ends the last day). */
  dayStarts: readonly number[]
  /** The first day planned days place tasks (`planLogSince`'s day), and follow-ups (`historyLogSince`'s). */
  planDay: number
  historyDay: number
  /** When the two logs began (now, while not stamped). */
  planSince: Date
  historySince: Date
}

/** The week load's frame at `now` (see {@link LandingFrame}). */
export function landingFrame(now: Date, weekStartsOn: WeekStart, planLogSince: Date | null, historyLogSince: Date | null): LandingFrame {
  const today = startOfDay(now)
  const origin = addDays(weekStartOf(today, weekStartsOn), -7 * WEEK_LOAD_PAST_WEEKS)
  const dayCount = (WEEK_LOAD_PAST_WEEKS + 1 + WEEK_LOAD_FUTURE_WEEKS) * 7
  const planSince = planLogSince ?? now
  const historySince = historyLogSince ?? now
  return {
    origin,
    todayIndex: daysUntil(today, origin) ?? 0,
    dayCount,
    dayStarts: Array.from({ length: dayCount + 1 }, (_, i) => addDays(origin, i).getTime()),
    planDay: daysUntil(planSince, origin) ?? 0,
    historyDay: daysUntil(historySince, origin) ?? 0,
    planSince,
    historySince,
  }
}

/** One day a task landed on, and what became of it. */
interface Landing {
  /** In days from the frame's origin. */
  day: number
  kind: WeekLoadKind
  /** When it landed: the day's start, or the change during it that put the task there. */
  time: number
  outcome: WeekLoadOutcome
  /** The done signal's time (a status update's: the day's end); the change that moved or removed it; the day's end when late; `null` while ahead. */
  settledAt: number | null
  /** Done, and not only by a completion a later reopen took back: a date kept, for the usual week. */
  kept: boolean
}

const NO_ASSIGNMENTS = { personIds: [], tagIds: [] }

/**
 * Every day gone by, and today, that `task` landed on (see the module
 * comment), oldest first, with its replayed history. `events` are the
 * task's, from `eventsByTask` with `WEEK_LOAD_EVENT_TYPES` and the frame's
 * origin; what an Undo took back is left out of them (`withoutUndone`).
 */
export function taskLandings(
  task: PersistedTodoItem,
  events: TaskEvents | undefined,
  statusUpdates: readonly Pick<StatusUpdate, 'date'>[] | undefined,
  frame: LandingFrame,
): { landings: Landing[]; timeline: TaskTimeline } {
  const { origin, dayStarts, todayIndex } = frame
  const standing = events && withoutUndone(events)
  const t = timelineOf(task, standing?.all ?? [], statusUpdates, taskFieldReplayAt(task, standing, NO_ASSIGNMENTS), origin)
  const landings: Landing[] = []
  for (let d = 0; d <= todayIndex && d < frame.dayCount; d++) {
    const dayStart = dayStarts[d] ?? 0
    const dayEnd = dayStarts[d + 1] ?? 0
    const mode: PlaceMode = { planned: d >= frame.planDay, followup: d >= frame.historyDay }
    let landing: { time: number; kind: WeekLoadKind } | null = null
    const atStart = t.fieldsAt(dayStart - 1)
    const startPlaced = atStart?.state === 'open' ? plannerDayOf(atStart, mode, origin) : null
    if (startPlaced?.day === d) landing = { time: dayStart, kind: startPlaced.kind }
    for (const time of t.times) {
      if (landing) break
      if (time < dayStart) continue
      if (time >= dayEnd) break
      const f = t.fieldsAt(time)
      const placed = f?.state === 'open' ? plannerDayOf(f, mode, origin) : null
      if (placed?.day === d) landing = { time, kind: placed.kind }
    }
    if (landing) {
      const { outcome, at, lasting } = outcomeOf(t, landing, d, dayEnd, mode, origin, d === todayIndex)
      landings.push({ day: d, kind: landing.kind, time: landing.time, outcome, settledAt: at, kept: lasting === true })
    }
  }
  return { landings, timeline: t }
}

/** The median of `values` (the mean of the middle two for an even count); 0 for none. */
function median(values: readonly number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

/** The week load (see the module comment). */
export function computeWeekLoad(input: WeekLoadInput): WeekLoad {
  const { tasks } = input
  const frame = landingFrame(input.now, input.weekStartsOn, input.planLogSince, input.historyLogSince)
  const { origin, dayCount, todayIndex, planDay, historyDay, planSince, historySince } = frame
  const weekCount = dayCount / 7

  const counts: Record<WeekLoadKind, WeekLoadCounts>[] = Array.from({ length: dayCount }, () => ({
    due: emptyCounts(), followup: emptyCounts(), planned: emptyCounts(),
  }))
  const ids: Record<WeekLoadKind, Record<Outcome, number[]>>[] = Array.from({ length: dayCount }, () => ({
    due: emptyIds(), followup: emptyIds(), planned: emptyIds(),
  }))
  const add = (day: number, kind: WeekLoadKind, outcome: Outcome, taskId: number) => {
    const c = counts[day]
    if (c) c[kind][outcome] += 1
    ids[day]?.[kind][outcome].push(taskId)
  }
  /** The days of the dates kept (`Landing.kept`): the usual week's count. */
  const keptDays: number[] = []

  const byTask = eventsByTask(input.events, new Set(tasks.map((t) => t.id)), WEEK_LOAD_EVENT_TYPES, origin)
  for (const task of tasks) {
    // Days gone by and today: replayed.
    const { landings } = taskLandings(task, byTask.get(task.id), input.statusUpdates.get(task.id), frame)
    for (const l of landings) {
      add(l.day, l.kind, l.outcome, task.id)
      if (l.kept) keptDays.push(l.day)
    }
    // Days to come: the task's dates now.
    if (!task.isCompleted) {
      const placed = plannerDayOf({ dueDate: task.dueDate ?? null, nextFollowupAt: task.nextFollowupAt ?? null, doDate: task.doDate ?? null }, ALL_DATES, origin)
      if (placed && placed.day > todayIndex) add(placed.day, placed.kind, 'ahead', task.id)
    }
  }

  const weeks: WeekLoadWeek[] = []
  for (let w = 0; w < weekCount; w++) {
    const days: WeekLoadDay[] = []
    const totals: WeekLoadTotals = { load: 0, done: 0, slipped: 0, ahead: 0, late: 0, moved: 0, removed: 0 }
    let beforePlans = false
    let beforeHistory = false
    for (let i = 0; i < 7; i++) {
      const d = w * 7 + i
      const kinds = counts[d] ?? { due: emptyCounts(), followup: emptyCounts(), planned: emptyCounts() }
      for (const kind of WEEK_LOAD_KINDS) {
        const c = kinds[kind]
        totals.done += c.done
        totals.late += c.late
        totals.moved += c.moved
        totals.removed += c.removed
        totals.ahead += c.ahead
      }
      if (d <= todayIndex) {
        if (d < planDay) beforePlans = true
        if (d < historyDay) beforeHistory = true
      }
      const taskIds = ids[d] ?? { due: emptyIds(), followup: emptyIds(), planned: emptyIds() }
      days.push({ date: addDays(origin, d), when: d < todayIndex ? 'past' : d === todayIndex ? 'today' : 'future', kinds, taskIds })
    }
    totals.slipped = totals.late + totals.moved + totals.removed
    totals.load = totals.done + totals.slipped + totals.ahead
    const closed = totals.done + totals.slipped
    const notes: WeekLoadNote[] = []
    if (beforePlans) notes.push({ log: 'planned', since: planSince })
    if (beforeHistory) notes.push({ log: 'followup', since: historySince })
    weeks.push({
      start: addDays(origin, w * 7),
      offset: w - WEEK_LOAD_PAST_WEEKS,
      days,
      totals,
      slipPct: closed > 0 ? Math.round((100 * totals.slipped) / closed) : null,
      notes,
    })
  }

  // The usual week: the full weeks before this one.
  const perWeek = Array.from({ length: WEEK_LOAD_PAST_WEEKS }, () => 0)
  const perWeekday = Array.from({ length: 7 }, () => 0)
  for (const day of keptDays) {
    if (day >= WEEK_LOAD_PAST_WEEKS * 7) continue
    const week = Math.floor(day / 7)
    perWeek[week] = (perWeek[week] ?? 0) + 1
    perWeekday[day % 7] = (perWeekday[day % 7] ?? 0) + 1
  }
  const total = perWeekday.reduce((a, b) => a + b, 0)
  return {
    weeks,
    usual: {
      perWeek: median(perWeek),
      weekdayShares: perWeekday.map((n) => (total > 0 ? n / total : 1 / 7)),
    },
  }
}
