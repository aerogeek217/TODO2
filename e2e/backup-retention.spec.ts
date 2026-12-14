import type { Page } from '@playwright/test'
import { expect, test } from './fixtures/test'
import { gotoSettingsDeepLink, openSettings } from './fixtures/workspace'
import { readStore, writeStores } from './fixtures/db'

/**
 * Backup retention: an automatic backup is taken at startup when the last
 * one is a day old (or there is none), each kind of backup keeps its own
 * newest few — so automatic and pre-op snapshots never push out a manual
 * backup — and an automatic backup that can't be
 * stored shows a warning instead of failing silently.
 */

const DAY = 24 * 60 * 60 * 1000

interface BackupRow { id?: number; trigger: string; createdAt: string; sizeBytes: number; data: string }

function dbBackups(page: Page): Promise<BackupRow[]> {
  return readStore<BackupRow>(page, 'backups')
}

function countByTrigger(rows: BackupRow[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const r of rows) counts[r.trigger] = (counts[r.trigger] ?? 0) + 1
  return counts
}

/** Replaces every stored backup with `rows`. */
async function replaceBackups(page: Page, rows: BackupRow[]) {
  await writeStores(page, { clear: ['backups'], add: { backups: rows } })
}

test('a startup backup is taken, and manual backups outlive full pools of automatic and pre-op ones @smoke', async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-ws-area]').waitFor({ state: 'visible' })
  // A fresh browser has no automatic backup, so startup takes one.
  await expect.poll(async () => countByTrigger(await dbBackups(page)).auto ?? 0).toBe(1)
  const snapshot = (await dbBackups(page))[0]!.data

  // Twelve automatic and twelve pre-op backups, all newer than the two
  // manual backups: under one shared pool of ten, those two would be the
  // first to go. The newer manual backup is from below the schema floor
  // (v86): it is listed and kept like any other backup.
  const at = (daysAgo: number, minutes = 0) => new Date(Date.now() - daysAgo * DAY + minutes * 60_000).toISOString()
  const row = (trigger: string, createdAt: string, data = snapshot): BackupRow => ({ trigger, createdAt, sizeBytes: data.length, data })
  await replaceBackups(page, [
    row('manual', at(30)),
    row('manual', at(29), '{"__schemaVersion":86,"todos":[],"savedAt":"2026-09-14T10:00:00.000Z"}'),
    ...Array.from({ length: 12 }, (_, i) => row('auto', at(3, i))),
    ...Array.from({ length: 12 }, (_, i) => row('pre-destructive', at(3, i))),
  ])

  // The last automatic backup is three days old: a reload takes a new one
  // and keeps the newest ten automatic backups.
  await page.reload()
  await page.locator('[data-ws-area]').waitFor({ state: 'visible' })
  await expect.poll(async () => countByTrigger(await dbBackups(page)))
    .toEqual({ manual: 2, auto: 10, 'pre-destructive': 12 })
  const newestAuto = (await dbBackups(page)).filter((b) => b.trigger === 'auto').map((b) => b.createdAt).sort().at(-1)!
  expect(Date.now() - Date.parse(newestAuto)).toBeLessThan(DAY)

  // A destructive operation (restoring the manual backup) takes a pre-op
  // snapshot and keeps the newest ten of those; the manual backup stays.
  const settings = await gotoSettingsDeepLink(page)
  await openSettings(page, 'Backups')
  // Newest first: the below-floor backup, then the current one.
  const manuals = settings.locator('[data-trigger="manual"]')
  await expect(manuals).toHaveCount(2)
  const oldBackup = manuals.nth(0)
  await expect(oldBackup).toContainText('manual')

  // Restoring the below-floor backup is refused before anything is replaced:
  // no pre-op snapshot, the backups unchanged.
  await oldBackup.getByRole('button', { name: 'Restore' }).click()
  await oldBackup.getByRole('button', { name: 'Confirm' }).click()
  await expect(settings.getByRole('alert')).toContainText('Restore failed: This file was saved by an older version of TODO2 (schema v86)')
  expect(countByTrigger(await dbBackups(page))).toEqual({ manual: 2, auto: 10, 'pre-destructive': 12 })

  const manual = manuals.nth(1)
  await manual.getByRole('button', { name: 'Restore' }).click()
  await manual.getByRole('button', { name: 'Confirm' }).click()
  await expect(settings.getByText('Restored successfully! The data it replaced was backed up first.')).toBeVisible()
  expect(countByTrigger(await dbBackups(page))).toEqual({ manual: 2, auto: 10, 'pre-destructive': 10 })
  await expect(settings.locator('[data-trigger="manual"]')).toHaveCount(2)
})

test('an automatic or manual backup that cannot be stored warns instead of failing silently @smoke', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  // Every write to the backups store aborts its transaction — what a quota
  // error does — from the first load on.
  await page.addInitScript(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['add']>) {
      const req = add.apply(this, args)
      if (this.name === 'backups') this.transaction.abort()
      return req
    }
  })
  await page.goto('/')
  await page.locator('[data-ws-area]').waitFor({ state: 'visible' })

  const gear = page.getByTestId('settings-button')
  await expect(gear).toHaveAttribute('data-state', 'backup')
  await gear.click()
  await expect(page.getByRole('dialog', { name: 'Backup warning' })).toContainText('The automatic backup could not be saved')
  await page.keyboard.press('Escape')
  expect(await dbBackups(page)).toEqual([])

  const settings = await gotoSettingsDeepLink(page)
  await openSettings(page, 'Backups')
  await settings.getByRole('button', { name: 'Create Backup Now' }).click()
  await expect(settings.getByRole('alert').filter({ hasText: 'The backup could not be saved' })).toBeVisible()
  await expect(settings.getByText('Backup created!')).toHaveCount(0)
  expect(errors).toEqual([])
})
