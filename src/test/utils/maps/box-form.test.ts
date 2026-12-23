import { describe, expect, it } from 'vitest'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
import { compareBox } from '../../../utils/maps/compare-edits'
import { optionRows } from '../../../utils/maps/map-compare'
import { kidsByParent } from '../../../utils/maps/map-tables'
import { showNodeAs } from '../../../utils/maps/box-form'

const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })
/** A box of three things: one with a point under it and details, one plain, one a box holding a table. */
const doc = (extra: Partial<MapNode> = {}): MapDoc => ({
  name: 'Fair', sortOrder: 0, view: 'canvas', createdAt: new Date(0), modifiedAt: new Date(0), links: [{ id: 'l1', from: 'A1', to: 'N', arrow: true }],
  nodes: [
    item('P', null, 0, { role: 'part', at: { x: 0, y: 0 }, columns: [{ id: 'c1', name: 'Cost' }], ...extra }),
    item('A', 'P', 0, { notes: 'Dry', cells: { c1: '5' } }), item('A1', 'A', 0), item('B', 'P', 1), item('T', 'P', 2, { role: 'part', form: 'grid', columns: [{ id: 'c2', name: 'Size' }] }),
    item('N', null, 1, { at: { x: 400, y: 0 }, width: 200 }),
  ],
})
const roles = (d: MapDoc) => Object.fromEntries(d.nodes.map((n) => [n.id, n.role === 'part' ? n.form ?? 'box' : 'item']))

describe('showNodeAs', () => {
  it('a box of an older map drawn side by side, as a box or a table: its options are lines again, a table in it kept', () => {
    const older: MapDoc = { ...doc({ form: 'comparison' }), nodes: doc({ form: 'comparison', hiddenColumns: [] }).nodes.map((n) => (n.id === 'A' || n.id === 'B' ? { ...n, role: 'part' as const } : n)) }
    expect(showNodeAs(older, 'P', 'box', true)).toEqual(doc({ hiddenColumns: [] }))
    const table = showNodeAs(older, 'P', 'table', true)
    expect(roles(table)).toMatchObject({ P: 'grid', A: 'item', B: 'item', T: 'grid' })
    expect(table.nodes[0]?.columns).toEqual([{ id: 'c1', name: 'Cost' }])
    expect(table.nodes[1]).toMatchObject({ notes: 'Dry', cells: { c1: '5' } })
  })

  it('a note as a box or a table, and a box as a note, in one', () => {
    expect(showNodeAs(doc(), 'N', 'box', false).nodes[5]).toMatchObject({ role: 'part', width: 200 })
    expect(showNodeAs(doc(), 'N', 'table', false).nodes[5]).toMatchObject({ role: 'part', form: 'grid' })
    expect(showNodeAs(doc(), 'P', 'note', false).nodes[0]?.role).toBe('item')
  })

  it('changes nothing for a task', () => {
    const task = doc({ taskId: 3 })
    expect(showNodeAs(task, 'P', 'box', false)).toBe(task)
  })

  it('leaves the map as it is for the look it has', () => {
    const d = doc()
    expect(showNodeAs(d, 'P', 'box', false)).toBe(d)
  })
})

describe('compareBox', () => {
  const at = { x: 500, y: 0 }
  it('makes a box a table and a comparison that reads it, all of it a row: an older side-by-side box, a plain one, a note', () => {
    const older: MapDoc = { ...doc(), nodes: doc({ form: 'comparison' }).nodes.map((n) => (n.id === 'A' || n.id === 'B' ? { ...n, role: 'part' as const, color: '#4fb286' } : n)) }
    for (const from of [older, doc()]) {
      const { doc: next, id } = compareBox(from, 'P', at, 'P comparison')
      expect(roles(next)).toMatchObject({ P: 'grid', A: 'item', A1: 'item', B: 'item', T: 'item' })
      expect(next.nodes.find((n) => n.id === id)).toMatchObject({ role: 'comparison', reads: 'P', text: 'P comparison', at })
      expect(next.nodes.find((n) => n.id === 'A')).toMatchObject({ notes: 'Dry', cells: { c1: '5' } })
      expect(next.nodes.find((n) => n.id === 'A')?.color).toBeUndefined()
      expect(next.links).toEqual(from.links)
      const table = next.nodes.find((n) => n.id === 'P') as MapNode
      expect(optionRows(kidsByParent(next), table).map((n) => n.id)).toEqual(['A', 'B', 'T'])
    }
    expect(roles(compareBox(doc(), 'N', at).doc)).toMatchObject({ N: 'grid' })
  })

  it('keeps every task in it as that task, and never takes a task itself; a table keeps its boxes', () => {
    const holds: MapDoc = { ...doc(), nodes: doc().nodes.map((n) => (n.id === 'B' ? { ...n, taskId: 3 } : n)) }
    const before = JSON.stringify(holds.nodes.find((n) => n.id === 'B'))
    expect(JSON.stringify(compareBox(holds, 'P', at).doc.nodes.find((n) => n.id === 'B'))).toBe(before)
    expect(compareBox(holds, 'B', at)).toEqual({ doc: holds, id: null })
    const table = doc({ form: 'grid' })
    const { doc: next, id } = compareBox(table, 'P', at)
    expect(next.nodes.filter((n) => n.id !== id)).toEqual(table.nodes)
  })
})
