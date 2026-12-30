import { describe, expect, it } from 'vitest'
import { CANVAS_GAP, placeClear, rectsTouched, settleCanvas, type CanvasRect } from '../../../utils/maps/canvas-push'

type Box = Pick<CanvasRect, 'x' | 'y' | 'w' | 'h'>
/** Nearer than the gap. */
const crowds = (a: Box, b: Box) => a.x < b.x + b.w + CANVAS_GAP && b.x < a.x + a.w + CANVAS_GAP && a.y < b.y + b.h + CANVAS_GAP && b.y < a.y + a.h + CANVAS_GAP

const part = (id: string, x: number, y: number, w: number, h: number): CanvasRect => ({ id, x, y, w, h, part: true })
const note = (id: string, x: number, y: number, w = 196, h = 46): CanvasRect => ({ id, x, y, w, h, part: false })

/** The rects with the moves applied. */
function after(rects: CanvasRect[], moves: Map<string, { x: number; y: number }>): CanvasRect[] {
  return rects.map((r) => ({ ...r, ...(moves.get(r.id) ?? {}) }))
}

/** No part crowds another, nor any note. */
function noPartCrowded(rects: CanvasRect[]): boolean {
  return rects.every((a) => rects.every((b) => a === b || !(a.part || b.part) || !crowds(a, b)))
}

describe('placeClear and the gap', () => {
  it('counts anything nearer than the gap as in the way, and exactly the gap as clear', () => {
    const o = [{ x: 0, y: 0, w: 100, h: 100 }]
    expect(placeClear({ x: 100 + CANVAS_GAP, y: 0, w: 10, h: 10 }, o)).toEqual({ x: 100 + CANVAS_GAP, y: 0 })
    expect(placeClear({ x: 100 + CANVAS_GAP - 1, y: 0, w: 10, h: 10 }, o)).toEqual({ x: 100 + CANVAS_GAP, y: 0 })
    expect(placeClear({ x: 0, y: 100 + CANVAS_GAP, w: 10, h: 10 }, o)).toEqual({ x: 0, y: 100 + CANVAS_GAP })
  })
})

describe('placeClear', () => {
  it('stays put when nothing is in the way', () => {
    expect(placeClear({ x: 5, y: 7, w: 10, h: 10 }, [{ x: 100, y: 100, w: 10, h: 10 }])).toEqual({ x: 5, y: 7 })
  })

  it('takes the shorter way out, away from the obstacle', () => {
    // Overlaps the bottom edge by 10: down is shorter than right.
    expect(placeClear({ x: 50, y: 90, w: 100, h: 40 }, [{ x: 0, y: 0, w: 300, h: 100 }])).toEqual({ x: 50, y: 100 + CANVAS_GAP })
    // Overlaps the right edge by 10: right is shorter.
    expect(placeClear({ x: 290, y: 20, w: 100, h: 200 }, [{ x: 0, y: 0, w: 300, h: 300 }])).toEqual({ x: 300 + CANVAS_GAP, y: 20 })
  })

  it('clears every obstacle on the way, not only the first', () => {
    const at = placeClear({ x: 0, y: 90, w: 100, h: 40 }, [{ x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 116, w: 100, h: 50 }])
    expect(at).toEqual({ x: 0, y: 116 + 50 + CANVAS_GAP })
  })
})

describe('settleCanvas', () => {
  it('moves nothing when nothing crowds (and again on its own result: no drift)', () => {
    const rects = [part('a', 0, 0, 300, 200), part('b', 400, 0, 200, 400), note('n', 0, 300)]
    expect(settleCanvas(rects).size).toBe(0)
    expect(settleCanvas(rects, ['a', 'b']).size).toBe(0)
  })

  it('pushes a neighbor just far enough when a part grows down into it', () => {
    // a grew from 100 to 180 tall; b sat 40 below its old bottom.
    const rects = [part('a', 0, 0, 300, 180), part('b', 0, 140, 300, 100)]
    const moves = settleCanvas(rects, ['a'])
    expect(moves.get('a')).toBeUndefined()
    expect(moves.get('b')).toEqual({ x: 0, y: 180 + CANVAS_GAP })
  })

  it('pushes a neighbor right when a part grows wider into it', () => {
    const rects = [part('a', 0, 0, 420, 120), part('b', 400, 20, 200, 300)]
    expect(settleCanvas(rects, ['a']).get('b')).toEqual({ x: 420 + CANVAS_GAP, y: 20 })
  })

  it('pushes a chain: the neighbor’s neighbor moves in turn, each just far enough', () => {
    const rects = [part('a', 0, 0, 300, 200), part('b', 0, 180, 300, 100), part('c', 0, 300, 300, 100)]
    const moves = settleCanvas(rects, ['a'])
    expect(moves.get('b')).toEqual({ x: 0, y: 216 })
    expect(moves.get('c')).toEqual({ x: 0, y: 216 + 100 + CANVAS_GAP })
    expect(noPartCrowded(after(rects, moves))).toBe(true)
  })

  it('pushes a chain across both axes', () => {
    const rects = [part('a', 0, 0, 300, 300), part('b', 290, 0, 200, 100), part('c', 480, 0, 200, 100), part('d', 0, 290, 300, 100)]
    const moves = settleCanvas(rects, ['a'])
    expect(moves.get('b')).toEqual({ x: 316, y: 0 })
    expect(moves.get('c')).toEqual({ x: 316 + 200 + CANVAS_GAP, y: 0 })
    expect(moves.get('d')).toEqual({ x: 0, y: 316 })
    expect(noPartCrowded(after(rects, moves))).toBe(true)
  })

  it('is stable: settling the settled result moves nothing', () => {
    const rects = [part('a', 0, 0, 300, 260), part('b', 10, 200, 300, 100), part('c', 200, 250, 300, 100), note('n', 20, 100)]
    const moves = settleCanvas(rects, ['a'])
    const settled = after(rects, moves)
    expect(settleCanvas(settled).size).toBe(0)
    expect(settleCanvas(settled, ['a']).size).toBe(0)
  })

  it('lets notes overlap each other, and moves a note off a part', () => {
    const rects = [note('n1', 0, 0), note('n2', 20, 10), part('p', 500, 0, 200, 200), note('n3', 600, 100)]
    const moves = settleCanvas(rects)
    expect(moves.has('n1')).toBe(false)
    expect(moves.has('n2')).toBe(false)
    // Right and down are as far: a tie goes down.
    expect(moves.get('n3')).toEqual({ x: 600, y: 216 })
  })

  it('a note is in nobody’s way: a part never moves for one', () => {
    const rects = [note('n', 0, 0, 400, 400), part('p', 100, 100, 100, 100)]
    const moves = settleCanvas(rects)
    expect(moves.has('p')).toBe(false)
    expect(moves.has('n')).toBe(true)
  })

  it('parts named first keep their places; the others make way in reading order', () => {
    const rects = [part('a', 0, 0, 200, 200), part('b', 100, 100, 200, 200)]
    expect(settleCanvas(rects, ['b']).get('a')).toBeDefined()
    expect(settleCanvas(rects, ['b']).has('b')).toBe(false)
    expect(settleCanvas(rects).has('a')).toBe(false)
    expect(settleCanvas(rects).get('b')).toBeDefined()
  })

  it('writes whole units, so a fractional place does not jitter', () => {
    const rects = [part('a', 0.4, 0.2, 300.5, 200.5), part('b', 0, 150.3, 300, 100)]
    const moves = settleCanvas(rects, ['a'])
    const b = moves.get('b')
    expect(b && Number.isInteger(b.y)).toBe(true)
    expect(settleCanvas(after(rects, moves), ['a']).size).toBe(0)
  })
})

describe('rectsTouched', () => {
  it('takes every rect the box overlaps at all, in order, and none it only meets at an edge', () => {
    const rects: CanvasRect[] = [
      { id: 'a', x: 0, y: 0, w: 100, h: 50, part: true },
      { id: 'b', x: 200, y: 0, w: 100, h: 50, part: false },
      { id: 'c', x: 0, y: 300, w: 100, h: 50, part: true },
    ]
    expect(rectsTouched(rects, { x: 90, y: 40, w: 120, h: 20 })).toEqual(['a', 'b'])
    expect(rectsTouched(rects, { x: 100, y: 0, w: 100, h: 50 })).toEqual([])
    expect(rectsTouched(rects, { x: -10, y: -10, w: 500, h: 500 })).toEqual(['a', 'b', 'c'])
  })
})
