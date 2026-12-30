import { describe, it, expect, beforeEach } from 'vitest'
import { db } from '../../data/database'
import { todoRepository } from '../../data/todo-repository'
import { prepareImport, prepareImportText } from '../../data/import-pipeline'
import { appendImportTasks } from '../../data/append-import'
import { buildExportData } from '../../data/export-data'
import { restoreFromImport } from '../../services/replace-data'
import type { MapDoc } from '../../models/maps/map-doc'
import { resetDb } from '../helpers'

/**
 * A map item's task (`taskId`) across imports: an append import gives the
 * tasks it brings new ids and brings no maps, so a map's links can neither
 * be renumbered nor end up on another task; a replace import keeps every id,
 * so the links come back as they were.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

async function seedTaskOnMap(): Promise<number> {
  const id = await todoRepository.insert({ title: 'Mine', isCompleted: false, createdAt: AT, modifiedAt: AT, sortOrder: 1 })
  const map: Omit<MapDoc, 'id'> = {
    name: 'Plan', sortOrder: 0, view: 'outline', createdAt: AT, modifiedAt: AT, links: [],
    nodes: [{ id: 'n1', parentId: null, order: 0, role: 'item', text: 'Mine', taskId: id }],
  }
  await db.maps.add(map as MapDoc)
  return id
}

beforeEach(async () => {
  await resetDb()
})

describe('map task links and imports', () => {
  it('an append import of a file with maps adds its tasks under new ids and touches no map', async () => {
    const id = await seedTaskOnMap()
    const prepared = prepareImportText(JSON.stringify(await buildExportData()), { purpose: 'append' })
    if (!prepared.ok) throw new Error(prepared.error)
    const result = await appendImportTasks(prepared.data, new Map())
    expect(result.todoIds).toHaveLength(1)
    expect(result.todoIds[0]).not.toBe(id)
    const maps = await db.maps.toArray()
    expect(maps).toHaveLength(1)
    expect(maps[0]?.nodes.map((n) => n.taskId)).toEqual([id])
  })

  it('a replace import keeps the links as they were', async () => {
    const id = await seedTaskOnMap()
    const json = JSON.stringify(await buildExportData())
    await db.maps.clear()
    await db.todos.clear()
    const prepared = prepareImport(JSON.parse(json) as unknown)
    if (!prepared.ok) throw new Error(prepared.error)
    await restoreFromImport(prepared.data)
    const maps = await db.maps.toArray()
    expect(maps[0]?.nodes[0]?.taskId).toBe(id)
    expect((await db.todos.get(id))?.title).toBe('Mine')
  })
})
