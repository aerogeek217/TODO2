import type { MapNode } from '../../models/maps/map-doc'
import { dayKey, formatDateNumeric, formatDateWith, formatRowDate } from '../date'
import type { RowDates } from '../row-dates'

/**
 * The dates of a map's items and parts, pure. A date is a calendar day kept
 * as `YYYY-MM-DD` (`utils/date.dayKey`), so it reads the same in every time
 * zone and goes through the JSON export as it is. A node has a start, an
 * end, or a start and an end after it; one of them alone is a single day.
 */

/** A node's dates: a start and an end on a later day, or one of the two alone (a single day). */
export type MapDates = { start: string; end?: string } | { start?: undefined; end: string }

/** The first day of `dates` (an end alone: that day). */
export function firstDay(dates: MapDates): string {
  return dates.start === undefined ? dates.end : dates.start
}

/** The last day of `dates`. */
export function lastDay(dates: MapDates): string {
  return dates.start === undefined ? dates.end : dates.end ?? dates.start
}

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/

/** What to try, said where typed text is no date: in a table's date cell, and for a date filled or pasted into one. */
export const DATE_TEXT_HINT = 'Try 2w, fri, 1/18 or Jan 18'

/** Whether `v` is a real calendar day as `YYYY-MM-DD` (not `2026-02-30`). */
export function isDayKey(v: unknown): v is string {
  if (typeof v !== 'string') return false
  const m = DAY_KEY.exec(v)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(y, mo - 1, d)
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d
}

/** The local midnight of day `key` (a `YYYY-MM-DD` that reads). */
export function dayOf(key: string): Date {
  const [y = 1970, m = 1, d = 1] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Day `date` as stored. */
export function keyOf(date: Date): string {
  return dayKey(date)
}

/**
 * Two dates as stored: one alone stays what it is; an end before its start
 * swaps with it; an end on the start's own day is dropped. Null: no dates.
 */
export function normalDates(start: string | null | undefined, end: string | null | undefined): MapDates | null {
  const a = start ?? null
  const b = end ?? null
  if (a === null) return b === null ? null : { end: b }
  if (b === null) return { start: a }
  if (a === b) return { start: a }
  return a < b ? { start: a, end: b } : { start: b, end: a }
}

/** Node `node`'s own dates, or null. */
export function ownDates(node: Pick<MapNode, 'start' | 'end'>): MapDates | null {
  return normalDates(node.start, node.end)
}

/**
 * Day `key` in the user's row-date words (Settings' row dates: `Today`,
 * `Sat`, `12/29`), as a task row writes its dates, but with its year when
 * that is not this one (`06/10/2024`): a map lays out what is long past too.
 */
export function rowDay(key: string, today: Date, mode: RowDates): string {
  const day = dayOf(key)
  const words = formatRowDate(day, today, mode)
  return day.getFullYear() !== today.getFullYear() && words === formatDateNumeric(day) ? `${words}/${day.getFullYear()}` : words
}

/** What a table's Start or End cell (`key`) says for a row dated `dates`, in the user's row-date words; blank with no such date. */
export function dateCellText(dates: MapDates | undefined, key: 'start' | 'end', today: Date, mode: RowDates): string {
  const day = dates?.[key]
  return day === undefined ? '' : rowDay(day, today, mode)
}

/**
 * Dates `dates` in the user's row-date words: one day (`Thu`, `12/29`), or a
 * range, numeric at both ends whatever the words (`12/09 – 12/22`), so its
 * two ends read alike.
 */
export function rowDates(dates: MapDates, today: Date, mode: RowDates): string {
  if (dates.start === undefined || dates.end === undefined) return rowDay(firstDay(dates), today, mode)
  return `${rowDay(dates.start, today, 'numeric')} – ${rowDay(dates.end, today, 'numeric')}`
}

/** Dates `dates` in full, for a tooltip: `Dec 9, 2026`, or `Dec 9, 2026 – Dec 22, 2026`. */
export function fullDates(dates: MapDates): string {
  const full = (key: string) => formatDateWith(dayOf(key), { month: 'short', day: 'numeric', year: 'numeric' })
  return dates.start === undefined || dates.end === undefined ? full(firstDay(dates)) : `${full(dates.start)} – ${full(dates.end)}`
}

/** Day `key` moved by `days` (a calendar day, any time zone). */
export function shiftDay(key: string, days: number): string {
  const d = dayOf(key)
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days))
}

/**
 * A task's dates as its item draws them: its planned day its start, its due
 * date its end; one of them alone is a single day.
 */
export function taskDates(task: { doDate?: Date; dueDate?: Date }): MapDates | null {
  return normalDates(task.doDate ? keyOf(task.doDate) : null, task.dueDate ? keyOf(task.dueDate) : null)
}

/** Carried task dates (`YYYY-MM-DD` local calendar days) prepared when converting a dated map item into a task. */
export interface CarriedTaskDates {
  doDate: string | null
  dueDate: string | null
}

/** Prefills carried task dates from a map item's own dates: start -> planned, end -> due (one alone: that one). */
export function initialCarriedDates(dates: MapDates | null): CarriedTaskDates {
  if (!dates) return { doDate: null, dueDate: null }
  return { doDate: dates.start ?? null, dueDate: dates.end ?? null }
}

/**
 * Combines carried map dates with Quick Add's resolved dates. Explicit `/plan`
 * or `/due` edits in Quick Add always win per field. Carried `YYYY-MM-DD` keys
 * become local-midnight `Date`s via `dayOf`, preserving local calendar days
 * across year boundaries and daylight saving changes.
 */
export function mergeCarriedTaskDates(
  resolved: { doDate?: Date; dueDate?: Date },
  carried?: CarriedTaskDates | null,
): { doDate?: Date; dueDate?: Date } {
  const doDate = resolved.doDate ?? (carried?.doDate && isDayKey(carried.doDate) ? dayOf(carried.doDate) : undefined)
  const dueDate = resolved.dueDate ?? (carried?.dueDate && isDayKey(carried.dueDate) ? dayOf(carried.dueDate) : undefined)
  return {
    ...(doDate !== undefined ? { doDate } : {}),
    ...(dueDate !== undefined ? { dueDate } : {}),
  }
}
