import { expect, test, type Locator, type Page } from '@playwright/test'
import { box, type Box, type Point } from './fixtures/geometry'
import { openCellMenu, seedWorkspace, wsCell, wsRow, type WorkspaceSeed } from './fixtures/workspace'

/**
 * A submenu's aim (`hooks/use-submenu-aim`): the pointer on its way from an
 * item to the item's submenu may cross the menu's other rows — Add tab ›
 * diagonally to List, the submenu's first widget — and the submenu stays
 * open; moving down the menu instead switches as before.
 *
 * JSDOM is unauthoritative here: the submenu is placed from
 * `getBoundingClientRect` (clamped into the window, so its first item may sit
 * above or below Add tab), and the hover is a real pointer's path.
 */

/** A cell showing a tab strip (Add tab ›) on the left, so its menu's submenus open to the right. */
const seed: WorkspaceSeed = {
  listDefinitions: [{ name: 'Errands' }],
  layouts: [{
    name: 'Main',
    columns: [
      { id: 'left', rows: [wsRow({ id: 'cell', tabs: [{ id: 'listTab', kind: 'lens', listDefIdx: 0 }, { id: 'notesTab', kind: 'notes' }] })] },
      { id: 'right', rows: [wsRow({ id: 'other', tabs: [{ id: 'calTab', kind: 'calendar' }] })] },
    ],
  }],
}

const cellMenu = (page: Page) => page.getByRole('menu', { name: 'Cell options' })
const addTabMenu = (page: Page) => page.getByRole('menu', { name: 'Add tab' })

const centre = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

/** Opens the cell's menu and Add tab › with the pointer, resting at `from` (a share of the item's width). */
async function openAddTab(page: Page, from = 0.3): Promise<{ item: Locator; start: Point }> {
  await openCellMenu(page, 'cell')
  const item = cellMenu(page).getByRole('menuitem', { name: 'Add tab' })
  const b = await box(item)
  const start = { x: b.x + b.width * from, y: b.y + b.height / 2 }
  await page.mouse.move(start.x, start.y)
  await expect(addTabMenu(page)).toBeVisible()
  return { item, start }
}

/** The menu's other items a straight line from `a` to `b` passes over. */
async function itemsCrossed(page: Page, a: Point, b: Point, skip: string): Promise<string[]> {
  const items = cellMenu(page).getByRole('menuitem')
  const crossed: string[] = []
  for (let i = 0; i < await items.count(); i++) {
    const item = items.nth(i)
    const label = await item.getAttribute('data-menu-label')
    if (label === skip || label == null) continue
    const r = await box(item)
    for (let t = 0; t <= 1; t += 0.02) {
      const x = a.x + (b.x - a.x) * t
      const y = a.y + (b.y - a.y) * t
      if (x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height) {
        crossed.push(label)
        break
      }
    }
  }
  return crossed
}

test('Add tab › diagonally to List across other rows: the submenu stays open and List adds the tab', async ({ page }) => {
  await seedWorkspace(page, seed)
  const { start } = await openAddTab(page)
  const list = addTabMenu(page).getByRole('menuitem', { name: 'List', exact: true })
  const end = centre(await box(list))
  // The straight way there crosses other rows of the menu.
  expect(await itemsCrossed(page, start, end, 'Add tab')).not.toEqual([])

  await page.mouse.move(end.x, end.y, { steps: 24 })
  await expect(addTabMenu(page)).toBeVisible()
  await expect(cellMenu(page).getByRole('menuitem', { name: 'Add tab' })).toHaveAttribute('aria-expanded', 'true')
  await page.mouse.down()
  await page.mouse.up()
  await expect(cellMenu(page)).toHaveCount(0)
  await expect(wsCell(page, 'cell').getByRole('tab', { name: 'New list' })).toHaveAttribute('aria-selected', 'true')
})

test('from Add tab › down the menu to Remove tab: the submenu closes', async ({ page }) => {
  await seedWorkspace(page, seed)
  const { start } = await openAddTab(page)
  const remove = cellMenu(page).getByRole('menuitem', { name: 'Remove tab' })
  const r = await box(remove)
  await page.mouse.move(start.x, r.y + r.height / 2, { steps: 6 })
  await expect(addTabMenu(page)).toHaveCount(0)
  await expect(cellMenu(page).getByRole('menuitem', { name: 'Add tab' })).toHaveAttribute('aria-expanded', 'false')
})
