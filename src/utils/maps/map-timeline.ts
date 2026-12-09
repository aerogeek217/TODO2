import type { MapDoc, MapNode } from '../../models/maps/map-doc'
import { addDays, MS_PER_DAY } from '../date'
import { dayOf, normalDates, shiftDay, type MapDates } from './map-dates'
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
  /** The part's titles from the top, or `Loose notes`. */
  title: string
  /** The part (null: the loose notes). */
  partId: string | null
  /** The part's own dates, drawn as a bracket on the group's line (on its first run only). */
  dates: MapDates | null
  rows: TimelineRow[]
}

/** The title of the group the loose notes' items are under, and their row in Shows ›. */
export const LOOSE_NOTES = 'Loose notes'

/** The words a part with none is named by. */
const UNTITLED_PART = 'Part'

/** What Shows › offers: each top-level part in reading order, then the loose notes when the map has any; each on or off. */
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
 * or not; then the loose notes' (`Loose notes`), when shown. `datesOf` gives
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
  /** Each month's name where its first day is (and the first month's at the start). */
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
/** Room a month's name needs before the next. */
const MONTH_ROOM = 34

const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / MS_PER_DAY)

/**
 * The axis for `groups`: from the week of the earliest date to the end of the
 * week of the latest (rows and the parts' own dates), at least `MIN_WEEKS`.
 * A week is 44 px while the axis fits in about 720 px; longer ranges
 * compress down to 8 px a week, so the box never grows absurdly wide. Null
 * with nothing dated.
 */
export function timelineAxis(groups: readonly TimelineGroup[], today: Date, weekStartsOn: 0 | 1): TimelineAxis | null {
  const keys: string[] = []
  for (const g of groups) {
    if (g.dates) keys.push(g.dates.start, g.dates.end ?? g.dates.start)
    for (const r of g.rows) keys.push(r.dates.start, r.dates.end ?? r.dates.start)
  }
  if (keys.length === 0) return null
  keys.sort()
  const first = dayOf(keys[0] ?? '')
  const last = dayOf(keys.at(-1) ?? '')
  const start = addDays(first, -((first.getDay() - weekStartsOn + 7) % 7))
  const weeks = Math.max(MIN_WEEKS, Math.floor(daysBetween(start, last) / 7) + 1)
  const weekWidth = Math.max(MIN_WEEK, Math.min(WEEK_WIDTH, AXIS_AIM / weeks))
  const dayWidth = weekWidth / 7
  const width = Math.round(weeks * weekWidth)
  const weeksAt = Array.from({ length: weeks }, (_, i) => ({ x: i * weekWidth, day: addDays(start, i * 7).getDate() }))
  const months: { label: string; x: number }[] = []
  const end = addDays(start, weeks * 7)
  const monthName = (d: Date) => d.toLocaleString(undefined, { month: 'short' })
  for (let d = new Date(start.getFullYear(), start.getMonth() + 1, 1); d < end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    months.push({ label: monthName(d), x: daysBetween(start, d) * dayWidth })
  }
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
  const a = daysBetween(axis.start, dayOf(dates.start))
  if (dates.end === undefined) return { mid: (a + 0.5) * axis.dayWidth }
  const b = daysBetween(axis.start, dayOf(dates.end))
  return { x: a * axis.dayWidth, w: (b - a + 1) * axis.dayWidth }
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
  const end = dates.end ?? dates.start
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
