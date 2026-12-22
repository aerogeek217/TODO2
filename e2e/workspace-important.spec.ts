import { expect, test, type Locator, type Page } from '@playwright/test'
import { dragRow, readListOrders, seedWorkspace, wsListWidget, wsRow } from './fixtures/workspace'
import { rowTitles } from './fixtures/seed'

/**
 * A task marked important (row menu, task editor) shows in a list of the
 * Important ones (manual order); reordering that list saves at once and
 * survives a reload; clearing the mark removes the task from it.
 */

function rowIn(page: Page, widget: Locator, title: string): Locator {
  return widget.locator('[data-row-key]', { has: page.locator(`span[data-task-title="${title}"]`) })
}

async function menuMarker(page: Page, row: Locator, marker: string): Promise<void> {
  await row.locator('[data-task-title]').click({ button: 'right' })
  await page.getByRole('menuitemcheckbox', { name: marker }).click()
}

test('marking tasks important fills the Important list, whose order persists', async ({ page }) => {
  await seedWorkspace(page, {
    listDefinitions: [
      { name: 'All' },
      { name: 'Important', predicate: { markers: [{ values: ['important'] }] } },
    ],
    tasks: [{ title: 'Alpha' }, { title: 'Bravo' }, { title: 'Charlie' }],
    layouts: [{
      name: 'Main',
      columns: [
        { id: 'c1', rows: [wsRow({ id: 'k1', tabs: [{ id: 'all', kind: 'lens', listDefIdx: 0 }] })] },
        { id: 'c2', rows: [wsRow({ id: 'k2', tabs: [{ id: 'important', kind: 'lens', listDefIdx: 1 }] })] },
      ],
    }],
  })
  const all = wsListWidget(page, 'all')
  const important = wsListWidget(page, 'important')
  await expect.poll(() => rowTitles(all)).toEqual(['Alpha', 'Bravo', 'Charlie'])
  await expect(important.locator('[data-row-key]')).toHaveCount(0)

  // Row menu.
  await menuMarker(page, rowIn(page, all, 'Bravo'), 'Important')
  await expect.poll(() => rowTitles(important)).toEqual(['Bravo'])
  await expect(rowIn(page, all, 'Bravo').getByRole('button', { name: 'Priority: Important' })).toBeVisible()
  await expect(rowIn(page, all, 'Alpha').getByRole('button', { name: 'No priority' })).toBeVisible()

  // Task editor toggle.
  await rowIn(page, all, 'Charlie').locator('[data-task-title]').dblclick()
  // (In the editor: the Important list's filter line reads `Important` in words too.)
  const toggle = page.getByRole('dialog', { name: 'Edit task' }).getByRole('button', { name: 'Important', exact: true })
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Done' }).click()
  await expect.poll(() => rowTitles(important)).toEqual(['Bravo', 'Charlie'])

  // Reorder the Important list: Charlie above Bravo.
  const bravoBox = await rowIn(page, important, 'Bravo').boundingBox()
  if (!bravoBox) throw new Error('no box')
  await dragRow(page, rowIn(page, important, 'Charlie'), bravoBox.y + 4)
  await expect.poll(() => rowTitles(important)).toEqual(['Charlie', 'Bravo'])
  await expect.poll(async () => (await readListOrders(page)).length).toBeGreaterThan(0)

  await page.reload()
  await expect.poll(() => rowTitles(important)).toEqual(['Charlie', 'Bravo'])

  // Cleared: leaves the Important list, keeps its place in All.
  await menuMarker(page, rowIn(page, important, 'Charlie'), 'Important')
  await expect.poll(() => rowTitles(important)).toEqual(['Bravo'])
  await expect.poll(() => rowTitles(all)).toEqual(['Alpha', 'Bravo', 'Charlie'])
})
