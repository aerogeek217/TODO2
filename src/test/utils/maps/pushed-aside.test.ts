import { describe, expect, it } from 'vitest'
import type { MapNode } from '../../../models/maps/map-doc'
import type { CanvasRect } from '../../../utils/maps/canvas-push'
import { settleAside, type PushedAside } from '../../../utils/maps/pushed-aside'

/** A canvas of boxes 200 wide, 40 high collapsed and 200 expanded; `settle` draws it and applies the moves. */
function canvas(boxes: Record<string, { x: number; y: number; folded?: boolean; note?: boolean; parentId?: string }>) {
  let aside: PushedAside | null = null
  const at = (id: string) => ({ x: boxes[id]?.x, y: boxes[id]?.y })
  const settle = (opened: string[] = [], changed: string[] = opened) => {
    const nodes = Object.entries(boxes).map(([id, b], order): MapNode => ({
      id, parentId: b.parentId ?? null, order, role: b.note ? 'item' : 'part', text: id, at: { x: b.x, y: b.y }, ...(b.folded ? { folded: true } : {}),
    }))
    const rects = Object.entries(boxes).filter(([, b]) => !b.parentId)
      .map(([id, b]): CanvasRect => ({ id, x: b.x, y: b.y, w: 200, h: b.folded || b.note ? 40 : 200, part: !b.note }))
    const out = settleAside(rects, changed, nodes, opened, aside)
    aside = out.aside
    for (const [id, to] of out.moves) Object.assign(boxes[id] ?? {}, to)
    return out
  }
  const fold = (id: string, folded: boolean) => {
    const box = boxes[id]
    if (box) box.folded = folded
    return settle(folded ? [] : [id], [id])
  }
  return { boxes, at, settle, fold, aside: () => aside }
}

describe('settleAside', () => {
  it('puts what an expanded box pushed back where it was once it is collapsed, a chain of them too', () => {
    const c = canvas({ A: { x: 0, y: 0, folded: true }, B: { x: 0, y: 60, folded: true }, N: { x: 0, y: 120, note: true } })
    c.fold('A', false)
    expect(c.at('B')).toEqual({ x: 0, y: 216 })
    expect(c.at('N')).not.toEqual({ x: 0, y: 260 })
    c.fold('A', true)
    expect([c.at('B'), c.at('N')]).toEqual([{ x: 0, y: 60 }, { x: 0, y: 120 }])
    expect(c.aside()).toBeNull()
  })

  it('leaves what was moved since where it was put', () => {
    const c = canvas({ A: { x: 0, y: 0, folded: true }, B: { x: 0, y: 60, folded: true } })
    c.fold('A', false)
    Object.assign(c.boxes.B ?? {}, { x: 600, y: 0 })
    c.settle([], ['B'])
    c.fold('A', true)
    expect(c.at('B')).toEqual({ x: 600, y: 0 })
  })

  it('keeps clear of another box still expanded, and goes home once that is collapsed too', () => {
    const c = canvas({ A: { x: 0, y: 0, folded: true }, B: { x: 0, y: 60, folded: true }, C: { x: 150, y: 120, folded: true } })
    c.fold('A', false)
    c.fold('B', false)
    c.fold('A', true)
    expect(c.at('B')).toEqual({ x: 0, y: 60 })
    expect(c.at('C')).not.toEqual({ x: 150, y: 120 })
    c.fold('B', true)
    expect(c.at('C')).toEqual({ x: 150, y: 120 })
    expect(c.aside()).toBeNull()
  })

  it('never moves a note put in its place, nor a box', () => {
    for (const note of [true, false]) {
      const c = canvas({ A: { x: 0, y: 0, folded: true }, B: { x: 0, y: 60, folded: true }, X: { x: 900, y: 0, folded: true, note } })
      c.fold('A', false)
      if (c.boxes.A) c.boxes.A.folded = true
      Object.assign(c.boxes.X ?? {}, { x: 0, y: 60 })
      c.settle([], ['A', 'X'])
      expect(c.at('X')).toEqual({ x: 0, y: 60 })
      expect(c.at('B')).not.toEqual({ x: 0, y: 60 })
    }
  })

  it('a box inside, expanded, puts things back when the box around it is collapsed', () => {
    const c = canvas({ A: { x: 0, y: 0 }, In: { x: 0, y: 0, parentId: 'A' }, B: { x: 0, y: 60, folded: true } })
    c.settle(['In'], ['A'])
    expect(c.at('B')).toEqual({ x: 0, y: 216 })
    c.fold('A', true)
    expect(c.at('B')).toEqual({ x: 0, y: 60 })
  })

  it('remembers nothing of a push that no box expanded made', () => {
    const c = canvas({ A: { x: 0, y: 0 }, B: { x: 0, y: 60, folded: true } })
    c.settle([], ['A'])
    expect(c.at('B')).toEqual({ x: 0, y: 216 })
    expect(c.aside()).toBeNull()
  })
})
