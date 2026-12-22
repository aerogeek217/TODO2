import { describe, expect, it } from 'vitest'
import { dayOf, initialCarriedDates, keyOf, mergeCarriedTaskDates } from '../../../utils/maps/map-dates'

describe('Make a task carried dates', () => {
  it('prefills start as planned and end as due; one alone keeps to its own; undated yields nulls', () => {
    expect(initialCarriedDates(null)).toEqual({ doDate: null, dueDate: null })
    expect(initialCarriedDates({ start: '2026-12-31' })).toEqual({ doDate: '2026-12-31', dueDate: null })
    expect(initialCarriedDates({ end: '2026-12-31' })).toEqual({ doDate: null, dueDate: '2026-12-31' })
    expect(initialCarriedDates({ start: '2026-12-31', end: '2027-01-01' })).toEqual({ doDate: '2026-12-31', dueDate: '2027-01-01' })
  })

  it('lets explicit Quick Add /plan and /due edits win per field while keeping non-overridden carried dates', () => {
    const carried = { doDate: '2026-12-31', dueDate: '2027-01-05' }
    const explicitPlan = dayOf('2027-01-02')
    const mergedPlan = mergeCarriedTaskDates({ doDate: explicitPlan }, carried)
    expect(mergedPlan.doDate && keyOf(mergedPlan.doDate)).toBe('2027-01-02')
    expect(mergedPlan.dueDate && keyOf(mergedPlan.dueDate)).toBe('2027-01-05')

    const explicitDue = dayOf('2027-01-10')
    const mergedDue = mergeCarriedTaskDates({ dueDate: explicitDue }, carried)
    expect(mergedDue.doDate && keyOf(mergedDue.doDate)).toBe('2026-12-31')
    expect(mergedDue.dueDate && keyOf(mergedDue.dueDate)).toBe('2027-01-10')

    // Removed carried dates stay absent unless typed in Quick Add.
    expect(mergeCarriedTaskDates({}, { doDate: null, dueDate: null })).toEqual({})
  })

  it('preserves local calendar dates across year boundaries and daylight saving transitions', () => {
    for (const key of ['2026-12-31', '2027-01-01', '2026-03-08', '2026-03-09', '2026-11-01', '2026-11-02']) {
      const merged = mergeCarriedTaskDates({}, { doDate: key, dueDate: key })
      expect(merged.doDate).toBeInstanceOf(Date)
      expect(merged.dueDate).toBeInstanceOf(Date)
      expect(keyOf(merged.doDate!)).toBe(key)
      expect(keyOf(merged.dueDate!)).toBe(key)
      expect(merged.doDate!.getHours()).toBe(0)
      expect(merged.doDate!.getMinutes()).toBe(0)
    }
  })
})
