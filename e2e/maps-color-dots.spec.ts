import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { newestUndoStep, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapLink, MapNode } from '../src/models/maps/map-doc'

/**
 * A part's and a note's color, and a line drawn by dragging from an item's
 * dot, on the canvas in a real browser with a trusted mouse: Color › (one
 * undo step, Same as type), a type's tint unchanged, a part's wash in the
 * light print copy; the dot shown without moving anything, a drag making a
 * link (Shift: an arrow) with its label open, letting go elsewhere or Esc
 * making nothing, the pair already joined refused, at other zooms and into a
 * nested box.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const KINDS = [
  { id: 1, name: 'Question', icon: 'question', color: '#5b8def', sortOrder: 0 },
  { id: 2, name: 'Option', icon: 'option', color: '#9a9a9a', sortOrder: 1 },
]

const part = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId: null, order, role: 'part', text: id, at: { x, y }, ...extra })
const note = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId: null, order, role: 'item', text: id, at: { x, y }, ...extra })
const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })

const SAMPLE: MapNode[] = [
  part('P', 80, 80, 0),
  item('a', 'P', 0),
  item('b', 'P', 1),
  part('Q', 520, 80, 1, { kindId: 1 }),
  { id: 'O', parentId: 'Q', order: 0, role: 'part', text: 'O', kindId: 2 },
  item('o1', 'O', 0),
  note('N1', 80, 380, 2),
  note('N2', 340, 380, 3, { kindId: 1 }),
  item('u1', null, 4),
]

async function openCanvas(page: Page, { links = [], zoom }: { links?: MapLink[]; zoom?: number } = {}): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Plan', sortOrder: 0, view: 'canvas', nodes: SAMPLE, links, createdAt: AT, modifiedAt: AT }], mapKinds: KINDS },
  })
  await page.evaluate((z) => {
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
    localStorage.setItem('todo2-maps-view-1', JSON.stringify({ x: 0, y: 0, zoom: z ?? 1 }))
  }, zoom)
  await page.goto('/#/maps')
  await page.locator('[data-map-canvas]').waitFor()
}

async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}
const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })
const nodeOf = async (page: Page, id: string) => (await storedMap(page)).nodes.find((n) => n.id === id)
const linksOf = async (page: Page) => (await storedMap(page)).links

const noteEl = (page: Page, id: string) => page.locator(`[data-canvas-note="${id}"]`)
const boxEl = (page: Page, id: string) => page.locator(`[data-canvas-box="${id}"]`)
const itemEl = (page: Page, id: string) => page.locator(`[data-canvas-item="${id}"]`)
/** The handle on `side` of the node pointed at (an Unsorted line has its left one only, at the strip's edge). */
const handle = (page: Page, side = 'right') => page.locator(`[data-map-link-handle][data-side="${side}"]:not([hidden])`)

/** Picks `choice` under Color in the menu `target` opens on a right-click. */
async function colorFromMenu(page: Page, target: Locator, choice: string): Promise<void> {
  await target.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Color' }).click()
  await page.getByRole('menuitemradio', { name: choice }).click()
}

test.describe('a color of its own', () => {
  test('a note and a part: Color › stores it, draws it, one undo step; Same as type takes it back to the type’s', async ({ page }) => {
    await openCanvas(page)
    // A note with a type and no color of its own is drawn in its type's tint, as before.
    expect(await noteEl(page, 'N2').getAttribute('style')).toContain('color-mix(in srgb, #5b8def 24%, var(--color-surface-high))')
    await expect(noteEl(page, 'N1')).not.toHaveAttribute('style', /color-mix/)

    await colorFromMenu(page, noteEl(page, 'N1'), 'Rose')
    await stored(async () => (await nodeOf(page, 'N1'))?.color).toBe('#e07a9a')
    await expect(noteEl(page, 'N1')).toHaveAttribute('style', /#e07a9a 24%/)
    expect(await newestUndoStep(page)).toBe('Changed the color of “N1”')
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'N1'))?.color).toBeUndefined()

    // A plain part: no wash until it has a color; a typed part: its type's wash by default.
    await expect(boxEl(page, 'P')).not.toHaveAttribute('data-tinted', '')
    await expect(boxEl(page, 'Q')).toHaveAttribute('data-tinted', '')
    await colorFromMenu(page, boxEl(page, 'P').locator('> header'), 'Teal')
    await stored(async () => (await nodeOf(page, 'P'))?.color).toBe('#7ec4bc')
    await expect(boxEl(page, 'P')).toHaveAttribute('style', /--part-tint: ?#7ec4bc/)

    await colorFromMenu(page, boxEl(page, 'Q').locator('> header'), 'Amber')
    await stored(async () => (await nodeOf(page, 'Q'))?.color).toBe('#e9a23b')
    await colorFromMenu(page, boxEl(page, 'Q').locator('> header'), 'Same as type')
    await stored(async () => (await nodeOf(page, 'Q'))?.color).toBeUndefined()
    await expect(boxEl(page, 'Q')).toHaveAttribute('style', /--part-tint: ?#5b8def/)
  })

  test('not for an item in a stack; several selected are colored in one step', async ({ page }) => {
    await openCanvas(page)
    await itemEl(page, 'a').click({ button: 'right' })
    await expect(page.getByRole('menuitem', { name: 'Type' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Color' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    await noteEl(page, 'N1').click({ modifiers: ['Shift'] })
    await noteEl(page, 'N2').click({ modifiers: ['Shift'] })
    await colorFromMenu(page, noteEl(page, 'N2'), 'Violet')
    await stored(async () => [(await nodeOf(page, 'N1'))?.color, (await nodeOf(page, 'N2'))?.color]).toEqual(['#a78bfa', '#a78bfa'])
    expect(await newestUndoStep(page)).toBe('Changed the color of 2 items')
  })

  test('the light print copy carries a part’s color', async ({ page }) => {
    await openCanvas(page)
    await colorFromMenu(page, boxEl(page, 'P').locator('> header'), 'Teal')
    await stored(async () => (await nodeOf(page, 'P'))?.color).toBe('#7ec4bc')
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
    const copy = page.locator('[data-map-print] [data-canvas-box="P"]')
    await expect(copy).toHaveAttribute('data-tinted', '')
    await expect(copy).toHaveAttribute('style', /--part-tint: ?#7ec4bc/)
    const plain = page.locator('[data-map-print] [data-canvas-box="Q"]')
    expect(await copy.evaluate((el) => getComputedStyle(el).borderTopColor)).not.toBe(await plain.evaluate((el) => getComputedStyle(el).borderTopColor))
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  })
})

/** Presses `from`'s handle on `side` (hovered first) and drags to the middle of `to`; returns the release (Shift held when `shift`). */
async function dragFromDot(page: Page, from: Locator, to: Locator | { x: number; y: number }, shift = false, side = 'right'): Promise<() => Promise<void>> {
  await from.hover({ position: { x: 6, y: 6 }, force: true })
  await expect(handle(page, side)).toBeVisible()
  const h = await handle(page, side).boundingBox()
  if (!h) throw new Error('no dot')
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
  await page.mouse.down()
  await page.mouse.move(h.x + 30, h.y + 24, { steps: 4 })
  const t = 'x' in to ? to : await to.boundingBox().then((b) => (b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : { x: 0, y: 0 }))
  await page.mouse.move(t.x, t.y, { steps: 10 })
  if (shift) await page.keyboard.down('Shift')
  return async () => {
    await page.mouse.up()
    if (shift) await page.keyboard.up('Shift')
  }
}

test.describe('a line dragged from an item’s dot', () => {
  test('pointing shows the handles without moving anything; a drag makes a link from that side, left selected with no label field, one step; the item stays put', async ({ page }) => {
    await openCanvas(page)
    // (The part's + line, shown while it is pointed at, is not its size: the push never measures it.)
    const size = () => boxEl(page, 'P').evaluate((el: HTMLElement) => `${el.offsetWidth}x${el.offsetHeight - (el.querySelector<HTMLElement>('[data-canvas-add]')?.offsetHeight ?? 0)}`)
    const places = async () => JSON.stringify((await storedMap(page)).nodes.map((n) => [n.id, n.parentId, n.at ?? null]))
    const before = [await size(), await places()]
    await expect(page.locator('[data-map-link-handle]:not([hidden])')).toHaveCount(0)
    await itemEl(page, 'a').hover({ position: { x: 6, y: 6 } })
    await expect(handle(page)).toBeVisible()
    // An item in a part: a handle at each end.
    await expect(page.locator('[data-map-link-handle]:not([hidden])')).toHaveCount(2)
    await expect(handle(page)).toHaveAttribute('data-tooltip', 'Drag to connect · Shift for an arrow')
    expect([await size(), await places()]).toEqual(before)

    const release = await dragFromDot(page, itemEl(page, 'a'), noteEl(page, 'N1'))
    await expect(noteEl(page, 'N1')).toHaveAttribute('data-link-candidate', '')
    await release()
    await stored(() => linksOf(page)).toEqual([{ id: 'l1', from: 'a', to: 'N1', fromSide: 'right' }])
    expect(await newestUndoStep(page)).toBe('Connected “a” to “N1”')
    // No label field by itself: the line is left selected, its bar at hand.
    await expect(page.getByRole('dialog', { name: 'Line label' })).toHaveCount(0)
    await expect(page.locator('[data-map-link="l1"]')).toHaveAttribute('data-selected', '')
    await expect(page.getByRole('toolbar', { name: 'Line' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('toolbar', { name: 'Line' })).toBeHidden()
    await expect(page.locator('[data-map-link="l1"]')).toBeVisible()
    expect(await places()).toEqual(before[1])

    // The item itself still drags as it did: into Unsorted.
    const strip = await page.getByRole('group', { name: 'Unsorted' }).boundingBox()
    const at = await page.locator('[data-map-words="b"]').boundingBox()
    if (!strip || !at) throw new Error('not drawn')
    await page.mouse.move(at.x + 2, at.y + at.height / 2)
    await page.mouse.down()
    await page.mouse.move(at.x + 2, at.y + at.height / 2 + 8, { steps: 2 })
    await page.mouse.move(strip.x + strip.width / 2, strip.y + strip.height - 10, { steps: 12 })
    await page.mouse.up()
    await stored(async () => (await nodeOf(page, 'b'))?.parentId).toBeNull()
  })

  test('Shift at the release makes an arrow; letting go on the empty canvas, or Esc, makes nothing', async ({ page }) => {
    await openCanvas(page)
    let release = await dragFromDot(page, itemEl(page, 'b'), noteEl(page, 'N2'), true)
    await release()
    await stored(() => linksOf(page)).toEqual([{ id: 'l1', from: 'b', to: 'N2', arrow: true, fromSide: 'right' }])
    await expect(page.getByRole('dialog', { name: 'Arrow label' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    release = await dragFromDot(page, itemEl(page, 'a'), { x: 1000, y: 700 })
    await release()
    release = await dragFromDot(page, itemEl(page, 'a'), noteEl(page, 'N1'))
    await page.keyboard.press('Escape')
    await release()
    await page.waitForTimeout(300)
    expect(await linksOf(page)).toHaveLength(1)
    await expect(page.locator('[data-map-link-rubber]')).toHaveAttribute('d', '')
  })

  test('with the label opened and closed by Esc the focus is nowhere: the first Ctrl+Z still takes the line back', async ({ page }) => {
    await openCanvas(page)
    const release = await dragFromDot(page, itemEl(page, 'a'), noteEl(page, 'N1'))
    await release()
    await stored(() => linksOf(page)).toHaveLength(1)
    // The selected line's label, by Enter.
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog', { name: 'Line label' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Line label' })).toBeHidden()
    await page.keyboard.press('Control+z')
    await stored(() => linksOf(page)).toEqual([])
  })

  test('the pair already joined is refused as before; an item with a line starts another from its handle', async ({ page }) => {
    await openCanvas(page, { links: [{ id: 'l1', from: 'a', to: 'N1' }] })
    let release = await dragFromDot(page, itemEl(page, 'a'), noteEl(page, 'N1'))
    await release()
    await expect(page.getByText('“a” and “N1” are already connected.')).toBeVisible()
    release = await dragFromDot(page, itemEl(page, 'a'), noteEl(page, 'N2'))
    await release()
    await stored(() => linksOf(page)).toEqual([{ id: 'l1', from: 'a', to: 'N1' }, { id: 'l2', from: 'a', to: 'N2', fromSide: 'right' }])
  })

  for (const zoom of [0.5, 1.5]) {
    test(`at ${zoom * 100}%: from an Unsorted line into a nested box's item`, async ({ page }) => {
      await openCanvas(page, { zoom })
      const release = await dragFromDot(page, page.locator('[data-map-node="u1"]'), itemEl(page, 'o1'), false, 'left')
      await release()
      await stored(() => linksOf(page)).toEqual([{ id: 'l1', from: 'u1', to: 'o1', fromSide: 'left' }])
    })
  }
})
