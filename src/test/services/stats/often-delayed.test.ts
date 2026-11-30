import { describe, expect, it } from 'vitest'
import type { PersistedTodoItem, StatusUpdate, TodoEvent, TodoEventType } from '../../../models'
import { computeOftenDelayed, taskDelays } from '../../../services/stats/often-delayed'
import { eventsByTask } from '../../../services/stats/task-history'
import { landingFrame, WEEK_LOAD_EVENT_TYPES } from '../../../services/stats/week-load'
import { makeTodo } from '../../helpers'

/**
 * Often delayed (`services/stats/often-delayed`): one test per rule — what
 * a slip is, what a success is, the threshold, the log limits and `since`.
 * Weeks start on Monday; now is Wednesday Nov 25, 2026, 14:00, so the
 * look-back starts Monday Sep 28.
 */

const NOW = new Date(2026, 10, 25, 14, 0)
const OLD = new Date(2026, 8, 1, 9, 0)
/** Nov `d`, 2026 at `h`:00 (local). */
const nov = (d: number, h = 0) => new Date(2026, 10, d, h)
const iso = (d: Date) => d.toISOString()
const weekly = { every: { count: 1, unit: 'w' as const } }

let seq = 0
function ev(todoId: number, type: TodoEventType, at: Date, fromValue: string | null = null, toValue: string | null = null): TodoEvent {
  return { id: ++seq, todoId, type, fromValue, toValue, timestamp: iso(at) }
}

function task(overrides: Partial<PersistedTodoItem> & { id: number }): PersistedTodoItem {
  return makeTodo({ createdAt: OLD, modifiedAt: OLD, ...overrides })
}

interface Logs {
  statusUpdates?: Pick<StatusUpdate, 'date'>[]
  planLogSince?: Date | null
  historyLogSince?: Date | null
}

/** `t`'s slips (their days, as `Nov d`) and how many successes it had. */
function delays(t: PersistedTodoItem, events: TodoEvent[], { statusUpdates, planLogSince = OLD, historyLogSince = OLD }: Logs = {}) {
  const frame = landingFrame(NOW, 1, planLogSince, historyLogSince)
  const byTask = eventsByTask(events, new Set([t.id]), WEEK_LOAD_EVENT_TYPES, frame.origin)
  const { slips, successes } = taskDelays(t, byTask.get(t.id), statusUpdates, frame)
  return { slips: slips.map((s) => s.day.getDate()), successes: successes.length }
}

function run(tasks: PersistedTodoItem[], events: TodoEvent[], after = 3, logs: Logs = {}) {
  return computeOftenDelayed({
    tasks, events, statusUpdates: new Map(), weekStartsOn: 1,
    planLogSince: logs.planLogSince ?? OLD, historyLogSince: logs.historyLogSince ?? OLD, now: NOW, after,
  })
}

/** A due date moved on its own day three times: Nov 2 → 3 → 4 → 30. */
function threeMoves(id: number): TodoEvent[] {
  return [
    ev(id, 'deadline', nov(2, 10), iso(nov(2)), iso(nov(3))),
    ev(id, 'deadline', nov(3, 10), iso(nov(3)), iso(nov(4))),
    ev(id, 'deadline', nov(4, 10), iso(nov(4)), iso(nov(30))),
  ]
}

describe('a slip', () => {
  it('late: the date still on its day at the day’s end; left overdue, it counts once', () => {
    expect(delays(task({ id: 1, dueDate: nov(16) }), [])).toEqual({ slips: [16], successes: 0 })
  })

  it('moved on its day counts, each time', () => {
    expect(delays(task({ id: 1, dueDate: nov(30) }), threeMoves(1))).toEqual({ slips: [2, 3, 4], successes: 0 })
  })

  it('removed: the date cleared on its day', () => {
    const t = task({ id: 1 })
    expect(delays(t, [ev(1, 'deadline', nov(16, 10), iso(nov(16)), null)]).slips).toEqual([16])
  })

  it('a date moved before its day arrives is not a slip', () => {
    const t = task({ id: 1, dueDate: nov(30) })
    expect(delays(t, [ev(1, 'deadline', nov(16, 9), iso(nov(18)), iso(nov(30)))]).slips).toEqual([])
  })

  it('today: a move counts at once; a date still on today is ahead', () => {
    const moved = task({ id: 1, dueDate: nov(30) })
    expect(delays(moved, [ev(1, 'deadline', nov(25, 10), iso(nov(25)), iso(nov(30)))]).slips).toEqual([25])
    expect(delays(task({ id: 2, dueDate: nov(25) }), []).slips).toEqual([])
  })

  it('a planned day moved on its day', () => {
    const t = task({ id: 1, doDate: nov(30) })
    const events = [
      ev(1, 'planned', nov(1, 9), null, iso(nov(9))),
      ev(1, 'planned', nov(9, 10), iso(nov(9)), iso(nov(10))),
      ev(1, 'planned', nov(10, 10), iso(nov(10)), iso(nov(30))),
    ]
    expect(delays(t, events).slips).toEqual([9, 10])
  })
})

describe('a success', () => {
  it('a follow-up on its day resets', () => {
    const t = task({ id: 1, dueDate: nov(30), nextFollowupAt: nov(30, 1), lastFollowupAt: nov(12, 10) })
    const events = [
      ...threeMoves(1),
      ev(1, 'followup', OLD, null, iso(nov(12))),
      ev(1, 'followedUp', nov(12, 10), null, iso(nov(12, 10))),
      ev(1, 'followup', nov(12, 10), iso(nov(12)), iso(nov(30, 1))),
    ]
    expect(run([t], events).size).toBe(0)
    expect(delays(t, events).successes).toBeGreaterThan(0)
  })

  it('an early follow-up resets: made before the date it answered', () => {
    const t = task({ id: 1, dueDate: nov(30), nextFollowupAt: nov(30, 1) })
    const events = [
      ...threeMoves(1),
      ev(1, 'followup', OLD, null, iso(nov(20))),
      ev(1, 'followedUp', nov(12, 10), null, iso(nov(12, 10))),
      ev(1, 'followup', nov(12, 10), iso(nov(20)), iso(nov(30, 1))),
    ]
    expect(delays(t, events)).toEqual({ slips: [2, 3, 4], successes: 1 })
    expect(run([t], events).size).toBe(0)
  })

  it('a follow-up with no next follow-up set resets', () => {
    const t = task({ id: 1, dueDate: nov(30) })
    const events = [...threeMoves(1), ev(1, 'followedUp', nov(12, 10), null, iso(nov(12, 10)))]
    expect(run([t], events).size).toBe(0)
  })

  it('a late follow-up doesn’t reset: it is one more slip', () => {
    const t = task({ id: 1, dueDate: nov(30), nextFollowupAt: nov(30, 1) })
    const events = [
      ...threeMoves(1),
      ev(1, 'followup', OLD, null, iso(nov(12))),
      ev(1, 'followedUp', nov(14, 10), null, iso(nov(14, 10))),
      ev(1, 'followup', nov(14, 10), iso(nov(12)), iso(nov(30, 1))),
    ]
    expect(delays(t, events)).toEqual({ slips: [2, 3, 4, 12], successes: 0 })
    expect(run([t], events).get(1)?.count).toBe(4)
  })

  it('a repeating task’s round on or before its due date resets; a late one doesn’t', () => {
    const onDay = task({ id: 1, dueDate: nov(23), recurrenceRule: weekly })
    const early = task({ id: 2, dueDate: nov(23), recurrenceRule: weekly })
    const late = task({ id: 3, dueDate: nov(16), recurrenceRule: weekly })
    const events = [
      ...threeMoves(1).map((e, i) => (i === 2 ? { ...e, toValue: iso(nov(16)) } : e)),
      ev(1, 'deadline', nov(16, 10), iso(nov(16)), iso(nov(23))),
      ...threeMoves(2).map((e, i) => (i === 2 ? { ...e, toValue: iso(nov(16)) } : e)),
      ev(2, 'deadline', nov(14, 10), iso(nov(16)), iso(nov(23))),
      ...threeMoves(3).map((e, i) => (i === 2 ? { ...e, toValue: iso(nov(9)) } : e)),
      ev(3, 'deadline', nov(11, 10), iso(nov(9)), iso(nov(16))),
    ]
    // The late round leaves Nov 9 late; Nov 16 is still overdue (late too).
    const ids = run([onDay, early, late], events)
    expect([...ids.keys()]).toEqual([3])
    expect(ids.get(3)?.count).toBe(5)
  })

  it('a completion before its due date resets (the task reopened on a later day)', () => {
    const t = task({ id: 1, dueDate: nov(30) })
    const events = [...threeMoves(1), ev(1, 'completed', nov(20, 10)), ev(1, 'reopened', nov(21, 9))]
    expect(run([t], events).size).toBe(0)
  })

  it('a completion reopened the same day (a check undone) doesn’t reset — on its due day either', () => {
    const t = task({ id: 1, dueDate: nov(30) })
    const events = [...threeMoves(1), ev(1, 'completed', nov(20, 10)), ev(1, 'reopened', nov(20, 10))]
    expect(run([t], events).get(1)?.count).toBe(3)
    // Checked and unchecked on its due day: done for the week load, but no success.
    const onDay = task({ id: 2, dueDate: nov(16) })
    const moves = threeMoves(2).map((e, i) => (i === 2 ? { ...e, toValue: iso(nov(16)) } : e))
    const checked = [...moves, ev(2, 'completed', nov(16, 10)), ev(2, 'reopened', nov(16, 11))]
    expect(delays(onDay, checked)).toEqual({ slips: [2, 3, 4], successes: 0 })
  })

  it('an undone follow-up is no follow-up: a late one taken back leaves the count as it was', () => {
    // Moved on its day Nov 2, 3, 4; the follow-up of Nov 18 missed: 4 slips.
    const t = task({ id: 1, dueDate: nov(30), nextFollowupAt: nov(18), lastFollowupAt: OLD })
    const base = [...threeMoves(1)]
    expect(run([t], base).get(1)?.count).toBe(4)
    // Followed up late on Nov 20, then Undo: last follow-up back to OLD, next back to Nov 18.
    const followUp = [ev(1, 'followedUp', nov(20, 10), iso(OLD), iso(nov(20, 10))), ev(1, 'followup', nov(20, 10), iso(nov(18)), iso(nov(27)))]
    const undo = [ev(1, 'followedUp', new Date(2026, 10, 20, 10, 1), iso(nov(20, 10)), iso(OLD)), ev(1, 'followup', new Date(2026, 10, 20, 10, 1), iso(nov(27)), iso(nov(18)))]
    expect(run([t], [...base, ...followUp, ...undo]).get(1)?.count).toBe(4)
  })

  it('an on-time follow-up taken back resets nothing; done again (a redo), it resets', () => {
    const t = task({ id: 1, dueDate: nov(30), nextFollowupAt: nov(18) })
    const base = [...threeMoves(1)]
    const at = nov(18, 10)
    const undoAt = nov(18, 12)
    const followUp = [ev(1, 'followedUp', at, null, iso(at)), ev(1, 'followup', at, iso(nov(18)), iso(nov(27)))]
    const undo = [ev(1, 'followedUp', undoAt, iso(at), null), ev(1, 'followup', undoAt, iso(nov(27)), iso(nov(18)))]
    expect(delays(t, [...base, ...followUp, ...undo])).toEqual({ slips: [2, 3, 4, 18], successes: 0 })
    const redoAt = nov(18, 13)
    const redo = [ev(1, 'followedUp', redoAt, null, iso(redoAt)), ev(1, 'followup', redoAt, iso(nov(18)), iso(nov(27)))]
    const redone = task({ id: 1, dueDate: nov(30), nextFollowupAt: nov(27), lastFollowupAt: redoAt })
    expect(run([redone], [...base, ...followUp, ...undo, ...redo]).size).toBe(0)
  })

  it('the last follow-up edited back by hand is no follow-up', () => {
    const t = task({ id: 1, dueDate: nov(30), lastFollowupAt: nov(1) })
    const events = [...threeMoves(1), ev(1, 'followedUp', nov(12, 10), iso(nov(10)), iso(nov(1)))]
    expect(run([t], events).get(1)?.count).toBe(3)
  })

  it('a follow-up dated back is judged on its own day: on time though entered after the date', () => {
    // Due for a follow-up Wed Nov 18; on Fri Nov 20 a status update dated Tue Nov 17 records it.
    const t = task({ id: 1, dueDate: nov(30), nextFollowupAt: nov(27), lastFollowupAt: nov(17) })
    const events = [
      ...threeMoves(1),
      ev(1, 'followup', OLD, null, iso(nov(18))),
      ev(1, 'followedUp', nov(20, 10), null, iso(nov(17))),
      ev(1, 'followup', nov(20, 10), iso(nov(18)), iso(nov(27))),
    ]
    expect(run([t], events).size).toBe(0)
    // Dated Thursday instead: a day after the follow-up was due, still late.
    const late = events.map((e) => (e.type === 'followedUp' ? { ...e, toValue: iso(nov(19)) } : e))
    expect(run([{ ...t, lastFollowupAt: nov(19) }], late).get(1)?.count).toBe(4)
  })

  it('a planned day kept by a status update resets', () => {
    const t = task({ id: 1, dueDate: nov(30), doDate: nov(18) })
    const events = [...threeMoves(1), ev(1, 'planned', nov(16, 9), null, iso(nov(18)))]
    expect(run([t], events).size).toBe(1)
    const kept = computeOftenDelayed({
      tasks: [t], events, statusUpdates: new Map([[1, [{ date: nov(18) }]]]), weekStartsOn: 1,
      planLogSince: OLD, historyLogSince: OLD, now: NOW, after: 3,
    })
    expect(kept.size).toBe(0)
  })
})

describe('the count', () => {
  it('N or more slips since the last success, with the first counted slip’s day', () => {
    const t = task({ id: 1, dueDate: nov(30) })
    expect(run([t], threeMoves(1), 3).get(1)).toEqual({ count: 3, since: nov(2) })
    expect(run([t], threeMoves(1), 4).size).toBe(0)
  })

  it('counts only the slips after the last success', () => {
    const t = task({ id: 1, dueDate: nov(30), nextFollowupAt: nov(30, 1) })
    const events = [
      ...threeMoves(1).map((e, i) => (i === 2 ? { ...e, toValue: iso(nov(16)) } : e)),
      ev(1, 'followedUp', nov(12, 10), null, iso(nov(12, 10))),
      ev(1, 'deadline', nov(16, 10), iso(nov(16)), iso(nov(30))),
    ]
    expect(run([t], events, 1).get(1)).toEqual({ count: 1, since: nov(16) })
  })

  it('0 turns it off', () => {
    expect(run([task({ id: 1, dueDate: nov(30) })], threeMoves(1), 0).size).toBe(0)
  })

  it('completed tasks are never often delayed', () => {
    const t = task({ id: 1, dueDate: nov(30), isCompleted: true, completedAt: nov(24, 10) })
    expect(run([t], threeMoves(1), 1).size).toBe(0)
  })

  it('slips before the look-back don’t count', () => {
    const t = task({ id: 1, dueDate: nov(30) })
    const sep = (d: number, h = 0) => new Date(2026, 8, d, h)
    const events = [
      ev(1, 'deadline', sep(1, 10), iso(sep(1)), iso(sep(2))),
      ev(1, 'deadline', sep(2, 10), iso(sep(2)), iso(sep(3))),
      ev(1, 'deadline', sep(3, 10), iso(sep(3)), iso(nov(30))),
    ]
    expect(run([t], events, 1).size).toBe(0)
  })
})

describe('before the logs reach back', () => {
  it('planned days place nothing before planLogSince', () => {
    const t = task({ id: 1, doDate: nov(30) })
    const events = [
      ev(1, 'planned', nov(1, 9), null, iso(nov(2))),
      ev(1, 'planned', nov(2, 10), iso(nov(2)), iso(nov(3))),
      ev(1, 'planned', nov(3, 10), iso(nov(3)), iso(nov(4))),
      ev(1, 'planned', nov(4, 10), iso(nov(4)), iso(nov(30))),
    ]
    expect(delays(t, events).slips).toEqual([2, 3, 4])
    expect(delays(t, events, { planLogSince: nov(10) }).slips).toEqual([])
  })

  it('follow-ups place nothing before historyLogSince; a stamp not yet written reads as now', () => {
    const t = task({ id: 1, nextFollowupAt: nov(16) })
    expect(delays(t, []).slips).toEqual([16])
    expect(delays(t, [], { historyLogSince: nov(20) }).slips).toEqual([])
    expect(delays(t, [], { historyLogSince: null }).slips).toEqual([])
  })
})
