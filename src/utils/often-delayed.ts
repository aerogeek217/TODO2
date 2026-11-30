import { formatDateWith } from './date'

/**
 * Often delayed: an open task with "Often delayed after" (Settings › Tasks ›
 * Rules) or more slips since its last success, looking back as far as the
 * week load (`services/stats/often-delayed` has the rule). Here: the
 * setting's bounds, its stored form and the row's tooltip line.
 */

/** A task is often delayed after this many slips, by default. */
export const DEFAULT_OFTEN_DELAYED_AFTER = 3

/** The largest threshold the setting takes. */
export const OFTEN_DELAYED_AFTER_MAX = 20

/** One often delayed task: its slips since its last success, and the day of the first of them. */
export interface OftenDelayed {
  count: number
  /** The day (local midnight) the first counted slip's date was on. */
  since: Date
}

/** Whether `n` is a threshold the setting takes: a whole number 0–20 (0 = off). */
export function isOftenDelayedAfter(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= OFTEN_DELAYED_AFTER_MAX
}

/** The stored threshold (a whole number 0–20, as text); `undefined` when it isn't one. */
export function parseOftenDelayedAfter(value: string): number | undefined {
  if (!/^(0|[1-9]\d?)$/.test(value)) return undefined
  const n = Number(value)
  return isOftenDelayedAfter(n) ? n : undefined
}

/** The row's tooltip line: `Delayed 4 times since Nov 3` (with the year when it isn't `today`'s). */
export function oftenDelayedLine(d: OftenDelayed, today: Date): string {
  const sameYear = d.since.getFullYear() === today.getFullYear()
  const when = formatDateWith(d.since, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })
  return `Delayed ${d.count === 1 ? 'once' : `${d.count} times`} since ${when}`
}
