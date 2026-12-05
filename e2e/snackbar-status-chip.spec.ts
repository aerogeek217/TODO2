import { expect, test, type Page } from '@playwright/test'
import { seedWorkspace, type WorkspaceSeed, wsRow } from './fixtures/workspace'

/**
 * A completion's snackbar offers the task's status before Undo: the menu
 * opens above the chip, inside the window; a pick sets it, and Undo takes
 * back both. On a phone the buttons take a second line, all on the screen.
 */

const layouts: WorkspaceSeed['layouts'] = [
  { name: 'Main', columns: [{ id: 'c', rows: [wsRow({ id: 'k', tabs: [{ id: 'list', kind: 'lens', listDefIdx: 0 }] })] }] },
]
const SEED: WorkspaceSeed = {
  listDefinitions: [{ name: 'All' }],
  statuses: ['Assigned', 'Follow-up', 'Waiting'],
  tasks: [{ title: 'Reply to the internal transfer request about the Lisbon office move' }],
  layouts,
}

const snackbar = (page: Page) => page.locator('[data-snackbar-live]')
const chip = (page: Page) => snackbar(page).locator('[data-snackbar-status]')
const row = (page: Page) => page.locator('[data-list-widget="list"] [data-todo-id]').filter({ hasText: 'Lisbon' })

interface TodoStoreModule { useTodoStore: { getState(): { todos: { title: string; isCompleted: boolean; statusId?: number }[] } } }

async function stored(page: Page): Promise<{ done: boolean; status: boolean }> {
  return page.evaluate(async (url) => {
    const mod = (await import(/* @vite-ignore */ url)) as TodoStoreModule
    const t = mod.useTodoStore.getState().todos.find((x) => x.title.includes('Lisbon'))
    return { done: t?.isCompleted ?? false, status: t?.statusId != null }
  }, '/src/stores/todo-store.ts')
}

test('a completion’s snackbar sets the status, above the chip; Undo takes back both', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await seedWorkspace(page, SEED)
  await row(page).getByRole('checkbox', { name: 'Mark complete' }).click()
  await expect(chip(page)).toHaveText('Status')
  await chip(page).click()
  const menu = page.getByRole('menu', { name: 'Status' })
  await expect(menu).toBeVisible()
  const m = (await menu.boundingBox())!
  const c = (await chip(page).boundingBox())!
  expect(m.y + m.height).toBeLessThanOrEqual(c.y + 1)
  await menu.getByRole('menuitemradio', { name: 'Waiting' }).click()
  await expect(menu).toBeHidden()
  await expect(chip(page)).toHaveText('Waiting')
  await expect.poll(() => stored(page)).toEqual({ done: true, status: true })
  await snackbar(page).getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => stored(page)).toEqual({ done: false, status: false })
})

test('on a phone the snackbar’s buttons take a second line, on the screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await seedWorkspace(page, SEED)
  await page.locator('[data-todo-id]').filter({ hasText: 'Lisbon' }).getByRole('checkbox', { name: 'Toggle complete' }).click()
  await expect(chip(page)).toBeVisible()
  const box = (await snackbar(page).locator('> div').boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(375)
  const undo = (await snackbar(page).getByRole('button', { name: 'Undo', exact: true }).boundingBox())!
  const message = (await snackbar(page).getByText(/^Complete "Reply/).boundingBox())!
  expect(undo.y).toBeGreaterThan(message.y + message.height - 1)
  expect(undo.height).toBeGreaterThanOrEqual(44)
})
