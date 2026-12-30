import { afterEach, describe, expect, it } from 'vitest'
import { db, FLOOR_STORES, parseDexieStoreSpec } from '../../data/database'
import { resetDb } from '../helpers'

afterEach(async () => {
  await resetDb()
})

/** The stores the versions above the floor add (v93: the Maps tables). */
const STORES_ABOVE_FLOOR = { maps: '++id, sortOrder', mapKinds: '++id, sortOrder' } as const

describe('FLOOR_STORES parity with opened IndexedDB schema', () => {
  it('matches every store name, primary key, autoIncrement, and index on db.open()', async () => {
    await db.open()
    const idb = db.backendDB()
    const stores: Record<string, string> = { ...FLOOR_STORES, ...STORES_ABOVE_FLOOR }
    const actualNames = Array.from(idb.objectStoreNames).sort()
    const expectedNames = Object.keys(stores).sort()
    expect(actualNames).toEqual(expectedNames)

    const tx = idb.transaction(actualNames, 'readonly')
    for (const [storeName, rawSpec] of Object.entries(stores)) {
      const store = tx.objectStore(storeName)
      const parsed = parseDexieStoreSpec(rawSpec)
      expect(store.keyPath, `${storeName}.keyPath`).toBe(parsed.keyPath)
      expect(store.autoIncrement, `${storeName}.autoIncrement`).toBe(parsed.autoIncrement)

      const actualIndexes = Array.from(store.indexNames).sort()
      const expectedIndexes = parsed.indexes.map((i) => i.name).sort()
      expect(actualIndexes, `${storeName}.indexes`).toEqual(expectedIndexes)

      for (const expectedIdx of parsed.indexes) {
        const idx = store.index(expectedIdx.name)
        const keyPath = Array.isArray(idx.keyPath) ? [...idx.keyPath] : idx.keyPath
        expect(keyPath, `${storeName}.${expectedIdx.name}.keyPath`).toEqual(expectedIdx.keyPath)
        expect(idx.unique, `${storeName}.${expectedIdx.name}.unique`).toBe(expectedIdx.unique)
      }
    }
    tx.abort()
  })
})
