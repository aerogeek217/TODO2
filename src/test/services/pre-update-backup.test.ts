import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { backupRepository } from '../../data/backup-repository'
import { backupScheduler, BACKUPS_KEPT } from '../../data/backup-scheduler'
import { CURRENT_DB_VERSION, db } from '../../data/database'
import { SCHEMA_VERSION_KEY } from '../../data/file-version'
import { backUpBeforeUpgrade } from '../../data/old-database'
import { convertsStoredData, SCHEMA_UPGRADES, type DataSet } from '../../data/schema-upgrades'
import { runAppStartup } from '../../services/app-startup'
import { backUpBeforeUpdate } from '../../services/pre-update-backup'
import { restoreBackup } from '../../services/replace-data'
import * as saveFile from '../../services/save-file'
import { useUIStore, type ConfirmPrompt } from '../../stores/ui-store'
import type { Backup } from '../../models'
import { createDbAt } from '../helpers/older-database'

/**
 * A new version that converts the stored data backs it up first, as it was:
 * launch does it before anything opens the database.
 */

const DATE = new Date('2026-12-20T09:00:00.000Z')
const task = (id: number, extra: Record<string, unknown> = {}) => ({
  id, uid: `u${id}`, title: `Task ${id}`, isCompleted: false, sortOrder: id, createdAt: DATE, modifiedAt: DATE, ...extra,
})

/** What a v93 build left: a task in Focus, which v94 makes Important. */
const older: DataSet = { todos: [task(1, { focus: true }), task(2)] }

/** The raw database's version and backups, read without upgrading it. */
function rawDatabase(): Promise<{ version: number; backups: Backup[] }> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('todo2')
    req.onerror = () => reject(req.error ?? new Error('open failed'))
    req.onsuccess = () => {
      const raw = req.result
      const get = raw.transaction('backups', 'readonly').objectStore('backups').getAll()
      get.onsuccess = () => { raw.close(); resolve({ version: raw.version / 10, backups: get.result as Backup[] }) }
      get.onerror = () => { raw.close(); reject(get.error ?? new Error('read failed')) }
    }
  })
}

/** Backups can't be stored `times` times (default: never), as when the browser's storage is full. */
function failBackups(times = Number.POSITIVE_INFINITY) {
  let left = times
  const add = IDBObjectStore.prototype.add
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['add']>) {
    const req = add.apply(this, args)
    if (this.name === 'backups' && left-- > 0) this.transaction.abort()
    return req
  })
}

/** Answers launch's questions in turn; returns the ones asked, each with the database's version at that moment. */
function answerWith(...answers: Array<'confirm' | 'discard' | 'cancel'>): Array<ConfirmPrompt & { version: number }> {
  const asked: Array<ConfirmPrompt & { version: number }> = []
  vi.spyOn(useUIStore.getState(), 'askChoice').mockImplementation(async (prompt) => {
    asked.push({ ...prompt, version: (await rawDatabase()).version })
    const answer = answers.shift()
    if (!answer) throw new Error('asked more often than expected')
    return answer
  })
  return asked
}

let warnings: string[] = []
let stopListening = () => {}

beforeEach(async () => {
  warnings = []
  stopListening = backupRepository.onSnapshotWarning((message) => warnings.push(message))
  vi.spyOn(backupScheduler, 'start').mockImplementation(() => {})
  db.close()
  await db.delete()
})

afterEach(async () => {
  stopListening()
  vi.restoreAllMocks()
  db.close()
  await db.delete()
})

describe('which updates convert the stored data', () => {
  it('one with a transform does; one that only adds tables, or the same version, does not', () => {
    expect(convertsStoredData(93, 94)).toBe(true)
    expect(convertsStoredData(91, 93)).toBe(true)
    expect(SCHEMA_UPGRADES.has(93)).toBe(false)
    expect(convertsStoredData(92, 93)).toBe(false)
    expect(convertsStoredData(CURRENT_DB_VERSION, CURRENT_DB_VERSION)).toBe(false)
  })
})

describe('the backup before an update', () => {
  it('launch stores the data as it was, then converts it', async () => {
    await createDbAt(93, older)
    await runAppStartup()

    expect((await db.todos.orderBy('id').toArray()).map((t) => t.important)).toEqual([true, undefined])
    const backups = await db.backups.toArray()
    expect(backups.map((b) => b.trigger)).toEqual(['pre-update'])
    const data = JSON.parse(backups[0]!.data) as Record<string, unknown>
    expect(data[SCHEMA_VERSION_KEY]).toBe(93)
    expect(data.todos).toEqual([expect.objectContaining({ title: 'Task 1', focus: true }), expect.objectContaining({ title: 'Task 2' })])
    expect(data).not.toHaveProperty('backups')
    expect(backups[0]!.sizeBytes).toBe(new Blob([backups[0]!.data]).size)
    expect(warnings).toEqual([])
  })

  it('is restored in the new version, brought up to date', async () => {
    await createDbAt(93, older)
    await runAppStartup()
    const [backup] = await db.backups.toArray()
    await db.todos.clear()

    expect(await restoreBackup(backup!.id!)).toMatchObject({ status: 'done' })
    const todos = await db.todos.orderBy('id').toArray()
    expect(todos.map((t) => [t.title, t.important])).toEqual([['Task 1', true], ['Task 2', undefined]])
    expect(todos.some((t) => 'focus' in t)).toBe(false)
  })

  it('is made while the database is still the older one', async () => {
    await createDbAt(93, older)
    expect(await backUpBeforeUpgrade()).not.toBeNull()
    expect(await rawDatabase()).toMatchObject({ version: 93, backups: [{ trigger: 'pre-update' }] })
  })

  it('a launch that failed after it makes no second one of the same data', async () => {
    await createDbAt(93, older)
    await backUpBeforeUpgrade()
    await backUpBeforeUpgrade()
    expect((await rawDatabase()).backups).toHaveLength(1)
  })

  it.each([
    ['the current version', CURRENT_DB_VERSION, { todos: [task(1)] }],
    ['an older version with nothing in it', 93, {}],
  ])('none is made for %s', async (_, version, data) => {
    await createDbAt(version, data as DataSet)
    await runAppStartup()
    expect(await db.backups.count()).toBe(0)
  })

  it('none is made with no database yet, and none is created by looking', async () => {
    expect(await backUpBeforeUpgrade()).toBeNull()
    expect((await indexedDB.databases()).some((d) => d.name === 'todo2')).toBe(false)
  })

  it('launch keeps the newest few, and leaves the other kinds alone', async () => {
    const row = (trigger: string, i: number) => ({ createdAt: new Date(DATE.getTime() + i).toISOString(), trigger, sizeBytes: 2, data: `${i}` })
    const kept = BACKUPS_KEPT['pre-update']
    await createDbAt(93, { ...older, backups: [...Array.from({ length: kept + 1 }, (_, i) => row('pre-update', i)), row('manual', 99)] })
    const prune = vi.spyOn(backupScheduler, 'prunePreUpdateBackups')
    await runAppStartup()
    await prune.mock.results[0]!.value
    const backups = await db.backups.toArray()
    expect(backups.filter((b) => b.trigger === 'pre-update')).toHaveLength(kept)
    expect(backups.filter((b) => b.trigger === 'manual')).toHaveLength(1)
    expect(backups.at(-1)?.data).toContain('Task 1')
  })
})

describe('when that backup can’t be stored', () => {
  beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}) })

  it('asks before anything changes; Continue without updates and leaves a warning', async () => {
    await createDbAt(93, older)
    failBackups()
    const asked = answerWith('discard')
    await runAppStartup()

    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ version: 93, confirmLabel: 'Save to a file…', discardLabel: 'Continue without', cancelLabel: 'Try again' })
    expect((await db.todos.get(1))?.important).toBe(true)
    expect(await db.backups.count()).toBe(0)
    expect(warnings).toEqual(['No backup was made before the last update, because it could not be saved.'])
  })

  it('Try again makes it once there is room', async () => {
    await createDbAt(93, older)
    failBackups(1)
    const asked = answerWith('cancel')
    await runAppStartup()
    expect(asked).toHaveLength(1)
    expect((await db.backups.toArray()).map((b) => b.trigger)).toEqual(['pre-update'])
    expect(warnings).toEqual([])
  })

  it('Save to a file… saves the older data, then updates; one not saved asks again', async () => {
    await createDbAt(93, older)
    failBackups()
    const asked = answerWith('confirm', 'confirm')
    const save = vi.spyOn(saveFile, 'saveTextFile').mockResolvedValueOnce('cancelled').mockResolvedValueOnce('saved')
    await runAppStartup()

    expect(asked).toHaveLength(2)
    const { text, suggestedName } = save.mock.calls[1]![0]
    expect(suggestedName).toMatch(/^todo2-before-update-v93-.*\.json$/)
    expect(JSON.parse(text)).toMatchObject({ [SCHEMA_VERSION_KEY]: 93, todos: [{ focus: true }, {}] })
    expect((await db.todos.get(1))?.important).toBe(true)
    expect(warnings).toEqual([])
  })

  it('launch started twice asks once', async () => {
    await createDbAt(93, older)
    failBackups()
    const asked = answerWith('discard')
    await Promise.all([backUpBeforeUpdate(), backUpBeforeUpdate()])
    expect(asked).toHaveLength(1)
  })
})
