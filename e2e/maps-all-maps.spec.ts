import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'

/**
 * Many maps in a real browser: the tabs scroll and keep the open one in
 * view; All maps finds one by name with the keys; archiving takes a map off
 * the tabs, one undo step, and an archived map opens with a tab of its own.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const tab = (page: Page, name: string) => page.getByRole('tab', { name })
const allMaps = (page: Page) => page.getByRole('button', { name: 'All maps' })
const list = (page: Page) => page.getByRole('dialog', { name: 'All maps' })
const archived = async (page: Page) => ((await readStores(page, ['maps'])).maps ?? []).filter((m) => m.archived === true).map((m) => m.name)

async function openMaps(page: Page, count: number): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 800 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  const maps = Array.from({ length: count }, (_, i) => ({ id: i + 1, name: `Project number ${i + 1}`, sortOrder: i, view: 'canvas', nodes: [], links: [], createdAt: AT, modifiedAt: AT }))
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps, mapKinds: [] } })
  await page.evaluate(() => localStorage.setItem('todo2-maps-open-map', '1'))
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
}

test('fourteen maps: the top row keeps its tools, and a map found by name opens with its tab in view', async ({ page }) => {
  await openMaps(page, 14)
  await expect(page.getByRole('button', { name: /^Settings/ }).first()).toBeInViewport()
  await expect(allMaps(page)).toBeInViewport()
  await expect(tab(page, 'Project number 14')).not.toBeInViewport()
  await allMaps(page).click()
  await expect(list(page).getByRole('textbox', { name: 'Find a map' })).toBeFocused()
  await page.keyboard.type('number 1')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.type('4')
  await page.keyboard.press('Enter')
  await expect(list(page)).toBeHidden()
  await expect(tab(page, 'Project number 14')).toHaveAttribute('aria-selected', 'true')
  await expect(tab(page, 'Project number 14')).toBeInViewport({ ratio: 0.9 })
})

test('archiving: the tab goes and the next map opens; undo; the list restores one; an archived map opens as it is', async ({ page }) => {
  await openMaps(page, 3)
  await tab(page, 'Project number 1').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Archive map' }).click()
  await expect(tab(page, 'Project number 1')).toBeHidden()
  await expect(tab(page, 'Project number 2')).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => archived(page)).toEqual(['Project number 1'])

  await page.locator('[data-map-canvas]').focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(tab(page, 'Project number 1')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(tab(page, 'Project number 1')).toBeHidden()

  await allMaps(page).click()
  await list(page).getByRole('group', { name: 'Archived' }).getByText('Project number 1').click()
  await expect(tab(page, 'Project number 1')).toContainText('Archived')
  await expect(tab(page, 'Project number 1')).toHaveAttribute('aria-selected', 'true')
  await tab(page, 'Project number 3').click()
  await expect(tab(page, 'Project number 1')).toBeHidden()

  await allMaps(page).click()
  await list(page).getByRole('group', { name: 'Archived' }).getByText('Project number 1').hover()
  await list(page).getByRole('button', { name: 'Restore Project number 1' }).click()
  await expect(tab(page, 'Project number 1')).toBeVisible()
  await expect(list(page)).toBeVisible()
  await expect.poll(() => archived(page)).toEqual([])
})
