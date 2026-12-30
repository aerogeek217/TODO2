import { expect, test, type Locator, type Page } from '@playwright/test'
import { assignedNames, readStores, writeStores } from './fixtures/db'
import { menuRow } from './fixtures/maps-menu'
import { TASK_LIST_TAB, seedTaskList, wsListWidget } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * A person's / tag's menu on the Maps page (the task details and Quick Add
 * have it, as on the Tasks side): Edit… and Delete… open their dialog there,
 * over what the menu opened from, and leave nothing to open later in Tasks.
 * Show tasks and Review, whose views Maps doesn't have, are left out.
 * Stacking and focus need a real browser.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const TASK = 'Book the venue'

const part: MapNode = { id: 'p', parentId: null, order: 0, role: 'part', text: 'Suppliers', at: { x: 80, y: 80 } }
const item = (id: string, order: number, text: string, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId: 'p', order, role: 'item', text, ...extra })

/** A canvas map open on `/maps`: a box with one item that is a task (Alice Chen, #work) and one that isn't. */
async function openMap(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, {
    people: [{ name: 'Alice Chen', initials: 'AC' }, { name: 'Ben Ortiz', initials: 'BO' }],
    tags: ['work', 'home'],
    tasks: [{ title: TASK, people: ['Alice Chen'], tags: ['work'] }],
  })
  const { todos } = await readStores(page, ['todos'])
  const taskId = todos[0]?.id as number
  const map: MapDoc = {
    id: 1, name: 'Event', sortOrder: 1, view: 'canvas', links: [], createdAt: AT, modifiedAt: AT,
    nodes: [part, item('task', 0, TASK, { taskId }), item('plain', 1, 'Walk the hall')],
  }
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps: [map], mapKinds: [] } })
  await page.evaluate(() => { localStorage.setItem('todo2-maps-view-1', '{"x":0,"y":0,"zoom":1}') })
  // A fresh page: the app reads what was written.
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
}

const words = (page: Page, id: string) => page.locator(`[data-map-node="${id}"]`).locator('[data-map-words]')
const details = (page: Page) => page.getByRole('dialog', { name: 'Edit task' })
const picker = (page: Page) => page.locator('[data-anchored-picker]')
const popup = (page: Page) => page.locator('[data-nlp-popup]')

/** Whether the middle of `locator` is what the page shows on top there. */
async function isOnTop(locator: Locator): Promise<boolean> {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return !!top && el.contains(top)
  })
}

async function itemMenu(page: Page, target: Locator, entry: string): Promise<void> {
  await target.click({ button: 'right' })
  await (await menuRow(page, entry)).click()
}

/** Right-clicks `option` and picks `entry`: the menu offers Edit… and Delete… only. */
async function pickFromMenu(page: Page, option: Locator, name: string, entry: 'Edit…' | 'Delete…'): Promise<void> {
  await option.click({ button: 'right' })
  const menu = page.getByRole('menu', { name })
  await expect(menu.getByRole('menuitem')).toHaveText(['Edit…', 'Delete…'])
  await menu.getByRole('menuitem', { name: entry }).click()
}

/** Goes to Tasks without a reload (a request left behind would open there), and finds no dialog. */
async function expectNothingInTasks(page: Page): Promise<void> {
  await page.goto('/#/')
  await expect(wsListWidget(page, TASK_LIST_TAB).getByText(TASK)).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('the task details: Edit… opens the person over them; the new name shows in the open picker and nothing waits in Tasks', async ({ page }) => {
  await openMap(page)
  await words(page, 'task').dblclick()
  await details(page).getByRole('button', { name: 'Add person' }).click()
  await pickFromMenu(page, picker(page).getByRole('option', { name: 'Ben Ortiz' }), '@Ben Ortiz', 'Edit…')

  const editor = page.getByRole('dialog', { name: 'People', exact: true })
  const name = editor.getByPlaceholder('Name')
  await expect(name).toHaveValue('Ben Ortiz')
  await expect(name).toBeFocused()
  expect(await isOnTop(name)).toBe(true)
  await name.fill('Ben Alvarez')
  await name.press('Enter')
  await expect(editor).toHaveCount(0)
  await expect(picker(page).getByRole('option', { name: 'Ben Alvarez' })).toBeVisible()
  await expect(picker(page).getByRole('combobox')).toBeFocused()

  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(details(page)).toHaveCount(0)
  await expectNothingInTasks(page)
})

test('the task details: Delete… asks there; one Ctrl+Z on the map brings the person and the assignment back', async ({ page }) => {
  await openMap(page)
  await words(page, 'task').dblclick()
  await details(page).getByRole('button', { name: 'Add person' }).click()
  await pickFromMenu(page, picker(page).getByRole('option', { name: 'Alice Chen' }), '@Alice Chen', 'Delete…')

  const confirm = page.getByRole('dialog', { name: 'Delete person' })
  await expect(confirm).toContainText('Delete Alice Chen? Assigned to 1 task.')
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused()
  expect(await isOnTop(confirm)).toBe(true)
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(picker(page).getByRole('option', { name: 'Alice Chen' })).toHaveCount(0)
  await expect.poll(() => assignedNames(page, TASK)).toEqual([])

  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(details(page)).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect.poll(() => assignedNames(page, TASK)).toEqual(['Alice Chen'])
  await expectNothingInTasks(page)
})

test('Make a task’s Quick Add: Delete… asks over the bar; Cancel keeps the tag and the typed text', async ({ page }) => {
  await openMap(page)
  await itemMenu(page, words(page, 'plain'), 'Make a task')
  const input = page.getByRole('dialog', { name: 'Quick add task' }).locator('textarea')
  await input.press('End')
  await input.pressSequentially(' #ho')
  await pickFromMenu(page, popup(page).getByRole('option', { name: 'home' }), '#home', 'Delete…')

  const confirm = page.getByRole('dialog', { name: 'Delete tag' })
  await expect(confirm).toContainText('Delete home?')
  expect(await isOnTop(confirm)).toBe(true)
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('Walk the hall #ho')
  await expect(popup(page).getByRole('option', { name: 'home' })).toBeVisible()
})
