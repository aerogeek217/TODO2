import { describe, expect, it } from 'vitest'
import { MAP_KIND_ICONS, MAP_STARTER_KINDS } from '../../../models/maps/map-kind'
import { MAP_NODE_LIMIT, MAP_TEXT_MAX, type MapDoc, type MapNode } from '../../../models/maps/map-doc'
import { backspaceAtStart, emptyLeaf, moveAmongSiblings, pasteBranches } from '../../../utils/maps/outline-edits'
import { addOption, compareOptions, createAndMove, groupRows, moveChoices, moveRows, rowDestination } from '../../../utils/maps/organize'
import { childrenOf, outlineTop, toggleOutlineOrder } from '../../../utils/maps/outline'
import { reviewIndex, reviewResults, setResolved } from '../../../utils/maps/review'
import { searchMaps } from '../../../utils/maps/map-search'

const at = { x: 40, y: 80 }
/** The starters in their glyphs' order: a question is 1, an option 2. */
const kinds = MAP_KIND_ICONS.flatMap((icon) => MAP_STARTER_KINDS.filter((k) => k.icon === icon)).map((kind, i) => ({ ...kind, id: i + 1, sortOrder: i }))
const kindId = (meaning: string) => kinds.find((k) => k.meaning === meaning)?.id
function sample(): MapDoc {
  const nodes: MapNode[] = [
    { id: 'q', parentId: null, order: 0, role: 'part', at, text: 'Venue' },
    { id: 'a', parentId: 'q', order: 0, role: 'item', text: 'Park' },
    { id: 'b', parentId: 'q', order: 1, role: 'item', text: 'Hall', notes: 'Dry', start: '2026-12-15', kindId: 2 },
    { id: 'c', parentId: 'a', order: 0, role: 'item', text: 'Rain', taskId: 91 },
    { id: 't', parentId: null, order: 1, role: 'part', text: 'Costs', at: { x: 400, y: at.y } },
    { id: 'u', parentId: null, order: 2, role: 'item', text: 'Unsorted' },
  ]
  return { name: 'Fair', sortOrder: 0, view: 'canvas', createdAt: new Date(), modifiedAt: new Date(),
    nodes, links: [{ id: 'l', from: 'b', to: 't', arrow: true, label: 'rent' }] }
}

it('moves whole branches from several places to a named box without changing their links', () => {
  const d = sample()
  const result = createAndMove(d, ['u', 'b', 'a', 'c'], ' Options ', at)
  expect(result.id).toBeTruthy()
  expect(childrenOf(result.doc, result.id).map((n) => n.id)).toEqual(['a', 'b', 'u'])
  expect(childrenOf(result.doc, 'a')[0]?.taskId).toBe(91)
  expect(result.doc.links).toEqual(d.links)
  expect(result.doc.nodes.find((n) => n.id === result.id)?.text).toBe('Options')
  expect(createAndMove(d, ['a'], ' ', at).doc).toBe(d)
})

it('projects horizontal movement onto the available branch depth', () => {
  const d = sample()
  expect(rowDestination(d, 'q', 'c', undefined, 'b', 1, new Set(['b']))).toEqual({ parentId: 'a', index: 1, depth: 1 })
  expect(rowDestination(d, 'q', 'a', 'b', 'c', -1, new Set(['c']))).toEqual({ parentId: 'q', index: 1, depth: 0 })
})

describe('Unresolved and Find in map', () => {
  const find = (doc: MapDoc, filter: Partial<Parameters<typeof reviewResults>[1]> = {}) => reviewResults(reviewIndex(doc, kinds), {
    mode: 'all', query: '', type: '', color: '', group: '', ...filter,
  }).map((r) => r.node.id)
  it('narrows by status, a task item’s its task’s; none, or one that is gone, is No status', () => {
    const doc = sample()
    const [q, a, , c, , u] = doc.nodes
    Object.assign(q!, { statusId: 3 })
    Object.assign(a!, { statusId: 3, taskId: 8 })
    Object.assign(c!, { statusId: 99 })
    const by = (status: string) => reviewResults(reviewIndex(doc, kinds, (id) => (id === 8 ? { title: 'Task', statusId: 4 } : undefined)),
      { mode: 'all', query: '', type: '', color: '', group: '', status }, [{ id: 3 }, { id: 4 }]).map((r) => r.node.id)
    expect(by('3')).toEqual([q!.id])
    expect(by('4')).toEqual([a!.id])
    expect(by('none')).toEqual(expect.arrayContaining([c!.id, u!.id]))
    expect(by('none')).not.toContain(q!.id)
    expect(by('')).toHaveLength(doc.nodes.length)
  })
  it('collects open questions, compared boxes and risks once, even inside a fold; never an item for being in Unsorted', () => {
    const doc = sample()
    Object.assign(doc.nodes[0]!, { form: 'comparison', folded: true, kindId: 1 })
    doc.nodes[1]!.kindId = 1
    doc.nodes[3]!.kindId = 5
    doc.nodes[4]!.kindId = 6
    doc.nodes[5]!.kindId = 5
    // t has the Decision type: what was decided, not something open.
    expect(find(doc, { mode: 'open' })).toEqual(['q', 'a', 'c', 'u'])
    expect(find(doc, { mode: 'open', group: 'Decisions' })).toEqual(['q'])
    doc.nodes[5]!.kindId = undefined
    expect(find(doc, { mode: 'open' })).toEqual(['q', 'a', 'c'])
    doc.nodes[5]!.kindId = 5
    const next = setResolved(doc, 'u', true)
    expect(find(next, { mode: 'open', group: 'Risks' })).toEqual(['c'])
    expect(find(next, { mode: 'resolved' })).toEqual(['u'])
    expect(setResolved(next, 'u', false)).toEqual(doc)
    expect(backspaceAtStart(next, 'u', 'a').doc).toBe(next)
  })
  it('files an item by what its type means, whatever the type is drawn with', () => {
    const doc = sample()
    doc.nodes[1]!.kindId = 5
    doc.nodes[2]!.kindId = 6
    // Risk drawn with the idea glyph is still a risk; Decision drawn with the risk glyph is not one.
    const redrawn = kinds.map((k) => k.name === 'Risk' ? { ...k, icon: 'idea' as const } : k.name === 'Decision' ? { ...k, icon: 'risk' as const } : k)
    const open = reviewResults(reviewIndex(doc, redrawn), { mode: 'open', query: '', type: '', color: '', group: 'Risks' })
    expect(open.map((r) => r.node.id)).toEqual(['a'])
  })
  it('names a task item by its task', () => {
    const index = reviewIndex(sample(), kinds, (id) => id === 91 ? { title: 'Check the forecast' } : undefined)
    expect(index.find((e) => e.node.id === 'c')?.title).toBe('Check the forecast')
    expect(index.find((e) => e.node.id === 'u')).toMatchObject({ title: 'Unsorted', unsorted: true })
  })
  it('matches details, both ends of lines, task notes, cells and effective colors in the map and palette', () => {
    const doc = { ...sample(), id: 1 }
    Object.assign(doc.nodes[2]!, { cells: { fee: 'Deposit' }, color: '#F0C' })
    expect(find(doc, { query: ' rent ' })).toEqual(['b', 't'])
    expect(find(doc, { query: 'dry', type: '2', color: '#ff00cc' })).toEqual(['b'])
    expect(find(doc, { query: 'DEPOSIT' })).toEqual(['b'])
    expect(find(doc, { query: 'rent', type: '1' })).toEqual([])
    const tasks = [{ id: 91, title: 'Rain', notes: 'Umbrellas' }]
    for (const query of ['deposit', 'umbrellas', 'dry', 'rent']) {
      expect(searchMaps(query, { maps: [doc], openMapId: 1, tasks }).length).toBeGreaterThan(0)
    }
  })
  it('indexes named canvas objects for Find in map while excluding them from Unresolved, Resolved, and type filters', () => {
    const doc = sample()
    Object.assign(doc.nodes[0]!, { form: 'grid' })
    Object.assign(doc.nodes[4]!, { form: 'grid' })
    doc.nodes.push(
      { id: 'ch', parentId: null, order: 0, role: 'chart', text: 'Budget Matrix', at: { x: 800, y: 0 }, reads: 't', folded: true },
      { id: 'bd', parentId: null, order: 1, role: 'board', text: 'Venue Board', at: { x: 800, y: 200 }, reads: 'q' },
      { id: 'tl', parentId: null, order: 2, role: 'timeline', text: 'Venue Schedule', at: { x: 800, y: 400 }, shows: { parts: ['q'], loose: false } },
    )
    const idx = reviewIndex(doc, kinds)
    expect(idx.find((e) => e.node.id === 'ch')).toMatchObject({ title: 'Budget Matrix', objectKind: 'chart', parent: 'Costs' })
    expect(idx.find((e) => e.node.id === 'bd')).toMatchObject({ title: 'Venue Board', objectKind: 'board', parent: 'Venue' })
    expect(idx.find((e) => e.node.id === 'tl')).toMatchObject({ title: 'Venue Schedule', objectKind: 'timeline', parent: 'Venue' })
    expect(find(doc, { query: 'matrix' })).toEqual(['ch'])
    expect(find(doc, { query: 'venue' })).toContain('bd')
    expect(find(doc, { query: 'venue' })).toContain('tl')
    expect(find(doc, { mode: 'open' })).not.toContain('ch')
    expect(find(doc, { mode: 'open' })).not.toContain('bd')
    expect(find(doc, { mode: 'open' })).not.toContain('tl')
    expect(find(doc, { mode: 'resolved' })).not.toContain('ch')
    expect(find(doc, { query: 'matrix', type: '1' })).toEqual([])
    expect(find(doc, { query: 'matrix', type: 'none' })).toEqual([])
  })
  it('reorders branches without disturbing their coordinates, then returns to canvas order', () => {
    const doc = sample()
    const next = moveAmongSiblings(toggleOutlineOrder(doc), 'q', 1)
    expect(outlineTop(next).placed.map((n) => n.id)).toEqual(['t', 'q'])
    expect(next.nodes.map((n) => n.at)).toEqual(doc.nodes.map((n) => n.at))
    expect(outlineTop(toggleOutlineOrder(next)).placed.map((n) => n.id)).toEqual(['q', 't'])
  })
  it('appends a typed option and gives the new title the caret', () => {
    const doc = sample()
    const out = addOption(doc, kinds, 'q')
    expect(childrenOf(out.doc, 'q').at(-1)).toMatchObject({ role: 'part', kindId: 2, id: out.focus?.id, text: '' })
    expect(out.doc.nodes[0]?.form).toBe('comparison')
    expect(out.doc.links).toBe(doc.links)
  })
})

describe('joining thoughts', () => {
  it('preserves both notes, dates, type, table values and incoming and outgoing connections', () => {
    const doc = sample()
    Object.assign(doc.nodes[1]!, { notes: 'Open', cells: { x: 'ten' } })
    Object.assign(doc.nodes[2]!, { cells: { y: 'one' } })
    doc.links.push({ id: 'k', from: 'u', to: 'b' })
    const out = backspaceAtStart(doc, 'b', 'a')
    expect(out.doc.nodes[1]).toMatchObject({ text: 'ParkHall', notes: 'Open\n\nDry', start: '2026-12-15', kindId: 2, cells: { x: 'ten', y: 'one' } })
    expect(out.doc.links).toEqual([{ ...doc.links[0], from: 'a' }, { id: 'k', from: 'u', to: 'a' }])
    expect(doc.nodes[2]?.id).toBe('b')
  })

  it.each([{ start: '2026-12-18' }, { kindId: 3 }, { text: 'x'.repeat(MAP_TEXT_MAX) }])('refuses conflicting or oversized joins', (edit) => {
    const doc = sample()
    Object.assign(doc.nodes[1]!, edit)
    const out = backspaceAtStart(doc, 'b', 'a')
    expect(out.doc).toBe(doc)
    expect(out.notice).toBeTruthy()
  })

  it('leaves ambiguous lines and both endpoints intact', () => {
    const doc = sample()
    doc.links.push({ id: 'k', from: 't', to: 'a' })
    expect(backspaceAtStart(doc, 'b', 'a').doc).toBe(doc)
    expect(backspaceAtStart(doc, 'b', 't').doc).toBe(doc)
  })
})

describe('organizing a selection', () => {
  it('leaves a blank linked and annotated row alone and refuses an oversized paste in full', () => {
    const doc = sample()
    const annotated = doc.nodes[2]!
    annotated.text = ''
    expect(emptyLeaf(doc, annotated)).toBe(false)
    const pasted = pasteBranches(doc, 'b', [{ text: 'Heading', children: [] }, { text: 'Last', children: [] }])
    expect(pasted.doc.nodes[2]).toMatchObject({ text: '', notes: 'Dry' })
    const oversized = Array.from({ length: MAP_NODE_LIMIT }, () => ({ text: 'Line', children: [] }))
    const out = pasteBranches(doc, 'a', oversized)
    expect(out.notice).toBeTruthy()
    expect(out.doc).toBe(doc)
  })
  it('groups roots in display order at the first selected position without duplicating children', () => {
    const doc = sample()
    const grouped = groupRows(doc, ['b', 'c', 'a'], at)
    const box = childrenOf(grouped.doc, 'q')[0]!
    expect(box.role).toBe('part')
    expect(childrenOf(grouped.doc, box.id).map((n) => n.id)).toEqual(['a', 'b'])
    expect(childrenOf(grouped.doc, 'a')[0]?.taskId).toBe(91)
    expect(grouped.doc.links).toEqual(doc.links)
    expect(moveChoices(grouped.doc, [box.id]).map((n) => n.id)).toEqual(['q'])
    expect(moveRows(grouped.doc, [box.id], 't')).toBe(grouped.doc)
  })
  it('places a new box when grouping Unsorted and unfolds the destination on move', () => {
    const doc = sample()
    const grouped = groupRows(moveRows(doc, ['a'], null), ['u', 'a'], at)
    const box = grouped.doc.nodes.find((n) => n.id === grouped.focus?.id)!
    expect(box.at).toEqual(at)
    expect(childrenOf(grouped.doc, box.id).map((n) => n.id)).toEqual(['u', 'a'])
    grouped.doc.nodes.find((n) => n.id === 't')!.folded = true
    const next = moveRows(grouped.doc, ['a', 'u'], 't')
    expect(next.nodes.find((n) => n.id === 't')?.folded).toBeUndefined()
    expect(childrenOf(next, 't').map((n) => n.id)).toEqual(['u', 'a'])
  })
  it('makes a table of typed options and a comparison that reads it, even without starter types', () => {
    const doc = sample()
    const below = { x: at.x, y: at.y + 300 }
    const { doc: next, focus } = compareOptions(doc, kinds, at, below, 'Where?', ['Library', 'Park'])
    const made = next.nodes.find((n) => n.id === focus?.id)
    expect(made).toMatchObject({ text: 'Where? comparison', role: 'comparison', at })
    const table = next.nodes.find((n) => n.id === made?.reads)
    expect(table).toMatchObject({ text: 'Where?', kindId: kindId('question'), role: 'part', form: 'grid', at: below })
    expect(childrenOf(next, table?.id ?? '').map((n) => [n.text, n.role, n.kindId])).toEqual([['Library', 'item', kindId('option')], ['Park', 'item', kindId('option')]])
    expect(compareOptions(doc, [], at, below, 'Which?', ['One', 'Two']).doc.nodes.at(-1)).toMatchObject({ role: 'comparison', at })
    expect(compareOptions(doc, kinds, at, below, 'Which?', ['One']).doc).toBe(doc)
  })
})
