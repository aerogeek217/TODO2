import { describe, expect, it } from 'vitest'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
import {
  UNSORTED_ITEMS,
  containerRows,
  indentItems,
  itemContainer,
  itemRoots,
  itemRun,
  livePicks,
  moveItems,
  moveItemsAmong,
  outdentItems,
  pickClick,
  pickExtend,
  removeItems,
  setDatesOf,
} from '../../../utils/maps/item-selection'
import { childrenOf, outlineTop } from '../../../utils/maps/outline'

const AT = new Date('2026-12-01T09:00:00Z')
const doc = (nodes: MapNode[]): MapDoc => ({ name: 'Spring fair', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: AT, modifiedAt: AT })
const box = (id: string, order: number, x = 0, y = 0): MapNode => ({ id, parentId: null, order, role: 'part', text: id, at: { x, y } })
const note = (id: string, order: number, x = 0, y = 0): MapNode => ({ id, parentId: null, order, role: 'item', text: id, at: { x, y } })
const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })
const kids = (d: MapDoc, id: string | null) => childrenOf(d, id).map((n) => n.id)
const nodeOf = (d: MapDoc, id: string) => d.nodes.find((n) => n.id === id)

/**
 * Stalls: a box with a, b (b holding b1, b2), a nested box Food (f1), and c;
 * a note Signs with s1, s2; another box Games (g1); Unsorted u1 (u1a), u2.
 */
const fair = () => doc([
  box('Stalls', 0, 0, 0),
  item('a', 'Stalls', 0),
  item('b', 'Stalls', 1),
  item('b1', 'b', 0),
  item('b2', 'b', 1),
  { id: 'Food', parentId: 'Stalls', order: 2, role: 'part', text: 'Food' },
  item('f1', 'Food', 0),
  item('c', 'Stalls', 3),
  note('Signs', 1, 600, 0),
  item('s1', 'Signs', 0),
  item('s2', 'Signs', 1),
  box('Games', 2, 0, 400),
  item('g1', 'Games', 0),
  item('u1', null, 3),
  item('u1a', 'u1', 0),
  item('u2', null, 4),
])

describe('itemContainer and containerRows', () => {
  it('names the box or note on the canvas an item is under, or Unsorted; nothing for a thing on the canvas itself', () => {
    const d = fair()
    expect(['a', 'b2', 'Food', 'f1'].map((id) => itemContainer(d, id))).toEqual(['Stalls', 'Stalls', 'Stalls', 'Stalls'])
    expect(itemContainer(d, 's1')).toBe('Signs')
    expect(['u1', 'u1a', 'u2'].map((id) => itemContainer(d, id))).toEqual([UNSORTED_ITEMS, UNSORTED_ITEMS, UNSORTED_ITEMS])
    expect(['Stalls', 'Signs', 'gone'].map((id) => itemContainer(d, id))).toEqual([null, null, null])
  })

  it('lists a container’s rows as drawn: depth first, a folded line’s children left out', () => {
    const d = fair()
    expect(containerRows(d, 'Stalls')).toEqual(['a', 'b', 'b1', 'b2', 'Food', 'f1', 'c'])
    expect(containerRows(d, UNSORTED_ITEMS)).toEqual(['u1', 'u1a', 'u2'])
    const folded = { ...d, nodes: d.nodes.map((n) => (n.id === 'b' ? { ...n, folded: true as const } : n)) }
    expect(containerRows(folded, 'Stalls')).toEqual(['a', 'b', 'Food', 'f1', 'c'])
  })
})

describe('runs and clicks', () => {
  it('runs either way round across depths, both ends included', () => {
    const rows = containerRows(fair(), 'Stalls')
    expect(itemRun(rows, 'a', 'f1')).toEqual(['a', 'b', 'b1', 'b2', 'Food', 'f1'])
    expect(itemRun(rows, 'c', 'b2')).toEqual(['b2', 'Food', 'f1', 'c'])
    expect(itemRun(rows, 'gone', 'c')).toEqual(['c'])
  })

  it('Shift-click runs from the caret, then from the anchor; another container or no caret is a plain click', () => {
    const d = fair()
    const run = pickClick(d, null, 'b1', 'Food', 'run')
    expect(run).toEqual({ ids: ['b1', 'b2', 'Food'], anchor: 'b1', head: 'Food' })
    expect(pickClick(d, run, 'Food', 'a', 'run')).toEqual({ ids: ['a', 'b', 'b1'], anchor: 'b1', head: 'a' })
    expect(pickClick(d, null, 's1', 'a', 'run')).toBeNull()
    expect(pickClick(d, null, null, 'a', 'run')).toBeNull()
  })

  it('Ctrl-click adds the caret’s item and the one clicked, toggles after that, and lets go below two', () => {
    const d = fair()
    const two = pickClick(d, null, 'a', 'c', 'toggle')
    expect(two).toEqual({ ids: ['a', 'c'], anchor: 'c', head: 'c' })
    const three = pickClick(d, two, 'c', 'b1', 'toggle')
    expect(three?.ids).toEqual(['a', 'c', 'b1'])
    expect(pickClick(d, three, 'b1', 'c', 'toggle')?.ids).toEqual(['a', 'b1'])
    expect(pickClick(d, two, 'c', 'c', 'toggle')).toBeNull()
    expect(pickClick(d, null, null, 'a', 'toggle')).toBeNull()
    const across = pickClick(d, two, 'c', 's1', 'toggle')
    expect(across?.ids).toEqual(['a', 'c', 's1'])
    expect(pickClick(d, across, 's1', 'u1', 'toggle')?.ids).toEqual(['a', 'c', 's1', 'u1'])
    expect(pickClick(d, null, 'a', 'u1', 'toggle')?.ids).toEqual(['a', 'u1'])
    expect(pickClick(d, null, 'Signs', 'a', 'toggle')?.ids).toEqual(['Signs', 'a'])
    expect(pickClick(d, null, 'a', 'Signs', 'toggle')?.ids).toEqual(['a', 'Signs'])
    expect(pickClick(d, null, 'a', 'Games', 'toggle')).toBeNull()
  })

  it('Shift+↓ / ↑ extends from the anchor a row at a time and stops at the ends', () => {
    const d = fair()
    const one = pickExtend(d, null, 'b2', 1)
    expect(one).toEqual({ picks: { ids: ['b2', 'Food'], anchor: 'b2', head: 'Food' }, head: 'Food' })
    const two = pickExtend(d, one?.picks ?? null, 'Food', 1)
    expect(two?.picks?.ids).toEqual(['b2', 'Food', 'f1'])
    const back = pickExtend(d, two?.picks ?? null, 'f1', -1)
    expect(back?.picks?.ids).toEqual(['b2', 'Food'])
    expect(pickExtend(d, back?.picks ?? null, 'Food', -1)).toEqual({ picks: null, head: 'b2' })
    expect(pickExtend(d, null, 'c', 1)).toBeUndefined()
    expect(pickExtend(d, null, 'Stalls', 1)).toBeUndefined()
  })

  it('keeps live rows across containers, and lets go below two', () => {
    const d = fair()
    expect(livePicks(d, { ids: ['a', 'gone', 'c'], anchor: 'a', head: 'c' })?.ids).toEqual(['a', 'c'])
    expect(livePicks(d, { ids: ['a', 's1'], anchor: 'a', head: 'a' })?.ids).toEqual(['a', 's1'])
    expect(livePicks(d, { ids: ['a', 'gone'], anchor: 'a', head: 'gone' })).toBeNull()
  })
})

describe('itemRoots', () => {
  it('keeps the topmost in reading order: a parent selected with its children acts once', () => {
    expect(itemRoots(fair(), ['f1', 'b1', 'b', 'c', 'Food', 'gone'])).toEqual(['b', 'Food', 'c'])
  })
})

describe('moveItems', () => {
  it('moves a selection within its box, keeping its order, wherever the anchor is', () => {
    const d = fair()
    // a and c before Food (Food is index 1 among b, Food).
    expect(kids(moveItems(d, ['c', 'a'], { kind: 'stack', parentId: 'Stalls', index: 1 }), 'Stalls')).toEqual(['b', 'a', 'c', 'Food'])
    // To the end, and to the start.
    expect(kids(moveItems(d, ['a', 'b'], { kind: 'stack', parentId: 'Stalls', index: 2 }), 'Stalls')).toEqual(['Food', 'c', 'a', 'b'])
    expect(kids(moveItems(d, ['Food', 'c'], { kind: 'stack', parentId: 'Stalls', index: 0 }), 'Stalls')).toEqual(['Food', 'c', 'a', 'b'])
  })

  it('moves a parent with its children once, into another box', () => {
    const next = moveItems(fair(), ['b', 'b1', 'a'], { kind: 'stack', parentId: 'Games', index: 0 })
    expect(kids(next, 'Games')).toEqual(['a', 'b', 'g1'])
    expect(kids(next, 'b')).toEqual(['b1', 'b2'])
    expect(kids(next, 'Stalls')).toEqual(['Food', 'c'])
  })

  it('moves a selection to Unsorted before a line, in order', () => {
    const next = moveItems(fair(), ['c', 'a'], { kind: 'unsorted', index: 1 })
    expect(outlineTop(next).unsorted.map((n) => n.id)).toEqual(['u1', 'a', 'c', 'u2'])
    expect(nodeOf(next, 'a')?.at).toBeUndefined()
  })

  it('moves a selection out onto the canvas, each at its place, as notes (a box stays a box)', () => {
    const places = new Map([['a', { x: 300, y: 500 }], ['Food', { x: 300, y: 560 }]])
    const next = moveItems(fair(), ['a', 'Food', 'f1'], { kind: 'canvas', places })
    expect(nodeOf(next, 'a')).toMatchObject({ parentId: null, at: { x: 300, y: 500 }, role: 'item' })
    expect(nodeOf(next, 'Food')).toMatchObject({ parentId: null, at: { x: 300, y: 560 }, role: 'part' })
    expect(kids(next, 'Food')).toEqual(['f1'])
  })
})

describe('the keys on a selection', () => {
  it('removes the topmost with everything under them', () => {
    const next = removeItems(fair(), ['b', 'b2', 'c'])
    expect(kids(next, 'Stalls')).toEqual(['a', 'Food'])
    expect(nodeOf(next, 'b2')).toBeUndefined()
  })

  it('indents a run together under the line above its first; a first line stays, and holds those after it', () => {
    const d = fair()
    const run = indentItems(d, ['Food', 'c'])
    expect(kids(run, 'b')).toEqual(['b1', 'b2', 'Food', 'c'])
    const first = indentItems(d, ['a', 'b'])
    expect(first).toBe(d)
    // The first Unsorted line never goes in under the canvas, and holds the line after it.
    expect(indentItems(d, ['u1', 'u2'])).toBe(d)
    expect(outlineTop(indentItems(d, ['u1a', 'u2'])).unsorted.map((n) => n.id)).toEqual(['u1'])
  })

  it('outdents together, keeping their order, and says which came out onto the canvas', () => {
    const d = fair()
    const inner = outdentItems(d, ['b1', 'b2'])
    expect(kids(inner.doc, 'Stalls')).toEqual(['a', 'b', 'b1', 'b2', 'Food', 'c'])
    expect(inner.out).toEqual([])
    const out = outdentItems(d, ['a', 'c'])
    expect(out.out).toEqual(['a', 'c'])
    expect(nodeOf(out.doc, 'a')?.parentId).toBeNull()
    expect(nodeOf(out.doc, 'a')?.at).toBeDefined()
  })

  it('moves a run up and down together; the end of the list holds it', () => {
    const d = fair()
    expect(kids(moveItemsAmong(d, ['b', 'Food'], 1), 'Stalls')).toEqual(['a', 'c', 'b', 'Food'])
    expect(kids(moveItemsAmong(d, ['b', 'Food'], -1), 'Stalls')).toEqual(['b', 'Food', 'a', 'c'])
    expect(moveItemsAmong(d, ['a', 'b'], -1)).toBe(d)
  })

  it('a loose note among the rows never goes into a box: Tab puts it under the note before it, or leaves it', () => {
    const d = fair()
    expect(outlineTop(d).placed.map((n) => n.id)).toEqual(['Stalls', 'Signs', 'Games'])
    // Signs follows a box: it stays where it is, and the row goes in.
    const after = indentItems(d, ['Signs', 'b'])
    expect(nodeOf(after, 'Signs')).toEqual(nodeOf(d, 'Signs'))
    expect(nodeOf(after, 'b')?.parentId).toBe('a')
    expect(indentItems(d, ['Signs', 'a'])).toBe(d)
    // A note right after another note goes under it, as it does alone.
    const two = doc([...d.nodes, note('Flags', 5, 700, 0), item('fl1', 'Flags', 0)])
    expect(outlineTop(two).placed.map((n) => n.id)).toEqual(['Stalls', 'Signs', 'Flags', 'Games'])
    const under = indentItems(two, ['Flags', 'b'])
    expect(kids(under, 'Signs')).toEqual(['s1', 's2', 'Flags'])
    expect(kids(under, 'Flags')).toEqual(['fl1'])
    // Both selected: the first stays, so the one after it does too.
    expect(indentItems(two, ['Signs', 'Flags'])).toBe(two)
  })

  it('a loose note among the rows changes places with its neighbor on the canvas, never by Unsorted’s order', () => {
    const d = fair()
    const down = moveItemsAmong(d, ['Signs', 'a'], 1)
    expect(nodeOf(down, 'Signs')?.at).toEqual({ x: 0, y: 400 })
    expect(nodeOf(down, 'Games')?.at).toEqual({ x: 600, y: 0 })
    expect(kids(down, 'Stalls')).toEqual(['b', 'a', 'Food', 'c'])
    const up = moveItemsAmong(d, ['Signs', 'b'], -1)
    expect(nodeOf(up, 'Signs')?.at).toEqual({ x: 0, y: 0 })
    expect(nodeOf(up, 'Stalls')?.at).toEqual({ x: 600, y: 0 })
    // The last on the canvas has nothing after it, whatever Unsorted holds.
    const last = doc(d.nodes.filter((n) => n.id !== 'Games' && n.id !== 'g1'))
    expect(moveItemsAmong(last, ['Signs', 's1'], 1)).toBe(last)
  })

  it('sets the same date on each, keeping each one’s other date', () => {
    const d = { ...fair(), nodes: fair().nodes.map((n) => (n.id === 'a' ? { ...n, start: '2027-04-10', end: '2027-04-12' } : n)) }
    const next = setDatesOf(d, ['a', 'c'], 'start', '2027-04-11')
    expect([nodeOf(next, 'a')?.start, nodeOf(next, 'a')?.end, nodeOf(next, 'c')?.start, nodeOf(next, 'c')?.end]).toEqual(['2027-04-11', '2027-04-12', '2027-04-11', undefined])
    const cleared = setDatesOf(next, ['a', 'c'], 'both', null)
    expect([nodeOf(cleared, 'a')?.start, nodeOf(cleared, 'c')?.start]).toEqual([undefined, undefined])
  })
})
