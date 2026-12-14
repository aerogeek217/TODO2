import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import { taskRowByTitle } from './fixtures/seed'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * A map's rows as a task row, in a real browser with trusted mouse: pointed
 * at, every kind of item row (in a box, a table row, a timeline row, an
 * Unsorted line, an Outline line) takes a task row's hover fill and corners,
 * read from a task row in the same run. A task item behaves as a plain item
 * on a click (in a box, a table row, Unsorted and the Outline: the caret in
 * its words; a note: selected; a timeline row: revealed) and opens the task
 * details on a double-click on its words or its row, as a task row's
 * double-click does; a double-click on its square opens nothing.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const TASKS = [
  { title: 'Book the stage' },
  { title: 'Paint the signs' },
  { title: 'Order the tents', doInDays: 2, dueInDays: 6 },
  { title: 'Rent chairs' },
]

function nodes(t: Record<string, number>): MapNode[] {
  return [
    { id: 'P', parentId: null, order: 0, role: 'part', text: 'Spring fair', at: { x: 60, y: 60 } },
    { id: 'plain', parentId: 'P', order: 0, role: 'item', text: 'Hang the banners' },
    { id: 'stage', parentId: 'P', order: 1, role: 'item', text: 'Book the stage', taskId: t['Book the stage'] },
    { id: 'N', parentId: null, order: 1, role: 'item', text: 'Paint the signs', taskId: t['Paint the signs'], at: { x: 520, y: 60 } },
    { id: 'G', parentId: null, order: 2, role: 'part', text: 'Supplies', at: { x: 60, y: 300 }, form: 'grid' },
    { id: 'tents', parentId: 'G', order: 0, role: 'item', text: 'Order the tents', taskId: t['Order the tents'] },
    { id: 'T', parentId: null, order: 3, role: 'timeline', text: 'Fair timeline', at: { x: 60, y: 520 } },
    { id: 'U', parentId: null, order: 4, role: 'item', text: 'Rent chairs', taskId: t['Rent chairs'] },
  ]
}

async function seed(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await seedTaskList(page, { tasks: TASKS })
}

async function openMap(page: Page, view: 'canvas' | 'outline' = 'canvas'): Promise<void> {
  const { todos } = await readStores(page, ['todos'])
  const ids = Object.fromEntries(todos.map((x) => [x.title as string, x.id as number]))
  const map: MapDoc & { id: number } = { id: 1, name: 'Spring fair', sortOrder: 0, view, nodes: nodes(ids), links: [], createdAt: AT, modifiedAt: AT }
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps: [map] } })
  await page.evaluate(() => {
    localStorage.setItem('todo2-maps-view-1', '{"x":0,"y":0,"zoom":1}')
    localStorage.removeItem('todo2-maps-open-map')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator(view === 'outline' ? '[data-map-outline]' : '[data-map-canvas]').waitFor()
}

const popup = (page: Page) => page.getByRole('dialog', { name: 'Edit task' })

/** The hover look of `el` once pointed at: its fill and its corner. */
async function hoverLook(page: Page, el: Locator): Promise<{ background: string; radius: string }> {
  await page.mouse.move(5, 995)
  await el.hover()
  await expect.poll(() => el.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
  return el.evaluate((e) => ({ background: getComputedStyle(e).backgroundColor, radius: getComputedStyle(e).borderTopLeftRadius }))
}

test('every row of a map is pointed at with a task row’s hover fill and corners', async ({ page }) => {
  await seed(page)
  const row = taskRowByTitle(page, 'Book the stage').locator('[data-todo-id]').first()
  await row.hover()
  // The fill fades in (0.1s): wait for it to settle.
  await expect.poll(() => row.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
  await page.waitForTimeout(150)
  const taskRow = await row.evaluate((e) => ({ background: getComputedStyle(e).backgroundColor, radius: getComputedStyle(e).borderTopLeftRadius }))

  await openMap(page)
  expect(await hoverLook(page, page.locator('[data-canvas-item="plain"]'))).toEqual(taskRow)
  expect(await hoverLook(page, page.locator('[data-canvas-item="stage"]'))).toEqual(taskRow)
  expect(await hoverLook(page, page.locator('[data-timeline-row="tents"]'))).toEqual(taskRow)
  expect(await hoverLook(page, page.locator('[data-canvas-unsorted-row="U"]'))).toEqual(taskRow)
  // A table row lights its cells, the first with the row's corner.
  const gridRow = page.locator('[data-grid-row="tents"]')
  await page.mouse.move(5, 995)
  await gridRow.hover()
  const cell = gridRow.locator('td').first()
  await expect.poll(() => cell.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(taskRow.background)
  expect(await cell.evaluate((e) => getComputedStyle(e).borderTopLeftRadius)).toBe(taskRow.radius)

  await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Outline' }).click()
  expect(await hoverLook(page, page.locator('[data-outline-row="plain"]'))).toEqual(taskRow)
})

test.describe('a task item: a click as a plain item’s, a double-click opens the task', () => {
  test('a task row’s double-click opens the task details (the look to match)', async ({ page }) => {
    await seed(page)
    await taskRowByTitle(page, 'Book the stage').locator('span[data-task-title="Book the stage"]').dblclick()
    await expect(popup(page)).toBeVisible()
    await expect(popup(page).getByRole('textbox', { name: 'Task title' })).toHaveValue('Book the stage')
  })

  test('canvas: in a box the caret, in a table row the caret, a note selected; a double-click opens the task', async ({ page }) => {
    await seed(page)
    await openMap(page)
    // An item in a box.
    const stage = page.locator('[data-canvas-item="stage"] [data-map-words]').first()
    await stage.click()
    await expect(page.locator('textarea[data-canvas-field="stage"]')).toBeFocused()
    await expect(popup(page)).toHaveCount(0)
    await page.locator('textarea[data-canvas-field="stage"]').dblclick()
    await expect(popup(page)).toBeVisible()
    await expect(popup(page).getByRole('textbox', { name: 'Task title' })).toHaveValue('Book the stage')
    await page.keyboard.press('Escape')
    await expect(popup(page)).toHaveCount(0)

    // Its row past the words opens it too.
    const line = await page.locator('[data-canvas-item="stage"]').boundingBox()
    if (!line) throw new Error('not drawn')
    await page.mouse.dblclick(line.x + line.width - 30, line.y + line.height / 2)
    await expect(popup(page)).toBeVisible()
    await page.keyboard.press('Escape')

    // Its square: a double-click checks it off and back, and opens nothing.
    const square = page.locator('[data-canvas-item="stage"] [data-map-task-square] input')
    await square.dblclick()
    await expect(popup(page)).toHaveCount(0)

    // A table row's Item cell.
    const tents = page.locator('[data-grid-row="tents"] [data-map-words]').first()
    await tents.click()
    await expect(page.locator('textarea[data-canvas-field="tents"]')).toBeFocused()
    await expect(popup(page)).toHaveCount(0)
    await page.locator('textarea[data-canvas-field="tents"]').dblclick()
    await expect(popup(page)).toBeVisible()
    await expect(popup(page).getByRole('textbox', { name: 'Task title' })).toHaveValue('Order the tents')
    await page.keyboard.press('Escape')

    // A note: selected by a click, opened by a double-click.
    const note = page.locator('[data-canvas-note="N"] [data-map-words]').first()
    await page.mouse.click(5, 995)
    await note.click()
    await expect(page.locator('[data-canvas-note="N"]')).toHaveAttribute('data-selected', '')
    await expect(popup(page)).toHaveCount(0)
    await note.dblclick()
    await expect(popup(page)).toBeVisible()
    await expect(popup(page).getByRole('textbox', { name: 'Task title' })).toHaveValue('Paint the signs')
    await page.keyboard.press('Escape')
    await expect(popup(page)).toHaveCount(0)

    // A note not selected yet: the double-click selects it and opens the task, with no caret in its words.
    await page.mouse.click(900, 900)
    await expect(page.locator('[data-canvas-note="N"]')).not.toHaveAttribute('data-selected', '')
    await note.dblclick()
    await expect(popup(page)).toBeVisible()
    await expect(popup(page).getByRole('textbox', { name: 'Task title' })).toHaveValue('Paint the signs')
    await page.keyboard.press('Escape')
    await expect(popup(page)).toHaveCount(0)
    await expect(page.locator('textarea[data-canvas-field="N"]')).toHaveCount(0)

    // An Unsorted line.
    await page.locator('[data-canvas-unsorted-row="U"] [data-map-words]').first().click()
    await expect(page.locator('textarea[data-canvas-field="U"]')).toBeFocused()
    await page.locator('textarea[data-canvas-field="U"]').dblclick()
    await expect(popup(page)).toBeVisible()
    await expect(popup(page).getByRole('textbox', { name: 'Task title' })).toHaveValue('Rent chairs')
  })

  test('a timeline row: a click reveals its item, a double-click opens the task', async ({ page }) => {
    await seed(page)
    await openMap(page)
    const words = page.locator('[data-timeline-row="tents"]').getByRole('button', { name: 'Order the tents' })
    await words.click()
    await expect(page.locator('[data-canvas-item="tents"]')).toHaveClass(/marked/)
    await expect(popup(page)).toHaveCount(0)
    await page.locator('[data-timeline-row="tents"]').getByRole('button', { name: 'Order the tents' }).dblclick()
    await expect(popup(page)).toBeVisible()
    await expect(popup(page).getByRole('textbox', { name: 'Task title' })).toHaveValue('Order the tents')
  })

  test('the Outline: a click puts the caret in the words, a double-click opens the task; the menu and bar say Open', async ({ page }) => {
    await seed(page)
    await openMap(page, 'outline')
    const field = page.locator('[data-outline-field="stage"]')
    await field.click()
    await expect(field).toBeFocused()
    await expect(popup(page)).toHaveCount(0)
    await field.dblclick()
    await expect(popup(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(popup(page)).toHaveCount(0)
    // The line's menu opens it as the task menu names it.
    await page.locator('[data-outline-row="stage"]').click({ button: 'right', position: { x: 4, y: 8 } })
    await page.getByRole('menuitem', { name: /^Open/ }).click()
    await expect(popup(page)).toBeVisible()
  })

  test('canvas: the item bar of a task item being typed in has Open', async ({ page }) => {
    await seed(page)
    await openMap(page)
    await page.locator('[data-canvas-item="stage"] [data-map-words]').first().click()
    await expect(page.locator('textarea[data-canvas-field="stage"]')).toBeFocused()
    const bar = page.locator('[data-map-item-bar]')
    await expect(bar.getByRole('button', { name: /^Open/ })).toBeVisible()
    await bar.getByRole('button', { name: /^Open/ }).click()
    await expect(popup(page)).toBeVisible()
  })
})

test('a task note that holds items: Enter adds a line under it and never splits its title', async ({ page }) => {
  await seed(page)
  const { todos } = await readStores(page, ['todos'])
  const taskId = todos.find((x) => x.title === 'Paint the signs')?.id as number
  const map: MapDoc & { id: number } = {
    id: 1, name: 'Spring fair', sortOrder: 0, view: 'canvas', links: [], createdAt: AT, modifiedAt: AT,
    nodes: [
      { id: 'N', parentId: null, order: 0, role: 'item', text: 'Paint the signs', taskId, at: { x: 80, y: 80 } },
      { id: 'kid', parentId: 'N', order: 0, role: 'item', text: 'Buy brushes' },
    ],
  }
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps: [map] } })
  await page.evaluate(() => {
    localStorage.setItem('todo2-maps-view-1', '{"x":0,"y":0,"zoom":1}')
    localStorage.removeItem('todo2-maps-open-map')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()

  // The note selected, Enter puts the caret in its words; the caret then sits inside the title.
  await page.locator('[data-canvas-note="N"] [data-map-words]').first().click()
  await page.keyboard.press('Enter')
  const field = page.locator('textarea[data-canvas-field="N"]')
  await expect(field).toBeFocused()
  await page.keyboard.press('Home')
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')

  const stored = async () => (await readStores(page, ['maps'])).maps[0] as unknown as MapDoc
  await expect.poll(async () => (await stored()).nodes.filter((n) => n.parentId === 'N').length).toBe(2)
  const after = await stored()
  expect(after.nodes.find((n) => n.id === 'N')?.text).toBe('Paint the signs')
  expect(after.nodes.filter((n) => n.parentId === null)).toHaveLength(1)
  const { todos: tasksAfter } = await readStores(page, ['todos'])
  expect(tasksAfter.find((x) => x.id === taskId)?.title).toBe('Paint the signs')
})
