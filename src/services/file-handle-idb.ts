import { registerModuleReset } from '../utils/module-reset'

const DB_NAME = 'todo2-meta'
const STORE_NAME = 'handles'
const BACKUP_FOLDER_KEY = 'todo2-backup-folder'
const LEGACY_SYNC_KEY = 'todo2-primary'
const LEGACY_SYNC_KEY_OLD = 'primary'
const DIR_KEY = 'todo2-last-directory'
const LEGACY_DIR_KEY = 'last-directory'

let cachedDB: IDBDatabase | null = null

/**
 * Closes and forgets the cached connection, for tests that share one module
 * instance (e.g. before deleting the database). The next call reopens it.
 */
function resetFileHandleCache(): void {
  cachedDB?.close()
  cachedDB = null
}
registerModuleReset(resetFileHandleCache)

/**
 * Settles a write transaction: resolves when it commits, rejects when it
 * fails or aborts (a quota abort fires `abort`, not `error`, on the
 * transaction — without it the promise would never settle).
 */
function settleOnDone(tx: IDBTransaction, resolve: () => void, reject: (reason: unknown) => void): void {
  tx.oncomplete = () => resolve()
  tx.onerror = () => reject(tx.error)
  tx.onabort = () => reject(tx.error ?? new DOMException('The write was aborted', 'AbortError'))
}

function openMetaDB(): Promise<IDBDatabase> {
  if (cachedDB) return Promise.resolve(cachedDB)
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE_NAME)
    }
    req.onsuccess = () => {
      cachedDB = req.result
      cachedDB.onclose = () => { cachedDB = null }
      // Drop the cache + close on a version-change event so a concurrent tab
      // running a newer schema can upgrade the meta DB without our held
      // handle blocking it. Without this, the second tab would hang on
      // openMetaDB() forever.
      cachedDB.onversionchange = () => {
        cachedDB?.close()
        cachedDB = null
      }
      resolve(cachedDB)
    }
    req.onerror = () => reject(req.error)
    // Another connection is holding the open up: say so rather than wait
    // for it without end. Should the open go through later, `onsuccess`
    // still caches the connection for the next call.
    req.onblocked = () => reject(new DOMException('The browser is holding the backup handle store open elsewhere', 'InvalidStateError'))
  })
}

function readStoredHandle<T>(db: IDBDatabase, key: string): Promise<T | null> {
  return new Promise<T | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const req = tx.objectStore(STORE_NAME).get(key)
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null)
    req.onerror = () => reject(req.error)
  })
}

async function saveBackupFolderHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openMetaDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put(handle, BACKUP_FOLDER_KEY)
    settleOnDone(tx, resolve, reject)
  })
}

async function loadBackupFolderHandle(): Promise<FileSystemDirectoryHandle | null> {
  const db = await openMetaDB()
  return readStoredHandle<FileSystemDirectoryHandle>(db, BACKUP_FOLDER_KEY)
}

async function clearBackupFolderHandle(): Promise<void> {
  const db = await openMetaDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).delete(BACKUP_FOLDER_KEY)
    settleOnDone(tx, resolve, reject)
  })
}

/** How many of `keys` the handle store holds, read in one read-only transaction. */
function countStoredKeys(db: IDBDatabase, keys: readonly string[]): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const store = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME)
    let found = 0
    let left = keys.length
    for (const key of keys) {
      const req = store.count(key)
      req.onsuccess = () => {
        found += req.result
        if (--left === 0) resolve(found)
      }
      req.onerror = () => reject(req.error)
    }
  })
}

/**
 * Deletes the retired two-way sync's file handles. Read first: a browser
 * that holds neither (every one since they were cleared) opens no write
 * transaction.
 */
async function clearLegacySyncHandle(): Promise<void> {
  const db = await openMetaDB()
  if (await countStoredKeys(db, [LEGACY_SYNC_KEY, LEGACY_SYNC_KEY_OLD]) === 0) return
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    const store = tx.objectStore(STORE_NAME)
    store.delete(LEGACY_SYNC_KEY)
    store.delete(LEGACY_SYNC_KEY_OLD)
    settleOnDone(tx, resolve, reject)
  })
}

export const backupHandleStore = {
  save: saveBackupFolderHandle,
  load: loadBackupFolderHandle,
  clear: clearBackupFolderHandle,
  clearLegacySync: clearLegacySyncHandle,
}

export async function saveLastPickerHandle(handle: FileSystemHandle): Promise<void> {
  const db = await openMetaDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put(handle, DIR_KEY)
    settleOnDone(tx, resolve, reject)
  })
}

export async function loadLastPickerHandle(): Promise<FileSystemHandle | null> {
  const db = await openMetaDB()
  const current = await readStoredHandle<FileSystemHandle>(db, DIR_KEY)
  if (current) return current
  const legacy = await readStoredHandle<FileSystemHandle>(db, LEGACY_DIR_KEY)
  if (legacy) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      store.put(legacy, DIR_KEY)
      store.delete(LEGACY_DIR_KEY)
      settleOnDone(tx, resolve, reject)
    })
  }
  return legacy
}
