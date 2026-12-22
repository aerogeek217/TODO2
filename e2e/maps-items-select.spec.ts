import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { drag, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Several items selected inside one box, note or Unsorted, in a real
 * browser with trusted mouse and keys: Ctrl-click and Shift-click, Shift+↓,
 * the selected-row look (a selected task row's), dragging them together to
 * another box, to Unsorted and onto the canvas (each one step), Delete with
 * the undo bar, Tab, the selection's bar (Type, Dates…), a plain click and
 * typing letting go, and a table's rows.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const KINDS = [{ id: 1, name: 'Idea', icon: 'question', color: '#5b8def', sortOrder: 0 }]

const box = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId: null, order, role: 'part', text: id, at: { x, y }, ...extra })
const note = (id: string, x: number, y: number, order: number): MapNode => ({ id, parentId: null, order, role: 'item', text: id, at: { x, y } })
const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })

/** The Spring fair: a box of stalls, a box of games, a note of signs, Unsorted, and a budget shown as a table. */
const FAIR: MapNode[] = [
  box('Stalls', 80, 80, 0),
  item('Lemonade', 'Stalls', 0),
  item('Cakes', 'Stalls', 1),
  item('Plants', 'Stalls', 2),
  item('Books', 'Stalls', 3),
  item('Crafts', 'Stalls', 4),
  box('Games', 520, 80, 1),
  item('Ring toss', 'Games', 0),
  note('Signs', 80, 480, 2),
  item('Entrance', 'Signs', 0),
  item('Parking', 'Signs', 1),
  box('Budget', 520, 420, 3, { form: 'grid' }),
  item('Tables', 'Budget', 0),
  item('Tents', 'Budget', 1),
  item('Prizes', 'Budget', 2),
  item('Raffle', null, 4),
  item('Music', null, 5),
]

async function openFair(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Order the tents' }] })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Spring fair', sortOrder: 0, view: 'canvas', nodes: FAIR, links: [], createdAt: AT, modifiedAt: AT }], mapKinds: KINDS },
  })
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('todo2-maps-')) localStorage.removeItem(k)
    localStorage.setItem('todo2-maps-view-1', JSON.stringify({ x: 0, y: 0, zoom: 1 }))
  })
  await page.goto('/#/maps')
  await page.locator('[data-map-canvas]').waitFor()
}

async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}
const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })
const kids = async (page: Page, id: string | null) => (await storedMap(page)).nodes.filter((n) => n.parentId === id).sort((a, b) => a.order - b.order).map((n) => n.id)
const nodeOf = async (page: Page, id: string) => (await storedMap(page)).nodes.find((n) => n.id === id)

const words = (page: Page, id: string) => page.locator(`[data-map-words="${id}"]`).first()
const row = (page: Page, id: string) => page.locator(`[data-canvas-item="${id}"], [data-canvas-unsorted-row="${id}"]`).first()
const picked = (page: Page) => page.locator('[data-map-canvas] [data-item-selected]')
const pickedIds = (page: Page) => picked(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-canvas-item') ?? e.getAttribute('data-grid-row') ?? e.getAttribute('data-canvas-unsorted-row')))
const bar = (page: Page, name: string) => page.getByRole('toolbar', { name })
const undoBar = (page: Page) => page.locator('[data-snackbar-live]')

async function middle(loc: Locator): Promise<{ x: number; y: number }> {
  const b = await loc.boundingBox()
  if (!b) throw new Error('not drawn')
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

/** A plain click in item `id`'s words (the caret there), then Shift-click to `to`: the run selected. */
async function selectRun(page: Page, id: string, to: string): Promise<void> {
  await words(page, id).click()
  await expect(page.locator(`[data-canvas-field="${id}"]`)).toBeFocused()
  await words(page, to).click({ modifiers: ['Shift'] })
}

test.describe('selecting items', () => {
  test('Ctrl-click and Shift-click select the rows, marked as a selected task row is; the caret’s row keeps its ring', async ({ page }) => {
    await openFair(page)
    // A selected task row's fill, in this run, on the Tasks page.
    await page.goto('/#/')
    await page.locator('span[data-task-title="Order the tents"]').click()
    const taskRow = page.locator('[data-selected="true"]').first()
    await expect(taskRow).toBeVisible()
    const taskFill = await taskRow.evaluate((el) => getComputedStyle(el).backgroundColor)
    await page.goto('/#/maps')
    await page.locator('[data-map-canvas]').waitFor()

    await selectRun(page, 'Lemonade', 'Plants')
    await expect.poll(() => pickedIds(page)).toEqual(['Lemonade', 'Cakes', 'Plants'])
    await words(page, 'Crafts').click({ modifiers: ['Control'] })
    await expect.poll(() => pickedIds(page)).toEqual(['Lemonade', 'Cakes', 'Plants', 'Crafts'])
    await words(page, 'Cakes').click({ modifiers: ['Control'] })
    await expect.poll(() => pickedIds(page)).toEqual(['Lemonade', 'Plants', 'Crafts'])

    expect(taskFill).not.toBe('rgba(0, 0, 0, 0)')
    expect(await row(page, 'Lemonade').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(taskFill)
    // The caret's row (the last clicked) keeps its ring; a row not selected has no fill.
    await expect(page.locator('[data-canvas-field="Cakes"]')).toBeFocused()
    expect(await row(page, 'Cakes').evaluate((el) => getComputedStyle(el).boxShadow)).toContain('inset')
    expect(await row(page, 'Books').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')

    // Ctrl-click extends the selection into another box.
    await words(page, 'Ring toss').click({ modifiers: ['Control'] })
    await expect.poll(() => pickedIds(page)).toEqual(['Lemonade', 'Plants', 'Crafts', 'Ring toss'])
    await expect(page.locator('[data-canvas-field="Ring toss"]')).toBeFocused()
  })

  test('gather branches across boxes, notes and Unsorted with Ctrl+G, undo and create a destination @smoke', async ({ page }) => {
    await openFair(page)
    const gather = async () => {
      await words(page, 'Cakes').click()
      for (const id of ['Ring toss', 'Entrance', 'Music']) await words(page, id).click({ modifiers: ['Control'] })
      await expect(bar(page, 'Items')).toContainText('4 selected')
      await expect(bar(page, 'Tools')).toHaveCount(0)
    }
    await gather()
    await page.keyboard.press('Control+g')
    await stored(async () => (await nodeOf(page, 'Cakes'))?.parentId).not.toBe('Stalls')
    const id = (await nodeOf(page, 'Cakes'))?.parentId
    if (!id) throw new Error('Expected a new box')
    await stored(() => kids(page, id)).toEqual(['Cakes', 'Ring toss', 'Entrance', 'Music'])
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'Cakes'))?.parentId).toBe('Stalls')
    await gather()
    await bar(page, 'Items').getByRole('button', { name: 'Move to…' }).click()
    const field = page.getByRole('combobox', { name: 'Find a box' })
    await field.press('ArrowDown')
    await expect(page.getByRole('option', { selected: true })).toHaveText('Games')
    await field.fill('Publicity')
    await field.press('Enter')
    await stored(async () => (await storedMap(page)).nodes.find((n) => n.text === 'Publicity')?.role).toBe('part')
    await expect(bar(page, 'Tools')).toBeVisible()
    await page.getByRole('button', { name: 'Outline', exact: true }).click()
    await page.locator('[data-outline-field="Crafts"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Move to…' }).click()
    await expect(page.getByRole('option').first()).toHaveText('Publicity')
    await field.press('Enter')
    await stored(async () => (await nodeOf(page, 'Crafts'))?.parentId).toBe((await nodeOf(page, 'Cakes'))?.parentId)
  })

  test('Move to… offers Create below the boxes that match, but not for a name a box already has', async ({ page }) => {
    await openFair(page)
    await words(page, 'Cakes').click()
    await words(page, 'Ring toss').click({ modifiers: ['Control'] })
    await bar(page, 'Items').getByRole('button', { name: 'Move to…' }).click()
    const field = page.getByRole('combobox', { name: 'Find a box' })
    const options = page.getByRole('listbox', { name: 'Destinations' }).getByRole('option')
    await field.fill('games')
    await expect(options).toHaveText(['Games'])
    await field.fill('Game')
    await expect(options).toHaveText(['Games', 'Create “Game” and move here'])
    await expect(page.getByRole('option', { selected: true })).toHaveText('Games')
    await field.press('ArrowDown')
    await expect(page.getByRole('option', { selected: true })).toHaveText('Create “Game” and move here')
    await field.press('Enter')
    await stored(async () => (await storedMap(page)).nodes.find((n) => n.text === 'Game')?.role).toBe('part')
    const made = (await storedMap(page)).nodes.find((n) => n.text === 'Game')?.id ?? ''
    expect(await kids(page, made)).toEqual(['Cakes', 'Ring toss'])
    await page.keyboard.press('Control+z')
    await stored(async () => (await storedMap(page)).nodes.some((n) => n.text === 'Game')).toBe(false)
    expect((await nodeOf(page, 'Cakes'))?.parentId).toBe('Stalls')
  })

  test('Tab on rows and a loose note together leaves the note out of the box before it', async ({ page }) => {
    await openFair(page)
    await words(page, 'Signs').click()
    await words(page, 'Cakes').click({ modifiers: ['Control'] })
    await expect(bar(page, 'Items')).toContainText('2 selected')
    await page.keyboard.press('Tab')
    await stored(async () => (await nodeOf(page, 'Cakes'))?.parentId).toBe('Lemonade')
    const signs = await nodeOf(page, 'Signs')
    expect([signs?.parentId, signs?.at]).toEqual([null, { x: 80, y: 480 }])
  })

  test('the item menu uses the same indentation as Tab and Shift+Tab', async ({ page }) => {
    await openFair(page)
    await words(page, 'Cakes').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Indent', exact: true }).click()
    await stored(async () => (await nodeOf(page, 'Cakes'))?.parentId).toBe('Lemonade')
    await page.keyboard.press('Shift+F10')
    await page.getByRole('menuitem', { name: 'Outdent', exact: true }).click()
    await stored(async () => (await nodeOf(page, 'Cakes'))?.parentId).toBe('Stalls')
  })

  test('a loose note and a row group together in either selection order', async ({ page }) => {
    await openFair(page)
    for (const [first, second] of [['Signs', 'Cakes'], ['Cakes', 'Signs']] as const) {
      await words(page, first).click()
      await words(page, second).click({ modifiers: ['Control'] })
      await expect(bar(page, 'Items')).toContainText('2 selected')
      await page.keyboard.press('Control+g')
      await stored(async () => (await nodeOf(page, 'Signs'))?.parentId).toBeTruthy()
      expect((await nodeOf(page, 'Cakes'))?.parentId).toBe((await nodeOf(page, 'Signs'))?.parentId)
      expect((await nodeOf(page, 'Entrance'))?.parentId).toBe('Signs')
      await page.keyboard.press('Control+z')
      await stored(async () => (await nodeOf(page, 'Signs'))?.parentId).toBeNull()
    }
  })

  test('Shift+↓ extends the selection a line at a time; Shift+↑ takes it back', async ({ page }) => {
    await openFair(page)
    await words(page, 'Cakes').click()
    await page.keyboard.press('Shift+ArrowDown')
    await page.keyboard.press('Shift+ArrowDown')
    await expect.poll(() => pickedIds(page)).toEqual(['Cakes', 'Plants', 'Books'])
    await expect(page.locator('[data-canvas-field="Books"]')).toBeFocused()
    await page.keyboard.press('Shift+ArrowUp')
    await expect.poll(() => pickedIds(page)).toEqual(['Cakes', 'Plants'])
  })

  test('in a note’s items and in Unsorted too; Ctrl+A takes the words, then the container’s items, then every thing', async ({ page }) => {
    await openFair(page)
    await selectRun(page, 'Entrance', 'Parking')
    await expect.poll(() => pickedIds(page)).toEqual(['Entrance', 'Parking'])
    await selectRun(page, 'Raffle', 'Music')
    await expect.poll(() => pickedIds(page)).toEqual(['Raffle', 'Music'])

    await words(page, 'Plants').click()
    await page.keyboard.press('Control+a')
    await expect(picked(page)).toHaveCount(0)
    await page.keyboard.press('Control+a')
    await expect.poll(() => pickedIds(page)).toEqual(['Lemonade', 'Cakes', 'Plants', 'Books', 'Crafts'])
    await page.keyboard.press('Control+a')
    await expect(picked(page)).toHaveCount(0)
    await expect(page.locator('[data-map-canvas] [data-selected]')).toHaveCount(4)
  })

  test('Alt+Shift+↓ moves them together', async ({ page }) => {
    await openFair(page)
    await selectRun(page, 'Cakes', 'Plants')
    await page.keyboard.press('Alt+Shift+ArrowDown')
    await stored(() => kids(page, 'Stalls')).toEqual(['Lemonade', 'Books', 'Cakes', 'Plants', 'Crafts'])
    await expect.poll(() => pickedIds(page)).toEqual(['Cakes', 'Plants'])
  })

  test('a plain click, typing a character and Esc each let go; typing goes to the caret’s item', async ({ page }) => {
    await openFair(page)
    await selectRun(page, 'Cakes', 'Books')
    await expect(picked(page)).toHaveCount(3)
    await words(page, 'Lemonade').click()
    await expect(picked(page)).toHaveCount(0)

    await selectRun(page, 'Cakes', 'Books')
    await expect(picked(page)).toHaveCount(3)
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await expect(picked(page)).toHaveCount(0)
    await stored(async () => (await nodeOf(page, 'Books'))?.text).toBe('Books!')

    await selectRun(page, 'Cakes', 'Plants')
    await page.keyboard.press('Escape')
    await expect(picked(page)).toHaveCount(0)
    await expect(page.locator('[data-canvas-field="Plants"]')).toBeFocused()
  })
})

test.describe('what a selection of items does', () => {
  test('dragging a selected child into Unsorted carries its selected parent once', async ({ page }) => {
    await openFair(page)
    await words(page, 'Signs').click()
    await words(page, 'Entrance').click({ modifiers: ['Control'] })
    await expect(bar(page, 'Items')).toContainText('2 selected')
    await drag(page, await middle(row(page, 'Entrance')), await middle(row(page, 'Music')))
    await stored(async () => (await nodeOf(page, 'Signs'))?.at).toBeUndefined()
    expect((await nodeOf(page, 'Entrance'))?.parentId).toBe('Signs')
    expect((await nodeOf(page, 'Parking'))?.parentId).toBe('Signs')
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'Signs'))?.at).toEqual({ x: 80, y: 480 })
  })

  test('dragged to another box, to Unsorted and onto the canvas, keeping its order; each one undo step', async ({ page }) => {
    await openFair(page)
    // Into Games, after Ring toss.
    await selectRun(page, 'Cakes', 'Books')
    const from = await middle(row(page, 'Plants'))
    const games = page.locator('[data-canvas-box="Games"]')
    const g = await games.boundingBox()
    if (!g) throw new Error('not drawn')
    await drag(page, from, { x: g.x + 40, y: g.y + g.height - 4 }, {
      during: async () => { await expect(page.locator('[data-canvas-marker]')).toBeVisible() },
    })
    await stored(() => kids(page, 'Games')).toEqual(['Ring toss', 'Cakes', 'Plants', 'Books'])
    expect(await kids(page, 'Stalls')).toEqual(['Lemonade', 'Crafts'])
    // Still selected, in their new box.
    await expect.poll(() => pickedIds(page)).toEqual(['Cakes', 'Plants', 'Books'])
    await page.keyboard.press('Control+z')
    await stored(() => kids(page, 'Stalls')).toEqual(['Lemonade', 'Cakes', 'Plants', 'Books', 'Crafts'])
    expect(await kids(page, 'Games')).toEqual(['Ring toss'])

    // To Unsorted, before Music.
    await selectRun(page, 'Cakes', 'Books')
    const music = await row(page, 'Music').boundingBox()
    if (!music) throw new Error('not drawn')
    await drag(page, await middle(row(page, 'Cakes')), { x: music.x + 30, y: music.y + 3 })
    await stored(async () => (await kids(page, null)).filter((id) => ['Raffle', 'Music', 'Cakes', 'Plants', 'Books'].includes(id))).toEqual(['Raffle', 'Cakes', 'Plants', 'Books', 'Music'])
    expect((await nodeOf(page, 'Cakes'))?.at).toBeUndefined()
    await page.keyboard.press('Control+z')
    await stored(() => kids(page, 'Stalls')).toEqual(['Lemonade', 'Cakes', 'Plants', 'Books', 'Crafts'])

    // Onto the empty canvas: notes in a stack that does not overlap, then selected as things on the canvas.
    await selectRun(page, 'Cakes', 'Books')
    const vp = await page.locator('[data-map-canvas]').boundingBox()
    if (!vp) throw new Error('not drawn')
    await drag(page, await middle(row(page, 'Cakes')), { x: vp.x + 980, y: vp.y + 120 })
    await stored(async () => (await kids(page, 'Stalls'))).toEqual(['Lemonade', 'Crafts'])
    // Stored one under another, each clear of the one above as drawn, at one left edge.
    await stored(async () => {
      const at = await Promise.all(['Cakes', 'Plants', 'Books'].map(async (id) => (await nodeOf(page, id))?.at))
      const h = await Promise.all(['Cakes', 'Plants'].map((id) => page.locator(`[data-canvas-top="${id}"]`).evaluate((el) => (el as HTMLElement).offsetHeight)))
      const [p, q, r] = at
      return p && q && r ? [q.y >= p.y + (h[0] ?? 0), r.y >= q.y + (h[1] ?? 0), p.x === q.x && q.x === r.x] : null
    }).toEqual([true, true, true])
    await expect(page.locator('[data-canvas-note][data-selected]')).toHaveCount(3)
    await page.keyboard.press('Control+z')
    await stored(() => kids(page, 'Stalls')).toEqual(['Lemonade', 'Cakes', 'Plants', 'Books', 'Crafts'])
  })

  test('Esc mid-drag puts them back; the selection stays', async ({ page }) => {
    await openFair(page)
    await selectRun(page, 'Cakes', 'Books')
    const from = await middle(row(page, 'Plants'))
    const g = await page.locator('[data-canvas-box="Games"]').boundingBox()
    if (!g) throw new Error('not drawn')
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x, from.y + 20, { steps: 3 })
    await page.mouse.move(g.x + 40, g.y + g.height - 4, { steps: 10 })
    await expect(page.locator('[data-canvas-marker]')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-canvas-marker]')).toHaveCount(0)
    await page.mouse.up()
    expect(await kids(page, 'Stalls')).toEqual(['Lemonade', 'Cakes', 'Plants', 'Books', 'Crafts'])
    expect(await kids(page, 'Games')).toEqual(['Ring toss'])
  })

  test('Delete removes them with the undo bar; Ctrl+Z brings them back', async ({ page }) => {
    await openFair(page)
    await selectRun(page, 'Cakes', 'Books')
    await page.keyboard.press('Delete')
    await stored(() => kids(page, 'Stalls')).toEqual(['Lemonade', 'Crafts'])
    await expect(undoBar(page)).toContainText('Removed 3 items')
    // The caret goes to the line above.
    await expect(page.locator('[data-canvas-field="Lemonade"]')).toBeFocused()
    await page.keyboard.press('Control+z')
    await stored(() => kids(page, 'Stalls')).toEqual(['Lemonade', 'Cakes', 'Plants', 'Books', 'Crafts'])
  })

  test('Tab indents them together under the line above; Shift+Tab brings them back', async ({ page }) => {
    await openFair(page)
    await selectRun(page, 'Cakes', 'Plants')
    await page.keyboard.press('Tab')
    await stored(() => kids(page, 'Lemonade')).toEqual(['Cakes', 'Plants'])
    await expect.poll(() => pickedIds(page)).toEqual(['Cakes', 'Plants'])
    await page.keyboard.press('Shift+Tab')
    await stored(() => kids(page, 'Stalls')).toEqual(['Lemonade', 'Cakes', 'Plants', 'Books', 'Crafts'])
  })

  test('the bar: Type and Dates… set all of them; More… and a right-click open the menu', async ({ page }) => {
    await openFair(page)
    await selectRun(page, 'Cakes', 'Books')
    const items = bar(page, 'Items')
    await expect(items).toBeVisible()
    await expect.poll(() => items.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['Group into a box', 'Move to…', 'Type', 'More…', 'Clear selection'])
    await items.getByRole('button', { name: 'Type' }).click()
    await page.getByRole('menuitemradio', { name: 'Idea' }).click()
    await stored(async () => Promise.all(['Cakes', 'Plants', 'Books', 'Lemonade'].map(async (id) => (await nodeOf(page, id))?.kindId))).toEqual([1, 1, 1, undefined])
    // Still selected after the picker closes.
    await expect(picked(page)).toHaveCount(3)

    await items.getByRole('button', { name: 'More…' }).click()
    await page.getByRole('menuitem', { name: 'Dates…' }).click()
    const dates = page.getByRole('dialog', { name: 'Dates' })
    await dates.getByRole('textbox', { name: 'Start date' }).fill('4/18')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await stored(async () => {
      const starts = await Promise.all(['Cakes', 'Plants', 'Books', 'Lemonade'].map(async (id) => (await nodeOf(page, id))?.start))
      return [new Set(starts.slice(0, 3)).size, starts[0]?.slice(5), starts[3]]
    }).toEqual([1, '04-18', undefined])

    await words(page, 'Plants').click({ button: 'right' })
    const menu = page.getByRole('menu', { name: 'Items' })
    await expect(menu.getByRole('menuitem')).toHaveText(['Type', 'Status', 'Dates…', /^Group into a box/, 'Move to…', /^Remove/])
    await page.keyboard.press('Escape')
  })

  test('a table’s rows: Ctrl- and Shift-click on the Item cell select rows; a cell click lets go', async ({ page }) => {
    await openFair(page)
    await words(page, 'Tables').click()
    await words(page, 'Prizes').click({ modifiers: ['Shift'] })
    await expect.poll(() => pickedIds(page)).toEqual(['Tables', 'Tents', 'Prizes'])
    const fill = await page.locator('tr[data-grid-row="Tents"] > td').first().evaluate((el) => getComputedStyle(el).backgroundColor)
    expect(fill).not.toBe('rgba(0, 0, 0, 0)')
    await words(page, 'Tents').click({ modifiers: ['Control'] })
    await expect.poll(() => pickedIds(page)).toEqual(['Tables', 'Prizes'])
    // A cell's own click selects the cell and lets go of the rows.
    await page.locator('tr[data-grid-row="Tents"] > td[data-grid-cell="start"]').click()
    await expect(picked(page)).toHaveCount(0)
  })
})
