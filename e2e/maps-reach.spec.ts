import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapLink, MapNode } from '../src/models/maps/map-doc'

/**
 * What a hand must reach on the Canvas, in a real browser with a trusted
 * mouse: an unselected box's bottom handle, pointed at by moving straight
 * down from the box (its + line stays, so the handle does not move away);
 * a line kept to a box's bottom with the other box wholly above it, drawn
 * clear of the box's own items; a timeline placed with the tool near the
 * window's edge, wholly in view.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

const part = (id: string, x: number, y: number, order: number): MapNode =>
  ({ id, parentId: null, order, role: 'part', text: id, at: { x, y } })
const item = (id: string, parentId: string, order: number): MapNode =>
  ({ id, parentId, order, role: 'item', text: id })

async function openMap(page: Page, nodes: MapNode[], links: MapLink[] = []): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps: [{ id: 1, name: 'Garden', sortOrder: 0, view: 'canvas', nodes, links, createdAt: AT, modifiedAt: AT }], mapKinds: [] } })
  await page.evaluate(() => { for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, JSON.stringify({ x: 0, y: 0, zoom: 1 })) })
  await page.goto('/#/maps')
  await page.locator('[data-map-canvas]').waitFor()
}

async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}

const handleOf = (page: Page, id: string, side: string) => page.locator(`[data-map-link-handle][data-node="${id}"][data-side="${side}"]:not([hidden])`)

test('an unselected box’s bottom handle is reached by moving straight down to it, and a line drawn from it', async ({ page }) => {
  await openMap(page, [part('Beds', 100, 100, 0), item('Tomatoes', 'Beds', 0), item('Beans', 'Beds', 1), part('Tools', 600, 120, 1)])
  const beds = page.locator('[data-canvas-box="Beds"]')
  const head = await beds.locator('> header').boundingBox()
  if (!head) throw new Error('not drawn')
  // Pointed at (not selected): its + line and its handles show.
  await page.mouse.move(head.x + 40, head.y + 8)
  await expect(beds.locator('[data-canvas-add-line], button[aria-label="Add an item"]').first()).toBeVisible()
  const target = await handleOf(page, 'Beds', 'bottom').boundingBox()
  if (!target) throw new Error('no bottom handle')
  const to = { x: target.x + target.width / 2, y: target.y + target.height / 2 }
  // Straight down, a pixel at a time: the box stays pointed at, the handle where it was.
  await page.mouse.move(to.x, head.y + 8)
  for (let y = head.y + 8; y <= to.y; y += 1) await page.mouse.move(to.x, y)
  await expect(handleOf(page, 'Beds', 'bottom')).toBeVisible()
  await expect(beds.getByRole('button', { name: 'Add an item' })).toBeVisible()
  const still = await handleOf(page, 'Beds', 'bottom').boundingBox()
  expect(Math.round(still?.y ?? 0)).toBe(Math.round(target.y))
  await expect(page.locator('[data-canvas-box="Beds"]')).not.toHaveAttribute('data-selected', '')
  // A drag from it to the other box makes the line from that side.
  const tools = await page.locator('[data-canvas-box="Tools"] > header').boundingBox()
  if (!tools) throw new Error('not drawn')
  await page.mouse.down()
  await page.mouse.move(to.x + 20, to.y + 20, { steps: 4 })
  await page.mouse.move(tools.x + 30, tools.y + 8, { steps: 10 })
  await page.mouse.up()
  await expect.poll(async () => (await storedMap(page)).links.map((l) => [l.from, l.to, l.fromSide])).toEqual([['Beds', 'Tools', 'bottom']])
})

test('a line kept to a box’s bottom, the other box wholly above, is drawn clear of the box and its items', async ({ page }) => {
  await openMap(
    page,
    [part('Tools', 140, 80, 0), part('Beds', 100, 320, 1), item('Tomatoes', 'Beds', 0), item('Beans', 'Beds', 1), item('Herbs', 'Beds', 2)],
    [{ id: 'l1', from: 'Beds', to: 'Tools', fromSide: 'bottom' }],
  )
  const beds = await page.locator('[data-canvas-box="Beds"]').boundingBox()
  if (!beds) throw new Error('not drawn')
  const inside = await page.evaluate((b) => {
    const world = document.querySelector<HTMLElement>('[data-canvas-world]')
    const path = document.querySelector<SVGPathElement>('[data-map-link="l1"] path[data-line]')
    if (!world || !path) throw new Error('no line')
    const o = world.getBoundingClientRect()
    const zoom = Number(/scale\(([\d.]+)\)/.exec(world.style.transform)?.[1] ?? 1)
    const len = path.getTotalLength()
    const hits: { x: number; y: number }[] = []
    for (let i = 0; i <= 100; i++) {
      const p = path.getPointAtLength((len * i) / 100)
      const x = o.left + p.x * zoom
      const y = o.top + p.y * zoom
      // Strictly inside the box (its edge is where a line may start).
      if (x > b.x + 1 && x < b.x + b.width - 1 && y > b.y + 1 && y < b.y + b.height - 1) hits.push({ x, y })
    }
    return hits
  }, beds)
  expect(inside).toEqual([])
  // Its stored side is kept as it was dropped.
  expect((await storedMap(page)).links[0]?.fromSide).toBe('bottom')
})

test('a timeline placed with the tool near the window’s right edge lands wholly in view', async ({ page }) => {
  await openMap(page, [part('Beds', 100, 100, 0)])
  const canvas = await page.locator('[data-map-canvas]').boundingBox()
  if (!canvas) throw new Error('no canvas')
  await page.getByRole('region', { name: 'Maps' }).focus()
  await page.keyboard.press('t')
  await page.mouse.click(canvas.x + canvas.width - 300, canvas.y + 500)
  await expect.poll(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'timeline').length).toBe(1)
  const timeline = page.locator('[data-canvas-top]').filter({ has: page.locator('[data-map-timeline]') })
  const box = await timeline.boundingBox()
  if (!box) throw new Error('not drawn')
  expect(box.x).toBeGreaterThanOrEqual(canvas.x)
  expect(box.y).toBeGreaterThanOrEqual(canvas.y)
  expect(box.x + box.width).toBeLessThanOrEqual(canvas.x + canvas.width)
  expect(box.y + box.height).toBeLessThanOrEqual(canvas.y + canvas.height)
})
