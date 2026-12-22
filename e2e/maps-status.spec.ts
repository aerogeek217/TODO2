import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { drag, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * A status on a map's ideas, in a real browser: set from the item's menu,
 * drawn after its words on the Canvas and in the Outline, changed from its
 * mark; and a plain box shown as a board by status, a card dragged to a lane
 * taking that status (a task's card: its task).
 */

const AT = new Date(2026, 8, 1)
const STATUSES = [
  { id: 1, name: 'Open', color: '#5b8def', sortOrder: 0, icon: 'circle' },
  { id: 2, name: 'Settled', color: '#4fb286', sortOrder: 1, icon: 'check' },
]
const KINDS = [
  { id: 1, name: 'Idea', icon: 'idea', meaning: null, color: '#7ec4bc', sortOrder: 0 },
  { id: 2, name: 'Risk', icon: 'risk', meaning: 'risk', color: '#e9a23b', sortOrder: 1 },
]

async function openMap(page: Page): Promise<number> {
  await page.setViewportSize({ width: 1500, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Order paint' }] })
  const task = (await readStores(page, ['todos'])).todos.find((t) => t.title === 'Order paint')?.id as number
  const nodes: MapNode[] = [
    { id: 'P', parentId: null, order: 0, role: 'part', text: 'Shed', at: { x: 60, y: 60 } },
    { id: 'shelf', parentId: 'P', order: 0, role: 'item', text: 'More shelves' },
    { id: 'lamp', parentId: 'P', order: 1, role: 'item', text: 'A lamp', statusId: 1 },
    { id: 'paint', parentId: 'P', order: 2, role: 'item', text: 'Order paint', taskId: task },
  ]
  const map: MapDoc & { id: number } = { id: 1, name: 'Shed', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: AT, modifiedAt: AT }
  await writeStores(page, { clear: ['maps', 'mapKinds', 'statuses'], add: { maps: [map], mapKinds: KINDS, statuses: STATUSES } })
  await page.evaluate(() => localStorage.setItem('todo2-maps-view-1', '{"x":0,"y":0,"zoom":1}'))
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  return task
}

const nodeNow = async (page: Page, id: string) => ((await readStores(page, ['maps'])).maps[0] as unknown as MapDoc).nodes.find((n) => n.id === id)
const mark = (page: Page, id: string) => page.locator(`[data-map-status="${id}"]`)
const middle = async (el: Locator) => {
  const b = await el.boundingBox()
  if (!b) throw new Error('not drawn')
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

test('a status set from an item’s menu shows after its words, in the Outline too, and its mark changes it', async ({ page }) => {
  await openMap(page)
  await expect(mark(page, 'lamp')).toHaveAttribute('aria-label', 'Status: Open')
  await page.locator('[data-canvas-item="shelf"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Status', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Settled' }).click()
  await expect(mark(page, 'shelf')).toHaveAttribute('aria-label', 'Status: Settled')
  await expect.poll(async () => (await nodeNow(page, 'shelf'))?.statusId).toBe(2)

  await page.getByRole('radio', { name: 'Outline' }).or(page.getByRole('button', { name: 'Outline', exact: true })).first().click()
  await page.locator('[data-map-outline]').waitFor()
  await mark(page, 'shelf').click()
  await page.getByRole('menuitemradio', { name: 'Open' }).click()
  await expect(mark(page, 'shelf')).toHaveAttribute('aria-label', 'Status: Open')
  await mark(page, 'shelf').click()
  await page.getByRole('menuitemradio', { name: 'No Status' }).click()
  await expect(mark(page, 'shelf')).toHaveCount(0)
  await expect.poll(async () => (await nodeNow(page, 'shelf'))?.statusId).toBeUndefined()
})

test('a box becomes a board by status; a card dragged takes the lane’s status, a task’s card its task’s; then by type', async ({ page }) => {
  const task = await openMap(page)
  await page.locator('[data-canvas-box="P"] > header').first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'New view', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Create board' }).click()
  await page.keyboard.press('Enter')
  const board = page.locator('[data-map-board]')
  const cards = () => board.locator('[data-board-cell], [data-board-unassigned-cell]').evaluateAll((els) => els.map((el) => [...el.querySelectorAll('[data-board-card]')].map((c) => c.getAttribute('data-board-card')).join(' ')))
  await expect.poll(cards).toEqual(['lamp', '', 'shelf paint'])

  const settled = await middle(board.locator('[data-board-lane="Settled"]'))
  const to = { x: settled.x, y: settled.y + 40 }
  await drag(page, await middle(board.locator('[data-board-card="shelf"]')), to)
  await expect.poll(cards).toEqual(['lamp', 'shelf', 'paint'])
  await drag(page, await middle(board.locator('[data-board-card="paint"]')), to)
  await expect.poll(cards).toEqual(['lamp', 'shelf paint', ''])
  await expect.poll(async () => (await readStores(page, ['todos'])).todos.find((t) => t.id === task)?.statusId).toBe(2)
  expect((await nodeNow(page, 'paint'))?.statusId).toBeUndefined()
  // Back to No status.
  await drag(page, await middle(board.locator('[data-board-card="lamp"]')), await middle(board.locator('[data-board-unassigned-cell]')))
  await expect.poll(cards).toEqual(['', 'shelf paint', 'lamp'])
  await page.keyboard.press('Control+z')
  await expect.poll(cards).toEqual(['lamp', 'shelf paint', ''])

  await board.getByRole('button', { name: 'Board menu' }).click()
  await page.getByRole('menuitem', { name: /^Lanes from/ }).click()
  await page.getByRole('menuitemradio', { name: 'Type' }).click()
  await expect.poll(cards).toEqual(['', '', 'shelf lamp paint'])
  await drag(page, await middle(board.locator('[data-board-card="lamp"]')), await middle(board.locator('[data-board-cell="Risk"]')))
  await expect.poll(async () => (await nodeNow(page, 'lamp'))?.kindId).toBe(2)
})
