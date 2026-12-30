import { describe, it, expect } from 'vitest'
import { checkLink, linkRefs, linkTargets, parentsOf, shownEnd } from '../../../utils/maps/map-links'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'

/** P (folded) holds Q (folded) holds a; R holds b; c in Unsorted; a cross-link a – b and an arrow b → c. */
function sample(): Pick<MapDoc, 'nodes' | 'links'> {
  const n = (id: string, parentId: string | null, role: MapNode['role'] = 'item', extra: Partial<MapNode> = {}): MapNode =>
    ({ id, parentId, order: 0, role, text: id.toUpperCase(), ...extra })
  return {
    nodes: [
      n('P', null, 'part', { at: { x: 0, y: 0 }, folded: true }),
      n('Q', 'P', 'part', { folded: true }),
      n('a', 'Q'),
      n('R', null, 'part', { at: { x: 400, y: 0 } }),
      n('b', 'R'),
      n('c', null),
    ],
    links: [
      { id: 'l1', from: 'a', to: 'b', label: 'related' },
      { id: 'l2', from: 'b', to: 'c', arrow: true },
    ],
  }
}

describe('map links', () => {
  it('checks what a line may join: items, notes and parts, never itself, a timeline, or a part and what is in it; one line a pair', () => {
    const doc = sample()
    expect(checkLink(doc, 'a', 'c')).toBe('ok')
    expect(checkLink(doc, 'a', 'a')).toBe('self')
    // A part, nested or not, folded or not.
    expect(checkLink(doc, 'a', 'R')).toBe('ok')
    expect(checkLink(doc, 'b', 'Q')).toBe('ok')
    expect(checkLink(doc, 'P', 'R')).toBe('ok')
    // Not a part and what is inside it, either way.
    expect(checkLink(doc, 'a', 'P')).toBe('inside')
    expect(checkLink(doc, 'Q', 'a')).toBe('inside')
    expect(checkLink(doc, 'b', 'R')).toBe('inside')
    expect(checkLink(doc, 'b', 'a')).toBe('linked')
    expect(checkLink(doc, 'a', 'zz')).toBe('missing')
    expect(linkTargets(doc, 'a').map((x) => x.id)).toEqual(['R', 'c'])
    const withTimeline = { ...doc, nodes: [...doc.nodes, { id: 'T', parentId: null, order: 9, role: 'timeline' as const, text: 'T', at: { x: 0, y: 500 } }] }
    expect(checkLink(withTimeline, 'a', 'T')).toBe('timeline')
    expect(checkLink(withTimeline, 'T', 'R')).toBe('timeline')
  })

  it('checks a line moved to a new end as if it were not there (it may go back where it was)', () => {
    const doc = sample()
    // l1 joins a and b: moving its end to b again is fine, another line onto a–b is not.
    expect(checkLink(doc, 'a', 'b', 'l1')).toBe('ok')
    expect(checkLink(doc, 'a', 'b', 'l2')).toBe('linked')
  })

  it('draws an end folded away at the outermost folded box it is in', () => {
    const doc = sample()
    expect(shownEnd(doc, 'a')).toBe('P')
    expect(shownEnd(doc, 'Q')).toBe('P')
    expect(shownEnd(doc, 'P')).toBe('P')
    expect(shownEnd(doc, 'b')).toBe('b')
    expect(parentsOf(doc, 'a').map((x) => x.id)).toEqual(['Q', 'P'])
  })

  it('lists references as board 3 does: a cross-link at both ends, an arrow where it starts', () => {
    const doc = sample()
    expect(linkRefs(doc, 'a').map((r) => [r.link.id, r.other.id])).toEqual([['l1', 'b']])
    expect(linkRefs(doc, 'b').map((r) => [r.link.id, r.other.id])).toEqual([['l1', 'a'], ['l2', 'c']])
    expect(linkRefs(doc, 'c')).toEqual([])
  })

  it('survives a stored cycle', () => {
    const doc = { nodes: [{ id: 'x', parentId: 'y', order: 0, role: 'item', text: '' }, { id: 'y', parentId: 'x', order: 0, role: 'item', text: '', folded: true }] } satisfies Pick<MapDoc, 'nodes'>
    expect(shownEnd(doc, 'x')).toBe('y')
  })
})
