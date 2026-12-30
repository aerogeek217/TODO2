import { describe, it, expect } from 'vitest'
import { makeTodo } from '../helpers'
import type { PersistedTodoItem } from '../../models'
import {
  NO_PRIORITY_KEY,
  priorityGroupKey,
  priorityGroupsOf,
  resolvePriorityDrop,
  type PriorityGroupContext,
} from '../../utils/priority-groups'

const today = new Date(2026, 0, 12)
const ctx: PriorityGroupContext = { today, urgentRange: 3 }
const URGENT = priorityGroupKey('urgent')
const IMPORTANT = priorityGroupKey('important')

function task(over: Partial<PersistedTodoItem> = {}): PersistedTodoItem {
  return makeTodo({ id: 7, title: 'Plan', ...over })
}

describe('priorityGroupsOf', () => {
  it('lists the groups in order; Urgent by due date counts; none = No priority', () => {
    expect(priorityGroupsOf(task({ urgent: true, important: true }), ctx)).toEqual(['urgent', 'important'])
    expect(priorityGroupsOf(task({ dueDate: new Date(2026, 0, 13) }), ctx)).toEqual(['urgent'])
    expect(priorityGroupsOf(task(), ctx)).toEqual([])
  })

  it('a completed task keeps its flags’ groups', () => {
    expect(priorityGroupsOf(task({ important: true, isCompleted: true }), ctx)).toEqual(['important'])
  })
})

describe('resolvePriorityDrop', () => {
  it('into a marker group sets its flag and clears the source group’s flag', () => {
    const drop = resolvePriorityDrop(task({ urgent: true }), URGENT, IMPORTANT, ctx)
    expect(drop).toEqual({ kind: 'write', flags: { urgent: false, important: true }, description: 'Marked not urgent, important · Plan' })
  })

  it('out of No priority clears nothing', () => {
    expect(resolvePriorityDrop(task(), NO_PRIORITY_KEY, IMPORTANT, ctx)).toMatchObject({ kind: 'write', flags: { important: true } })
  })

  it('into No priority clears both flags (only the ones set are written)', () => {
    const drop = resolvePriorityDrop(task({ urgent: true, important: true }), IMPORTANT, NO_PRIORITY_KEY, ctx)
    expect(drop).toMatchObject({ kind: 'write', flags: { urgent: false, important: false } })
  })

  it('out of Urgent is refused while the due date keeps the task urgent, with why', () => {
    const due = task({ urgent: true, dueDate: new Date(2026, 0, 13) })
    expect(resolvePriorityDrop(due, URGENT, IMPORTANT, ctx)).toEqual({
      kind: 'refused',
      lines: [
        'Can’t move to Important',
        expect.stringMatching(/^Plan is due .+, within 3 days, so it counts as urgent\.$/),
        'Change its due date or the due-soon range first.',
      ],
    })
    const overdue = task({ dueDate: new Date(2026, 0, 10) })
    expect(resolvePriorityDrop(overdue, URGENT, IMPORTANT, ctx)).toMatchObject({
      kind: 'refused',
      lines: ['Can’t move to Important', expect.stringMatching(/^Plan is overdue \(.+\), so it counts as urgent\.$/), expect.any(String)],
    })
  })

  it('into No priority is refused while the due date keeps the task urgent', () => {
    const due = task({ important: true, dueDate: today })
    expect(resolvePriorityDrop(due, IMPORTANT, NO_PRIORITY_KEY, ctx)).toMatchObject({
      kind: 'refused',
      lines: ['Can’t move to No priority', 'Plan is due today, so it counts as urgent.', expect.any(String)],
    })
  })

  it('the due date doesn’t block a drop out of another group', () => {
    const due = task({ important: true, dueDate: today })
    expect(resolvePriorityDrop(due, IMPORTANT, URGENT, ctx)).toMatchObject({ kind: 'write', flags: { important: false, urgent: true } })
  })

  it('nothing to do: same group, unknown keys, flags already so', () => {
    expect(resolvePriorityDrop(task({ urgent: true }), URGENT, URGENT, ctx)).toBeNull()
    expect(resolvePriorityDrop(task(), 'tag-1', IMPORTANT, ctx)).toBeNull()
  })
})
