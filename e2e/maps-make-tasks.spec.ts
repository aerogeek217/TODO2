import { expect, test, type Page } from '@playwright/test'
import { menuRow } from './fixtures/maps-menu'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Make tasks… in a real browser: items selected across a box and Unsorted,
 * and notes selected on the canvas, listed in the preview; one renamed, one
 * changed in the task editor, one left out; the rest made tasks as one undo
 * step; the selection and the focus back however the preview closes.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })

const FAIR = (held: number): MapNode[] => [
  { id: 'Stalls', parentId: null, order: 0, role: 'part', text: 'Stalls', at: { x: 80, y: 80 } },
  item('Lemonade', 'Stalls', 0, { notes: 'Two tables', start: '2027-01-04' }),
  item('Cakes', 'Stalls', 1),
  item('Plants', 'Stalls', 2),
  item('Tents', 'Stalls', 3, { taskId: held, text: 'Order the tents' }),
  item('Signs', null, 1, { at: { x: 80, y: 420 } }),
  item('Banner', null, 2, { at: { x: 420, y: 420 } }),
  item('Raffle', null, 3),
]

async function openFair(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Order the tents' }] })
  const { todos } = await readStores(page, ['todos'])
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Spring fair', sortOrder: 0, view: 'canvas', nodes: FAIR(todos[0]?.id as number), links: [], createdAt: AT, modifiedAt: AT }], mapKinds: [] },
  })
  await page.evaluate(() => { localStorage.setItem('todo2-maps-view-1', JSON.stringify({ x: 0, y: 0, zoom: 1 })) })
  await page.goto('/#/maps')
  await page.locator('[data-map-canvas]').waitFor()
}

const words = (page: Page, id: string) => page.locator(`[data-map-words="${id}"]`).first()
const row = (page: Page, id: string) => page.locator(`[data-canvas-item="${id}"], [data-canvas-unsorted-row="${id}"]`).first()
const preview = (page: Page) => page.getByRole('dialog', { name: 'Make tasks' })
const drafts = (page: Page) => preview(page).locator('[data-draft-row]')
const draft = (page: Page, title: string) => preview(page).locator('[data-draft-row]', { has: page.locator(`[data-task-title="${title}"]`) })
const picked = (page: Page) => page.locator('[data-map-canvas] [data-item-selected]')

async function stored(page: Page): Promise<{ tasks: string[]; items: Record<string, string> }> {
  const { maps, todos } = await readStores(page, ['maps', 'todos'])
  const title = new Map(todos.map((t) => [t.id as number, t.title as string]))
  const nodes = (maps[0] as unknown as MapDoc).nodes
  return {
    tasks: [...title.values()].sort(),
    items: Object.fromEntries(nodes.flatMap((n) => (n.taskId === undefined ? [] : [[n.id, title.get(n.taskId) ?? 'gone']]))),
  }
}

/** Selects the box's four items and Unsorted's, the last one clicked holding the caret. */
async function selectItems(page: Page): Promise<void> {
  await words(page, 'Lemonade').click()
  for (const id of ['Cakes', 'Plants', 'Tents', 'Raffle']) await row(page, id).click({ modifiers: ['Control'] })
  await expect(picked(page)).toHaveCount(5)
}

test('several items: the preview lists them, each changed or left out, and the button makes the rest tasks in one undo step', async ({ page }) => {
  await openFair(page)
  await selectItems(page)
  await page.keyboard.press('Shift+F10')
  await (await menuRow(page, 'Make tasks…')).click()

  // The task among them is not listed again, and it says so.
  await expect(drafts(page)).toHaveCount(4)
  await expect(preview(page)).toContainText('1 is already a task')
  await expect(draft(page, 'Lemonade')).toContainText('Planned')
  await expect(draft(page, 'Lemonade')).toBeFocused()

  // Renamed in place.
  await draft(page, 'Cakes').locator('[data-task-title]').click()
  await page.getByRole('textbox', { name: 'Task title' }).fill('Bake the cakes')
  await page.keyboard.press('Enter')
  await expect(draft(page, 'Bake the cakes')).toBeVisible()

  // Changed in the task editor: its keys and its Save are its own.
  await draft(page, 'Lemonade').locator('[data-task-title]').dblclick()
  const editor = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: /Save draft/ }) })
  await expect(editor).toBeVisible()
  await editor.getByPlaceholder(/^New task…/).fill('Buy lemons')
  await editor.getByRole('button', { name: /Save draft/ }).click()
  await expect(editor).toBeHidden()
  await expect(draft(page, 'Buy lemons')).toBeFocused()

  // Left out.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(draft(page, 'Plants')).toBeFocused()
  await page.keyboard.press('Delete')
  await expect(drafts(page)).toHaveCount(3)
  await expect(preview(page)).toContainText('1 left out')

  await preview(page).getByRole('button', { name: 'Create 3 tasks' }).click()
  await expect(preview(page)).toBeHidden()
  await expect.poll(() => stored(page)).toEqual({
    tasks: ['Bake the cakes', 'Buy lemons', 'Order the tents', 'Raffle'],
    items: { Lemonade: 'Buy lemons', Cakes: 'Bake the cakes', Tents: 'Order the tents', Raffle: 'Raffle' },
  })
  // Each shows its task, square first; the selection is still there.
  await expect(row(page, 'Cakes').locator('[data-map-task-square]')).toBeVisible()
  await expect(words(page, 'Cakes')).toContainText('Bake the cakes')
  await expect(picked(page)).toHaveCount(5)

  await page.locator('[data-snackbar-live]').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => stored(page)).toEqual({ tasks: ['Order the tents'], items: { Tents: 'Order the tents' } })
  await expect(words(page, 'Lemonade')).toContainText('Lemonade')
})

test('notes selected on the canvas, from the bar’s More…; closing over changes asks, and Cancel leaves the map and the selection', async ({ page }) => {
  await openFair(page)
  const frame = (id: string) => page.locator(`[data-map-node="${id}"]`).first()
  await frame('Signs').click()
  await frame('Banner').click({ modifiers: ['Shift'] })
  const bar = page.getByRole('toolbar', { name: 'Selection' })
  await bar.getByRole('button', { name: 'More…' }).click()
  await (await menuRow(page, 'Make tasks…')).click()
  await expect(drafts(page)).toHaveCount(2)

  await draft(page, 'Signs').getByRole('button', { name: 'Leave out "Signs"' }).click()
  await page.keyboard.press('Escape')
  const question = page.getByRole('dialog', { name: 'Keep your changes to these tasks?' })
  await question.getByRole('button', { name: 'Keep editing' }).click()
  await expect(drafts(page)).toHaveCount(1)
  await preview(page).getByRole('button', { name: /Cancel/ }).click()
  await expect(preview(page)).toBeHidden()
  await expect(bar).toBeVisible()
  expect(await stored(page)).toEqual({ tasks: ['Order the tents'], items: { Tents: 'Order the tents' } })

  // The page has the focus again: its keys work on the selection.
  await page.keyboard.press('Delete')
  await expect(frame('Signs')).toHaveCount(0)
})
