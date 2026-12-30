import { expect, test, type Locator, type Page } from '@playwright/test'
import { menuRow } from './fixtures/maps-menu'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import { taskRowByTitle } from './fixtures/seed'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Maps and tasks (Maps phase 6) in a real browser, with trusted mouse and
 * keys: Make a task (outline and canvas) and its one-step undo; the square
 * and the Tasks side's check, either way; the Tasks side renaming and
 * deleting a task with the map following; the words opening the task popup
 * on the Maps page; the task's notes on both sides; Remove leaving the task;
 * one place across maps; Add tasks with a filter and several picked; Show on
 * map from a task's menu.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const TASKS = ['Book the venue', 'Draft the budget', 'Call the printer', 'Order badges', 'Hire a caterer']

const item = (id: string, parentId: string | null, order: number, text: string, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text, ...extra })
const part = (id: string, order: number, text: string, x: number, y: number): MapNode =>
  ({ id, parentId: null, order, role: 'part', text, at: { x, y } })

function mapRow(id: number, name: string, nodes: MapNode[], view: 'canvas' | 'outline' = 'outline', sortOrder = id): MapDoc & { id: number } {
  return { id, name, sortOrder, view, nodes, links: [], createdAt: AT, modifiedAt: AT }
}

/** Seeds the tasks (a Tasks list shows them) and the maps; returns the tasks' ids by title. */
async function seed(page: Page, maps: (ids: Record<string, number>) => MapDoc[], url = '/#/maps'): Promise<Record<string, number>> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: TASKS.map((title) => ({ title })) })
  const { todos } = await readStores(page, ['todos'])
  const ids = Object.fromEntries(todos.map((t) => [t.title as string, t.id as number]))
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps: maps(ids), mapKinds: [] } })
  await page.evaluate(() => {
    localStorage.removeItem('todo2-maps-open-map')
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
  })
  // A fresh page: the app reads what was written.
  await page.goto(url)
  await page.reload()
  if (url.includes('maps')) await page.locator('[data-map-canvas], [data-map-outline]').first().waitFor()
  return ids
}

async function storedMap(page: Page, id = 1): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === id) as unknown as MapDoc
}
const storedNode = async (page: Page, nodeId: string, mapId = 1) => (await storedMap(page, mapId)).nodes.find((n) => n.id === nodeId)
async function storedTask(page: Page, title: string) {
  const { todos } = await readStores(page, ['todos'])
  return todos.find((t) => t.title === title)
}
const poll = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })

const line = (page: Page, id: string) => page.locator(`[data-outline-row="${id}"]`)
const field = (page: Page, id: string) => page.locator(`[data-outline-field="${id}"]`)
const square = (scope: Locator) => scope.locator('[data-map-task-square] input[type="checkbox"]')
const canvasNode = (page: Page, id: string) => page.locator(`[data-map-node="${id}"]`)
const popup = (page: Page) => page.getByRole('dialog', { name: 'Edit task' })

async function menuOf(page: Page, target: Locator, entry: string): Promise<void> {
  const b = await target.boundingBox()
  if (!b) throw new Error('not drawn')
  await page.mouse.click(b.x + Math.min(40, b.width / 2), b.y + b.height / 2, { button: 'right' })
  await (await menuRow(page, entry)).click()
}

test.describe('Make a task', () => {
  test('in the outline: Quick Add on the item’s words makes the task, the item shows its square; one Ctrl+Z takes both back', async ({ page }) => {
    await seed(page, () => [mapRow(1, 'Event', [item('n1', null, 0, 'Pick a date for the launch', { notes: 'Ask the board first' })])])
    await menuOf(page, line(page, 'n1'), 'Make a task')
    const bar = page.getByRole('dialog', { name: 'Quick add task' })
    await expect(bar.locator('textarea')).toHaveValue('Pick a date for the launch')
    await page.keyboard.press('Enter')
    await expect(bar).toHaveCount(0)
    await poll(async () => (await storedTask(page, 'Pick a date for the launch'))?.notes).toBe('Ask the board first')
    const id = (await storedTask(page, 'Pick a date for the launch'))?.id as number
    await poll(async () => (await storedNode(page, 'n1'))?.taskId).toBe(id)
    expect((await storedNode(page, 'n1'))?.notes).toBeUndefined()
    await expect(square(line(page, 'n1'))).toBeVisible()
    await expect(field(page, 'n1')).toBeFocused()

    await page.keyboard.press('Control+z')
    await poll(async () => (await storedNode(page, 'n1'))?.taskId).toBeUndefined()
    await poll(async () => (await storedTask(page, 'Pick a date for the launch')) ?? null).toBeNull()
    await expect(square(line(page, 'n1'))).toHaveCount(0)
    await expect(field(page, 'n1')).toHaveValue('Pick a date for the launch')
  })

  test('on the canvas: from an item in a part; the task’s title as typed becomes the item’s words', async ({ page }) => {
    await seed(page, () => [mapRow(1, 'Event', [part('p', 0, 'Venue', 80, 80), item('n1', 'p', 0, 'Walk the hall')], 'canvas')])
    await menuOf(page, canvasNode(page, 'n1').locator('[data-map-words]'), 'Make a task')
    const input = page.getByRole('dialog', { name: 'Quick add task' }).locator('textarea')
    await input.press('End')
    await input.pressSequentially(' twice')
    await page.keyboard.press('Enter')
    await poll(async () => (await storedTask(page, 'Walk the hall twice'))?.id ?? null).not.toBeNull()
    await poll(async () => (await storedNode(page, 'n1'))?.text).toBe('Walk the hall twice')
    await expect(square(canvasNode(page, 'n1'))).toBeVisible()
    await expect(canvasNode(page, 'n1')).toContainText('Walk the hall twice')
  })
})

test.describe('one thing in two places', () => {
  test('the square on the map completes the task, the Tasks side shows it done, and the reverse', async ({ page }) => {
    const ids = await seed(page, (t) => [mapRow(1, 'Event', [item('n1', null, 0, 'Book the venue', { taskId: t['Book the venue'] })])])
    await square(line(page, 'n1')).click()
    await poll(async () => (await storedTask(page, 'Book the venue'))?.isCompleted).toBe(true)
    await expect(field(page, 'n1')).toHaveCSS('text-decoration-line', 'line-through')
    await page.goto('/#/')
    await page.locator('[data-todo-id]').first().waitFor()
    await expect(page.locator(`[data-todo-id="${ids['Book the venue']}"]`)).toHaveCount(0)

    // The reverse: the Tasks side checks off another task on the map.
    await writeStores(page, { clear: ['maps'], add: { maps: [mapRow(1, 'Event', [item('n2', null, 0, 'Order badges', { taskId: ids['Order badges'] })])] } })
    await page.reload()
    await taskRowByTitle(page, 'Order badges').locator('input[type="checkbox"]').first().click()
    await poll(async () => (await storedTask(page, 'Order badges'))?.isCompleted).toBe(true)
    await page.goto('/#/maps')
    await expect(square(line(page, 'n2'))).toBeChecked()
  })

  test('renamed on the Tasks side, the map’s words follow; deleted there, the item stays a plain item with the same words', async ({ page }) => {
    await seed(page, (t) => [mapRow(1, 'Event', [
      item('n1', null, 0, 'Draft the budget', { taskId: t['Draft the budget'] }),
      item('n2', null, 1, 'Call the printer', { taskId: t['Call the printer'] }),
    ])], '/#/')
    await taskRowByTitle(page, 'Draft the budget').locator('span[data-task-title="Draft the budget"]').dblclick()
    const title = popup(page).getByRole('textbox', { name: 'Task title' })
    await title.fill('Draft the budget v2')
    await title.press('Enter')
    await page.keyboard.press('Escape')
    await expect(popup(page)).toHaveCount(0)

    await taskRowByTitle(page, 'Call the printer').locator('span[data-task-title="Call the printer"]').click({ button: 'right' })
    await page.getByRole('menu', { name: 'Task actions' }).getByRole('menuitem', { name: 'Delete' }).click()
    await page.getByRole('dialog', { name: 'Delete task' }).getByRole('button', { name: 'Delete' }).click()
    await poll(async () => (await storedTask(page, 'Call the printer')) ?? null).toBeNull()

    await page.goto('/#/maps')
    await expect(field(page, 'n1')).toHaveValue('Draft the budget v2')
    await poll(async () => (await storedNode(page, 'n1'))?.text).toBe('Draft the budget v2')
    await expect(field(page, 'n2')).toHaveValue('Call the printer')
    await expect(square(line(page, 'n2'))).toHaveCount(0)
    await poll(async () => (await storedNode(page, 'n2'))?.taskId).toBeUndefined()
    expect((await storedNode(page, 'n2'))?.text).toBe('Call the printer')

    // A cold reload while the tasks load strips no live link.
    await page.reload()
    await page.locator('[data-map-outline]').waitFor()
    await expect(square(line(page, 'n1'))).toBeVisible()
    expect((await storedNode(page, 'n1'))?.taskId).toBeDefined()
  })

  test('a double-click on the words opens the task popup on the Maps page; a title edited there changes the item; Esc puts the focus back', async ({ page }) => {
    await seed(page, (t) => [mapRow(1, 'Event', [item('n1', null, 0, 'Hire a caterer', { taskId: t['Hire a caterer'] })])])
    // A click puts the caret in the words, as on a plain item; nothing opens.
    await field(page, 'n1').click()
    await expect(field(page, 'n1')).toBeFocused()
    await expect(popup(page)).toHaveCount(0)
    await field(page, 'n1').dblclick()
    await expect(popup(page)).toBeVisible()
    const title = popup(page).getByRole('textbox', { name: 'Task title' })
    await title.fill('Hire a caterer for 80')
    await title.press('Enter')
    await page.keyboard.press('Escape')
    await expect(popup(page)).toHaveCount(0)
    await expect(field(page, 'n1')).toHaveValue('Hire a caterer for 80')
    await expect(field(page, 'n1')).toBeFocused()
    // F2 opens it too.
    await page.keyboard.press('F2')
    await expect(popup(page)).toBeVisible()
  })

  test('a task’s title typed in place renames the task when the line is left; blank is refused, Esc puts it back', async ({ page }) => {
    await seed(page, (t) => [mapRow(1, 'Event', [item('n1', null, 0, 'Hire a caterer', { taskId: t['Hire a caterer'] }), item('n2', null, 1, 'Plain')])])
    await field(page, 'n1').click()
    await page.keyboard.press('End')
    await page.keyboard.type(' and chairs')
    // A draft until the line is left: the task keeps its title meanwhile.
    expect((await storedTask(page, 'Hire a caterer'))?.title).toBe('Hire a caterer')
    await field(page, 'n2').click()
    await poll(async () => (await storedTask(page, 'Hire a caterer and chairs'))?.title).toBe('Hire a caterer and chairs')
    await poll(async () => (await storedNode(page, 'n1'))?.text).toBe('Hire a caterer and chairs')
    // Blank, as a task row's title: refused, the title back.
    await field(page, 'n1').click()
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Delete')
    await expect(field(page, 'n1')).toHaveValue('')
    await field(page, 'n2').click()
    await expect(field(page, 'n1')).toHaveValue('Hire a caterer and chairs')
    expect((await storedTask(page, 'Hire a caterer and chairs'))?.title).toBe('Hire a caterer and chairs')
    // Esc drops what was typed.
    await field(page, 'n1').click()
    await page.keyboard.type(' later')
    await page.keyboard.press('Escape')
    await expect(field(page, 'n1')).toHaveValue('Hire a caterer and chairs')
    await field(page, 'n2').click()
    expect((await storedTask(page, 'Hire a caterer and chairs'))?.title).toBe('Hire a caterer and chairs')
  })

  test('the task’s notes typed on the map are the task’s, and the reverse', async ({ page }) => {
    await seed(page, (t) => [mapRow(1, 'Event', [item('n1', null, 0, 'Book the venue', { taskId: t['Book the venue'] })])])
    await field(page, 'n1').focus()
    await page.keyboard.press('Shift+Enter')
    // A task item's notes are its task's, in the app's own notes popover (its Status line, the Markdown notes).
    const notes = page.getByRole('dialog', { name: 'Status and notes' }).locator('.cm-content')
    await notes.click()
    await page.keyboard.type('Deposit due Friday')
    await page.keyboard.press('Escape')
    await poll(async () => (await storedTask(page, 'Book the venue'))?.notes).toBe('Deposit due Friday')
    expect((await storedNode(page, 'n1'))?.notes).toBeUndefined()

    const { todos } = await readStores(page, ['todos'])
    const row = todos.find((t) => t.title === 'Book the venue')!
    await writeStores(page, { put: { todos: [{ ...row, notes: 'Written on the Tasks side' }] } })
    await page.reload()
    await field(page, 'n1').focus()
    await page.keyboard.press('Shift+Enter')
    await expect(page.getByRole('dialog', { name: 'Status and notes' }).locator('.cm-content')).toHaveText('Written on the Tasks side')
  })

  test('Remove takes the item off the map and leaves the task', async ({ page }) => {
    await seed(page, (t) => [mapRow(1, 'Event', [item('n1', null, 0, 'Order badges', { taskId: t['Order badges'] })])])
    await menuOf(page, line(page, 'n1'), 'Remove')
    await poll(async () => (await storedMap(page)).nodes.length).toBe(0)
    expect((await storedTask(page, 'Order badges'))?.title).toBe('Order badges')
  })
})

test.describe('Add tasks', () => {
  test('found with the filter, several picked, they land in the part; one already on another map moves here', async ({ page }) => {
    await seed(page, (t) => [
      mapRow(1, 'Event', [part('p', 0, 'Suppliers', 60, 60), item('a', 'p', 0, 'Existing')], 'canvas'),
      mapRow(2, 'Other', [item('x', null, 0, 'Call the printer', { taskId: t['Call the printer'] })]),
    ])
    await menuOf(page, page.locator('[data-canvas-box="p"] > header'), 'Add tasks…')
    const panel = page.getByRole('dialog', { name: 'Add tasks to Suppliers' })
    await panel.getByRole('textbox', { name: 'Filter tasks' }).pressSequentially('the')
    const rows = panel.getByRole('option')
    await expect(rows).toHaveCount(3)
    await expect(panel.getByRole('option', { name: /Call the printer/ })).toContainText('On Other')
    await panel.getByRole('option', { name: /Call the printer/ }).click()
    await panel.getByRole('option', { name: /Book the venue/ }).click({ modifiers: ['Control'] })
    await expect(panel).toContainText('2 selected')
    await panel.getByRole('button', { name: 'Add 2 to Suppliers' }).click()
    await expect(panel).toHaveCount(0)
    await poll(async () => (await storedMap(page)).nodes.filter((n) => n.parentId === 'p' && n.taskId !== undefined).map((n) => n.text).sort()).toEqual(['Book the venue', 'Call the printer'])
    await poll(async () => (await storedNode(page, 'x', 2))?.taskId).toBeUndefined()
    expect((await storedNode(page, 'x', 2))?.text).toBe('Call the printer')
    await page.keyboard.press('Control+z')
    await poll(async () => (await storedNode(page, 'x', 2))?.taskId).toBeDefined()
    await poll(async () => (await storedMap(page)).nodes.length).toBe(2)
  })
})

test.describe('Show on map', () => {
  test('from a task’s menu on the Tasks side: the right map opens at the item, its parents unfolded, marked', async ({ page }) => {
    await seed(page, (t) => [
      mapRow(1, 'First', [item('f', null, 0, 'Something else')], 'outline', 0),
      mapRow(2, 'Second', [
        part('p', 0, 'Logistics', 40, 40),
        { ...item('g', 'p', 0, 'Group'), folded: true },
        item('n', 'g', 0, 'Hire a caterer', { taskId: t['Hire a caterer'] }),
      ], 'canvas', 1),
    ], '/#/')
    await taskRowByTitle(page, 'Book the venue').locator('span[data-task-title="Book the venue"]').click({ button: 'right' })
    await expect(page.getByRole('menu', { name: 'Task actions' }).getByRole('menuitem', { name: /Show on map/ })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await taskRowByTitle(page, 'Hire a caterer').locator('span[data-task-title="Hire a caterer"]').click({ button: 'right' })
    await page.getByRole('menu', { name: 'Task actions' }).getByRole('menuitem', { name: /Show on map/ }).click()
    await expect(page).toHaveURL(/#\/maps$/)
    await expect(page.locator('[data-map-canvas="2"]')).toBeVisible()
    const node = canvasNode(page, 'n')
    await expect(node).toBeVisible()
    await expect(node).toHaveAttribute('class', /marked/)
    await poll(async () => (await storedNode(page, 'g', 2))?.folded).toBeUndefined()
    await page.mouse.click(700, 600)
    await expect(node).not.toHaveAttribute('class', /marked/)
  })
})

test.describe('typing a map around a task', () => {
  test('Enter on a task line adds a line below without splitting the title; Backspace joins no words into it; Esc drops what was typed', async ({ page }) => {
    await seed(page, (t) => [mapRow(1, 'Event', [item('n1', null, 0, 'Order badges', { taskId: t['Order badges'] })])])
    await field(page, 'n1').focus()
    await page.keyboard.press('Home')
    // Typed in place, a draft; Esc puts the title back.
    await page.keyboard.type('xy')
    await expect(field(page, 'n1')).toHaveValue('xyOrder badges')
    await page.keyboard.press('Escape')
    await expect(field(page, 'n1')).toHaveValue('Order badges')
    await page.keyboard.press('Enter')
    await poll(async () => (await storedMap(page)).nodes.length).toBe(2)
    const added = (await storedMap(page)).nodes.find((n) => n.id !== 'n1')!
    expect(added.text).toBe('')
    await expect(field(page, added.id)).toBeFocused()
    await page.keyboard.type('Then the lanyards')
    await page.keyboard.press('Home')
    await page.keyboard.press('Backspace')
    await expect(field(page, added.id)).toHaveValue('Then the lanyards')
    await expect(field(page, 'n1')).toHaveValue('Order badges')
    await page.keyboard.press('ArrowUp')
    await expect(field(page, 'n1')).toBeFocused()
    await page.keyboard.press('Tab')
    expect((await storedTask(page, 'Order badges'))?.title).toBe('Order badges')
  })
})
