import type { MapDoc, MapNode, MapTimelineScale, MapTimelineSpan } from '../../models/maps/map-doc'
import { addDays, dayKey, MS_PER_DAY } from '../date'
import { dayOf, firstDay, lastDay, normalDates, shiftDay, type MapDates } from './map-dates'
import { childrenOf, outlineTop } from './outline'

/**
 * What a timeline on the canvas draws, pure: the dated items of the parts it
 * shows, grouped by the part they are in, and the date axis they sit on.
 */

/** A dated item: its node, its dates, and its number when its parent is a sequence. */
export interface TimelineRow {
  node: MapNode
  dates: MapDates
  step?: number
}

/** A run of rows under the part they are in (`What we have › Helpers`), or under the loose notes. */
export interface TimelineGroup {
  /** Unique in the timeline. */
  key: string
  /** The part's titles from the top, or `Notes`. */
  title: string
  /** The part (null: the loose notes). */
  partId: string | null
  /** The part's own dates, drawn as a bracket on the group's line (on its first run only). */
  dates: MapDates | null
  rows: TimelineRow[]
}

/** The title of the group the loose notes' items are under, and their row in Boxes shown ›. */
export const LOOSE_NOTES = 'Notes'

/** The words a part with none is named by. */
const UNTITLED_PART = 'Box'

/** What Boxes shown › offers: each top-level part in reading order, then the loose notes when the map has any; each on or off. */
export function timelineChoices(doc: Pick<MapDoc, 'nodes'>, timeline: MapNode): { parts: { node: MapNode; on: boolean }[]; loose: { on: boolean } | null } {
  const placed = outlineTop(doc).placed
  const shows = timeline.shows
  const parts = placed.filter((n) => n.role === 'part').map((node) => ({ node, on: shows ? shows.parts.includes(node.id) : true }))
  const hasLoose = placed.some((n) => n.role === 'item')
  return { parts, loose: hasLoose ? { on: shows ? shows.loose : true } : null }
}

/**
 * The groups timeline `timeline` draws: for each top-level part it shows,
 * in reading order, the dated items under it (its sub-parts as groups of
 * their own, `Part › Sub-part`), in the outline's order, whether collapsed
 * or not; then the loose notes' (`Notes`), when shown. `datesOf` gives
 * a node's dates (a task item's are its task's). Items with no dates are not
 * listed; a group with no rows is kept only for its part's own dates.
 */
export function timelineGroups(doc: Pick<MapDoc, 'nodes'>, timeline: MapNode, datesOf: (node: MapNode) => MapDates | null): TimelineGroup[] {
  const { parts, loose } = timelineChoices(doc, timeline)
  const out: TimelineGroup[] = []
  const seen = new Set<string>()
  /** The group runs are appended to: a new run when the part changes. */
  const runFor = (partId: string | null, title: string, dates: MapDates | null): TimelineGroup => {
    const last = out.at(-1)
    if (last && last.partId === partId && last.title === title) return last
    const first = !out.some((g) => g.partId === partId && g.title === title)
    const run: TimelineGroup = { key: `${partId ?? 'loose'}:${out.length}`, title, partId, dates: first ? dates : null, rows: [] }
    out.push(run)
    return run
  }
  const walk = (node: MapNode, path: readonly string[], groupPart: string | null, step?: number) => {
    if (seen.has(node.id)) return
    seen.add(node.id)
    let here: readonly string[] = path
    let part = groupPart
    if (node.role === 'part') {
      here = [...path, node.text.trim() || UNTITLED_PART]
      part = node.id
      runFor(part, here.join(' › '), datesOf(node))
    } else if (node.role === 'item') {
      const dates = datesOf(node)
      if (dates) runFor(part, here.join(' › '), null).rows.push({ node, dates, ...(step !== undefined ? { step } : {}) })
    }
    // Back from a sub-part, what follows is the part's again: a new run under its title.
    childrenOf(doc, node.id).forEach((c, i) => walk(c, here, part, node.steps ? i + 1 : undefined))
  }
  for (const { node, on } of parts) if (on) walk(node, [], null)
  if (loose?.on) {
    for (const note of outlineTop(doc).placed.filter((n) => n.role === 'item')) walk(note, [LOOSE_NOTES], null)
  }
  return out.filter((g) => g.rows.length > 0 || g.dates !== null)
}

/** The date axis: its first day, how many weeks it spans, its scale, and what it labels. */
export interface TimelineAxis {
  /** The first day drawn (a week's first day), local midnight. */
  start: Date
  weeks: number
  /** Width of one day and of the whole axis (px). */
  dayWidth: number
  width: number
  /** Each month's name where its first day is (January's: its year), and the first month's at the start. */
  months: { label: string; x: number }[]
  /** Each week's first day: where, and its day of the month. */
  weeksAt: { x: number; day: number }[]
  /** Whether a week's day is written under its tick (there is room for it). */
  dayLabels: boolean
  /** Where today is (the middle of its day), when it is on the axis. */
  todayX: number | null
}

/** A week's width at most, about three and a half months in 700 px; less for longer ranges, never under `MIN_WEEK`. */
const WEEK_WIDTH = 44
const MIN_WEEK = 8
/** The axis's width the scale aims at before a long range widens it. */
const AXIS_AIM = 720
/** The fewest weeks an axis spans. */
const MIN_WEEKS = 6
/** A week wide enough for its day's number. */
const LABEL_WEEK = 26
/** Room a month's name needs before the next, and the last one before the axis ends. */
const MONTH_ROOM = 34

const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / MS_PER_DAY)

/** The first day of `day`'s week. */
const weekStart = (day: Date, weekStartsOn: 0 | 1) => addDays(day, -((day.getDay() - weekStartsOn + 7) % 7))

/** The scales a timeline's window has, widest week first, as its Scale menu names them: a week's width (px) at each. */
export const TIMELINE_SCALES: readonly { scale: MapTimelineScale; label: string; weekWidth: number }[] = [
  { scale: 'weeks', label: 'Weeks', weekWidth: WEEK_WIDTH },
  { scale: 'months', label: 'Months', weekWidth: 16 },
  { scale: 'quarters', label: 'Quarters', weekWidth: MIN_WEEK },
]

/** A week's width (px) at scale `scale`. */
function scaleWeekWidth(scale: MapTimelineScale): number {
  return TIMELINE_SCALES.find((s) => s.scale === scale)?.weekWidth ?? WEEK_WIDTH
}

/** Every date `groups` draw (rows and the parts' own), sorted. */
function dateKeys(groups: readonly TimelineGroup[]): string[] {
  const keys: string[] = []
  for (const g of groups) {
    if (g.dates) keys.push(firstDay(g.dates), lastDay(g.dates))
    for (const r of g.rows) keys.push(firstDay(r.dates), lastDay(r.dates))
  }
  return keys.sort()
}

/**
 * The axis for `groups`. With no window (`span` absent) it fits them: from
 * the week of the earliest date to the end of the week of the latest (rows
 * and the parts' own dates), at least `MIN_WEEKS`; a week is 44 px while the
 * axis fits in about 720 px, and longer ranges compress down to 8 px a week,
 * so the box never grows absurdly wide. When the latest date's month starts
 * too near the end for its name, it runs on until the name has room. With a
 * window it starts at the week of `span.start` and runs about 720 px at the
 * scale's week (16 weeks, 45, 90), whatever the dates. A last month whose
 * name has no room is not named, so a name never runs past the axis. Null
 * with nothing dated.
 */
export function timelineAxis(groups: readonly TimelineGroup[], today: Date, weekStartsOn: 0 | 1, span?: MapTimelineSpan): TimelineAxis | null {
  const keys = dateKeys(groups)
  if (keys.length === 0) return null
  const first = dayOf(keys[0] ?? '')
  const last = dayOf(keys.at(-1) ?? '')
  const start = weekStart(span ? dayOf(span.start) : first, weekStartsOn)
  const fitted = (n: number) => Math.max(MIN_WEEK, Math.min(WEEK_WIDTH, AXIS_AIM / n))
  let weeks = span ? Math.floor(AXIS_AIM / scaleWeekWidth(span.scale)) : Math.max(MIN_WEEKS, Math.floor(daysBetween(start, last) / 7) + 1)
  if (!span) {
    const lastMonth = daysBetween(start, new Date(last.getFullYear(), last.getMonth(), 1))
    while (lastMonth > 0 && (weeks * 7 - lastMonth) * (fitted(weeks) / 7) < MONTH_ROOM) weeks++
  }
  const weekWidth = span ? scaleWeekWidth(span.scale) : fitted(weeks)
  const dayWidth = weekWidth / 7
  const width = Math.round(weeks * weekWidth)
  const weeksAt = Array.from({ length: weeks }, (_, i) => ({ x: i * weekWidth, day: addDays(start, i * 7).getDate() }))
  const months: { label: string; x: number }[] = []
  const end = addDays(start, weeks * 7)
  const monthName = (d: Date) => d.toLocaleString(undefined, { month: 'short' })
  for (let d = new Date(start.getFullYear(), start.getMonth() + 1, 1); d < end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    // A year's first month is written as the year, so a long or a moved axis says where it is.
    months.push({ label: d.getMonth() === 0 ? String(d.getFullYear()) : monthName(d), x: daysBetween(start, d) * dayWidth })
  }
  if ((months.at(-1)?.x ?? 0) > width - MONTH_ROOM) months.pop()
  // The first month's name at the start, unless the next one starts too near.
  if ((months[0]?.x ?? Infinity) >= MONTH_ROOM) months.unshift({ label: monthName(start), x: 0 })
  const t = daysBetween(start, today)
  return {
    start,
    weeks,
    dayWidth,
    width,
    months,
    weeksAt,
    dayLabels: weekWidth >= LABEL_WEEK,
    todayX: t >= 0 && t < weeks * 7 ? (t + 0.5) * dayWidth : null,
  }
}

/** Where dates `dates` sit on `axis`: a bar's left and width (its last day included), or a single day's middle. */
export function placeOnAxis(axis: TimelineAxis, dates: MapDates): { x: number; w: number } | { mid: number } {
  const a = daysBetween(axis.start, dayOf(firstDay(dates)))
  if (dates.start === undefined || dates.end === undefined) return { mid: (a + 0.5) * axis.dayWidth }
  const b = daysBetween(axis.start, dayOf(dates.end))
  return { x: a * axis.dayWidth, w: (b - a + 1) * axis.dayWidth }
}

/** Which side of `axis` dates `dates` lie wholly off (a window that does not reach them), or null when any day of them is on it. */
export function offAxis(axis: TimelineAxis, dates: MapDates): 'before' | 'after' | null {
  const a = daysBetween(axis.start, dayOf(firstDay(dates)))
  const b = daysBetween(axis.start, dayOf(lastDay(dates)))
  if (b < 0) return 'before'
  return a >= axis.weeks * 7 ? 'after' : null
}

/** A window at scale `scale` with day `day` in its second week: a week of what came before it, the rest ahead. */
export function spanAt(scale: MapTimelineScale, day: Date, weekStartsOn: 0 | 1): MapTimelineSpan {
  return { scale, start: dayKey(addDays(weekStart(day, weekStartsOn), -7)) }
}

/**
 * The window a timeline that fitted its dates opens with at scale `scale`:
 * on today when its dates reach round today, else from its first date's
 * week. Null with nothing dated.
 */
export function openingSpan(groups: readonly TimelineGroup[], scale: MapTimelineScale, today: Date, weekStartsOn: 0 | 1): MapTimelineSpan | null {
  const keys = dateKeys(groups)
  const first = keys[0]
  const last = keys.at(-1)
  if (first === undefined || last === undefined) return null
  const now = dayKey(today)
  if (first <= now && now <= last) return spanAt(scale, today, weekStartsOn)
  return { scale, start: dayKey(weekStart(dayOf(first), weekStartsOn)) }
}

/** A window's first day after its header is dragged `dx` pixels at `weekWidth` pixels a week: whole weeks, the dates following the pointer. */
export function scrolledStart(start: string, dx: number, weekWidth: number): string {
  const weeks = weekWidth > 0 ? Math.round(-dx / weekWidth) : 0
  return weeks === 0 ? start : shiftDay(start, weeks * 7)
}

/** What a drag on a timeline's mark takes: the whole bar (or a one-day diamond), or one of its ends. */
export type TimelineGrip = 'move' | 'start' | 'end'

/**
 * Dates `dates` after a drag of `days` whole days on grip `grip`: the bar
 * (or the diamond) moves both dates; an end moves that date alone, never
 * past the other (an end dragged onto the other leaves one day).
 */
export function draggedDates(dates: MapDates, grip: TimelineGrip, days: number): MapDates {
  if (days === 0) return dates
  // An end alone is one day, moved whole: it stays an end.
  if (dates.start === undefined) return { end: shiftDay(dates.end, days) }
  const end = lastDay(dates)
  if (grip === 'move') {
    const start = shiftDay(dates.start, days)
    return dates.end === undefined ? { start } : { start, end: shiftDay(dates.end, days) }
  }
  if (grip === 'start') {
    const start = shiftDay(dates.start, days)
    return normalDates(start < end ? start : end, end) ?? dates
  }
  const moved = shiftDay(end, days)
  return normalDates(dates.start, moved > dates.start ? moved : dates.start) ?? dates
}

/** The whole days a drag of `dx` pixels covers on an axis `dayWidth` pixels a day. */
export function daysDragged(dx: number, dayWidth: number): number {
  return dayWidth > 0 ? Math.round(dx / dayWidth) : 0
}
