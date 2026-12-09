import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Alignment guides on the Canvas, with trusted mouse and keys: a dragged
 * box snaps to a neighbor's edge and center with a guide showing, lands
 * exactly aligned and the push leaves it there; Alt turns it off; the reach
 * is the same on screen at 50% and 150%; equal spacing shows its marks; a
 * width grip snaps; the guides go with the drag; Align › from the
 * selection's menu.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const box = (id: string, x: number, y: number, order: number): MapNode => ({ id, parentId: null, order, role: 'part', text: id, at: { x, y } })
const item = (id: string, parentId: string, order: number): MapNode => ({ id, parentId, order, role: 'item', text: id })

async function open(page: Page, nodes: MapNode[], zoom = 1): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Order the tents' }] })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Spring fair', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: AT, modifiedAt: AT }], mapKinds: [] },
  })
  await page.evaluate((z) => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('todo2-maps-')) localStorage.removeItem(k)
    localStorage.setItem('todo2-maps-view-1', JSON.stringify({ x: 0, y: 0, zoom: z }))
  }, zoom)
  await page.goto('/#/maps')
  await page.locator('[data-map-canvas]').waitFor()
}

async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}
const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })
const placeOf = async (page: Page, id: string) => (await storedMap(page)).nodes.find((n) => n.id === id)?.at
const sizeOf = (page: Page, id: string) => page.locator(`[data-canvas-top="${id}"]`).evaluate((el) => ({ w: (el as HTMLElement).offsetWidth, h: (el as HTMLElement).offsetHeight }))
const guides = (page: Page) => page.locator('[data-canvas-guide]')

/**
 * Drags box `id` by its title so it would land at canvas point `to` (its
 * top-left), at `zoom`; `during` runs before it is let go, `alt` holds Alt.
 */
async function dragBoxTo(page: Page, id: string, to: { x: number; y: number }, opts: { zoom?: number; alt?: boolean; during?: () => Promise<void> } = {}): Promise<void> {
  const zoom = opts.zoom ?? 1
  const at = await placeOf(page, id)
  const head = await page.locator(`[data-canvas-box="${id}"] > header`).boundingBox()
  if (!at || !head) throw new Error('not drawn')
  // Clear of the width grip a selected box shows inside its right edge.
  const from = { x: head.x + head.width - 20, y: head.y + 6 }
  const end = { x: from.x + (to.x - at.x) * zoom, y: from.y + (to.y - at.y) * zoom }
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 10, from.y + 10, { steps: 2 })
  if (opts.alt) await page.keyboard.down('Alt')
  await page.mouse.move(end.x, end.y, { steps: 12 })
  if (opts.during) await opts.during()
  await page.mouse.up()
  if (opts.alt) await page.keyboard.up('Alt')
}

const FAIR = [box('Stalls', 100, 100, 0), item('Lemonade', 'Stalls', 0), item('Cakes', 'Stalls', 1), box('Games', 700, 500, 1), item('Ring toss', 'Games', 0)]

test.describe('alignment guides', () => {
  test('a dragged box snaps to a neighbor’s left edge with a guide, lands exactly there, and the push leaves it', async ({ page }) => {
    await open(page, FAIR)
    const { h } = await sizeOf(page, 'Stalls')
    const y = 100 + h + 60
    await dragBoxTo(page, 'Games', { x: 104, y }, {
      during: async () => { await expect(page.locator('[data-canvas-guide="x"][data-at="100"]')).toBeVisible() },
    })
    await stored(() => placeOf(page, 'Games')).toEqual({ x: 100, y })
    // Gone with the drag; still there once the push has run.
    await expect(guides(page)).toHaveCount(0)
    await expect.poll(async () => (await storedMap(page)).nodes.find((n) => n.id === 'Games')?.at).toEqual({ x: 100, y })
  })

  test('snaps its center to a neighbor’s center', async ({ page }) => {
    await open(page, FAIR)
    const a = await sizeOf(page, 'Stalls')
    const b = await sizeOf(page, 'Games')
    const center = 100 + a.w / 2
    const y = 100 + a.h + 80
    await dragBoxTo(page, 'Games', { x: Math.round(center - b.w / 2) + 3, y }, {
      during: async () => { await expect(page.locator(`[data-canvas-guide="x"][data-at="${center}"]`)).toBeVisible() },
    })
    await stored(async () => {
      const at = await placeOf(page, 'Games')
      return at ? at.x + b.w / 2 : null
    }).toBe(center)
  })

  test('snaps on both axes at once, a guide for each', async ({ page }) => {
    await open(page, [...FAIR, box('Music', 700, 600, 2)])
    // Its left edge near Stalls' left edge, its top near Music's top.
    await dragBoxTo(page, 'Games', { x: 103, y: 603 }, {
      during: async () => {
        await expect(page.locator('[data-canvas-guide="x"][data-at="100"]')).toBeVisible()
        await expect(page.locator('[data-canvas-guide="y"][data-at="600"]')).toBeVisible()
      },
    })
    await stored(() => placeOf(page, 'Games')).toEqual({ x: 100, y: 600 })
  })

  test('Alt held turns snapping off for that drag', async ({ page }) => {
    await open(page, FAIR)
    const { h } = await sizeOf(page, 'Stalls')
    const y = 100 + h + 60
    await dragBoxTo(page, 'Games', { x: 104, y }, {
      alt: true,
      during: async () => { await expect(guides(page)).toHaveCount(0) },
    })
    await stored(() => placeOf(page, 'Games')).toEqual({ x: 104, y })
  })

  for (const zoom of [0.5, 1.5]) {
    test(`reaches six screen pixels at ${zoom * 100}%`, async ({ page }) => {
      await open(page, FAIR, zoom)
      const { h } = await sizeOf(page, 'Stalls')
      const y = 100 + Math.round(h / zoom) + 80
      // Five screen pixels off: it snaps.
      await dragBoxTo(page, 'Games', { x: 100 + Math.round(5 / zoom), y }, { zoom })
      await stored(() => placeOf(page, 'Games').then((p) => p?.x)).toBe(100)
      // Ten screen pixels off: it does not.
      await dragBoxTo(page, 'Games', { x: 100 + Math.round(10 / zoom), y }, { zoom })
      await stored(() => placeOf(page, 'Games').then((p) => p?.x)).toBe(100 + Math.round(10 / zoom))
    })
  }

  test('spacing equal to a pair’s shows its marks and snaps to it', async ({ page }) => {
    await open(page, [box('A', 100, 100, 0), box('B', 400, 100, 1), box('C', 900, 400, 2)])
    const a = await sizeOf(page, 'A')
    const b = await sizeOf(page, 'B')
    const gap = 400 - (100 + a.w)
    const want = 400 + b.w + gap
    await dragBoxTo(page, 'C', { x: want + 4, y: 110 }, {
      during: async () => { await expect(page.locator('[data-canvas-gap="x"]')).toHaveCount(2) },
    })
    await stored(() => placeOf(page, 'C').then((p) => p?.x)).toBe(want)
  })

  test('a width grip snaps to a neighbor’s right edge, with a guide', async ({ page }) => {
    await open(page, [box('Stalls', 100, 100, 0), item('Lemonade and fresh juice stand', 'Stalls', 0), box('Games', 100, 300, 1), item('Ring toss', 'Games', 0)])
    const stalls = await sizeOf(page, 'Stalls')
    const head = await page.locator('[data-canvas-box="Games"] > header').boundingBox()
    if (!head) throw new Error('not drawn')
    await page.mouse.click(head.x + head.width - 6, head.y + 4)
    await expect(page.locator('[data-canvas-box="Games"]')).toHaveAttribute('data-selected', '')
    const grip = page.locator('[data-map-width-handle="Games"]')
    const g = await grip.boundingBox()
    const games = await sizeOf(page, 'Games')
    if (!g) throw new Error('not drawn')
    const from = { x: g.x + g.width / 2, y: g.y + g.height / 2 }
    const to = { x: from.x + (stalls.w + 60 - games.w) + 4, y: from.y }
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x - 30, to.y, { steps: 4 })
    await page.mouse.move(to.x, to.y, { steps: 6 })
    // Not near anything yet: a free width.
    await expect(guides(page)).toHaveCount(0)
    await page.mouse.move(from.x + (stalls.w - games.w) + 3, to.y, { steps: 6 })
    await expect(page.locator('[data-canvas-guide="x"]')).toHaveCount(1)
    await page.mouse.up()
    await expect(guides(page)).toHaveCount(0)
    await stored(async () => (await storedMap(page)).nodes.find((n) => n.id === 'Games')?.width).toBe(stalls.w)
  })

  test('Esc mid-drag puts it back and takes the guides away', async ({ page }) => {
    await open(page, FAIR)
    const { h } = await sizeOf(page, 'Stalls')
    const at = await placeOf(page, 'Games')
    await dragBoxTo(page, 'Games', { x: 104, y: 100 + h + 60 }, {
      during: async () => {
        await expect(guides(page).first()).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(guides(page)).toHaveCount(0)
      },
    })
    expect(await placeOf(page, 'Games')).toEqual(at)
  })

  test('Align › Left and Distribute › from the selection’s menu, one step each', async ({ page }) => {
    await open(page, [box('A', 100, 100, 0), box('B', 260, 400, 1), box('C', 700, 700, 2)])
    await page.keyboard.press('Control+a')
    await page.locator('[data-canvas-box="B"] > header').click({ button: 'right', position: { x: 4, y: 6 } })
    const sel = page.getByRole('menu', { name: 'Selection' })
    await sel.getByRole('menuitem', { name: 'Align' }).hover()
    await page.getByRole('menuitem', { name: 'Left' }).click()
    await stored(async () => Promise.all(['A', 'B', 'C'].map(async (id) => (await placeOf(page, id))?.x))).toEqual([100, 100, 100])
    await page.keyboard.press('Control+z')
    await stored(async () => Promise.all(['A', 'B', 'C'].map(async (id) => (await placeOf(page, id))?.x))).toEqual([100, 260, 700])
    await page.locator('[data-canvas-box="B"] > header').click({ button: 'right', position: { x: 4, y: 6 } })
    await sel.getByRole('menuitem', { name: 'Distribute' }).hover()
    await page.getByRole('menuitem', { name: 'Vertically' }).click()
    const sizes = await Promise.all(['A', 'B', 'C'].map((id) => sizeOf(page, id)))
    await stored(async () => {
      const [a, b, c] = await Promise.all(['A', 'B', 'C'].map((id) => placeOf(page, id)))
      if (!a || !b || !c) return null
      return Math.abs((b.y - (a.y + (sizes[0]?.h ?? 0))) - (c.y - (b.y + (sizes[1]?.h ?? 0)))) <= 1
    }).toBe(true)
  })
})
