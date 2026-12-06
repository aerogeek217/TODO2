import { describe, expect, it } from 'vitest'
import { DEFAULT_PRIORITY_CUES, parsePriorityCues, rowSemibold } from '../../utils/priority-cues'

const today = new Date(2026, 10, 5)
const open = { isCompleted: false }

describe('rowSemibold with the default cues', () => {
  const semibold = (todo: Parameters<typeof rowSemibold>[0]) => rowSemibold(todo, DEFAULT_PRIORITY_CUES, today, 3)

  it('a task with no priority, Focus and Urgent: regular', () => {
    expect(semibold(open)).toBe(false)
    expect(semibold({ ...open, focus: true })).toBe(false)
    expect(semibold({ ...open, urgent: true })).toBe(false)
  })

  it('Important is semibold, with another priority too', () => {
    expect(semibold({ ...open, important: true })).toBe(true)
    expect(semibold({ ...open, urgent: true, important: true })).toBe(true)
  })

  it('a completed task never is', () => {
    expect(semibold({ isCompleted: true, urgent: true, important: true })).toBe(false)
  })
})

describe('rowSemibold with other cues', () => {
  const urgentOnly = { focus: { semibold: false }, urgent: { semibold: true }, important: { semibold: false } }

  it('follows what is switched', () => {
    expect(rowSemibold({ ...open, important: true }, urgentOnly, today, 3)).toBe(false)
    expect(rowSemibold({ ...open, urgent: true }, urgentOnly, today, 3)).toBe(true)
  })

  it('urgent only by its due date counts as urgent', () => {
    expect(rowSemibold({ ...open, dueDate: new Date(2026, 10, 6) }, urgentOnly, today, 3)).toBe(true)
    expect(rowSemibold({ ...open, dueDate: new Date(2026, 10, 20) }, urgentOnly, today, 3)).toBe(false)
  })
})

describe('parsePriorityCues', () => {
  it('round-trips', () => {
    expect(parsePriorityCues(JSON.stringify(DEFAULT_PRIORITY_CUES))).toEqual(DEFAULT_PRIORITY_CUES)
  })

  it.each([
    '',
    'nope',
    'null',
    '{}',
    42,
    JSON.stringify({ ...DEFAULT_PRIORITY_CUES, focus: { semibold: 'yes' } }),
    // The shape before v92: each priority's glow beside its semibold.
    JSON.stringify({ focus: { glow: false, semibold: false }, urgent: { glow: true, semibold: false }, important: { glow: true, semibold: true } }),
  ])('refuses %s', (value) => {
    expect(parsePriorityCues(value)).toBeUndefined()
  })
})
