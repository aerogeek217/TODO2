import { describe, it, expect } from 'vitest'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
import { normalDates, ownDates, taskDates, isDayKey, type MapDates } from '../../../utils/maps/map-dates'
import { offAxis, openingSpan, placeOnAxis, scrolledStart, spanAt, timelineAxis, timelineChoices, timelineGroups } from '../../../utils/maps/map-timeline'
import { addNode, addTimeline, duplicateMap, moveNode, setNodeDates, setNodeRole, setNodeTask, setTimelineShown, setTimelineSpan } from '../../../utils/maps/map-edits'
import { objectsOf, outlineRows, outlineTop } from '../../../utils/maps/outline'
import { mapAsText } from '../../../utils/maps/map-text'
import { searchMaps } from '../../../utils/maps/map-search'
import { checkLink, linkTargets } from '../../../utils/maps/map-links'
import { canUnfoldAll, unfoldAll } from '../../../utils/maps/fold-all'

/** Dates on items and parts, and the timeline object: what it draws, its edits, and every reader that leaves it out. */

const node = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })

function doc(nodes: MapNode[]): MapDoc {
  return { name: 'M', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: new Date(0), modifiedAt: new Date(0) }
}

const SAMPLE = doc([
  node('A', null, 0, { role: 'part', at: { x: 0, y: 0 }, start: '2027-01-04', end: '2027-02-01', steps: true }),
  node('a1', 'A', 0, { start: '2027-01-05', end: '2027-01-12' }),
  node('a2', 'A', 1),
  node('a3', 'A', 2, { start: '2027-01-20' }),
  node('B', null, 1, { role: 'part', at: { x: 400, y: 0 } }),
  node('Bs', 'B', 0, { role: 'part', text: 'Sub' }),
  node('b1', 'Bs', 0, { taskId: 7 }),
  node('b2', 'B', 1, { start: '2027-01-10' }),
  node('N', null, 2, { at: { x: 0, y: 300 }, start: '2027-01-15' }),
  node('U', null, 3, { start: '2027-01-01' }),
  node('T', null, 4, { role: 'timeline', text: 'Timeline', at: { x: 0, y: 600 } }),
])

const own = (n: MapNode): MapDates | null => (n.id === 'b1' ? { start: '2027-01-08', end: '2027-01-09' } : ownDates(n))
const timelineNode = (d: MapDoc = SAMPLE) => d.nodes.find((n) => n.id === 'T') as MapNode

describe('dates', () => {
  it('reads only real calendar days; one date alone stays a start or an end; an end before its start swaps; the same day is one date', () => {
    expect(isDayKey('2027-02-28')).toBe(true)
    expect(isDayKey('2027-02-30')).toBe(false)
    expect(isDayKey('2027-2-3')).toBe(false)
    expect(normalDates(null, '2027-03-01')).toEqual({ end: '2027-03-01' })
    expect(normalDates('2027-03-01', null)).toEqual({ start: '2027-03-01' })
    expect(ownDates({ end: '2027-03-01' })).toEqual({ end: '2027-03-01' })
    expect(normalDates('2027-03-05', '2027-03-01')).toEqual({ start: '2027-03-01', end: '2027-03-05' })
    expect(normalDates('2027-03-05', '2027-03-05')).toEqual({ start: '2027-03-05' })
    expect(normalDates(null, null)).toBeNull()
  })

  it('a task’s dates are its planned day to its due date; one alone is one day', () => {
    expect(taskDates({ doDate: new Date(2027, 0, 3), dueDate: new Date(2027, 0, 9) })).toEqual({ start: '2027-01-03', end: '2027-01-09' })
    expect(taskDates({ dueDate: new Date(2027, 0, 9) })).toEqual({ end: '2027-01-09' })
    expect(taskDates({})).toBeNull()
  })

  it('setNodeDates: sets, swaps, clears; none for a task item or a timeline', () => {
    let d = setNodeDates(SAMPLE, 'a2', '2027-02-10', '2027-02-01')
    expect(d.nodes.find((n) => n.id === 'a2')).toMatchObject({ start: '2027-02-01', end: '2027-02-10' })
    expect(setNodeDates(d, 'a2', '2027-02-01', '2027-02-10')).toBe(d)
    d = setNodeDates(d, 'a2', null, null)
    expect(d.nodes.find((n) => n.id === 'a2')).toEqual(node('a2', 'A', 1))
    expect(setNodeDates(SAMPLE, 'b1', '2027-01-01', null)).toBe(SAMPLE)
    expect(setNodeDates(SAMPLE, 'T', '2027-01-01', null)).toBe(SAMPLE)
  })

  it('an item made a task drops its own dates; a duplicate keeps every date and the timeline', () => {
    const tasked = setNodeTask(SAMPLE, 'a1', 9)
    expect(tasked.nodes.find((n) => n.id === 'a1')).toEqual(node('a1', 'A', 0, { taskId: 9 }))
    const copy = duplicateMap(SAMPLE, 'Copy', new Date(0))
    expect(copy.nodes.find((n) => n.id === 'a1')).toMatchObject({ start: '2027-01-05', end: '2027-01-12' })
    expect(copy.nodes.find((n) => n.id === 'T')).toMatchObject({ role: 'timeline', at: { x: 0, y: 600 } })
  })
})

describe('the timeline’s rows, groups and range', () => {
  it('lists the dated items of each part in reading order under their part (a sub-part as Part › Sub), then the loose notes; Unsorted and undated items left out', () => {
    const groups = timelineGroups(SAMPLE, timelineNode(), own)
    expect(groups.map((g) => [g.title, g.rows.map((r) => r.node.id), g.dates])).toEqual([
      ['A', ['a1', 'a3'], { start: '2027-01-04', end: '2027-02-01' }],
      ['B › Sub', ['b1'], null],
      ['B', ['b2'], null],
      ['Notes', ['N'], null],
    ])
    // A sequence's numbers.
    expect(groups[0]?.rows.map((r) => r.step)).toEqual([1, 3])
  })

  it('shows only the parts picked; an empty pick has no rows', () => {
    const t = { ...timelineNode(), shows: { parts: ['B'], loose: false } }
    expect(timelineGroups(SAMPLE, t, own).map((g) => g.title)).toEqual(['B › Sub', 'B'])
    expect(timelineGroups(SAMPLE, { ...t, shows: { parts: [], loose: false } }, own)).toEqual([])
    expect(timelineChoices(SAMPLE, t)).toMatchObject({ parts: [{ node: { id: 'A' }, on: false }, { node: { id: 'B' }, on: true }], loose: { on: false } })
  })

  it('the axis runs from the week of the earliest date to the end of the latest’s, at 44 px a week, today on it', () => {
    const groups = timelineGroups(SAMPLE, timelineNode(), own)
    const axis = timelineAxis(groups, new Date(2027, 0, 13), 1)
    if (!axis) throw new Error('no axis')
    // The earliest is Mon 4 Jan 2027 (the part's own start), the latest 1 Feb: five weeks, held to six.
    expect(axis.start).toEqual(new Date(2027, 0, 4))
    expect(axis.weeks).toBe(6)
    expect(axis.width).toBe(264)
    expect(axis.dayLabels).toBe(true)
    expect(axis.todayX).toBeCloseTo(9.5 * (44 / 7))
    expect(axis.months.map((m) => m.label)).toEqual([new Date(2027, 0, 1).toLocaleString(undefined, { month: 'short' }), new Date(2027, 1, 1).toLocaleString(undefined, { month: 'short' })])
    // An end alone is one day, as a start alone is.
    expect(placeOnAxis(axis, { end: '2027-01-05' })).toEqual(placeOnAxis(axis, { start: '2027-01-05' }))
    expect(placeOnAxis(axis, { start: '2027-01-05', end: '2027-01-12' })).toEqual({ x: 44 / 7, w: 8 * (44 / 7) })
    expect(placeOnAxis(axis, { start: '2027-01-20' })).toEqual({ mid: 16.5 * (44 / 7) })
  })

  it('a long range compresses (never under 8 px a week); nothing dated has no axis', () => {
    const long = doc([
      node('P', null, 0, { role: 'part', at: { x: 0, y: 0 } }),
      node('x', 'P', 0, { start: '2027-01-04', end: '2028-12-25' }),
      node('T', null, 1, { role: 'timeline', text: 'T', at: { x: 0, y: 0 } }),
    ])
    const axis = timelineAxis(timelineGroups(long, timelineNode(long), ownDates), new Date(2020, 0, 1), 1)
    expect(axis?.dayLabels).toBe(false)
    expect(axis?.todayX).toBeNull()
    expect(axis && axis.width / axis.weeks).toBe(8)
    expect(timelineAxis([], new Date(), 1)).toBeNull()
  })

  it('no month’s name runs past the axis’s end: fitted, it runs on for the latest date’s month; a month with no room and no date goes unnamed', () => {
    const own = (start: string, end: string) => doc([
      node('P', null, 0, { role: 'part', at: { x: 0, y: 0 } }),
      node('x', 'P', 0, { start, end }),
      node('T', null, 1, { role: 'timeline', text: 'T', at: { x: 0, y: 0 } }),
    ])
    const axisOf = (start: string, end: string, span?: Parameters<typeof timelineAxis>[3]) => {
      const d = own(start, end)
      const axis = timelineAxis(timelineGroups(d, timelineNode(d), ownDates), new Date(2020, 0, 1), 1, span)
      if (!axis) throw new Error('no axis')
      return axis
    }
    const short = (d: Date) => d.toLocaleString(undefined, { month: 'short' })
    // A year that ends just after New Year: 53 weeks, and two more so that 2028 has room.
    const year = axisOf('2027-01-08', '2028-01-08')
    expect(year.weeks).toBe(55)
    expect(year.width).toBe(720)
    expect(year.months.at(-1)?.label).toBe('2028')
    // Held to six weeks, whose last day is Sunday 1 August: nothing is dated in that month, so it is not named.
    const held = axisOf('2027-06-21', '2027-07-10')
    expect(held.weeks).toBe(6)
    expect(held.months.at(-1)?.label).toBe(short(new Date(2027, 6, 1)))
    // Every end over two years, fitted and at each scale: the last name always has its room, the dates are on the axis.
    for (let i = 0; i < 730; i++) {
      const day = new Date(2027, 0, 8 + i)
      const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
      const fit = axisOf('2027-01-08', key)
      expect(fit.width - (fit.months.at(-1)?.x ?? 0)).toBeGreaterThanOrEqual(34)
      // Past the first month, the latest date's month is always named.
      if (i >= 31) expect(fit.months.map((m) => m.label)).toContain(day.getMonth() === 0 ? String(day.getFullYear()) : short(day))
      const at = placeOnAxis(fit, { start: key })
      expect('mid' in at && at.mid < fit.width).toBe(true)
      const moved = axisOf('2027-01-08', '2027-02-01', { scale: 'months', start: key })
      expect(moved.weeks).toBe(45)
      expect(moved.width - (moved.months.at(-1)?.x ?? 0)).toBeGreaterThanOrEqual(34)
    }
  })

  it('a window starts at its first day’s week and runs about 720 px at its scale, whatever the dates', () => {
    const groups = timelineGroups(SAMPLE, timelineNode(), own)
    const today = new Date(2027, 0, 13)
    const weeks = timelineAxis(groups, today, 1, { scale: 'weeks', start: '2027-01-13' })
    expect(weeks).toMatchObject({ start: new Date(2027, 0, 11), weeks: 16, width: 704, dayLabels: true })
    expect(weeks?.todayX).toBeCloseTo(2.5 * (44 / 7))
    expect(timelineAxis(groups, today, 1, { scale: 'months', start: '2027-01-11' })).toMatchObject({ weeks: 45, width: 720, dayLabels: false })
    const quarters = timelineAxis(groups, today, 1, { scale: 'quarters', start: '2027-01-11' })
    expect(quarters).toMatchObject({ weeks: 90, width: 720 })
    // A year's first month is written as the year.
    expect(quarters?.months.map((m) => m.label)).toContain('2028')
    expect(quarters?.months.map((m) => m.label)).not.toContain('2027')
    // A week that starts on Sunday; a window that does not reach today has no line for it; nothing dated has no axis.
    expect(timelineAxis(groups, today, 0, { scale: 'weeks', start: '2027-01-13' })?.start).toEqual(new Date(2027, 0, 10))
    expect(timelineAxis(groups, today, 1, { scale: 'weeks', start: '2027-03-01' })?.todayX).toBeNull()
    expect(timelineAxis([], today, 1, { scale: 'weeks', start: '2027-01-11' })).toBeNull()
  })

  it('dates wholly outside a window are off it on that side', () => {
    // Sixteen weeks from Mon 11 Jan 2027: the last day drawn is Sun 2 May.
    const axis = timelineAxis(timelineGroups(SAMPLE, timelineNode(), own), new Date(2027, 0, 13), 1, { scale: 'weeks', start: '2027-01-11' })
    if (!axis) throw new Error('no axis')
    expect(offAxis(axis, { start: '2027-01-05', end: '2027-01-10' })).toBe('before')
    expect(offAxis(axis, { start: '2027-01-05', end: '2027-01-11' })).toBeNull()
    expect(offAxis(axis, { start: '2027-05-02' })).toBeNull()
    expect(offAxis(axis, { start: '2027-05-03', end: '2027-06-01' })).toBe('after')
  })

  it('a scale picked opens on today when the dates reach round it, else on the first date’s week', () => {
    // The dates shown run from Mon 4 Jan to 1 Feb 2027.
    const groups = timelineGroups(SAMPLE, timelineNode(), own)
    expect(openingSpan(groups, 'months', new Date(2027, 0, 13), 1)).toEqual({ scale: 'months', start: '2027-01-04' })
    expect(openingSpan(groups, 'weeks', new Date(2027, 0, 27), 1)).toEqual({ scale: 'weeks', start: '2027-01-18' })
    expect(openingSpan(groups, 'weeks', new Date(2026, 5, 1), 1)).toEqual({ scale: 'weeks', start: '2027-01-04' })
    expect(openingSpan(groups, 'weeks', new Date(2028, 5, 1), 0)).toEqual({ scale: 'weeks', start: '2027-01-03' })
    expect(openingSpan([], 'weeks', new Date(2027, 0, 13), 1)).toBeNull()
    // Today: the day in the window's second week.
    expect(spanAt('quarters', new Date(2027, 0, 13), 0)).toEqual({ scale: 'quarters', start: '2027-01-03' })
  })

  it('a header dragged moves the window by whole weeks, the dates following the pointer', () => {
    expect(scrolledStart('2027-01-11', -100, 44)).toBe('2027-01-25')
    expect(scrolledStart('2027-01-11', 44, 44)).toBe('2027-01-04')
    expect(scrolledStart('2027-01-11', 20, 44)).toBe('2027-01-11')
    expect(scrolledStart('2027-01-11', 300, 0)).toBe('2027-01-11')
  })
})

describe('the timeline’s edits', () => {
  it('addTimeline places one at the top level, named Timeline, holding nothing', () => {
    const { doc: d, id } = addTimeline(doc([]), { x: 10, y: 20 })
    expect(d.nodes).toEqual([{ id: 'n1', parentId: null, order: 0, role: 'timeline', text: 'Timeline', at: { x: 10, y: 20 } }])
    expect(addNode(d, { parentId: id, text: 'inside' }).id).toBeNull()
  })

  it('Shows: a part off stores the list; every part on again stores none; a part not at the top is refused', () => {
    let d = setTimelineShown(SAMPLE, 'T', { part: 'A' }, false)
    expect(timelineNode(d).shows).toEqual({ parts: ['B'], loose: true })
    d = setTimelineShown(d, 'T', 'loose', false)
    expect(timelineNode(d).shows).toEqual({ parts: ['B'], loose: false })
    d = setTimelineShown(setTimelineShown(d, 'T', { part: 'A' }, true), 'T', 'loose', true)
    expect(timelineNode(d).shows).toBeUndefined()
    expect(setTimelineShown(SAMPLE, 'T', { part: 'Bs' }, false)).toBe(SAMPLE)
  })

  it('a window is set, moved and taken off; the same one changes nothing; only a timeline has one', () => {
    const d = setTimelineSpan(SAMPLE, 'T', { scale: 'months', start: '2027-01-04' })
    expect(timelineNode(d).span).toEqual({ scale: 'months', start: '2027-01-04' })
    expect(setTimelineSpan(d, 'T', { scale: 'months', start: '2027-01-04' })).toBe(d)
    expect(timelineNode(setTimelineSpan(d, 'T', { scale: 'months', start: '2027-01-11' })).span?.start).toBe('2027-01-11')
    expect(timelineNode(setTimelineSpan(d, 'T', null))).not.toHaveProperty('span')
    expect(setTimelineSpan(SAMPLE, 'T', null)).toBe(SAMPLE)
    expect(setTimelineSpan(SAMPLE, 'A', { scale: 'weeks', start: '2027-01-04' })).toBe(SAMPLE)
  })

  it('a timeline never goes into a part or Unsorted, nothing goes into it, and it stays a timeline', () => {
    expect(moveNode(SAMPLE, 'T', { parentId: 'A' })).toBe(SAMPLE)
    expect(moveNode(SAMPLE, 'T', { parentId: null, at: null })).toBe(SAMPLE)
    expect(moveNode(SAMPLE, 'a1', { parentId: 'T' })).toBe(SAMPLE)
    expect(setNodeRole(SAMPLE, 'T', 'part')).toBe(SAMPLE)
    expect(moveNode(SAMPLE, 'T', { parentId: null, at: { x: 5, y: 5 } }).nodes.find((n) => n.id === 'T')?.at).toEqual({ x: 5, y: 5 })
  })
})

describe('what leaves a timeline out', () => {
  it('the outline’s reading order and rows; the canvas lists it apart', () => {
    expect(outlineTop(SAMPLE).placed.map((n) => n.id)).toEqual(['A', 'B', 'N'])
    expect([...outlineRows(SAMPLE).placed, ...outlineRows(SAMPLE).unsorted].map((r) => r.node.id)).not.toContain('T')
    expect(objectsOf(SAMPLE).map((n) => n.id)).toEqual(['T'])
  })

  it('Copy as text leaves a timeline out while search finds it by name', () => {
    expect(mapAsText(SAMPLE, { kinds: [] })).not.toContain('Timeline')
    const hits = searchMaps('timeline', { maps: [{ ...SAMPLE, id: 1 }], openMapId: 1, tasks: [] })
    expect(hits).toEqual([{ kind: 'item', mapId: 1, mapName: 'M', nodeId: 'T', words: 'Timeline', objectKind: 'timeline' }])
  })

  it('addTimeline accepts explicit shows scoping to one box', () => {
    const out = addTimeline(SAMPLE, { x: 500, y: 0 }, 'Part A timeline', { shows: { parts: ['A'], loose: false } })
    expect(out.id).not.toBeNull()
    const created = out.doc.nodes.find((n) => n.id === out.id)
    expect(created).toMatchObject({ role: 'timeline', text: 'Part A timeline', shows: { parts: ['A'], loose: false } })
  })

  it('a line’s ends', () => {
    expect(checkLink(SAMPLE, 'a1', 'T')).toBe('timeline')
    expect(linkTargets(SAMPLE, 'a1').map((n) => n.id)).not.toContain('T')
  })

  it('Expand all leaves a collapsed timeline as it is', () => {
    const folded = doc(SAMPLE.nodes.map((n) => (n.id === 'T' ? { ...n, folded: true as const } : n)))
    expect(canUnfoldAll(folded)).toBe(false)
    expect(unfoldAll(folded)).toBe(folded)
  })
})
