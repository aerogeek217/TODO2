import { describe, it, expect } from 'vitest'
import type { MapNode } from '../../../models/maps/map-doc'
import { searchMaps } from '../../../utils/maps/map-search'

type MapSearchHit = ReturnType<typeof searchMaps>[number]

/** The Maps palette's search: what it finds, in what order. */

const part = (id: string, text: string, x: number, y: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId: null, order: 0, role: 'part', text, at: { x, y }, ...extra })
const item = (id: string, parentId: string | null, order: number, text: string, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text, ...extra })

const PLAN: MapNode[] = [
  // Stored out of reading order: the right-hand part first.
  part('R', 'Venue options', 400, 0),
  part('L', 'Venue budget', 0, 0, { folded: true }),
  item('l1', 'L', 1, 'Second venue line'),
  item('l0', 'L', 0, 'First venue line'),
  item('deep', 'l0', 0, 'Venue deep inside'),
  item('note', null, 2, 'Loose venue note', { at: { x: 0, y: 300 } }),
  item('u', null, 0, 'Unsorted venue idea'),
  item('blank', null, 1, '   '),
  item('t', 'R', 0, 'Old words', { taskId: 10 }),
]
const SUPPORT: MapNode[] = [item('s', null, 0, 'Venue contacts')]

const source = (openMapId: number | null, tasks = [
  { id: 10, title: 'Book the venue' },
  { id: 11, title: 'Venue deposit' },
  { id: 12, title: 'Something else' },
]) => ({
  maps: [{ id: 1, name: 'Plan', nodes: PLAN }, { id: 2, name: 'Support', nodes: SUPPORT }],
  openMapId,
  tasks,
})

const label = (h: MapSearchHit) => (h.kind === 'item' ? `${h.mapName}:${h.nodeId}` : `task:${h.taskId}`)

describe('searchMaps', () => {
  it('finds parts, items in parts (folded too), loose notes and Unsorted items, in the outline’s order, then tasks on no map', () => {
    expect(searchMaps('venue', source(1)).map(label)).toEqual([
      'Plan:L', 'Plan:l0', 'Plan:deep', 'Plan:l1', 'Plan:R', 'Plan:t', 'Plan:note', 'Plan:u',
      'Support:s',
      'task:11',
    ])
  })

  it('puts the open map’s items first, then the other maps in the tabs’ order', () => {
    expect(searchMaps('venue', source(2)).map(label).slice(0, 2)).toEqual(['Support:s', 'Plan:L'])
    expect(searchMaps('venue', source(null)).map(label)[0]).toBe('Plan:L')
  })

  it('matches as the Tasks palette does: case-insensitive, the words anywhere, as typed', () => {
    expect(searchMaps('DEEP ins', source(1)).map(label)).toEqual(['Plan:deep'])
    expect(searchMaps('inside deep', source(1))).toEqual([])
    expect(searchMaps('  ', source(1))).toEqual([])
  })

  it('finds a task item by its task’s live title, not its stored words; a task not read by its own words', () => {
    const hit = searchMaps('book', source(1))
    expect(hit).toEqual([{ kind: 'item', mapId: 1, mapName: 'Plan', nodeId: 't', words: 'Book the venue' }])
    expect(searchMaps('old words', source(1))).toEqual([])
    expect(searchMaps('old words', source(1, [])).map(label)).toEqual(['Plan:t'])
  })

  it('lists a task on a map once, as its item, and a task on no map as a task', () => {
    const found = searchMaps('venue', source(1))
    expect(found.filter((h) => h.kind === 'task').map(label)).toEqual(['task:11'])
    expect(found.filter((h) => h.kind === 'item' && h.nodeId === 't')).toHaveLength(1)
    expect(searchMaps('something', source(1))).toEqual([{ kind: 'task', taskId: 12, title: 'Something else' }])
  })

  it('skips items with no words', () => {
    expect(searchMaps(' ', source(1))).toEqual([])
    expect(searchMaps('e', source(1)).some((h) => h.kind === 'item' && h.nodeId === 'blank')).toBe(false)
  })

  it('finds named charts, boards, and timelines (including collapsed ones) with object kind and source context', () => {
    const gridTable = part('T1', 'Candidates', 0, 0, { form: 'grid' })
    const chartObj: MapNode = { id: 'C1', parentId: null, order: 0, role: 'chart', text: 'Score Matrix', at: { x: 400, y: 0 }, reads: 'T1', folded: true }
    const boardObj: MapNode = { id: 'B1', parentId: null, order: 1, role: 'board', text: 'Status Matrix', at: { x: 400, y: 300 }, reads: 'T1' }
    const timelineObj: MapNode = { id: 'TL1', parentId: null, order: 2, role: 'timeline', text: 'Launch Matrix', at: { x: 400, y: 600 }, shows: { parts: ['T1'], loose: false } }
    const secondMapChart: MapNode = { id: 'C2', parentId: null, order: 0, role: 'chart', text: 'Score Matrix', at: { x: 0, y: 0 } }
    const hits = searchMaps('matrix', {
      maps: [
        { id: 1, name: 'Plan', nodes: [gridTable, chartObj, boardObj, timelineObj] },
        { id: 2, name: 'Archive', nodes: [secondMapChart] },
      ],
      openMapId: 1,
      tasks: [],
    })
    expect(hits).toEqual([
      { kind: 'item', mapId: 1, mapName: 'Plan', nodeId: 'C1', words: 'Score Matrix', objectKind: 'chart', context: 'Candidates' },
      { kind: 'item', mapId: 1, mapName: 'Plan', nodeId: 'B1', words: 'Status Matrix', objectKind: 'board', context: 'Candidates' },
      { kind: 'item', mapId: 1, mapName: 'Plan', nodeId: 'TL1', words: 'Launch Matrix', objectKind: 'timeline', context: 'Candidates' },
      { kind: 'item', mapId: 2, mapName: 'Archive', nodeId: 'C2', words: 'Score Matrix', objectKind: 'chart' },
    ])
  })
})
