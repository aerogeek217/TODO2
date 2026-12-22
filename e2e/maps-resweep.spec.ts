import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { drag, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * The Canvas after its hands-on re-check, in a real browser with trusted
 * mouse and keys: a handle needs a real drag and yields to a neighbor's
 * content; Esc closes the innermost thing; the bars' places; the + line
 * pushes nothing; date marks drop under the words; the palette clear of the
 * undo bar and of a fitted map; the tool letters; Dates… by keyboard; new
 * things finding room; the width grip's size; the item's bar; the focus
 * never on the body; and a task item's notes in the app's own popover.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

const part = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId: null, order, role: 'part', text: id, at: { x, y }, ...extra })
const note = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId: null, order, role: 'item', text: id, at: { x, y }, ...extra })
const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text: id, ...extra })

interface Open {
  view?: { x: number; y: number; zoom: number } | false
  links?: MapDoc['links']
  size?: { width: number; height: number }
  tasks?: string[]
}

/** Opens map 1 on the canvas; returns the seeded tasks' ids by title. */
async function openCanvas(page: Page, nodes: MapNode[] | ((ids: Record<string, number>) => MapNode[]), opts: Open = {}): Promise<Record<string, number>> {
  await page.setViewportSize(opts.size ?? { width: 1440, height: 900 })
  await page.addInitScript(() => {
    const w = window as unknown as { __menus: boolean[] }
    w.__menus = []
    window.addEventListener('contextmenu', (e) => { w.__menus.push(e.defaultPrevented) })
  })
  await seedTaskList(page, { tasks: (opts.tasks ?? ['Anything']).map((title) => ({ title })) })
  const { todos } = await readStores(page, ['todos'])
  const ids = Object.fromEntries(todos.map((t) => [t.title as string, t.id as number]))
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Resweep', sortOrder: 0, view: 'canvas', nodes: typeof nodes === 'function' ? nodes(ids) : nodes, links: opts.links ?? [], createdAt: AT, modifiedAt: AT }], mapKinds: [] },
  })
  await page.evaluate((view) => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('todo2-maps-')) localStorage.removeItem(k)
    if (view) localStorage.setItem('todo2-maps-view-1', JSON.stringify(view))
  }, opts.view === false ? null : (opts.view ?? { x: 0, y: 0, zoom: 1 }))
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  return ids
}

async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}
const nodeOf = async (page: Page, id: string) => (await storedMap(page)).nodes.find((n) => n.id === id)
const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })

const canvas = (page: Page) => page.locator('[data-map-canvas]')
const topEl = (page: Page, id: string) => page.locator(`[data-canvas-top="${id}"]`)
const head = (page: Page, id: string) => page.locator(`[data-canvas-box="${id}"] > header`)
const words = (page: Page, id: string) => page.locator(`[data-map-words="${id}"]`)
const field = (page: Page, id: string) => page.locator(`[data-canvas-field="${id}"]`)
const selected = (page: Page) => page.locator('[data-map-canvas] [data-selected]')
const tool = (page: Page, name: string) => page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name, exact: true })
const tools = (page: Page) => page.getByRole('toolbar', { name: 'Tools' })
const handle = (page: Page, node: string, side: string) => page.locator(`[data-map-link-handle][data-node="${node}"][data-side="${side}"]:not([hidden])`)
const selectionBar = (page: Page) => page.locator('[data-map-selection-bar]:not([hidden])')
const lineBar = (page: Page) => page.locator('[data-map-link-bar-spot]:not([hidden])')
const itemBar = (page: Page) => page.locator('[data-map-item-bar]:not([hidden])')
const page_ = (page: Page) => page.getByRole('region', { name: 'Maps' })

async function box(loc: Locator) {
  const b = await loc.boundingBox()
  if (!b) throw new Error('not drawn')
  return b
}
async function pointIn(loc: Locator, fx = 0.5, fy = 0.5) {
  const b = await box(loc)
  return { x: b.x + b.width * fx, y: b.y + b.height * fy }
}
const activeTag = (page: Page) => page.evaluate(() => document.activeElement?.tagName ?? 'NONE')

/** Two parts, B 16 px under A as measured (the push's gap), A selected: its + line and bottom handle reach onto B's title. */
async function closeNeighbors(page: Page) {
  await openCanvas(page, [part('A', 100, 100, 0), item('a1', 'A', 0), part('B', 100, 600, 1), item('b1', 'B', 0)])
  const h = await topEl(page, 'A').evaluate((el: HTMLElement) => el.offsetHeight)
  // B just clear of A (the gap the push keeps), as the seed's parts sit.
  await writeStores(page, {
    clear: ['maps'],
    add: { maps: [{ id: 1, name: 'Resweep', sortOrder: 0, view: 'canvas', nodes: [part('A', 100, 100, 0), item('a1', 'A', 0), part('B', 100, 100 + h + 16, 1), item('b1', 'B', 0)], links: [], createdAt: AT, modifiedAt: AT }] },
  })
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  await words(page, 'A').click()
  await expect(page.locator('[data-canvas-box="A"]')).toHaveAttribute('data-selected', '')
  return h
}

test.describe('handles', () => {
  test('a click on a handle over a neighbor’s title makes no line and selects the neighbor; a drag there moves it; a real drag from a handle still makes a line', async ({ page }) => {
    const h = await closeNeighbors(page)
    const bottom = handle(page, 'A', 'bottom')
    await expect(bottom).toHaveAttribute('data-yield', '')
    const at = await pointIn(bottom)
    const b = await box(head(page, 'B'))
    expect(at.y).toBeGreaterThan(b.y)
    await page.mouse.click(at.x, at.y)
    await expect(page.locator('[data-canvas-box="B"]')).toHaveAttribute('data-selected', '')
    expect((await storedMap(page)).links).toEqual([])

    // A drag from the same point moves B.
    await drag(page, at, { x: at.x + 300, y: at.y + 40 })
    await stored(async () => (await nodeOf(page, 'B'))?.at?.x).toBe(400)
    expect((await storedMap(page)).links).toEqual([])
    expect((await nodeOf(page, 'A'))?.at).toEqual({ x: 100, y: 100 })
    void h

    // A click on a free handle: no line.
    await words(page, 'A').click()
    const right = await pointIn(handle(page, 'A', 'right'))
    await page.mouse.click(right.x, right.y)
    expect((await storedMap(page)).links).toEqual([])
    // A real drag from it onto B: the line.
    await words(page, 'A').click()
    const from = await pointIn(handle(page, 'A', 'right'))
    await drag(page, from, await pointIn(head(page, 'B')))
    await stored(async () => (await storedMap(page)).links.map((l) => [l.from, l.to, l.fromSide])).toEqual([['A', 'B', 'right']])
  })

  test('an end grip needs a drag too: a click on it moves nothing', async ({ page }) => {
    await openCanvas(page, [note('N1', 100, 100, 0), note('N2', 600, 100, 1)], { links: [{ id: 'l1', from: 'N1', to: 'N2' }] })
    const line = page.locator('[data-map-link="l1"] path[data-line]').nth(1)
    const mid = await page.locator('[data-map-link-mid="l1"]').boundingBox()
    if (!mid) throw new Error('no middle')
    await page.mouse.click(mid.x, mid.y)
    await expect(lineBar(page)).toBeVisible()
    const grip = page.locator('[data-map-link-grip="to"]')
    const g = await pointIn(grip)
    await page.mouse.click(g.x, g.y)
    expect((await storedMap(page)).links).toEqual([{ id: 'l1', from: 'N1', to: 'N2' }])
    void line
  })
})

test('Esc in a line’s Color picker closes the picker alone; a second Esc lets go of the line', async ({ page }) => {
  await openCanvas(page, [note('N1', 100, 200, 0), note('N2', 600, 200, 1)], { links: [{ id: 'l1', from: 'N1', to: 'N2' }] })
  const mid = await page.locator('[data-map-link-mid="l1"]').boundingBox()
  if (!mid) throw new Error('no middle')
  await page.mouse.click(mid.x, mid.y)
  await lineBar(page).locator('[data-action="color"]').click()
  await expect(page.locator('[data-map-link-color]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-map-link-color]')).toHaveCount(0)
  await expect(lineBar(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(lineBar(page)).toHaveCount(0)
})

test.describe('the bars’ places', () => {
  test('with no room above, the selection’s bar pins to the view’s top edge over its own title, never over the part below', async ({ page }) => {
    await openCanvas(page, [part('A', 100, 20, 0), item('a1', 'A', 0), part('B', 100, 160, 1), item('b1', 'B', 0)])
    await words(page, 'A').click()
    const bar = await box(selectionBar(page))
    const v = await box(canvas(page))
    expect(Math.round(bar.y - v.y)).toBe(8)
    const b = await box(topEl(page, 'B'))
    expect(bar.y + bar.height).toBeLessThan(b.y)
    // With room above: above it, clear of its handles.
    await words(page, 'B').click()
    const bar2 = await box(selectionBar(page))
    const top = await box(topEl(page, 'B'))
    expect(bar2.y + bar2.height).toBeLessThanOrEqual(top.y - 20)
  })

  test('a line’s bar is placed as the selection’s: above its label, kept inside the view', async ({ page }) => {
    await openCanvas(page, [note('N1', 100, -10, 0), note('N2', 600, -10, 1)], { links: [{ id: 'l1', from: 'N1', to: 'N2', label: 'feeds' }] })
    await page.locator('[data-map-link-label="l1"]').click()
    await page.keyboard.press('Escape')
    await expect(lineBar(page)).toBeVisible()
    const bar = await box(lineBar(page))
    const v = await box(canvas(page))
    expect(bar.y).toBeGreaterThanOrEqual(v.y + 8)
  })
})

test('a part’s + line pushes nothing; the grown part is drawn over its neighbor; a line into its bottom meets the + line', async ({ page }) => {
  await closeNeighbors(page)
  const before = await nodeOf(page, 'B')
  const add = page.locator('[data-canvas-add="A"]')
  await expect(add).toBeVisible()
  const a = await pointIn(add)
  // The + line is on top where it reaches the gap (and over B where it reaches it).
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-canvas-add]')?.getAttribute('data-canvas-add') ?? null, a)).toBe('A')
  await page.waitForTimeout(0)
  expect((await nodeOf(page, 'B'))?.at).toEqual(before?.at)
  const z = await page.evaluate(() => [
    getComputedStyle(document.querySelector('[data-canvas-top="A"]') as Element).zIndex,
    getComputedStyle(document.querySelector('[data-canvas-top="B"]') as Element).zIndex,
  ])
  expect(Number(z[0])).toBeGreaterThan(Number(z[1]) || 0)
})

test.describe('date marks', () => {
  test('in a narrow note the mark drops under the words; no word is broken; a range is numeric at both ends', async ({ page }) => {
    await openCanvas(page, [note('N', 200, 200, 0, { text: 'Could the library lend us chairs?', width: 140, start: `${new Date().getFullYear()}-01-05`, end: `${new Date().getFullYear()}-01-30` })])
    const mark = page.locator('[data-map-date-mark="N"]')
    await expect(mark).toHaveText('01/05 – 01/30')
    const w = await box(words(page, 'N'))
    const m = await box(mark)
    expect(m.y).toBeGreaterThanOrEqual(w.y + w.height - 1)
    const broken = await words(page, 'N').evaluate((el) => {
      const text = el.firstChild
      if (!text || !text.textContent) return ['no text']
      const out: string[] = []
      let i = 0
      for (const word of text.textContent.split(' ')) {
        const r = document.createRange()
        r.setStart(text, i)
        r.setEnd(text, i + word.length)
        const lines = new Set([...r.getClientRects()].filter((b) => b.width > 0).map((b) => Math.round(b.top)))
        if (lines.size > 1) out.push(word)
        i += word.length + 1
      }
      return out
    })
    expect(broken).toEqual([])
  })
})

test('the tool palette lifts clear of the undo bar while it shows, and comes back when it goes', async ({ page }) => {
  await openCanvas(page, [note('N', 600, 200, 0)])
  const rest = await box(tools(page))
  await topEl(page, 'N').click({ position: { x: 150, y: 30 } })
  await page.keyboard.press('Delete')
  const bar = page.locator('[data-snackbar-live] > *')
  await expect(bar).toBeVisible()
  await expect(tools(page)).toHaveAttribute('data-lifted', '')
  await expect.poll(async () => {
    const t = await box(tools(page))
    const s = await bar.evaluate((el: HTMLElement) => window.innerHeight - parseFloat(getComputedStyle(el).bottom) - el.offsetHeight)
    return t.y + t.height <= s
  }).toBe(true)
  await bar.getByRole('button', { name: 'Dismiss' }).click()
  await expect(bar).toHaveCount(0)
  await expect(tools(page)).not.toHaveAttribute('data-lifted', '')
  await expect.poll(async () => Math.round((await box(tools(page))).y)).toBe(Math.round(rest.y))
})

test.describe('the tool letters', () => {
  test('arm their tool with and without a selection; a word typed on a bare canvas is an Unsorted item, whole; Esc releases a tool, Hand too', async ({ page }) => {
    await openCanvas(page, [note('Idea', 300, 200, 0)])
    await page.keyboard.press('b')
    await expect(tool(page, 'Box')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Escape')
    await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true')

    await topEl(page, 'Idea').click({ position: { x: 150, y: 30 } })
    await page.keyboard.press('n')
    await expect(tool(page, 'Note')).toHaveAttribute('aria-pressed', 'true')
    expect((await nodeOf(page, 'Idea'))?.text).toBe('Idea')
    await page.keyboard.press('Escape')
    await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Escape')
    await expect(selected(page)).toHaveCount(0)

    // It starts with a tool's letter (H): the word is kept whole, and no tool stays armed.
    await page.keyboard.type('hello')
    await page.keyboard.press('Escape')
    await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => (await storedMap(page)).nodes.map((n) => n.text)).toEqual(['Idea', 'hello'])
    await expect(page.locator('[data-canvas-unsorted-row]')).toHaveCount(1)

    await page.keyboard.press('h')
    await expect(tool(page, 'Hand')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Escape')
    await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true')
  })

  test('Esc from typing leaves the thing selected; a second Esc lets go', async ({ page }) => {
    await openCanvas(page, [note('Idea', 300, 200, 0), part('P', 700, 200, 1), item('p1', 'P', 0)])
    await topEl(page, 'Idea').dblclick({ position: { x: 150, y: 30 } })
    await page.keyboard.type(' now')
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-canvas-note="Idea"]')).toHaveAttribute('data-selected', '')
    await expect(field(page, 'Idea')).toHaveCount(0)
    await expect(page_(page)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(selected(page)).toHaveCount(0)
    await stored(async () => (await nodeOf(page, 'Idea'))?.text).toBe('Idea now')
    // An item in a part: Esc leaves its part selected.
    await words(page, 'p1').click()
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-canvas-box="P"]')).toHaveAttribute('data-selected', '')
  })
})

test('Dates… by keyboard: Tab goes Start → End; closing gives the focus back to the page, where the arrows nudge', async ({ page }) => {
  // Days ahead of today: a month and day already past would be read as next year's.
  const ahead = (days: number) => {
    const d = new Date()
    d.setDate(d.getDate() + days)
    return { typed: `${d.getMonth() + 1}/${d.getDate()}`, stored: `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  }
  const [from, to] = [ahead(3), ahead(12)]
  await openCanvas(page, [note('N', 300, 300, 0)])
  await topEl(page, 'N').click({ position: { x: 150, y: 30 } })
  await selectionBar(page).locator('[data-action="dates"]').click()
  const start = page.locator('[data-map-date="start"] input').first()
  await expect(start).toBeFocused()
  await page.keyboard.type(from.typed)
  await page.keyboard.press('Tab')
  await expect(page.locator('[data-map-date="end"] input').first()).toBeFocused()
  await page.keyboard.type(to.typed)
  await page.keyboard.press('Enter')
  await stored(async () => {
    const n = await nodeOf(page, 'N')
    return [n?.start?.slice(5), n?.end?.slice(5)]
  }).toEqual([from.stored, to.stored])
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-map-dates]')).toHaveCount(0)
  await expect(page_(page)).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await stored(async () => (await nodeOf(page, 'N'))?.at).toEqual({ x: 308, y: 300 })
})

test.describe('the fit', () => {
  for (const size of [{ width: 1440, height: 900 }, { width: 1100, height: 700 }]) {
    test(`leaves room for the tool palette at ${size.width}×${size.height}`, async ({ page }) => {
      await openCanvas(page, [part('A', 0, 0, 0), item('a1', 'A', 0), note('N', 400, 900, 1), note('M', 900, 1300, 2)], { view: false, size })
      const t = await box(tools(page))
      for (const id of ['A', 'N', 'M']) {
        const b = await box(topEl(page, id))
        expect(b.y + b.height).toBeLessThanOrEqual(t.y)
      }
    })
  }
})

test('a part placed with the tool on top of another settles beside it; the other stays where it is', async ({ page }) => {
  await openCanvas(page, [part('P', 300, 300, 0), item('p1', 'P', 0), item('p2', 'P', 1)])
  await page.keyboard.press('b')
  const at = await pointIn(topEl(page, 'P'), 0.5, 0.6)
  await page.mouse.click(at.x, at.y)
  await page.keyboard.type('New')
  await page.keyboard.press('Escape')
  await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'part').length).toBe(2)
  expect((await nodeOf(page, 'P'))?.at).toEqual({ x: 300, y: 300 })
  const made = await box(topEl(page, (await storedMap(page)).nodes.find((n) => n.text === 'New')?.id ?? ''))
  const p = await box(topEl(page, 'P'))
  const apart = made.x >= p.x + p.width || made.x + made.width <= p.x || made.y >= p.y + p.height || made.y + made.height <= p.y
  expect(apart).toBe(true)
})

test.describe('the width grip', () => {
  for (const zoom of [0.71, 1.5]) {
    test(`is about 10 screen pixels wide at ${Math.round(zoom * 100)}%, clear of the right handle`, async ({ page }) => {
      await openCanvas(page, [note('N', 200, 200, 0)], { view: { x: 0, y: 0, zoom } })
      await topEl(page, 'N').click({ position: { x: 20, y: 20 } })
      const grip = page.locator('[data-map-width-handle="N"]')
      const g = await box(grip)
      expect(Math.abs(g.width - 10)).toBeLessThanOrEqual(1)
      const h = await box(handle(page, 'N', 'right'))
      expect(h.x - (g.x + g.width)).toBeGreaterThanOrEqual(1)
    })
  }
})

test.describe('the item’s bar', () => {
  test('sits in its part’s selection-bar slot, still as the caret moves down the list; hides while typing, comes back when the pointer moves; each button does its menu entry', async ({ page }) => {
    await openCanvas(page, [part('P', 200, 200, 0), item('p1', 'P', 0), item('p2', 'P', 1), item('p3', 'P', 2)])
    await words(page, 'p2').click()
    await expect(field(page, 'p2')).toBeFocused()
    await expect(itemBar(page)).toBeVisible()
    // One bar: the part's own selection bar is not shown with it.
    await expect(selectionBar(page)).toHaveCount(0)
    const actions = await itemBar(page).locator('button').evaluateAll((bs) => bs.map((b) => b.getAttribute('data-action')))
    expect(actions).toEqual(['type', 'dates', 'link', 'task', 'more'])
    const bar = await box(itemBar(page))
    const top = await box(topEl(page, 'P'))
    // Above the part, clear of its handles: no row of the part is covered.
    expect(bar.y + bar.height).toBeLessThanOrEqual(top.y - 20)
    await page.keyboard.press('ArrowDown')
    await expect(field(page, 'p3')).toBeFocused()
    await page.mouse.move(30, 30)
    await expect(itemBar(page)).toBeVisible()
    expect(await box(itemBar(page))).toEqual(bar)
    // Where the part's selection bar goes: Esc selects the part, its bar in the same slot.
    await page.keyboard.press('Escape')
    await expect(selectionBar(page)).toBeVisible()
    expect(Math.round((await box(selectionBar(page))).y)).toBe(Math.round(bar.y))

    await words(page, 'p2').click()
    await expect(itemBar(page)).toBeVisible()
    await page.keyboard.type('x')
    await expect(itemBar(page)).toHaveCount(0)
    await page.mouse.move(10, 10)
    await page.mouse.move(20, 20)
    await expect(itemBar(page)).toBeVisible()

    // Alt+F10 goes into it; Esc gives the caret back.
    await words(page, 'p2').click()
    await page.keyboard.press('Alt+F10')
    await expect(itemBar(page).locator('[data-action="type"]')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(field(page, 'p2')).toBeFocused()

    await itemBar(page).locator('[data-action="more"]').click()
    await expect(page.getByRole('menu')).toBeVisible()
    await page.keyboard.press('Escape')

    await words(page, 'p2').click()
    await itemBar(page).locator('[data-action="dates"]').click()
    await expect(page.locator('[data-map-dates]')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(field(page, 'p2')).toBeFocused()

    await itemBar(page).locator('[data-action="type"]').click()
    const types = page.getByRole('menu', { name: 'Type' })
    await expect(types).toBeVisible()
    // The list takes the focus from the words: the bar stays under it, and the list hangs from the button pressed.
    await expect(itemBar(page)).toBeVisible()
    const typeButton = await box(itemBar(page).locator('[data-action="type"]'))
    const typeList = await box(types)
    expect(Math.abs(typeList.x - typeButton.x)).toBeLessThanOrEqual(2)
    expect(typeList.y - (typeButton.y + typeButton.height)).toBeGreaterThanOrEqual(0)
    expect(typeList.y - (typeButton.y + typeButton.height)).toBeLessThanOrEqual(12)
    await page.keyboard.press('Escape')

    await words(page, 'p2').click()
    await itemBar(page).locator('[data-action="link"]').click()
    await expect(canvas(page)).toHaveAttribute('data-linking', '')
    await page.keyboard.press('Escape')

    await words(page, 'p2').click()
    await itemBar(page).locator('[data-action="task"]').click()
    await expect(page.getByRole('textbox', { name: /task/i }).first()).toBeVisible()
  })

  test('pinned to the view’s top edge for a part near it; above the grid for a grid row, the outermost part for a part in a part; beside the strip for an Unsorted line', async ({ page }) => {
    await openCanvas(page, [
      part('P', 200, 4, 0), item('p1', 'P', 0),
      part('G', 600, 300, 1, { form: 'grid' }), item('g1', 'G', 0),
      part('O', 200, 400, 2), { id: 'I', parentId: 'O', order: 0, role: 'part', text: 'I' }, item('i1', 'I', 0),
      item('u1', null, 3), item('u2', null, 4),
    ])
    const v = await box(canvas(page))
    await words(page, 'p1').click()
    await expect(itemBar(page)).toBeVisible()
    expect(Math.round((await box(itemBar(page))).y - v.y)).toBe(8)

    await words(page, 'g1').click()
    await expect(itemBar(page)).toBeVisible()
    const gbar = await box(itemBar(page))
    expect(gbar.y + gbar.height).toBeLessThanOrEqual((await box(topEl(page, 'G'))).y)

    await words(page, 'i1').click()
    await expect(itemBar(page)).toBeVisible()
    expect((await box(itemBar(page))).y + (await box(itemBar(page))).height).toBeLessThanOrEqual((await box(topEl(page, 'O'))).y)

    await words(page, 'u2').click()
    await expect(itemBar(page)).toBeVisible()
    const ubar = await box(itemBar(page))
    const strip = await box(page.locator('[data-canvas-unsorted]'))
    const line = await box(page.locator('[data-canvas-unsorted-row="u2"]'))
    expect(ubar.x + ubar.width).toBeLessThanOrEqual(strip.x)
    expect(ubar.y < line.y + line.height && ubar.y + ubar.height > line.y).toBe(true)
  })
})

test('the focus never falls to the body: after Dates…, a menu, the bar’s Remove, and Tab past the last control', async ({ page }) => {
  await openCanvas(page, [note('N', 300, 300, 0), note('M', 700, 300, 1)])
  await topEl(page, 'N').click({ position: { x: 150, y: 30 } })
  await selectionBar(page).locator('[data-action="dates"]').click()
  await page.keyboard.press('Escape')
  expect(await activeTag(page)).not.toBe('BODY')

  await selectionBar(page).locator('[data-action="more"]').click()
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect.poll(() => activeTag(page)).not.toBe('BODY')

  await selectionBar(page).locator('[data-action="more"]').focus()
  await page.keyboard.press('End')
  await page.keyboard.press('Home')
  await topEl(page, 'M').click({ position: { x: 150, y: 30 } })
  await page.keyboard.press('Tab')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect.poll(() => activeTag(page)).not.toBe('BODY')

  // The bar's own Remove: the bar goes, the focus stays on the page.
  await topEl(page, 'N').click({ position: { x: 150, y: 30 } })
  await page.keyboard.press('Tab')
  await expect(selectionBar(page).locator('button[tabindex="0"]')).toBeFocused()
  await page.keyboard.press('Delete')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Delete')
  await stored(async () => (await nodeOf(page, 'N'))).toBeUndefined()
  await expect.poll(() => activeTag(page)).not.toBe('BODY')

  // Tab through every control: round inside the page, never the body.
  await page_(page).focus()
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Tab')
    expect(await activeTag(page)).not.toBe('BODY')
  }
})

test('a right-click on the tool palette opens no menu, nor the browser’s', async ({ page }) => {
  await openCanvas(page, [note('N', 300, 300, 0)])
  await page.mouse.click(...Object.values(await pointIn(tool(page, 'Box'))) as [number, number], { button: 'right' })
  expect(await page.evaluate(() => (window as unknown as { __menus: boolean[] }).__menus.at(-1))).toBe(true)
  await expect(page.getByRole('menu')).toHaveCount(0)
})

test('a picture or a print draws no controls: no collapse chevron, column chevron or Add a column', async ({ page }) => {
  await openCanvas(page, [part('G', 100, 100, 0, { form: 'grid', columns: [{ id: 'c1', name: 'Cost' }] }), item('g1', 'G', 0), item('g2', 'g1', 0)])
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
  const print = page.locator('[data-map-print]')
  await expect(print.locator('[data-map-export]')).toHaveCount(1)
  const shown = await print.locator('[data-map-control]').evaluateAll((els) => els.map((el) => {
    const s = getComputedStyle(el)
    return s.visibility !== 'hidden' && s.display !== 'none'
  }))
  expect(shown.length).toBeGreaterThan(0)
  expect(shown.every((v) => !v)).toBe(true)
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
})

test('a line from a grid row leaves at the table’s right edge, never across the row’s own cells', async ({ page }) => {
  await openCanvas(page, [part('G', 100, 100, 0, { form: 'grid' }), item('g1', 'G', 0), note('N', 900, 300, 1)], { links: [{ id: 'l1', from: 'g1', to: 'N' }] })
  const table = await box(page.locator('[data-grid="G"]'))
  const start = await page.locator('[data-map-link="l1"] [data-start]').boundingBox()
  if (!start) throw new Error('no end')
  expect(start.x + start.width / 2).toBeGreaterThanOrEqual(table.x + table.width)
})

test('a grid part’s padding shows the grab cursor; an item’s type button takes presses 20px wide without moving its words', async ({ page }) => {
  await openCanvas(page, [part('G', 100, 100, 0, { form: 'grid' }), item('g1', 'G', 0), part('P', 700, 100, 1), item('p1', 'P', 0)])
  const g = await box(page.locator('[data-canvas-box="G"]'))
  const cursor = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y)
    return el ? getComputedStyle(el).cursor : null
  }, { x: g.x + 3, y: g.y + g.height - 3 })
  expect(cursor).toBe('grab')
  const kind = page.locator('[data-canvas-item="p1"] [data-canvas-kind]')
  const k = await box(kind)
  const hits = await page.evaluate(({ x, y, w }) => [x - 2.5, x + w + 2.5].map((px) => document.elementFromPoint(px, y)?.closest('[data-canvas-kind]') != null), { x: k.x, y: k.y + k.height / 2, w: k.width })
  expect(hits).toEqual([true, true])
  expect(k.width + 6).toBeGreaterThanOrEqual(20)
})

test('Show as › Note keeps the box’s width, so the note stays about as tall and in view', async ({ page }) => {
  await openCanvas(page, [
    part('Q', 100, 60, 0, { text: 'Where do we hold it, and when?' }), item('q1', 'Q', 0, { text: 'The park, with a tent for the stalls' }), item('q2', 'Q', 1, { text: 'The school hall for the afternoon' }),
    part('B', 100, 400, 1), item('b1', 'B', 0),
  ])
  const w = await topEl(page, 'Q').evaluate((el: HTMLElement) => el.offsetWidth)
  await head(page, 'Q').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Show as' }).click()
  await page.getByRole('menuitemradio', { name: 'Note' }).click()
  await stored(async () => (await nodeOf(page, 'Q'))?.role).toBe('item')
  expect((await nodeOf(page, 'Q'))?.width).toBe(w)
  await expect.poll(async () => {
    const t = await box(topEl(page, 'Q'))
    const v = await box(canvas(page))
    return t.y >= v.y && t.y + t.height <= v.y + v.height
  }).toBe(true)
})

test('the bar’s Color shows the note’s color; a refused line’s notice goes when Settings opens', async ({ page }) => {
  await openCanvas(page, [note('N', 300, 300, 0, { color: '#3a7d44' }), note('M', 700, 300, 1), { id: 'T', parentId: null, order: 2, role: 'timeline', text: 'Timeline', at: { x: 300, y: 600 } }])
  await topEl(page, 'N').click({ position: { x: 150, y: 30 } })
  await expect(selectionBar(page).locator('[data-action="color"] circle')).toHaveAttribute('fill', '#3a7d44')
  await page.keyboard.press('Escape')
  await page.keyboard.press('l')
  await topEl(page, 'M').click({ position: { x: 150, y: 30 } })
  await page.locator('[data-map-timeline="T"]').click()
  await expect(page.getByText('A line can’t end on a timeline.')).toBeVisible()
  await topEl(page, 'M').click({ button: 'right', position: { x: 150, y: 30 } })
  await page.getByRole('menuitem', { name: 'Type' }).click()
  await page.getByRole('menuitem', { name: 'Edit types…' }).click()
  await expect(page.getByText('A line can’t end on a timeline.')).toHaveCount(0)
})

test('a task item’s details open in the app’s own notes popover; a plain item’s in the map’s', async ({ page }) => {
  await openCanvas(page, (ids) => [part('P', 200, 200, 0), item('t1', 'P', 0, { taskId: ids['Book the venue'] }), item('p1', 'P', 1)], { tasks: ['Book the venue'] })
  await page.locator('[data-canvas-item="t1"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /details/i }).click()
  await expect(page.getByRole('dialog', { name: 'Status and notes' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Status and notes' })).toHaveCount(0)
  await page.locator('[data-canvas-item="p1"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /details/i }).click()
  await expect(page.locator('[data-map-notes]')).toBeVisible()
})
