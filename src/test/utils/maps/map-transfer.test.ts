import { describe, expect, it } from 'vitest'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
import { clipOf, homelessTasks } from '../../../utils/maps/map-clip'
import { leftReading, linesGone, moveToMap } from '../../../utils/maps/map-transfer'

const AT = new Date('2026-12-01T09:00:00.000Z')
const mapOf = (id: number, nodes: MapNode[], links: MapDoc['links'] = []) => ({ id, name: `Map ${id}`, sortOrder: id, view: 'canvas' as const, nodes, links, createdAt: AT, modifiedAt: AT })
const box = (id: string, x: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId: null, order: 0, role: 'part', text: id, at: { x, y: 40 }, ...extra })
const item = (id: string, parentId: string, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order: 0, role: 'item', text: id, ...extra })
const line = (id: string, from: string, to: string) => ({ id, from, to, kind: 'link' }) as unknown as MapDoc['links'][number]

const garden = mapOf(1, [box('Beds', 0), item('Mulch', 'Beds', { taskId: 7, notes: 'Two bags' }), box('Paths', 400), box('Shed', 800)],
  [line('l1', 'Beds', 'Paths'), line('l2', 'Beds', 'Shed')])

describe('moveToMap', () => {
  it('boxes go beside what is there with what they hold, their task and the lines between them', () => {
    const out = moveToMap(garden, mapOf(2, [box('n1', 100, { width: 200 })]), ['Beds', 'Paths'])
    expect(out?.from.nodes.map((n) => n.id)).toEqual(['Shed'])
    expect(out?.from.links).toEqual([])
    const there = out?.to.nodes ?? []
    expect(there.map((n) => [n.text, n.at?.x])).toEqual([['n1', 100], ['Beds', 360], ['Mulch', undefined], ['Paths', 760]])
    expect(there.find((n) => n.text === 'Mulch')).toMatchObject({ taskId: 7, notes: 'Two bags', parentId: there[1]?.id })
    expect(out?.to.links).toHaveLength(1)
  })

  it('goes last into a box there, which opens with what it is in; a placed box or note loses its place and width', () => {
    const to = mapOf(2, [box('Yard', 100, { folded: true }), { ...box('Back', 0, { folded: true }), parentId: 'Yard', at: undefined }, item('Gate', 'Back')])
    const out = moveToMap(garden, to, ['Beds', 'Mulch'], 'Back')
    const there = out?.to.nodes ?? []
    const beds = there.find((n) => n.text === 'Beds')
    expect(beds).toMatchObject({ parentId: 'Back', order: 1, role: 'part' })
    expect(beds && ('at' in beds || 'width' in beds)).toBe(false)
    expect(there.find((n) => n.text === 'Mulch')).toMatchObject({ parentId: beds?.id, taskId: 7 })
    expect(there.filter((n) => n.folded)).toEqual([])
    expect(moveToMap(mapOf(1, [box('Chart', 0, { role: 'chart' })]), to, ['Chart'], 'Back')).toBeNull()
    expect(moveToMap(garden, to, ['Beds'], 'Gate')).toBeNull()
  })

  it('counts the lines to what stays, not those that go along', () => {
    expect(linesGone(garden, ['Beds'])).toBe(' (2 lines removed)')
    expect(linesGone(garden, ['Beds', 'Paths'])).toBe(' (1 line removed)')
    expect(linesGone(garden, ['Beds', 'Paths', 'Shed'])).toBe('')
    expect(linesGone(garden, ['Mulch'])).toBe('')
  })

  it('items go last in Unsorted', () => {
    const out = moveToMap(garden, mapOf(2, [{ id: 'n1', parentId: null, order: 0, role: 'item', text: 'Waiting' }]), ['Mulch'])
    const moved = out?.to.nodes.at(-1)
    expect(moved).toMatchObject({ text: 'Mulch', parentId: null, order: 1, taskId: 7 })
    expect(moved?.at).toBeUndefined()
    expect(out?.from.nodes.map((n) => n.id)).toEqual(['Beds', 'Paths', 'Shed'])
  })

  it('names a view that would leave its table behind', () => {
    const doc = mapOf(1, [box('Table', 0, { form: 'grid' }), box('Chart', 500, { role: 'chart', reads: 'Table' })])
    expect(leftReading(doc, ['Chart'])?.id).toBe('Chart')
    expect(leftReading(doc, ['Table', 'Chart'])).toBeUndefined()
  })
})

it('a pasted task is a task again only when it sits on no map, and only from a map here', () => {
  const clip = clipOf(garden, ['Beds'], false, { w: 0, h: 0 })
  if (!clip) throw new Error('nothing copied')
  const without = mapOf(1, [box('Shed', 800)])
  expect(homelessTasks(clip, [garden], () => true)(7)).toBe(false)
  expect(homelessTasks(clip, [without], () => true)(7)).toBe(true)
  expect(homelessTasks(clip, [without], () => false)(7)).toBe(false)
  expect(homelessTasks(clip, [mapOf(3, [])], () => true)(7)).toBe(false)
})
