import { describe, expect, it } from 'vitest'
import { SNAP_DISTANCE, alignBoxes, distributeBoxes, snapMove, snapWidth, type SnapBox } from '../../../utils/maps/canvas-snap'

const b = (x: number, y: number, w: number, h: number): SnapBox => ({ x, y, w, h })
const reach = (zoom: number) => SNAP_DISTANCE / zoom

describe('snapMove: edges and centers', () => {
  const stalls = b(100, 0, 200, 80)

  it('snaps a left edge to a neighbor’s left edge, with an upright guide spanning both', () => {
    const out = snapMove(b(103, 300, 100, 50), null, [stalls], reach(1))
    expect([out.dx, out.dy]).toEqual([-3, 0])
    expect(out.guides).toContainEqual({ axis: 'x', at: 100, from: 0, to: 350 })
  })

  it('snaps right edges, and centers (to the half unit)', () => {
    expect(snapMove(b(195, 300, 100, 50), null, [stalls], reach(1)).dx).toBe(5)
    const centered = snapMove(b(147.5, 300, 105, 50), null, [stalls], reach(1))
    expect(centered.dx).toBe(0)
    const near = snapMove(b(144, 300, 105, 50), null, [stalls], reach(1))
    expect(near.dx).toBe(3.5)
    expect(near.guides).toContainEqual({ axis: 'x', at: 200, from: 0, to: 350 })
  })

  it('snaps tops, bottoms and middles across, with a guide lying across', () => {
    const out = snapMove(b(500, 4, 100, 50), null, [stalls], reach(1))
    expect(out.dy).toBe(-4)
    expect(out.guides).toContainEqual({ axis: 'y', at: 0, from: 100, to: 600 })
    expect(snapMove(b(500, 12, 100, 50), null, [stalls], reach(1)).dy).toBe(3)
  })

  it('takes the nearest match on each axis; both axes at once', () => {
    const out = snapMove(b(102, 84, 100, 50), null, [stalls, b(500, 130, 80, 40)], reach(1))
    expect([out.dx, out.dy]).toEqual([-2, -4])
    expect(out.guides.map((g) => g.axis).sort()).toEqual(['x', 'y'])
  })

  it('reaches six screen pixels at any zoom: 12 canvas units at 50%, 4 at 150%', () => {
    expect(snapMove(b(110, 300, 100, 50), null, [stalls], reach(0.5)).dx).toBe(-10)
    expect(snapMove(b(113, 300, 100, 50), null, [stalls], reach(0.5)).dx).toBe(0)
    expect(snapMove(b(104, 300, 100, 50), null, [stalls], reach(1.5)).dx).toBe(-4)
    expect(snapMove(b(105, 300, 100, 50), null, [stalls], reach(1.5)).dx).toBe(0)
  })

  it('meets an end with a start only where the two do not share the other axis (they would touch)', () => {
    // Beside it, level with it: the left edge near its right edge does not snap.
    expect(snapMove(b(303, 10, 100, 50), null, [stalls], reach(1)).dx).toBe(0)
    // Below it: it does.
    expect(snapMove(b(303, 300, 100, 50), null, [stalls], reach(1)).dx).toBe(-3)
  })

  it('snaps a selection by its bounds or by the dragged thing’s own edges', () => {
    const bounds = b(0, 300, 400, 200)
    const own = b(196, 300, 60, 40)
    const out = snapMove(bounds, own, [b(200, 0, 80, 60)], reach(1))
    expect(out.dx).toBe(4)
    expect(out.guides).toContainEqual({ axis: 'x', at: 200, from: 0, to: 340 })
  })

  it('has nothing to say with nothing in reach', () => {
    expect(snapMove(b(500, 500, 100, 50), null, [stalls], reach(1))).toEqual({ dx: 0, dy: 0, guides: [], gaps: [] })
  })
})

describe('snapMove: equal gaps', () => {
  const a = b(0, 0, 100, 50)

  it('snaps past a pair to the spacing they keep, with a mark in each gap', () => {
    const out = snapMove(b(397, 10, 100, 50), null, [a, b(200, 0, 100, 50)], reach(1))
    expect(out.dx).toBe(3)
    expect(out.gaps).toEqual([{ axis: 'x', from: 100, to: 200, at: 25 }, { axis: 'x', from: 300, to: 400, at: 30 }])
  })

  it('snaps between two to the middle of the room, with a mark in both gaps', () => {
    const out = snapMove(b(198, 0, 100, 50), null, [a, b(400, 0, 100, 50)], reach(1))
    expect(out.dx).toBe(2)
    expect(out.gaps.map((g) => [g.from, g.to])).toEqual([[100, 200], [300, 400]])
  })

  it('spaces down a column the same way', () => {
    const out = snapMove(b(0, 196, 100, 50), null, [a, b(0, 100, 100, 50)], reach(1))
    expect(out.dy).toBe(4)
    expect(out.gaps.map((g) => g.axis)).toEqual(['y', 'y'])
  })
})

describe('snapWidth', () => {
  it('snaps a width grip’s edge to a neighbor’s upright lines, with the guide', () => {
    const out = snapWidth(b(0, 300, 195, 50), [b(0, 0, 200, 50)], reach(1))
    expect(out.w).toBe(200)
    expect(out.guides).toEqual([{ axis: 'x', at: 200, from: 0, to: 350 }])
    expect(snapWidth(b(0, 300, 180, 50), [b(0, 0, 200, 50)], reach(1))).toEqual({ w: 180, guides: [] })
  })
})

describe('Align and Distribute', () => {
  const boxes = [
    { id: 'a', ...b(0, 0, 100, 40) },
    { id: 'b', ...b(300, 100, 50, 60) },
    { id: 'c', ...b(120, 400, 80, 20) },
  ]

  it('lines them up on the selection’s bounds', () => {
    expect(alignBoxes(boxes, 'left')).toEqual(new Map([['b', { x: 0, y: 100 }], ['c', { x: 0, y: 400 }]]))
    expect(alignBoxes(boxes, 'right')).toEqual(new Map([['a', { x: 250, y: 0 }], ['c', { x: 270, y: 400 }]]))
    expect(alignBoxes(boxes, 'center').get('b')).toEqual({ x: 150, y: 100 })
    expect(alignBoxes(boxes, 'top').get('c')).toEqual({ x: 120, y: 0 })
    expect(alignBoxes(boxes, 'bottom').get('a')).toEqual({ x: 0, y: 380 })
    expect(alignBoxes(boxes, 'middle').get('b')).toEqual({ x: 300, y: 180 })
  })

  it('spaces them evenly between the first and the last', () => {
    // Across: a 0–100, c 120–200, b 300–350: room 350 − 230 = 120, gaps of 60.
    expect(distributeBoxes(boxes, 'x')).toEqual(new Map([['c', { x: 160, y: 400 }]]))
    // Down: a 0–40, b 100–160, c 400–420: room 420 − 120 = 300, gaps of 150.
    expect(distributeBoxes(boxes, 'y')).toEqual(new Map([['b', { x: 300, y: 190 }]]))
    expect(distributeBoxes(boxes.slice(0, 2), 'x').size).toBe(0)
  })
})
