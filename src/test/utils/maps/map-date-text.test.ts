import { describe, expect, it } from 'vitest'
import { keyOf } from '../../../utils/maps/map-dates'
import { readMapDate } from '../../../utils/maps/map-date-text'

const TODAY = new Date(2026, 11, 22)
const read = (text: string, which: 'start' | 'end', dates: { start?: string; end?: string } = {}, today = TODAY) => {
  const out = readMapDate(text, today, which, dates)
  return out.kind === 'date' ? keyOf(out.date) : out.kind
}

describe('readMapDate', () => {
  it('a past day put right stays in its year, so its range stays the right way round', () => {
    const range = { start: '2026-12-09', end: '2026-12-15' }
    expect(read('12/10', 'start', range)).toBe('2026-12-10')
    expect(read('9 Dec', 'start', range)).toBe('2026-12-09')
    expect(read('Dec 14', 'end', range)).toBe('2026-12-14')
    expect(read('3/5', 'start', { start: '2025-03-01' })).toBe('2025-03-05')
  })

  it('one put off goes ahead', () => {
    expect(read('1/18', 'start', { start: '2026-03-01' })).toBe('2027-01-18')
    expect(read('1/5', 'end', { start: '2026-11-20', end: '2026-12-20' })).toBe('2027-01-05')
  })

  it('an end goes after its start', () => {
    expect(read('12/20', 'end', { start: '2026-12-09' })).toBe('2026-12-20')
    expect(read('3/1', 'end', { start: '2025-11-01' })).toBe('2026-03-01')
    expect(read('12/9', 'end', { start: '2026-12-09' })).toBe('2026-12-09')
    expect(read('12/1', 'end', { start: '2025-01-10', end: '2025-01-20' }, new Date(2026, 5, 15))).toBe('2025-12-01')
  })

  it('a first start beside an end is the last one on or before it', () => {
    expect(read('12/1', 'start', { end: '2025-12-20' })).toBe('2025-12-01')
    expect(read('12/30', 'start', { end: '2026-01-05' })).toBe('2025-12-30')
  })

  it('a first date is the next one, and anything else reads as it does in a task', () => {
    expect(read('12/10', 'start')).toBe('2027-12-10')
    const past = { start: '2025-12-09', end: '2025-12-15' }
    expect(read('12/10/26', 'start', past)).toBe('2026-12-10')
    expect(read('fri', 'start', past)).toBe('2026-12-25')
    expect(read('2w', 'end', past)).toBe('2027-01-05')
    expect(read('', 'start', past)).toBe('empty')
    expect(read('soon', 'start', past)).toBe('invalid')
    // The day that is today's, and each probe's own.
    expect(read('12/22', 'start', { start: '2026-12-20' })).toBe('2026-12-22')
    expect(read('6/15', 'start', { start: '2025-06-10' })).toBe('2025-06-15')
    expect(read('6/16', 'start', { start: '2025-06-10' })).toBe('2025-06-16')
  })
})
