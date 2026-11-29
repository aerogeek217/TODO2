import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page, type Route } from '@playwright/test'
import { readStore } from './fixtures/db'
import { taskRowByTitle } from './fixtures/seed'
import { openSettings, seedTaskList } from './fixtures/workspace'

test.use({ viewport: { width: 1280, height: 800 } })

/** Forces Export JSON to use plain download and Import JSON to use `<input type="file">`. */
async function useDownloadAndFileInput(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showSaveFilePicker')
    Reflect.deleteProperty(window, 'showOpenFilePicker')
  })
}

async function clearBrowserStorage(page: Page): Promise<void> {
  const handler = async (route: Route) => {
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body></body></html>' })
  }
  await page.route('**/__e2e_wipe__', handler)
  try {
    await page.goto('/__e2e_wipe__')
  } finally {
    await page.unroute('**/__e2e_wipe__', handler)
  }
  await page.evaluate(async () => {
    localStorage.clear()
    sessionStorage.clear()
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase('todo2')
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error)
      req.onblocked = () => resolve()
    })
  })
}

async function uploadImportJson(page: Page, settings: Locator, name: string, content: string): Promise<void> {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    settings.getByRole('button', { name: 'Import JSON' }).click(),
  ])
  await chooser.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(content, 'utf8') })
}

test.describe('@smoke data durability journeys', () => {
  test('empty browser banner appears on empty start, opens Settings import, and dismissal persists across reload @smoke', async ({ page }) => {
    await page.goto('/')
    await page.locator('[data-ws-area]').waitFor({ state: 'visible' })
    const banner = page.getByTestId('empty-browser-banner')
    await expect(banner).toBeVisible()
    await expect(banner).toContainText('Starting fresh in this browser?')

    await banner.getByRole('button', { name: 'Import JSON backup…' }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings.getByRole('button', { name: 'Import JSON' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(settings).toBeHidden()

    await banner.getByRole('button', { name: 'Dismiss' }).click()
    await expect(banner).toHaveCount(0)

    await page.reload()
    await expect(page.locator('[data-ws-area]')).toBeVisible()
    await expect(page.getByTestId('empty-browser-banner')).toHaveCount(0)
  })

  test('export JSON -> clear browser storage -> import JSON shows counts, restores entities across reload, and stamps freshness @smoke', async ({ page }) => {
    await useDownloadAndFileInput(page)
    await seedTaskList(page, {
      people: ['Alice Chen', 'Ben Ortiz'],
      tags: ['work', 'q4'],
      statuses: ['In Review'],
      tasks: [
        {
          title: 'Ship release',
          people: ['Alice Chen'],
          tags: ['work'],
          urgent: true,
          dueInDays: 2,
          notes: 'Verify production bundle',
          subtasks: [{ title: 'Smoke test' }],
        },
        {
          title: 'Review budget',
          people: ['Ben Ortiz'],
          tags: ['q4'],
        },
      ],
    })

    const settings = await openSettings(page, 'Import / Export')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      settings.getByRole('button', { name: 'Export JSON' }).click(),
    ])
    const downloadPath = await download.path()
    expect(downloadPath).toBeTruthy()
    const exportedJson = readFileSync(downloadPath!, 'utf8')
    await expect(settings.getByText(/Exported!|Saved |Downloaded /)).toBeVisible()

    const freshnessAfterExport = await page.evaluate(() => localStorage.getItem('todo2-backup-freshness'))
    expect(freshnessAfterExport).toBeTruthy()
    expect(JSON.parse(freshnessAfterExport!) as Record<string, unknown>).toHaveProperty('lastExportedAt')

    await clearBrowserStorage(page)
    await page.goto('/')
    await page.locator('[data-ws-area]').waitFor({ state: 'visible' })
    const banner = page.getByTestId('empty-browser-banner')
    await expect(banner).toBeVisible()
    await banner.getByRole('button', { name: 'Import JSON backup…' }).click()

    const importSettings = page.getByRole('dialog', { name: 'Settings' })
    await uploadImportJson(page, importSettings, 'todo2-backup.json', exportedJson)

    const confirm = page.getByRole('dialog', { name: 'Import backup?' })
    await expect(confirm).toBeVisible()
    await expect(confirm).toContainText('2 tasks, 1 layout, 1 list, 2 people, 2 tags')
    await confirm.getByRole('button', { name: 'Replace & Import' }).click()
    await expect(importSettings.getByText(/Imported 2 tasks, 1 layout, 1 list/)).toBeVisible()

    const freshnessAfterImport = await page.evaluate(() => localStorage.getItem('todo2-backup-freshness'))
    expect(freshnessAfterImport).toBeTruthy()

    await page.keyboard.press('Escape')
    await expect(importSettings).toBeHidden()
    await page.reload()
    await expect(taskRowByTitle(page, 'Ship release')).toBeVisible()
    await expect(taskRowByTitle(page, 'Review budget')).toBeVisible()

    const todos = await readStore<{ title: string }>(page, 'todos')
    expect(todos.map((t) => t.title).sort()).toEqual(['Review budget', 'Ship release'])
    const subtasks = await readStore<{ title: string }>(page, 'subtasks')
    expect(subtasks.map((s) => s.title)).toEqual(['Smoke test'])
    const statuses = await readStore<{ name: string }>(page, 'statuses')
    expect(statuses.map((s) => s.name)).toContain('In Review')
  })

  test('corrupt and schema-invalid JSON imports show sticky error alert and preserve existing tasks @smoke', async ({ page }) => {
    await useDownloadAndFileInput(page)
    await seedTaskList(page, { tasks: [{ title: 'Must survive' }] })

    const settings = await openSettings(page, 'Import / Export')
    await uploadImportJson(page, settings, 'corrupt.json', '{not valid json')
    const errAlert = settings.getByTestId('import-error')
    await expect(errAlert).toBeVisible()
    await errAlert.getByRole('button', { name: 'Dismiss' }).click()
    await expect(errAlert).toHaveCount(0)

    await uploadImportJson(page, settings, 'invalid.json', '{"__schemaVersion":90,"todos":"not-an-array"}')
    await expect(settings.getByTestId('import-error')).toBeVisible()

    const todos = await readStore<{ title: string }>(page, 'todos')
    expect(todos.map((t) => t.title)).toEqual(['Must survive'])
  })

  test('pre-import safety backup captures replaced browser data in backups store @smoke', async ({ page }) => {
    await useDownloadAndFileInput(page)
    await seedTaskList(page, { tasks: [{ title: 'Original exported' }] })

    const settings = await openSettings(page, 'Import / Export')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      settings.getByRole('button', { name: 'Export JSON' }).click(),
    ])
    const exportedJson = readFileSync((await download.path())!, 'utf8')
    await page.keyboard.press('Escape')
    await expect(settings).toBeHidden()

    await page.getByRole('button', { name: 'New task' }).click()
    await page.keyboard.type('Extra before import')
    await page.keyboard.press('Enter')
    await expect(taskRowByTitle(page, 'Extra before import')).toBeVisible()
    await page.keyboard.press('Escape')

    const importSettings = await openSettings(page, 'Import / Export')
    await uploadImportJson(page, importSettings, 'restore.json', exportedJson)
    await page.getByRole('button', { name: 'Replace & Import' }).click()
    await expect(importSettings.getByText(/Imported 1 task/)).toBeVisible()

    await expect.poll(async () => {
      const backups = await readStore<{ trigger: string; data: string }>(page, 'backups')
      return backups.some((b) => b.trigger === 'pre-destructive' && b.data.includes('Extra before import'))
    }).toBe(true)
  })

  test('offline mutations persist across offline-to-online transition and browser reload @smoke', async ({ page }) => {
    await seedTaskList(page, { tasks: [{ title: 'Existing offline task' }] })

    await page.context().setOffline(true)
    await taskRowByTitle(page, 'Existing offline task').getByRole('checkbox', { name: 'Mark complete' }).click()
    await expect.poll(async () => (await readStore<{ title: string; isCompleted: boolean }>(page, 'todos'))[0]?.isCompleted).toBe(true)

    await page.getByRole('button', { name: 'New task' }).click()
    await page.keyboard.type('Added while offline')
    await page.keyboard.press('Enter')
    await expect(taskRowByTitle(page, 'Added while offline')).toBeVisible()
    await page.keyboard.press('Escape')

    await page.context().setOffline(false)
    await page.reload()
    await expect(page.locator('[data-ws-area]')).toBeVisible()
    await expect(taskRowByTitle(page, 'Added while offline')).toBeVisible()

    const todos = await readStore<{ title: string; isCompleted: boolean }>(page, 'todos')
    expect(todos.find((t) => t.title === 'Existing offline task')?.isCompleted).toBe(true)
    expect(todos.some((t) => t.title === 'Added while offline')).toBe(true)
  })
})
