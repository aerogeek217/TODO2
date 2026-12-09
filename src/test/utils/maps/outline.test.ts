import { describe, it, expect } from 'vitest'
import { outlineRows, outlineSiblings, outlineTop, placeAfter } from '../../../utils/maps/outline'
import type { MapDoc, MapNode, MapPoint } from '../../../models/maps/map-doc'

const NOW = new Date('2026-12-07T10:00:00.000Z')

function doc(nodes: MapNode[]): MapDoc {
  return { name: 'Map', sortOrder: 0, view: 'outline', nodes, links: [], createdAt: NOW, modifiedAt: NOW }
}

const part = (id: string, at: MapPoint, order = 0, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId: null, order, role: 'part', text: id, at, ...extra })
const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })

/** Placed nodes in reading order, read through the outline's top level. */
const readingOrder = (nodes: readonly { id: string; at: MapPoint }[]) => outlineTop(doc(nodes.map((n, i) => part(n.id, n.at, i)))).placed
const outlineTopOrder = (m: MapDoc) => [...outlineTop(m).placed, ...outlineTop(m).unsorted]
const FIRST_PLACE = { x: 40, y: 40 }

/** The seed's sample map's top level: two rows, then two loose notes. */
const SEED_TOP = [
  part('plan', { x: 648, y: 330 }, 3),
  part('ask', { x: 28, y: 24 }, 0),
  part('now', { x: 52, y: 196 }, 2),
  part('how', { x: 600, y: 44 }, 1),
  item('l2', null, 5, { at: { x: 930, y: 650 } }),
  item('l1', null, 4, { at: { x: 690, y: 590 } }),
]

describe('readingOrder', () => {
  it('reads left to right, top to bottom, as the parts sit', () => {
    expect(outlineTop(doc(SEED_TOP)).placed.map((n) => n.id)).toEqual(['ask', 'how', 'now', 'plan', 'l1', 'l2'])
  })

  it('reads nodes starting within the row tolerance as one row, left to right', () => {
    const nodes = [
      { id: 'right', at: { x: 500, y: 0 } },
      { id: 'left-lower', at: { x: 0, y: 40 } },
      { id: 'next-row', at: { x: -100, y: 100 } },
    ]
    expect(readingOrder(nodes).map((n) => n.id)).toEqual(['left-lower', 'right', 'next-row'])
  })

  it('measures a row from its first node, not chaining down the page', () => {
    const nodes = [0, 40, 80, 120].map((y, i) => ({ id: `n${i}`, at: { x: 100 - i * 10, y } }))
    // n0 and n1 share a row (40 ≤ 48); n2 starts the next one, with n3.
    expect(readingOrder(nodes).map((n) => n.id)).toEqual(['n1', 'n0', 'n3', 'n2'])
  })

  it('breaks ties by id, so the order is stable', () => {
    expect(readingOrder([{ id: 'b', at: { x: 0, y: 0 } }, { id: 'a', at: { x: 0, y: 0 } }]).map((n) => n.id)).toEqual(['a', 'b'])
  })
})

describe('the top level', () => {
  const map = doc([...SEED_TOP, item('u2', null, 7), item('u1', null, 6), item('kid', 'ask', 0)])

  it('lists the placed nodes in reading order, then Unsorted in its order', () => {
    const { placed, unsorted } = outlineTop(map)
    expect(placed.map((n) => n.id)).toEqual(['ask', 'how', 'now', 'plan', 'l1', 'l2'])
    expect(unsorted.map((n) => n.id)).toEqual(['u1', 'u2'])
    expect(outlineTopOrder(map).map((n) => n.id)).toEqual(['ask', 'how', 'now', 'plan', 'l1', 'l2', 'u1', 'u2'])
  })

  it('gives a top-level node the whole top level as its siblings, and a child its parent’s children', () => {
    const u1 = map.nodes.find((n) => n.id === 'u1')!
    const kid = map.nodes.find((n) => n.id === 'kid')!
    expect(outlineSiblings(map, u1).map((n) => n.id).slice(-3)).toEqual(['l2', 'u1', 'u2'])
    expect(outlineSiblings(map, kid).map((n) => n.id)).toEqual(['kid'])
  })
})

describe('outlineRows', () => {
  const map = doc([
    part('P', { x: 0, y: 0 }, 0, { steps: true }),
    item('A', 'P', 0),
    item('B', 'P', 1),
    item('C', 'A', 0),
    item('D', 'C', 0),
    part('Q', { x: 400, y: 0 }, 1, { folded: true }),
    item('E', 'Q', 0),
    item('F', 'E', 0),
    item('U', null, 2),
    item('V', 'U', 0),
  ])

  it('draws each top-level node and its children depth first, skipping what is folded', () => {
    const { placed, unsorted } = outlineRows(map)
    expect(placed.map((r) => [r.node.id, r.depth])).toEqual([['P', 0], ['A', 1], ['C', 2], ['D', 3], ['B', 1], ['Q', 0]])
    expect(unsorted.map((r) => [r.node.id, r.depth, r.section])).toEqual([['U', 0, 'unsorted'], ['V', 1, 'unsorted']])
  })

  it('numbers a sequence’s children, counts what is under each row, and says who holds nodes', () => {
    const { placed } = outlineRows(map)
    const row = (id: string) => placed.find((r) => r.node.id === id)
    expect(row('A')?.step).toBe(1)
    expect(row('B')?.step).toBe(2)
    expect(row('C')?.step).toBeUndefined()
    expect(row('P')?.descendants).toBe(4)
    expect(row('Q')?.descendants).toBe(2)
    expect(row('Q')?.hasChildren).toBe(true)
    expect(row('B')?.hasChildren).toBe(false)
  })

  it('draws a node once even when the stored parents loop', () => {
    const loop = doc([item('X', 'Y', 0), item('Y', 'X', 0), part('P', { x: 0, y: 0 })])
    expect(outlineRows(loop).placed.map((r) => r.node.id)).toEqual(['P'])
  })
})

describe('placeAfter', () => {
  const ids = (m: MapDoc, at: MapPoint) =>
    outlineTop(doc([...m.nodes, part('new', at, 999)])).placed.map((n) => n.id)

  it('starts an empty canvas at the first place', () => {
    expect(placeAfter(doc([item('U', null, 0)]), null)).toEqual(FIRST_PLACE)
  })

  it('puts a node after the last one to its right, where the row is free', () => {
    const m = doc([part('A', { x: 0, y: 0 })])
    const at = placeAfter(m, 'A')
    expect(at).toEqual({ x: 320, y: 0 })
    expect(ids(m, at)).toEqual(['A', 'new'])
  })

  it('goes below when the place to the right would read after a neighbor', () => {
    const m = doc([part('A', { x: 0, y: 0 }), part('B', { x: 300, y: 0 }, 1), part('C', { x: 0, y: 400 }, 2)])
    const at = placeAfter(m, 'A')
    expect(ids(m, at)).toEqual(['A', 'new', 'B', 'C'])
  })

  it('reads right after the node it follows, between rows of the seed map', () => {
    const m = doc(SEED_TOP)
    for (const after of ['ask', 'how', 'now', 'plan', 'l1', 'l2']) {
      const order = ids(m, placeAfter(m, after))
      expect(order[order.indexOf(after) + 1], `after ${after}`).toBe('new')
    }
  })

  it('reads first when it follows nothing', () => {
    const m = doc(SEED_TOP)
    expect(ids(m, placeAfter(m, null))[0]).toBe('new')
  })

  it('still reads in its place when the canvas around is crowded', () => {
    const crowd = Array.from({ length: 30 }, (_, i) => part(`p${i}`, { x: (i % 6) * 10, y: Math.floor(i / 6) * 10 }, i))
    const m = doc(crowd)
    for (const after of ['p0', 'p7', 'p29']) {
      const order = ids(m, placeAfter(m, after))
      expect(order[order.indexOf(after) + 1]).toBe('new')
    }
  })
})
