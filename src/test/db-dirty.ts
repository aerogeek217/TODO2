// Tracks which IndexedDB database names were opened inside a shared Vitest
// worker so file boundaries skip deleting IndexedDB (and pure tests avoid
// even loading Dexie) unless an earlier file opened the database.

type DirtyState = typeof globalThis & {
  __todo2TouchedDbs?: Set<string>
  __todo2IdbOpenWrapped?: boolean
}

function touchedSet(): Set<string> {
  return ((globalThis as DirtyState).__todo2TouchedDbs ??= new Set())
}

/** Wraps `indexedDB.open` once to record opened database names for cleanup. */
export function installDbDirtyTracker(): void {
  const state = globalThis as DirtyState
  if (state.__todo2IdbOpenWrapped || typeof globalThis.indexedDB === 'undefined') return
  state.__todo2IdbOpenWrapped = true
  const idb = globalThis.indexedDB
  const originalOpen = idb.open.bind(idb)
  idb.open = ((name: string, version?: number) => {
    touchedSet().add(name)
    return version === undefined ? originalOpen(name) : originalOpen(name, version)
  }) as IDBFactory['open']
}

/** Deletes any IndexedDB databases opened earlier in this worker. */
export async function resetTouchedDbs(): Promise<void> {
  const touched = touchedSet()
  if (touched.has('todo2')) {
    const { db } = await import('../data/database')
    await db.delete({ disableAutoOpen: false })
    touched.delete('todo2')
  }
  for (const name of [...touched]) {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(name)
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error)
      req.onblocked = () => resolve()
    })
    touched.delete(name)
  }
}
