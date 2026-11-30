import { describe, expect, it } from 'vitest'
import { oftenDelayedReviewFilter } from '../../services/review'
import {
  DEFAULT_OFTEN_DELAYED_AFTER, OFTEN_DELAYED_AFTER_MAX, isOftenDelayedAfter, oftenDelayedLine, parseOftenDelayedAfter,
} from '../../utils/often-delayed'

/** "Often delayed after": its bounds and stored form; the row's tooltip line; the review it opens. */

describe('Often delayed after', () => {
  it('takes a whole number 0–20, 3 by default', () => {
    expect(DEFAULT_OFTEN_DELAYED_AFTER).toBe(3)
    expect(OFTEN_DELAYED_AFTER_MAX).toBe(20)
    expect([0, 1, 3, 20].every(isOftenDelayedAfter)).toBe(true)
    expect([-1, 21, 2.5, Number.NaN, '3'].some(isOftenDelayedAfter)).toBe(false)
  })

  it('reads its stored text, refusing anything else', () => {
    expect(parseOftenDelayedAfter('0')).toBe(0)
    expect(parseOftenDelayedAfter('20')).toBe(20)
    for (const bad of ['21', '03', '-1', '2.5', '', 'three']) expect(parseOftenDelayedAfter(bad), bad).toBeUndefined()
  })
})

describe('oftenDelayedLine', () => {
  const today = new Date(2026, 10, 30)
  it('says how many times since when, the year only when it isn’t this one', () => {
    expect(oftenDelayedLine({ count: 4, since: new Date(2026, 10, 3) }, today)).toBe('Delayed 4 times since Nov 3')
    expect(oftenDelayedLine({ count: 1, since: new Date(2026, 10, 3) }, today)).toBe('Delayed once since Nov 3')
    expect(oftenDelayedLine({ count: 5, since: new Date(2025, 11, 29) }, new Date(2026, 0, 5))).toBe('Delayed 5 times since Dec 29, 2025')
  })
})

describe('oftenDelayedReviewFilter', () => {
  it('reviews `often delayed`, open tasks only', () => {
    expect(oftenDelayedReviewFilter()).toEqual({ expression: { kind: 'oftenDelayed' }, showCompleted: false })
  })
})
