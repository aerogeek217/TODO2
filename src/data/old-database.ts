import type { Backup } from '../models'
import { CURRENT_DB_VERSION, db, OLDEST_SUPPORTED_DB_VERSION, Todo2Database } from './database'
import { SCHEMA_VERSION_KEY } from './file-version'
import type { ImportData } from './import-validation'
import { restoreFromImportData } from './restore'
import { convertsStoredData } from './schema-upgrades'

const DB_NAME = 'todo2'

const BACKUPS = 'backups'

/**
 * The browser's database, opened raw: no version, so it is never upgraded.
 * `null` with no database (an open that would create one is aborted).
 */
function openRawDatabase(): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME)
    req.onupgradeneeded = () => {
      // No database yet: an open with no version upgrades only from nothing.
      req.transaction?.abort()
    }
    req.onerror = () => {
      if (req.error?.name === 'AbortError') resolve(null)
      else reject(req.error ?? new Error('The browser’s data could not be read'))
    }
    req.onsuccess = () => resolve(req.result)
  })
}

/** The schema version of a raw database (Dexie stores schema × 10). */
function schemaVersionOf(raw: IDBDatabase): number {
  return Math.floor(raw.version / 10)
}

/** Every store but the automatic backups (whole snapshots of older data), which no file carries. */
function dataStoreNames(raw: IDBDatabase): string[] {
  return Array.from(raw.objectStoreNames).filter((name) => name !== BACKUPS)
}

/** Every row of each of `names`, in `tx`. */
async function readStores(tx: IDBTransaction, names: readonly string[]): Promise<Record<string, unknown[]>> {
  const entries = await Promise.all(names.map((name) => new Promise<[string, unknown[]]>((resolve, reject) => {
    const req = tx.objectStore(name).getAll()
    req.onsuccess = () => resolve([name, req.result])
    req.onerror = () => reject(req.error ?? new Error('The browser’s data could not be read'))
  })))
  return Object.fromEntries(entries)
}

/**
 * The browser's database as an export file's text — read raw, without
 * opening it through this build's schema, so a database this build refuses
 * to open (below the floor), or has not upgraded yet, can still be saved:
 * every store but the backups, stamped with its own schema version
 * (`__schemaVersion`), so a build that upgrades from it (for one below the
 * floor, `BELOW_FLOOR_BUILD`) imports the file. `null` with no database.
 */
export async function readRawDatabaseExport(now: Date = new Date()): Promise<{ json: string; storedVersion: number } | null> {
  const raw = await openRawDatabase()
  if (!raw) return null
  try {
    const storedVersion = schemaVersionOf(raw)
    const names = dataStoreNames(raw)
    const tables = names.length === 0 ? {} : await readStores(raw.transaction(names, 'readonly'), names)
    const file = { [SCHEMA_VERSION_KEY]: storedVersion, ...tables, exportedAt: now.toISOString() }
    return { json: JSON.stringify(file, null, 2), storedVersion }
  } finally {
    raw.close()
  }
}

/**
 * Backs up a database an older build left, before this build's first open
 * converts it (`services/pre-update-backup` runs it, before anything opens
 * the database): its data as it is now, stamped with its own schema version
 * — a restore brings it up to date as an import does —, stored among the
 * browser's backups (`pre-update`), which no upgrade touches. Read and
 * stored in one transaction, on disk before it resolves.
 *
 * Resolves with the snapshot's text; `null` when none is due: no database
 * or an empty one, one this build refuses, or one it opens without
 * converting a row (`convertsStoredData`). A launch that failed after its
 * backup finds it there and makes no second one. Rejects when the data
 * can't be read or the backup can't be stored; nothing has changed then.
 */
export async function backUpBeforeUpgrade(now: Date = new Date()): Promise<string | null> {
  const raw = await openRawDatabase()
  if (!raw) return null
  try {
    const storedVersion = schemaVersionOf(raw)
    const names = dataStoreNames(raw)
    if (
      storedVersion < OLDEST_SUPPORTED_DB_VERSION
      || !convertsStoredData(storedVersion, CURRENT_DB_VERSION)
      || names.length === 0
      || !raw.objectStoreNames.contains(BACKUPS)
    ) return null

    const tx = raw.transaction([...names, BACKUPS], 'readwrite', { durability: 'strict' })
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new Error('The backup could not be saved'))
    })
    // A failed read rejects this function first; the abort it causes is the same failure.
    done.catch(() => {})
    const tables = await readStores(tx, names)
    if (Object.values(tables).every((rows) => rows.length === 0)) return null
    const data = JSON.stringify({ [SCHEMA_VERSION_KEY]: storedVersion, ...tables })
    const backups = tx.objectStore(BACKUPS)
    const newest = backups.index('trigger').openCursor(IDBKeyRange.only('pre-update'), 'prev')
    newest.onsuccess = () => {
      if ((newest.result?.value as Backup | undefined)?.data === data) return
      const backup: Backup = {
        createdAt: now.toISOString(),
        trigger: 'pre-update',
        sizeBytes: new Blob([data]).size,
        data,
      }
      backups.add(backup)
    }
    await done
    return data
  } finally {
    raw.close()
  }
}

/**
 * Replaces the browser's whole database with `data` (validated, current
 * shape — `prepareImport`'s), when this build can't open the one there (it
 * is below the floor): deletes it — every table, the automatic backups too —,
 * creates a fresh one at this build's version, and restores `data` into it.
 * The fresh database goes through its own `Todo2Database` instance: an open
 * the floor refused leaves the app's `db` holding the floor's tables only.
 * The caller reloads the page after.
 */
export async function replaceUnreadableDatabase(data: ImportData): Promise<void> {
  await db.delete()
  const fresh = new Todo2Database()
  try {
    await fresh.open()
    await restoreFromImportData(data, fresh)
  } finally {
    fresh.close()
  }
}
