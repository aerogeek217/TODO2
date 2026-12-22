import { describe, it, expect } from 'vitest'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
import { fullDates, rowDates, shiftDay } from '../../../utils/maps/map-dates'
import { daysDragged, draggedDates } from '../../../utils/maps/map-timeline'
import { clampNodeWidth, moveNode, setNodeWidth, setNodesColor } from '../../../utils/maps/map-edits'
import { barPlace } from '../../../utils/maps/canvas-view'

/** The selection bar's place, a node's width, the date mark's words and a timeline mark's drag, pure. */

const node = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })
const doc = (nodes: MapNode[]): MapDoc => ({ name: 'M', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: new Date(0), modifiedAt: new Date(0) })

describe('the date mark’s words', () => {
  const today = new Date(2026, 11, 8)
  it('one day or a range, in the row-date words', () => {
    expect(rowDates({ start: '2026-12-08' }, today, 'relative')).toBe('Today')
    // A range is numeric at both ends, whatever the row-date words.
    expect(rowDates({ start: '2026-12-10', end: '2026-12-22' }, today, 'relative')).toBe('12/10 – 12/22')
    expect(rowDates({ start: '2026-12-10', end: '2026-12-22' }, today, 'numeric')).toBe('12/10 – 12/22')
  })
  it('in full for its tooltip', () => {
    expect(fullDates({ start: '2026-12-09' })).toBe('Dec 9, 2026')
    expect(fullDates({ start: '2026-12-09', end: '2027-01-02' })).toBe('Dec 9, 2026 – Jan 2, 2027')
  })
  it('a day moved by whole days, across a month and a year', () => {
    expect(shiftDay('2026-12-30', 3)).toBe('2027-01-02')
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28')
  })
})

describe('a timeline mark dragged', () => {
  it('the bar moves both dates; a diamond moves as a point', () => {
    expect(draggedDates({ start: '2026-12-01', end: '2026-12-05' }, 'move', 3)).toEqual({ start: '2026-12-04', end: '2026-12-08' })
    expect(draggedDates({ start: '2026-12-01' }, 'move', -2)).toEqual({ start: '2026-11-29' })
    expect(draggedDates({ end: '2026-12-01' }, 'move', -2)).toEqual({ end: '2026-11-29' })
  })
  it('an end moves its date alone, never past the other (onto it: one day)', () => {
    expect(draggedDates({ start: '2026-12-01', end: '2026-12-05' }, 'end', 2)).toEqual({ start: '2026-12-01', end: '2026-12-07' })
    expect(draggedDates({ start: '2026-12-01', end: '2026-12-05' }, 'start', -1)).toEqual({ start: '2026-11-30', end: '2026-12-05' })
    expect(draggedDates({ start: '2026-12-01', end: '2026-12-05' }, 'start', 9)).toEqual({ start: '2026-12-05' })
    expect(draggedDates({ start: '2026-12-01', end: '2026-12-05' }, 'end', -9)).toEqual({ start: '2026-12-01' })
  })
  it('no days: the same dates; days snap to whole days', () => {
    const d = { start: '2026-12-01', end: '2026-12-05' }
    expect(draggedDates(d, 'move', 0)).toBe(d)
    expect(daysDragged(20, 6.25)).toBe(3)
    expect(daysDragged(-2, 6.25)).toBe(-0)
    expect(daysDragged(10, 0)).toBe(0)
  })
})

describe('a node’s width', () => {
  const map = doc([
    node('P', null, 0, { role: 'part', at: { x: 0, y: 0 } }),
    node('a', 'P', 0),
    node('N', null, 1, { at: { x: 300, y: 0 } }),
    node('U', null, 2),
    node('T', null, 3, { role: 'timeline', at: { x: 0, y: 300 } }),
  ])
  it('is held between the limits, a whole number; null takes it off', () => {
    expect(clampNodeWidth(20)).toBe(140)
    expect(clampNodeWidth(5000)).toBe(720)
    expect(clampNodeWidth(300.6)).toBe(301)
    const sized = setNodeWidth(map, 'N', 250.4)
    expect(sized.nodes.find((n) => n.id === 'N')?.width).toBe(250)
    expect(setNodeWidth(sized, 'N', 250)).toBe(sized)
    expect(setNodeWidth(sized, 'N', null).nodes.find((n) => n.id === 'N')?.width).toBeUndefined()
  })
  it('only on a placed part or note: never an item in a part, in Unsorted, or a timeline', () => {
    expect(setNodeWidth(map, 'P', 400).nodes.find((n) => n.id === 'P')?.width).toBe(400)
    for (const id of ['a', 'U', 'T']) expect(setNodeWidth(map, id, 400)).toBe(map)
  })
  it('goes with its place when the node moves into a part', () => {
    const sized = setNodeWidth(map, 'N', 300)
    expect(moveNode(sized, 'N', { parentId: 'P' }).nodes.find((n) => n.id === 'N')?.width).toBeUndefined()
    expect(moveNode(sized, 'N', { parentId: null, at: { x: 9, y: 9 } }).nodes.find((n) => n.id === 'N')?.width).toBe(300)
  })
  it('a color leaves a timeline as it is', () => {
    expect(setNodesColor(map, ['T'], '#123456')).toBe(map)
  })
})

describe('where the selection’s bar floats', () => {
  it('centered just above, clear by the gap', () => {
    expect(barPlace({ left: 400, top: 300, right: 600, bottom: 400 }, 160, 34, 1200, 800, 26)).toEqual({ left: 420, top: 240, below: false })
  })
  it('pinned to the viewport’s top edge when there is no room above, over the thing’s own top; inside the viewport always', () => {
    expect(barPlace({ left: 400, top: 20, right: 600, bottom: 100 }, 160, 34, 1200, 800, 26)).toEqual({ left: 420, top: 8, below: false })
    expect(barPlace({ left: 1150, top: 300, right: 1300, bottom: 400 }, 160, 34, 1200, 800, 10).left).toBe(1032)
    expect(barPlace({ left: -300, top: 300, right: -100, bottom: 400 }, 160, 34, 1200, 800, 10).left).toBe(8)
    expect(barPlace({ left: 0, top: 4, right: 100, bottom: 790 }, 160, 34, 1200, 800, 10).top).toBe(8)
  })
  it('slides left off the Unsorted strip it would lie over; left where it is when clear of it', () => {
    const strip = { left: 984, top: 16, right: 1184, bottom: 300 }
    // A box under the strip's corner: centered, the bar would sit over the strip.
    expect(barPlace({ left: 900, top: 120, right: 1200, bottom: 300 }, 160, 34, 1200, 800, 26, true, strip)).toEqual({ left: 816, top: 60, below: false })
    // Below the strip's foot, or with no strip: where it always was.
    expect(barPlace({ left: 900, top: 400, right: 1200, bottom: 500 }, 160, 34, 1200, 800, 26, true, strip).left).toBe(970)
    expect(barPlace({ left: 900, top: 120, right: 1200, bottom: 300 }, 160, 34, 1200, 800, 26, true, null).left).toBe(970)
    // Never off the viewport's left edge.
    expect(barPlace({ left: 0, top: 120, right: 300, bottom: 300 }, 160, 34, 300, 800, 26, true, { left: 20, top: 0, right: 300, bottom: 800 }).left).toBe(8)
  })
  it('below only for a thing taller than the view', () => {
    expect(barPlace({ left: 0, top: -100, right: 100, bottom: 900 }, 160, 34, 1200, 800, 10)).toEqual({ left: 8, top: 758, below: true })
  })
  it('never over the thing when asked (a row being typed in): below it instead', () => {
    expect(barPlace({ left: 400, top: 20, right: 600, bottom: 44 }, 160, 30, 1200, 800, 6, false)).toEqual({ left: 420, top: 50, below: true })
    expect(barPlace({ left: 400, top: 300, right: 600, bottom: 324 }, 160, 30, 1200, 800, 6, false)).toEqual({ left: 420, top: 264, below: false })
  })
})
