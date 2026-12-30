import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Expanding a box is a look inside, in a real browser with real sizes: what
 * it pushes out of its way goes back when it is collapsed, after a reload
 * and from the Outline too.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const NODES: MapNode[] = [
  { id: 'Beds', parentId: null, order: 0, role: 'part', text: 'Beds', at: { x: 100, y: 100 }, folded: true },
  ...['Mulch', 'Straw', 'Stakes', 'Twine', 'Labels'].map((text, order): MapNode => ({ id: text, parentId: 'Beds', order, role: 'item', text })),
  { id: 'Paths', parentId: null, order: 1, role: 'part', text: 'Paths', at: { x: 100, y: 180 } },
  { id: 'Idea', parentId: null, order: 2, role: 'item', text: 'Ask the library', at: { x: 110, y: 270 } },
]

async function openCanvas(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Garden', sortOrder: 0, view: 'canvas', nodes: NODES, links: [], createdAt: AT, modifiedAt: AT }], mapKinds: [] },
  })
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('todo2-maps-')) localStorage.removeItem(k)
    localStorage.setItem('todo2-maps-view-1', '{"x":0,"y":0,"zoom":1}')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
}

/** Where the box and the note under Beds are, as stored. */
const places = (page: Page) => expect.poll(async () => {
  const { maps } = await readStores(page, ['maps'])
  const { nodes } = maps?.find((m) => m.id === 1) as unknown as MapDoc
  return ['Paths', 'Idea'].map((id) => nodes.find((n) => n.id === id)?.at)
}, { timeout: 10_000 })
const HOME = [{ x: 100, y: 180 }, { x: 110, y: 270 }]
const beds = (page: Page, name: 'Expand' | 'Collapse') => page.locator('[data-canvas-box="Beds"] > header').getByRole('button', { name })

test('what an expanded box pushed goes back when it is collapsed, after a reload too', async ({ page }) => {
  await openCanvas(page)
  await places(page).toEqual(HOME)
  await beds(page, 'Expand').click()
  await places(page).not.toEqual(HOME)
  await beds(page, 'Collapse').click()
  await places(page).toEqual(HOME)

  await beds(page, 'Expand').click()
  await places(page).not.toEqual(HOME)
  await page.reload()
  await beds(page, 'Collapse').click()
  await places(page).toEqual(HOME)
})

test('expanded in the Outline and collapsed on the Canvas, it goes back; what was moved meanwhile stays', async ({ page }) => {
  await openCanvas(page)
  const drawing = page.getByRole('group', { name: 'Drawing' })
  await drawing.getByRole('button', { name: 'Outline' }).click()
  await page.getByRole('button', { name: 'Expand all' }).or(page.getByRole('button', { name: 'Expand', exact: true })).first().click()
  await drawing.getByRole('button', { name: 'Canvas' }).click()
  await places(page).not.toEqual(HOME)
  await beds(page, 'Collapse').click()
  await places(page).toEqual(HOME)

  await beds(page, 'Expand').click()
  await places(page).not.toEqual(HOME)
  await page.locator('[data-map-words="Paths"]').click()
  for (let i = 0; i < 12; i++) await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(async () => ((await readStores(page, ['maps'])).maps?.[0] as unknown as MapDoc).nodes.find((n) => n.id === 'Paths')?.at?.x).toBe(484)
  await beds(page, 'Collapse').click()
  await expect.poll(async () => ((await readStores(page, ['maps'])).maps?.[0] as unknown as MapDoc).nodes.find((n) => n.id === 'Idea')?.at).toEqual(HOME[1])
  expect(((await readStores(page, ['maps'])).maps?.[0] as unknown as MapDoc).nodes.find((n) => n.id === 'Paths')?.at?.x).toBe(484)
})
