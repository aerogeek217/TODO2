import { describe, expect, it } from 'vitest'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
import { groupIntoPart, noteUnderPrevious, nudgePlaces, putInUnsorted, setPlaces } from '../../../utils/maps/canvas-edits'
import { outlineRows, outlineTop } from '../../../utils/maps/outline'
import { fitView, readView, stepZoom, toCanvas, zoomAround } from '../../../utils/maps/canvas-view'

const AT = new Date('2026-12-01T09:00:00Z')
const doc = (nodes: MapNode[]): MapDoc => ({ name: 'M', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: AT, modifiedAt: AT })
const top = (id: string, order: number, at: { x: number; y: number } | undefined, role: MapNode['role'] = 'item'): MapNode =>
  ({ id, parentId: null, order, role, text: id, ...(at ? { at } : {}) })

describe('setPlaces', () => {
  it('moves placed top-level nodes only, and returns the same map when nothing changes', () => {
    const d = doc([top('a', 0, { x: 0, y: 0 }, 'part'), top('u', 1, undefined)])
    expect(setPlaces(d, new Map([['a', { x: 0, y: 0 }]]))).toBe(d)
    expect(setPlaces(d, new Map([['u', { x: 5, y: 5 }]]))).toBe(d)
    const next = setPlaces(d, new Map([['a', { x: 10, y: 20 }]]))
    expect(next.nodes.find((n) => n.id === 'a')?.at).toEqual({ x: 10, y: 20 })
  })
})

describe('nudgePlaces', () => {
  it('moves the placed top-level nodes named, parts, notes and timelines alike, and nothing else', () => {
    const d = doc([top('p', 0, { x: 0, y: 0 }, 'part'), top('n', 1, { x: 100, y: 50 }), top('t', 2, { x: 400, y: 0 }, 'timeline'), top('u', 3, undefined), top('far', 4, { x: 900, y: 900 })])
    const next = nudgePlaces(d, ['p', 'n', 't', 'u'], 8, -32)
    expect(next.nodes.map((n) => n.at)).toEqual([{ x: 8, y: -32 }, { x: 108, y: 18 }, { x: 408, y: -32 }, undefined, { x: 900, y: 900 }])
  })

  it('returns the same map for no move, or nothing placed named', () => {
    const d = doc([top('p', 0, { x: 0, y: 0 }, 'part'), top('u', 1, undefined)])
    expect(nudgePlaces(d, ['p'], 0, 0)).toBe(d)
    expect(nudgePlaces(d, ['u', 'gone'], 8, 0)).toBe(d)
  })
})

describe('noteUnderPrevious', () => {
  it('makes a note an item under the note before it in reading order, last among its items, with its own items', () => {
    const d = doc([
      top('a', 0, { x: 100, y: 100 }), { id: 'a1', parentId: 'a', order: 0, role: 'item', text: 'a1' },
      top('b', 1, { x: 100, y: 200 }), { id: 'b1', parentId: 'b', order: 0, role: 'item', text: 'b1' },
    ])
    const next = noteUnderPrevious(d, 'b')
    const b = next.nodes.find((n) => n.id === 'b')
    expect(b).toMatchObject({ parentId: 'a', order: 1, role: 'item' })
    expect(b?.at).toBeUndefined()
    expect(next.nodes.find((n) => n.id === 'b1')?.parentId).toBe('b')
  })

  it('does nothing after a part, for the first note, or for a part', () => {
    const d = doc([top('p', 0, { x: 0, y: 0 }, 'part'), top('n', 1, { x: 0, y: 200 }), top('q', 2, { x: 0, y: 400 }, 'part')])
    expect(noteUnderPrevious(d, 'n')).toBe(d)
    const one = doc([top('n', 0, { x: 0, y: 0 })])
    expect(noteUnderPrevious(one, 'n')).toBe(one)
    expect(noteUnderPrevious(d, 'q')).toBe(d)
  })
})

describe('groupIntoPart', () => {
  it('makes a part where the notes sat, holding them in reading order', () => {
    const d = doc([top('n2', 0, { x: 300, y: 0 }), top('n1', 1, { x: 100, y: 10 }), top('n3', 2, { x: 100, y: 200 }), top('p', 3, { x: 900, y: 0 }, 'part')])
    const out = groupIntoPart(d, ['n3', 'n2', 'n1', 'p'])
    expect(out.id).not.toBeNull()
    const part = out.doc.nodes.find((n) => n.id === out.id)
    expect(part).toMatchObject({ role: 'part', parentId: null, text: '', at: { x: 100, y: 0 } })
    const kids = out.doc.nodes.filter((n) => n.parentId === out.id).sort((a, b) => a.order - b.order)
    expect(kids.map((k) => k.id)).toEqual(['n1', 'n2', 'n3'])
    expect(kids.every((k) => k.at === undefined)).toBe(true)
    // The part named among them is left out.
    expect(out.doc.nodes.find((n) => n.id === 'p')?.parentId).toBeNull()
  })

  it('refuses with no note named', () => {
    const d = doc([top('p', 0, { x: 0, y: 0 }, 'part')])
    expect(groupIntoPart(d, ['p'])).toEqual({ doc: d, id: null })
  })
})

describe('putInUnsorted', () => {
  it('puts a node at a place in Unsorted’s list, without its place on the canvas', () => {
    const d = doc([top('a', 0, { x: 0, y: 0 }), top('u1', 1, undefined), top('u2', 2, undefined)])
    const next = putInUnsorted(d, 'a', 1)
    expect(outlineTop(next).unsorted.map((n) => n.id)).toEqual(['u1', 'a', 'u2'])
    expect(putInUnsorted(d, 'a', 9).nodes.length).toBe(3)
    expect(outlineTop(putInUnsorted(d, 'a', 9)).unsorted.map((n) => n.id)).toEqual(['u1', 'u2', 'a'])
    expect(outlineTop(putInUnsorted(d, 'a', 0)).unsorted.map((n) => n.id)).toEqual(['a', 'u1', 'u2'])
  })
})

describe('outline order read off the canvas, with real box sizes', () => {
  it('reads boxes of unequal height row by row, left to right', () => {
    // The dev seed's places: two columns of boxes of unequal heights, then two notes.
    const d = doc([
      top('ask', 0, { x: 28, y: 24 }, 'part'),
      top('how', 1, { x: 600, y: 44 }, 'part'),
      top('now', 2, { x: 52, y: 196 }, 'part'),
      top('plan', 3, { x: 648, y: 330 }, 'part'),
      top('l1', 4, { x: 690, y: 590 }),
      top('l2', 5, { x: 930, y: 650 }),
    ])
    expect(outlineRows(d).placed.map((r) => r.node.id)).toEqual(['ask', 'how', 'now', 'plan', 'l1', 'l2'])
  })

  it('a part moved to the left of another reads before it', () => {
    const d = doc([top('a', 0, { x: 0, y: 0 }, 'part'), top('b', 1, { x: 400, y: 10 }, 'part')])
    const moved = setPlaces(d, new Map([['b', { x: -400, y: 20 }]]))
    expect(outlineRows(moved).placed.map((r) => r.node.id)).toEqual(['b', 'a'])
  })
})

describe('canvas view', () => {
  it('zooms around a point, keeping what is under it', () => {
    const v = zoomAround({ x: 10, y: 20, zoom: 1 }, { x: 110, y: 120 }, 2)
    expect(toCanvas(v, { x: 110, y: 120 })).toEqual({ x: 100, y: 100 })
    expect(v.zoom).toBe(2)
  })

  it('clamps, steps and fits', () => {
    expect(zoomAround({ x: 0, y: 0, zoom: 1 }, { x: 0, y: 0 }, 10).zoom).toBe(2)
    expect(zoomAround({ x: 0, y: 0, zoom: 1 }, { x: 0, y: 0 }, Number.NaN).zoom).toBe(1)
    expect(stepZoom(1, 1)).toBe(1.1)
    expect(stepZoom(1, -1)).toBe(0.9)
    expect(stepZoom(2, 1)).toBe(2)
    const f = fitView({ x: 0, y: 0, w: 2000, h: 1000 }, 1064, 564)
    expect(f.zoom).toBe(0.5)
    expect(fitView(null, 100, 100)).toEqual({ x: 0, y: 0, zoom: 1 })
    expect(fitView({ x: 0, y: 0, w: 10, h: 10 }, 1000, 1000).zoom).toBe(1)
  })

  it('reads a stored view back, or nothing', () => {
    expect(readView({ x: 1, y: 2, zoom: 9 })).toEqual({ x: 1, y: 2, zoom: 2 })
    expect(readView({ x: 'a', y: 2, zoom: 1 })).toBeNull()
    expect(readView(null)).toBeNull()
  })
})
