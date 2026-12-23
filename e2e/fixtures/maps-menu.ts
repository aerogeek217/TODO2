import { expect, type Locator, type Page } from '@playwright/test'

/** Entry `name` of the open Maps menu, brought up from under More when the menu is a long one. */
export async function menuRow(page: Page, name: string): Promise<Locator> {
  await expect(page.getByRole('menu').first()).toBeVisible()
  const row = page.locator(`[role="menu"] [data-menu-label="${name}"]`)
  if (await row.count() === 0) await page.getByRole('menuitem', { name: 'More', exact: true }).click()
  await expect(row).toBeVisible()
  return row
}
