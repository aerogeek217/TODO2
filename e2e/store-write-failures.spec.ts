import { expect, test, type Page } from '@playwright/test'
import { selectTaskRowByTitle, taskRowByTitle } from './fixtures/seed'
import { openSettings, seedTaskList } from './fixtures/workspace'
import { readStore } from './fixtures/db'

/**
 * Task writes that fail: the change is taken back, the snackbar says so once,
 * and nothing is left as an unhandled rejection. A restore and an import that
 * fail say so where they were asked for. An undo that fails stays on the
 * undo stack, so the next undo tries it again.
 *
 * A failed write is simulated in the page: while `window.__e2eFailTodoWrites`
 * is set, every write to the `todos` object store aborts its transaction, so
 * the app's own write fails for real.
 */

test.use({ viewport: { width: 1280, height: 800 } })


async function installTodoWriteFailureSwitch(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __e2eFailTodoWrites?: boolean }
    const failing = (store: IDBObjectStore) => store.name === 'todos' && w.__e2eFailTodoWrites === true
    for (const method of ['add', 'put', 'delete'] as const) {
      const original = IDBObjectStore.prototype[method] as (...args: unknown[]) => IDBRequest
      IDBObjectStore.prototype[method] = function (this: IDBObjectStore, ...args: unknown[]) {
        const req = original.apply(this, args)
        if (failing(this)) this.transaction.abort()
        return req
      } as never
    }
    for (const method of ['update', 'delete'] as const) {
      const original = IDBCursor.prototype[method] as (...args: unknown[]) => IDBRequest
      IDBCursor.prototype[method] = function (this: IDBCursor, ...args: unknown[]) {
        const req = original.apply(this, args)
        const store = this.source instanceof IDBIndex ? this.source.objectStore : this.source as IDBObjectStore
        if (failing(store)) store.transaction.abort()
        return req
      } as never
    }
  })
}

async function failTodoWrites(page: Page, on: boolean) {
  await page.evaluate((v) => { (window as unknown as { __e2eFailTodoWrites?: boolean }).__e2eFailTodoWrites = v }, on)
}

async function dbTitles(page: Page): Promise<string[]> {
  return (await readStore<{ title: string }>(page, 'todos')).map((t) => t.title).sort()
}

/** Errors the page didn't handle (an unhandled rejection shows up here too). */
function collectPageErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (e) => { errors.push(e.message) })
  return errors
}

test('a task edit that fails is taken back and the snackbar says so', async ({ page }) => {
  await installTodoWriteFailureSwitch(page)
  const errors = collectPageErrors(page)
  await seedTaskList(page, { tasks: [{ title: 'alpha' }, { title: 'beta' }] })

  await taskRowByTitle(page, 'alpha').locator('span[data-task-title="alpha"]').dblclick()
  const title = page.getByRole('textbox', { name: 'Task title' })
  await title.click()
  await title.press('End')
  await page.keyboard.type(' renamed')
  await expect(title).toHaveValue('alpha renamed')

  await failTodoWrites(page, true)
  // Leaving the field saves the title.
  await page.keyboard.press('Escape')
  await expect(title).not.toBeFocused()
  await expect(page.getByText('Couldn\'t save your change to "alpha".')).toBeVisible()
  await failTodoWrites(page, false)

  await page.keyboard.press('Escape')
  await expect(title).toBeHidden()
  await expect(taskRowByTitle(page, 'alpha')).toBeVisible()
  await expect(taskRowByTitle(page, 'alpha renamed')).toHaveCount(0)
  expect(await dbTitles(page)).toEqual(['alpha', 'beta'])
  expect(errors).toEqual([])
})

test('an undo that fails says so and stays undoable; the next undo brings the task back', async ({ page }) => {
  await installTodoWriteFailureSwitch(page)
  const errors = collectPageErrors(page)
  await seedTaskList(page, { tasks: [{ title: 'alpha' }, { title: 'beta' }] })

  await selectTaskRowByTitle(page, 'alpha')
  await expect(page.locator('[data-selected="true"]')).toHaveCount(1)
  await page.keyboard.press('Delete')
  await page.getByRole('dialog', { name: 'Delete task' }).getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(taskRowByTitle(page, 'alpha')).toHaveCount(0)
  const undoButton = page.getByRole('button', { name: 'Undo' })
  await expect(undoButton).toBeVisible()

  await failTodoWrites(page, true)
  await undoButton.click()
  await expect(page.getByText('Couldn\'t undo: Delete "alpha"')).toBeVisible()
  await expect(taskRowByTitle(page, 'alpha')).toHaveCount(0)
  expect(await dbTitles(page)).toEqual(['beta'])

  await failTodoWrites(page, false)
  await page.keyboard.press('Control+z')
  await expect(taskRowByTitle(page, 'alpha')).toBeVisible()
  expect(await dbTitles(page)).toEqual(['alpha', 'beta'])
  expect(errors).toEqual([])
})

test('a create that fails keeps Quick Add and the task editor open as typed; trying again creates the task', async ({ page }) => {
  await installTodoWriteFailureSwitch(page)
  const errors = collectPageErrors(page)
  await seedTaskList(page, { tasks: [{ title: 'alpha' }] })

  // Quick Add: the bar stays open with the text.
  await failTodoWrites(page, true)
  await page.keyboard.press('Control+Space')
  const bar = page.getByRole('dialog', { name: 'Quick add task' })
  const input = bar.getByPlaceholder('New task…')
  await input.fill('Call the plumber')
  await input.press('Enter')
  await expect(page.getByText('Couldn\'t add "Call the plumber".')).toBeVisible()
  await expect(bar).toBeVisible()
  await expect(input).toHaveValue('Call the plumber')

  // Details ⇥: the editor too stays open with every field as typed.
  await input.press('Tab')
  await expect(bar).toBeHidden()
  const title = page.getByPlaceholder('New task… (@person #tag !status /command)')
  await expect(title).toHaveValue('Call the plumber')
  const update = page.getByRole('textbox', { name: 'New status update', exact: true })
  await update.fill('Quote asked')
  await update.press('Enter')
  const updates = page.getByRole('list', { name: 'Status updates' })
  await expect(updates).toContainText('Quote asked')
  await page.getByRole('button', { name: 'Create task' }).click()
  await expect(page.getByText('Couldn\'t add "Call the plumber".')).toBeVisible()
  await expect(title).toHaveValue('Call the plumber')
  await expect(updates).toContainText('Quote asked')
  expect(await dbTitles(page)).toEqual(['alpha'])

  await failTodoWrites(page, false)
  await page.getByRole('button', { name: 'Create task' }).click()
  await expect(title).toBeHidden()
  await expect(taskRowByTitle(page, 'Call the plumber')).toBeVisible()
  expect(await dbTitles(page)).toEqual(['Call the plumber', 'alpha'])
  expect(errors).toEqual([])
})

test('ticking off, a priority, a status, a copy and a delete that can’t be saved each say so once @smoke', async ({ page }) => {
  await installTodoWriteFailureSwitch(page)
  const errors = collectPageErrors(page)
  await seedTaskList(page, { statuses: ['Waiting'], tasks: [{ title: 'alpha', status: 'Waiting' }, { title: 'beta', status: 'Waiting' }] })
  const row = taskRowByTitle(page, 'alpha')
  const bar = page.locator('[data-snackbar-live]')
  /** The one message; then out of the way of the next. */
  const says = async (text: string) => {
    await expect(bar).toHaveText(text)
    await bar.getByRole('button', { name: 'Dismiss' }).click()
    await expect(bar).toHaveText('')
  }
  await failTodoWrites(page, true)

  await row.getByRole('checkbox', { name: 'Mark complete' }).click()
  await says('Couldn\'t save your change to "alpha".')
  await expect(row.getByRole('checkbox', { name: 'Mark complete' })).toBeVisible()

  await row.locator('span[data-task-title="alpha"]').click({ button: 'right' })
  await page.getByRole('menu').getByText('Important', { exact: true }).click()
  await says('Couldn\'t save your change to "alpha".')

  await row.getByRole('button', { name: 'Status: Waiting' }).click()
  await page.getByRole('menu', { name: 'Status' }).getByRole('menuitemradio', { name: 'No Status' }).click()
  await says('Couldn\'t save your change to "alpha".')
  await expect(row.getByRole('button', { name: 'Status: Waiting' })).toBeVisible()

  await row.locator('span[data-task-title="alpha"]').dblclick()
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Duplicate' }).click()
  await says('Couldn\'t duplicate "alpha".')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('textbox', { name: 'Task title' })).toBeHidden()

  await selectTaskRowByTitle(page, 'alpha')
  await page.keyboard.press('Delete')
  await page.getByRole('dialog', { name: 'Delete task' }).getByRole('button', { name: 'Delete', exact: true }).click()
  await says('Couldn\'t delete "alpha".')
  await expect(row).toBeVisible()

  // Both tasks at once: one message.
  await selectTaskRowByTitle(page, 'alpha')
  await taskRowByTitle(page, 'beta').locator('span[data-task-title="beta"]').click({ position: { x: 6, y: 8 }, modifiers: ['Control'] })
  await expect(page.locator('[data-selected="true"]')).toHaveCount(2)
  await page.keyboard.press('Delete')
  await page.getByRole('dialog', { name: 'Delete tasks' }).getByRole('button', { name: 'Delete', exact: true }).click()
  await says('Couldn\'t delete 2 tasks.')

  expect(await dbTitles(page)).toEqual(['alpha', 'beta'])
  expect(errors).toEqual([])
})

test('a restore and an import that can’t be saved say so, and nothing changed', async ({ page }) => {
  await installTodoWriteFailureSwitch(page)
  // No open picker: the file goes through the page's own file field.
  await page.addInitScript(() => { Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true }) })
  const errors = collectPageErrors(page)
  await seedTaskList(page, { tasks: [{ title: 'alpha' }] })
  let settings = await openSettings(page, 'Backups')
  await settings.getByRole('button', { name: 'Create Backup Now' }).click()
  await expect(settings.getByText('Backup created!')).toBeVisible()
  const backup = (await readStore<{ trigger: string; data: string }>(page, 'backups')).find((b) => b.trigger === 'manual')
  const file = { name: 'tasks.json', mimeType: 'application/json', buffer: Buffer.from(backup!.data.replaceAll('alpha', 'from the file')) }

  await failTodoWrites(page, true)
  const manual = settings.locator('[data-trigger="manual"]')
  await manual.getByRole('button', { name: 'Restore' }).click()
  await manual.getByRole('button', { name: 'Confirm' }).click()
  await expect(settings.getByRole('alert')).toHaveText('Restore failed: the backup couldn’t be put back, so nothing changed. Browser storage may be full.')
  expect(await dbTitles(page)).toEqual(['alpha'])

  settings = await openSettings(page, 'Import / Export')
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    settings.getByRole('button', { name: 'Import JSON' }).click(),
  ])
  await chooser.setFiles(file)
  await page.getByRole('button', { name: 'Replace & Import' }).click()
  await expect(settings.getByText('Import failed — your data couldn’t be saved, so nothing changed. Browser storage may be full.')).toBeVisible()
  expect(await dbTitles(page)).toEqual(['alpha'])
  expect(errors).toEqual([])
})
