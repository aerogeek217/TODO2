import { describe, expect, it } from 'vitest'
import type { MapDoc, MapNode } from '../../../models/maps/map-doc'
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
  it('a box as a comparison: what it holds become options, with all they hold; and back to lines', () => {
    const compared = showNodeAs(doc(), 'P', 'comparison', false)
    expect(roles(compared)).toEqual({ P: 'comparison', A: 'box', A1: 'item', B: 'box', T: 'grid', N: 'item' })
    expect(compared.nodes[1]).toMatchObject({ notes: 'Dry', cells: { c1: '5' } })
    const back = showNodeAs(compared, 'P', 'box', true)
    expect(back).toEqual(doc())
  })

  it('goes between a table and a comparison, its columns and cells kept', () => {
    const table = showNodeAs(showNodeAs(doc({ hiddenColumns: [] }), 'P', 'comparison', false), 'P', 'table', true)
    expect(roles(table)).toMatchObject({ P: 'grid', A: 'item', B: 'item', T: 'grid' })
    expect(table.nodes[0]?.columns).toEqual([{ id: 'c1', name: 'Cost' }])
    expect(table.nodes[1]?.cells).toEqual({ c1: '5' })
  })

  it('a note as a box, a table or a comparison, and a box as a note, in one', () => {
    expect(showNodeAs(doc(), 'N', 'box', false).nodes[5]).toMatchObject({ role: 'part', width: 200 })
    expect(showNodeAs(doc(), 'N', 'table', false).nodes[5]).toMatchObject({ role: 'part', form: 'grid' })
    expect(showNodeAs(doc(), 'N', 'comparison', false).nodes[5]).toMatchObject({ role: 'part', form: 'comparison' })
    expect(showNodeAs(doc(), 'P', 'note', false).nodes[0]?.role).toBe('item')
  })

  it('changes nothing for a task, or where a comparison would hold one', () => {
    const task = doc({ taskId: 3 })
    expect(showNodeAs(task, 'P', 'box', false)).toBe(task)
    const holds: MapDoc = { ...doc(), nodes: doc().nodes.map((n) => (n.id === 'B' ? { ...n, taskId: 3 } : n)) }
    expect(showNodeAs(holds, 'P', 'comparison', false)).toBe(holds)
  })

  it('leaves the map as it is for the look it has', () => {
    const d = doc()
    expect(showNodeAs(d, 'P', 'box', false)).toBe(d)
  })
})
