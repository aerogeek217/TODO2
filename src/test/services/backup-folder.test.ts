import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../data/database'
import { prepareImportText } from '../../data/import-pipeline'
import { backupFileTime, backupFolderService } from '../../services/backup-folder'
import { useSettingsStore } from '../../stores/settings-store'
import { useBackupFolderStore } from '../../services/backup-folder-store'
import { backupHandleStore } from '../../services/file-handle-idb'
import { useBackupStatusStore } from '../../stores/backup-status-store'
import { makeTodo, resetDb } from '../helpers'
import { resetStores } from '../store-tracking'

type FakeEntry = { kind: 'file'; text: string } | { kind: 'directory' }

function createFakeDirHandle(
  name = 'TODO2 Backups',
  opts: {
    initial?: Record<string, FakeEntry>
    queryPermission?: () => Promise<PermissionState>
    requestPermission?: () => Promise<PermissionState>
    failWrite?: Error
  } = {},
) {
  const entries = new Map<string, FakeEntry>(Object.entries(opts.initial ?? {}))
  const removeEntry = vi.fn(async (entryName: string) => {
    entries.delete(entryName)
  })
  const handle = {
    kind: 'directory' as const,
    name,
    queryPermission: opts.queryPermission ?? vi.fn(async () => 'granted' as const),
    requestPermission: opts.requestPermission ?? vi.fn(async () => 'granted' as const),
    getFileHandle: vi.fn(async (fileName: string, options?: { create?: boolean }) => {
      const existing = entries.get(fileName)
      if (!existing && !options?.create) {
        throw new DOMException('Not found', 'NotFoundError')
      }
      if (!existing) entries.set(fileName, { kind: 'file', text: '' })
      return {
        kind: 'file' as const,
        name: fileName,
        createWritable: vi.fn(async () => ({
          write: vi.fn(async (data: string) => {
            if (opts.failWrite) throw opts.failWrite
            entries.set(fileName, { kind: 'file', text: data })
          }),
          close: vi.fn(async () => {}),
        })),
      } as unknown as FileSystemFileHandle
    }),
    entries: vi.fn(async function* () {
      for (const [entryName, entry] of entries.entries()) {
        yield [entryName, { kind: entry.kind }] as [string, FileSystemHandle | FileSystemDirectoryHandle]
      }
    }),
    removeEntry,
  } as unknown as FileSystemDirectoryHandle
  return { handle, entries, removeEntry }
}

/** In-memory spy on `backupHandleStore.save`/`load`/`clear` since FileSystemDirectoryHandle methods cannot be `structuredClone`d by `fake-indexeddb`. */
function spyHandlePersistence(initialHandle: FileSystemDirectoryHandle | null = null) {
  let saved = initialHandle
  vi.spyOn(backupHandleStore, 'save').mockImplementation(async (h) => { saved = h })
  vi.spyOn(backupHandleStore, 'load').mockImplementation(async () => saved)
  vi.spyOn(backupHandleStore, 'clear').mockImplementation(async () => { saved = null })
  return { getSaved: () => saved, setSaved: (h: FileSystemDirectoryHandle | null) => { saved = h } }
}

/** A backup file's name: `todo2-backup-` and a manual export's UTC stamp. */
const STAMPED = /^todo2-backup-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-\d{3}(-\d+)?\.json$/
const backupNames = (entries: Map<string, FakeEntry>) => [...entries.keys()].filter((k) => STAMPED.test(k)).sort()
const textOf = (entries: Map<string, FakeEntry>, name: string) => (entries.get(name) as { kind: 'file'; text: string }).text

async function readMetaHandle(key: string): Promise<unknown> {
  const metaDb = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('todo2-meta', 1)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  const value = await new Promise<unknown>((resolve, reject) => {
    const req = metaDb.transaction('handles', 'readonly').objectStore('handles').get(key)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  metaDb.close()
  return value
}

async function seedLegacySyncHandle(fileName: string): Promise<void> {
  await backupHandleStore.load()
  const metaDb = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('todo2-meta', 1)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  await new Promise<void>((resolve, reject) => {
    const tx = metaDb.transaction('handles', 'readwrite')
    tx.objectStore('handles').put({ kind: 'file', name: fileName }, 'todo2-primary')
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  metaDb.close()
}

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  resetStores()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('backupFolderService', () => {
  it('chooseFolder stores the folder handle, writes a timestamped JSON backup, and marks export freshness', async () => {
    await db.todos.add(makeTodo({ id: undefined, title: 'Pack bags' }))
    const { handle, entries } = createFakeDirHandle('CloudDrive Backups')
    const store = spyHandlePersistence()
    vi.stubGlobal('showDirectoryPicker', vi.fn(async () => handle))

    const ok = await useBackupFolderStore.getState().chooseFolder()
    expect(ok).toBe(true)

    const todayFiles = backupNames(entries)
    expect(todayFiles).toHaveLength(1)
    const saved = JSON.parse((entries.get(todayFiles[0]!) as { kind: 'file'; text: string }).text) as {
      __schemaVersion: number
      todos: Array<{ title: string }>
    }
    expect(saved.todos.map((t) => t.title)).toEqual(['Pack bags'])
    // A folder backup is a file Import JSON takes, like an export.
    const prepared = prepareImportText((entries.get(todayFiles[0]!) as { kind: 'file'; text: string }).text)
    expect(prepared.ok && prepared.data.todos.map((t) => t.title)).toEqual(['Pack bags'])

    expect(store.getSaved()).toBe(handle)
    expect(useBackupFolderStore.getState()).toMatchObject({
      isConnected: true,
      folderName: 'CloudDrive Backups',
      needsPermission: false,
      error: null,
    })
    expect(useBackupStatusStore.getState().lastExportedAt).not.toBeNull()
  })

  it('prunes backups older than Keep the last (14 days), by the time in their names; other files untouched', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T12:00:00.000Z'))
    const initial: Record<string, FakeEntry> = {
      'notes.txt': { kind: 'file', text: 'personal notes' },
      'todo2-backup-manual.json': { kind: 'file', text: '{}' },
      sub: { kind: 'directory' },
      // 15 days old: pruned. 13 days: kept.
      'todo2-backup-2026-11-05_11-00-00-000.json': { kind: 'file', text: '{}' },
      'todo2-backup-2026-11-07_11-00-00-000.json': { kind: 'file', text: '{}' },
      // An older day-only name: that local day.
      'todo2-backup-2026-10-30.json': { kind: 'file', text: '{}' },
      'todo2-backup-2026-11-19.json': { kind: 'file', text: '{}' },
      // Newer ones, so the old ones are not among the newest five.
      'todo2-backup-2026-11-18_10-00-00-000.json': { kind: 'file', text: '{}' },
      'todo2-backup-2026-11-18_11-00-00-000.json': { kind: 'file', text: '{}' },
      'todo2-backup-2026-11-19_08-00-00-000.json': { kind: 'file', text: '{}' },
    }
    const { handle, entries } = createFakeDirHandle('Backups', { initial })
    spyHandlePersistence(handle)
    vi.stubGlobal('showDirectoryPicker', vi.fn())

    await backupFolderService.initialize()
    expect(entries.has('todo2-backup-2026-11-05_11-00-00-000.json')).toBe(false)
    expect(entries.has('todo2-backup-2026-10-30.json')).toBe(false)
    expect(entries.has('todo2-backup-2026-11-07_11-00-00-000.json')).toBe(true)
    expect(entries.has('todo2-backup-2026-11-19.json')).toBe(true)
    expect(entries.has('todo2-backup-2026-11-20_12-00-00-000.json')).toBe(true)
    expect(entries.has('notes.txt')).toBe(true)
    expect(entries.has('todo2-backup-manual.json')).toBe(true)
    expect(entries.has('sub')).toBe(true)
  })

  it('never prunes the newest five backups, however old: a backup after a long gap keeps them', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T12:00:00.000Z'))
    const initial: Record<string, FakeEntry> = {}
    for (let day = 1; day <= 7; day++) initial[`todo2-backup-2026-10-0${day}_12-00-00-000.json`] = { kind: 'file', text: '{}' }
    const { handle, entries } = createFakeDirHandle('Backups', { initial })
    spyHandlePersistence(handle)
    vi.stubGlobal('showDirectoryPicker', vi.fn())

    await backupFolderService.initialize()
    expect(backupNames(entries)).toEqual([
      'todo2-backup-2026-10-04_12-00-00-000.json',
      'todo2-backup-2026-10-05_12-00-00-000.json',
      'todo2-backup-2026-10-06_12-00-00-000.json',
      'todo2-backup-2026-10-07_12-00-00-000.json',
      'todo2-backup-2026-11-20_12-00-00-000.json',
    ])
  })

  it('reads a backup’s time from its name: a UTC stamp, or a day-only name’s local day', () => {
    expect(backupFileTime('todo2-backup-2026-11-29_21-05-03-123.json')).toBe(Date.UTC(2026, 10, 29, 21, 5, 3, 123))
    expect(backupFileTime('todo2-backup-2026-11-29_21-05-03-123-2.json')).toBe(Date.UTC(2026, 10, 29, 21, 5, 3, 123))
    expect(backupFileTime('todo2-backup-2026-11-29.json')).toBe(new Date(2026, 10, 29).getTime())
    expect(backupFileTime('todo2-backup-manual.json')).toBeNull()
    expect(backupFileTime('notes.txt')).toBeNull()
  })

  it('never writes over a file: a taken name gets -2', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T12:00:00.000Z'))
    const taken = 'todo2-backup-2026-11-20_12-00-00-000.json'
    const { handle, entries } = createFakeDirHandle('Backups', { initial: { [taken]: { kind: 'file', text: 'keep me' } } })
    spyHandlePersistence(handle)
    vi.stubGlobal('showDirectoryPicker', vi.fn())

    await backupFolderService.initialize()
    expect(textOf(entries, taken)).toBe('keep me')
    expect(textOf(entries, 'todo2-backup-2026-11-20_12-00-00-000-2.json')).toContain('__schemaVersion')
  })

  it('writes a new file once the last is Back up every old and there are changes, and nothing without them', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date('2026-11-20T09:00:00'))
    useSettingsStore.setState({ backupInterval: { count: 2, unit: 'h' } })
    await db.todos.add(makeTodo({ id: undefined, title: 'Morning' }))
    const { handle, entries } = createFakeDirHandle('Backups')
    spyHandlePersistence(handle)
    vi.stubGlobal('showDirectoryPicker', vi.fn())

    await backupFolderService.initialize()
    const [first] = backupNames(entries)
    expect(textOf(entries, first!)).toContain('Morning')

    // No change: nothing, however long.
    await vi.advanceTimersByTimeAsync(3 * 60 * 60 * 1000)
    expect(backupNames(entries)).toEqual([first])

    // A change: nothing before the last backup is 2 hours old… (it is 3 hours old: due at the next check)
    await db.todos.add(makeTodo({ id: undefined, title: 'Afternoon' }))
    await vi.waitFor(() => expect(useBackupStatusStore.getState().unbackedSince).not.toBeNull())
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000)
    await vi.waitFor(() => expect(backupNames(entries)).toHaveLength(2))
    const second = backupNames(entries).find((n) => n !== first)!
    expect(textOf(entries, second)).toContain('Afternoon')
    // The first file is left as it was.
    expect(textOf(entries, first!)).not.toContain('Afternoon')
    expect(useBackupStatusStore.getState().unbackedSince).toBeNull()

    // …and another change right after waits for the interval.
    await db.todos.add(makeTodo({ id: undefined, title: 'Evening' }))
    await vi.waitFor(() => expect(useBackupStatusStore.getState().unbackedSince).not.toBeNull())
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
    expect(backupNames(entries)).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
    await vi.waitFor(() => expect(backupNames(entries)).toHaveLength(3))
  })

  it('with Back up automatically off, launch and the hourly check write nothing; Back up now still does', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date('2026-11-20T09:00:00'))
    useSettingsStore.setState({ backupFolderAuto: false })
    await db.todos.add(makeTodo({ id: undefined, title: 'Manual' }))
    const { handle, entries } = createFakeDirHandle('Backups')
    spyHandlePersistence(handle)
    vi.stubGlobal('showDirectoryPicker', vi.fn())

    await backupFolderService.initialize()
    await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000)
    expect(entries.size).toBe(0)
    expect(useBackupFolderStore.getState()).toMatchObject({ isConnected: true, lastBackupAt: null })

    expect(await useBackupFolderStore.getState().backupNow()).toBe(true)
    expect(backupNames(entries)).toHaveLength(1)
  })

  it('keeps every backup from Settings’ Keep the last N days', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T12:00:00.000Z'))
    useSettingsStore.setState({ backupFolderRetention: 3 })
    const initial: Record<string, FakeEntry> = {}
    for (const stamp of ['2026-11-16_12-00-00-000', '2026-11-17_13-00-00-000', '2026-11-18_08-00-00-000', '2026-11-18_09-00-00-000', '2026-11-19_23-00-00-000']) {
      initial[`todo2-backup-${stamp}.json`] = { kind: 'file', text: '{}' }
    }
    const { handle, entries } = createFakeDirHandle('Backups', { initial })
    spyHandlePersistence(handle)
    vi.stubGlobal('showDirectoryPicker', vi.fn())

    await backupFolderService.initialize()
    // Three days back from noon on the 20th: from noon on the 17th, several a day kept.
    expect(backupNames(entries)).toEqual([
      'todo2-backup-2026-11-17_13-00-00-000.json',
      'todo2-backup-2026-11-18_08-00-00-000.json',
      'todo2-backup-2026-11-18_09-00-00-000.json',
      'todo2-backup-2026-11-19_23-00-00-000.json',
      'todo2-backup-2026-11-20_12-00-00-000.json',
    ])
  })

  it('a backup that would not import back is kept but not counted: no freshness stamp, no prune, an error', async () => {
    // A title of the wrong type: the export's self-check refuses it.
    await db.todos.add({ ...makeTodo({ id: undefined }), title: 42 as unknown as string })
    // Long past Keep the last: pruned by any backup that counts.
    const initial: Record<string, FakeEntry> = { 'todo2-backup-2025-01-01_00-00-00-000.json': { kind: 'file', text: '{}' } }
    const { handle, entries, removeEntry } = createFakeDirHandle('Backups', { initial })
    spyHandlePersistence(handle)
    vi.stubGlobal('showDirectoryPicker', vi.fn())
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await backupFolderService.initialize()

    expect(backupNames(entries)).toHaveLength(2)
    expect(removeEntry).not.toHaveBeenCalled()
    expect(useBackupStatusStore.getState().lastExportedAt).toBeNull()
    expect(useBackupFolderStore.getState().lastBackupAt).toBeNull()
    expect(useBackupFolderStore.getState().error).toMatch(/^Saved, but it would not import back: /)
    warn.mockRestore()
  })

  it('a backup that fails its self-check waits Back up every before the next try, across launches, and keeps one such file', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date('2026-11-20T09:00:00.000Z'))
    useSettingsStore.setState({ backupInterval: { count: 2, unit: 'h' } })
    const bad = await db.todos.add({ ...makeTodo({ id: undefined }), title: 42 as unknown as string })
    const { handle, entries } = createFakeDirHandle('Backups')
    spyHandlePersistence(handle)
    vi.stubGlobal('showDirectoryPicker', vi.fn())
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    await backupFolderService.initialize()
    const [first] = backupNames(entries)
    expect(backupNames(entries)).toEqual(['todo2-backup-2026-11-20_09-00-00-000.json'])
    expect(useBackupFolderStore.getState().error).toMatch(/^Saved, but it would not import back: /)

    // Every 15-minute check inside the interval writes nothing…
    await vi.advanceTimersByTimeAsync(105 * 60 * 1000)
    expect(backupNames(entries)).toEqual([first])
    // …nor does a launch.
    backupFolderService.reset()
    await backupFolderService.initialize()
    expect(backupNames(entries)).toEqual([first])

    // Once the interval has passed, the next try replaces the unverified file.
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000)
    await vi.waitFor(() => expect(backupNames(entries)).toEqual(['todo2-backup-2026-11-20_11-00-00-000.json']))

    // A backup that passes removes the last unverified file.
    await db.todos.update(bad, { title: 'Fixed' })
    vi.setSystemTime(new Date('2026-11-20T11:05:00.000Z'))
    expect(await backupFolderService.backupNow()).toBe(true)
    expect(backupNames(entries)).toEqual(['todo2-backup-2026-11-20_11-05-00-000.json'])
  })

  it('removes only an unverified file it recorded itself', async () => {
    localStorage.setItem('todo2-backup-folder-state', JSON.stringify({ lastBackupAt: null, unverifiedAt: '2026-11-19T09:00:00.000Z', unverifiedFile: 'notes.txt' }))
    const { handle, entries, removeEntry } = createFakeDirHandle('Backups', { initial: { 'notes.txt': { kind: 'file', text: 'mine' } } })
    spyHandlePersistence(handle)
    vi.stubGlobal('showDirectoryPicker', vi.fn())

    await backupFolderService.initialize()
    expect(backupNames(entries)).toHaveLength(1)
    expect(entries.has('notes.txt')).toBe(true)
    expect(removeEntry).not.toHaveBeenCalled()

    // A name recorded in one folder is never removed from another one chosen after it.
    const recorded = 'todo2-backup-2026-11-19_09-00-00-000.json'
    localStorage.setItem('todo2-backup-folder-state', JSON.stringify({ lastBackupAt: null, unverifiedAt: '2026-11-19T09:00:00.000Z', unverifiedFile: recorded }))
    useSettingsStore.setState({ backupFolderAuto: false })
    backupFolderService.reset()
    await backupFolderService.initialize()
    const other = createFakeDirHandle('Other', { initial: { [recorded]: { kind: 'file', text: 'a copy' } } })
    vi.stubGlobal('showDirectoryPicker', vi.fn(async () => other.handle))
    expect(await backupFolderService.chooseFolder()).toBe(true)
    expect(textOf(other.entries, recorded)).toBe('a copy')
  })

  it('initialize silently clears the retired file sync’s handle and settings, leaving browser tasks alone', async () => {
    await db.todos.add(makeTodo({ id: undefined, title: 'Browser task stays safe' }))
    await seedLegacySyncHandle('work-sync.json')
    localStorage.setItem('todo2-file-sync-state', '{"fileSavedAt":"x"}')
    localStorage.setItem('todo2-file-sync-banner-dismissed', '1')

    await useBackupFolderStore.getState().initialize()

    expect(await readMetaHandle('todo2-primary')).toBeUndefined()
    expect(localStorage.getItem('todo2-file-sync-state')).toBeNull()
    expect(localStorage.getItem('todo2-file-sync-banner-dismissed')).toBeNull()
    expect((await db.todos.toArray()).map((t) => t.title)).toEqual(['Browser task stays safe'])
  })

  it('initialize with prompt permission sets needsPermission cleanly, and backupNow requests & writes when granted', async () => {
    let granted = false
    const { handle, entries } = createFakeDirHandle('Backups', {
      queryPermission: vi.fn(async (): Promise<PermissionState> => (granted ? 'granted' : 'prompt')),
      requestPermission: vi.fn(async (): Promise<PermissionState> => {
        granted = true
        return 'granted'
      }),
    })
    spyHandlePersistence(handle)
    vi.stubGlobal('showDirectoryPicker', vi.fn())

    await backupFolderService.initialize()
    expect(useBackupFolderStore.getState()).toMatchObject({
      isConnected: true,
      needsPermission: true,
    })
    expect(entries.size).toBe(0)

    const ok = await useBackupFolderStore.getState().backupNow()
    expect(ok).toBe(true)
    expect(useBackupFolderStore.getState().needsPermission).toBe(false)
    expect(entries.size).toBe(1)
  })

  it('Back up now waits for the person to answer the permission prompt, however long they take', async () => {
    vi.spyOn(backupHandleStore, 'clearLegacySync').mockResolvedValue(undefined)
    let answer: (state: PermissionState) => void = () => {}
    const { handle, entries } = createFakeDirHandle('Backups', {
      queryPermission: vi.fn(async (): Promise<PermissionState> => 'prompt'),
      requestPermission: vi.fn(() => new Promise<PermissionState>((resolve) => { answer = resolve })),
    })
    spyHandlePersistence(handle)
    vi.stubGlobal('showDirectoryPicker', vi.fn())
    await backupFolderService.initialize()

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const result = backupFolderService.backupNow()
    await vi.advanceTimersByTimeAsync(60_000)
    vi.useRealTimers()
    answer('granted')
    expect(await result).toBe(true)
    expect(backupNames(entries)).toHaveLength(1)
  })

  it('initialize resolves cleanly on hung permission checks and records write errors without throwing', async () => {
    vi.spyOn(backupHandleStore, 'clearLegacySync').mockResolvedValue(undefined)
    vi.useFakeTimers()
    const { handle } = createFakeDirHandle('Backups', {
      queryPermission: vi.fn(() => new Promise<PermissionState>(() => {})),
    })
    const persistence = spyHandlePersistence(handle)
    vi.stubGlobal('showDirectoryPicker', vi.fn())

    const initPromise = backupFolderService.initialize()
    await vi.advanceTimersByTimeAsync(5_000)
    await initPromise
    expect(useBackupFolderStore.getState()).toMatchObject({
      isConnected: true,
      needsPermission: true,
    })

    vi.useRealTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { handle: failHandle } = createFakeDirHandle('FailDir', {
      failWrite: new Error('disk full'),
    })
    persistence.setSaved(failHandle)
    await backupFolderService.initialize()

    const state = useBackupFolderStore.getState()
    expect(state.error).toBe('disk full')
    state.dismissError()
    expect(useBackupFolderStore.getState().dismissedError).toBe('disk full')

    await useBackupFolderStore.getState().disconnect()
    expect(persistence.getSaved()).toBeNull()
    expect(useBackupFolderStore.getState().isConnected).toBe(false)
    warn.mockRestore()
  })
})
