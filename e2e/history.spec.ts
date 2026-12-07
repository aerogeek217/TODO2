import { expect, test, type Page } from '@playwright/test'
import { seedWorkspace, type WorkspaceSeed, wsRow } from './fixtures/workspace'

/**
 * History in the top bar: a due date changed and a task completed are its
 * two newest rows; Undo on the older one puts the due date back, as a change
 * of its own that History lists as a new row.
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
  await expect(rows.nth(0)).toContainText('Due 12/09 → none · Approve training budget requests')
  await expect(history).toBeVisible()
})
