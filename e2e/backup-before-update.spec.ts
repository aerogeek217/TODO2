import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures/test'
import { DB_NAME, readStore } from './fixtures/db'
import { openSettings } from './fixtures/workspace'

/**
 * A new version that converts the stored data backs it up first, before
 * anything opens the database: the backup holds the data as the older
 * version left it, Settings › Backups lists it, and it restores. When the
 * browser can't store it, the app asks before anything changes.
 */

/** Native IndexedDB version of a schema-v93 database (Dexie stores schema × 10): a build that still had Focus. */
const V93_NATIVE = 930

/** The page under the app's origin that opens no database. */
const BLANK = '/favicon.svg'

const TITLE = 'Water the plants'

interface StoredBackup { trigger: string; data: string }

/** Makes this browser's database one a v93 build left, holding one task in Focus: this build's own stores, at the older version. */
async function leaveOlderDatabase(page: Page): Promise<void> {
  await page.goto('/')
  await expect(page.getByTestId('start-screen')).toHaveCount(0)
  await expect.poll(async () => (await readStore(page, 'backups')).length).toBeGreaterThan(0)
  await page.goto(BLANK)
  await page.evaluate(async ({ name, version, title }) => {
    const opened = (req: IDBOpenDBRequest) => new Promise<IDBDatabase>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    const current = await opened(indexedDB.open(name))
    const names = Array.from(current.objectStoreNames)
    const tx = current.transaction(names, 'readonly')
    const stores = names.map((n) => {
      const s = tx.objectStore(n)
      return {
        name: n, keyPath: s.keyPath, autoIncrement: s.autoIncrement,
        indexes: Array.from(s.indexNames).map((i) => ({ name: i, keyPath: s.index(i).keyPath, unique: s.index(i).unique, multiEntry: s.index(i).multiEntry })),
      }
    })
    current.close()
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(name)
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error)
    })
    const req = indexedDB.open(name, version)
    req.onupgradeneeded = () => {
      for (const s of stores) {
        const store = req.result.createObjectStore(s.name, { keyPath: s.keyPath, autoIncrement: s.autoIncrement })
        for (const i of s.indexes) store.createIndex(i.name, i.keyPath, { unique: i.unique, multiEntry: i.multiEntry })
      }
      const now = new Date()
      req.transaction!.objectStore('todos').add({ uid: 'older-1', title, isCompleted: false, sortOrder: 0, focus: true, createdAt: now, modifiedAt: now })
    }
    ;(await opened(req)).close()
  }, { name: DB_NAME, version: V93_NATIVE, title: TITLE })
}

/** While `window.__e2eFailBackups` is set, storing a backup aborts its transaction, as full storage does. */
async function failBackupsFromLoad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __e2eFailBackups?: boolean }
    w.__e2eFailBackups = true
    // No save picker: the file is a download.
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['add']>) {
      const req = add.apply(this, args)
      if (this.name === 'backups' && w.__e2eFailBackups) this.transaction.abort()
      return req
    }
  })
}

/** The database's version, read without opening it. */
function storedVersion(page: Page): Promise<number | undefined> {
  return page.evaluate(async (name) => (await indexedDB.databases()).find((d) => d.name === name)?.version, DB_NAME)
}

async function preUpdateBackups(page: Page): Promise<StoredBackup[]> {
  return (await readStore<StoredBackup>(page, 'backups')).filter((b) => b.trigger === 'pre-update')
}

const storedTasks = (page: Page) => readStore<{ title: string; important?: boolean; focus?: boolean }>(page, 'todos')

const question = (page: Page) => page.getByRole('dialog', { name: 'Couldn’t back up your data before the update' })

test('an update that converts the data backs it up first; the backup is listed and restores @smoke', async ({ page }) => {
  await leaveOlderDatabase(page)
  await page.goto('/')
  await expect(page.getByTestId('start-screen')).toHaveCount(0)

  // Converted now, and backed up as it was.
  await expect.poll(() => storedTasks(page)).toMatchObject([{ title: TITLE, important: true }])
  const backups = await preUpdateBackups(page)
  expect(backups).toHaveLength(1)
  expect(JSON.parse(backups[0]!.data)).toMatchObject({ __schemaVersion: 93, todos: [{ title: TITLE, focus: true }] })

  const settings = await openSettings(page, 'Backups')
  const row = settings.locator('[data-trigger="pre-update"]')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('before update')

  await row.getByRole('button', { name: 'Restore' }).click()
  await row.getByRole('button', { name: 'Confirm' }).click()
  await expect(settings.getByText('Restored successfully!')).toBeVisible()
  const [task] = await storedTasks(page)
  expect(task).toMatchObject({ title: TITLE, important: true })
  expect(task).not.toHaveProperty('focus')

  // The same version again: no other one.
  await page.reload()
  await expect(page.getByTestId('start-screen')).toHaveCount(0)
  expect(await preUpdateBackups(page)).toHaveLength(1)
})

test('when it can’t be stored, the app asks first: Try again asks again, Save to a file… saves the older data and goes on', async ({ page }) => {
  await leaveOlderDatabase(page)
  await failBackupsFromLoad(page)
  await page.goto('/')
  await expect(question(page)).toBeVisible()
  expect(await storedVersion(page)).toBe(V93_NATIVE)

  await question(page).getByRole('button', { name: 'Try again' }).click()
  await expect(question(page)).toBeVisible()
  expect(await storedVersion(page)).toBe(V93_NATIVE)

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    question(page).getByRole('button', { name: 'Save to a file…' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^todo2-before-update-v93-.*\.json$/)
  expect(JSON.parse(await readFile(await download.path(), 'utf8'))).toMatchObject({ __schemaVersion: 93, todos: [{ title: TITLE, focus: true }] })
  await expect(page.getByTestId('start-screen')).toHaveCount(0)
  await expect.poll(() => storedTasks(page)).toMatchObject([{ title: TITLE, important: true }])
  expect(await preUpdateBackups(page)).toHaveLength(0)
})
