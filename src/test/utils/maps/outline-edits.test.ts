import { describe, it, expect } from 'vitest'
import {
  addTopNode,
  backspaceAtStart,
  enterAt,
  indentNode,
  moveAmongSiblings,
  outdentNode,
  pasteBranches,
} from '../../../utils/maps/outline-edits'
import { outlineRows, outlineTop } from '../../../utils/maps/outline'
import { parseOutlinePaste } from '../../../utils/maps/outline-paste'
import type { MapDoc, MapNode, MapPoint } from '../../../models/maps/map-doc'

const NOW = new Date('2026-12-07T10:00:00.000Z')

function doc(nodes: MapNode[]): MapDoc {
  return { name: 'Map', sortOrder: 0, view: 'outline', nodes, links: [], createdAt: NOW, modifiedAt: NOW }
}
const part = (id: string, at: MapPoint, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId: null, order, role: 'part', text: id, at, ...extra })
const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })

/** Part P (A, B; C under A), part Q to its right, Unsorted U1, U2. */
function sample(): MapDoc {
  return doc([
    part('P', { x: 0, y: 0 }, 0),
    item('A', 'P', 0),
    item('B', 'P', 1),
    item('C', 'A', 0),
    part('Q', { x: 400, y: 0 }, 1),
    item('U1', null, 2),
    item('U2', null, 3),
  ])
}

/** The outline as drawn: id and depth per row, then `|`, then Unsorted. */
function drawn(m: MapDoc): string {
  const { placed, unsorted } = outlineRows(m)
  const row = (r: { node: MapNode; depth: number }) => `${'  '.repeat(r.depth)}${r.node.text || '·'}`
  return [...placed.map(row), '|', ...unsorted.map(row)].join('\n')
}

const node = (m: MapDoc, id: string) => m.nodes.find((n) => n.id === id)
const outlineTopOrder = (m: MapDoc) => [...outlineTop(m).placed, ...outlineTop(m).unsorted]

describe('enterAt', () => {
  it('at a line’s end makes a blank sibling below and puts the caret there', () => {
    const m = sample()
    const out = enterAt(m, 'B', 1)
    expect(out.focus?.caret).toBe(0)
    const made = node(out.doc, out.focus?.id ?? '')
    expect(made).toMatchObject({ parentId: 'P', order: 2, role: 'item', text: '' })
  })

  it('splits the words at the caret, the rest going into the new line', () => {
    const m = doc([part('P', { x: 0, y: 0 }, 0), item('A', 'P', 0, { text: 'Hello world' })])
    const out = enterAt(m, 'A', 5)
    expect(node(out.doc, 'A')?.text).toBe('Hello')
    expect(node(out.doc, out.focus?.id ?? '')?.text).toBe(' world')
  })

  it('drops a selection’s words as it splits', () => {
    const m = doc([part('P', { x: 0, y: 0 }, 0), item('A', 'P', 0, { text: 'Hello big world' })])
    const out = enterAt(m, 'A', 5, 9)
    expect(node(out.doc, 'A')?.text).toBe('Hello')
    expect(node(out.doc, out.focus?.id ?? '')?.text).toBe(' world')
  })

  it('at the start of a line with words puts a blank line above, the caret staying', () => {
    const m = sample()
    const out = enterAt(m, 'B', 0)
    expect(out.focus).toEqual({ id: 'B', caret: 0 })
    expect(drawn(out.doc).split('\n').slice(0, 5)).toEqual(['P', '  A', '    C', '  ·', '  B'])
  })

  it('at the end of a node whose children are drawn makes its first child', () => {
    const out = enterAt(sample(), 'A', 1)
    expect(node(out.doc, out.focus?.id ?? '')).toMatchObject({ parentId: 'A', order: 0 })
  })

  it('at the end of a folded node makes a sibling', () => {
    const m = sample()
    m.nodes = m.nodes.map((n) => (n.id === 'A' ? { ...n, folded: true } : n))
    const out = enterAt(m, 'A', 1)
    expect(node(out.doc, out.focus?.id ?? '')).toMatchObject({ parentId: 'P', order: 1 })
  })

  it('beside a part makes a part placed to read right after it, never in Unsorted', () => {
    const m = sample()
    m.nodes = m.nodes.map((n) => (n.id === 'P' ? { ...n, folded: true } : n))
    const out = enterAt(m, 'P', 1)
    const made = node(out.doc, out.focus?.id ?? '')
    expect(made?.role).toBe('part')
    expect(made?.at).toBeDefined()
    expect(outlineTopOrder(out.doc).map((n) => n.id)).toEqual(['P', made?.id, 'Q', 'U1', 'U2'])
  })

  it('in Unsorted makes an Unsorted item right after, with no place', () => {
    const out = enterAt(sample(), 'U1', 2)
    const made = node(out.doc, out.focus?.id ?? '')
    expect(made).toMatchObject({ parentId: null, role: 'item' })
    expect(made?.at).toBeUndefined()
    expect(outlineTopOrder(out.doc).map((n) => n.id)).toEqual(['P', 'Q', 'U1', made?.id, 'U2'])
  })

  it('does nothing for a node not in the map', () => {
    const m = sample()
    expect(enterAt(m, 'nope', 0).doc).toBe(m)
  })
})

describe('indentNode', () => {
  it('puts a node in under the sibling above it, as its last child', () => {
    const out = indentNode(sample(), 'B')
    expect(node(out, 'B')).toMatchObject({ parentId: 'A', order: 1 })
  })

  it('does nothing for a first child', () => {
    const m = sample()
    expect(indentNode(m, 'A')).toBe(m)
  })

  it('moves the first Unsorted item into the last placed part, as an item', () => {
    const out = indentNode(sample(), 'U1')
    expect(node(out, 'U1')).toMatchObject({ parentId: 'Q', order: 0, role: 'item' })
    expect(node(out, 'U1')?.at).toBeUndefined()
  })

  it('makes a part holding nothing an item, and unfolds the new parent', () => {
    const m = sample()
    m.nodes = m.nodes.map((n) => (n.id === 'P' ? { ...n, folded: true } : n))
    const out = indentNode(m, 'Q')
    expect(node(out, 'Q')).toMatchObject({ parentId: 'P', role: 'item' })
    expect(node(out, 'Q')?.at).toBeUndefined()
    expect(node(out, 'P')?.folded).toBeUndefined()
  })

  it('keeps a part that holds items a part', () => {
    const m = doc([part('P', { x: 0, y: 0 }, 0), part('Q', { x: 400, y: 0 }, 1), item('q1', 'Q', 0)])
    expect(node(indentNode(m, 'Q'), 'Q')?.role).toBe('part')
  })
})

describe('outdentNode', () => {
  it('brings a node out of its parent to sit right after it', () => {
    const out = outdentNode(sample(), 'C')
    expect(node(out, 'C')).toMatchObject({ parentId: 'P', order: 1 })
    expect(drawn(out).split('\n').slice(0, 4)).toEqual(['P', '  A', '  C', '  B'])
  })

  it('out of a placed part makes a part, placed to read right after it', () => {
    const out = outdentNode(sample(), 'A')
    expect(node(out, 'A')?.role).toBe('part')
    expect(node(out, 'A')?.at).toBeDefined()
    expect(outlineTopOrder(out).map((n) => n.id)).toEqual(['P', 'A', 'Q', 'U1', 'U2'])
    // Its children go with it.
    expect(node(out, 'C')?.parentId).toBe('A')
  })

  it('out of an Unsorted item stays in Unsorted, after it', () => {
    const m = doc([part('P', { x: 0, y: 0 }, 0), item('U1', null, 1), item('k', 'U1', 0), item('U2', null, 2)])
    const out = outdentNode(m, 'k')
    expect(node(out, 'k')?.at).toBeUndefined()
    expect(outlineTopOrder(out).map((n) => n.id)).toEqual(['P', 'U1', 'k', 'U2'])
  })

  it('takes an Unsorted item out onto the canvas as a part after the placed ones', () => {
    const out = outdentNode(sample(), 'U2')
    expect(node(out, 'U2')?.role).toBe('part')
    expect(node(out, 'U2')?.at).toBeDefined()
    expect(outlineTopOrder(out).map((n) => n.id)).toEqual(['P', 'Q', 'U2', 'U1'])
  })

  it('a task comes out as a note, never a box', () => {
    const under = outdentNode(doc([part('P', { x: 0, y: 0 }, 0), item('T', 'P', 0, { taskId: 5 })]), 'T')
    expect(node(under, 'T')).toMatchObject({ parentId: null, role: 'item', taskId: 5 })
    expect(node(under, 'T')?.at).toBeDefined()
    const unsorted = outdentNode(doc([part('P', { x: 0, y: 0 }, 0), item('T', null, 1, { taskId: 5 })]), 'T')
    expect(node(unsorted, 'T')).toMatchObject({ parentId: null, role: 'item', taskId: 5 })
    expect(node(unsorted, 'T')?.at).toBeDefined()
  })

  it('does nothing for a placed node', () => {
    const m = sample()
    expect(outdentNode(m, 'P')).toBe(m)
  })
})

describe('moveAmongSiblings', () => {
  it('moves a child up and down among its siblings', () => {
    expect(node(moveAmongSiblings(sample(), 'B', -1), 'B')?.order).toBe(0)
    const m = sample()
    expect(moveAmongSiblings(m, 'B', 1)).toBe(m)
  })

  it('swaps two placed nodes’ places, so they swap in the reading order', () => {
    const out = moveAmongSiblings(sample(), 'Q', -1)
    expect(node(out, 'Q')?.at).toEqual({ x: 0, y: 0 })
    expect(outlineTopOrder(out).map((n) => n.id)).toEqual(['Q', 'P', 'U1', 'U2'])
  })

  it('moves an Unsorted item within Unsorted only', () => {
    const out = moveAmongSiblings(sample(), 'U2', -1)
    expect(outlineTopOrder(out).map((n) => n.id)).toEqual(['P', 'Q', 'U2', 'U1'])
    const m = sample()
    expect(moveAmongSiblings(m, 'U1', -1)).toBe(m)
  })
})

describe('backspaceAtStart', () => {
  it('removes a blank line and puts the caret at the end of the row above', () => {
    const m = doc([part('P', { x: 0, y: 0 }, 0), item('A', 'P', 0), item('E', 'P', 1, { text: '' })])
    const out = backspaceAtStart(m, 'E', 'A')
    expect(node(out.doc, 'E')).toBeUndefined()
    expect(out.focus).toEqual({ id: 'A', caret: 1 })
  })

  it('joins a line’s words onto the row above', () => {
    const m = doc([part('P', { x: 0, y: 0 }, 0), item('A', 'P', 0, { text: 'Hello' }), item('B', 'P', 1, { text: ' world' })])
    const out = backspaceAtStart(m, 'B', 'A')
    expect(node(out.doc, 'A')?.text).toBe('Hello world')
    expect(out.focus).toEqual({ id: 'A', caret: 5 })
  })

  it('leaves a node holding others, and the first row', () => {
    const m = sample()
    expect(backspaceAtStart(m, 'A', 'P').doc).toBe(m)
    expect(backspaceAtStart(m, 'P', null).doc).toBe(m)
  })
})

describe('pasteBranches', () => {
  const branches = parseOutlinePaste('One\n  One a\n  One b\nTwo')!

  it('adds the branches after the line, nested as pasted, the caret at the last line’s end', () => {
    const out = pasteBranches(sample(), 'B', branches)
    expect(drawn(out.doc).split('\n').slice(0, 8)).toEqual(['P', '  A', '    C', '  B', '  One', '    One a', '    One b', '  Two'])
    expect(node(out.doc, out.focus?.id ?? '')?.text).toBe('Two')
    expect(out.focus?.caret).toBe(3)
  })

  it('fills a blank line with the first branch', () => {
    const m = doc([part('P', { x: 0, y: 0 }, 0), item('E', 'P', 0, { text: '' })])
    const out = pasteBranches(m, 'E', branches)
    expect(drawn(out.doc)).toBe(['P', '  One', '    One a', '    One b', '  Two', '|'].join('\n'))
    expect(node(out.doc, 'E')?.text).toBe('One')
  })

  it('beside a part places each top branch as a part, in order, before what followed', () => {
    const out = pasteBranches(sample(), 'P', branches)
    const top = outlineTopOrder(out.doc)
    expect(top.map((n) => n.text)).toEqual(['P', 'One', 'Two', 'Q', 'U1', 'U2'])
    expect(top.slice(1, 3).every((n) => n.role === 'part' && n.at !== undefined)).toBe(true)
  })

  it('in Unsorted stays in Unsorted', () => {
    const out = pasteBranches(sample(), 'U1', branches)
    expect(drawn(out.doc).split('|')[1]?.trim().split('\n').map((l) => l.trimEnd())).toEqual(['U1', 'One', '  One a', '  One b', 'Two', 'U2'])
  })
})

describe('addTopNode', () => {
  it('places a part after every placed node, or adds an Unsorted item last', () => {
    const placed = addTopNode(sample(), 'placed', 'New')
    expect(outlineTopOrder(placed.doc).map((n) => n.text)).toEqual(['P', 'Q', 'New', 'U1', 'U2'])
    const loose = addTopNode(sample(), 'unsorted', 'Loose')
    expect(outlineTopOrder(loose.doc).map((n) => n.text)).toEqual(['P', 'Q', 'U1', 'U2', 'Loose'])
    expect(node(loose.doc, loose.id ?? '')?.at).toBeUndefined()
  })
})
