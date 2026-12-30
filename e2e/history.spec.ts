import { expect, test, type Page } from '@playwright/test'
import { seedWorkspace, type WorkspaceSeed, wsRow } from './fixtures/workspace'

/**
 * History in the top bar: a due date changed and a task completed are its
 * two newest rows; Undo on the older one puts the due date back, and the row
 * leaves the list.
 */

const SEED: WorkspaceSeed = {
  listDefinitions: [{ name: 'All' }],
  tasks: [{ title: 'Approve training budget requests' }, { title: 'Reply to the internal transfer request' }],
  layouts: [{ name: 'Main', columns: [{ id: 'c', rows: [wsRow({ id: 'k', tabs: [{ id: 'list', kind: 'lens', listDefIdx: 0 }] })] }] }],
}

interface TodoStoreModule {
  useTodoStore: { getState(): { todos: { id: number; title: string; dueDate?: Date }[]; bulkSetDeadline(ids: number[], date: Date | null): Promise<void> } }
}

/** Sets the budget task's due date to Dec 9 through the task store (the bulk bar's writer). */
async function setDue(page: Page): Promise<void> {
  await page.evaluate(async (url) => {
    const { useTodoStore } = (await import(/* @vite-ignore */ url)) as TodoStoreModule
    const t = useTodoStore.getState().todos.find((x) => x.title.startsWith('Approve'))
    if (t) await useTodoStore.getState().bulkSetDeadline([t.id], new Date(2026, 11, 9))
  }, '/src/stores/todo-store.ts')
}

async function hasDue(page: Page): Promise<boolean> {
  return page.evaluate(async (url) => {
    const { useTodoStore } = (await import(/* @vite-ignore */ url)) as TodoStoreModule
    return useTodoStore.getState().todos.find((x) => x.title.startsWith('Approve'))?.dueDate != null
  }, '/src/stores/todo-store.ts')
}

test('History lists a due date and a completion; Undo on the older row puts the due date back', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await seedWorkspace(page, SEED)
  await setDue(page)
  await expect.poll(() => hasDue(page)).toBe(true)
  await page.locator('[data-list-widget="list"] [data-todo-id]').filter({ hasText: 'internal transfer' })
    .getByRole('checkbox', { name: 'Mark complete' }).click()

  const button = page.getByRole('button', { name: 'History' })
  await button.click()
  const history = page.getByRole('dialog', { name: 'History' })
  await expect(history).toBeVisible()
  const rows = history.locator('[data-history-row]')
  await expect(rows.nth(0)).toContainText('Completed “Reply to the internal transfer request”')
  await expect(rows.nth(1)).toContainText('Due none → 12/09 · Approve training budget requests')

  // Hangs from the button: under the top bar, right edges aligned.
  const b = (await button.boundingBox())!
  const h = (await history.boundingBox())!
  expect(Math.abs(h.x + h.width - (b.x + b.width))).toBeLessThanOrEqual(1)
  expect(h.y).toBeGreaterThan(b.y + b.height)

  await rows.nth(1).hover()
  await rows.nth(1).getByRole('button', { name: /^Undo:/ }).click()
  await expect.poll(() => hasDue(page)).toBe(false)
  // The undone change leaves the list, and nothing is added for the change back.
  await expect(history.getByText('Due none → 12/09')).toHaveCount(0)
  await expect(rows.nth(0)).toContainText('Completed “Reply to the internal transfer request”')
  await expect(history).toBeVisible()
})

const undoBar = (page: Page) => page.locator('[data-snackbar-live] > div')
const newNotice = (page: Page) => page.locator('[data-no-flight]')
const transferRow = (page: Page) => page.locator('[data-list-widget="list"] [data-todo-id]').filter({ hasText: 'internal transfer' })

test('the undo bar opens under the History button, its right edge on the button’s; the status menu opens below the chip', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await seedWorkspace(page, { ...SEED, statuses: ['Waiting'] })
  await transferRow(page).getByRole('checkbox', { name: 'Mark complete' }).click()
  await expect(undoBar(page)).toBeVisible()
  const button = page.getByRole('button', { name: 'History' })
  await expect(button).toHaveClass(/gearOpen/)
  const b = (await button.boundingBox())!
  const bar = (await page.locator('header').first().boundingBox())!
  await expect.poll(async () => {
    const s = (await undoBar(page).boundingBox())!
    return [Math.round(s.x + s.width - (b.x + b.width)), Math.round(s.y - (bar.y + bar.height))]
  }).toEqual([0, 6])
  const chip = page.locator('[data-snackbar-status]')
  await chip.click()
  const menu = page.getByRole('menu', { name: 'Status' })
  await expect(menu).toBeVisible()
  const c = (await chip.boundingBox())!
  expect((await menu.boundingBox())!.y).toBeGreaterThanOrEqual(c.y + c.height - 1)
})

test('both at once: the New notice on top, the undo bar under it, both under the button', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  // Under reduced motion a new task shows its notice rather than flying to its row.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await seedWorkspace(page, SEED)
  await page.getByRole('button', { name: 'New task' }).click()
  const dialog = page.getByRole('dialog', { name: 'Quick add task' })
  await dialog.getByPlaceholder('New task…').fill('Book a room for the team offsite')
  await page.keyboard.press('Enter')
  await expect(newNotice(page)).toBeVisible()
  await transferRow(page).getByRole('checkbox', { name: 'Mark complete' }).click()
  await expect(undoBar(page)).toBeVisible()
  // Once the undo bar has slid to its place.
  await expect(async () => {
    const b = (await page.getByRole('button', { name: 'History' }).boundingBox())!
    const n = (await newNotice(page).boundingBox())!
    const s = (await undoBar(page).boundingBox())!
    expect(n.y).toBeGreaterThan(b.y + b.height)
    expect(s.y).toBeGreaterThanOrEqual(n.y + n.height)
    expect(Math.round(n.x + n.width)).toBe(Math.round(b.x + b.width))
    expect(Math.round(s.x + s.width)).toBe(Math.round(b.x + b.width))
  }).toPass({ timeout: 5000 })
})

test('while History is open the undo bar opens under it, and a press on the bar leaves History open', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await seedWorkspace(page, SEED)
  await setDue(page)
  await page.getByRole('button', { name: 'History' }).click()
  const history = page.getByRole('dialog', { name: 'History' })
  const row = history.locator('[data-history-row]').first()
  await expect(row).toContainText('Due none → 12/09')
  await row.getByRole('button', { name: /^Undo:/ }).click()
  await expect(undoBar(page)).toBeVisible()
  await expect.poll(async () => {
    const h = (await history.boundingBox())!
    const s = (await undoBar(page).boundingBox())!
    return Math.round(s.y - (h.y + h.height))
  }).toBe(6)
  await undoBar(page).getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => hasDue(page)).toBe(true)
  await expect(history).toBeVisible()
})
