import { db } from '../database'
import type { MapDoc, PersistedMapDoc } from '../../models/maps/map-doc'
import { MAP_STARTER_KINDS, type MapKind, type PersistedMapKind } from '../../models/maps/map-kind'
import { pickMapKind, readMap } from './map-rules'

/** A stored map as Maps opens it, and what was repaired on the way. */
interface ReadMap {
  map: PersistedMapDoc
  /**
   * What this build couldn't use and dropped or reset in memory, in words;
   * empty for a sound row. The stored row is left as it is: the map's next
   * edit (or Settings › Data integrity's cleanup) writes the repair.
   */
  fixes: string[]
}

/** A stored row through the repair the import and the audit use (`readMap`). */
function readable(row: PersistedMapDoc): ReadMap {
  const { row: picked, fixes } = readMap(row as unknown as Record<string, unknown>)
  if (fixes.length === 0) return { map: row, fixes }
  return { map: { ...picked, id: row.id }, fixes }
}

/** A stored kind with its glyph, line icon, emoji, color and order made usable (`pickMapKind`). */
function readableKind(row: PersistedMapKind): PersistedMapKind {
  const picked: Record<string, unknown> = { ...pickMapKind(row as unknown as Record<string, unknown>), id: row.id }
  // Absent optional fields stay absent (no `lineIcon: undefined` written back by the kind's next edit).
  for (const key of Object.keys(picked)) if (picked[key] === undefined) delete picked[key]
  return picked as unknown as PersistedMapKind
}

/** The map tabs' order: by `sortOrder`, then oldest first. */
function byMapOrder(a: PersistedMapDoc, b: PersistedMapDoc): number {
  return a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id
}

function byKindOrder(a: PersistedMapKind, b: PersistedMapKind): number {
  return a.sortOrder - b.sortOrder || a.id - b.id
}

/** One past the highest finite `sortOrder` of `rows` (0 for none). */
function orderAfter(rows: readonly { sortOrder?: unknown }[]): number {
  let next = 0
  for (const r of rows) {
    if (typeof r.sortOrder === 'number' && Number.isFinite(r.sortOrder) && r.sortOrder < Number.MAX_SAFE_INTEGER) {
      next = Math.max(next, Math.floor(r.sortOrder) + 1)
    }
  }
  return next
}

/**
 * The Maps tables (`maps`, `mapKinds`). A map is one row holding its nodes
 * and links, written whole, as a layout is.
 */
export const mapRepository = {
  /** Every map, in the tabs' order, each read through the repair. */
  async getAll(): Promise<ReadMap[]> {
    const rows = (await db.maps.toArray()) as PersistedMapDoc[]
    return rows.map(readable).sort((a, b) => byMapOrder(a.map, b.map))
  },

  /** Stores a new map after the others; returns it as stored. */
  async insertLast(map: Omit<MapDoc, 'id' | 'sortOrder'>): Promise<PersistedMapDoc> {
    return db.transaction('rw', db.maps, async () => {
      const sortOrder = orderAfter(await db.maps.toArray())
      const id = await db.maps.add({ ...map, sortOrder })
      return { ...map, sortOrder, id }
    })
  },

  /** Writes whole maps (each with its id) in one transaction: an edit, its undo, a map put back. */
  async putAll(maps: readonly PersistedMapDoc[]): Promise<void> {
    if (maps.length === 0) return
    await db.transaction('rw', db.maps, async () => {
      await db.maps.bulkPut([...maps])
    })
  },

  /**
   * Writes whole maps as the page closes, started and committed in this call.
   * A closing page never hears that its write went through, and a
   * transaction left waiting for that (Dexie's are) is dropped with it.
   */
  putAllOnClose(maps: readonly PersistedMapDoc[]): void {
    const idb = db.backendDB()
    if (maps.length === 0 || !idb) return
    const tx = idb.transaction(db.maps.name, 'readwrite')
    const rows = tx.objectStore(db.maps.name)
    for (const map of maps) rows.put(map)
    tx.commit()
  },

  async remove(id: number): Promise<void> {
    await db.maps.delete(id)
  },

  /** Gives each map of `orderedIds` its place as `sortOrder` (a missing id is skipped). */
  async reorder(orderedIds: readonly number[]): Promise<void> {
    await db.transaction('rw', db.maps, async () => {
      for (const [i, id] of orderedIds.entries()) await db.maps.update(id, { sortOrder: i })
    })
  },

  /**
   * Every kind, in order. Finding no kinds and no maps (Maps' first use, or
   * data from a file without Maps), it writes the starters first, in the
   * same transaction, so two first loads can't both. With a map there, no
   * kinds is what the user left (every kind removed in Settings, or a file
   * with maps and no kinds) and stays so.
   */
  async getKinds(): Promise<PersistedMapKind[]> {
    return db.transaction('rw', db.mapKinds, db.maps, async () => {
      if ((await db.mapKinds.count()) === 0 && (await db.maps.count()) === 0) {
        await db.mapKinds.bulkAdd(MAP_STARTER_KINDS.map((k, i) => ({ ...k, sortOrder: i })))
      }
      const rows = (await db.mapKinds.toArray()) as PersistedMapKind[]
      return rows.map(readableKind).sort(byKindOrder)
    })
  },

  /** Stores a new kind after the others; returns it as stored. */
  async insertKindLast(kind: Omit<MapKind, 'id' | 'sortOrder'>): Promise<PersistedMapKind> {
    return db.transaction('rw', db.mapKinds, async () => {
      const sortOrder = orderAfter(await db.mapKinds.toArray())
      const id = await db.mapKinds.add({ ...kind, sortOrder })
      return { ...kind, sortOrder, id }
    })
  },

  async putKind(kind: PersistedMapKind): Promise<void> {
    await db.mapKinds.put(kind)
  },

  /** Removes a kind and writes the maps that held it (`maps`: without it), in one transaction. */
  async removeKind(id: number, maps: readonly PersistedMapDoc[]): Promise<void> {
    await db.transaction('rw', db.mapKinds, db.maps, async () => {
      await db.mapKinds.delete(id)
      if (maps.length > 0) await db.maps.bulkPut([...maps])
    })
  },

  /** Puts a removed kind back with its id, and the maps that held it (`maps`: with it again), in one transaction. */
  async restoreKind(kind: PersistedMapKind, maps: readonly PersistedMapDoc[]): Promise<void> {
    await db.transaction('rw', db.mapKinds, db.maps, async () => {
      await db.mapKinds.put(kind)
      if (maps.length > 0) await db.maps.bulkPut([...maps])
    })
  },

  /** Gives each kind of `orderedIds` its place as `sortOrder` (a missing id is skipped). */
  async reorderKinds(orderedIds: readonly number[]): Promise<void> {
    await db.transaction('rw', db.mapKinds, async () => {
      for (const [i, id] of orderedIds.entries()) await db.mapKinds.update(id, { sortOrder: i })
    })
  },
}
