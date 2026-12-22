import { describe, it, expect } from 'vitest'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
import { MAP_STARTER_KINDS, type PersistedMapKind } from '../../../models/maps/map-kind'
import { mapAsText } from '../../../utils/maps/map-text'
import { parseOutlinePaste } from '../../../utils/maps/outline-paste'
import { pasteBranches } from '../../../utils/maps/outline-edits'
import { childrenOf, outlineTop } from '../../../utils/maps/outline'
import { linkRefs } from '../../../utils/maps/map-links'

/** Copy as text: the format, and pasting it back into an outline rebuilding the same branches. */

const kinds: PersistedMapKind[] = MAP_STARTER_KINDS.map((k, i) => ({ ...k, id: i + 1, sortOrder: i }))
const kindId = (name: string) => kinds.find((k) => k.name === name)?.id
const T0 = new Date('2026-12-08T09:00:00.000Z')

const n = (id: string, parentId: string | null, order: number, text: string, over: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text, ...over })

/** A small map with everything the text shows: parts read off the canvas, a sequence, kinds, a task, notes, lines and Unsorted. */
function sample(): MapDoc {
  return {
    name: 'Spring fair',
    sortOrder: 0,
    view: 'canvas',
    createdAt: T0,
    modifiedAt: T0,
    nodes: [
      // Placed second in reading order (to the right of The idea), though first in the array.
      n('Q', null, 0, 'Where do we hold it?', { role: 'part', kindId: kindId('Question'), at: { x: 500, y: 20 } }),
      n('O1', 'Q', 0, 'The park', { role: 'part', kindId: kindId('Option') }),
      n('O1a', 'O1', 0, 'Room for everyone', { kindId: kindId('For') }),
      n('O1b', 'O1', 1, 'Needs more helpers than we have', { kindId: kindId('Against'), notes: 'Left out of the text' }),
      n('A', null, 1, 'The idea', { role: 'part', at: { x: 40, y: 40 } }),
      n('A1', 'A', 0, 'Neighbors want a fair'),
      n('A2', 'A', 1, 'Do we charge for stalls?', { kindId: kindId('Question') }),
      n('G', null, 2, 'Getting ready', { role: 'part', steps: true, at: { x: 40, y: 400 } }),
      n('G1', 'G', 0, 'Measure the park for the stalls', { taskId: 7 }),
      n('G2', 'G', 1, 'Draft the plan for the committee'),
      n('G3', 'G', 2, 'Pick one place', { kindId: kindId('Decision') }),
      n('N', null, 3, 'Could the library lend us chairs?', { at: { x: 600, y: 420 }, kindId: kindId('Idea') }),
      n('U1', null, 4, 'The bakery asked about a stall twice'),
      n('U2', null, 5, 'Is the April date movable?', { kindId: kindId('Question'), folded: true }),
      n('U2a', 'U2', 0, 'Ask the library'),
    ],
    links: [
      { id: 'l1', from: 'A2', to: 'G2', arrow: true, label: 'decide first' },
      { id: 'l2', from: 'O1b', to: 'U1', label: 'holds up' },
    ],
  }
}

const tasks = new Map([[7, { title: 'Measure the park for the stalls', done: true }]])
const taskOf = (node: MapNode) => (node.taskId !== undefined ? tasks.get(node.taskId) ?? null : null)

const EXPECTED = [
  'The idea',
  '  - Neighbors want a fair',
  '  - Question: Do we charge for stalls?',
  '      then: Draft the plan for the committee (decide first)',
  '',
  'Question: Where do we hold it?',
  '  Option: The park',
  '    + Room for everyone',
  '    – Needs more helpers than we have',
  '        see also: The bakery asked about a stall twice (holds up)',
  '',
  'Getting ready',
  '  1. [x] Measure the park for the stalls',
  '  2. Draft the plan for the committee',
  '  3. Decision: Pick one place',
  '',
  '- Idea: Could the library lend us chairs?',
  '',
  'Unsorted',
  '  - The bakery asked about a stall twice',
  '      see also: Needs more helpers than we have (holds up)',
  '  - Question: Is the April date movable?',
  '    - Ask the library',
  '',
].join('\n')

describe('mapAsText', () => {
  it('writes the map in the order read off the canvas, Unsorted last, notes left out', () => {
    expect(mapAsText(sample(), { kinds, taskOf })).toBe(EXPECTED)
  })

  it('an open task shows an empty box; a task’s live title is written, not the stored copy', () => {
    const doc = sample()
    const open = (node: MapNode) => (node.taskId === 7 ? { title: 'Renamed on the Tasks side', done: false } : null)
    expect(mapAsText(doc, { kinds, taskOf: open })).toContain('  1. [ ] Renamed on the Tasks side\n')
  })

  it('with no kinds every item is a plain line, and a kind that is gone is no word', () => {
    const text = mapAsText(sample(), { kinds: [] })
    expect(text).toContain('Where do we hold it?\n  The park\n    - Room for everyone\n')
    expect(text).not.toMatch(/Question:|Option:|^\s*\+ /m)
  })

  it('blank words read as Box / Item; an empty map is no text', () => {
    const doc: MapDoc = { ...sample(), nodes: [n('P', null, 0, '', { role: 'part', at: { x: 0, y: 0 } }), n('P1', 'P', 0, '   ')], links: [] }
    expect(mapAsText(doc, { kinds })).toBe('Box\n  - Item\n')
    expect(mapAsText({ nodes: [], links: [] }, { kinds })).toBe('')
  })

  it('a stored cycle is written once, not forever', () => {
    const doc: MapDoc = { ...sample(), nodes: [n('P', null, 0, 'Top', { role: 'part', at: { x: 0, y: 0 } }), n('X', 'Y', 0, 'X'), n('Y', 'X', 0, 'Y')], links: [] }
    expect(mapAsText(doc, { kinds })).toBe('Top\n')
  })
})

/** A map's branches as words, kinds, roles, sequences and lines, in outline order: what a paste must rebuild. */
function shape(doc: MapDoc) {
  const kindName = (node: MapNode) => kinds.find((k) => k.id === node.kindId)?.name ?? null
  const walk = (node: MapNode): unknown => ({
    text: node.text,
    role: node.role,
    kind: kindName(node),
    ...(node.steps ? { steps: true } : {}),
    refs: linkRefs(doc, node.id).map(({ link, other }) => `${link.arrow ? 'then' : 'see also'} ${other.text}${link.label ? ` (${link.label})` : ''}`),
    children: childrenOf(doc, node.id).map(walk),
  })
  return outlineTop(doc).placed.map(walk)
}

describe('Copy as text pasted back', () => {
  it('rebuilds the same branches in a new map’s outline: parts, kinds, sequences, notes and lines', () => {
    const fresh: MapDoc = { ...sample(), nodes: [n('first', null, 0, '', { role: 'part', at: { x: 40, y: 40 } })], links: [] }
    const branches = parseOutlinePaste(EXPECTED)
    expect(branches).not.toBeNull()
    const pasted = pasteBranches(fresh, 'first', branches ?? [], kinds).doc
    const got = shape(pasted) as { text: string }[]
    const want = shape(sample()) as { text: string }[]
    // The placed parts and the loose note come back as they were, in order.
    expect(got.slice(0, 4)).toEqual(want)
    // Unsorted comes back as a part of that name, holding its items (the link to it kept).
    expect(got[4]).toMatchObject({
      text: 'Unsorted',
      role: 'part',
      children: [
        { text: 'The bakery asked about a stall twice', refs: ['see also Needs more helpers than we have (holds up)'] },
        { text: 'Is the April date movable?', kind: 'Question', children: [{ text: 'Ask the library' }] },
      ],
    })
    expect(pasted.links).toHaveLength(2)
  })

  it('reads its own text again the same way (the round trip is stable)', () => {
    const fresh: MapDoc = { ...sample(), nodes: [n('first', null, 0, '', { role: 'part', at: { x: 40, y: 40 } })], links: [] }
    const once = pasteBranches(fresh, 'first', parseOutlinePaste(EXPECTED) ?? [], kinds).doc
    const twice = mapAsText(once, { kinds })
    // The task box is gone (a paste makes no task); the rest reads alike, Unsorted now a part of that name.
    expect(twice).toBe(EXPECTED.replace('[x] ', ''))
  })

  it('a plain indented paste with no marks still reads as items under items', () => {
    const fresh: MapDoc = { ...sample(), nodes: [n('first', null, 0, '', { role: 'part', at: { x: 40, y: 40 } })], links: [] }
    const pasted = pasteBranches(fresh, 'first', parseOutlinePaste('Top\n  Middle\n    Leaf\nNext') ?? [], kinds).doc
    expect(pasted.nodes.map((x) => [x.text, x.role])).toEqual([['Top', 'part'], ['Middle', 'item'], ['Leaf', 'item'], ['Next', 'part']])
  })

  /** `nodes` and `links` copied as text, pasted into an empty map: that map. */
  const roundTrip = (nodes: MapNode[], links: MapDoc['links'] = []) => {
    const doc: MapDoc = { ...sample(), nodes, links }
    const fresh: MapDoc = { ...sample(), nodes: [n('first', null, 0, '', { role: 'part', at: { x: 40, y: 40 } })], links: [] }
    const text = mapAsText(doc, { kinds })
    return { text, doc, pasted: pasteBranches(fresh, 'first', parseOutlinePaste(text) ?? [], kinds).doc }
  }
  const box = (id: string, order: number, text: string, over: Partial<MapNode> = {}) => n(id, null, order, text, { role: 'part', at: { x: 40, y: 40 + order * 200 }, ...over })

  it('a box’s title keeps its number', () => {
    const { text, doc, pasted } = roundTrip([box('A', 0, '1. Discovery'), n('A1', 'A', 0, 'Talk to the neighbors'), box('B', 1, '2) Build'), box('C', 2, '2027. A year')])
    expect(text).toContain('1\\. Discovery\n')
    expect(text).toContain('2027. A year')
    expect(shape(pasted)).toEqual(shape(doc))
  })

  it('plain words before a colon stay words, though a type has that name', () => {
    const { text, doc, pasted } = roundTrip([box('A', 0, 'Decision: paint it'), n('A1', 'A', 0, 'question: which color?'), n('A2', 'A', 1, 'Note: two coats', { kindId: kindId('Risk') }), n('A3', 'A', 2, 'Paint: green'), box('B', 1, 'Then: rest')])
    expect(text).toContain('- Paint: green\n')
    expect(shape(pasted)).toEqual(shape(doc))
  })

  it('a line’s label keeps its brackets', () => {
    for (const label of ['cost (est)', '(est)', 'a) or (b', 'open (']) {
      const { doc, pasted } = roundTrip([box('A', 0, 'Fence'), box('B', 1, 'Paint (green)')], [{ id: 'l1', from: 'A', to: 'B', arrow: true, label }])
      expect(shape(pasted), label).toEqual(shape(doc))
      expect(pasted.links).toHaveLength(1)
    }
  })

  /** Where each line ends, by place in the text rather than words. */
  const ends = (doc: MapDoc) => {
    const order: string[] = []
    const walk = (node: MapNode) => { order.push(node.id); childrenOf(doc, node.id).forEach(walk) }
    outlineTop(doc).placed.forEach(walk)
    return doc.links.map((l) => ({ from: order.indexOf(l.from), to: order.indexOf(l.to), label: l.label }))
  }

  it('a line ends on the same one of several with the same words', () => {
    const nodes = [box('A', 0, 'Hall'), n('A1', 'A', 0, 'Chairs'), box('B', 1, 'Garden'), n('B1', 'B', 0, 'Chairs'), box('C', 2, 'Chairs')]
    for (const to of ['A1', 'B1', 'C']) {
      const { text, doc, pasted } = roundTrip([...nodes, box('D', 3, 'Order them')], [{ id: 'l1', from: 'D', to, arrow: true, label: 'soon' }])
      expect(text).toContain(`then: Chairs [${['A1', 'B1', 'C'].indexOf(to) + 1} of 3] (soon)\n`)
      expect(ends(pasted), to).toEqual(ends(doc))
    }
    // Two of the same words joined to each other.
    const pair = roundTrip(nodes, [{ id: 'l1', from: 'A1', to: 'B1' }])
    expect(ends(pair.pasted)).toEqual(ends(pair.doc))
  })

  it('a label that reads as part of another item’s words does not move the line to it', () => {
    const { doc, pasted } = roundTrip([box('A', 0, 'Start'), box('B', 1, 'Plan'), box('C', 2, 'Plan (draft)')], [{ id: 'l1', from: 'A', to: 'B', arrow: true, label: 'draft' }])
    expect(ends(pasted)).toEqual(ends(doc))
  })

  it('words that look like a mark, or hold a backslash, come back as they were', () => {
    const odd = ['- dash', '+ plus', '-', '---', '# hash', '3.', '1\\. one', '1\\\\. one', '\\- dash', '\\\\- dash', '[ ] box', '[x] done', '\\[ ] box', 'Risk\\: x', 'other\\: x', '\\\\server\\share', 'see also: this', 'Then: that', '1.5 meters', 'C:\\temp', '1. Risk: x']
    for (const words of odd) {
      const { doc, pasted } = roundTrip([box('A', 0, words), n('A1', 'A', 0, words), n('A2', 'A', 1, words, { kindId: kindId('Risk') }), n('A3', 'A', 2, words, { kindId: kindId('For') }), box('B', 1, words, { kindId: kindId('Risk') })])
      expect(shape(pasted), words).toEqual(shape(doc))
    }
  })

  it('a map of one line is written plain: a paste takes one line as it is', () => {
    expect(mapAsText({ nodes: [box('A', 0, '1. Discovery')], links: [] }, { kinds })).toBe('1. Discovery\n')
  })
})
