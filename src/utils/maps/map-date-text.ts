import { parseFollowupInput } from '../followup'
import { dayOf, type MapDates } from './map-dates'

/**
 * A date typed on a map: what the task details' date fields take (`2w`,
 * `fri`, `1/18`, `Jan 18`), but for a day typed without a year. There it is
 * the next one, as a follow-up is ahead; a map lays out what is past too,
 * so here it is the one nearest to what the item says already. Pure.
 */

type Typed = ReturnType<typeof parseFollowupInput>

/** Days on which a day with no year reads one way ahead and another behind (two, for the one that is that day). */
const PROBES = [new Date(2023, 5, 15), new Date(2023, 5, 16)]

/** Whether `text` names a day and no year (`12/9`, `9 Dec`), not `fri`, `2w` or `12/9/26`. */
function namesNoYear(text: string): boolean {
  return PROBES.some((day) => {
    const [ahead, behind] = [parseFollowupInput(text, day, 'future'), parseFollowupInput(text, day, 'past')]
    return ahead.kind === 'date' && behind.kind === 'date' && ahead.date.getTime() !== behind.date.getTime()
  })
}

/**
 * `text` typed as the `which` of a thing dated `dates`. A day with no year:
 *
 * - over a date: in the year that brings it nearest to that date or to
 *   today, so a past day put right stays past and one put off goes ahead;
 *   an end that would fall in a year before the start's is the first after
 *   the start;
 * - a first end: the first on or after the start;
 * - a first start: the next one, or beside an end the last on or before it.
 */
export function readMapDate(text: string, today: Date, which: 'start' | 'end', dates: Partial<MapDates> | null | undefined): Typed {
  const typed = parseFollowupInput(text, today, 'future')
  const own = dates?.[which]
  const end = which === 'start' && dates?.end !== undefined ? dayOf(dates.end) : undefined
  const start = which === 'end' && dates?.start !== undefined ? dayOf(dates.start) : undefined
  if (typed.kind !== 'date' || (own === undefined && !start && !end) || !namesNoYear(text)) return typed
  const { date } = typed
  const inYear = (year: number): Date[] => {
    const d = new Date(year, date.getMonth(), date.getDate())
    // Feb 29, in the years that have one.
    return d.getMonth() === date.getMonth() ? [d] : []
  }
  const years = (around: Date) => [-1, 0, 1, 2, 3, 4].flatMap((n) => inYear(around.getFullYear() + n))
  const afterStart = start && years(start).find((d) => d >= start)
  if (own === undefined) return { ...typed, date: afterStart ?? (end && years(end).findLast((d) => d <= end)) ?? date }
  const near = [dayOf(own), today]
  const off = (d: Date) => Math.min(...near.map((n) => Math.abs(d.getTime() - n.getTime())))
  const nearest = near.flatMap(years).reduce((best, d) => (off(d) < off(best) || (off(d) === off(best) && d > best) ? d : best), date)
  return { ...typed, date: start && afterStart && nearest < start && nearest.getFullYear() < start.getFullYear() ? afterStart : nearest }
}
