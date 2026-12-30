import { expect, test, type Locator, type Page } from '@playwright/test'
import { menuRow } from './fixtures/maps-menu'
import { readStores, writeStores } from './fixtures/db'
import { newestUndoStep, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapLink, MapNode } from '../src/models/maps/map-doc'

/**
 * The Canvas's selection bar, its pickers and the marks, in a real browser
 * with a trusted mouse and keys: the bar over a part, a note, several things
 * and a timeline, each button doing its job, More… opening the menu, Tab /
 * arrows / Esc, the bar hidden while dragging and typing; a preset and a
 * custom color from the bar and from Color › Custom color…, one undo step
 * each; Edit types… opening Settings on Maps; the date mark after Dates…, a
 * click on it, a task item's mark, the user's row-date words, the push; a
 * timeline's bars, ends and diamonds dragged, undone, put back with Esc, a
 * task's bar not moving; the width handle, its limits, its reset, its undo
 * and the push; a line into a part's bottom while its + line shows; a grid
 * column's header.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const KINDS = [
  { id: 1, name: 'Question', icon: 'question', color: '#5b8def', sortOrder: 0 },
  { id: 2, name: 'Risk', icon: 'risk', color: '#e2675f', sortOrder: 1 },
]

/** The local day `n` days from today, as stored. */
function dayIn(n: number): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** Day `key` as a map writes it in figures: `MM/DD`, with its year when that is not this one. */
const mmdd = (key: string) => `${key.slice(5, 7)}/${key.slice(8, 10)}${key.startsWith(`${new Date().getFullYear()}-`) ? '' : `/${key.slice(0, 4)}`}`

const part = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId: null, order, role: 'part', text: id, at: { x, y }, ...extra })
const note = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId: null, order, role: 'item', text: id, at: { x, y }, ...extra })
const item = (id: string, parentId: string, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })
const timeline = (id: string, x: number, y: number, order: number): MapNode => ({ id, parentId: null, order, role: 'timeline', text: 'Timeline', at: { x, y } })

async function openMap(page: Page, nodes: (taskId: number) => MapNode[], { links = [], settings }: { links?: MapLink[]; settings?: Record<string, string> } = {}): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Call the bakery', doInDays: 3, dueInDays: 9 }], settings })
  const { todos } = await readStores(page, ['todos'])
  const taskId = Number(todos?.find((t) => t.title === 'Call the bakery')?.id)
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Bar', sortOrder: 0, view: 'canvas', nodes: nodes(taskId), links, createdAt: AT, modifiedAt: AT }], mapKinds: KINDS },
  })
  await page.evaluate(() => {
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
    localStorage.removeItem('todo2-maps-open-map')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
}

async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}
const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })
const nodeOf = async (page: Page, id: string) => (await storedMap(page)).nodes.find((n) => n.id === id)
const undoCount = (page: Page) => page.evaluate(async () => {
  const mod = (await import(/* @vite-ignore */ '/src/stores/undo-store.ts' as string)) as { useUndoStore: { getState: () => { undoStack: unknown[] } } }
  return mod.useUndoStore.getState().undoStack.length
})

const nodeEl = (page: Page, id: string) => page.locator(`[data-map-node="${id}"]`).first()
const topEl = (page: Page, id: string) => page.locator(`[data-canvas-top="${id}"]`)
const head = (page: Page, id: string) => page.locator(`[data-canvas-box="${id}"] > header`)
const bar = (page: Page, name: string) => page.getByRole('toolbar', { name })
const barButtons = (page: Page, name: string) => bar(page, name).getByRole('button')
const names = (page: Page, name: string) => barButtons(page, name).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
const toPage = (page: Page) => page.getByRole('region', { name: 'Maps' })
const mark = (page: Page, id: string) => page.locator(`[data-map-date-mark="${id}"]`).first()

async function box(loc: Locator) {
  const b = await loc.boundingBox()
  if (!b) throw new Error('not drawn')
  return b
}

/** Clicks a note on its padding (not its words): it is selected. */
async function selectNote(page: Page, id: string) {
  const b = await box(nodeEl(page, id))
  await page.mouse.click(b.x + b.width - 6, b.y + b.height - 5)
  await expect(nodeEl(page, id)).toHaveAttribute('data-selected', '')
}

async function selectPart(page: Page, id: string) {
  const b = await box(head(page, id))
  await page.mouse.click(b.x + b.width - 6, b.y + 4)
  await expect(page.locator(`[data-canvas-box="${id}"]`)).toHaveAttribute('data-selected', '')
}

test.describe('the bar over the selection', () => {
  test('one box: Type, Color, Dates…, Connect to…, More… just above it, clear of its handles, each doing its job', async ({ page }) => {
    await openMap(page, () => [part('P', 300, 300, 0), item('p1', 'P', 0), note('N', 800, 300, 1)])
    await expect(bar(page, 'Box')).toHaveCount(0)
    await selectPart(page, 'P')
    await expect.poll(() => names(page, 'Box')).toEqual(['Type', 'Color', 'Dates…', 'Connect to…', 'More…'])
    // Above the part, clear of its top handle's 22px target, never covering it.
    const b = await box(bar(page, 'Box'))
    const p = await box(topEl(page, 'P'))
    expect(b.y + b.height).toBeLessThanOrEqual(p.y - 22)
    expect(Math.abs(b.x + b.width / 2 - (p.x + p.width / 2))).toBeLessThan(2)
    // Type: the type list, Edit types… at its foot; a pick sets it.
    await bar(page, 'Box').getByRole('button', { name: 'Type' }).click()
    const types = page.getByRole('menu', { name: 'Type' })
    await expect(types.getByRole('menuitemradio').or(types.getByRole('menuitem'))).toHaveText(['None', 'Question', 'Risk', 'Edit types…'])
    await types.getByRole('menuitemradio', { name: 'Risk' }).click()
    await stored(async () => (await nodeOf(page, 'P'))?.kindId).toBe(2)
    // Dates…: its popover.
    await bar(page, 'Box').getByRole('button', { name: 'Dates…' }).click()
    await expect(page.getByRole('dialog', { name: 'Dates' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Dates' })).toHaveCount(0)
    // More…: the part's own menu, at the bar.
    await toPage(page).focus()
    await selectPart(page, 'P')
    await bar(page, 'Box').getByRole('button', { name: 'More…' }).click()
    await expect(page.getByRole('menu', { name: 'Item P' })).toBeVisible()
    await menuRow(page, 'Add tasks…')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    // Link to…: pointing from the part; the next node clicked is its other end.
    await bar(page, 'Box').getByRole('button', { name: 'Connect to…' }).click()
    await expect(page.locator('[data-map-canvas]')).toHaveAttribute('data-linking', '')
    const n = await box(nodeEl(page, 'N'))
    await page.mouse.click(n.x + n.width / 2, n.y + n.height / 2)
    await stored(async () => (await storedMap(page)).links.map((l) => [l.from, l.to])).toEqual([['P', 'N']])
  })

  test('one note: Make a task among its buttons; a task note has no Dates nor Make a task, and has Open', async ({ page }) => {
    await openMap(page, (taskId) => [note('N', 300, 300, 0), note('T', 700, 300, 1, { taskId })])
    await selectNote(page, 'N')
    await expect.poll(() => names(page, 'Note')).toEqual(['Type', 'Color', 'Dates…', 'Connect to…', 'Make a task', 'More…'])
    await bar(page, 'Note').getByRole('button', { name: 'Make a task' }).click()
    await expect(page.getByRole('dialog', { name: 'Quick add task' })).toBeVisible()
    await page.keyboard.press('Escape')
    await selectNote(page, 'T')
    await expect.poll(() => names(page, 'Note')).toEqual(['Type', 'Color', 'Connect to…', 'Open', 'More…'])
  })

  test('several: Group, Move to, Type, More and Clear; Group into a box and Remove each one step', async ({ page }) => {
    await openMap(page, () => [note('A', 300, 300, 0), note('B', 560, 300, 1)])
    await selectNote(page, 'A')
    const b = await box(nodeEl(page, 'B'))
    await page.keyboard.down('Shift')
    await page.mouse.click(b.x + b.width - 6, b.y + b.height - 5)
    await page.keyboard.up('Shift')
    await expect.poll(() => names(page, 'Selection')).toEqual(['Group into a box', 'Move to…', 'Type', 'More…', 'Clear selection'])
    await bar(page, 'Selection').getByRole('button', { name: 'More…' }).click()
    await expect(page.getByRole('menu', { name: 'Selection' })).toBeVisible()
    await page.getByRole('menuitem', { name: /^Remove/ }).click()
    await stored(async () => (await storedMap(page)).nodes.length).toBe(0)
    await expect(bar(page, 'Selection')).toHaveCount(0)
    await toPage(page).focus()
    await page.keyboard.press('Control+z')
    await stored(async () => (await storedMap(page)).nodes.length).toBe(2)
    await page.keyboard.press('Control+a')
    await bar(page, 'Selection').getByRole('button', { name: 'Group into a box' }).click()
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'part').length).toBe(1)
    expect(await newestUndoStep(page)).toBe('Grouped 2 notes into a box')
  })

  test('a timeline: Boxes shown, Scale and Remove', async ({ page }) => {
    await openMap(page, () => [part('P', 60, 60, 0, { start: dayIn(1) }), timeline('TL', 60, 300, 1)])
    const h = await box(page.locator('[data-map-timeline="TL"] > header'))
    await page.mouse.click(h.x + h.width - 8, h.y + 6)
    await expect.poll(() => names(page, 'Timeline')).toEqual(['Boxes shown', 'Scale', 'Remove'])
    await bar(page, 'Timeline').getByRole('button', { name: 'Boxes shown' }).click()
    const shows = page.getByRole('menu', { name: 'Boxes shown' })
    await shows.getByRole('menuitemcheckbox', { name: 'P' }).click()
    await stored(async () => (await nodeOf(page, 'TL'))?.shows).toEqual({ parts: [], loose: true })
    await page.keyboard.press('Escape')
    await bar(page, 'Timeline').getByRole('button', { name: 'Remove' }).click()
    await stored(async () => (await nodeOf(page, 'TL'))).toBeUndefined()
  })

  test('keys: Tab reaches the bar, arrows move inside it, Esc gives the canvas back (still selected); also on a line’s bar', async ({ page }) => {
    await openMap(page, () => [part('P', 300, 300, 0), note('N', 800, 300, 1)], { links: [{ id: 'l1', from: 'P', to: 'N' }] })
    await selectPart(page, 'P')
    await page.keyboard.press('Tab')
    const buttons = barButtons(page, 'Box')
    await expect(buttons.nth(0)).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(buttons.nth(1)).toBeFocused()
    await page.keyboard.press('End')
    await expect(buttons.last()).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(buttons.nth(0)).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(buttons.last()).toBeFocused()
    // Enter on More… opens the menu from the keys.
    await page.keyboard.press('Enter')
    await expect(page.getByRole('menu', { name: 'Item P' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(buttons.last()).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(toPage(page)).toBeFocused()
    await expect(page.locator('[data-canvas-box="P"]')).toHaveAttribute('data-selected', '')
    // The line's bar: the same keys.
    const mid = await page.evaluate(() => {
      const world = document.querySelector<HTMLElement>('[data-canvas-world]')
      const path = document.querySelector<SVGPathElement>('[data-map-link="l1"] path[data-line]')
      if (!world || !path) throw new Error('no line')
      const o = world.getBoundingClientRect()
      const pt = path.getPointAtLength(path.getTotalLength() / 2)
      return { x: o.left + pt.x, y: o.top + pt.y }
    })
    await page.mouse.click(mid.x, mid.y)
    await expect(bar(page, 'Line')).toBeVisible()
    await page.keyboard.press('Tab')
    const line = barButtons(page, 'Line')
    await expect(line.nth(0)).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(line.nth(1)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(toPage(page)).toBeFocused()
  })

  test('hidden while dragging, nudging and typing; back after', async ({ page }) => {
    await openMap(page, () => [note('N', 300, 300, 0)])
    await selectNote(page, 'N')
    await expect(bar(page, 'Note')).toBeVisible()
    const b = await box(nodeEl(page, 'N'))
    await page.mouse.move(b.x + b.width - 6, b.y + b.height - 5)
    await page.mouse.down()
    await page.mouse.move(b.x + 60, b.y + 60, { steps: 6 })
    await expect(bar(page, 'Note')).toHaveCount(0)
    await page.mouse.up()
    await expect(bar(page, 'Note')).toBeVisible()
    // Nudged: hidden while the arrow is held.
    await page.keyboard.down('ArrowRight')
    await expect(bar(page, 'Note')).toHaveCount(0)
    await page.keyboard.up('ArrowRight')
    await expect(bar(page, 'Note')).toBeVisible()
    // Typing: hidden.
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-canvas-field="N"]')).toBeFocused()
    await expect(bar(page, 'Note')).toHaveCount(0)
  })

  test('near the viewport’s top it pins to the top edge over the thing’s own top, and stays inside the viewport', async ({ page }) => {
    await openMap(page, () => [note('N', 900, 4, 0)])
    await selectNote(page, 'N')
    const b = await box(bar(page, 'Note'))
    const vp = await box(page.locator('[data-map-canvas]'))
    expect(Math.round(b.y - vp.y)).toBe(8)
    expect(b.x + b.width).toBeLessThanOrEqual(vp.x + vp.width - 7)
  })
})

test.describe('color', () => {
  test('from the bar: a preset is one step; a custom color typed in the open picker is one step', async ({ page }) => {
    await openMap(page, () => [note('N', 300, 300, 0)])
    await selectNote(page, 'N')
    await bar(page, 'Note').getByRole('button', { name: 'Color' }).click()
    const picker = page.getByRole('dialog', { name: 'Color' })
    await expect(picker.getByRole('radio', { name: 'Same as type' })).toBeChecked()
    await picker.getByRole('radio', { name: 'Rose' }).click()
    await stored(async () => (await nodeOf(page, 'N'))?.color).toMatch(/^#/)
    expect(await newestUndoStep(page)).toBe('Changed the color of “N”')
    const before = await undoCount(page)
    const hex = picker.locator('input[type="text"]')
    await hex.fill('#123456')
    await hex.fill('#224466')
    await hex.fill('#336699')
    await stored(async () => (await nodeOf(page, 'N'))?.color).toBe('#336699')
    expect(await undoCount(page)).toBe(before + 1)
    await page.keyboard.press('Escape')
    await toPage(page).focus()
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'N'))?.color).not.toBe('#336699')
    expect((await nodeOf(page, 'N'))?.color).not.toBe('#224466')
  })

  test('from the menu: Custom color… opens the picker; a custom color reads checked there, with its swatch', async ({ page }) => {
    await openMap(page, () => [note('N', 300, 300, 0)])
    await nodeEl(page, 'N').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Color' }).hover()
    await page.getByRole('menuitemradio', { name: 'Custom color…' }).click()
    const picker = page.getByRole('dialog', { name: 'Color' })
    await picker.locator('input[type="text"]').fill('#abcdef')
    await stored(async () => (await nodeOf(page, 'N'))?.color).toBe('#abcdef')
    expect(await newestUndoStep(page)).toBe('Changed the color of “N”')
    await page.keyboard.press('Escape')
    await nodeEl(page, 'N').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Color' }).hover()
    await expect(page.getByRole('menuitemradio', { name: 'Custom color…' })).toHaveAttribute('aria-checked', 'true')
  })
})

test.describe('Edit types…', () => {
  test('at the foot of the menu’s Type › and the glyph’s picker, it opens Settings on Maps', async ({ page }) => {
    await openMap(page, () => [part('P', 300, 300, 0), item('p1', 'P', 0, { kindId: 1 })])
    await nodeEl(page, 'p1').locator('[data-map-words]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Type' }).hover()
    await page.getByRole('menuitem', { name: 'Edit types…' }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings.getByRole('list', { name: 'Types' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(settings).toHaveCount(0)
    const glyph = page.locator('[data-canvas-item="p1"] [data-canvas-kind]')
    await expect(glyph).toHaveAttribute('data-tooltip', 'Type')
    await glyph.click()
    await page.getByRole('menu', { name: 'Type' }).getByRole('menuitem', { name: 'Edit types…' }).click()
    await expect(settings.getByRole('list', { name: 'Types' })).toBeVisible()
  })
})

test.describe('the date mark', () => {
  test('shows after Dates… is set; a click opens Dates…; in the Outline too; never in a timeline’s rows', async ({ page }) => {
    await openMap(page, () => [note('N', 300, 300, 0), timeline('TL', 300, 500, 1)])
    await expect(mark(page, 'N')).toHaveCount(0)
    await nodeEl(page, 'N').click({ button: 'right' })
    await (await menuRow(page, 'Dates…')).click()
    const dates = page.getByRole('dialog', { name: 'Dates' })
    await dates.getByRole('textbox', { name: 'Start date' }).fill('1/18')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await expect(mark(page, 'N')).toBeVisible()
    await expect(mark(page, 'N')).toHaveText(/^\d\d\/\d\d(\/\d{4})?$/)
    await expect(page.locator('[data-timeline-row] [data-map-date-mark]')).toHaveCount(0)
    await mark(page, 'N').click()
    await expect(dates).toBeVisible()
    await page.keyboard.press('Escape')
    // The Outline: the same mark after the words.
    await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Outline' }).click()
    await expect(page.locator('[data-outline-row="N"] [data-map-date-mark]')).toHaveText(/^\d\d\/\d\d(\/\d{4})?$/)
  })

  test('in the user’s row-date words: relative for one day, a range numeric at both ends', async ({ page }) => {
    await openMap(page, () => [note('N', 300, 300, 0, { start: dayIn(0), end: dayIn(20) }), note('M', 700, 300, 1, { start: dayIn(0) })])
    await expect(mark(page, 'N')).toHaveText(`${mmdd(dayIn(0))} – ${mmdd(dayIn(20))}`)
    await expect(mark(page, 'M')).toHaveText('Today')
  })

  test('numeric row dates: MM/DD, with the year when it is not this one', async ({ page }) => {
    await openMap(page, () => [note('N', 300, 300, 0, { start: dayIn(0) })], { settings: { rowDates: 'numeric' } })
    await expect(mark(page, 'N')).toHaveText(mmdd(dayIn(0)))
    await page.evaluate(async () => {
      const mod = (await import(/* @vite-ignore */ '/src/stores/maps/maps-store.ts' as string)) as { useMapsStore: { getState: () => { setNodeDates: (id: string, s: string, e: string | null) => void } } }
      mod.useMapsStore.getState().setNodeDates('N', '2024-06-10', null)
    })
    await expect(mark(page, 'N')).toHaveText('06/10/2024')
  })

  test('a task item’s mark is its task’s dates, quieter; a click opens the task', async ({ page }) => {
    await openMap(page, (taskId) => [part('P', 300, 300, 0), item('t', 'P', 0, { taskId })])
    const m = mark(page, 't')
    await expect(m).toHaveText(new RegExp(` – ${mmdd(dayIn(9))}$`))
    await expect(m).toHaveCSS('opacity', '0.75')
    await m.click()
    await expect(page.getByRole('dialog', { name: 'Edit task' })).toBeVisible()
  })

  test('is measured with its thing: a part that grows by it pushes its neighbor', async ({ page }) => {
    await openMap(page, () => [part('Alpha beta gamma', 100, 100, 0), item('a1', 'Alpha beta gamma', 0), part('B', 400, 100, 1), item('b1', 'B', 0)])
    // B just clear of A.
    const a = await box(topEl(page, 'Alpha beta gamma'))
    const bx = Math.round(a.x + a.width + 16 - (await box(page.locator('[data-canvas-world]'))).x)
    await page.evaluate(async (x) => {
      const mod = (await import(/* @vite-ignore */ '/src/stores/maps/maps-store.ts' as string)) as { useMapsStore: { getState: () => { settlePlaces: (m: Map<string, { x: number; y: number }>) => void } } }
      mod.useMapsStore.getState().settlePlaces(new Map([['B', { x, y: 100 }]]))
    }, bx)
    await stored(async () => (await nodeOf(page, 'B'))?.at?.x).toBe(bx)
    await page.evaluate(async (start) => {
      const mod = (await import(/* @vite-ignore */ '/src/stores/maps/maps-store.ts' as string)) as { useMapsStore: { getState: () => { setNodeDates: (id: string, s: string, e: string | null) => void } } }
      mod.useMapsStore.getState().setNodeDates('Alpha beta gamma', start, null)
    }, dayIn(30))
    await expect(mark(page, 'Alpha beta gamma')).toBeVisible()
    // Out of its way by the shorter side: right, or down.
    await stored(async () => { const at = (await nodeOf(page, 'B'))?.at; return at !== undefined && (at.x > bx || at.y > 100) }).toBe(true)
    // As drawn, once B's glide to its new place has ended.
    await expect.poll(async () => {
      const a2 = await box(topEl(page, 'Alpha beta gamma'))
      const b2 = await box(topEl(page, 'B'))
      return Math.max(b2.x - (a2.x + a2.width), b2.y - (a2.y + a2.height))
    }).toBeGreaterThanOrEqual(15)
  })
})

test.describe('dragging a timeline’s marks', () => {
  const nodes = (taskId: number) => [
    part('Plan', 60, 40, 0),
    item('Bar', 'Plan', 0, { start: dayIn(7), end: dayIn(14) }),
    item('Day', 'Plan', 1, { start: dayIn(10) }),
    item('Book', 'Plan', 2, { taskId }),
    timeline('TL', 60, 260, 1),
  ]
  const dayWidth = async (page: Page) => Number(await page.locator('[data-timeline-day-width]').getAttribute('data-timeline-day-width'))
  const markOf = (page: Page, id: string) => page.locator(`[data-timeline-row="${id}"] [data-timeline-mark]`)

  async function drag(page: Page, from: { x: number; y: number }, dx: number, finish: 'up' | 'escape' = 'up') {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + dx / 2, from.y, { steps: 4 })
    await page.mouse.move(from.x + dx, from.y, { steps: 4 })
    if (finish === 'escape') {
      await page.keyboard.press('Escape')
      await page.mouse.up()
    } else {
      await page.mouse.up()
    }
  }

  test('a bar moves both dates, each end one date, a diamond as a point, by whole days, one undoable step each', async ({ page }) => {
    await openMap(page, nodes)
    const w = await dayWidth(page)
    const startsAt = await box(page.locator('[data-timeline-scale]'))
    const barBox = await box(markOf(page, 'Bar'))
    await expect(markOf(page, 'Bar')).toHaveCSS('cursor', 'move')
    await expect(page.locator('[data-timeline-row="Bar"] [data-timeline-end="end"]')).toHaveCSS('cursor', 'ew-resize')
    // The bar: +3 days.
    await drag(page, { x: barBox.x + barBox.width / 2, y: barBox.y + barBox.height / 2 }, 3 * w + 1)
    await stored(async () => [(await nodeOf(page, 'Bar'))?.start, (await nodeOf(page, 'Bar'))?.end]).toEqual([dayIn(10), dayIn(17)])
    expect(await newestUndoStep(page)).toBe('Set the dates of “Bar”')
    // Its end: +2 days.
    const b2 = await box(markOf(page, 'Bar'))
    await drag(page, { x: b2.x + b2.width - 1, y: b2.y + b2.height / 2 }, 2 * w)
    await stored(async () => (await nodeOf(page, 'Bar'))?.end).toBe(dayIn(19))
    // Its start: -4 days.
    const b3 = await box(markOf(page, 'Bar'))
    await drag(page, { x: b3.x + 1, y: b3.y + b3.height / 2 }, -4 * w)
    await stored(async () => [(await nodeOf(page, 'Bar'))?.start, (await nodeOf(page, 'Bar'))?.end]).toEqual([dayIn(6), dayIn(19)])
    // A diamond: +5 days.
    const d = await box(markOf(page, 'Day'))
    await drag(page, { x: d.x + d.width / 2, y: d.y + d.height / 2 }, 5 * w)
    await stored(async () => (await nodeOf(page, 'Day'))?.start).toBe(dayIn(15))
    expect((await nodeOf(page, 'Day'))?.end).toBeUndefined()
    // Undo: one step each.
    await toPage(page).focus()
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'Day'))?.start).toBe(dayIn(10))
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'Bar'))?.start).toBe(dayIn(10))
    void startsAt
  })

  test('the axis stays still mid-drag; Esc puts the bar back; a task’s bar does not move', async ({ page }) => {
    await openMap(page, nodes)
    const w = await dayWidth(page)
    const axisStart = await page.locator('[data-timeline-axis-start]').getAttribute('data-timeline-axis-start')
    const b = await box(markOf(page, 'Bar'))
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2 + 60 * w, b.y + b.height / 2, { steps: 8 })
    // Past the axis's end: the axis is as it was until let go.
    await expect(page.locator('[data-timeline-axis-start]')).toHaveAttribute('data-timeline-axis-start', axisStart ?? '')
    await expect(markOf(page, 'Bar')).toHaveAttribute('data-dragging', 'move')
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(markOf(page, 'Bar')).not.toHaveAttribute('data-dragging', /./)
    expect((await nodeOf(page, 'Bar'))?.start).toBe(dayIn(7))
    // A task's bar: look-only, with its tooltip.
    const t = markOf(page, 'Book')
    await expect(t).toHaveAttribute('data-tooltip', /The task’s dates/)
    // A press on it is the timeline's (its body): the bar keeps its place on the axis, its task its dates.
    const track = page.locator('[data-timeline-row="Book"] [data-timeline-mark]').locator('xpath=..')
    const offset = async () => (await box(t)).x - (await box(track)).x
    const before = await offset()
    const tb = await box(t)
    await drag(page, { x: tb.x + tb.width / 2, y: tb.y + tb.height / 2 }, 5 * w)
    expect(Math.abs((await offset()) - before)).toBeLessThan(0.5)
    await expect(t).not.toHaveAttribute('data-dragging', /./)
  })
})

test.describe('the width handle', () => {
  const handle = (page: Page, id: string) => page.locator(`[data-map-width-handle="${id}"]`)

  async function dragHandle(page: Page, id: string, dx: number) {
    const h = await box(handle(page, id))
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
    await page.mouse.down()
    await page.mouse.move(h.x + h.width / 2 + dx / 2, h.y + h.height / 2, { steps: 4 })
    await page.mouse.move(h.x + h.width / 2 + dx, h.y + h.height / 2, { steps: 4 })
    await page.mouse.up()
  }

  test('a selected note’s width follows the handle, held in its limits; a double-click gives its own width back; one undo step each', async ({ page }) => {
    await openMap(page, () => [note('N', 300, 300, 0)])
    await expect(handle(page, 'N')).toHaveCount(0)
    await selectNote(page, 'N')
    await expect(handle(page, 'N')).toHaveCSS('cursor', 'ew-resize')
    await dragHandle(page, 'N', 100)
    await stored(async () => (await nodeOf(page, 'N'))?.width).toBe(296)
    expect(await newestUndoStep(page)).toBe('Resized “N”')
    await expect.poll(async () => Math.round((await box(nodeEl(page, 'N'))).width)).toBe(296)
    await dragHandle(page, 'N', -600)
    await stored(async () => (await nodeOf(page, 'N'))?.width).toBe(140)
    await dragHandle(page, 'N', 1200)
    await stored(async () => (await nodeOf(page, 'N'))?.width).toBe(720)
    await handle(page, 'N').dblclick()
    await stored(async () => (await nodeOf(page, 'N'))?.width).toBeUndefined()
    await expect.poll(async () => Math.round((await box(nodeEl(page, 'N'))).width)).toBe(196)
    await toPage(page).focus()
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'N'))?.width).toBe(720)
  })

  test('a part made wider pushes its neighbor, in the same step; no handle on a grid part', async ({ page }) => {
    await openMap(page, () => [part('A', 100, 100, 0), item('a1', 'A', 0), part('B', 320, 100, 1), item('b1', 'B', 0), part('G', 100, 400, 2, { form: 'grid' }), item('g1', 'G', 0)])
    await selectPart(page, 'A')
    await dragHandle(page, 'A', 160)
    await stored(async () => (await nodeOf(page, 'A'))?.width).toBeGreaterThan(290)
    // B moved out of its way (the shorter way out), clear of it.
    await stored(async () => (await nodeOf(page, 'B'))?.at).not.toEqual({ x: 320, y: 100 })
    await expect.poll(async () => {
      const a = await box(topEl(page, 'A'))
      const b = await box(topEl(page, 'B'))
      // A's measured box: its + line (shown while it is selected) is no part of it.
      const add = (await page.locator('[data-canvas-add="A"]').boundingBox())?.height ?? 0
      return b.x >= a.x + a.width + 15 || b.y >= a.y + a.height - add + 15
    }).toBe(true)
    await toPage(page).focus()
    await page.keyboard.press('Control+z')
    await stored(async () => [(await nodeOf(page, 'A'))?.width, (await nodeOf(page, 'B'))?.at]).toEqual([undefined, { x: 320, y: 100 }])
    await selectPart(page, 'G')
    await expect(handle(page, 'G')).toHaveCount(0)
  })
})

test('a line into a part’s bottom meets the box as drawn, its + line too, and the bottom handle sits below it', async ({ page }) => {
  await openMap(page, () => [part('P', 300, 100, 0), item('p1', 'P', 0), note('N', 300, 450, 1)], { links: [{ id: 'l1', from: 'N', to: 'P', toSide: 'bottom', fromSide: 'top' }] })
  const endOf = () => page.evaluate(() => {
    const world = document.querySelector<HTMLElement>('[data-canvas-world]')
    const path = document.querySelector('[data-map-link="l1"] path[data-line]')
    if (!world || !path) throw new Error('no line')
    const o = world.getBoundingClientRect()
    const n = (path.getAttribute('d') ?? '').match(/-?[\d.]+/g)?.map(Number) ?? []
    return { x: o.left + (n[6] ?? NaN), y: o.top + (n[7] ?? NaN) }
  })
  await head(page, 'P').hover()
  await expect(page.locator('[data-canvas-add="P"]')).toBeVisible()
  const p = await box(page.locator('[data-canvas-box="P"]'))
  await expect.poll(async () => Math.abs((await endOf()).y - (p.y + p.height + 3))).toBeLessThan(1.5)
  const h = await box(page.locator('[data-map-link-handle][data-node="P"][data-side="bottom"]:not([hidden])'))
  expect(h.y).toBeGreaterThanOrEqual(p.y + p.height - 0.5)
  // Let go: the line meets the box without its + line.
  await page.mouse.move(1000, 700)
  await expect(page.locator('[data-canvas-add="P"]')).toBeHidden()
  const p2 = await box(page.locator('[data-canvas-box="P"]'))
  await expect.poll(async () => Math.abs((await endOf()).y - (p2.y + p2.height + 3))).toBeLessThan(1.5)
})

test('a grid column’s header: a click anywhere opens its menu, a double-click renames it', async ({ page }) => {
  await openMap(page, () => [part('G', 100, 100, 0, { form: 'grid', columns: [{ id: 'c1', name: 'Owner' }] }), item('g1', 'G', 0)])
  const th = page.locator('[data-grid-column="c1"]')
  const b = await box(th)
  await page.mouse.click(b.x + 10, b.y + b.height / 2)
  await expect(page.getByRole('menu', { name: 'Column' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.dblclick(b.x + 10, b.y + b.height / 2)
  await expect(page.getByRole('textbox', { name: 'Column name' })).toBeFocused()
  await expect(page.getByRole('menu', { name: 'Column' })).toHaveCount(0)
  await page.keyboard.type('Lead')
  await page.keyboard.press('Enter')
  await stored(async () => (await nodeOf(page, 'G'))?.columns?.[0]?.name).toBe('Lead')
})
