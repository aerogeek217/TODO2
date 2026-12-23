import { expect, test, type Locator, type Page } from '@playwright/test'
import { menuRow } from './fixtures/maps-menu'
import { readStores, writeStores } from './fixtures/db'
import { drag, newestUndoStep, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'
import { outlineRows } from '../src/utils/maps/outline'

/**
 * Maps' canvas (Maps phase 4) in a real browser, with trusted mouse drags:
 * placing parts and notes, reordering a stack, items in and out of parts and
 * Unsorted, a growing part pushing its neighbors (and one undo putting back
 * both), notes that overlap, Group into a part, pan and zoom, the drawing
 * switch, typing a part's items, and the outline's order following the canvas.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const GAP = 16

const KINDS = [
  { id: 1, name: 'Question', icon: 'question', color: '#5b8def', sortOrder: 0 },
  { id: 2, name: 'Option', icon: 'option', color: '#9a9a9a', sortOrder: 1 },
]

function mapRow(nodes: MapNode[], extra: Partial<MapDoc> = {}) {
  return { id: 1, name: 'Canvas', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: AT, modifiedAt: AT, ...extra }
}

const part = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId: null, order, role: 'part', text: id, at: { x, y }, ...extra })
const note = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId: null, order, role: 'item', text: id, at: { x, y }, ...extra })
const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text: id, ...extra })

async function openCanvas(page: Page, nodes: MapNode[], extra: Partial<MapDoc> = {}): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps: [mapRow(nodes, extra)], mapKinds: KINDS } })
  await page.evaluate(() => { for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}') })
  await page.goto('/#/maps')
  await page.locator('[data-map-canvas], [data-map-outline]').first().waitFor()
}

async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}

async function nodeOf(page: Page, id: string): Promise<MapNode | undefined> {
  return (await storedMap(page)).nodes.find((n) => n.id === id)
}

const placeOf = async (page: Page, id: string) => (await nodeOf(page, id))?.at
const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })

const topEl = (page: Page, id: string) => page.locator(`[data-canvas-top="${id}"]`)
const head = (page: Page, id: string) => page.locator(`[data-canvas-box="${id}"] > header`)
const line = (page: Page, id: string) => page.locator(`[data-map-node="${id}"]`)

test('a comparison adds and removes options down to zero, with undo', async ({ page }) => {
  await openCanvas(page, [
    { ...part('Where', 80, 100, 0), form: 'comparison' },
    item('Park', 'Where', 0, { role: 'part', kindId: 2 }), item('Hall', 'Where', 1, { role: 'part', kindId: 2 }),
    item('Rent', 'Hall', 0, { notes: 'Double check' }),
  ])
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Add option').click()
  await expect(page.locator('[data-canvas-field="n1"]')).toBeFocused()
  await page.keyboard.type('Garden')
  await page.keyboard.press('Escape')
  await expect(button('Remove option Garden')).toBeVisible()
  await button('Remove option Hall').click()
  await stored(() => nodeOf(page, 'Rent')).toBeUndefined()
  await page.keyboard.press('Control+z')
  await stored(() => nodeOf(page, 'Rent')).toMatchObject({ notes: 'Double check', parentId: 'Hall' })
  for (const name of ['Park', 'Hall', 'Garden']) await button(`Remove option ${name}`).click()
  await button('Add option').click()
  await page.keyboard.type('Picnic')
  await stored(async () => (await storedMap(page)).nodes.filter((n) => n.parentId === 'Where')).toMatchObject([{ text: 'Picnic', role: 'part', kindId: 2 }])
})

test('a Find result in Unsorted opens the strip beside the panel, and the strip’s saved choice comes back after', async ({ page }) => {
  await openCanvas(page, [part('Plans', 50, 140, 0), item('Weather', 'Plans', 0), item('Parking', null, 1)])
  const panel = page.locator('[data-map-review]')
  const strip = page.locator('[data-map-canvas] [aria-label="Unsorted"]')
  await page.keyboard.press('Control+f')
  await expect(strip).toHaveAttribute('data-folded', '')
  await panel.getByRole('textbox', { name: 'Search map' }).fill('Parking')
  await panel.locator('[data-map-result]').click()
  await expect(strip).not.toHaveAttribute('data-folded', '')
  await expect(strip.locator('[data-map-words="Parking"]')).toBeVisible()
  await expect(panel).toBeVisible()
  // A result on the canvas leaves the strip as it is; closing the panel gives the strip back as it was.
  await panel.getByRole('textbox', { name: 'Search map' }).fill('Weather')
  await panel.locator('[data-map-result]').click()
  await expect(panel).toBeVisible()
  await page.getByRole('button', { name: 'Find in map' }).click()
  await expect(panel).toHaveCount(0)
  await expect(strip).not.toHaveAttribute('data-folded', '')
})

test('Unresolved and Find in map: resolve from the panel and the menu, find folded details, connections and colors in both drawings', async ({ page }) => {
  await openCanvas(page, [
    { ...part('Plans', 50, 140, 0), folded: true },
    item('Weather', 'Plans', 0, { kindId: 1, notes: 'Check forecast' }),
    item('Parking', null, 1),
  ], { links: [{ id: 'l1', from: 'Parking', to: 'Weather', label: 'access' }] })
  const panel = page.locator('[data-map-review]')
  const results = panel.locator('[data-map-result]')
  const unresolved = page.getByRole('button', { name: 'Unresolved', exact: true })
  await expect(unresolved).toHaveText('Unresolved1')
  await unresolved.click()
  await expect(page.locator('[data-hidden-matches]')).toHaveText('1 match')
  await expect(page.locator('[data-map-canvas] [aria-label="Unsorted"]')).toHaveAttribute('data-folded', '')
  // The question; an Unsorted item is not one.
  await expect(panel).toHaveAccessibleName('Unresolved')
  await expect(results).toHaveCount(1)
  await panel.getByRole('button', { name: 'Resolve Weather' }).click()
  await expect(results).toHaveCount(0)
  await stored(async () => (await nodeOf(page, 'Weather'))?.resolved).toBe(true)
  // Resolved shows on the map itself (Weather is inside a collapsed box: in the Outline, expanded below).
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  await page.keyboard.press('Control+f')
  const input = panel.getByRole('textbox', { name: 'Search map' })
  await expect(input).toBeFocused()
  await input.fill('ACCESS')
  await expect(results).toHaveCount(2)
  await panel.getByRole('button', { name: 'Filter by color #5b8def' }).click()
  await expect(results).toHaveCount(1)
  await input.fill('forecast')
  await expect(results).toContainText('Check forecast')
  await results.click()
  await expect(page.locator('[data-map-words="Weather"]')).toHaveAttribute('data-map-match', '')
  await page.getByRole('button', { name: 'Outline', exact: true }).click()
  await expect(page.locator('[data-outline-row="Weather"]')).toHaveAttribute('data-map-match', '')
  await expect(page.locator('[data-outline-field="Weather"]')).toBeFocused()
  await expect(page.locator('[data-outline-row="Weather"] [data-map-resolved="Weather"]')).toBeVisible()
  await panel.getByRole('button', { name: 'Resolved', exact: true }).click()
  await panel.getByRole('button', { name: 'Reopen Weather' }).click()
  await expect(results).toHaveCount(0)
  await stored(async () => (await nodeOf(page, 'Weather'))?.resolved).toBeUndefined()
  // And from the item's own menu.
  await page.locator('[data-outline-field="Weather"]').click({ button: 'right' })
  await (await menuRow(page, 'Resolved')).click()
  await stored(async () => (await nodeOf(page, 'Weather'))?.resolved).toBe(true)
  await expect(results).toHaveCount(1)
})

test('the drawing switch carries a text range and the selected box; the Outline keeps an order of its own when its map says so', async ({ page }) => {
  await openCanvas(page, [part('A', 60, 180, 0), item('Question', 'A', 0), part('B', 600, 180, 1)])
  const draw = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.locator('[data-map-words="Question"]').click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+ArrowRight')
  const check = async (attr: string) => {
    const field = page.locator(`[data-${attr}-field="Question"]`)
    await expect(field).toBeFocused()
    expect(await field.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 1])
  }
  await draw('Outline')
  await check('outline')
  await draw('Canvas')
  await check('canvas')
  await head(page, 'B').click()
  await draw('Outline')
  await expect(page.locator('[data-outline-field="B"]')).toBeFocused()
  await draw('Canvas')
  await expect(page.locator('[data-canvas-box="B"]')).toHaveAttribute('data-selected', '')
  await draw('Outline')
  await page.locator('[data-map-tab="1"]').click({ button: 'right' })
  await page.getByRole('menuitemcheckbox', { name: 'Outline’s own order' }).click()
  await page.locator('[data-outline-field="B"]').click()
  await page.keyboard.press('Alt+Shift+ArrowUp')
  await expect(page.locator('[data-outline-row]').first()).toHaveAttribute('data-outline-row', 'B')
  await stored(() => placeOf(page, 'B')).toEqual({ x: 600, y: 180 })
  await page.reload()
  await expect(page.locator('[data-outline-row]').first()).toHaveAttribute('data-outline-row', 'B')
})

test('Alt+I and a pasted outline keep nesting; Group into a box and Move to… keep whole branches', async ({ page }) => {
  await openCanvas(page, [part('Topics', 40, 80, 0)])
  const strip = page.getByRole('group', { name: 'Unsorted' })
  await strip.getByRole('button', { name: 'Collapse' }).click()
  await page.keyboard.press('Alt+i')
  const input = page.getByRole('textbox', { name: 'New item in Unsorted' })
  await expect(input).toBeFocused()
  await input.evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'Weather\nVenue\n  Check capacity')
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  const words = (id: string) => page.locator(`[data-map-words="${id}"]`).first()
  await expect(words('n3')).toBeFocused()
  await words('n1').click()
  await words('n2').click({ modifiers: ['Shift'] })
  await page.keyboard.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Group into a box' }).click()
  await expect(words('n4')).toBeFocused()
  await page.keyboard.type('Planning')
  await page.keyboard.press('Escape')
  await stored(async () => (await nodeOf(page, 'n3'))?.parentId).toBe('n2')
  await stored(async () => (await nodeOf(page, 'n2'))?.parentId).toBe('n4')
  await words('n1').click()
  await words('n2').click({ modifiers: ['Shift'] })
  await page.keyboard.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Move to…' }).click()
  await page.getByRole('combobox', { name: 'Find a box' }).fill('Top')
  await page.keyboard.press('Enter')
  await stored(async () => (await nodeOf(page, 'n1'))?.parentId).toBe('Topics')
  await stored(async () => (await nodeOf(page, 'n2'))?.parentId).toBe('Topics')
  await stored(async () => (await nodeOf(page, 'n3'))?.parentId).toBe('n2')
  await page.keyboard.press('Control+z')
  await stored(async () => (await nodeOf(page, 'n2'))?.parentId).toBe('n4')
})

test('an empty map says how to start; a double-click through the words writes a note, and they go', async ({ page }) => {
  await openCanvas(page, [])
  const hint = page.locator('[data-canvas-hint]')
  await expect(hint).toContainText('Double-click anywhere to write a note, or just start typing to capture an item.')
  const b = await hint.locator('p').first().boundingBox()
  if (!b) throw new Error('no hint')
  await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2)
  await expect(hint).toHaveCount(0)
  await page.keyboard.type('A first thought')
  await page.keyboard.press('Escape')
  await stored(async () => (await storedMap(page)).nodes.map((n) => [n.text, n.role])).toEqual([['A first thought', 'item']])
})

test('typing on an empty map captures an item, as its hint says; the hint is never in a picture or a print', async ({ page }) => {
  await openCanvas(page, [])
  const hint = page.locator('[data-canvas-hint]')
  await expect(hint).toBeVisible()
  // An empty map offers no picture; it prints, from a copy with no hint, the page's own hidden.
  await page.evaluate(() => { window.print = () => { window.dispatchEvent(new Event('beforeprint')) } })
  await page.getByRole('tab').first().click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Save picture' })).toBeDisabled()
  await page.getByRole('menuitem', { name: 'Print / Save as PDF…' }).click()
  const copy = page.locator('[data-map-print]')
  await expect(copy).toHaveCount(1)
  await page.emulateMedia({ media: 'print' })
  await expect(hint).toHaveCount(1)
  await expect(hint).toBeHidden()
  await expect(copy).not.toContainText(/start typing|Double-click/)
  await page.emulateMedia({ media: 'screen' })
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(hint).toBeVisible()

  await page.mouse.click(400, 300)
  await page.keyboard.type('Rain barrels')
  await page.keyboard.press('Escape')
  await expect(hint).toHaveCount(0)
  await stored(async () => (await storedMap(page)).nodes.map((n) => [n.text, n.role])).toEqual([['Rain barrels', 'item']])
  // A picture of what was typed: the drawing it is made from has no hint either.
  await page.evaluate(() => {
    const seen: string[] = []
    ;(window as unknown as { copies: string[] }).copies = seen
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('[data-map-export]')) seen.push(el.textContent ?? '')
    }).observe(document.body, { childList: true, subtree: true })
  })
  const download = page.waitForEvent('download')
  await page.getByRole('tab').first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Save picture' }).click()
  await download
  const copies = await page.evaluate(() => (window as unknown as { copies: string[] }).copies)
  expect(copies.length).toBeGreaterThan(0)
  for (const words of copies) expect(words).not.toMatch(/start typing|Double-click/)
})

test('Show as › Comparison on a box and back, a reason under an option, Focus on box and the view put back', async ({ page }) => {
  await openCanvas(page, [
    part('Where', 90, 160, 0), item('Garden', 'Where', 0), item('Hall', 'Where', 1, { notes: 'Covered' }),
    part('Budget', 820, 280, 1),
  ], { links: [{ id: 'l', from: 'Budget', to: 'Hall', label: 'rent', arrow: true }] })
  await head(page, 'Where').click()
  await page.getByRole('button', { name: 'More…' }).click()
  await page.getByRole('menuitem', { name: 'Show as' }).click()
  await page.getByRole('menuitemradio', { name: 'Comparison' }).click()
  await expect(page.locator('[data-row] [data-canvas-box]')).toHaveCount(2)
  // Back to a box, its options lines again, and once more.
  await head(page, 'Where').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Show as' }).click()
  await expect(page.getByRole('menuitemradio', { checked: true })).toHaveText('Comparison')
  await page.getByRole('menuitemradio', { name: 'Box' }).click()
  await expect(page.locator('[data-row] [data-canvas-box]')).toHaveCount(0)
  await stored(async () => (await nodeOf(page, 'Hall'))?.role).toBe('item')
  await page.keyboard.press('Control+z')
  await expect(page.locator('[data-row] [data-canvas-box]')).toHaveCount(2)
  await stored(async () => (await nodeOf(page, 'Hall'))?.notes).toBe('Covered')
  await page.getByRole('button', { name: 'Add Question' }).first().click()
  await page.keyboard.type('Is there shade?')
  await page.keyboard.press('Escape')
  await stored(async () => (await nodeOf(page, 'n1'))?.kindId).toBe(1)
  const world = page.locator('[data-canvas-world]')
  const transform = await world.evaluate((el) => el.style.transform)
  await head(page, 'Where').click({ button: 'right' })
  await (await menuRow(page, 'Focus on box')).click()
  await expect(page.locator('[data-focused-box="Where"]')).toBeVisible()
  await expect.poll(() => world.evaluate((el) => el.style.transform)).not.toEqual(transform)
  await page.getByRole('button', { name: 'Connected items' }).click()
  await expect(page.getByRole('menuitem', { name: 'rent · Budget' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect.poll(() => world.evaluate((el) => el.style.transform)).toEqual(transform)
  await page.reload()
  // A button per reason type the map has (here Question alone), on each option.
  await expect(page.getByRole('button', { name: 'Add Question' })).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Add Risk' })).toHaveCount(0)
  await expect(page.locator('[data-map-words="n1"]')).toHaveText('Is there shade?')
})

for (const view of ['canvas', 'outline'] as const) {
  test(`${view} Backspace preserves details and arrows, undo restores both items`, async ({ page }) => {
    const link = { id: 'l', from: 'B', to: 'Plan', label: 'first', arrow: true } as const
    await openCanvas(page, [
      part('Ask', 60, 120, 0), item('A', 'Ask', 0), item('B', 'Ask', 1, { kindId: 1, notes: 'Confirm', start: '2026-12-20' }),
      part('Plan', 800, 160, 1),
    ], { view, links: [link] })
    await page.locator(view === 'canvas' ? '[data-map-words="B"]' : '[data-outline-field="B"]').click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Backspace')
    await stored(async () => nodeOf(page, 'A')).toMatchObject({ text: 'AB', notes: 'Confirm', kindId: 1, start: '2026-12-20' })
    await stored(async () => (await storedMap(page)).links).toMatchObject([{ ...link, from: 'A' }])
    await page.keyboard.press('Control+z')
    await stored(async () => nodeOf(page, 'B')).toMatchObject({ text: 'B', notes: 'Confirm' })
    await stored(async () => (await storedMap(page)).links).toMatchObject([link])
  })
}

/** A point inside a locator: `fx`, `fy` as fractions of its box (default its middle). */
async function pointIn(loc: Locator, fx = 0.5, fy = 0.5): Promise<{ x: number; y: number }> {
  const b = await loc.boundingBox()
  if (!b) throw new Error('not drawn')
  return { x: b.x + b.width * fx, y: b.y + b.height * fy }
}

/** A trusted drag of `loc` (from a point in it) by `dx`, `dy` screen pixels, landing exactly there. */
async function dragBy(page: Page, loc: Locator, dx: number, dy: number, fx = 0.3, fy = 0.5): Promise<void> {
  const from = await pointIn(loc, fx, fy)
  await drag(page, from, { x: from.x + dx, y: from.y + dy })
}

/** A box's drawn size, in canvas units at 100% (a part's + line, shown while it is pointed at, is not its size). */
async function sizeOf(page: Page, id: string): Promise<{ w: number; h: number }> {
  return topEl(page, id).evaluate((el: HTMLElement) => {
    const add = el.querySelector<HTMLElement>('[data-canvas-add]')?.offsetHeight ?? 0
    return { w: el.offsetWidth, h: el.offsetHeight - add }
  })
}

const ctrlZ = (page: Page) => page.keyboard.press('Control+z')

function outlineIds(doc: MapDoc): string[] {
  return outlineRows(doc).placed.filter((r) => r.depth === 0).map((r) => r.node.id)
}

test('a part and a note are placed by dragging: the place is stored, one undo step, and Ctrl+Z puts it back', async ({ page }) => {
  await openCanvas(page, [part('A', 40, 40, 0), item('a1', 'A', 0), note('N', 600, 400, 1)])
  await dragBy(page, head(page, 'A'), 200, 100)
  await stored(() => placeOf(page, 'A')).toEqual({ x: 240, y: 140 })
  expect(await newestUndoStep(page)).toBe('Moved “A”')

  await dragBy(page, topEl(page, 'N'), -150, 60)
  await stored(() => placeOf(page, 'N')).toEqual({ x: 450, y: 460 })

  await ctrlZ(page)
  await stored(() => placeOf(page, 'N')).toEqual({ x: 600, y: 400 })
  await ctrlZ(page)
  await stored(() => placeOf(page, 'A')).toEqual({ x: 40, y: 40 })
})

test('Esc cancels a drag: nothing moves', async ({ page }) => {
  await openCanvas(page, [part('A', 40, 40, 0), item('a1', 'A', 0)])
  const from = await pointIn(head(page, 'A'), 0.3)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 100, from.y + 100, { steps: 6 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(topEl(page, 'A')).toHaveCSS('transform', 'none')
  expect(await placeOf(page, 'A')).toEqual({ x: 40, y: 40 })
  expect(await newestUndoStep(page)).toBeNull()
})

test('an item is reordered in its stack by dragging, the marker showing where it lands', async ({ page }) => {
  await openCanvas(page, [part('P', 40, 40, 0), item('p1', 'P', 0), item('p2', 'P', 1), item('p3', 'P', 2)])
  const from = await pointIn(line(page, 'p1'), 0.5)
  const to = await pointIn(line(page, 'p3'), 0.5, 0.8)
  await drag(page, from, to, {
    during: async () => { await expect(page.locator('[data-canvas-marker]')).toBeVisible() },
  })
  await stored(async () => (await storedMap(page)).nodes.filter((n) => n.parentId === 'P').sort((a, b) => a.order - b.order).map((n) => n.id))
    .toEqual(['p2', 'p3', 'p1'])
})

test('an item dragged out of a part becomes a note where it is dropped; a note dragged into a part joins its stack', async ({ page }) => {
  await openCanvas(page, [part('P', 40, 40, 0), item('p1', 'P', 0), item('p2', 'P', 1), note('N', 700, 100, 1)])
  const from = await pointIn(line(page, 'p1'), 0.2)
  await drag(page, from, { x: from.x + 300, y: from.y + 400 })
  await stored(async () => (await nodeOf(page, 'p1'))?.parentId).toBeNull()
  const p1 = await nodeOf(page, 'p1')
  expect(p1?.at).toBeDefined()
  expect(p1?.role).toBe('item')
  await expect(page.locator('[data-canvas-note="p1"]')).toBeVisible()

  // The note into the part, above p2.
  const noteFrom = await pointIn(topEl(page, 'N'), 0.3)
  const into = await pointIn(line(page, 'p2'), 0.5, 0.2)
  await drag(page, noteFrom, into)
  await stored(async () => {
    const doc = await storedMap(page)
    return doc.nodes.filter((n) => n.parentId === 'P').sort((a, b) => a.order - b.order).map((n) => n.id)
  }).toEqual(['N', 'p2'])
  expect((await nodeOf(page, 'N'))?.at).toBeUndefined()
})

test('the first Tab into the canvas shows a skip link to the Outline, which opens with the caret in its first line', async ({ page }) => {
  await openCanvas(page, [part('Plan', 200, 200, 0), item('p1', 'Plan', 0)])
  const skip = page.locator('[data-canvas-to-outline]')
  // Out of sight until the keyboard reaches it: past the top row's last control, the gear.
  expect((await skip.boundingBox())?.width).toBeLessThanOrEqual(1)
  await page.getByRole('button', { name: /^Settings/ }).focus()
  await page.keyboard.press('Tab')
  await expect(skip).toBeFocused()
  await expect(skip).toHaveAccessibleName('Keyboard or screen reader? Open the Outline')
  expect((await skip.boundingBox())?.width).toBeGreaterThan(100)
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-map-outline]')).toBeVisible()
  await expect(page.locator('[data-outline-field="Plan"]')).toBeFocused()
  await stored(async () => (await storedMap(page)).view).toBe('outline')
  // Back on the canvas nothing new is made: the request was the Outline's.
  await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Canvas', exact: true }).click()
  await expect(topEl(page, 'Plan')).toBeVisible()
  expect((await storedMap(page)).nodes).toHaveLength(2)
})

test('an item typed past its box’s width wraps while it is typed, its start in sight', async ({ page }) => {
  await openCanvas(page, [part('Plans', 80, 80, 0), item('p1', 'Plans', 0)])
  await line(page, 'p1').locator('[data-map-words]').click()
  const field = page.locator('[data-canvas-field="p1"]')
  await expect(field).toBeFocused()
  await field.press('ControlOrMeta+End')
  await page.keyboard.type(' and then a long run of words that goes on well past the width a box has room for on one line')
  const shown = await field.evaluate((el: HTMLTextAreaElement) => ({ h: el.clientHeight, sh: el.scrollHeight, top: el.scrollTop }))
  expect(shown.h).toBeGreaterThan(18)
  expect(shown.sh).toBeLessThanOrEqual(shown.h)
  expect(shown.top).toBe(0)
})

test('a box under the Unsorted strip keeps its bar clear of the strip', async ({ page }) => {
  await openCanvas(page, [part('Wide', 1120, 140, 0, { width: 300 }), item('w1', 'Wide', 0), item('u1', null, 1)])
  const strip = await page.locator('[data-canvas-unsorted]').boundingBox()
  await head(page, 'Wide').click()
  const bar = page.locator('[data-map-selection-bar]:not([hidden])')
  await expect(bar).toBeVisible()
  const at = await bar.boundingBox()
  if (!strip || !at) throw new Error('no strip or bar')
  // Centered over the box it would lie on the strip: it slides left of it, at the same height.
  expect(at.y).toBeLessThan(strip.y + strip.height)
  expect(at.x + at.width).toBeLessThanOrEqual(strip.x)
})

test('items are dragged into Unsorted and out of it onto the canvas and into a part', async ({ page }) => {
  await openCanvas(page, [part('P', 40, 40, 0), item('p1', 'P', 0), note('N', 500, 300, 1), item('u1', null, 2)])
  const strip = page.locator('[data-canvas-unsorted]')
  // A note into Unsorted, below u1.
  await drag(page, await pointIn(topEl(page, 'N'), 0.3), await pointIn(strip, 0.5, 0.9))
  await stored(async () => (await nodeOf(page, 'N'))?.at).toBeUndefined()
  await expect(strip.locator('[data-canvas-unsorted-row]')).toHaveCount(2)

  // u1 out onto the canvas.
  const u1 = line(page, 'u1')
  const from = await pointIn(u1, 0.5)
  await drag(page, from, { x: 500, y: 600 })
  await stored(async () => (await nodeOf(page, 'u1'))?.at).toBeDefined()

  // N from Unsorted into the part.
  await drag(page, await pointIn(line(page, 'N'), 0.5), await pointIn(line(page, 'p1'), 0.5, 0.9))
  await stored(async () => (await nodeOf(page, 'N'))?.parentId).toBe('P')
})

test('a part that grows pushes its neighbor just far enough, and the neighbor’s neighbor; one Ctrl+Z puts back the edit and the push', async ({ page }) => {
  await openCanvas(page, [
    part('A', 40, 40, 0), item('a1', 'A', 0),
    part('B', 40, 160, 1), item('b1', 'B', 0),
    part('C', 40, 260, 2), item('c1', 'C', 0),
  ])
  const a = await sizeOf(page, 'A')
  const b = await sizeOf(page, 'B')
  // As seeded, nothing crowds: nothing moved.
  expect(40 + a.h + GAP).toBeLessThanOrEqual(160)
  expect(await placeOf(page, 'B')).toEqual({ x: 40, y: 160 })

  // Type three items into A: it grows into B.
  await line(page, 'a1').click()
  await page.keyboard.press('End')
  for (const word of ['one', 'two', 'three']) {
    await page.keyboard.press('Enter')
    await page.keyboard.type(word)
  }
  await page.keyboard.press('Escape')
  const grown = await sizeOf(page, 'A')
  expect(grown.h).toBeGreaterThan(a.h)
  await stored(() => placeOf(page, 'B')).toEqual({ x: 40, y: 40 + grown.h + GAP })
  await stored(() => placeOf(page, 'C')).toEqual({ x: 40, y: 40 + grown.h + GAP + b.h + GAP })

  // One more Enter: one step holds the new line and the push.
  await line(page, 'a1').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  const taller = await sizeOf(page, 'A')
  await stored(() => placeOf(page, 'B')).toEqual({ x: 40, y: 40 + taller.h + GAP })
  await expect(page.getByRole('region', { name: 'Maps' })).toBeFocused()
  await ctrlZ(page)
  await stored(async () => (await storedMap(page)).nodes.filter((n) => n.parentId === 'A').length).toBe(4)
  await stored(() => placeOf(page, 'B')).toEqual({ x: 40, y: 40 + grown.h + GAP })
  await stored(() => placeOf(page, 'C')).toEqual({ x: 40, y: 40 + grown.h + GAP + b.h + GAP })
})

test('drag sideways to nest and outdent, then move a whole box inside another @smoke', async ({ page }) => {
  await openCanvas(page, [part('A', 40, 40, 0), item('a1', 'A', 0), item('a2', 'A', 1), part('B', 600, 40, 1), item('b1', 'B', 0)])
  const from = await pointIn(line(page, 'a2'), 0.3)
  await drag(page, from, { x: from.x + 30, y: from.y }, {
    during: async () => { await expect(line(page, 'a1')).toHaveAttribute('data-drop-parent', '') },
  })
  await stored(async () => (await nodeOf(page, 'a2'))?.parentId).toBe('a1')
  await dragBy(page, line(page, 'a2'), -26, 0)
  await stored(async () => (await nodeOf(page, 'a2'))?.parentId).toBe('A')
  await drag(page, await pointIn(head(page, 'B')), await pointIn(page.locator('[data-canvas-box="A"]')))
  await stored(async () => (await nodeOf(page, 'B'))?.parentId).toBe('A')
  expect((await nodeOf(page, 'b1'))?.parentId).toBe('B')
  await page.keyboard.press('Control+z')
  await stored(async () => (await nodeOf(page, 'B'))?.parentId).toBeNull()
})

test('a part dropped near another’s edge settles beside it', async ({ page }) => {
  await openCanvas(page, [part('A', 40, 40, 0), item('a1', 'A', 0), part('B', 600, 40, 1), item('b1', 'B', 0)])
  const aBox = await head(page, 'A').boundingBox()
  const bBox = await head(page, 'B').boundingBox()
  if (!aBox || !bBox) throw new Error('not drawn')
  // B's title near the left edge of A, clear of its nesting target.
  await dragBy(page, head(page, 'B'), aBox.x + 6 - (bBox.x + bBox.width / 2), 10, 0.5)
  await stored(async () => (await placeOf(page, 'B'))?.x).not.toBe(600)
  const a = await sizeOf(page, 'A')
  const b = await sizeOf(page, 'B')
  await stored(async () => {
    const p = await placeOf(page, 'B')
    if (!p) return false
    // Clear of A by at least the gap, on one side or the other.
    return p.x >= 40 + a.w + GAP || p.y >= 40 + a.h + GAP || p.x + b.w + GAP <= 40 || p.y + b.h + GAP <= 40
  }).toBe(true)
  expect(await placeOf(page, 'A')).toEqual({ x: 40, y: 40 })
})

test('notes may overlap each other, and stay overlapped', async ({ page }) => {
  await openCanvas(page, [note('N1', 300, 300, 0), note('N2', 330, 310, 1), note('N3', 800, 500, 2)])
  await page.waitForTimeout(300)
  expect(await placeOf(page, 'N1')).toEqual({ x: 300, y: 300 })
  expect(await placeOf(page, 'N2')).toEqual({ x: 330, y: 310 })
  // N3 dropped half over N1.
  await dragBy(page, topEl(page, 'N3'), -480, -180)
  await stored(() => placeOf(page, 'N3')).toEqual({ x: 320, y: 320 })
  await page.waitForTimeout(300)
  expect(await placeOf(page, 'N1')).toEqual({ x: 300, y: 300 })
  expect(await placeOf(page, 'N3')).toEqual({ x: 320, y: 320 })
})

test('notes selected with Shift+click group into a part whose name is typed straight away; one undo', async ({ page }) => {
  await openCanvas(page, [note('N1', 300, 300, 0), note('N2', 520, 300, 1), note('N3', 300, 420, 2), note('Far', 900, 600, 3)])
  for (const id of ['N1', 'N2', 'N3']) await topEl(page, id).click({ modifiers: ['Shift'], position: { x: 160, y: 30 } })
  await topEl(page, 'N2').click({ button: 'right', position: { x: 160, y: 30 } })
  await page.getByRole('menuitem', { name: 'Group into a box' }).click()
  await page.keyboard.type('Supplies')
  await page.keyboard.press('Escape')
  await stored(async () => {
    const doc = await storedMap(page)
    const made = doc.nodes.find((n) => n.text === 'Supplies')
    return made ? { role: made.role, at: made.at, kids: doc.nodes.filter((n) => n.parentId === made.id).sort((a, b) => a.order - b.order).map((n) => n.id) } : null
  }).toEqual({ role: 'part', at: { x: 300, y: 300 }, kids: ['N1', 'N2', 'N3'] })
  expect((await nodeOf(page, 'Far'))?.parentId).toBeNull()
})

test('a marquee (Shift+drag on the canvas) selects the notes it touches', async ({ page }) => {
  await openCanvas(page, [note('N1', 300, 300, 0), note('N2', 520, 300, 1), note('Far', 900, 600, 2)])
  const vp = await page.locator('[data-map-canvas]').boundingBox()
  if (!vp) throw new Error('not drawn')
  await page.keyboard.down('Shift')
  await drag(page, { x: vp.x + 280, y: vp.y + 280 }, { x: vp.x + 760, y: vp.y + 360 })
  await page.keyboard.up('Shift')
  await topEl(page, 'N1').click({ button: 'right', position: { x: 160, y: 30 } })
  await expect(page.getByRole('menuitem', { name: 'Group into a box' })).toBeVisible()
  await page.getByRole('menuitem', { name: 'Group into a box' }).click()
  await page.keyboard.press('Escape')
  await stored(async () => (await nodeOf(page, 'N2'))?.parentId).not.toBeNull()
  expect((await nodeOf(page, 'Far'))?.parentId).toBeNull()
})

test('pan and zoom: the readout follows, the view is remembered, and drags land right at 50% and 150%', async ({ page }) => {
  await openCanvas(page, [note('N', 400, 300, 0), part('P', 40, 40, 1), item('p1', 'P', 0)])
  const readout = page.locator('[data-canvas-zoom-value]')
  await expect(readout).toHaveText('100%')
  // Ctrl+wheel zooms out to 50% (− button steps, then exact).
  const vp = await page.locator('[data-map-canvas]').boundingBox()
  if (!vp) throw new Error('not drawn')
  await page.mouse.move(vp.x + 10, vp.y + 10)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, 100)
  await page.keyboard.up('Control')
  await expect(readout).not.toHaveText('100%')
  // Back to 100% from the readout's menu, then the − button to 50%.
  await readout.click()
  await page.getByRole('menuitem', { name: 'Zoom to 100%' }).click()
  await expect(readout).toHaveText('100%')
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom out' }).click()
  await expect(readout).toHaveText('50%')

  const before = await placeOf(page, 'N')
  await dragBy(page, topEl(page, 'N'), 100, 50)
  await stored(() => placeOf(page, 'N')).toEqual({ x: (before?.x ?? 0) + 200, y: (before?.y ?? 0) + 100 })

  for (let i = 0; i < 7; i++) await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect(readout).toHaveText('150%')
  const mid = await placeOf(page, 'N')
  await dragBy(page, topEl(page, 'N'), 150, -75)
  await stored(() => placeOf(page, 'N')).toEqual({ x: (mid?.x ?? 0) + 100, y: (mid?.y ?? 0) - 50 })

  // A plain wheel pans; the view comes back after a reload.
  await page.mouse.move(vp.x + 700, vp.y + 600)
  await page.mouse.wheel(0, 120)
  await page.waitForTimeout(400)
  const view = await page.evaluate(() => localStorage.getItem('todo2-maps-view-1'))
  expect(view).not.toBeNull()
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  await expect(readout).toHaveText('150%')
  expect(await page.evaluate(() => localStorage.getItem('todo2-maps-view-1'))).toBe(view)
})

test('Space and a drag on the empty canvas pan it; nothing in the map moves', async ({ page }) => {
  await openCanvas(page, [note('N', 400, 300, 0)])
  const before = await pointIn(topEl(page, 'N'), 0, 0)
  const vp = await page.locator('[data-map-canvas]').boundingBox()
  if (!vp) throw new Error('not drawn')
  await page.keyboard.down('Space')
  await drag(page, { x: vp.x + 800, y: vp.y + 500 }, { x: vp.x + 700, y: vp.y + 400 })
  await page.keyboard.up('Space')
  const after = await pointIn(topEl(page, 'N'), 0, 0)
  expect(Math.round(after.x - before.x)).toBe(-100)
  expect(Math.round(after.y - before.y)).toBe(-100)
  expect(await placeOf(page, 'N')).toEqual({ x: 400, y: 300 })
})

test('the drawing switch keeps the map, and the drawing is remembered after a reload', async ({ page }) => {
  await openCanvas(page, [part('A', 40, 40, 0), item('a1', 'A', 0)])
  const sw = page.getByRole('group', { name: 'Drawing' })
  await expect(sw.getByRole('button', { name: 'Canvas' })).toHaveAttribute('aria-pressed', 'true')
  await sw.getByRole('button', { name: 'Outline' }).click()
  await expect(page.locator('[data-map-outline]')).toBeVisible()
  await expect(page.locator('[data-outline-field="a1"]')).toHaveValue('a1')
  await stored(async () => (await storedMap(page)).view).toBe('outline')
  expect(await newestUndoStep(page)).toBeNull()
  await page.reload()
  await expect(page.locator('[data-map-outline]')).toBeVisible()
  await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Canvas' }).click()
  await expect(page.locator('[data-map-canvas]')).toBeVisible()
  await expect(line(page, 'a1')).toBeVisible()
})

test('a part’s items are typed on the canvas by keyboard: Enter, Tab, Shift+Tab, Backspace', async ({ page }) => {
  await openCanvas(page, [part('Plan', 40, 40, 0, { text: 'Plan' })])
  // A click selects the part; Enter puts the caret at the end of its title.
  await head(page, 'Plan').click({ position: { x: 60, y: 14 } })
  await page.keyboard.press('Enter')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Measure')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Agree')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Targets')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.type('Draft')
  await page.keyboard.press('Enter')
  // A blank line, removed by Backspace: the caret goes back up.
  await page.keyboard.press('Backspace')
  await page.keyboard.type(' it')
  await page.keyboard.press('Escape')
  await stored(async () => {
    const doc = await storedMap(page)
    return outlineRows(doc).placed.map((r) => `${'  '.repeat(r.depth)}${r.node.text}`).join('\n')
  }).toBe(['Plan', '  Measure', '  Agree', '    Targets', '  Draft it'].join('\n'))
})

test('typing on the empty canvas captures an idea, including a word starting with a tool shortcut', async ({ page }) => {
  await openCanvas(page, [part('A', 40, 40, 0)])
  await expect(page.getByRole('region', { name: 'Maps' })).toBeFocused()
  await page.keyboard.type('idea')
  await page.keyboard.press('Escape')
  // Two tool letters switch tools and leave nothing behind.
  await page.keyboard.press('h')
  await expect(page.locator('[data-map-canvas]')).toHaveAttribute('data-tool', 'hand')
  await page.keyboard.press('v')
  await expect(page.locator('[data-map-canvas]')).toHaveAttribute('data-tool', 'select')
  await page.keyboard.press('Escape')
  // A word that starts with two tool letters is still captured whole.
  await page.keyboard.type('the plan')
  await page.keyboard.press('Escape')
  await page.keyboard.type('bring snacks')
  await page.keyboard.press('Escape')
  await page.getByRole('textbox', { name: 'New item in Unsorted' }).click()
  await page.keyboard.type('third')
  await page.keyboard.press('Escape')
  await stored(async () => (await storedMap(page)).nodes.filter((n) => n.parentId === null && !n.at).map((n) => n.text)).toEqual(['idea', 'the plan', 'bring snacks', 'third'])
  await expect(page.locator('[data-canvas-unsorted] [data-canvas-unsorted-row]')).toHaveText(['idea', 'the plan', 'bring snacks', 'third'])
})

test('double-clicking the canvas makes a note there; left blank, it is taken back without an undo step', async ({ page }) => {
  await openCanvas(page, [part('A', 40, 40, 0)])
  const vp = await page.locator('[data-map-canvas]').boundingBox()
  if (!vp) throw new Error('not drawn')
  await page.mouse.dblclick(vp.x + 500, vp.y + 400)
  await page.keyboard.type('Idea')
  await page.keyboard.press('Escape')
  await stored(async () => (await storedMap(page)).nodes.find((n) => n.text === 'Idea')?.at).toEqual({ x: 500, y: 400 })
  await page.mouse.dblclick(vp.x + 900, vp.y + 600)
  await page.keyboard.press('Escape')
  await stored(async () => (await storedMap(page)).nodes.length).toBe(2)
  expect(await newestUndoStep(page)).toBe('Edited item')
})

test('the outline lists the top level in the order the parts sit on the canvas, after a part is moved', async ({ page }) => {
  await openCanvas(page, [part('A', 40, 40, 0), item('a1', 'A', 0), part('B', 500, 40, 1), item('b1', 'B', 0)])
  expect(outlineIds(await storedMap(page))).toEqual(['A', 'B'])
  // B to the left of A, on the same row.
  await dragBy(page, head(page, 'A'), 800, 0, 0.5)
  await stored(async () => outlineIds(await storedMap(page))).toEqual(['B', 'A'])
  await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Outline' }).click()
  const order = await page.locator('[data-outline-row][data-depth="0"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-outline-row')))
  expect(order).toEqual(['B', 'A'])
})

test('? on a map tab opens no shortcuts list (Maps keeps its own keys): the Outline starts a “?” item in Unsorted, the Canvas nothing', async ({ page }) => {
  await openCanvas(page, [part('A', 40, 40, 0)])
  await page.getByRole('tab', { name: 'Canvas' }).focus()
  await page.keyboard.press('Shift+Slash')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await storedMap(page)).nodes.filter((n) => n.parentId === null && !n.at)).toEqual([])
  await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Outline' }).click()
  await page.getByRole('tab', { name: 'Canvas' }).focus()
  await page.keyboard.press('Shift+Slash')
  await stored(async () => (await storedMap(page)).nodes.filter((n) => n.parentId === null && !n.at).map((n) => n.text)).toEqual(['?'])
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('an item’s menu on the canvas is the outline’s: right-click, Kind, and the kind shows', async ({ page }) => {
  await openCanvas(page, [part('A', 40, 40, 0), item('a1', 'A', 0)])
  await line(page, 'a1').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Type' }).click()
  await page.getByRole('menuitemradio', { name: 'Question' }).click()
  await stored(async () => (await nodeOf(page, 'a1'))?.kindId).toBe(1)
  await expect(line(page, 'a1').locator('[data-canvas-kind="Question"]')).toBeVisible()
})
