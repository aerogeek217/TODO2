import { expect, test, type Page } from '@playwright/test'
import { selectTaskRowByTitle, taskRowByTitle } from './fixtures/seed'
import { readStore } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'

/**
 * Undo and Redo pressed twice in a row, the second before the first is
 * saved: both count. The two presses go out in one step of the page, so
 * nothing can be written between them.
 */

test.use({ viewport: { width: 1280, height: 800 } })

/** Presses the keys twice, with nothing in between. */
async function pressTwice(page: Page, init: { key: string; shiftKey?: boolean }) {
  await page.evaluate((keys) => {
    for (let i = 0; i < 2; i++) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { ...keys, ctrlKey: true, bubbles: true, cancelable: true }))
    }
  }, init)
}

const storedTask = async (page: Page) => (await readStore<{ title: string; urgent?: boolean; important?: boolean }>(page, 'todos'))[0]

test('two quick Ctrl+Z take back two changes to a task; two quick Redos bring them back @smoke', async ({ page }) => {
  await seedTaskList(page, { tasks: [{ title: 'alpha' }] })
  const title = taskRowByTitle(page, 'alpha').locator('span[data-task-title="alpha"]')
  for (const marker of ['Urgent', 'Important']) {
    await title.click({ button: 'right' })
    await page.getByRole('menu').getByText(marker, { exact: true }).click()
  }
  await expect.poll(() => storedTask(page)).toMatchObject({ urgent: true, important: true })
  await selectTaskRowByTitle(page, 'alpha')

  await pressTwice(page, { key: 'z' })
  await expect.poll(async () => {
    const task = await storedTask(page)
    return [task?.urgent ?? false, task?.important ?? false]
  }).toEqual([false, false])

  await pressTwice(page, { key: 'y' })
  await expect.poll(() => storedTask(page)).toMatchObject({ urgent: true, important: true })
})
