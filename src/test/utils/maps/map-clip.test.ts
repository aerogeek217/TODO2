import { describe, expect, it } from 'vitest'
import { readMapClip } from '../../../data/maps/map-clip-read'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
import { clipOf, clipText, pasteClip, type MapClip } from '../../../utils/maps/map-clip'

const T0 = new Date('2026-12-01T09:00:00.000Z')
const doc = (id: number, nodes: MapNode[], links: MapDoc['links'] = []) =>
  ({ id, name: `Map ${id}`, sortOrder: id, view: 'canvas' as const, nodes, links, createdAt: new Date(T0.getTime() + id), modifiedAt: T0 })

const GARDEN = doc(1, [
  { id: 'n1', parentId: null, order: 0, role: 'part', text: 'Beds', at: { x: 100, y: 100 }, form: 'grid', columns: [{ id: 'c1', name: 'Count' }] },
  { id: 'n2', parentId: 'n1', order: 0, role: 'item', text: 'Mulch', notes: 'Two bags', taskId: 7, cells: { c1: '2' } },
  { id: 'n3', parentId: 'n1', order: 1, role: 'item', text: 'Straw', cells: { c1: '4' } },
  { id: 'n4', parentId: null, order: 1, role: 'item', text: 'Ask the library', at: { x: 400, y: 160 } },
  { id: 'n5', parentId: null, order: 2, role: 'chart', text: 'Counts', at: { x: 700, y: 100 }, reads: 'n1', chart: { y: 'c1' } },
], [{ id: 'l1', from: 'n1', to: 'n4', label: 'needs' }, { id: 'l2', from: 'n3', to: 'n4' }])
const OTHER = doc(2, [
  { id: 'n1', parentId: null, order: 0, role: 'part', text: 'Shed', at: { x: 0, y: 0 }, form: 'grid', columns: [{ id: 'c1', name: 'Size' }] },
  { id: 'n2', parentId: 'n1', order: 0, role: 'item', text: 'Door' },
])
const SIZE = { w: 500, h: 200 }

/** Copied from `from`, through the clipboard. */
function copied(from: typeof GARDEN, ids: string[], items = false): MapClip {
  const read = readMapClip(JSON.stringify(clipOf(from, ids, items, SIZE)))
  if (!read) throw new Error('did not read')
  return read
}
const byText = (d: MapDoc, text: string) => d.nodes.filter((n) => n.text === text).at(-1)

describe('a clip of canvas things', () => {
  it('pasted on another map is whole and new: details, cells, the line between, where they stood', () => {
    const out = pasteClip(OTHER, copied(GARDEN, ['n1', 'n4']), { at: { x: 50, y: 60 } })
    expect(out.doc.nodes.slice(0, 2)).toEqual(OTHER.nodes)
    const [beds, note, mulch] = [byText(out.doc, 'Beds'), byText(out.doc, 'Ask the library'), byText(out.doc, 'Mulch')]
    expect(out.ids).toEqual([beds?.id, note?.id])
    expect([beds?.at, note?.at]).toEqual([{ x: 50, y: 60 }, { x: 350, y: 120 }])
    expect(mulch).toMatchObject({ parentId: beds?.id, notes: 'Two bags', cells: { [beds?.columns?.[0]?.id ?? '']: '2' } })
    expect(mulch).not.toHaveProperty('taskId')
    expect(out.doc.links.map(({ from, to, label }) => ({ from, to, label }))).toContainEqual({ from: beds?.id, to: note?.id, label: 'needs' })
    expect(out.doc.links).toHaveLength(2)
    expect(new Set(out.doc.nodes.map((n) => n.id)).size).toBe(out.doc.nodes.length)
  })

  it('a chart without its table reads it still on its own map, and nothing on another', () => {
    const clip = copied(GARDEN, ['n5'])
    expect(pasteClip(GARDEN, clip, { at: { x: 0, y: 0 } }).doc.nodes.at(-1)).toMatchObject({ text: 'Counts', reads: 'n1', chart: { y: 'c1' } })
    const away = pasteClip(OTHER, clip, { at: { x: 0, y: 0 } }).doc
    expect(away.nodes).toHaveLength(3)
    expect(away.nodes.at(-1)).toMatchObject({ text: 'Counts' })
    expect(away.nodes.at(-1)).not.toHaveProperty('reads')
    expect(away.nodes.at(-1)).not.toHaveProperty('chart')
    // Its table is not in what another app gets.
    expect(clipText(clip, { kinds: [] })).toBe('Counts\n')
  })

  it('is an outline to another app', () => {
    expect(clipText(copied(GARDEN, ['n1']), { kinds: [] })).toBe('Beds\n  - Mulch\n  - Straw\n')
  })
})

describe('a clip of items', () => {
  it('goes last in the box pasted into, its cells kept in its own table alone', () => {
    const clip = copied(GARDEN, ['n2', 'n3'], true)
    expect(clipText(clip, { kinds: [] })).toBe('- Mulch\n- Straw\n')
    const rows = (d: MapDoc) => d.nodes.filter((n) => n.parentId === 'n1').sort((a, b) => a.order - b.order)
    const home = rows(pasteClip(GARDEN, clip, { into: 'n1' }).doc)
    expect(home.map((n) => [n.text, n.cells?.c1])).toEqual([['Mulch', '2'], ['Straw', '4'], ['Mulch', '2'], ['Straw', '4']])
    expect(home[2]).toMatchObject({ notes: 'Two bags' })
    expect(home[2]).not.toHaveProperty('at')
    const away = rows(pasteClip(OTHER, clip, { into: 'n1' }).doc)
    expect(away.map((n) => [n.text, n.cells])).toEqual([['Door', undefined], ['Mulch', undefined], ['Straw', undefined]])
  })

  it('goes to Unsorted with no box, and one inside another goes once', () => {
    const nested = doc(3, [...OTHER.nodes, { id: 'n3', parentId: 'n2', order: 0, role: 'item', text: 'Hinge' }])
    const out = pasteClip(GARDEN, copied(nested, ['n2', 'n3'], true), { into: null })
    expect(byText(out.doc, 'Door')).toMatchObject({ parentId: null })
    expect(byText(out.doc, 'Door')).not.toHaveProperty('at')
    expect(byText(out.doc, 'Hinge')?.parentId).toBe(byText(out.doc, 'Door')?.id)
    expect(out.ids).toHaveLength(1)
  })
})

describe('readMapClip', () => {
  it('reads nothing of what is not a clip', () => {
    for (const raw of ['', '{', 'null', '{"version":2}', JSON.stringify({ version: 1, roots: ['n1'], map: { id: 1, made: 1 }, nodes: 'x' }), JSON.stringify({ ...clipOf(GARDEN, ['n1'], false, SIZE), roots: ['n2'] })]) {
      expect(readMapClip(raw)).toBeNull()
    }
  })
})
