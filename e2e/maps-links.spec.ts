import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { drag, newestUndoStep, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapLink, MapNode } from '../src/models/maps/map-doc'

/**
 * Maps' lines (Maps phase 5) in a real browser, with trusted mouse: Link to…
 * and Arrow to… made by pointing on the canvas and by name in the outline,
 * one undo step each; one line a pair, none to itself; labels; the line's
 * ends at its items (at 100% and another zoom) and following a dragged part
 * every frame, a reorder, a push, a fold and an unfold; lit on pointing; the
 * line's menu; the outline's references; removing an item takes its lines.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

function mapRow(nodes: MapNode[], links: MapLink[] = [], extra: Partial<MapDoc> = {}) {
  return { id: 1, name: 'Links', sortOrder: 0, view: 'canvas', nodes, links, createdAt: AT, modifiedAt: AT, ...extra }
}

const part = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId: null, order, role: 'part', text: id, at: { x, y }, ...extra })
const note = (id: string, x: number, y: number, order: number): MapNode =>
  ({ id, parentId: null, order, role: 'item', text: id, at: { x, y } })
const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text: id, ...extra })

async function openMap(page: Page, nodes: MapNode[], links: MapLink[] = [], extra: Partial<MapDoc> = {}): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps: [mapRow(nodes, links, extra)], mapKinds: [] } })
  await page.evaluate(() => { for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}') })
  await page.goto('/#/maps')
  await page.locator('[data-map-canvas], [data-map-outline]').first().waitFor()
}

async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}
const storedLinks = async (page: Page) => (await storedMap(page)).links
const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })

const node = (page: Page, id: string) => page.locator(`[data-map-node="${id}"]`)
const head = (page: Page, id: string) => page.locator(`[data-canvas-box="${id}"] > header`)
const lineOf = (page: Page, id: string) => page.locator(`[data-map-link="${id}"]`)
const labelOf = (page: Page, id: string) => page.locator(`[data-map-link-label="${id}"]`)
const ctrlZ = (page: Page) => page.keyboard.press('Control+z')

async function pointIn(loc: Locator, fx = 0.5, fy = 0.5): Promise<{ x: number; y: number }> {
  const b = await loc.boundingBox()
  if (!b) throw new Error('not drawn')
  return { x: b.x + b.width * fx, y: b.y + b.height * fy }
}

/** A point on item `id`'s words (its text, not the row past it). */
async function onWords(page: Page, id: string): Promise<{ x: number; y: number }> {
  return pointIn(node(page, id).locator('[data-map-words]').first(), 0.3)
}

type Pt = { x: number; y: number }

/** Line `id`'s two ends, in page pixels, read off its drawn path and the canvas's scaled layer. */
async function lineEnds(page: Page, id: string): Promise<{ start: Pt; end: Pt; zoom: number }> {
  return page.evaluate((linkId) => {
    const world = document.querySelector<HTMLElement>('[data-canvas-world]')
    const path = document.querySelector(`[data-map-link="${linkId}"] path[data-line]`)
    if (!world || !path) throw new Error('no line')
    const o = world.getBoundingClientRect()
    const zoom = Number(/scale\(([\d.]+)\)/.exec(world.style.transform)?.[1] ?? 1)
    const n = (path.getAttribute('d') ?? '').match(/-?[\d.]+/g)?.map(Number) ?? []
    const at = (i: number) => ({ x: o.left + (n[i] ?? NaN) * zoom, y: o.top + (n[i + 1] ?? NaN) * zoom })
    return { start: at(0), end: at(6), zoom }
  }, id)
}

/** A point a fraction `t` along line `id`'s drawn path, in page pixels. */
async function lineMiddle(page: Page, id: string, t = 0.5): Promise<Pt> {
  // Drawn once its ends are measured.
  await expect(page.locator(`[data-map-link="${id}"] path[data-line]`).first()).toHaveAttribute('d', /^M/)
  return page.evaluate(([linkId, f]) => {
    const world = document.querySelector<HTMLElement>('[data-canvas-world]')
    const path = document.querySelector<SVGPathElement>(`[data-map-link="${linkId}"] path[data-line]`)
    if (!world || !path) throw new Error('no line')
    const o = world.getBoundingClientRect()
    const zoom = Number(/scale\(([\d.]+)\)/.exec(world.style.transform)?.[1] ?? 1)
    const p = path.getPointAtLength(path.getTotalLength() * Number(f))
    return { x: o.left + p.x * zoom, y: o.top + p.y * zoom }
  }, [id, t] as const)
}

/** Where a line leaves item `id`: past its words' last line, at its middle; and where one lands on it: before its first glyph. */
async function anchorsOf(page: Page, id: string): Promise<{ past: Pt; before: Pt; left: number; right: number; mid: number }> {
  return page.evaluate((nodeId) => {
    const el = document.querySelector(`[data-map-node="${nodeId}"]`)
    const words = el?.querySelector('[data-map-words]')
    if (!el || !words) throw new Error('no node')
    const range = document.createRange()
    range.selectNodeContents(words)
    const lines = [...range.getClientRects()]
    const last = lines.at(-1) ?? words.getBoundingClientRect()
    const first = lines[0] ?? words.getBoundingClientRect()
    const glyph = (el.firstElementChild ?? el).getBoundingClientRect()
    const box = el.getBoundingClientRect()
    return {
      past: { x: last.right, y: last.top + last.height / 2 },
      before: { x: glyph.left, y: first.top + first.height / 2 },
      left: box.left,
      right: box.right,
      mid: box.top + box.height / 2,
    }
  }, id)
}

/** The line from item `from` to item `to` runs from past `from`'s words to before `to`'s first glyph. */
async function expectTied(page: Page, linkId: string, from: string, to: string): Promise<void> {
  // Its ends are drawn a frame after what they sit at.
  await expect(async () => {
    const { start, end, zoom } = await lineEnds(page, linkId)
    const a = await anchorsOf(page, from)
    const b = await anchorsOf(page, to)
    expect(Math.abs(start.x - (a.past.x + 7 * zoom))).toBeLessThan(1.5)
    expect(Math.abs(start.y - a.past.y)).toBeLessThan(1.5)
    expect(Math.abs(end.x - (b.before.x - 5 * zoom))).toBeLessThan(1.5)
    expect(Math.abs(end.y - b.before.y)).toBeLessThan(1.5)
  }).toPass({ timeout: 5000 })
}

/** Picks `entry` in item `id`'s menu (right-click on its words). */
async function itemMenu(page: Page, id: string, entry: string): Promise<void> {
  const p = await onWords(page, id)
  await page.mouse.click(p.x, p.y, { button: 'right' })
  if (entry === 'Connect to…' || entry === 'Arrow to…') await page.getByRole('menuitem', { name: 'Connect', exact: true }).click()
  await page.getByRole('menuitem', { name: entry }).click()
}

/** Points at item `id` and clicks it: the end of a line being made. */
async function pickItem(page: Page, id: string): Promise<void> {
  const p = await onWords(page, id)
  await page.mouse.move(p.x - 20, p.y, { steps: 2 })
  await page.mouse.move(p.x, p.y, { steps: 3 })
  await expect(node(page, id)).toHaveAttribute('data-link-candidate', '')
  await page.mouse.click(p.x, p.y)
}

const twoParts = () => [
  part('A', 40, 40, 0), item('a1', 'A', 0), item('a2', 'A', 1),
  part('B', 600, 40, 1), item('b1', 'B', 0), item('b2', 'B', 1),
]

test('Link to… by pointing on the canvas: a rubber line, the line left selected, a double-click labels it, one undo step', async ({ page }) => {
  await openMap(page, twoParts())
  await itemMenu(page, 'a1', 'Connect to…')
  await expect(page.locator('[data-map-canvas]')).toHaveAttribute('data-linking', '')
  const p = await onWords(page, 'b1')
  await page.mouse.move(p.x - 100, p.y + 60, { steps: 4 })
  await expect.poll(() => page.locator('[data-map-link-rubber]').getAttribute('d')).toMatch(/^M/)
  await pickItem(page, 'b1')
  // No label field by itself; the line is selected.
  const field = page.getByRole('textbox', { name: 'Label' })
  await expect(field).toHaveCount(0)
  await expect(lineOf(page, 'l1')).toHaveAttribute('data-selected', '')
  const m = await lineMiddle(page, 'l1')
  await page.mouse.dblclick(m.x, m.y)
  await expect(field).toBeFocused()
  await page.keyboard.type('blocks')
  await page.keyboard.press('Enter')
  await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'a1', to: 'b1', label: 'blocks' }])
  expect(await newestUndoStep(page)).toBe('Connected “a1” to “b1”')
  await expect(labelOf(page, 'l1')).toHaveText('blocks')
  await expectTied(page, 'l1', 'a1', 'b1')
  // A cross-link: dashed, a dot at both ends.
  await expect(lineOf(page, 'l1').locator('[data-end]')).toHaveCount(1)

  await page.getByRole('region', { name: 'Maps' }).focus()
  await ctrlZ(page)
  await stored(() => storedLinks(page)).toEqual([])
  await expect(lineOf(page, 'l1')).toHaveCount(0)
})

test('Arrow to…: a head at its end; one line a pair (the other way too), none to itself; Esc lets go', async ({ page }) => {
  await openMap(page, twoParts())
  await itemMenu(page, 'a1', 'Arrow to…')
  await pickItem(page, 'b1')
  await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'a1', to: 'b1', arrow: true }])
  expect(await newestUndoStep(page)).toBe('Drew an arrow from “a1” to “b1”')
  await expect(lineOf(page, 'l1').locator('[data-head]')).toHaveAttribute('d', /^M/)

  // b1 → a1 again: refused, said so.
  await itemMenu(page, 'b1', 'Connect to…')
  const p = await onWords(page, 'a1')
  await page.mouse.move(p.x, p.y, { steps: 3 })
  await expect(node(page, 'a1')).not.toHaveAttribute('data-link-candidate', '')
  await page.mouse.click(p.x, p.y)
  await expect(page.getByText('“b1” and “a1” are already connected.')).toBeVisible()
  // To itself: nothing.
  await itemMenu(page, 'a2', 'Connect to…')
  await page.mouse.click((await onWords(page, 'a2')).x, (await onWords(page, 'a2')).y)
  // Esc lets go of one being made.
  await itemMenu(page, 'a2', 'Connect to…')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-map-canvas]')).not.toHaveAttribute('data-linking', '')
  expect(await storedLinks(page)).toHaveLength(1)
})

test('a line’s ends sit at its items at 100% and at 50%, and after a pan', async ({ page }) => {
  await openMap(page, twoParts(), [{ id: 'l1', from: 'a2', to: 'b1', label: 'x' }])
  await expectTied(page, 'l1', 'a2', 'b1')
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom out' }).click()
  await expect(page.locator('[data-canvas-zoom-value]')).toHaveText('50%')
  await expectTied(page, 'l1', 'a2', 'b1')
  const vp = await page.locator('[data-map-canvas]').boundingBox()
  if (!vp) throw new Error('not drawn')
  await drag(page, { x: vp.x + 900, y: vp.y + 700 }, { x: vp.x + 820, y: vp.y + 620 })
  await expectTied(page, 'l1', 'a2', 'b1')
})

test('a line follows a dragged part on every frame and after the drop, and after a reorder', async ({ page }) => {
  await openMap(page, twoParts(), [{ id: 'l1', from: 'a1', to: 'b2' }])
  await expectTied(page, 'l1', 'a1', 'b2')
  const from = await pointIn(head(page, 'B'), 0.3)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x, from.y + 8, { steps: 2 })
  for (const [dx, dy] of [[-60, 120], [-120, 260], [-160, 300]]) {
    await page.mouse.move(from.x + (dx ?? 0), from.y + (dy ?? 0), { steps: 3 })
    // Mid-drag: the line's end is on b2 as it is drawn now (moved by the drag's transform).
    await expectTied(page, 'l1', 'a1', 'b2')
  }
  await page.mouse.up()
  await stored(async () => (await storedMap(page)).nodes.find((n) => n.id === 'B')?.at).toEqual({ x: 440, y: 340 })
  await expect.poll(() => page.locator('[data-canvas-top="B"]').evaluate((el) => getComputedStyle(el).transform)).toBe('none')
  await expectTied(page, 'l1', 'a1', 'b2')

  // b2 dragged above b1: the line goes with it.
  await drag(page, await pointIn(node(page, 'b2'), 0.5), await pointIn(node(page, 'b1'), 0.5, 0.1))
  await stored(async () => (await storedMap(page)).nodes.filter((n) => n.parentId === 'B').sort((a, b) => a.order - b.order).map((n) => n.id)).toEqual(['b2', 'b1'])
  await expectTied(page, 'l1', 'a1', 'b2')
})

test('a line follows a part pushed by a growing neighbor', async ({ page }) => {
  await openMap(page, [
    part('A', 40, 40, 0), item('a1', 'A', 0),
    part('C', 40, 160, 1), item('c1', 'C', 0),
    note('N', 700, 300, 2),
  ], [{ id: 'l1', from: 'N', to: 'c1' }])
  await expect(lineOf(page, 'l1').locator('path[data-line]').first()).toHaveAttribute('d', /^M/)
  const before = await lineEnds(page, 'l1')
  await node(page, 'a1').locator('[data-map-words]').click()
  await page.keyboard.press('End')
  for (const word of ['one', 'two', 'three']) {
    await page.keyboard.press('Enter')
    await page.keyboard.type(word)
  }
  await page.keyboard.press('Escape')
  await stored(async () => (await storedMap(page)).nodes.find((n) => n.id === 'C')?.at?.y).toBeGreaterThan(160)
  // After the last push and its glide: the end is on c1 where it now is.
  await expect.poll(async () => {
    const pushed = ((await storedMap(page)).nodes.find((n) => n.id === 'C')?.at?.y ?? 160) - 160
    return Math.round((await lineEnds(page, 'l1')).end.y - before.end.y) - pushed
  }).toBe(0)
  await expect.poll(async () => {
    const { end, zoom } = await lineEnds(page, 'l1')
    // The note is to the right: the line lands past c1's words.
    const b = await anchorsOf(page, 'c1')
    return Math.abs(end.y - b.past.y) < 1.5 && Math.abs(end.x - (b.past.x + 7 * zoom)) < 1.5
  }).toBe(true)
})

test('an end folded away lands on the box; both ends in one folded box draw nothing; unfolding puts it back', async ({ page }) => {
  await openMap(page, [...twoParts(), part('S', 600, 300, 2), item('s1', 'S', 0)], [
    { id: 'l1', from: 'a1', to: 'b2' },
    { id: 'l2', from: 'b1', to: 'b2' },
  ])
  await head(page, 'B').getByRole('button', { name: 'Collapse' }).click()
  await stored(async () => (await storedMap(page)).nodes.find((n) => n.id === 'B')?.folded).toBe(true)
  await expect.poll(async () => {
    const { end, zoom } = await lineEnds(page, 'l1')
    const box = await page.locator('[data-canvas-box="B"]').boundingBox()
    const h = await head(page, 'B').boundingBox()
    return !!box && !!h && Math.abs(end.x - (box.x - 3 * zoom)) < 1.5 && Math.abs(end.y - (h.y + h.height / 2)) < 1.5
  }).toBe(true)
  await expect(lineOf(page, 'l2')).toBeHidden()
  await head(page, 'B').getByRole('button', { name: 'Expand' }).click()
  await expect(lineOf(page, 'l2')).toBeVisible()
  await expect.poll(async () => {
    try { await expectTied(page, 'l1', 'a1', 'b2'); return true } catch { return false }
  }).toBe(true)
})

test('pointing at an item lights its lines and their ends and quiets the rest; pointing at a label lights that line', async ({ page }) => {
  await openMap(page, twoParts(), [
    { id: 'l1', from: 'a1', to: 'b1', label: 'one' },
    { id: 'l2', from: 'a2', to: 'b2', label: 'two' },
  ])
  const layer = page.locator('[data-map-links]')
  await expect(layer).not.toHaveAttribute('data-hot', '')
  const p = await onWords(page, 'a1')
  await page.mouse.move(p.x, p.y, { steps: 2 })
  await expect(layer).toHaveAttribute('data-hot', '')
  await expect(lineOf(page, 'l1')).toHaveAttribute('data-lit', '')
  await expect(lineOf(page, 'l2')).not.toHaveAttribute('data-lit', '')
  await expect(node(page, 'b1')).toHaveAttribute('data-link-end', '')
  await expect(node(page, 'b2')).not.toHaveAttribute('data-link-end', '')
  // Once its fade has run.
  await expect.poll(() => lineOf(page, 'l2').evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(0.5)

  const q = await pointIn(labelOf(page, 'l2'))
  await page.mouse.move(q.x, q.y, { steps: 3 })
  await expect(lineOf(page, 'l2')).toHaveAttribute('data-lit', '')
  await expect(lineOf(page, 'l1')).not.toHaveAttribute('data-lit', '')
  await expect(node(page, 'a2')).toHaveAttribute('data-link-end', '')

  const vp = await page.locator('[data-map-canvas]').boundingBox()
  if (!vp) throw new Error('not drawn')
  await page.mouse.move(vp.x + 1000, vp.y + 700, { steps: 2 })
  await expect(layer).not.toHaveAttribute('data-hot', '')
})

test('the line’s menu: Edit label…, Ends › One end and back, Remove — each one step', async ({ page }) => {
  await openMap(page, twoParts(), [{ id: 'l1', from: 'a1', to: 'b1', label: 'one' }])
  await labelOf(page, 'l1').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Ends' }).click()
  await page.getByRole('menuitemradio', { name: 'One end' }).click()
  // The head joins the line as it is drawn: dashed stays dashed.
  await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'a1', to: 'b1', label: 'one', arrow: true, style: 'dashed' }])
  expect(await newestUndoStep(page)).toBe('Gave the line between “a1” and “b1” a head at its end')

  // A click on the label edits it; a click off keeps what was typed.
  await labelOf(page, 'l1').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('first')
  const vp = await page.locator('[data-map-canvas]').boundingBox()
  if (!vp) throw new Error('not drawn')
  await page.mouse.click(vp.x + 1000, vp.y + 750)
  await stored(async () => (await storedLinks(page))[0]?.label).toBe('first')
  await expect(labelOf(page, 'l1')).toHaveText('first')

  await labelOf(page, 'l1').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Ends' }).click()
  await page.getByRole('menuitemradio', { name: 'None' }).click()
  await stored(async () => (await storedLinks(page))[0]).toEqual({ id: 'l1', from: 'a1', to: 'b1', label: 'first' })

  await labelOf(page, 'l1').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Remove' }).click()
  await stored(() => storedLinks(page)).toEqual([])
  expect(await newestUndoStep(page)).toBe('Removed the line between “a1” and “b1”')
  await page.getByRole('region', { name: 'Maps' }).focus()
  await ctrlZ(page)
  await stored(() => storedLinks(page)).toHaveLength(1)
})

test('removing an item takes its lines; Ctrl+Z brings both back, drawn', async ({ page }) => {
  await openMap(page, twoParts(), [{ id: 'l1', from: 'a1', to: 'b1' }])
  await itemMenu(page, 'b1', 'Remove')
  await stored(() => storedLinks(page)).toEqual([])
  await expect(lineOf(page, 'l1')).toHaveCount(0)
  await page.getByRole('region', { name: 'Maps' }).focus()
  await ctrlZ(page)
  await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'a1', to: 'b1' }])
  await expect(lineOf(page, 'l1')).toBeVisible()
  await expectTied(page, 'l1', 'a1', 'b1')
})

test('by keyboard on the canvas: Shift+F10 › Link to… picks by name; the item’s Links reach the line', async ({ page }) => {
  await openMap(page, twoParts())
  await node(page, 'a1').locator('[data-map-words]').click()
  await page.keyboard.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Connect', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Connect to…' }).click()
  await page.keyboard.type('b2')
  await page.keyboard.press('Enter')
  await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'a1', to: 'b2' }])
  await expect(lineOf(page, 'l1')).toHaveAttribute('data-selected', '')

  await node(page, 'a1').locator('[data-map-words]').click()
  await page.keyboard.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Connect', exact: true }).click()
  await page.getByRole('menuitem', { name: 'b2' }).click()
  await page.getByRole('menu', { name: 'b2' }).getByRole('menuitem', { name: 'Remove' }).click()
  await stored(() => storedLinks(page)).toEqual([])
})

test('the outline shows lines as references; Enter or a click goes to the other end, unfolding its parents', async ({ page }) => {
  await openMap(page, [
    part('A', 40, 40, 0), item('a1', 'A', 0),
    part('B', 600, 40, 1, { folded: true }), item('b1', 'B', 0),
    part('C', 40, 300, 2), item('c1', 'C', 0),
  ], [
    { id: 'l1', from: 'a1', to: 'b1', label: 'blocks' },
    { id: 'l2', from: 'c1', to: 'a1', arrow: true },
  ], { view: 'outline' })
  const ref = (linkId: string, at: string) => page.locator(`[data-outline-ref="${linkId}"][data-ref-at="${at}"]`)
  await expect(ref('l1', 'a1')).toHaveText('blocks · b1')
  // An arrow shows where it starts, not where it lands.
  await expect(ref('l2', 'c1')).toHaveText('a1')
  await expect(ref('l2', 'a1')).toHaveCount(0)

  // Keyboard: past the words' end → the reference; Enter → b1, its part unfolded, the caret in it.
  const a1 = page.locator('[data-outline-field="a1"]')
  await a1.click()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowRight')
  await expect(ref('l1', 'a1')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-outline-field="b1"]')).toBeFocused()
  await stored(async () => (await storedMap(page)).nodes.find((n) => n.id === 'B')?.folded).toBeUndefined()
  // The cross-link shows at its other end too; a click goes back.
  await ref('l1', 'b1').click()
  await expect(a1).toBeFocused()

  // Its menu by keyboard: Ends › One end.
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Ends' }).click()
  await page.getByRole('menuitemradio', { name: 'One end' }).click()
  await stored(async () => (await storedLinks(page)).find((l) => l.id === 'l1')?.arrow).toBe(true)
  await expect(ref('l1', 'b1')).toHaveCount(0)
})

test('a label on a line with no head offers the arrow, either way: on the canvas and from an outline line’s own end; one step', async ({ page }) => {
  await openMap(page, twoParts(), [{ id: 'l1', from: 'a1', to: 'b1' }, { id: 'l2', from: 'a2', to: 'b2', arrow: true, label: 'then' }])
  const field = page.getByRole('textbox', { name: 'Label' })
  const offers = page.locator('[data-line-arrow-from]')
  const p = await lineMiddle(page, 'l1')
  await page.mouse.dblclick(p.x, p.y)
  await expect(field).toBeFocused()
  // Nothing to say while it has no label.
  await expect(offers).toHaveCount(0)
  await page.keyboard.type('depends on')
  await expect(offers).toHaveCount(2)
  await expect(offers.first()).toHaveAccessibleName('Arrow from a1 to b1')
  await expect(offers.last()).toHaveAccessibleName('Arrow from b1 to a1')
  // By keyboard: Tab to the second, Enter.
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(offers.last()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(field).toHaveCount(0)
  await stored(async () => (await storedLinks(page))[0]).toEqual({ id: 'l1', from: 'b1', to: 'a1', label: 'depends on', arrow: true, style: 'dashed' })
  expect(await newestUndoStep(page)).toBe('Made an arrow from “b1” to “a1”')
  await page.keyboard.press('Control+z')
  await stored(async () => (await storedLinks(page))[0]).toEqual({ id: 'l1', from: 'a1', to: 'b1' })

  // An arrow is one way already.
  await labelOf(page, 'l2').click()
  await expect(field).toHaveValue('then')
  await expect(offers).toHaveCount(0)
  await page.keyboard.press('Escape')

  // In the outline, from the line at its far end: the arrow that starts there comes first.
  await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Outline' }).click()
  await page.locator('[data-outline-ref="l1"][data-ref-at="b1"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /label…$/ }).click()
  await page.keyboard.type('depends on')
  await expect(offers.first()).toHaveAccessibleName('Arrow from b1 to a1')
  await offers.first().click()
  await stored(async () => (await storedLinks(page))[0]).toEqual({ id: 'l1', from: 'b1', to: 'a1', label: 'depends on', arrow: true, style: 'dashed' })
  await expect(page.locator('[data-outline-ref="l1"]')).toHaveCount(1)
})

test('Link to… in the outline: picked by name, the label typed, one undo step; typing in the line still works', async ({ page }) => {
  await openMap(page, [part('A', 40, 40, 0), item('a1', 'A', 0), item('a2', 'A', 1), part('B', 600, 40, 1), item('b1', 'B', 0)], [], { view: 'outline' })
  await page.locator('[data-outline-field="a1"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Connect', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Connect to…' }).click()
  // The item itself and the part it is in are not offered; another part is.
  const picker = page.locator('[data-map-link-picker]')
  await expect(picker.getByRole('option')).toHaveText(['a2', 'B', 'b1'])
  await page.keyboard.type('b1')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Label' })).toBeFocused()
  await page.keyboard.type('needs')
  await page.keyboard.press('Enter')
  await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'a1', to: 'b1', label: 'needs' }])
  expect(await newestUndoStep(page)).toBe('Connected “a1” to “b1”')
  await expect(page.locator('[data-outline-ref="l1"][data-ref-at="a1"]')).toHaveText('needs · b1')

  // Typing in the line with a reference after it.
  const a1 = page.locator('[data-outline-field="a1"]')
  await a1.click()
  await page.keyboard.press('End')
  await page.keyboard.type(' more')
  await expect(a1).toHaveValue('a1 more')

  // One undo at a time: the undo store drops a Ctrl+Z pressed while the one before is still writing.
  await page.keyboard.press('Control+z')
  await expect(a1).toHaveValue('a1')
  await page.keyboard.press('Control+z')
  await stored(() => storedLinks(page)).toEqual([])
})
