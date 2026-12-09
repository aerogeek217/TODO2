import { describe, it, expect } from 'vitest'
import type { MapNode } from '../../../models/maps/map-doc'
import { canFoldAll, canUnfoldAll, foldAll, isAllFolded, unfoldAll } from '../../../utils/maps/fold-all'

/** Collapse all / Expand all: which nodes fold, what the control reads, and that nothing else changes. */

const n = (id: string, parentId: string | null, over: Partial<MapNode> = {}): MapNode => ({ id, parentId, order: 0, role: 'item', text: id, ...over })

const doc = () => ({
  nodes: [
    n('P', null, { role: 'part', at: { x: 0, y: 0 } }),
    n('P1', 'P'),
    n('P1a', 'P1', { folded: true }),
    n('P1a1', 'P1a'),
    n('Q', null, { role: 'part', at: { x: 400, y: 0 } }),
    n('Q1', 'Q'),
    n('Empty', null, { role: 'part', at: { x: 0, y: 300 } }),
    n('Note', null, { at: { x: 400, y: 300 } }),
    n('U', null),
    n('U1', 'U'),
  ],
})

describe('fold all', () => {
  it('folds every top-level node holding others, the parts inside left as they were', () => {
    const out = foldAll(doc())
    expect(out.nodes.filter((x) => x.folded).map((x) => x.id)).toEqual(['P', 'P1a', 'Q', 'U'])
    expect(out.nodes.find((x) => x.id === 'P1')?.folded).toBeUndefined()
    expect(isAllFolded(out)).toBe(true)
    expect(canFoldAll(out)).toBe(false)
  })

  it('keeps every place, word and order', () => {
    const before = doc()
    const out = foldAll(before)
    const unfolded = (x: MapNode) => ({ ...x, folded: undefined })
    expect(out.nodes.map(unfolded)).toEqual(before.nodes.map(unfolded))
  })

  it('unfold all opens every node at every depth', () => {
    const out = unfoldAll(foldAll(doc()))
    expect(out.nodes.some((x) => 'folded' in x)).toBe(false)
    expect(isAllFolded(out)).toBe(false)
    expect(canUnfoldAll(out)).toBe(false)
  })

  it('reads Collapse all until every foldable top is folded', () => {
    const d = doc()
    expect(isAllFolded(d)).toBe(false)
    const oneOpen = { nodes: foldAll(d).nodes.map((x) => (x.id === 'Q' ? n('Q', null, { role: 'part', at: { x: 400, y: 0 } }) : x)) }
    expect(isAllFolded(oneOpen)).toBe(false)
    expect(canFoldAll(oneOpen)).toBe(true)
  })

  it('a map with nothing to fold: the same map back, never folded', () => {
    const flat = { nodes: [n('A', null), n('B', null, { role: 'part', at: { x: 0, y: 0 } })] }
    expect(foldAll(flat)).toBe(flat)
    expect(unfoldAll(flat)).toBe(flat)
    expect(isAllFolded(flat)).toBe(false)
    expect(canFoldAll(flat)).toBe(false)
  })
})
