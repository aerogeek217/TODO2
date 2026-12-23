import { describe, it, expect, beforeEach } from 'vitest'
import { db, CURRENT_DB_VERSION } from '../../../data/database'
import { TASK_CHILD_TABLE_NAMES, DATA_TABLE_NAMES } from '../../../data/tables'
import { prepareImport } from '../../../data/import-pipeline'
import { restoreFromImportData } from '../../../data/restore'
import { buildExportData } from '../../../data/export-data'
import { rowFixes, sanitizeRow, validateRow } from '../../../data/import-validation'
import { auditData, cleanupIssues } from '../../../data/audit'
import { todoRepository } from '../../../data'
import { mapRepository } from '../../../data/maps/map-repository'
import { MAP_COLOR_RULE_LIMIT, MAP_COLOR_VALUE_MAX, MAP_FORMULA_MAX, MAP_LINK_LIMIT, MAP_NODE_LIMIT, MAP_OPTION_LIMIT, MAP_OPTION_MAX, MAP_TEXT_MAX, type MapDoc } from '../../../models/maps/map-doc'
import { SCHEMA_VERSION_KEY } from '../../../data/file-version'
import { makeTodo, resetDb } from '../../helpers'

/**
 * The two Maps tables in the data layer: the registry carries them (export,
 * restore, the audit), the import repairs a malformed map rather than
 * refusing it, and a task's delete never takes a map with it.
 */

const at = (iso: string) => new Date(iso)

function sampleMap(over: Partial<MapDoc> = {}): MapDoc & { id: number } {
  return {
    id: 1,
    name: 'Plan',
    sortOrder: 0,
    view: 'outline',
    nodes: [
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'Part', at: { x: 10, y: 20 } },
      { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'First', taskId: 1, kindId: 1 },
      { id: 'b', parentId: 'p', order: 1, role: 'item', text: 'Second' },
    ],
    links: [{ id: 'l1', from: 'a', to: 'b', label: 'see also' }],
    createdAt: at('2026-12-01T09:00:00.000Z'),
    modifiedAt: at('2026-12-02T09:00:00.000Z'),
    ...over,
  }
}

/** A whole-database file holding `maps` (and `mapKinds`), as an export writes it. */
function fileWith(tables: Record<string, unknown>, version: number = CURRENT_DB_VERSION): unknown {
  return JSON.parse(JSON.stringify({ [SCHEMA_VERSION_KEY]: version, todos: [], settings: [], ...tables }))
}

beforeEach(async () => {
  await resetDb()
})

describe('the Maps tables in the registry', () => {
  it('are data tables, and neither is a table of a taskâ€™s own rows', () => {
    expect(DATA_TABLE_NAMES).toContain('maps')
    expect(DATA_TABLE_NAMES).toContain('mapKinds')
    expect(TASK_CHILD_TABLE_NAMES as readonly string[]).not.toContain('maps')
    expect(TASK_CHILD_TABLE_NAMES as readonly string[]).not.toContain('mapKinds')
  })

  it('a taskâ€™s delete leaves the map that holds it (the item keeps its taskId until Maps lets it go)', async () => {
    await db.todos.add(makeTodo({ id: 1 }))
    await db.maps.add(sampleMap())
    await todoRepository.bulkDelete([1])
    expect(await db.todos.count()).toBe(0)
    const [map] = await db.maps.toArray()
    expect(map?.nodes.find((n) => n.id === 'a')).toMatchObject({ text: 'First', taskId: 1 })
  })

  it('an export carries both tables and an import brings them back', async () => {
    await db.maps.add(sampleMap())
    await db.mapKinds.add({ id: 1, name: 'Question', icon: 'question', color: '#5b8def', sortOrder: 0 })
    const prepared = prepareImport(JSON.parse(JSON.stringify(await buildExportData())))
    if (!prepared.ok) throw new Error(prepared.error)
    expect(prepared.warnings).toEqual([])
    await resetDb()
    await restoreFromImportData(prepared.data)
    expect(await db.maps.toArray()).toEqual([sampleMap()])
    expect(await db.mapKinds.toArray()).toEqual([{ id: 1, name: 'Question', icon: 'question', meaning: 'question', color: '#5b8def', sortOrder: 0 }])
  })

  it('a v92 file (no Maps tables) imports with both tables empty', async () => {
    await db.maps.add(sampleMap())
    const prepared = prepareImport(fileWith({}, 92))
    if (!prepared.ok) throw new Error(prepared.error)
    expect(prepared.sourceVersion).toBe(92)
    expect(prepared.data.maps).toEqual([])
    expect(prepared.data.mapKinds).toEqual([])
    await restoreFromImportData(prepared.data)
    expect(await db.maps.count()).toBe(0)
    expect(await db.mapKinds.count()).toBe(0)
  })
})

describe('importing a map', () => {
  it('renames the later of two columns with one name, so formulas go on reading the first', () => {
    const { map, warnings } = importMaps([{ ...sampleMap({
      nodes: [{ id: 'p', parentId: null, order: 0, role: 'part', text: 'P', at: { x: 0, y: 0 }, form: 'grid', columns: [{ id: 'c1', name: 'Cost' }, { id: 'c2', name: 'cost' }, { id: 'c3', name: 'Twice', formula: '=Cost * 2' }] }],
      links: [],
    }), lastIds: { n: 12, c: 'x', l: -1 } }])
    expect(map?.nodes[0]?.columns?.map((c) => c.name)).toEqual(['Cost', 'cost 2', 'Twice'])
    expect(map?.lastIds).toEqual({ n: 12 })
    expect(warnings.join()).toContain('column renamed')
  })

  function importMaps(maps: unknown[]) {
    const prepared = prepareImport(fileWith({ maps }))
    if (!prepared.ok) throw new Error(prepared.error)
    return { map: prepared.data.maps[0], warnings: prepared.warnings }
  }

  it('takes a sound map as it is, with no warning', () => {
    const { map, warnings } = importMaps([sampleMap()])
    expect(warnings).toEqual([])
    expect(map).toEqual(sampleMap())
  })

  it('refuses a map whose id doesnâ€™t read', () => {
    const prepared = prepareImport(fileWith({ maps: [{ ...sampleMap(), id: 'one' }] }))
    expect(prepared.ok).toBe(false)
  })

  it('repairs the top level: a blank name, an unknown drawing, a bad order, bad dates, nodes that are not a list', () => {
    const { map, warnings } = importMaps([{ id: 3, name: '  ', view: 'radial', sortOrder: 'x', createdAt: 'never', nodes: 'all', links: null }])
    expect(map).toMatchObject({ id: 3, name: 'Map', view: 'canvas', sortOrder: Number.MAX_SAFE_INTEGER, nodes: [], links: [] })
    expect(map?.createdAt).toBeInstanceOf(Date)
    expect(warnings).toEqual(['Fixed 1 map: "  " (name reset, order reset, drawing reset, dates reset, items dropped)'])
  })

  it('opens a map stored as radial or tree on the Canvas, on import as on reading', async () => {
    for (const view of ['radial', 'tree']) {
      const { map, warnings } = importMaps([{ ...sampleMap(), view }])
      expect(map?.view).toBe('canvas')
      expect(map?.nodes).toEqual(sampleMap().nodes)
      expect(warnings).toEqual(['Fixed 1 map: "Plan" (drawing reset)'])
    }
    await db.maps.add({ ...sampleMap(), view: 'tree' } as never)
    expect((await mapRepository.getAll())[0]?.map.view).toBe('canvas')
  })

  it('keeps an item’s and a part’s dates; drops a value that is not a day, swaps an end before its start, drops a task item’s', () => {
    const doc = sampleMap({
      nodes: [
        { id: 'p', parentId: null, order: 0, role: 'part', text: 'Part', at: { x: 0, y: 0 }, start: '2027-01-04', end: '2027-02-01' },
        { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'A', start: '2027-03-01', end: '2027-02-01' },
        { id: 'b', parentId: 'p', order: 1, role: 'item', text: 'B', start: 'soon', end: '2027-02-30' },
        { id: 'c', parentId: 'p', order: 2, role: 'item', text: 'C', end: '2027-05-05' },
        { id: 'd', parentId: 'p', order: 3, role: 'item', text: 'D', taskId: 1, start: '2027-01-01' },
      ] as never,
      links: [],
    })
    const { map, warnings } = importMaps([doc])
    expect(map?.nodes.map((n) => [n.id, n.start ?? null, n.end ?? null])).toEqual([
      ['p', '2027-01-04', '2027-02-01'],
      ['a', '2027-02-01', '2027-03-01'],
      ['b', null, null],
      ['c', null, '2027-05-05'],
      ['d', null, null],
    ])
    expect(warnings[0]).toContain('dates swapped')
    expect(warnings[0]).toContain('2 dates dropped')
    expect(warnings[0]).toContain('dates of a task item dropped')
    // A sound map with dates reads with no warning.
    expect(importMaps([sampleMap({ nodes: [{ id: 'p', parentId: null, order: 0, role: 'part', text: 'P', at: { x: 0, y: 0 }, start: '2027-01-04' }], links: [] })]).warnings).toEqual([])
  })

  it('keeps a timeline at the top with a place, holding nothing, no line to it, showing only top-level parts', () => {
    const doc = sampleMap({
      nodes: [
        { id: 'p', parentId: null, order: 0, role: 'part', text: 'Part', at: { x: 0, y: 0 } },
        { id: 'q', parentId: 'p', order: 0, role: 'part', text: 'Inner' },
        { id: 'a', parentId: 'p', order: 1, role: 'item', text: 'A' },
        { id: 't', parentId: 'p', order: 2, role: 'timeline', text: 'Timeline', kindId: 1, shows: { parts: ['p', 'q', 'gone'], loose: false }, span: { scale: 'months', start: '2027-01-04' } },
        { id: 'x', parentId: 't', order: 0, role: 'item', text: 'In it', at: { x: 1, y: 1 } },
        { id: 'u', parentId: null, order: 1, role: 'item', text: 'U', shows: { parts: [], loose: true }, span: { scale: 'weeks', start: '2027-01-04' } },
        { id: 'v', parentId: null, order: 2, role: 'timeline', text: 'Bad', at: { x: 5, y: 5 }, shows: 'all', span: { scale: 'days', start: '2027-02-30' } },
      ] as never,
      links: [{ id: 'l1', from: 'a', to: 't' }],
    })
    const { map, warnings } = importMaps([doc])
    const byId = new Map(map?.nodes.map((n) => [n.id, n]))
    expect(byId.get('t')).toEqual({ id: 't', parentId: null, order: 2, role: 'timeline', text: 'Timeline', at: { x: 0, y: 0 }, shows: { parts: ['p'], loose: false }, span: { scale: 'months', start: '2027-01-04' } })
    expect(byId.get('x')).toEqual({ id: 'x', parentId: null, order: 0, role: 'item', text: 'In it' })
    expect(byId.get('u')?.shows).toBeUndefined()
    expect(byId.get('u')?.span).toBeUndefined()
    expect(byId.get('v')).toEqual({ id: 'v', parentId: null, order: 2, role: 'timeline', text: 'Bad', at: { x: 5, y: 5 } })
    expect(map?.links).toEqual([])
    for (const fix of ['timeline moved to the top', 'timeline placed', 'item in a timeline moved to Unsorted', 'timeline’s item fields dropped', 'timeline’s boxes reset', 'timeline’s scale reset', 'timeline’s scale dropped']) {
      expect(warnings[0]).toContain(fix)
    }
  })

  it('moves an item whose parent is gone to the top, and drops a link whose end is gone', () => {
    const doc = sampleMap({
      nodes: [
        { id: 'a', parentId: 'gone', order: 0, role: 'item', text: 'Orphan' },
        { id: 'b', parentId: null, order: 1, role: 'item', text: 'Kept' },
      ],
      links: [{ id: 'l1', from: 'a', to: 'missing' }, { id: 'l2', from: 'a', to: 'b' }, { id: 'l3', from: 'b', to: 'b' }],
    })
    const { map, warnings } = importMaps([doc])
    expect(map?.nodes.find((n) => n.id === 'a')?.parentId).toBeNull()
    expect(map?.links.map((l) => l.id)).toEqual(['l2'])
    expect(warnings[0]).toContain('item with a missing parent moved to the top')
    expect(warnings[0]).toContain('2 lines to missing items dropped')
  })

  it('keeps a line’s look and sides as stored; an old line (no look) reads as it always did', () => {
    const doc = sampleMap({
      links: [
        { id: 'l1', from: 'a', to: 'b' },
        { id: 'l2', from: 'p', to: 'b', arrow: true, style: 'dotted', color: '#e07a9a', fromSide: 'bottom', toSide: 'left' },
        { id: 'l3', from: 'a', to: 'p', ends: 'both', style: 'dashed' },
      ],
    })
    const { map, warnings } = importMaps([doc])
    expect(warnings).toEqual([])
    expect(map?.links).toEqual(doc.links)
  })

  it('reads a line’s heads from `ends` in one stored form, and drops a look that doesn’t read', () => {
    const doc = sampleMap({
      links: [
        // `ends` wins over `arrow`; one head is `arrow`, none is neither; a stroke that is the heads' own is not stored.
        { id: 'l1', from: 'a', to: 'b', ends: 'end', style: 'solid' },
        { id: 'l2', from: 'p', to: 'b', arrow: true, ends: 'none' },
        { id: 'l3', from: 'a', to: 'p', ends: 'sideways', style: 'wavy', color: 'red', fromSide: 'inside', toSide: 3 },
      ] as never,
    })
    const { map, warnings } = importMaps([doc])
    expect(map?.links).toEqual([
      { id: 'l1', from: 'a', to: 'b', arrow: true },
      { id: 'l2', from: 'p', to: 'b' },
      { id: 'l3', from: 'a', to: 'p' },
    ])
    for (const fix of ['line ends dropped', 'line style dropped', 'line color dropped', '2 line sides dropped']) {
      expect(warnings[0]).toContain(fix)
    }
  })

  it('gives a repeated node id a new one, and keeps links on the first', () => {
    const doc = sampleMap({
      nodes: [
        { id: 'a', parentId: null, order: 0, role: 'item', text: 'First' },
        { id: 'a', parentId: null, order: 1, role: 'item', text: 'Second' },
      ],
      links: [],
    })
    const { map, warnings } = importMaps([doc])
    expect(map?.nodes.map((n) => [n.id, n.text])).toEqual([['a', 'First'], ['r1', 'Second']])
    expect(warnings[0]).toContain('repeated item id renewed')
  })

  it('breaks a cycle of parents', () => {
    const doc = sampleMap({
      nodes: [
        { id: 'a', parentId: 'b', order: 0, role: 'item', text: 'A' },
        { id: 'b', parentId: 'a', order: 0, role: 'item', text: 'B' },
        { id: 'c', parentId: 'c', order: 0, role: 'item', text: 'C' },
      ],
      links: [],
    })
    const { map, warnings } = importMaps([doc])
    const parents = new Map(map?.nodes.map((n) => [n.id, n.parentId]))
    // Walking up from every node reaches the top.
    for (const id of parents.keys()) {
      const seen = new Set<string>()
      for (let p: string | null | undefined = id; p != null; p = parents.get(p)) {
        expect(seen.has(p)).toBe(false)
        seen.add(p)
      }
    }
    expect(warnings[0]).toContain('cycles of items broken')
  })

  it('drops what doesnâ€™t read inside a node: a bad kind, task, place, role, order; cuts long words', () => {
    const doc = sampleMap({
      nodes: [
        { id: 'a', parentId: null, order: 'first', role: 'note', text: 'x'.repeat(MAP_TEXT_MAX + 5), kindId: -1, color: 'teal', taskId: 1.5, at: { x: 'left', y: 0 }, notes: 7, folded: 'yes' } as never,
        { id: 'b', parentId: 'a', order: 0, role: 'item', text: 'Child', color: '#e07a9a', at: { x: 1, y: 2 } },
      ],
      links: [],
    })
    const { map, warnings } = importMaps([doc])
    expect(map?.nodes[0]).toEqual({ id: 'a', parentId: null, order: Number.MAX_SAFE_INTEGER, role: 'item', text: 'x'.repeat(MAP_TEXT_MAX) })
    // A node in a parent has no place of its own.
    expect(map?.nodes[1]).toEqual({ id: 'b', parentId: 'a', order: 0, role: 'item', text: 'Child', color: '#e07a9a' })
    expect(warnings[0]).toContain('words shortened')
    expect(warnings[0]).toContain('type dropped')
    expect(warnings[0]).toContain('color dropped')
    expect(warnings[0]).toContain('task dropped')
    expect(warnings[0]).toContain('place dropped')
  })

  it('keeps a task on one item of a map: a repeat lets it go', () => {
    const doc = sampleMap({
      nodes: [
        { id: 'a', parentId: null, order: 0, role: 'item', text: 'One', taskId: 4 },
        { id: 'b', parentId: null, order: 1, role: 'item', text: 'Two', taskId: 4 },
      ],
      links: [],
    })
    const { map, warnings } = importMaps([doc])
    expect(map?.nodes.map((n) => n.taskId)).toEqual([4, undefined])
    expect(warnings[0]).toContain('repeated task dropped')
  })

  it('caps a map at MAP_NODE_LIMIT nodes and MAP_LINK_LIMIT links', () => {
    const nodes = Array.from({ length: MAP_NODE_LIMIT + 3 }, (_, i) => ({ id: `n${i}`, parentId: null, order: i, role: 'item', text: `${i}` }))
    const links = Array.from({ length: MAP_LINK_LIMIT + 2 }, (_, i) => ({ id: `l${i}`, from: 'n0', to: `n${(i % (MAP_NODE_LIMIT - 1)) + 1}` }))
    const { map, warnings } = importMaps([sampleMap({ nodes, links } as never)])
    expect(map?.nodes).toHaveLength(MAP_NODE_LIMIT)
    expect(map?.links).toHaveLength(MAP_LINK_LIMIT)
    expect(warnings[0]).toContain(`3 items past ${MAP_NODE_LIMIT} dropped`)
    expect(warnings[0]).toContain(`2 lines past ${MAP_LINK_LIMIT} dropped`)
  })
})

describe('importing a grid', () => {
  function importMaps(maps: unknown[]) {
    const prepared = prepareImport(fileWith({ maps }))
    if (!prepared.ok) throw new Error(prepared.error)
    return { map: prepared.data.maps[0], warnings: prepared.warnings }
  }

  const gridMap = (nodes: unknown[]) => sampleMap({ nodes: nodes as never, links: [] })

  it('takes a part shown as a grid, its columns and its items’ cells as they are', () => {
    const doc = gridMap([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 }, form: 'grid', columns: [{ id: 'c1', name: 'Owner' }, { id: 'c2', name: 'Cost' }] },
      { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'A', cells: { c1: 'Me', c2: '2 days' } },
      // A part shown as a list keeps its columns, and a cell travels with its item to another part.
      { id: 'q', parentId: null, order: 1, role: 'part', text: 'Q', at: { x: 400, y: 0 }, columns: [{ id: 'c3', name: 'Notes' }] },
      { id: 'b', parentId: 'q', order: 0, role: 'item', text: 'B', cells: { c1: 'Moved' } },
    ])
    const { map, warnings } = importMaps([doc])
    expect(warnings).toEqual([])
    expect(map?.nodes).toEqual(doc.nodes)
  })

  it('drops a form that is not a grid, a grid on an item, a bad column, a repeated column id and a cell with no column', () => {
    const doc = gridMap([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 }, form: 'table', columns: [{ id: 'c1', name: '  ' }, { id: 'c1', name: 'Again' }, { name: 'No id' }, { id: 'c2', name: 'x'.repeat(150) }] },
      { id: 'q', parentId: null, order: 1, role: 'part', text: 'Q', at: { x: 400, y: 0 }, form: 'grid', columns: [{ id: 'c2', name: 'Taken' }] },
      { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'A', cells: { c1: 'Me', gone: 'x', c2: 7, c9: '  ' } },
      { id: 'n', parentId: null, order: 2, role: 'item', text: 'Note', at: { x: 0, y: 300 }, form: 'grid', columns: [{ id: 'c5', name: 'Five' }] },
    ])
    const { map, warnings } = importMaps([doc])
    const byId = new Map(map?.nodes.map((n) => [n.id, n]))
    expect(byId.get('p')?.form).toBeUndefined()
    expect(byId.get('p')?.columns).toEqual([{ id: 'c1', name: 'Column' }, { id: 'c2', name: 'x'.repeat(100) }])
    // The second part's c2 repeats the first's: dropped, and with it its only column.
    expect(byId.get('q')).toMatchObject({ form: 'grid' })
    expect(byId.get('q')?.columns).toBeUndefined()
    expect(byId.get('a')?.cells).toEqual({ c1: 'Me' })
    expect(byId.get('n')?.form).toBeUndefined()
    expect(byId.get('n')?.columns).toBeUndefined()
    for (const fix of ['form dropped', 'column name reset', 'column name shortened', 'columns dropped', 'repeated column dropped', 'cell dropped', 'cell without a column dropped', 'table of an item dropped']) {
      expect(warnings[0], fix).toContain(fix)
    }
  })

  it('keeps a placed node’s width in its limits; drops one that does not read, one out of them, and one on an item in a part or a timeline', () => {
    const { map, warnings } = importMaps([gridMap([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'P', at: { x: 0, y: 0 }, width: 300.4 },
      { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'A', width: 300 },
      { id: 'n', parentId: null, order: 1, role: 'item', text: 'N', at: { x: 400, y: 0 }, width: 'wide' },
      { id: 'm', parentId: null, order: 2, role: 'item', text: 'M', at: { x: 700, y: 0 }, width: 5000 },
      { id: 't', parentId: null, order: 3, role: 'timeline', text: 'T', at: { x: 0, y: 300 }, width: 300 },
    ])])
    const byId = new Map(map?.nodes.map((n) => [n.id, n]))
    expect(byId.get('p')?.width).toBe(300)
    for (const id of ['a', 'n', 'm', 't']) expect(byId.get(id)?.width, id).toBeUndefined()
    expect(warnings[0]).toContain('2 widths dropped')
    expect(warnings[0]).toContain('timeline’s item fields dropped')
  })

  it('keeps a column’s formula, a formula typed in a cell and a heading row’s cells', () => {
    const doc = gridMap([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 }, form: 'grid', columns: [{ id: 'c1', name: 'Hours' }, { id: 'c2', name: 'Cost', formula: '=Hours * 40' }] },
      { id: 'h', parentId: 'p', order: 0, role: 'part', text: 'Inside', cells: { c1: '=sum(Hours)', c2: '=sum(Cost)' } },
      { id: 'a', parentId: 'h', order: 0, role: 'item', text: 'A', cells: { c1: '3', c2: '=Hours * 55' } },
    ])
    const { map, warnings } = importMaps([doc])
    expect(warnings).toEqual([])
    expect(map?.nodes).toEqual(doc.nodes)
  })

  it('drops a column’s formula that is not one, the column staying a plain one', () => {
    const { map, warnings } = importMaps([gridMap([
      {
        id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 }, form: 'grid',
        columns: [
          { id: 'c1', name: 'Hours', formula: 7 },
          { id: 'c2', name: 'Cost', formula: 'Hours * 40' },
          { id: 'c3', name: 'Blank', formula: '=' },
          { id: 'c4', name: 'Long', formula: `=${'1'.repeat(MAP_FORMULA_MAX)}` },
          { id: 'c5', name: 'Kept', formula: '=Nobody + (' },
          { id: 'c6', name: 'None', formula: null },
        ],
      },
    ])])
    expect(map?.nodes[0]?.columns).toEqual([
      { id: 'c1', name: 'Hours' },
      { id: 'c2', name: 'Cost' },
      { id: 'c3', name: 'Blank' },
      { id: 'c4', name: 'Long' },
      // One that does not read is still a formula: its cells say why.
      { id: 'c5', name: 'Kept', formula: '=Nobody + (' },
      { id: 'c6', name: 'None' },
    ])
    expect(warnings[0]).toContain('4 column formulas dropped')
  })

  it('keeps a column’s options and its colors, rules or a scale, as they are', () => {
    const doc = gridMap([
      {
        id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 }, form: 'grid',
        columns: [
          { id: 'c1', name: 'Shelf', options: ['Top', 'Middle', 'Floor'], colors: { kind: 'rules', rules: [{ test: 'is', value: 'Top', color: '#4fb286' }, { test: 'atLeast', value: '', color: '#abc' }] } },
          { id: 'c2', name: 'Weight', colors: { kind: 'scale', low: '#5b8def', high: '#e9a23b' } },
          { id: 'c3', name: 'Load', formula: '=Weight * 2', colors: { kind: 'scale', low: '#5b8def', mid: '#ffffff', high: '#e9a23b', from: 0, to: 40.5 } },
        ],
      },
      { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'A', cells: { c1: 'Top', c2: '12' } },
    ])
    const { map, warnings } = importMaps([doc])
    expect(warnings).toEqual([])
    expect(map?.nodes).toEqual(doc.nodes)
  })

  it('reads a column’s options: trimmed, each once, the first fifty, none on a column with a formula', () => {
    const many = Array.from({ length: MAP_OPTION_LIMIT + 2 }, (_, i) => `Bay ${i + 1}`)
    const { map, warnings } = importMaps([gridMap([
      {
        id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 }, form: 'grid',
        columns: [
          { id: 'c1', name: 'Shelf', options: [' Top ', 'top', 7, '  ', 'x'.repeat(MAP_OPTION_MAX + 5), 'Floor'] },
          { id: 'c2', name: 'Bay', options: many },
          { id: 'c3', name: 'Load', formula: '=1 + 1', options: ['One'] },
          { id: 'c4', name: 'Not a list', options: 'Top' },
          { id: 'c5', name: 'Empty', options: [] },
        ],
      },
    ])])
    const columns = map?.nodes[0]?.columns ?? []
    expect(columns[0]?.options).toEqual(['Top', 'x'.repeat(MAP_OPTION_MAX), 'Floor'])
    expect(columns[1]?.options).toEqual(many.slice(0, MAP_OPTION_LIMIT))
    expect(columns[2]).toEqual({ id: 'c3', name: 'Load', formula: '=1 + 1' })
    expect(columns[3]).toEqual({ id: 'c4', name: 'Not a list' })
    expect(columns[4]).toEqual({ id: 'c5', name: 'Empty' })
    for (const fix of ['4 options dropped', 'repeated option dropped', 'option shortened', 'options of a formula column dropped', 'column options dropped']) {
      expect(warnings[0], fix).toContain(fix)
    }
  })

  it('drops color rules that do not read, the rules past twenty and colors that are neither rules nor a scale', () => {
    const rule = (value: string) => ({ test: 'is', value, color: '#4fb286' })
    const { map, warnings } = importMaps([gridMap([
      {
        id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 }, form: 'grid',
        columns: [
          { id: 'c1', name: 'A', colors: { kind: 'rules', rules: [rule('x'.repeat(MAP_COLOR_VALUE_MAX + 1)), { test: 'near', value: '1', color: '#fff' }, { test: 'is', value: 4, color: '#fff' }, { test: 'is', value: 'a', color: 'red' }, 'rule'] } },
          { id: 'c2', name: 'B', colors: { kind: 'rules', rules: Array.from({ length: MAP_COLOR_RULE_LIMIT + 1 }, (_, i) => rule(String(i))) } },
          { id: 'c3', name: 'C', colors: { kind: 'rules', rules: [] } },
          { id: 'c4', name: 'D', colors: { kind: 'rules', rules: [{ test: 'over', value: '1', color: 'blue' }] } },
          { id: 'c5', name: 'E', colors: { kind: 'scale', low: '#5b8def', high: 'amber' } },
          { id: 'c6', name: 'F', colors: { kind: 'scale', low: '#5b8def', high: '#e9a23b', mid: 'white', from: '0', to: true } },
          { id: 'c7', name: 'G', colors: 'green' },
          { id: 'c8', name: 'H', colors: null },
        ],
      },
    ])])
    const columns = map?.nodes[0]?.columns ?? []
    expect(columns[0]?.colors).toEqual({ kind: 'rules', rules: [rule('x'.repeat(MAP_COLOR_VALUE_MAX))] })
    expect(columns[1]?.colors).toMatchObject({ kind: 'rules' })
    expect((columns[1]?.colors as { rules: unknown[] }).rules).toHaveLength(MAP_COLOR_RULE_LIMIT)
    for (const i of [2, 3, 4, 6, 7]) expect(columns[i]?.colors, String(i)).toBeUndefined()
    expect(columns[5]?.colors).toEqual({ kind: 'scale', low: '#5b8def', high: '#e9a23b' })
    for (const fix of ['6 color rules dropped', 'color rule shortened', '3 column colors dropped', 'color scale’s middle dropped', '2 color scale’s ends dropped']) {
      expect(warnings[0], fix).toContain(fix)
    }
  })

  it('drops a timeline’s cells', () => {
    const { map, warnings } = importMaps([gridMap([
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'P', at: { x: 0, y: 0 }, columns: [{ id: 'c1', name: 'Owner' }] },
      { id: 't', parentId: null, order: 1, role: 'timeline', text: 'T', at: { x: 0, y: 300 }, cells: { c1: 'x' } },
    ])])
    expect(map?.nodes.find((n) => n.id === 't')?.cells).toBeUndefined()
    expect(warnings[0]).toContain('timeline’s item fields dropped')
  })
})

describe('importing a chart', () => {
  function importMaps(maps: unknown[]) {
    const prepared = prepareImport(fileWith({ maps }))
    if (!prepared.ok) throw new Error(prepared.error)
    return { map: prepared.data.maps[0], warnings: prepared.warnings }
  }

  const TABLE = { id: 'p', parentId: null, order: 0, role: 'part', text: 'Beds', at: { x: 0, y: 0 }, form: 'grid', columns: [{ id: 'c1', name: 'Rows' }, { id: 'c2', name: 'Yield' }] }
  const chartMap = (chart: Record<string, unknown>, others: unknown[] = []) =>
    sampleMap({ nodes: [TABLE, { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'A', cells: { c1: '2', c2: '3' } }, ...others, { id: 'k', parentId: null, order: 5, role: 'chart', text: 'Chart', at: { x: 0, y: 400 }, ...chart }] as never, links: [] })
  const chartOf = (map: MapDoc | undefined) => map?.nodes.find((n) => n.id === 'k')

  it('takes a chart as it is: its table, its columns, its bands and its corners’ names; and one with nothing picked', () => {
    const full = chartMap({ reads: 'p', folded: true, chart: { x: 'c1', y: 'c2', colorBy: 'c2', shadeBy: 'c1', bands: { x: 2, y: 12 }, corners: ['Few', '', '', 'Many'] } })
    expect(importMaps([full])).toEqual({ map: full, warnings: [] })
    const bare = chartMap({})
    expect(importMaps([bare])).toEqual({ map: bare, warnings: [] })
    const tableOnly = chartMap({ reads: 'p' })
    expect(importMaps([tableOnly])).toEqual({ map: tableOnly, warnings: [] })
  })

  it('keeps a chart at the top with a place, holding nothing, no line to it, without what only items and boxes have', () => {
    const doc = sampleMap({
      nodes: [
        TABLE,
        { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'A' },
        { id: 'k', parentId: 'p', order: 1, role: 'chart', text: 'Chart', kindId: 1, color: '#5b8def', width: 300, start: '2027-01-04', cells: { c1: 'x' }, shows: { parts: ['p'], loose: true }, reads: 'p' },
        { id: 'x', parentId: 'k', order: 0, role: 'item', text: 'In it', at: { x: 1, y: 1 } },
      ] as never,
      links: [{ id: 'l1', from: 'a', to: 'k' }],
    })
    const { map, warnings } = importMaps([doc])
    expect(chartOf(map)).toEqual({ id: 'k', parentId: null, order: 1, role: 'chart', text: 'Chart', at: { x: 0, y: 0 }, reads: 'p' })
    expect(map?.nodes.find((n) => n.id === 'x')).toEqual({ id: 'x', parentId: null, order: 0, role: 'item', text: 'In it' })
    expect(map?.links).toEqual([])
    for (const fix of ['chart moved to the top', 'chart placed', 'item in a chart moved to Unsorted', 'chart’s item fields dropped', 'timeline’s boxes dropped']) {
      expect(warnings[0], fix).toContain(fix)
    }
  })

  it('drops a table that names no box, and with it the columns', () => {
    for (const reads of ['gone', 'a', 7]) {
      const { map, warnings } = importMaps([chartMap({ reads, chart: { x: 'c1', y: 'c2', bands: { x: 3, y: 3 } } })])
      expect(chartOf(map), String(reads)).toEqual({ id: 'k', parentId: null, order: 5, role: 'chart', text: 'Chart', at: { x: 0, y: 400 }, chart: { bands: { x: 3, y: 3 } } })
      expect(warnings[0]).toContain('chart’s table dropped')
      expect(warnings[0]).toContain('2 chart’s columns dropped')
    }
  })

  it('drops a column that names no column of its table, or does not read', () => {
    const other = { id: 'q', parentId: null, order: 1, role: 'part', text: 'Sheds', at: { x: 500, y: 0 }, form: 'grid', columns: [{ id: 'd1', name: 'Width' }] }
    const { map, warnings } = importMaps([chartMap({ reads: 'p', chart: { x: 'c1', y: 'd1', colorBy: 'gone', shadeBy: 9 } }, [other])])
    expect(chartOf(map)?.chart).toEqual({ x: 'c1' })
    expect(warnings[0]).toContain('3 chart’s columns dropped')
    // The last column gone leaves no settings.
    expect(chartOf(importMaps([chartMap({ reads: 'p', chart: { y: 'gone' } })]).map)).toEqual({ id: 'k', parentId: null, order: 5, role: 'chart', text: 'Chart', at: { x: 0, y: 400 }, reads: 'p' })
  })

  it('drops bands outside 2 to 12, not whole, or not both there', () => {
    for (const bands of [{ x: 1, y: 3 }, { x: 3, y: 13 }, { x: 2.5, y: 3 }, { x: 3 }, { x: '3', y: '3' }, 'five', [3, 3]]) {
      const { map, warnings } = importMaps([chartMap({ reads: 'p', chart: { x: 'c1', y: 'c2', bands } })])
      expect(chartOf(map)?.chart, JSON.stringify(bands)).toEqual({ x: 'c1', y: 'c2' })
      expect(warnings[0]).toContain('chart’s bands dropped')
    }
    for (const bands of [{ x: 2, y: 2 }, { x: 12, y: 2 }]) {
      expect(importMaps([chartMap({ reads: 'p', chart: { bands } })]).warnings).toEqual([])
    }
  })

  it('keeps four corner names, each trimmed and cut to its limit; drops what is no name, and names all blank', () => {
    const long = 'n'.repeat(70)
    const { map, warnings } = importMaps([chartMap({ reads: 'p', chart: { corners: [' Few ', 4, long, 'Many', 'Extra'] } })])
    expect(chartOf(map)?.chart?.corners).toEqual(['Few', '', 'n'.repeat(60), 'Many'])
    for (const fix of ['chart’s corner name dropped', 'chart’s corner name shortened']) expect(warnings[0], fix).toContain(fix)
    expect(chartOf(importMaps([chartMap({ reads: 'p', chart: { corners: ['', ' '] } })]).map)?.chart).toBeUndefined()
    expect(importMaps([chartMap({ reads: 'p', chart: { corners: 'Few' } })]).warnings[0]).toContain('chart’s corner names dropped')
    // A short list is filled out to four.
    expect(chartOf(importMaps([chartMap({ reads: 'p', chart: { corners: ['Few'] } })]).map)?.chart?.corners).toEqual(['Few', '', '', ''])
  })

  it('drops a chart’s settings that do not read, and those on what is no chart', () => {
    expect(importMaps([chartMap({ chart: 'scatter' })]).warnings[0]).toContain('chart’s settings dropped')
    const { map, warnings } = importMaps([sampleMap({ nodes: [{ ...TABLE, reads: 'p', chart: { x: 'c1' } }] as never, links: [] })])
    expect(map?.nodes[0]).toEqual(TABLE)
    expect(warnings[0]).toContain('chart’s settings dropped')
  })

  it('round-trips through an export and an import', async () => {
    const doc = chartMap({ reads: 'p', chart: { x: 'c1', y: 'c2', bands: { x: 5, y: 5 }, corners: ['', 'Keep', '', ''] } })
    await db.maps.add(doc)
    const file = JSON.parse(JSON.stringify(await buildExportData()))
    const prepared = prepareImport(file)
    if (!prepared.ok) throw new Error(prepared.error)
    expect(prepared.warnings).toEqual([])
    expect(prepared.data.maps[0]?.nodes).toEqual(doc.nodes)
  })
})

describe('importing a board', () => {
  function importMaps(maps: unknown[]) {
    const prepared = prepareImport(fileWith({ maps }))
    if (!prepared.ok) throw new Error(prepared.error)
    return { map: prepared.data.maps[0], warnings: prepared.warnings }
  }

  const TABLE = { id: 'p', parentId: null, order: 0, role: 'part', text: 'Beds', at: { x: 0, y: 0 }, form: 'grid', columns: [{ id: 'c1', name: 'Rows' }, { id: 'c2', name: 'Stage', options: ['Sown', 'Picked'] }] }
  const BOARD = { id: 'b', parentId: null, order: 5, role: 'board', text: 'Board', at: { x: 0, y: 400 } }
  const boardMap = (board: Record<string, unknown>, others: unknown[] = []) =>
    sampleMap({ nodes: [TABLE, { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'A', cells: { c2: 'Sown' } }, ...others, { ...BOARD, ...board }] as never, links: [] })
  const boardOf = (map: MapDoc | undefined) => map?.nodes.find((n) => n.id === 'b')

  it('takes a board as it is: its table, its lanes’ column and its rows; and one with nothing picked', () => {
    const full = boardMap({ reads: 'p', folded: true, board: { lanes: 'c2', rows: 'none' } })
    expect(importMaps([full])).toEqual({ map: full, warnings: [] })
    const bare = boardMap({})
    expect(importMaps([bare])).toEqual({ map: bare, warnings: [] })
    const tableOnly = boardMap({ reads: 'p' })
    expect(importMaps([tableOnly])).toEqual({ map: tableOnly, warnings: [] })
    // A column without options is still a column of the table: kept, and the board draws no lanes.
    const plain = boardMap({ reads: 'p', board: { lanes: 'c1' } })
    expect(importMaps([plain])).toEqual({ map: plain, warnings: [] })
  })

  it('keeps a board at the top with a place, holding nothing, no line to it, without what only items and boxes have', () => {
    const doc = sampleMap({
      nodes: [
        TABLE,
        { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'A' },
        { id: 'b', parentId: 'p', order: 1, role: 'board', text: 'Board', kindId: 1, color: '#5b8def', width: 300, start: '2027-01-04', cells: { c1: 'x' }, shows: { parts: ['p'], loose: true }, reads: 'p', chart: { x: 'c1' } },
        { id: 'x', parentId: 'b', order: 0, role: 'item', text: 'In it', at: { x: 1, y: 1 } },
      ] as never,
      links: [{ id: 'l1', from: 'a', to: 'b' }],
    })
    const { map, warnings } = importMaps([doc])
    expect(boardOf(map)).toEqual({ id: 'b', parentId: null, order: 1, role: 'board', text: 'Board', at: { x: 0, y: 0 }, reads: 'p' })
    expect(map?.nodes.find((n) => n.id === 'x')).toEqual({ id: 'x', parentId: null, order: 0, role: 'item', text: 'In it' })
    expect(map?.links).toEqual([])
    for (const fix of ['board moved to the top', 'board placed', 'item in a board moved to Unsorted', 'board’s item fields dropped', 'timeline’s boxes dropped', 'chart’s settings dropped']) {
      expect(warnings[0], fix).toContain(fix)
    }
  })

  it('drops a table that names no box, and with it the lanes’ column', () => {
    for (const reads of ['gone', 'a', 7]) {
      const { map, warnings } = importMaps([boardMap({ reads, board: { lanes: 'c2', rows: 'none' } })])
      expect(boardOf(map), String(reads)).toEqual({ ...BOARD, board: { rows: 'none' } })
      expect(warnings[0]).toContain('board’s table dropped')
      expect(warnings[0]).toContain('board’s column dropped')
    }
  })

  it('drops a lanes’ column that names no column of its table, or does not read', () => {
    const other = { id: 'q', parentId: null, order: 1, role: 'part', text: 'Sheds', at: { x: 500, y: 0 }, form: 'grid', columns: [{ id: 'd1', name: 'Roof', options: ['Flat'] }] }
    for (const lanes of ['d1', 'gone', 9]) {
      const { map, warnings } = importMaps([boardMap({ reads: 'p', board: { lanes } }, [other])])
      expect(boardOf(map), String(lanes)).toEqual({ ...BOARD, reads: 'p' })
      expect(warnings[0]).toContain('board’s column dropped')
    }
  })

  it('reads rows that are not None as the boxes', () => {
    for (const rows of ['boxes', 'lanes', 3, true]) {
      const { map, warnings } = importMaps([boardMap({ reads: 'p', board: { lanes: 'c2', rows } })])
      expect(boardOf(map)?.board, String(rows)).toEqual({ lanes: 'c2' })
      expect(warnings[0]).toContain('board’s rows reset')
    }
  })

  it('drops a board’s settings that do not read, and those on what is no board', () => {
    expect(importMaps([boardMap({ board: 'lanes' })]).warnings[0]).toContain('board’s settings dropped')
    const onTable = importMaps([sampleMap({ nodes: [{ ...TABLE, board: { lanes: 'c2' } }] as never, links: [] })])
    expect(onTable.map?.nodes[0]).toEqual(TABLE)
    expect(onTable.warnings[0]).toContain('board’s settings dropped')
    const onChart = importMaps([sampleMap({ nodes: [TABLE, { id: 'k', parentId: null, order: 1, role: 'chart', text: 'Chart', at: { x: 0, y: 400 }, reads: 'p', board: { lanes: 'c2' } }] as never, links: [] })])
    expect(onChart.map?.nodes[1]).toEqual({ id: 'k', parentId: null, order: 1, role: 'chart', text: 'Chart', at: { x: 0, y: 400 }, reads: 'p' })
    expect(onChart.warnings[0]).toContain('board’s settings dropped')
  })

  it('round-trips through an export and an import', async () => {
    const doc = boardMap({ reads: 'p', board: { lanes: 'c2', rows: 'none' } })
    await db.maps.add(doc)
    const file = JSON.parse(JSON.stringify(await buildExportData()))
    const prepared = prepareImport(file)
    if (!prepared.ok) throw new Error(prepared.error)
    expect(prepared.warnings).toEqual([])
    expect(prepared.data.maps[0]?.nodes).toEqual(doc.nodes)
  })
})

describe('importing a comparison of a table’s rows', () => {
  function importMaps(maps: unknown[]) {
    const prepared = prepareImport(fileWith({ maps }))
    if (!prepared.ok) throw new Error(prepared.error)
    return { map: prepared.data.maps[0], warnings: prepared.warnings }
  }

  const TABLE = { id: 'p', parentId: null, order: 0, role: 'part', text: 'Stalls', at: { x: 0, y: 0 }, form: 'grid', columns: [{ id: 'c1', name: 'Cost' }, { id: 'c2', name: 'Stage', options: ['Asked', 'Booked'] }] }
  const ROWS = [
    { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'Cakes', cells: { c1: '12' } },
    { id: 'b', parentId: 'p', order: 1, role: 'item', text: 'Pies' },
  ]
  const COMPARE = { id: 'k', parentId: null, order: 5, role: 'comparison', text: 'Comparison', at: { x: 0, y: 400 } }
  const compareMap = (compare: Record<string, unknown>, others: unknown[] = []) =>
    sampleMap({ nodes: [TABLE, ...ROWS, ...others, { ...COMPARE, ...compare }] as never, links: [] })
  const compareOf = (map: MapDoc | undefined) => map?.nodes.find((n) => n.id === 'k')

  it('takes a comparison as it is: its table, its rows, the columns it leaves out and the best values it marks; and one with nothing picked', () => {
    const full = compareMap({ reads: 'p', folded: true, compare: { rows: ['b', 'a'], omit: ['c2'], omitDates: ['end'], best: { c1: 'low' }, bestDates: { start: 'high' } } })
    expect(importMaps([full])).toEqual({ map: full, warnings: [] })
    const bare = compareMap({})
    expect(importMaps([bare])).toEqual({ map: bare, warnings: [] })
    // No row picked is a pick: kept.
    const none = compareMap({ reads: 'p', compare: { rows: [] } })
    expect(importMaps([none])).toEqual({ map: none, warnings: [] })
  })

  it('keeps a comparison at the top with a place, holding nothing, no line to it', () => {
    const doc = sampleMap({
      nodes: [TABLE, ...ROWS, { ...COMPARE, parentId: 'p', at: undefined, kindId: 1, cells: { c1: 'x' }, reads: 'p', board: { lanes: 'c2' } }] as never,
      links: [{ id: 'l1', from: 'a', to: 'k' }],
    })
    const { map, warnings } = importMaps([doc])
    expect(compareOf(map)).toEqual({ ...COMPARE, at: { x: 0, y: 0 }, reads: 'p' })
    expect(map?.links).toEqual([])
    for (const fix of ['comparison moved to the top', 'comparison placed', 'comparison’s item fields dropped', 'board’s settings dropped']) {
      expect(warnings[0], fix).toContain(fix)
    }
  })

  it('drops a table that names no box, a row that names no item and a column that is not one of its table’s', () => {
    const gone = importMaps([compareMap({ reads: 'gone', compare: { omit: ['c2'] } })])
    expect(compareOf(gone.map)).toEqual(COMPARE)
    expect(gone.warnings[0]).toContain('comparison’s table dropped')
    expect(gone.warnings[0]).toContain('comparison’s column dropped')
    const goneDates = importMaps([compareMap({ reads: 'gone', compare: { omitDates: ['start'] } })])
    expect(compareOf(goneDates.map)).toEqual(COMPARE)
    expect(goneDates.warnings[0]).toContain('comparison’s column dropped')
    const rows = importMaps([compareMap({ reads: 'p', compare: { rows: ['a', 'nope', 'p'], omit: ['c1', 'zz'] } })])
    expect(compareOf(rows.map)?.compare).toEqual({ rows: ['a'], omit: ['c1'] })
    expect(rows.warnings[0]).toContain('comparison’s rows dropped')
    expect(rows.warnings[0]).toContain('comparison’s column dropped')
  })

  it('repairs lists that do not read, and drops its settings on what is no comparison', () => {
    const odd = importMaps([compareMap({ reads: 'p', compare: { rows: 'a', omit: ['c1', 4, 'c1'] } })])
    expect(compareOf(odd.map)?.compare).toEqual({ omit: ['c1'] })
    expect(odd.warnings[0]).toContain('comparison’s rows reset')
    expect(odd.warnings[0]).toContain('comparison’s columns repaired')
    const dates = importMaps([compareMap({ reads: 'p', compare: { omitDates: ['end', 'item', 'end', 'start'] } })])
    expect(compareOf(dates.map)?.compare).toEqual({ omitDates: ['start', 'end'] })
    expect(dates.warnings[0]).toContain('comparison’s columns repaired')
    const noDates = importMaps([compareMap({ reads: 'p', compare: { omitDates: 'end' } })])
    expect(compareOf(noDates.map)?.compare).toBeUndefined()
    expect(noDates.warnings[0]).toContain('comparison’s columns reset')
    expect(importMaps([compareMap({ compare: 'rows' })]).warnings[0]).toContain('comparison’s settings dropped')
    const onTable = importMaps([sampleMap({ nodes: [{ ...TABLE, compare: { rows: ['a'] } }] as never, links: [] })])
    expect(onTable.map?.nodes[0]).toEqual(TABLE)
    expect(onTable.warnings[0]).toContain('comparison’s settings dropped')
  })

  it('repairs best values that do not read, or that name no column of its table', () => {
    const odd = importMaps([compareMap({ reads: 'p', compare: { best: { c1: 'low', c2: 'most', zz: 'high' }, bestDates: { end: 'high', item: 'low' } } })])
    expect(compareOf(odd.map)?.compare).toEqual({ best: { c1: 'low' }, bestDates: { end: 'high' } })
    expect(odd.warnings[0]).toContain('comparison’s best values repaired')
    const list = importMaps([compareMap({ reads: 'p', compare: { best: ['c1'], bestDates: 'end' } })])
    expect(compareOf(list.map)?.compare).toBeUndefined()
    expect(list.warnings[0]).toContain('comparison’s best values re')
    const gone = importMaps([compareMap({ reads: 'gone', compare: { best: { c1: 'low' }, bestDates: { end: 'high' } } })])
    expect(compareOf(gone.map)).toEqual(COMPARE)
  })

  it('round-trips through an export and an import', async () => {
    const doc = compareMap({ reads: 'p', compare: { rows: ['a'], omit: ['c2'], omitDates: ['start'], best: { c1: 'high' }, bestDates: { end: 'low' } } })
    await db.maps.add(doc)
    const file = JSON.parse(JSON.stringify(await buildExportData()))
    const prepared = prepareImport(file)
    if (!prepared.ok) throw new Error(prepared.error)
    expect(prepared.warnings).toEqual([])
    expect(prepared.data.maps[0]?.nodes).toEqual(doc.nodes)
  })
})

describe('a map’s icon and color', () => {
  it('round-trip through an export and an import, in a layout’s forms', async () => {
    await db.maps.bulkAdd([
      sampleMap({ id: 1, icon: { kind: 'emoji', emoji: '🎪', show: 'color' }, hue: 'rose' }),
      sampleMap({ id: 2, sortOrder: 1, icon: { kind: 'line', key: 'flag' }, hue: '#3a7d44' }),
      sampleMap({ id: 3, sortOrder: 2, icon: { kind: 'none' } }),
    ])
    const before = await db.maps.toArray()
    const prepared = prepareImport(JSON.parse(JSON.stringify(await buildExportData())))
    if (!prepared.ok) throw new Error(prepared.error)
    expect(prepared.warnings).toEqual([])
    await resetDb()
    await restoreFromImportData(prepared.data)
    expect(await db.maps.toArray()).toEqual(before)
  })

  it('a map without them reads with neither; ones that don’t read are dropped with a fix', () => {
    const prepared = prepareImport(fileWith({ maps: [
      sampleMap({ id: 1 }),
      { ...sampleMap({ id: 2, sortOrder: 1 }), icon: { kind: 'line', key: 'nope' }, hue: 'plaid' },
      { ...sampleMap({ id: 3, sortOrder: 2 }), icon: 'flag', hue: 'teal' },
    ] }))
    if (!prepared.ok) throw new Error(prepared.error)
    const [plain, bad, half] = prepared.data.maps
    expect(plain?.icon).toBeUndefined()
    expect(plain?.hue).toBeUndefined()
    expect(bad?.icon).toBeUndefined()
    expect(bad?.hue).toBeUndefined()
    expect(half?.icon).toBeUndefined()
    expect(half?.hue).toBe('teal')
    expect(prepared.warnings).toEqual(['Fixed 2 maps: "Plan" (icon dropped, color dropped); "Plan" (icon dropped)'])
  })
})

describe('importing a kind', () => {
  it('resets an unknown glyph, a bad color and a bad order, with a warning', () => {
    const prepared = prepareImport(fileWith({ mapKinds: [{ id: 2, name: 'Odd', icon: 'star', color: 'red', sortOrder: null }] }))
    if (!prepared.ok) throw new Error(prepared.error)
    expect(prepared.data.mapKinds).toEqual([{ id: 2, name: 'Odd', icon: 'idea', meaning: null, color: '#9a9a9a', sortOrder: Number.MAX_SAFE_INTEGER }])
    expect(prepared.warnings).toEqual(['Fixed 1 map type: "Odd" (glyph reset, color reset, order reset)'])
  })

  it('refuses a kind with no name', () => {
    expect(prepareImport(fileWith({ mapKinds: [{ id: 2, name: ' ', icon: 'idea', color: '#7ec4bc', sortOrder: 0 }] })).ok).toBe(false)
  })
})

describe('the audit and a stored map', () => {
  it('reports a malformed map as a fix, never a delete, and its cleanup repairs it', async () => {
    const broken = sampleMap({ links: [{ id: 'l1', from: 'a', to: 'gone' }] })
    await db.maps.add(broken)
    expect(validateRow('maps', broken)).toBe(true)
    expect(rowFixes('maps', broken)).toEqual(['line to a missing item dropped'])
    const report = await auditData()
    const issue = report.issues.find((i) => i.table === 'maps')
    expect(issue?.ids).toEqual([1])
    await cleanupIssues(report.issues)
    const [stored] = await db.maps.toArray()
    expect(stored).toEqual({ ...sanitizeRow('maps', broken), id: 1 })
    expect(stored?.links).toEqual([])
    expect(stored?.nodes).toHaveLength(3)
  })

  it('round-trips valid table column widths and repairs invalid or misplaced widths on import', () => {
    const good = sampleMap({
      nodes: [
        {
          id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 }, form: 'grid',
          columnWidths: { item: 240, start: 90, end: 100 },
          columns: [{ id: 'c1', name: 'Owner', width: 160 }],
        },
      ],
      links: [],
    })
    const ok = prepareImport(fileWith({ maps: [good] }))
    if (!ok.ok) throw new Error(ok.error)
    expect(ok.warnings).toEqual([])
    expect(ok.data.maps[0]?.nodes[0]).toMatchObject({
      columnWidths: { item: 240, start: 90, end: 100 },
      columns: [{ id: 'c1', name: 'Owner', width: 160 }],
    })

    const bad = sampleMap({
      nodes: [
        {
          id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 }, form: 'grid',
          columnWidths: { item: 10, start: 95.6, extra: 120 },
          columns: [{ id: 'c1', name: 'Owner', width: 9999 }, { id: 'c2', name: 'Cost', width: 'wide' }],
        } as never,
        { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'A', columnWidths: { item: 200 } } as never,
      ],
      links: [],
    })
    const repaired = prepareImport(fileWith({ maps: [bad] }))
    if (!repaired.ok) throw new Error(repaired.error)
    expect(repaired.data.maps[0]?.nodes[0]?.columnWidths).toEqual({ start: 96 })
    expect(repaired.data.maps[0]?.nodes[0]?.columns).toEqual([{ id: 'c1', name: 'Owner' }, { id: 'c2', name: 'Cost' }])
    expect(repaired.data.maps[0]?.nodes[1]?.columnWidths).toBeUndefined()
    expect(repaired.warnings[0]).toContain('column widths dropped')
    expect(repaired.warnings[0]).toContain('table of an item dropped')
  })

  it('round-trips the status and type columns a table shows, and drops what is neither', () => {
    const table = (fieldColumns: unknown) => ({ id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 }, form: 'grid', fieldColumns, columnWidths: { status: 90 }, columnNames: { type: 'Sort of' } }) as never
    const read = (node: never) => {
      const out = prepareImport(fileWith({ maps: [sampleMap({ nodes: [node], links: [] })] }))
      if (!out.ok) throw new Error(out.error)
      return { node: out.data.maps[0]?.nodes[0], warnings: out.warnings }
    }
    const ok = read(table(['status', 'type']))
    expect(ok.warnings).toEqual([])
    expect(ok.node).toMatchObject({ fieldColumns: ['status', 'type'], columnWidths: { status: 90 }, columnNames: { type: 'Sort of' } })
    const bad = read(table(['type', 'owner', 'type']))
    expect(bad.node?.fieldColumns).toEqual(['type'])
    expect(bad.warnings[0]).toContain('shown column dropped')
    expect(read(table('status')).node?.fieldColumns).toBeUndefined()
  })

  it('round-trips a table’s own column names and the date columns it leaves out, and repairs what does not read', () => {
    const good = sampleMap({
      nodes: [
        { id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 }, form: 'grid', columnNames: { item: 'Stall', end: 'Closes' }, hiddenColumns: ['start'] },
        { id: 'q', parentId: null, order: 1, role: 'part', text: 'Open', at: { x: 400, y: 0 }, form: 'grid', hiddenColumns: [], columns: [{ id: 'c1', name: 'Kept', hidden: true }, { id: 'c2', name: 'Drawn', hidden: 'yes' } as never] },
      ],
      links: [],
    })
    const ok = prepareImport(fileWith({ maps: [good] }))
    if (!ok.ok) throw new Error(ok.error)
    expect(ok.warnings).toEqual([])
    expect(ok.data.maps[0]?.nodes[0]).toMatchObject({ columnNames: { item: 'Stall', end: 'Closes' }, hiddenColumns: ['start'] })
    expect(ok.data.maps[0]?.nodes[1]?.hiddenColumns).toEqual([])
    // An added column left out keeps it; anything but true is drawn.
    expect(ok.data.maps[0]?.nodes[1]?.columns).toEqual([{ id: 'c1', name: 'Kept', hidden: true }, { id: 'c2', name: 'Drawn' }])

    const bad = sampleMap({
      nodes: [
        {
          id: 'p', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 0, y: 0 }, form: 'grid',
          columnNames: { item: '  Stall  ', start: '   ', end: 7, extra: 'Else' },
          hiddenColumns: ['end', 'item', 'end', 3],
        } as never,
        { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'A', columnNames: { item: 'Name' }, hiddenColumns: ['start'] } as never,
        { id: 'q', parentId: null, order: 1, role: 'part', text: 'Open', at: { x: 400, y: 0 }, columnNames: 'Name', hiddenColumns: 'start' } as never,
      ],
      links: [],
    })
    const repaired = prepareImport(fileWith({ maps: [bad] }))
    if (!repaired.ok) throw new Error(repaired.error)
    expect(repaired.data.maps[0]?.nodes[0]?.columnNames).toEqual({ item: 'Stall' })
    expect(repaired.data.maps[0]?.nodes[0]?.hiddenColumns).toEqual(['end'])
    expect(repaired.data.maps[0]?.nodes[1]?.columnNames).toBeUndefined()
    expect(repaired.data.maps[0]?.nodes[1]?.hiddenColumns).toBeUndefined()
    expect(repaired.data.maps[0]?.nodes[2]?.columnNames).toBeUndefined()
    expect(repaired.data.maps[0]?.nodes[2]?.hiddenColumns).toBeUndefined()
    expect(repaired.warnings[0]).toContain('column names dropped')
    expect(repaired.warnings[0]).toContain('hidden columns dropped')
    expect(repaired.warnings[0]).toContain('table of an item dropped')
  })

  it('round-trips valid board unassigned/total and chart axis bounds/reversal, and repairs malformed imports', () => {
    const good = sampleMap({
      nodes: [
        {
          id: 'p', parentId: null, order: 0, role: 'part', text: 'Scores', at: { x: 0, y: 0 }, form: 'grid',
          columns: [
            { id: 'c1', name: 'Stage', options: ['Open', 'Done'] },
            { id: 'c2', name: 'Cost' },
            { id: 'c3', name: 'Value' },
          ],
        },
        {
          id: 'b', parentId: null, order: 1, role: 'board', text: 'Board', at: { x: 400, y: 0 }, reads: 'p',
          board: { lanes: 'c1', unassigned: true, total: { columnId: 'c2', fn: 'avg' } },
        },
        {
          id: 'ch', parentId: null, order: 2, role: 'chart', text: 'Chart', at: { x: 800, y: 0 }, reads: 'p',
          chart: { x: 'c2', y: 'c3', xAxis: { min: 1, max: 5, reverse: true }, yAxis: { min: 0, max: 10 } },
        },
      ],
      links: [],
    })
    const ok = prepareImport(fileWith({ maps: [good] }))
    if (!ok.ok) throw new Error(ok.error)
    expect(ok.warnings).toEqual([])
    expect(ok.data.maps[0]?.nodes[1]?.board).toEqual({ lanes: 'c1', unassigned: true, total: { columnId: 'c2', fn: 'avg' } })
    expect(ok.data.maps[0]?.nodes[2]?.chart).toEqual({ x: 'c2', y: 'c3', xAxis: { min: 1, max: 5, reverse: true }, yAxis: { min: 0, max: 10 } })

    const bad = sampleMap({
      nodes: [
        {
          id: 'p', parentId: null, order: 0, role: 'part', text: 'Scores', at: { x: 0, y: 0 }, form: 'grid',
          columns: [{ id: 'c1', name: 'Stage', options: ['Open'] }],
        },
        {
          id: 'b', parentId: null, order: 1, role: 'board', text: 'Board', at: { x: 400, y: 0 }, reads: 'p',
          board: { lanes: 'c1', unassigned: 'yes', total: { columnId: 'missing', fn: 'sum' } },
        } as never,
        {
          id: 'b2', parentId: null, order: 2, role: 'board', text: 'Board 2', at: { x: 400, y: 200 }, reads: 'p',
          board: { lanes: 'c1', total: { columnId: 'c1', fn: 'median' } },
        } as never,
        {
          id: 'ch', parentId: null, order: 3, role: 'chart', text: 'Chart', at: { x: 800, y: 0 }, reads: 'p',
          chart: { x: 'c1', xAxis: { min: 5, max: 1, reverse: true }, yAxis: { min: 'low', max: 10, reverse: 'yes' } },
        } as never,
      ],
      links: [],
    })
    const repaired = prepareImport(fileWith({ maps: [bad] }))
    if (!repaired.ok) throw new Error(repaired.error)
    const byId = new Map(repaired.data.maps[0]?.nodes.map((n) => [n.id, n]))
    expect(byId.get('b')?.board).toEqual({ lanes: 'c1' })
    expect(byId.get('b2')?.board).toEqual({ lanes: 'c1' })
    expect(byId.get('ch')?.chart).toEqual({ x: 'c1', xAxis: { reverse: true }, yAxis: { max: 10 } })
    expect(repaired.warnings[0]).toContain('board’s unassigned setting dropped')
    expect(repaired.warnings[0]).toContain('board’s total dropped')
    expect(repaired.warnings[0]).toContain('chart’s axis bounds dropped')
    expect(repaired.warnings[0]).toContain('chart’s axis direction dropped')
  })
})
