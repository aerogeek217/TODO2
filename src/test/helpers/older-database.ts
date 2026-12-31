import { db } from '../../data/database'
import type { DataSet } from '../../data/schema-upgrades'

/** The stores only a later version has: what a database at an older one lacks (v93 added the Maps tables, no other step since the floor changed one). */
const ADDED_AT: Readonly<Record<string, number>> = { maps: 93, mapKinds: 93 }

/**
 * Replaces the browser's database with one an older build left: the stores a
 * database at schema `version` has, holding `data`, made raw so nothing
 * upgrades it. The app's `db` is left closed.
 */
export async function createDbAt(version: number, data: DataSet): Promise<void> {
  await db.open()
  const stores = db.tables.filter((t) => version >= (ADDED_AT[t.name] ?? 0)).map((t) => ({ name: t.name, schema: t.schema }))
  db.close()
  await db.delete()
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.open('todo2', version * 10)
    req.onupgradeneeded = () => {
      for (const { name, schema } of stores) {
        const store = req.result.createObjectStore(name, { keyPath: schema.primKey.keyPath ?? null, autoIncrement: schema.primKey.auto })
        for (const i of schema.indexes) store.createIndex(i.name, i.keyPath as string | string[], { unique: i.unique, multiEntry: i.multi })
        for (const row of data[name] ?? []) store.add(row)
      }
    }
    req.onsuccess = () => { req.result.close(); resolve() }
    req.onerror = () => reject(req.error ?? new Error('open failed'))
  })
}
