import { describe, it, expect, beforeEach } from 'vitest'
import { db } from '../../../data/database'
import { mapRepository } from '../../../data/maps/map-repository'
import { MAP_STARTER_KINDS } from '../../../models/maps/map-kind'
import type { MapDoc } from '../../../models/maps/map-doc'
import { resetDb } from '../../helpers'

/** The Maps repository's reads and writes of its two tables. */

function sampleMap(over: Partial<MapDoc> = {}): MapDoc & { id: number } {
  return {
    id: 1,
    name: 'Plan',
    sortOrder: 0,
    view: 'outline',
    nodes: [
      { id: 'a', parentId: null, order: 0, role: 'item', text: 'First' },
      { id: 'b', parentId: null, order: 1, role: 'item', text: 'Second' },
    ],
    links: [],
    createdAt: new Date('2026-12-01T09:00:00.000Z'),
    modifiedAt: new Date('2026-12-02T09:00:00.000Z'),
    ...over,
  }
}

beforeEach(async () => {
  await resetDb()
})

describe('mapRepository', () => {
  it('reads every map in order through the repair, leaving the stored row as it is', async () => {
    await db.maps.bulkAdd([
      sampleMap({ id: 1, sortOrder: 2, name: 'Second' }),
      sampleMap({ id: 2, sortOrder: 1, name: 'First', links: [{ id: 'l1', from: 'a', to: 'gone' }] }),
    ])
    const read = await mapRepository.getAll()
    expect(read.map((r) => r.map.name)).toEqual(['First', 'Second'])
    expect(read[0]?.fixes).toEqual(['line to a missing item dropped'])
    expect(read[0]?.map.links).toEqual([])
    expect((await db.maps.get(2))?.links).toHaveLength(1)
  })

  it('writes the eight starter kinds when there are no kinds and no maps, and only then', async () => {
    const kinds = await mapRepository.getKinds()
    expect(kinds.map(({ name, icon, lineIcon, meaning, color }) => ({ name, icon, meaning, color, ...(lineIcon ? { lineIcon } : {}) }))).toEqual(MAP_STARTER_KINDS)
    expect(kinds.map((k) => k.sortOrder)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    await db.mapKinds.delete(kinds[0]!.id)
    expect(await mapRepository.getKinds()).toHaveLength(7)
  })

  it('writes no starters while a map is there: no kinds is the user’s choice', async () => {
    await db.maps.add(sampleMap())
    expect(await mapRepository.getKinds()).toEqual([])
    expect(await db.mapKinds.count()).toBe(0)
    await db.maps.clear()
    expect(await mapRepository.getKinds()).toHaveLength(MAP_STARTER_KINDS.length)
  })

  it('stores a new map after the others', async () => {
    await db.maps.add(sampleMap({ id: 1, sortOrder: 4 }))
    const stored = await mapRepository.insertLast({ name: 'New', view: 'outline', nodes: [], links: [], createdAt: new Date(), modifiedAt: new Date() })
    expect(stored.sortOrder).toBe(5)
    expect(await db.maps.get(stored.id)).toEqual(stored)
  })
})
