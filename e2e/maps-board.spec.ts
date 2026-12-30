import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStores } from './fixtures/db'
import { TABLE, cellsOf, nodeOf, openTableMap, stored, storedMap, storedUnder, tableBox, tableItem, tableNodes } from './fixtures/maps-table'
import { drag } from './fixtures/workspace'
import type { MapBoard, MapGridColumn, MapNode } from '../src/models/maps/map-doc'

/**
 * A board on the Maps canvas in a real browser: placed with its tool, it
 * reads the map's table and makes a lane of each option of its first column
 * that has options; a card per row whose cell names an option, under its
 * lane and beside its box; a card dragged to another lane, or sent there
 * from its menu, sets the row's cell as one undo step; its picks (Cards
 * from, Lanes from, Rows from) from its empty state, its menu and its bar; a
 * task's card and its square; a card and its row lighting each other; and
 * the board as an object: no line to it, not in the Outline, drawn in Print
 * and Save picture, removed and brought back.
 */

const GREEN = '#4fb286'
const BLUE = '#5b8def'

const COLUMNS: MapGridColumn[] = [
  { id: 'c1', name: 'Count' },
  { id: 'c2', name: 'State', options: ['Packed', 'Checked', 'Shipped', 'Held'], colors: { kind: 'rules', rules: [{ test: 'is', value: 'Packed', color: GREEN }, { test: 'is', value: 'Shipped', color: BLUE }] } },
  { id: 'c3', name: 'Shelf', options: ['Top', 'Floor'] },
]

/**
 * Six rows with a state (one of them a task), one with none and one whose
 * state is no option: two rows outside the boxes, three in each box.
 */
const rows = (weigh?: number): MapNode[] => [
  tableBox('Cold', TABLE, 0),
  tableItem('Pears', 'Cold', 0, { c1: '4', c2: 'Packed', c3: 'Top' }),
  tableItem('Plums', 'Cold', 1, { c1: '2', c2: 'Checked', c3: 'Top' }),
  tableItem('Weigh the plums', 'Cold', 2, { c2: 'Packed' }, weigh === undefined ? {} : { taskId: weigh }),
  tableBox('Dry', TABLE, 1),
  tableItem('Jars', 'Dry', 0, { c1: '5', c2: 'Shipped', c3: 'Floor' }),
  tableItem('Tins', 'Dry', 1, { c1: '5', c2: ' packed ' }),
  tableItem('Lids', 'Dry', 2, { c1: '1' }),
  tableItem('Twine', TABLE, 2, { c1: '3', c2: 'Checked' }),
  tableItem('Labels', TABLE, 3, { c1: '5', c2: 'Lost' }),
]

/** The board, reading the table; `board` null: nothing picked yet. */
const boardNode = (board: MapBoard | null, extra: Partial<MapNode> = {}): MapNode =>
  ({ id: 'B', parentId: null, order: 9, role: 'board', text: 'Packing', at: { x: 60, y: 460 }, reads: TABLE, ...(board ? { board } : {}), ...extra })

async function openBoard(page: Page, board: MapBoard | null = { lanes: 'c2' }, extra: Partial<MapNode> = {}): Promise<void> {
  await openTableMap(page, [...tableNodes(COLUMNS, rows()), boardNode(board, extra)])
  await expect(boardEl(page)).toBeVisible()
}

const boardEl = (page: Page, id = 'B'): Locator => page.locator(`[data-map-board="${id}"]`)
const lane = (page: Page, option: string): Locator => boardEl(page).locator(`[data-board-lane="${option}"]`)
const card = (page: Page, id: string): Locator => boardEl(page).locator(`[data-board-card="${id}"]`)
const settings = async (page: Page, id = 'B') => (await nodeOf(page, id))?.board ?? null
const radios = (page: Page) => page.getByRole('menuitemradio').allTextContents()
const steps = async (page: Page) => (await storedMap(page)).nodes

/** The lanes as drawn: `option count color`. */
const lanes = (page: Page) => boardEl(page).locator('[data-board-lane]').evaluateAll((els) => els.map((el) => `${el.getAttribute('data-board-lane')} ${el.getAttribute('data-count')} ${el.getAttribute('data-color') ?? '-'}`))

/** The cards as drawn, row by row and lane by lane: `row/lane: cards`, an unnamed row as `-`; empty places left out. */
const placed = (page: Page) => boardEl(page).locator('[data-board-cell]').evaluateAll((els) => els
  .map((el) => `${el.getAttribute('data-row') || '-'}/${el.getAttribute('data-board-cell')}: ${[...el.querySelectorAll('[data-board-card]')].map((c) => c.getAttribute('data-board-card')).join(', ')}`)
  .filter((line) => !line.endsWith(': ')))

const AS_SEEDED = ['-/Checked: Twine', 'Cold/Packed: Pears, Weigh the plums', 'Cold/Checked: Plums', 'Dry/Packed: Tins', 'Dry/Shipped: Jars']

async function middle(el: Locator): Promise<{ x: number; y: number }> {
  const b = await el.boundingBox()
  if (!b) throw new Error('not drawn')
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

/** Presses ↓ in the open menu until `entry` has the focus. */
async function arrowTo(page: Page, entry: Locator): Promise<void> {
  for (let i = 0; i < 20; i++) {
    if (await entry.evaluate((el) => el === document.activeElement)) return
    await page.keyboard.press('ArrowDown')
  }
  await expect(entry).toBeFocused()
}

/** A point in lane `option`, `down` px under its header's top. */
async function inLane(page: Page, option: string, down = 80): Promise<{ x: number; y: number }> {
  const b = await lane(page, option).boundingBox()
  if (!b) throw new Error(`no lane ${option}`)
  return { x: b.x + b.width / 2, y: b.y + down }
}

test.describe('placing a board', () => {
  test('the Board tool (K) places one that reads the map’s table and its first column with options, its name ready to type over; undo takes it back', async ({ page }) => {
    await openTableMap(page, tableNodes(COLUMNS, rows()))
    await page.getByRole('button', { name: 'Insert', exact: true }).click()
    const tool = page.locator('[data-canvas-tool="board"]')
    await expect(tool).toHaveAttribute('data-tooltip', 'Board')
    await expect(tool).toHaveAttribute('data-tooltip-shortcut', 'K')
    await page.keyboard.press('k')
    await expect(tool).toHaveAttribute('aria-pressed', 'true')
    const canvas = await page.locator('[data-map-canvas]').boundingBox()
    if (!canvas) throw new Error('no canvas')
    await page.mouse.click(canvas.x + 300, canvas.y + 480)
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'board').map((n) => [n.text, n.reads, n.board])).toEqual([['Board', TABLE, { lanes: 'c2' }]])
    await expect(page.locator('[data-canvas-tool="select"]')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('textbox', { name: 'Board' })).toBeFocused()
    await page.keyboard.type('Packing line')
    await page.keyboard.press('Enter')
    await stored(async () => (await storedMap(page)).nodes.find((n) => n.role === 'board')?.text).toBe('Packing line')
    const made = page.locator('[data-map-board]')
    await expect(made).toHaveAttribute('data-board-state', 'drawn')
    await expect(made.locator('[data-board-lane]')).toHaveCount(4)
    await expect(made.locator('[data-board-card]')).toHaveCount(6)

    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+z')
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'board').map((n) => n.text)).toEqual(['Board'])
    await page.keyboard.press('Control+z')
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'board').length).toBe(0)
    await expect(made).toHaveCount(0)
  })

  test('New board on the canvas’s menu; on a map with no box it says so', async ({ page }) => {
    await openTableMap(page, [{ id: 'P', parentId: null, order: 0, role: 'item', text: 'A note', at: { x: 60, y: 40 } }])
    const canvas = await page.locator('[data-map-canvas]').boundingBox()
    if (!canvas) throw new Error('no canvas')
    await page.mouse.click(canvas.x + 700, canvas.y + 400, { button: 'right' })
    await page.getByRole('menuitem', { name: 'New board' }).click()
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'board').map((n) => [n.text, n.reads ?? null])).toEqual([['Board', null]])
    await page.keyboard.press('Escape')
    const made = page.locator('[data-map-board]')
    await expect(made).toHaveAttribute('data-board-state', 'table')
    await expect(made.locator('[data-board-empty] > span')).toHaveText('No box on this map')

    // New table makes one beside the board, read by it.
    await made.locator('[data-object-new-table]').click()
    await stored(async () => {
      const nodes = (await storedMap(page)).nodes
      const table = nodes.find((n) => n.role === 'part' && n.form === 'grid')
      return [table?.text, table?.at !== undefined, nodes.find((n) => n.role === 'board')?.reads === table?.id]
    }).toEqual(['Table', true, true])
    await expect(made).toHaveAttribute('data-board-state', 'lanes')
  })
})

test.describe('what a board draws', () => {
  test('a lane per option with its count and its color; a card per row that names an option, beside its box', async ({ page }) => {
    await openBoard(page)
    await expect(boardEl(page)).toHaveAttribute('data-board-state', 'drawn')
    // An option no row uses is a lane all the same; one with no color has no dot.
    expect(await lanes(page)).toEqual([`Packed 3 ${GREEN}`, 'Checked 2 -', `Shipped 1 ${BLUE}`, 'Held 0 -'])
    await expect(lane(page, 'Held')).toBeVisible()
    // The rows outside a box first, unnamed; then a row per box. A blank cell and one that is no option are on no lane.
    expect(await placed(page)).toEqual(AS_SEEDED)
    await expect(boardEl(page).locator('[data-board-row]')).toHaveText(['', 'Cold', 'Dry'])
    await expect(card(page, 'Lids')).toHaveCount(0)
    await expect(card(page, 'Labels')).toHaveCount(0)

    // Every lane is as wide as the next, and a card's words wrap inside its lane.
    const widths = await boardEl(page).locator('[data-board-lane]').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)))
    expect(new Set(widths).size).toBe(1)
    const long = await card(page, 'Weigh the plums').boundingBox()
    const head = await lane(page, 'Packed').boundingBox()
    if (!long || !head) throw new Error('not drawn')
    expect(long.x).toBeGreaterThanOrEqual(head.x)
    expect(long.x + long.width).toBeLessThanOrEqual(head.x + head.width)
  })

  test('Rows from None: one row holding every card, in the table’s order', async ({ page }) => {
    await openBoard(page, { lanes: 'c2', rows: 'none' })
    expect(await placed(page)).toEqual(['-/Packed: Pears, Weigh the plums, Tins', '-/Checked: Plums, Twine', '-/Shipped: Jars'])
    await expect(boardEl(page).locator('[data-board-row]')).toHaveCount(0)
    expect(await lanes(page)).toEqual([`Packed 3 ${GREEN}`, 'Checked 2 -', `Shipped 1 ${BLUE}`, 'Held 0 -'])
  })

  test('a cell typed in the table moves its card', async ({ page }) => {
    await openBoard(page)
    await page.locator(`tr[data-grid-row="Lids"] > td[data-grid-cell="c:c2"]`).click()
    await page.keyboard.type('Held')
    await page.keyboard.press('Enter')
    await stored(() => cellsOf(page, 'Lids')).toEqual({ c1: '1', c2: 'Held' })
    await expect(boardEl(page).locator('[data-board-cell="Held"][data-row="Dry"] [data-board-card="Lids"]')).toBeVisible()
    await expect(lane(page, 'Held')).toHaveAttribute('data-count', '1')
  })
})

test.describe('a card dragged', () => {
  test('to another lane sets its row’s cell, the lane marked on the way; one undo puts it back', async ({ page }) => {
    await openBoard(page)
    const view = await page.evaluate(() => localStorage.getItem('todo2-maps-view-1'))
    const before = await steps(page)
    await drag(page, await middle(card(page, 'Pears')), await inLane(page, 'Held'), {
      lifted: async () => {
        await expect(card(page, 'Pears')).toHaveAttribute('data-dragging', '')
        await expect(boardEl(page).locator('[data-board-ghost]')).toHaveText('Pears')
      },
      during: async () => {
        await expect(boardEl(page).locator('[data-board-target]')).toHaveAttribute('data-board-target', 'Held')
        // Nothing is written until it is let go.
        expect((await cellsOf(page, 'Pears')).c2).toBe('Packed')
      },
    })
    await stored(() => cellsOf(page, 'Pears')).toEqual({ c1: '4', c2: 'Held', c3: 'Top' })
    await expect(boardEl(page).locator('[data-board-cell="Held"][data-row="Cold"] [data-board-card="Pears"]')).toBeVisible()
    await expect(boardEl(page).locator('[data-board-target], [data-board-ghost], [data-dragging]')).toHaveCount(0)
    expect(await lanes(page)).toEqual([`Packed 2 ${GREEN}`, 'Checked 2 -', `Shipped 1 ${BLUE}`, 'Held 1 -'])
    await expect(page.getByText('Moved “Pears” to Held')).toBeVisible()
    // The row is where it was in the table; the board was not moved or selected; the canvas did not pan; no caret went to the row.
    expect(await storedUnder(page, 'Cold')).toEqual(['Pears', 'Plums', 'Weigh the plums'])
    expect((await nodeOf(page, 'B'))?.at).toEqual({ x: 60, y: 460 })
    await expect(boardEl(page)).not.toHaveAttribute('data-selected')
    expect(await page.evaluate(() => localStorage.getItem('todo2-maps-view-1'))).toBe(view)
    await expect(page.locator('[data-map-words="Pears"]')).not.toBeFocused()

    await page.keyboard.press('Control+z')
    await stored(() => steps(page)).toEqual(before)
    expect(await placed(page)).toEqual(AS_SEEDED)
  })

  test('onto a lane in another row’s height still lands in its own row; a cell spelled another way is written as the option is', async ({ page }) => {
    await openBoard(page)
    // Tins (in Dry, its cell “ packed ”) let go high up the Shipped lane, beside the unnamed row.
    await drag(page, await middle(card(page, 'Tins')), await inLane(page, 'Shipped', 40))
    await stored(async () => (await cellsOf(page, 'Tins')).c2).toBe('Shipped')
    await expect(boardEl(page).locator('[data-board-cell="Shipped"][data-row="Dry"] [data-board-card]')).toHaveText(['Jars', 'Tins'])
    expect(await storedUnder(page, 'Dry')).toEqual(['Jars', 'Tins', 'Lids'])
  })

  test('to its own lane, off the board, or let go after Esc: nothing changes', async ({ page }) => {
    await openBoard(page)
    const before = await steps(page)
    const from = await middle(card(page, 'Pears'))

    // Its own lane, lower down: no lane is marked.
    await drag(page, from, await inLane(page, 'Packed', 150), {
      during: async () => { await expect(boardEl(page).locator('[data-board-target]')).toHaveCount(0) },
    })
    await expect(boardEl(page).locator('[data-board-ghost]')).toHaveCount(0)

    // Off the board.
    const out = await boardEl(page).boundingBox()
    if (!out) throw new Error('no board')
    await drag(page, from, { x: out.x + out.width + 120, y: out.y + 60 }, {
      during: async () => {
        await expect(boardEl(page).locator('[data-board-ghost]')).toHaveCount(1)
        await expect(boardEl(page).locator('[data-board-target]')).toHaveCount(0)
      },
    })

    // Esc on the way to another lane.
    await drag(page, from, await inLane(page, 'Held'), {
      during: async () => {
        await expect(boardEl(page).locator('[data-board-target]')).toHaveCount(1)
        await page.keyboard.press('Escape')
        await expect(boardEl(page).locator('[data-board-target], [data-board-ghost], [data-dragging]')).toHaveCount(0)
      },
    })

    expect(await steps(page)).toEqual(before)
    expect(await placed(page)).toEqual(AS_SEEDED)
    expect(await page.evaluate(() => localStorage.getItem('todo2-maps-view-1'))).toBe('{"x":0,"y":0,"zoom":1}')
    await expect(boardEl(page)).not.toHaveAttribute('data-selected')
    // Nothing to undo.
    await page.keyboard.press('Control+z')
    expect(await steps(page)).toEqual(before)
  })

  test('zoomed out, the card still follows the pointer and lands in the lane under it', async ({ page }) => {
    await openBoard(page)
    await page.getByRole('button', { name: 'Zoom out' }).click()
    await expect(page.locator('[data-canvas-zoom-value]')).not.toHaveText('100%')
    const from = await middle(card(page, 'Plums'))
    const to = await inLane(page, 'Shipped', 60)
    await drag(page, from, to, {
      during: async () => {
        const ghost = await boardEl(page).locator('[data-board-ghost]').boundingBox()
        if (!ghost) throw new Error('no ghost')
        // The ghost is under the pointer, where the card was held.
        expect(Math.abs(ghost.x + ghost.width / 2 - to.x)).toBeLessThan(6)
        expect(Math.abs(ghost.y + ghost.height / 2 - to.y)).toBeLessThan(6)
        await expect(boardEl(page).locator('[data-board-target]')).toHaveAttribute('data-board-target', 'Shipped')
      },
    })
    await stored(async () => (await cellsOf(page, 'Plums')).c2).toBe('Shipped')
  })
})

test.describe('Move to lane', () => {
  test('in a card’s menu lists the lanes, its own checked; a pick moves the card as one undo step', async ({ page }) => {
    await openBoard(page)
    await card(page, 'Twine').click({ button: 'right' })
    await expect(page.getByRole('menu', { name: 'Item Twine' })).toBeVisible()
    await page.getByRole('menuitem', { name: /^Move to lane/ }).click()
    expect(await radios(page)).toEqual(['Packed', 'Checked', 'Shipped', 'Held', 'Unassigned'])
    await expect(page.getByRole('menuitemradio', { name: 'Checked', exact: true })).toHaveAttribute('aria-checked', 'true')
    await page.getByRole('menuitemradio', { name: 'Shipped', exact: true }).click()
    await stored(() => cellsOf(page, 'Twine')).toEqual({ c1: '3', c2: 'Shipped' })
    await expect(boardEl(page).locator('[data-board-cell="Shipped"][data-row=""] [data-board-card="Twine"]')).toBeVisible()
    await page.keyboard.press('Control+z')
    await stored(() => cellsOf(page, 'Twine')).toEqual({ c1: '3', c2: 'Checked' })
  })

  test('by the keyboard: a card clicked puts the caret in its row, whose menu (Shift+F10) has the lanes', async ({ page }) => {
    await openBoard(page)
    await card(page, 'Jars').click()
    await expect(page.locator('[data-map-words="Jars"]')).toBeFocused()
    await page.keyboard.press('Shift+F10')
    await expect(page.getByRole('menu', { name: 'Item Jars' })).toBeVisible()
    await arrowTo(page, page.getByRole('menuitem', { name: /^Move to lane/ }))
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('menuitemradio', { name: 'Shipped', exact: true })).toHaveAttribute('aria-checked', 'true')
    await arrowTo(page, page.getByRole('menuitemradio', { name: 'Held', exact: true }))
    await page.keyboard.press('Enter')
    await stored(async () => (await cellsOf(page, 'Jars')).c2).toBe('Held')
    await expect(lane(page, 'Held')).toHaveAttribute('data-count', '1')
  })

  test('a row that is on no lane has it too, and a row of a list does not', async ({ page }) => {
    await openTableMap(page, [...tableNodes(COLUMNS, rows()), boardNode({ lanes: 'c2' }), { id: 'P', parentId: null, order: 10, role: 'part', text: 'A list', at: { x: 1100, y: 40 } }, tableItem('one', 'P', 0)])
    await page.locator('[data-map-words="Lids"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: /^Move to lane/ }).click()
    await expect(page.getByRole('menuitemradio', { checked: true })).toHaveText('Unassigned')
    await page.getByRole('menuitemradio', { name: 'Packed', exact: true }).click()
    await stored(async () => (await cellsOf(page, 'Lids')).c2).toBe('Packed')
    await expect(card(page, 'Lids')).toBeVisible()

    await page.locator('[data-map-words="one"]').click({ button: 'right' })
    await expect(page.getByRole('menu', { name: 'Item one' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /^Move to lane/ })).toHaveCount(0)
    await page.keyboard.press('Escape')
  })
})

test.describe('a board’s picks', () => {
  test('from its empty state: the table, then it makes lanes of the table’s first column with options', async ({ page }) => {
    await openTableMap(page, [...tableNodes(COLUMNS, rows()), { id: 'Bins', parentId: null, order: 5, role: 'part', text: 'Bins', at: { x: 1000, y: 40 }, form: 'grid', columns: [{ id: 'd1', name: 'Width' }] }, boardNode(null, { reads: undefined })])
    await expect(boardEl(page)).toHaveAttribute('data-board-state', 'table')
    await boardEl(page).locator('[data-board-pick="table"]').click()
    expect(await radios(page)).toEqual([TABLE, 'Bins'])
    await page.getByRole('menuitemradio', { name: 'Bins', exact: true }).click()
    await stored(async () => [(await nodeOf(page, 'B'))?.reads, await settings(page)]).toEqual(['Bins', null])
    await expect(boardEl(page).locator('[data-board-empty="options"] > span')).toHaveText('No column with options in Bins')

    // A board with no lanes is a narrow one: its menu by its title bar's button.
    await boardEl(page).hover()
    await boardEl(page).getByRole('button', { name: 'Board menu' }).click()
    await expect(page.getByRole('menuitem', { name: /^Lanes from/ })).toBeEnabled()
    await page.getByRole('menuitem', { name: /^Lanes from/ }).click()
    await expect(page.getByRole('menuitem', { name: 'No column has options' })).toBeDisabled()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    await boardEl(page).getByRole('button', { name: 'Board menu' }).click()
    await page.getByRole('menuitem', { name: /^Cards from/ }).click()
    await page.getByRole('menuitemradio', { name: TABLE, exact: true }).click()
    await stored(async () => [(await nodeOf(page, 'B'))?.reads, await settings(page)]).toEqual([TABLE, { lanes: 'c2' }])
    await expect(boardEl(page)).toHaveAttribute('data-board-state', 'drawn')
  })

  test('from its empty state: the column its lanes are from', async ({ page }) => {
    await openBoard(page, null)
    await expect(boardEl(page)).toHaveAttribute('data-board-state', 'lanes')
    await boardEl(page).locator('[data-board-pick="lanes"]').click()
    expect(await radios(page)).toEqual(['Status', 'Type', 'State', 'Shelf'])
    await page.getByRole('menuitemradio', { name: 'Shelf', exact: true }).click()
    await stored(() => settings(page)).toEqual({ lanes: 'c3' })
    expect(await lanes(page)).toEqual(['Top 2 -', 'Floor 1 -'])
    expect(await placed(page)).toEqual(['Cold/Top: Pears, Plums', 'Dry/Floor: Jars'])
  })

  test('from its menu (right-click, its title bar’s button, Shift+F10) and its bar, each one undo step', async ({ page }) => {
    await openBoard(page)
    await boardEl(page).locator('> header').click({ button: 'right', position: { x: 200, y: 12 } })
    await expect(page.getByRole('menuitem')).toHaveText([/^Cards from\s*Crates/, /^Lanes from\s*State/, /^Rows from\s*Boxes/, /^Lane total\s*None/, /^Duplicate/, /^Picture/, /^Remove/])
    await page.getByRole('menuitem', { name: /^Lanes from/ }).click()
    expect(await radios(page)).toEqual(['Status', 'Type', 'State', 'Shelf'])
    await page.getByRole('menuitemradio', { name: 'Shelf', exact: true }).click()
    await stored(() => settings(page)).toEqual({ lanes: 'c3' })
    await expect(boardEl(page).locator('[data-board-lane]')).toHaveText([/^Top/, /^Floor/])

    // The title bar's button opens the same menu.
    await boardEl(page).hover()
    await boardEl(page).getByRole('button', { name: 'Board menu' }).click()
    await expect(page.getByRole('menuitem', { name: /^Lanes from\s*Shelf/ })).toBeVisible()
    await page.keyboard.press('Escape')

    // Selected, its bar holds the picks and Remove; Shift+F10 opens its menu.
    await boardEl(page).locator('> header').click({ position: { x: 200, y: 12 } })
    const bar = page.getByRole('toolbar', { name: 'Board' })
    await expect.poll(() => bar.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['Cards from', 'Lanes from', 'Rows from', 'Lane total', 'Remove'])
    await bar.getByRole('button', { name: 'Rows from' }).click()
    await expect(page.getByRole('menu', { name: 'Rows from' })).toBeVisible()
    expect(await radios(page)).toEqual(['Boxes', 'None'])
    await page.getByRole('menuitemradio', { name: 'None', exact: true }).click()
    await stored(() => settings(page)).toEqual({ lanes: 'c3', rows: 'none' })
    await expect(boardEl(page).locator('[data-board-row]')).toHaveCount(0)
    await page.keyboard.press('Shift+F10')
    await expect(page.getByRole('menuitem', { name: /^Rows from\s*None/ })).toBeVisible()
    await page.keyboard.press('Escape')

    await page.keyboard.press('Control+z')
    await stored(() => settings(page)).toEqual({ lanes: 'c3' })
    await page.keyboard.press('Control+z')
    await stored(() => settings(page)).toEqual({ lanes: 'c2' })
    await expect(boardEl(page).locator('[data-board-lane]')).toHaveCount(4)
  })

  test('the table shown as a list again leaves the board waiting, its picks kept', async ({ page }) => {
    await openBoard(page, { lanes: 'c3' })
    await expect(boardEl(page).locator('[data-board-lane]')).toHaveCount(2)
    await page.locator(`[data-canvas-box="${TABLE}"] > header`).click({ button: 'right', position: { x: 300, y: 12 } })
    await page.getByRole('menuitem', { name: /^Show as/ }).click()
    await page.getByRole('menuitemradio', { name: 'Box', exact: true }).click()
    await expect(boardEl(page)).toHaveAttribute('data-board-state', 'table')
    expect([(await nodeOf(page, 'B'))?.reads, await settings(page)]).toEqual([TABLE, { lanes: 'c3' }])
    await page.keyboard.press('Control+z')
    await expect(boardEl(page)).toHaveAttribute('data-board-state', 'drawn')
  })
})

test.describe('a task’s card', () => {
  const TASKS = [{ title: 'Weigh the plums' }]
  const open = (page: Page) => openTableMap(page, (taskId) => [...tableNodes(COLUMNS, rows(taskId('Weigh the plums'))), boardNode({ lanes: 'c2' })], TASKS)
  const task = async (page: Page) => (await readStores(page, ['todos'])).todos?.find((t) => t.title === 'Weigh the plums')

  test('has the task’s square first, and the square checks the task off with a task row’s done look', async ({ page }) => {
    await open(page)
    const face = card(page, 'Weigh the plums')
    const square = face.getByRole('checkbox')
    await expect(square).not.toBeChecked()
    await expect(face).toHaveText('Weigh the plums')
    const [box, words] = [await square.boundingBox(), await face.getByText('Weigh the plums').boundingBox()]
    if (!box || !words) throw new Error('not drawn')
    expect(box.x + box.width).toBeLessThanOrEqual(words.x)

    await square.click()
    await expect.poll(async () => (await task(page))?.isCompleted).toBe(true)
    await expect(square).toBeChecked()
    await expect(face.locator('[data-map-task-done]')).toHaveCount(1)
    await expect(page.locator(`tr[data-grid-row="Weigh the plums"]`).getByRole('checkbox')).toBeChecked()
    // The square is its own: no caret went to the row, no cell changed, the card is where it was.
    expect((await cellsOf(page, 'Weigh the plums')).c2).toBe('Packed')
    await expect(boardEl(page).locator('[data-board-cell="Packed"][data-row="Cold"] [data-board-card="Weigh the plums"]')).toBeVisible()

    await square.click()
    await expect.poll(async () => (await task(page))?.isCompleted).toBe(false)
    await expect(face.locator('[data-map-task-done]')).toHaveCount(0)
  })

  test('is dragged as any card is; a double-click opens the task', async ({ page }) => {
    await open(page)
    await drag(page, await middle(card(page, 'Weigh the plums').getByText('Weigh the plums')), await inLane(page, 'Checked'))
    await stored(async () => (await cellsOf(page, 'Weigh the plums')).c2).toBe('Checked')
    expect((await task(page))?.isCompleted).toBe(false)

    await card(page, 'Weigh the plums').getByText('Weigh the plums').dblclick()
    await expect(page.getByRole('dialog', { name: 'Edit task' }).getByRole('textbox', { name: 'Task title' })).toHaveValue('Weigh the plums')
  })
})

test.describe('a card and its row', () => {
  test('light each other; a click on a card puts the caret in its item; a right-click opens the item’s menu', async ({ page }) => {
    await openBoard(page)
    await card(page, 'Twine').hover()
    await expect(page.locator('[data-map-node="Twine"][data-object-lit]')).toHaveCount(1)
    await page.mouse.move(5, 500)
    await expect(page.locator('[data-object-lit]')).toHaveCount(0)
    await expect(boardEl(page).locator('[data-board-lit]')).toHaveCount(0)

    await page.locator('tr[data-grid-row="Twine"]').hover()
    await expect(card(page, 'Twine')).toHaveAttribute('data-board-lit', '')
    await expect(boardEl(page).locator('[data-board-lit]')).toHaveCount(1)
    await page.locator('tr[data-grid-row="Jars"]').hover()
    await expect(card(page, 'Jars')).toHaveAttribute('data-board-lit', '')
    await expect(card(page, 'Twine')).not.toHaveAttribute('data-board-lit')
    // A row that is no card lights none; nor does the pointer back on the board.
    await page.locator('tr[data-grid-row="Lids"]').hover()
    await expect(boardEl(page).locator('[data-board-lit]')).toHaveCount(0)
    await page.locator('tr[data-grid-row="Jars"]').hover()
    await expect(card(page, 'Jars')).toHaveAttribute('data-board-lit', '')
    await lane(page, 'Held').hover()
    await expect(boardEl(page).locator('[data-board-lit]')).toHaveCount(0)

    // A click on the card: the item, not the board.
    await card(page, 'Plums').click()
    await expect(page.locator('[data-map-words="Plums"]')).toBeFocused()
    await expect(boardEl(page)).not.toHaveAttribute('data-selected')
    await card(page, 'Plums').click({ button: 'right' })
    await expect(page.getByRole('menu', { name: 'Item Plums' })).toBeVisible()
    await page.keyboard.press('Escape')
  })
})

test.describe('the board as an object', () => {
  test('no line ends on it; it is not in the Outline; Remove takes it alone and undo brings it back', async ({ page }) => {
    await openBoard(page)
    await page.keyboard.press('l')
    await page.locator('[data-map-words="Twine"]').click()
    await boardEl(page).locator('> header').click({ position: { x: 200, y: 12 } })
    await expect(page.getByText('A line can’t end on a board.')).toBeVisible()
    expect((await storedMap(page)).links).toEqual([])
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    await boardEl(page).locator('> header').click({ button: 'right', position: { x: 200, y: 12 } })
    await page.getByRole('menuitem', { name: 'Remove' }).click()
    await stored(async () => (await nodeOf(page, 'B')) ?? null).toBeNull()
    expect((await storedMap(page)).nodes).toHaveLength(rows().length + 1)
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'B'))?.board).toEqual({ lanes: 'c2' })
    await expect(boardEl(page).locator('[data-board-card]')).toHaveCount(6)

    // Collapsed, it is its title bar alone.
    await boardEl(page).getByRole('button', { name: /Collapse/ }).click()
    await expect(boardEl(page).locator('[data-board-body]')).toHaveCount(0)
    await stored(async () => (await nodeOf(page, 'B'))?.folded).toBe(true)
    await boardEl(page).getByRole('button', { name: /Expand/ }).click()
    await expect(boardEl(page).locator('[data-board-body]')).toHaveCount(1)

    await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Outline' }).click()
    await page.locator('[data-map-outline]').waitFor()
    await expect(page.locator('[data-outline-row="Twine"]')).toBeVisible()
    await expect(page.locator('[data-outline-row="B"]')).toHaveCount(0)
    await expect(page.locator('[data-map-outline]')).not.toContainText('Packing')
  })

  test('a press on its title bar or between its cards takes it: a click selects it, a drag moves it as one step, Delete removes it', async ({ page }) => {
    await openBoard(page)
    // An empty place: the Held lane, beside the Cold row.
    const spot = await middle(boardEl(page).locator('[data-board-cell="Held"][data-row="Cold"]'))
    await page.mouse.click(spot.x, spot.y)
    await expect(boardEl(page)).toHaveAttribute('data-selected', '')
    await expect(page.getByRole('toolbar', { name: 'Board' })).toBeVisible()

    await page.mouse.move(spot.x, spot.y)
    await page.mouse.down()
    await page.mouse.move(spot.x + 60, spot.y + 40, { steps: 4 })
    await page.mouse.move(spot.x + 300, spot.y + 200, { steps: 6 })
    await page.mouse.up()
    await stored(async () => {
      const at = (await nodeOf(page, 'B'))?.at ?? { x: 0, y: 0 }
      return Math.abs(at.x - 360) < 12 && Math.abs(at.y - 660) < 12
    }).toBe(true)
    expect(await steps(page).then((nodes) => nodes.filter((n) => n.id !== 'B'))).toEqual(tableNodes(COLUMNS, rows()))
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'B'))?.at).toEqual({ x: 60, y: 460 })
    // Its glide back over.
    await expect.poll(() => boardEl(page).evaluate((el) => el.closest('[data-canvas-top]')?.getAnimations({ subtree: true }).length ?? 0)).toBe(0)

    // By its title bar too.
    const head = await middle(boardEl(page).locator('> header'))
    await page.mouse.move(head.x, head.y)
    await page.mouse.down()
    await page.mouse.move(head.x + 20, head.y + 10, { steps: 3 })
    await page.mouse.move(head.x + 100, head.y + 50, { steps: 5 })
    await page.mouse.up()
    await stored(async () => {
      const at = (await nodeOf(page, 'B'))?.at ?? { x: 0, y: 0 }
      return Math.abs(at.x - 160) < 12 && Math.abs(at.y - 510) < 12
    }).toBe(true)

    await expect(boardEl(page)).toHaveAttribute('data-selected', '')
    await page.keyboard.press('Delete')
    await stored(async () => (await nodeOf(page, 'B')) ?? null).toBeNull()
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'B'))?.role).toBe('board')
  })

  test('Print and Save picture draw it, light and without its controls', async ({ page }, info) => {
    await openBoard(page)
    await page.evaluate(() => {
      window.print = () => { window.dispatchEvent(new Event('beforeprint')) }
    })
    await page.locator('[data-map-tab="1"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Print / Save as PDF…' }).click()
    const printed = page.locator('[data-map-print] [data-map-export] [data-map-board="B"]')
    await expect(printed.locator('[data-board-lane]')).toHaveText([/^Packed\s*3$/, /^Checked\s*2$/, /^Shipped\s*1$/, /^Held\s*0$/])
    await expect(printed.locator('[data-board-card]')).toHaveCount(6)
    await expect(printed.locator('[data-board-row]')).toHaveText(['', 'Cold', 'Dry'])
    await expect(printed.getByRole('button', { name: 'Board menu' })).toHaveCount(0)
    expect(await printed.evaluate((el) => getComputedStyle(el.closest('[data-map-export]') as Element).backgroundColor)).toBe('rgb(255, 255, 255)')
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
    await expect(page.locator('[data-map-print]')).toHaveCount(0)

    const download = page.waitForEvent('download')
    await page.locator('[data-map-tab="1"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Save picture' }).click()
    const file = await download
    expect(file.suggestedFilename()).toBe('Store.png')
    const path = info.outputPath('board.png')
    await file.saveAs(path)
    // The board is under the table: the picture, at twice its size, is taller than where the board starts.
    const height = await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      return (await createImageBitmap(new Blob([bytes], { type: 'image/png' }))).height
    }, readFileSync(path).toString('base64'))
    expect(height).toBeGreaterThan(2 * (460 + 150))
  })
})
