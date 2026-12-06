import { describe, it, expect, afterEach, vi } from 'vitest'
import { backupHandleStore, saveLastPickerHandle } from '../../services/file-handle-idb'

// A write transaction that aborts (e.g. storage quota) fires `abort`, not
// `error` on the transaction: the write must reject, never hang (Open /
// Create file / Disconnect wait on it).

afterEach(() => {
  vi.restoreAllMocks()
})

function abortingTransactions() {
  const store = { put: vi.fn(), delete: vi.fn() }
  vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
    const tx = {
      objectStore: () => store,
      error: new DOMException('quota', 'QuotaExceededError'),
      oncomplete: null as null | (() => void),
      onerror: null as null | (() => void),
      onabort: null as null | (() => void),
    }
    queueMicrotask(() => { tx.onabort?.() })
    return tx as unknown as IDBTransaction
  })
}

describe('file-handle-idb writes when the transaction aborts', () => {
  it('backupHandleStore.save / clear / saveLastPickerHandle reject', async () => {
    // Opens (and caches) the meta database before the transactions are faked.
    await backupHandleStore.clear()
    abortingTransactions()
    const dirHandle = { kind: 'directory', name: 'Backups' } as unknown as FileSystemDirectoryHandle
    const fileHandle = { kind: 'file', name: 'todo2.json' } as unknown as FileSystemHandle
    await expect(backupHandleStore.save(dirHandle)).rejects.toThrow('quota')
    await expect(backupHandleStore.clear()).rejects.toThrow('quota')
    await expect(saveLastPickerHandle(fileHandle)).rejects.toThrow('quota')
  })
})

describe('file-handle-idb legacy sync handle helpers', () => {
  it('clears legacy todo2-primary and primary handles', async () => {
    await backupHandleStore.clear()
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('todo2-meta', 1)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('handles', 'readwrite')
      tx.objectStore('handles').put({ kind: 'file', name: 'legacy-sync.json' }, 'todo2-primary')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()

    await backupHandleStore.clearLegacySync()
    const after = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('todo2-meta', 1)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    const left = await new Promise<unknown>((resolve, reject) => {
      const req = after.transaction('handles', 'readonly').objectStore('handles').get('todo2-primary')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    after.close()
    expect(left).toBeUndefined()
  })

  it('opens no write transaction when neither legacy handle is stored', async () => {
    await backupHandleStore.clear()
    const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction')
    await backupHandleStore.clearLegacySync()
    expect(transaction).toHaveBeenCalled()
    expect(transaction.mock.calls.every(([, mode]) => mode === 'readonly')).toBe(true)
  })
})

// An open the browser holds up (another connection in the way) fires
// `blocked` and may never fire anything else: it must reject, never hang.
describe('file-handle-idb when the open is blocked', () => {
  it('backupHandleStore.load / clear reject', async () => {
    const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      const req = { onblocked: null as null | (() => void) }
      queueMicrotask(() => { req.onblocked?.() })
      return req as unknown as IDBOpenDBRequest
    })
    await expect(backupHandleStore.load()).rejects.toThrow(/holding the backup handle store open/)
    await expect(backupHandleStore.clear()).rejects.toThrow(/holding the backup handle store open/)
    expect(open).toHaveBeenCalledTimes(2)
  })

  it('an open that goes through after all is used by the next call', async () => {
    const realOpen = indexedDB.open.bind(indexedDB)
    const open = vi.spyOn(indexedDB, 'open').mockImplementationOnce((name, version) => {
      const req = realOpen(name, version)
      // Blocked first; the real open then succeeds.
      queueMicrotask(() => { req.onblocked?.(new Event('blocked') as IDBVersionChangeEvent) })
      return req
    })
    await expect(backupHandleStore.load()).rejects.toThrow()
    // Let the real open land: its connection is kept.
    await new Promise((resolve) => setTimeout(resolve, 20))
    await expect(backupHandleStore.load()).resolves.toBeNull()
    expect(open).toHaveBeenCalledTimes(1)
  })
})
