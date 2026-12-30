import { describe, expect, it } from 'vitest'
import type { PersistedTodoItem } from '../../models'
import { plannerReviewFilter } from '../../services/review'
import { reviewFilterPredicate } from '../../hooks/use-review-widget-queue'
import { todoNameLookups } from '../../utils/filter'
import { predicateToCriteria } from '../../utils/filter-criteria'
import { matchesFilterWithLookups, type FilterSettings } from '../../utils/filter-match'
import { plannerIsLate, plannerView } from '../../utils/planner'
import { makeTodo } from '../helpers'

/**
 * `services/review.plannerReviewFilter`: the Planner's Review › Today and
 * Delayed keep exactly the tasks `plannerView` puts in those groups, and Also
 * today's Review button its late tasks — over a
 * grid of due dates, follow-ups and planned days around today and each
 * window's edge, for the windows at offsets 0, 7 and 14.
 */

const TODAY = new Date(2026, 10, 25)
const at = (offset: number | null): Date | undefined => (offset == null ? undefined : new Date(2026, 10, 25 + offset, 9))
/** Days around today and the windows' edges (+7, +14, +21). */
const DAYS: readonly (number | null)[] = [null, -3, -2, -1, 0, 1, 2, 5, 6, 7, 8, 12, 13, 14, 15, 16, 20, 21, 22]

function grid(): PersistedTodoItem[] {
  const tasks: PersistedTodoItem[] = []
  let id = 0
  for (const due of DAYS) {
    for (const followup of DAYS) {
      for (const planned of DAYS) {
        tasks.push(makeTodo({ id: ++id, dueDate: at(due), nextFollowupAt: at(followup), doDate: at(planned) }))
      }
    }
  }
  // Completed tasks are never in a group; an Important task with no dates sits in Unplanned.
  tasks.push(makeTodo({ id: ++id, dueDate: at(0), doDate: at(-1), isCompleted: true, completedAt: at(-1) }))
  tasks.push(makeTodo({ id: ++id, doDate: at(0), isCompleted: true, completedAt: at(0) }))
  tasks.push(makeTodo({ id: ++id, important: true }))
  tasks.push(makeTodo({ id: id + 1, important: true, doDate: at(30) }))
  return tasks
}

const settings: FilterSettings = { urgentRange: 3, weekStartsOn: 1, staleAfterDays: 30, oftenDelayedIds: new Set<number>() }
const lookups = todoNameLookups({ assignedPeopleMap: new Map(), assignedTagsMap: new Map(), statuses: [], statusUpdatesByTodo: new Map(), subtasksByTodo: new Map() })

describe('plannerReviewFilter', () => {
  const tasks = grid()
  for (const offset of [0, 7, 14]) {
    it(`keeps the Planner's Today and Delayed for the window at offset ${offset}`, () => {
      const view = plannerView(tasks, { today: TODAY, offset })
      for (const group of ['today', 'delayed'] as const) {
        const criteria = predicateToCriteria(reviewFilterPredicate(plannerReviewFilter(group, offset)))
        const kept = tasks.filter((t) => !t.isCompleted && matchesFilterWithLookups(criteria, t, lookups, TODAY, settings)).map((t) => t.id).sort((a, b) => a - b)
        const shown = view[group].tasks.map((t) => t.id).sort((a, b) => a - b)
        expect(shown.length, group).toBeGreaterThan(0)
        expect(kept, `${group} at offset ${offset}`).toEqual(shown)
      }
    })

    it(`keeps Also today's late tasks, none of those planned for today, for the window at offset ${offset}`, () => {
      const { todayParts } = plannerView(tasks, { today: TODAY, offset })
      const criteria = predicateToCriteria(reviewFilterPredicate(plannerReviewFilter('late', offset)))
      const kept = tasks.filter((t) => !t.isCompleted && matchesFilterWithLookups(criteria, t, lookups, TODAY, settings)).map((t) => t.id).sort((a, b) => a - b)
      const late = todayParts.also.filter((t) => plannerIsLate(t, TODAY)).map((t) => t.id).sort((a, b) => a - b)
      expect(late.length).toBeGreaterThan(0)
      expect(late.length).toBeLessThan(todayParts.also.length)
      expect(kept).toEqual(late)
    })
  }
})
