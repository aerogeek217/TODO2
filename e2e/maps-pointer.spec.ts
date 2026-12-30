import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Maps' canvas under a mouse and a trackpad: a scroll or a zoom in the middle
 * of a drag, a pinch, and Ctrl-click on a Mac.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

const part = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId: null, order, role: 'part', text: id, at: { x, y }, ...extra })
const note = (id: string, x: number, y: number, order: number): MapNode =>
  ({ id, parentId: null, order, role: 'item', text: id, at: { x, y } })
const item = (id: string, parentId: string, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text: id, ...extra })

async function openCanvas(page: Page, nodes: MapNode[]): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  const map = { id: 1, name: 'Canvas', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: AT, modifiedAt: AT }
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps: [map], mapKinds: [] } })
  await page.evaluate(() => { localStorage.setItem('todo2-maps-view-1', '{"x":0,"y":0,"zoom":1}') })
  await page.goto('/#/maps')
  await page.locator('[data-map-canvas]').waitFor()
}

async function nodeOf(page: Page, id: string): Promise<MapNode | undefined> {
  const { maps } = await readStores(page, ['maps'])
  return (maps?.[0] as unknown as MapDoc).nodes.find((n) => n.id === id)
}

const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })
const topEl = (page: Page, id: string) => page.locator(`[data-canvas-top="${id}"]`)
const selected = (page: Page, id: string) => page.locator(`[data-canvas-top="${id}"] [data-selected]`)
const readout = (page: Page) => page.locator('[data-canvas-zoom-value]')

async function rectOf(el: Locator) {
  const r = await el.boundingBox()
  if (!r) throw new Error('not drawn')
  return r
}

async function zoomBy(page: Page, dy: number) {
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, dy)
  await page.keyboard.up('Control')
}

test.describe('a scroll or a zoom in the middle of a drag', () => {
  test('the note stays under the pointer, and lands there', async ({ page }) => {
    await openCanvas(page, [note('N', 400, 300, 0)])
    const from = await rectOf(topEl(page, 'N'))
    const hold = { x: 8, y: 8 }
    await page.mouse.move(from.x + hold.x, from.y + hold.y)
    await page.mouse.down()
    await page.mouse.move(from.x + hold.x + 100, from.y + hold.y + 60, { steps: 4 })
    const at = { x: from.x + 100, y: from.y + 60 }
    await page.mouse.wheel(40, 150)
    // Without the pointer moving.
    await expect.poll(async () => Math.round((await rectOf(topEl(page, 'N'))).y - at.y)).toBe(0)
    expect(Math.round((await rectOf(topEl(page, 'N'))).x - at.x)).toBe(0)

    await zoomBy(page, -100)
    await expect(readout(page)).not.toHaveText('100%')
    const zoom = Number((await readout(page).textContent())?.replace('%', '')) / 100
    await expect.poll(async () => Math.abs((await rectOf(topEl(page, 'N'))).x + hold.x * zoom - at.x - hold.x)).toBeLessThan(2)
    const seen = await rectOf(topEl(page, 'N'))
    await page.mouse.up()
    await stored(async () => (await nodeOf(page, 'N'))?.at?.y !== 300).toBe(true)
    await expect.poll(async () => Math.abs((await rectOf(topEl(page, 'N'))).y - seen.y)).toBeLessThan(2)
    expect(Math.abs((await rectOf(topEl(page, 'N'))).x - seen.x)).toBeLessThan(2)
  })

  test('the selection box keeps the corner it began from', async ({ page }) => {
    await openCanvas(page, [note('High', 300, 200, 0), note('Low', 300, 700, 1)])
    const high = await rectOf(topEl(page, 'High'))
    // From above the first note; scrolled down, the first is off the top and the box reaches the second.
    await page.mouse.move(high.x - 40, high.y - 40)
    await page.mouse.down()
    await page.mouse.move(high.x + 200, high.y + 200, { steps: 4 })
    const box = page.locator('[data-canvas-marquee]')
    const before = await rectOf(box)
    await page.mouse.wheel(0, 400)
    await expect.poll(async () => Math.round((await rectOf(box)).height - before.height)).toBe(400)
    await page.mouse.up()
    await expect(selected(page, 'High')).toHaveCount(1)
    await expect(selected(page, 'Low')).toHaveCount(1)
  })

  test('a card on a board stays under the pointer', async ({ page }) => {
    await openCanvas(page, [
      part('Jobs', 60, 80, 0, { form: 'grid', columns: [{ id: 'c1', name: 'Stage', options: ['Next', 'Later'] }] }),
      item('Paint', 'Jobs', 0, { cells: { c1: 'Next' } }),
      { id: 'B', parentId: null, order: 1, role: 'board', text: 'Board', at: { x: 500, y: 80 }, reads: 'Jobs', board: { lanes: 'c1' } },
    ])
    const card = page.locator('[data-board-card="Paint"]')
    const r = await rectOf(card)
    await page.mouse.move(r.x + r.width - 20, r.y + r.height / 2)
    await page.mouse.down()
    await page.mouse.move(r.x + r.width, r.y + r.height / 2 + 10, { steps: 4 })
    const ghost = page.locator('[data-board-ghost]')
    const held = await rectOf(ghost)
    await page.mouse.wheel(0, 60)
    await expect.poll(async () => Math.round((await rectOf(card)).y - r.y)).toBe(-60)
    await expect.poll(async () => Math.round((await rectOf(ghost)).y - held.y)).toBe(0)
    await page.mouse.up()
  })
})

test('a pinch: small wheel steps zoom as far as the fingers spread, and Safari’s gesture events zoom round the pointer', async ({ page }) => {
  await openCanvas(page, [note('N', 400, 300, 0)])
  const at = await rectOf(topEl(page, 'N'))
  await page.mouse.move(at.x, at.y)
  // As Chrome sends a pinch: Ctrl + wheel, a few pixels at a time.
  await page.keyboard.down('Control')
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, -4)
  await page.keyboard.up('Control')
  await expect(readout(page)).toHaveText('149%')

  const pinch = (type: string, scale: number) => page.locator('[data-map-canvas]').evaluate((el, [t, s, x, y]) => {
    const e = new Event(t as string, { bubbles: true, cancelable: true })
    el.querySelector('[data-canvas-top]')?.dispatchEvent(Object.assign(e, { scale: s, clientX: x, clientY: y }))
    return e.defaultPrevented
  }, [type, scale, at.x, at.y] as const)
  expect(await pinch('gesturestart', 1)).toBe(true)
  await pinch('gesturechange', 0.8)
  await pinch('gesturechange', 0.5)
  await expect(readout(page)).toHaveText('75%')
  const now = await rectOf(topEl(page, 'N'))
  expect(Math.abs(now.x - at.x)).toBeLessThan(2)
  expect(Math.abs(now.y - at.y)).toBeLessThan(2)
})

test.describe('on a Mac', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' })
      Object.defineProperty(navigator, 'userAgentData', { get: () => undefined })
    })
  })

  test('Ctrl-click leaves the selection as it is; ⌘-click adds to it', async ({ page }) => {
    await openCanvas(page, [note('One', 300, 200, 0), note('Two', 300, 400, 1)])
    const at = { position: { x: 4, y: 4 } }
    await topEl(page, 'One').click({ ...at, modifiers: ['Shift'] })
    await expect(selected(page, 'One')).toHaveCount(1)
    await topEl(page, 'Two').click({ ...at, modifiers: ['Control'] })
    await expect(selected(page, 'One')).toHaveCount(1)
    await expect(selected(page, 'Two')).toHaveCount(0)
    await topEl(page, 'Two').click({ ...at, modifiers: ['Meta'] })
    await expect(selected(page, 'Two')).toHaveCount(1)
    await expect(selected(page, 'One')).toHaveCount(1)
  })
})
