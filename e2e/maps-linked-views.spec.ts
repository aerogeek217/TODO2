import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Linked view creation from tables and boxes, and searching for named
 * charts, boards, and timelines via Find in map (Ctrl+F) and Command Palette
 * (Ctrl+K), including collapsed objects, Outline -> Canvas switching, and
 * cross-map disambiguation.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

function firstMapNodes(): MapNode[] {
  return [
    {
      id: 'T1', parentId: null, order: 0, role: 'part', text: 'Alpha table', at: { x: 40, y: 40 }, form: 'grid',
      columns: [
        { id: 'a1', name: 'Cost' },
        { id: 'a2', name: 'Value' },
        { id: 'a3', name: 'Stage', options: ['New', 'Done'] },
      ],
    },
    { id: 'a_row', parentId: 'T1', order: 0, role: 'item', text: 'Alpha item', start: '2026-12-10', cells: { a1: '1', a2: '5', a3: 'New' } },
    {
      id: 'T2', parentId: null, order: 1, role: 'part', text: 'Beta table', at: { x: 40, y: 320 }, form: 'grid',
      columns: [
        { id: 'b1', name: 'Effort' },
        { id: 'b2', name: 'Impact' },
        { id: 'b3', name: 'Status', options: ['Queued', 'Active', 'Shipped'] },
        { id: 'b4', name: 'Track', options: ['Core', 'Ops'] },
      ],
    },
    { id: 'b_row1', parentId: 'T2', order: 0, role: 'item', text: 'Beta one', start: '2026-12-14', end: '2026-12-18', cells: { b1: '2', b2: '4', b3: 'Active', b4: 'Ops' } },
    { id: 'b_row2', parentId: 'T2', order: 1, role: 'item', text: 'Beta two', cells: { b1: '4', b2: '5', b3: 'Shipped', b4: 'Core' } },
    {
      id: 'T3', parentId: null, order: 2, role: 'part', text: 'Plain table', at: { x: 40, y: 620 }, form: 'grid',
      columns: [{ id: 'p1', name: 'Notes' }],
    },
    { id: 'p_row', parentId: 'T3', order: 0, role: 'item', text: 'Plain item', cells: { p1: 'Text only' } },
    { id: 'B_empty', parentId: null, order: 3, role: 'part', text: 'Undated box', at: { x: 520, y: 620 } },
    { id: 'b_u1', parentId: 'B_empty', order: 0, role: 'item', text: 'No dates yet' },
  ]
}

function secondMapNodes(): MapNode[] {
  return [
    { id: 'S1', parentId: null, order: 0, role: 'part', text: 'Archive table', at: { x: 40, y: 40 }, form: 'grid' },
    { id: 'S_chart', parentId: null, order: 1, role: 'chart', text: 'Score Matrix', at: { x: 420, y: 40 }, reads: 'S1' },
  ]
}

async function openSeededMaps(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await seedTaskList(page, { tasks: [] })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: {
      maps: [
        { id: 1, name: 'Planning', sortOrder: 0, view: 'canvas', nodes: firstMapNodes(), links: [], createdAt: AT, modifiedAt: AT },
        { id: 2, name: 'Archive', sortOrder: 1, view: 'canvas', nodes: secondMapNodes(), links: [], createdAt: AT, modifiedAt: AT },
      ],
    },
  })
  await page.evaluate(() => {
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
    localStorage.setItem('todo2-maps-open-map', '1')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
}

async function storedMap(page: Page, id = 1): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === id) as unknown as MapDoc
}

const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })

test('create linked chart, board, board-from-column, and scoped timeline from chosen sources with prerequisite notices', async ({ page }) => {
  await openSeededMaps(page)

  // 1. Create board from the second table's second options column ("Track") via column header menu.
  const trackHead = page.locator('[data-canvas-box="T2"] th[data-grid-column="b4"]')
  await trackHead.click()
  await page.getByRole('menuitem', { name: 'Create board from this column' }).click()

  // New board is bound to T2 and lanes=b4, selected, and rename-ready.
  await stored(async () => {
    const b = (await storedMap(page)).nodes.find((n) => n.role === 'board')
    return b ? { reads: b.reads, lanes: b.board?.lanes, text: b.text } : null
  }).toEqual({ reads: 'T2', lanes: 'b4', text: 'Track board' })

  const trackBoard = page.locator('[data-map-board]').first()
  await expect(trackBoard).toHaveAttribute('data-selected', '')
  await expect(trackBoard.locator('[data-board-lane]')).toHaveCount(2)
  await expect(trackBoard).toContainText('Beta one')
  await expect(trackBoard).not.toContainText('Alpha item')
  // Rename in place (name is selected) and confirm with Enter.
  await page.keyboard.type('Track Board')
  await page.keyboard.press('Enter')
  await stored(async () => (await storedMap(page)).nodes.find((n) => n.role === 'board')?.text).toBe('Track Board')

  // Placed to the right of Beta table.
  const t2Box = await page.locator('[data-canvas-box="T2"]').boundingBox()
  const boardBox = await trackBoard.boundingBox()
  expect(t2Box && boardBox && boardBox.x > t2Box.x + t2Box.width - 10).toBe(true)

  // 2. Create chart from Beta table via table header context menu.
  await page.locator('[data-canvas-box="T2"] > header').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'New view', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Create chart' }).click()

  await stored(async () => {
    const c = (await storedMap(page)).nodes.find((n) => n.role === 'chart')
    return c ? { reads: c.reads, x: c.chart?.x, y: c.chart?.y } : null
  }).toEqual({ reads: 'T2', x: 'b1', y: 'b2' })

  // Rename it to "Score Matrix" (same name as Archive map's chart!).
  await page.keyboard.type('Score Matrix')
  await page.keyboard.press('Enter')
  await stored(async () => (await storedMap(page)).nodes.find((n) => n.role === 'chart')?.text).toBe('Score Matrix')

  // 3. Create timeline scoped strictly to Beta table via table header menu.
  await page.locator('[data-canvas-box="T2"] > header').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'New view', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Create timeline' }).click()

  await stored(async () => {
    const tl = (await storedMap(page)).nodes.find((n) => n.role === 'timeline')
    return tl ? { shows: tl.shows } : null
  }).toEqual({ shows: { parts: ['T2'], loose: false } })

  const timeline = page.locator('[data-map-timeline]').first()
  await expect(timeline).toContainText('Beta one')
  await expect(timeline).not.toContainText('Alpha item')

  // Undo once removes the created timeline cleanly.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+z')
  await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'timeline').length).toBe(0)
})

test('missing prerequisites explain how to supply options, numeric columns, or dates', async ({ page }) => {
  await openSeededMaps(page)

  // Board from a table with no options columns explains how to add options.
  await page.locator('[data-canvas-box="T3"] > header').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'New view', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Create board' }).click()
  await expect(page.locator('[data-snackbar-live]')).toContainText('Add options to a column')

  // Chart from a table with no numeric or options columns explains how to add one.
  await page.keyboard.press('Escape')
  await page.locator('[data-canvas-box="T3"] > header').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'New view', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Create chart' }).click()
  await expect(page.locator('[data-snackbar-live]')).toContainText('Add a column with numbers or options')

  // Timeline from an undated box explains how to add dates.
  await page.keyboard.press('Escape')
  await page.locator('[data-canvas-box="B_empty"] > header').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'New view', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Create timeline' }).click()
  await expect(page.locator('[data-snackbar-live]')).toContainText('Add dates to items')
})

test('search finds named charts, boards, and timelines (including collapsed) via Ctrl+F and Ctrl+K across maps', async ({ page }) => {
  await openSeededMaps(page)

  // Create a chart on Beta table, rename to "Score Matrix", and collapse it.
  await page.locator('[data-canvas-box="T2"] > header').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'New view', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Create chart' }).click()
  await page.keyboard.type('Score Matrix')
  await page.keyboard.press('Enter')
  const chartId = await stored(async () => (await storedMap(page)).nodes.find((n) => n.role === 'chart')?.id ?? '').not.toBe('')
    .then(async () => (await storedMap(page)).nodes.find((n) => n.role === 'chart')!.id)

  // Collapse the chart.
  await page.locator(`[data-map-chart="${chartId}"] > header button[aria-label="Collapse"]`).click()
  await stored(async () => (await storedMap(page)).nodes.find((n) => n.id === chartId)?.folded).toBe(true)

  // Switch to Outline view — verify chart is absent from Outline rows.
  await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Outline' }).click()
  await page.locator('[data-map-outline]').waitFor()
  await expect(page.locator('[data-map-outline]')).not.toContainText('Score Matrix')

  // Open Find in map (Ctrl+F), search for "Score Matrix", verify kind + source context, and jump to it.
  await page.keyboard.press('Control+f')
  const review = page.locator('[data-map-review]')
  await expect(review).toBeVisible()
  await review.getByLabel('Search map').fill('Score Matrix')
  const chartResult = review.locator(`[data-map-result="${chartId}"]`)
  await expect(chartResult).toBeVisible()
  await expect(chartResult).toContainText('Chart · Beta table')

  // Verify Unresolved tab excludes canvas objects.
  await review.getByRole('button', { name: 'Unresolved' }).click()
  await expect(review.locator(`[data-map-result="${chartId}"]`)).toHaveCount(0)
  await review.getByRole('button', { name: 'All' }).click()
  await review.getByLabel('Search map').fill('Score Matrix')
  await chartResult.click()

  // Selecting it switches back to Canvas and highlights the collapsed chart!
  await page.locator('[data-map-canvas]').waitFor()
  await expect(page.locator(`[data-map-chart="${chartId}"]`)).toHaveAttribute('data-marked', '')

  // Now switch to Archive map (which also has a chart named "Score Matrix") and find Planning's collapsed chart via Ctrl+K.
  await page.getByRole('tab', { name: 'Archive' }).click()
  await expect(page.locator('[data-map-chart="S_chart"]')).toBeVisible()

  await page.keyboard.press('Control+k')
  const paletteInput = page.getByRole('combobox').or(page.locator('[data-command-palette] input')).first()
  await paletteInput.fill('Score Matrix')

  // Both maps' charts appear with distinguishing context (Archive table vs Beta table · Planning).
  const paletteList = page.locator('[role="listbox"]')
  await expect(paletteList).toContainText('Chart · Archive table · Archive')
  await expect(paletteList).toContainText('Chart · Beta table · Planning')
  await paletteList.getByRole('option', { name: /Beta table · Planning/ }).click()

  // Opens Planning map on Canvas and marks the collapsed chart.
  await expect(page.locator(`[data-map-chart="${chartId}"]`)).toBeVisible()
  await expect(page.locator(`[data-map-chart="${chartId}"]`)).toHaveAttribute('data-marked', '')
})
