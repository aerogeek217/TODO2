import { describe, it, expect } from 'vitest'
import { linkShape } from '../../../utils/maps/link-path'

const ends = (lx: number, rx: number, y: number, edge?: number) => ({ left: { x: lx, y }, right: { x: rx, y }, ...(edge !== undefined ? { edge } : {}) })

describe('linkShape', () => {
  it('leaves past the words and lands on the left of an item to the right, flat at both ends', () => {
    const s = linkShape(ends(0, 100, 50), ends(300, 420, 150))
    expect(s.start).toEqual({ x: 100, y: 50 })
    expect(s.end).toEqual({ x: 300, y: 150 })
    expect(s.d).toBe('M100 50C200 50 200 150 300 150')
    expect(s.middle).toEqual({ x: 200, y: 100 })
    // The head points right, into the item.
    expect(s.head).toBe('M293 145.5L300 150L293 154.5')
  })

  it('leaves from the left and lands past the words of an item wholly to the left', () => {
    const s = linkShape(ends(500, 600, 0), ends(100, 200, 0))
    expect(s.start).toEqual({ x: 500, y: 0 })
    expect(s.end).toEqual({ x: 200, y: 0 })
    expect(s.head).toBe('M207 -4.5L200 0L207 4.5')
  })

  it('loops out to the right, past both rows, between items one above the other', () => {
    const s = linkShape(ends(10, 120, 0, 200), ends(10, 160, 100, 200))
    expect(s.start).toEqual({ x: 120, y: 0 })
    expect(s.end).toEqual({ x: 160, y: 100 })
    // The loop's middle clears the rows' edge.
    expect(s.middle.x).toBeCloseTo(200 + 12 + 15)
    expect(s.pointAt(0)).toEqual(s.start)
    expect(s.pointAt(1)).toEqual(s.end)
  })

  /** A box or a note: its four sides, `w` × `h` at `x`, `y` (its left and right by its middle here). */
  const box = (x: number, y: number, w: number, h: number) => ({
    left: { x, y: y + h / 2 },
    right: { x: x + w, y: y + h / 2 },
    top: { x: x + w / 2, y },
    bottom: { x: x + w / 2, y: y + h },
  })

  it('between two boxes one wholly above the other: from the bottom of the upper to the top of the lower, a head pointing down', () => {
    const s = linkShape(box(0, 0, 200, 100), box(20, 300, 200, 100))
    expect([s.fromSide, s.toSide]).toEqual(['bottom', 'top'])
    expect(s.start).toEqual({ x: 100, y: 100 })
    expect(s.end).toEqual({ x: 120, y: 300 })
    expect(s.head).toBe('M115.5 293L120 300L124.5 293')
    // Upward the other way.
    expect(linkShape(box(20, 300, 200, 100), box(0, 0, 200, 100)).fromSide).toBe('top')
  })

  it('keeps sides wherever they were dropped, leaving each straight out of its side', () => {
    const s = linkShape(box(0, 0, 200, 100), box(400, 0, 200, 100), { from: 'top', to: 'bottom' })
    expect([s.fromSide, s.toSide]).toEqual(['top', 'bottom'])
    expect(s.start).toEqual({ x: 100, y: 0 })
    expect(s.end).toEqual({ x: 500, y: 100 })
    // Leaves upward, arrives travelling up into the bottom.
    expect(s.d.startsWith('M100 0C100 -')).toBe(true)
    expect(s.head).toBe('M495.5 107L500 100L504.5 107')
  })

  it('one side kept: the other end takes its side nearest it', () => {
    const s = linkShape(box(0, 0, 200, 100), box(0, 400, 200, 100), { from: 'right' })
    expect(s.fromSide).toBe('right')
    // The lower box's top is nearer the upper's right side than its own right is.
    expect(s.toSide).toBe('top')
    const t = linkShape(box(0, 0, 200, 100), box(500, 0, 200, 100), { to: 'top' })
    expect(t.toSide).toBe('top')
    expect(t.fromSide).toBe('right')
  })

  it('a kept side facing away from the other end is drawn as if none were asked: never back through its own box', () => {
    // The lower box's bottom, its line dropped on the box wholly above it: from its top to the upper's bottom.
    const lower = box(0, 300, 200, 100)
    const upper = box(20, 0, 200, 100)
    const s = linkShape(lower, upper, { from: 'bottom' })
    expect([s.fromSide, s.toSide]).toEqual(['top', 'bottom'])
    expect(s.start).toEqual({ x: 100, y: 300 })
    // No point of the curve is inside the lower box below its top edge.
    for (let t = 0; t <= 1; t += 0.05) expect(s.pointAt(t).y).toBeLessThanOrEqual(300.001)
    // The same at the far end: the upper's top kept, it faces away from the lower box.
    expect(linkShape(lower, upper, { to: 'top' }).toSide).toBe('bottom')
    // A right side with the other wholly to the left: left to right instead.
    expect(linkShape(box(400, 0, 200, 100), box(0, 0, 200, 100), { from: 'right' }).fromSide).toBe('left')
    // A side that faces the other end is kept.
    expect(linkShape(lower, upper, { from: 'left' }).fromSide).toBe('left')
    // Both sides chosen (each dropped on a handle) are kept whatever.
    const both = linkShape(lower, upper, { from: 'bottom', to: 'top' })
    expect([both.fromSide, both.toSide]).toEqual(['bottom', 'top'])
  })

  it('an item has no top or bottom: a side it has not is chosen as if none were asked', () => {
    const s = linkShape(ends(0, 100, 50), ends(300, 420, 150), { from: 'top' })
    expect([s.fromSide, s.toSide]).toEqual(['right', 'left'])
    expect(s.d).toBe('M100 50C200 50 200 150 300 150')
  })

  it('draws a head at its start pointing into the node it leaves, for heads at both ends', () => {
    const s = linkShape(ends(0, 100, 50), ends(300, 420, 150))
    expect(s.startHead).toBe('M107 45.5L100 50L107 54.5')
  })
})
