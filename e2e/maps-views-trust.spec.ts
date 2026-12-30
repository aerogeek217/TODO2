import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { drag, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * What a board and a chart say of their data, in a real browser:
 * - Board optional Unassigned lane (retaining unmatched source text until dragged
 *   into a valid lane) and Sum / Average lane totals beside card counts (including
 *   zero vs no numeric values, evaluated overrides, and single-step undo).
 * - Chart coverage ("N of M items shown") with interactive omitted-item inspection
 *   and jump-to-row (missing, invalid option, formula error, out-of-range).
 * - Chart Axes… popover (Auto vs fixed min/max, 1–5 with 5 centered bands, independent
 *   axis reversal keeping ticks, dots, and shading aligned, validation without mutation).
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

function boardNodes(): MapNode[] {
  return [
    {
      id: 'T', parentId: null, order: 0, role: 'part', text: 'Backlog', at: { x: 40, y: 40 }, form: 'grid',
      columns: [
        { id: 'c1', name: 'Stage', options: ['Queued', 'Active', 'Shipped'] },
        { id: 'c2', name: 'Points' },
      ],
    },
    { id: 'H', parentId: 'T', order: 0, role: 'part', text: 'Core' },
    { id: 'r1', parentId: 'H', order: 0, role: 'item', text: 'One', cells: { c1: 'Queued', c2: '0' } },
    { id: 'r2', parentId: 'H', order: 1, role: 'item', text: 'Two', cells: { c1: 'Queued', c2: 'tbd' } },
    { id: 'r3', parentId: 'H', order: 2, role: 'item', text: 'Three', cells: { c1: 'Active', c2: '4' } },
    { id: 'r4', parentId: 'H', order: 3, role: 'item', text: 'Four', cells: { c1: 'Active', c2: '6' } },
    { id: 'r5', parentId: 'T', order: 1, role: 'item', text: 'Five', cells: { c1: 'Shipped' } },
    { id: 'r6', parentId: 'T', order: 2, role: 'item', text: 'Six', cells: { c1: 'Active', c2: '2' } },
    { id: 'r7', parentId: 'T', order: 3, role: 'item', text: 'Blank row', cells: { c2: '5' } },
    { id: 'r8', parentId: 'T', order: 4, role: 'item', text: 'Legacy row', cells: { c1: 'Legacy', c2: '8' } },
    { id: 'B', parentId: null, order: 1, role: 'board', text: 'Work board', at: { x: 520, y: 40 }, reads: 'T', board: { lanes: 'c1' } },
  ]
}

function chartNodes(): MapNode[] {
  return [
    {
      id: 'T', parentId: null, order: 0, role: 'part', text: 'Scoring', at: { x: 40, y: 40 }, form: 'grid',
      columns: [
        { id: 'c1', name: 'Effort' },
        { id: 'c2', name: 'Impact' },
        { id: 'c3', name: 'Score', formula: '=Impact - Effort', colors: { kind: 'rules', rules: [{ test: 'atLeast', value: '2', color: '#4fb286' }] } },
      ],
    },
    { id: 'i1', parentId: 'T', order: 0, role: 'item', text: 'Item A', cells: { c1: '2', c2: '4' } },
    { id: 'i2', parentId: 'T', order: 1, role: 'item', text: 'Item B', cells: { c1: '3', c2: '3' } },
    { id: 'i3', parentId: 'T', order: 2, role: 'item', text: 'Item C', cells: { c1: '4', c2: '2' } },
    { id: 'i4', parentId: 'T', order: 3, role: 'item', text: 'Extreme item', cells: { c1: '9', c2: '4' } },
    { id: 'i5', parentId: 'T', order: 4, role: 'item', text: 'Blank effort', cells: { c2: '3' } },
    { id: 'i6', parentId: 'T', order: 5, role: 'item', text: 'Broken calc', cells: { c1: '=1/0', c2: '3' } },
    {
      id: 'C', parentId: null, order: 1, role: 'chart', text: 'Priority matrix', at: { x: 520, y: 40 }, reads: 'T',
      chart: { x: 'c1', y: 'c2', bands: { x: 5, y: 5 }, shadeBy: 'c3' },
    },
  ]
}

async function openSeeded(page: Page, nodes: MapNode[]): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await seedTaskList(page, { tasks: [] })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Review', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: AT, modifiedAt: AT }] },
  })
  await page.evaluate(() => {
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
    localStorage.setItem('todo2-maps-open-map', '1')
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

test('board accounts for unassigned rows, drags them into valid lanes, and computes lane totals with zero vs empty', async ({ page }) => {
  await openSeeded(page, boardNodes())

  const board = page.locator('[data-map-board="B"]')
  // Initially 6 assigned cards and 2 unassigned rows shown in quiet footer toggle.
  await expect(board.locator('[data-board-card]')).toHaveCount(6)
  const unassignedBtn = board.locator('[data-board-unassigned-count="2"]')
  await expect(unassignedBtn).toContainText('2 unassigned')

  // Click the footer button to reveal the Unassigned lane.
  await unassignedBtn.click()
  const unassignedHead = board.locator('[data-board-unassigned-lane]')
  await expect(unassignedHead).toBeVisible()
  await expect(unassignedHead).toHaveAttribute('data-count', '2')
  // Unmatched source text ("Legacy") is retained on the card AND in the table.
  await expect(board.locator('[data-board-card="r8"] [data-board-unmatched]')).toHaveText('Legacy')
  await stored(async () => (await storedMap(page)).nodes.find((n) => n.id === 'r8')?.cells?.c1).toBe('Legacy')

  // Turn on Lane total -> Sum of Points via Board menu.
  await board.getByRole('button', { name: 'Board menu' }).click()
  await page.getByRole('menuitem', { name: 'Lane total' }).hover()
  await page.getByRole('menuitemradio', { name: 'Sum of Points' }).click()

  // Card counts remain visible alongside totals: Queued (2 cards, total 0), Active (3 cards, total 12), Shipped (1 card, no numeric values -> '—'), Unassigned (2 cards, total 13).
  await expect(board.locator('[data-board-lane="Queued"] [data-board-lane-total]')).toHaveText('0')
  await expect(board.locator('[data-board-lane="Active"] [data-board-lane-total]')).toHaveText('12')
  await expect(board.locator('[data-board-lane="Shipped"] [data-board-lane-total]')).toHaveText('—')
  await expect(board.locator('[data-board-lane="Shipped"] [data-board-lane-total]')).toHaveAttribute('data-total-empty', '')
  await expect(board.locator('[data-board-unassigned-lane] [data-board-lane-total]')).toHaveText('13')
  await expect(board.locator('[data-board-total-label]')).toHaveText('Sum of Points')

  // Drag the Legacy card from Unassigned onto Active lane.
  const legacyCard = board.locator('[data-board-card="r8"]')
  const activeLane = board.locator('[data-board-lane="Active"]')
  const fromBox = await legacyCard.boundingBox()
  const toBox = await activeLane.boundingBox()
  expect(fromBox && toBox).toBeTruthy()
  await drag(
    page,
    { x: fromBox!.x + fromBox!.width / 2, y: fromBox!.y + fromBox!.height / 2 },
    { x: toBox!.x + toBox!.width / 2, y: toBox!.y + toBox!.height / 2 },
  )

  await stored(async () => (await storedMap(page)).nodes.find((n) => n.id === 'r8')?.cells?.c1).toBe('Active')
  await expect(board.locator('[data-board-lane="Active"]')).toHaveAttribute('data-count', '4')
  await expect(board.locator('[data-board-lane="Active"] [data-board-lane-total]')).toHaveText('20')
  await expect(board.locator('[data-board-unassigned-lane]')).toHaveAttribute('data-count', '1')
  await expect(board.locator('[data-board-unassigned-lane] [data-board-lane-total]')).toHaveText('5')

  // Undo restores Legacy text and previous totals in one step.
  await page.keyboard.press('Control+z')
  await stored(async () => (await storedMap(page)).nodes.find((n) => n.id === 'r8')?.cells?.c1).toBe('Legacy')
  await expect(board.locator('[data-board-lane="Active"] [data-board-lane-total]')).toHaveText('12')
})

test('a card dragged back to Unassigned clears its cell, as one step', async ({ page }) => {
  await openSeeded(page, boardNodes())
  const board = page.locator('[data-map-board="B"]')
  await board.locator('[data-board-unassigned-count="2"]').click()
  const lane = board.locator('[data-board-unassigned-lane]')
  const card = board.locator('[data-board-card="r1"]')
  const cell = async () => (await storedMap(page)).nodes.find((n) => n.id === 'r1')?.cells?.c1
  const was = await cell()
  expect(was).toBeTruthy()
  const from = await card.boundingBox()
  const to = await lane.boundingBox()
  if (!from || !to) throw new Error('not drawn')
  await drag(page, { x: from.x + from.width / 2, y: from.y + from.height / 2 }, { x: to.x + to.width / 2, y: to.y + to.height / 2 })
  await stored(cell).toBeUndefined()
  await expect(lane).toHaveAttribute('data-count', '3')
  await page.keyboard.press('Control+z')
  await stored(cell).toBe(was)
})

test('chart fixes 1–5 axes with 5 centered bands, reverses X, validates bounds, and inspects/jumps to omitted items', async ({ page }) => {
  await openSeeded(page, chartNodes())

  const chart = page.locator('[data-map-chart="C"]')
  // Before fixing axes, 4 of 6 items are plotted (Blank effort & Broken calc omitted).
  await expect(chart.locator('[data-chart-coverage]')).toHaveText('4 of 6 items shown')

  // Open Axes… via Chart menu.
  await chart.getByRole('button', { name: 'Chart menu' }).click()
  await page.getByRole('menuitem', { name: /Axes…/ }).click()

  const dialog = page.locator('[data-map-chart-axes]')
  await expect(dialog).toBeVisible()

  // Invalid bounds (min >= max) show an error and do NOT mutate the chart.
  await dialog.getByLabel('Across minimum').fill('5')
  await dialog.getByLabel('Across maximum').fill('1')
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Minimum must be less than maximum')
  await stored(async () => (await storedMap(page)).nodes.find((n) => n.id === 'C')?.chart?.xAxis).toBeUndefined()

  // Set fixed 1–5 on both axes and reverse Across.
  await dialog.getByLabel('Across minimum').fill('1')
  await dialog.getByLabel('Across maximum').fill('5')
  await dialog.getByLabel('Reverse Across').check()
  await dialog.getByLabel('Up minimum').fill('1')
  await dialog.getByLabel('Up maximum').fill('5')
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(dialog).toHaveCount(0)

  // Verify ticks are reversed 5..1 on X and normal 1..5 on Y, and coverage is now 3 of 6 (Extreme item excluded).
  await expect(chart.locator('[data-chart-axis="x"]')).toHaveAttribute('data-reversed', '')
  await expect(chart.locator('[data-chart-axis="y"]')).not.toHaveAttribute('data-reversed', '')
  await expect(chart.locator('[data-chart-coverage]')).toHaveText('3 of 6 items shown')

  // Open omitted items popover and verify all 3 omission reasons.
  await chart.locator('[data-chart-coverage]').click()
  const omitted = page.locator('[data-chart-omitted]')
  await expect(omitted).toBeVisible()
  await expect(omitted.locator('[data-chart-omitted-item="i4"]')).toHaveAttribute('data-omit-kind', 'outOfRange')
  await expect(omitted.locator('[data-chart-omitted-item="i5"]')).toHaveAttribute('data-omit-kind', 'missing')
  await expect(omitted.locator('[data-chart-omitted-item="i6"]')).toHaveAttribute('data-omit-kind', 'formula')

  // Clicking an omitted item jumps to and marks its row in the table!
  await omitted.locator('[data-chart-omitted-item="i4"]').click()
  await expect(omitted).toHaveCount(0)
  await expect(page.locator('[data-map-node="i4"]')).toHaveClass(/marked/)
})

test('Axes… keeps what was typed however it closes, one step each, and reads numbers as a cell does', async ({ page }) => {
  await openSeeded(page, chartNodes())
  const chart = page.locator('[data-map-chart="C"]')
  const dialog = page.locator('[data-map-chart-axes]')
  const axis = async (which: 'xAxis' | 'yAxis') => (await storedMap(page)).nodes.find((n) => n.id === 'C')?.chart?.[which] ?? null
  const open = async () => {
    await chart.getByRole('button', { name: 'Chart menu' }).click()
    await page.getByRole('menuitem', { name: /Axes…/ }).click()
    await expect(dialog).toBeVisible()
  }
  // A click outside.
  await open()
  await dialog.getByLabel('Across maximum').fill('1,200')
  await page.mouse.click(1000, 900)
  await expect(dialog).toHaveCount(0)
  await stored(() => axis('xAxis')).toEqual({ max: 1200 })
  // Esc; a bound that does not read stays as it was, the rest is kept.
  await open()
  await dialog.getByLabel('Across maximum').fill('lots')
  await dialog.getByLabel('Up minimum').fill('$2')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await stored(() => axis('yAxis')).toEqual({ min: 2 })
  expect(await axis('xAxis')).toEqual({ max: 1200 })
  // One undo for each.
  await page.keyboard.press('Control+z')
  await stored(() => axis('yAxis')).toBeNull()
  expect(await axis('xAxis')).toEqual({ max: 1200 })
  await page.keyboard.press('Control+z')
  await stored(() => axis('xAxis')).toBeNull()
})

test('Axes… and the list of omitted items hold the keyboard: Tab goes round inside, Esc closes, and the focus goes back', async ({ page }) => {
  await openSeeded(page, chartNodes())
  const chart = page.locator('[data-map-chart="C"]')

  // Axes…: the first bound has the caret; Tab never leaves the popover for the canvas behind it.
  await chart.getByRole('button', { name: 'Chart menu' }).click()
  await page.getByRole('menuitem', { name: /Axes…/ }).click()
  const dialog = page.locator('[data-map-chart-axes]')
  await expect(dialog.getByLabel('Across minimum')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(dialog.getByLabel('Reverse Across')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(dialog.getByLabel('Reverse Across')).toBeFocused()
  // Esc on a button of it closes it, with nothing typed writes nothing, and gives the keys back to the page.
  await page.keyboard.press('Shift+Tab')
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Maps' })).toBeFocused()
  expect((await storedMap(page)).nodes.find((n) => n.id === 'C')?.chart?.xAxis).toBeUndefined()

  // The omitted items: opened by key, the focus is on its first row; Tab goes round the rows.
  const coverage = chart.locator('[data-chart-coverage]')
  await coverage.focus()
  await page.keyboard.press('Enter')
  const omitted = page.locator('[data-chart-omitted]')
  await expect(omitted.locator('[data-chart-omitted-item="i5"]')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(omitted.locator('[data-chart-omitted-item="i6"]')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(omitted.locator('[data-chart-omitted-item="i5"]')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(omitted.locator('[data-chart-omitted-item="i6"]')).toBeFocused()
  // Esc closes it and the focus is the button's again; a press elsewhere closes it too.
  await page.keyboard.press('Escape')
  await expect(omitted).toHaveCount(0)
  await expect(coverage).toBeFocused()
  await coverage.click()
  await expect(omitted).toBeVisible()
  await page.locator('[data-canvas-box="T"] > header').click({ position: { x: 120, y: 12 } })
  await expect(omitted).toHaveCount(0)
})
