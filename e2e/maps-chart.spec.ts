import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { TABLE, nodeOf, openTableMap, stored, storedMap, tableBox, tableItem, tableNodes } from './fixtures/maps-table'
import type { MapChart, MapGridColumn, MapNode } from '../src/models/maps/map-doc'

/**
 * A chart on the Maps canvas in a real browser: placed with its tool, it
 * reads the map's table and draws a dot per row that has both values; its
 * picks (Table, Across, Up, Color by, Bands, Shade by) from its empty state,
 * its menu and its bar, each one undo step; bands, a corner's name typed in
 * place (reached by a click, or from the menu's Corner names › by the
 * keyboard), Other…'s two counts, shades from a column's rules; a dot and its row
 * lighting each other; and the chart as an object: no line to it, not in the
 * Outline, drawn in Print and Save picture, removed and brought back.
 */

const GREEN = '#4fb286'
const AMBER = '#e9a23b'
const ROSE = '#e07a9a'
const BLUE = '#5b8def'

const COLUMNS: MapGridColumn[] = [
  { id: 'c1', name: 'Wear' },
  { id: 'c2', name: 'Use' },
  { id: 'c3', name: 'Shelf', options: ['Top', 'Middle', 'Floor'], colors: { kind: 'rules', rules: [{ test: 'is', value: 'Top', color: GREEN }, { test: 'is', value: 'Middle', color: AMBER }, { test: 'is', value: 'Floor', color: BLUE }] } },
  { id: 'c4', name: 'Strain', formula: '=Wear * Use', colors: { kind: 'rules', rules: [{ test: 'atLeast', value: '15', color: ROSE }, { test: 'atLeast', value: '8', color: AMBER }] } },
  { id: 'c5', name: 'Remark' },
]

/** Seven rows with both numbers (two of them at one place) and one with a single number. */
const ROWS: MapNode[] = [
  { ...tableBox('Cold', TABLE, 0), color: BLUE },
  tableItem('Pears', 'Cold', 0, { c1: '1', c2: '4', c3: 'Top', c5: 'soft' }),
  tableItem('Plums', 'Cold', 1, { c1: '2', c2: '2', c3: 'Middle' }),
  { ...tableBox('Dry', TABLE, 1), color: AMBER },
  tableItem('Jars', 'Dry', 0, { c1: '4', c2: '5', c3: 'Floor' }),
  tableItem('Tins', 'Dry', 1, { c1: '4', c2: '5', c3: 'Floor' }),
  tableItem('Lids', 'Dry', 2, { c1: '5', c2: '1', c3: 'Top' }),
  tableItem('Twine', TABLE, 2, { c1: '3', c2: '3', c3: 'Middle' }),
  tableItem('Labels', TABLE, 3, { c1: '5', c2: '4' }),
  tableItem('Liners', TABLE, 4, { c1: '3' }),
]

const chartNode = (chart?: MapChart, extra: Partial<MapNode> = {}): MapNode =>
  ({ id: 'K', parentId: null, order: 9, role: 'chart', text: 'Wear and use', at: { x: 60, y: 460 }, reads: TABLE, ...(chart ? { chart } : {}), ...extra })

async function openChart(page: Page, chart?: MapChart, extra: Partial<MapNode> = {}): Promise<void> {
  await openTableMap(page, [...tableNodes(COLUMNS, ROWS), chartNode(chart, extra)])
  await expect(chartEl(page)).toBeVisible()
}

const chartEl = (page: Page, id = 'K'): Locator => page.locator(`[data-map-chart="${id}"]`)
const plot = (page: Page): Locator => chartEl(page).locator('[data-chart-plot]')
const dot = (page: Page, id: string): Locator => chartEl(page).locator(`g[data-chart-dot="${id}"]`)
const dots = (page: Page): Locator => chartEl(page).locator('g[data-chart-dot]')
const shade = (page: Page, cell: string): Locator => chartEl(page).locator(`[data-chart-shade="${cell}"]`)
const settings = async (page: Page, id = 'K') => (await nodeOf(page, id))?.chart ?? null
const radios = (page: Page) => page.getByRole('menuitemradio').allTextContents()

/** Where each dot is drawn, as the chart says it: `id value-across value-up`. */
const drawn = (page: Page) => dots(page).evaluateAll((els) => els.map((el) => `${el.getAttribute('data-chart-dot')} ${el.getAttribute('data-x')} ${el.getAttribute('data-y')}`).sort())

/** Opens the chart's menu on its title bar and picks `entry` of `pick`. */
async function menuPick(page: Page, pick: string, entry: string): Promise<void> {
  await chartEl(page).locator('> header').click({ button: 'right', position: { x: 200, y: 12 } })
  await page.getByRole('menuitem', { name: new RegExp(`^${pick}`) }).click()
  await page.getByRole('menuitemradio', { name: entry, exact: true }).click()
}

test.describe('placing a chart', () => {
  test('the Chart tool (C) places one that reads the map’s table, its name ready to type over; undo takes it back', async ({ page }) => {
    await openTableMap(page, tableNodes(COLUMNS, ROWS))
    await page.getByRole('button', { name: 'Insert', exact: true }).click()
    const tool = page.locator('[data-canvas-tool="chart"]')
    await expect(tool).toHaveAttribute('data-tooltip', 'Chart')
    await expect(tool).toHaveAttribute('data-tooltip-shortcut', 'C')
    await page.keyboard.press('c')
    await expect(tool).toHaveAttribute('aria-pressed', 'true')
    const canvas = await page.locator('[data-map-canvas]').boundingBox()
    if (!canvas) throw new Error('no canvas')
    await page.mouse.click(canvas.x + 300, canvas.y + 480)
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'chart').map((n) => [n.text, n.reads, n.chart])).toEqual([['Chart', TABLE, { x: 'c1', y: 'c2' }]])
    await expect(page.locator('[data-canvas-tool="select"]')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('textbox', { name: 'Chart' })).toBeFocused()
    await page.keyboard.type('Wear by use')
    await page.keyboard.press('Enter')
    await stored(async () => (await storedMap(page)).nodes.find((n) => n.role === 'chart')?.text).toBe('Wear by use')
    const placed = page.locator('[data-map-chart]')
    await expect(placed).toHaveAttribute('data-chart-state', 'drawn')
    await expect(placed.locator('g[data-chart-dot]')).toHaveCount(7)

    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+z')
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'chart').map((n) => n.text)).toEqual(['Chart'])
    await page.keyboard.press('Control+z')
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'chart').length).toBe(0)
    await expect(placed).toHaveCount(0)
  })

  test('Add chart… on the canvas’s menu; on a map with no table it says so', async ({ page }) => {
    await openTableMap(page, [{ id: 'P', parentId: null, order: 0, role: 'part', text: 'A list', at: { x: 60, y: 40 } }, tableItem('one', 'P', 0)])
    const canvas = await page.locator('[data-map-canvas]').boundingBox()
    if (!canvas) throw new Error('no canvas')
    await page.mouse.click(canvas.x + 700, canvas.y + 400, { button: 'right' })
    await page.getByRole('menuitem', { name: 'Add chart…' }).click()
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'chart').map((n) => [n.text, n.reads ?? null])).toEqual([['Chart', null]])
    await page.keyboard.press('Escape')
    const placed = page.locator('[data-map-chart]')
    await expect(placed).toHaveAttribute('data-chart-state', 'table')
    await expect(placed.locator('[data-chart-empty] > span')).toHaveText('No table on this map')

    // New table makes one beside the chart, read by it, its name selected: one step.
    await placed.locator('[data-object-new-table]').click()
    await stored(async () => {
      const nodes = (await storedMap(page)).nodes
      const table = nodes.find((n) => n.role === 'part' && n.form === 'grid')
      return [table?.text, table?.at !== undefined, nodes.find((n) => n.role === 'chart')?.reads === table?.id]
    }).toEqual(['Table', true, true])
    await expect(placed).not.toHaveAttribute('data-chart-state', 'table')
    await expect(placed.locator('[data-object-new-table]')).toHaveCount(0)
    await page.keyboard.type('Stalls')
    await stored(async () => (await storedMap(page)).nodes.find((n) => n.form === 'grid')?.text).toBe('Stalls')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+z')
    await stored(async () => (await storedMap(page)).nodes.find((n) => n.form === 'grid')?.text).toBe('Table')
    await page.keyboard.press('Control+z')
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.form === 'grid').length).toBe(0)
    await expect(placed.locator('[data-object-new-table]')).toBeVisible()
  })
})

test.describe('what a chart draws', () => {
  test('a dot per row with both values, at its values; rows at one place stack; the axes named and ticked', async ({ page }) => {
    await openChart(page, { x: 'c1', y: 'c2' })
    expect(await drawn(page)).toEqual(['Jars 4 5', 'Labels 5 4', 'Lids 5 1', 'Pears 1 4', 'Plums 2 2', 'Tins 4 5', 'Twine 3 3'])
    await expect(dot(page, 'Liners')).toHaveCount(0)
    // 1 to 5 drawn from 0.5 to 5.5: each value at the middle of its fifth.
    await expect(dot(page, 'Pears')).toHaveAttribute('data-at', '0.1,0.7')
    await expect(dot(page, 'Twine')).toHaveAttribute('data-at', '0.5,0.5')
    await expect(dot(page, 'Lids')).toHaveAttribute('data-at', '0.9,0.1')
    await expect(chartEl(page).locator('[data-chart-axis="x"]')).toHaveText('Wear')
    await expect(chartEl(page).locator('[data-chart-axis="y"]')).toHaveText('Use')
    // Two rows at one place: one above the other, neither on the place itself.
    await expect(dot(page, 'Tins')).toHaveAttribute('data-at', '0.7,0.9')
    const cy = (id: string) => dot(page, id).locator('circle').last().evaluate((c) => Number(c.getAttribute('cy')))
    expect(Math.abs(await cy('Jars') - await cy('Tins'))).toBe(14)
    await expect(chartEl(page).locator('[data-chart-label="Pears"]')).toHaveText('Pears')

    // A value typed in the table moves its dot; a row given its second value appears.
    await page.locator(`tr[data-grid-row="Liners"] > td[data-grid-cell="c:c2"]`).click()
    await page.keyboard.type('2')
    await page.keyboard.press('Enter')
    await expect(dot(page, 'Liners')).toHaveAttribute('data-at', '0.5,0.3')
    await expect(dots(page)).toHaveCount(8)
  })

  test('a column of options is an axis: a place per option, in the options’ order', async ({ page }) => {
    await openChart(page, { x: 'c3', y: 'c2' })
    expect(await drawn(page)).toEqual(['Jars Floor 5', 'Lids Top 1', 'Pears Top 4', 'Plums Middle 2', 'Tins Floor 5', 'Twine Middle 3'])
    // Three options: each a third of the way across.
    const across = async (id: string) => Number(((await dot(page, id).getAttribute('data-at')) ?? '').split(',')[0])
    expect(await across('Pears')).toBeCloseTo(1 / 6, 2)
    expect(await across('Plums')).toBeCloseTo(1 / 2, 2)
    expect(await across('Jars')).toBeCloseTo(5 / 6, 2)
  })

  test('Color by: the box a row is in, or a column’s colors, with a key', async ({ page }) => {
    await openChart(page, { x: 'c1', y: 'c2' })
    await expect(dot(page, 'Pears')).toHaveAttribute('data-color', BLUE)
    await expect(dot(page, 'Jars')).toHaveAttribute('data-color', AMBER)
    expect(await dot(page, 'Twine').getAttribute('data-color')).toBeNull()
    await expect(chartEl(page).locator('[data-chart-key="color"]')).toContainText('Cold')

    await chartEl(page).locator('> header').click({ button: 'right', position: { x: 200, y: 12 } })
    await page.getByRole('menuitem', { name: /^Color by/ }).click()
    expect(await radios(page)).toEqual(['Box', 'Shelf', 'Strain'])
    await page.getByRole('menuitemradio', { name: 'Shelf', exact: true }).click()
    await stored(() => settings(page)).toEqual({ x: 'c1', y: 'c2', colorBy: 'c3' })
    await expect(dot(page, 'Pears')).toHaveAttribute('data-color', GREEN)
    await expect(dot(page, 'Jars')).toHaveAttribute('data-color', BLUE)
    await expect(dot(page, 'Twine')).toHaveAttribute('data-color', AMBER)
    // A row with no option has no color.
    expect(await dot(page, 'Labels').getAttribute('data-color')).toBeNull()
    await expect(chartEl(page).locator('[data-chart-key="color"]')).toHaveText(/Shelf.*Top.*Middle.*Floor/)

    await page.keyboard.press('Control+z')
    await stored(() => settings(page)).toEqual({ x: 'c1', y: 'c2' })
    await expect(dot(page, 'Pears')).toHaveAttribute('data-color', BLUE)
  })
})

test.describe('a chart’s picks', () => {
  test('from its empty state: the table, then it draws the table’s first two columns', async ({ page }) => {
    await openTableMap(page, [...tableNodes(COLUMNS, ROWS), { id: 'K', parentId: null, order: 9, role: 'chart', text: 'Chart', at: { x: 60, y: 460 } }])
    await expect(chartEl(page)).toHaveAttribute('data-chart-state', 'table')
    await chartEl(page).locator('[data-chart-pick="table"]').click()
    await expect(page.getByRole('menu', { name: 'Table' })).toBeVisible()
    await page.getByRole('menuitemradio', { name: TABLE, exact: true }).click()
    await stored(async () => [(await nodeOf(page, 'K'))?.reads, await settings(page)]).toEqual([TABLE, { x: 'c1', y: 'c2' }])
    await expect(dots(page)).toHaveCount(7)
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'K'))?.reads ?? null).toBeNull()
    await expect(chartEl(page)).toHaveAttribute('data-chart-state', 'table')
  })

  test('from its empty state: a column across and one up', async ({ page }) => {
    await openChart(page)
    await expect(chartEl(page)).toHaveAttribute('data-chart-state', 'columns')
    await chartEl(page).locator('[data-chart-pick="x"]').click()
    // Remark holds words: it is no axis.
    expect(await radios(page)).toEqual(['Wear', 'Use', 'Shelf', 'Strain'])
    await page.getByRole('menuitemradio', { name: 'Wear', exact: true }).click()
    await expect(chartEl(page).locator('[data-chart-pick="x"]')).toHaveText('Across: Wear')
    await chartEl(page).locator('[data-chart-pick="y"]').click()
    await page.getByRole('menuitemradio', { name: 'Strain', exact: true }).click()
    await stored(() => settings(page)).toEqual({ x: 'c1', y: 'c4' })
    await expect(chartEl(page)).toHaveAttribute('data-chart-state', 'drawn')
    // Strain is a formula: its results are what is drawn.
    await expect(dot(page, 'Jars')).toHaveAttribute('data-y', '20')
  })

  test('from its menu (right-click, its title bar’s button, Shift+F10) and its bar, each one undo step', async ({ page }) => {
    await openChart(page, { x: 'c1', y: 'c2' })
    await chartEl(page).locator('> header').click({ button: 'right', position: { x: 200, y: 12 } })
    await expect(page.getByRole('menuitem')).toHaveText([/^Table\s*Crates/, /^Across\s*Wear/, /^Up\s*Use/, /^Axes…\s*Auto/, /^Color by\s*Box/, /^Bands\s*None/, /^Shade by\s*None/, /^Duplicate/, /^Copy as picture/, /^Save as picture/, /^Remove/])
    await expect(page.getByRole('menuitem', { name: /^Shade by/ })).toBeDisabled()
    await page.getByRole('menuitem', { name: /^Across/ }).click()
    await page.getByRole('menuitemradio', { name: 'Shelf', exact: true }).click()
    await stored(() => settings(page)).toEqual({ x: 'c3', y: 'c2' })
    await expect(chartEl(page).locator('[data-chart-axis="x"]')).toHaveText('Shelf')

    // The title bar's button opens the same menu.
    await chartEl(page).hover()
    await chartEl(page).getByRole('button', { name: 'Chart menu' }).click()
    await expect(page.getByRole('menuitem', { name: /^Across\s*Shelf/ })).toBeVisible()
    await page.keyboard.press('Escape')

    // Selected, its bar holds the picks and Remove; Shift+F10 opens its menu.
    await chartEl(page).locator('> header').click({ position: { x: 200, y: 12 } })
    const bar = page.getByRole('toolbar', { name: 'Chart' })
    await expect.poll(() => bar.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['Table', 'Across', 'Up', 'Axes…', 'Color by', 'Bands', 'Shade by', 'Remove'])
    await bar.getByRole('button', { name: 'Up' }).click()
    await expect(page.getByRole('menu', { name: 'Up' })).toBeVisible()
    await page.getByRole('menuitemradio', { name: 'Wear', exact: true }).click()
    await stored(() => settings(page)).toEqual({ x: 'c3', y: 'c1' })
    await page.keyboard.press('Shift+F10')
    await expect(page.getByRole('menuitem', { name: /^Up\s*Wear/ })).toBeVisible()
    await page.keyboard.press('Escape')

    await page.keyboard.press('Control+z')
    await stored(() => settings(page)).toEqual({ x: 'c3', y: 'c2' })
    await page.keyboard.press('Control+z')
    await stored(() => settings(page)).toEqual({ x: 'c1', y: 'c2' })
    await expect(chartEl(page).locator('[data-chart-axis="x"]')).toHaveText('Wear')
  })
})

test.describe('bands', () => {
  test('a corner’s name stays with its quarter of the data when an axis is reversed, on the canvas and in a print', async ({ page }) => {
    // Kept as the top left of the chart with neither axis reversed: the low end of the axis across, the high end up.
    await openChart(page, { x: 'c1', y: 'c2', bands: { x: 2, y: 2 }, corners: ['Spare', '', '', ''], xAxis: { reverse: true } })
    await expect(chartEl(page).locator('[data-chart-axis="x"]')).toHaveAttribute('data-reversed', '')
    // Across reversed, the low end is at the right: the name is drawn top right, with its dots.
    await expect(plot(page).locator('[data-chart-corner="1"]')).toHaveText('Spare')
    await expect(plot(page).locator('[data-chart-corner="0"]')).toHaveAttribute('data-unnamed', '')

    // A name typed top left is kept for the quarter drawn there: the top right of the chart unreversed.
    await plot(page).locator('[data-chart-corner="0"]').click()
    await expect(page.getByRole('textbox', { name: 'Top left corner' })).toBeFocused()
    await page.keyboard.type('Keep')
    await page.keyboard.press('Enter')
    await stored(async () => (await settings(page))?.corners).toEqual(['Spare', 'Keep', '', ''])
    await expect(plot(page).locator('[data-chart-corner="0"]')).toHaveText('Keep')

    // A print draws them where the canvas does.
    await page.evaluate(() => {
      window.print = () => { window.dispatchEvent(new Event('beforeprint')) }
    })
    await page.locator('[data-map-tab="1"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Print / Save as PDF…' }).click()
    const printed = page.locator('[data-map-print] [data-map-export] [data-map-chart="K"]')
    await expect(printed.locator('[data-chart-corner="0"]')).toHaveText('Keep')
    await expect(printed.locator('[data-chart-corner="1"]')).toHaveText('Spare')
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))

    // Corner names › lists them as they are drawn.
    await chartEl(page).locator('> header').click({ button: 'right', position: { x: 200, y: 12 } })
    await page.getByRole('menuitem', { name: /^Corner names/ }).hover()
    await expect(page.getByRole('menuitem', { name: /^Top (left|right)/ })).toHaveText([/Keep/, /Spare/])
    await page.keyboard.press('Escape')
  })

  test('2 by 2 cuts the plot in four, and a corner takes a name typed in place', async ({ page }) => {
    await openChart(page, { x: 'c1', y: 'c2' })
    await expect(plot(page)).not.toHaveAttribute('data-chart-bands')
    await menuPick(page, 'Bands', '2 by 2')
    await stored(() => settings(page)).toEqual({ x: 'c1', y: 'c2', bands: { x: 2, y: 2 } })
    await expect(plot(page)).toHaveAttribute('data-chart-bands', '2x2')
    await expect(plot(page).locator('[data-chart-band]')).toHaveCount(2)
    await expect(plot(page).locator('[data-chart-corner]')).toHaveCount(4)

    // The top right corner: typed, kept with Enter.
    await plot(page).locator('[data-chart-corner="1"]').click()
    const field = page.getByRole('textbox', { name: 'Top right corner' })
    await expect(field).toBeFocused()
    await page.keyboard.type('Mend first')
    await page.keyboard.press('Enter')
    await stored(async () => (await settings(page))?.corners).toEqual(['', 'Mend first', '', ''])
    await expect(plot(page).locator('[data-chart-corner="1"]')).toHaveText('Mend first')

    // Esc drops what was typed; the canvas keeps its selection keys to itself.
    await plot(page).locator('[data-chart-corner="2"]').click()
    await page.keyboard.type('Dropped')
    await page.keyboard.press('Escape')
    await expect(plot(page).locator('input')).toHaveCount(0)
    expect((await settings(page))?.corners).toEqual(['', 'Mend first', '', ''])

    // The name is one undo step; at another count the names are kept but not drawn.
    await menuPick(page, 'Bands', '3 by 3')
    await expect(plot(page)).toHaveAttribute('data-chart-bands', '3x3')
    await expect(plot(page).locator('[data-chart-corner]')).toHaveCount(0)
    expect((await settings(page))?.corners).toEqual(['', 'Mend first', '', ''])
    await page.keyboard.press('Control+z')
    await expect(plot(page).locator('[data-chart-corner="1"]')).toHaveText('Mend first')
    await page.keyboard.press('Control+z')
    await stored(async () => (await settings(page))?.corners ?? null).toBeNull()
  })

  test('by the keyboard: Corner names › in its menu puts the caret in a corner; Tab keeps the name and goes on to the next', async ({ page }) => {
    await openChart(page, { x: 'c1', y: 'c2', bands: { x: 2, y: 2 }, corners: ['', 'Mend first', '', ''] })
    await chartEl(page).locator('> header').click({ position: { x: 200, y: 12 } })
    await page.keyboard.press('Shift+F10')
    const entry = page.getByRole('menuitem', { name: /^Corner names/ })
    await expect(entry).toBeVisible()
    for (let i = 0; i < 12 && !(await entry.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('ArrowDown')
    await expect(entry).toBeFocused()
    await page.keyboard.press('ArrowRight')
    // A row per corner, each saying its name.
    await expect(page.getByRole('menu').last().getByRole('menuitem')).toHaveText([/^Top left$/, /^Top right\s*Mend first$/, /^Bottom left$/, /^Bottom right$/])
    await expect(page.getByRole('menuitem', { name: /^Top left/ })).toBeFocused()
    await page.keyboard.press('Enter')

    // The menu is gone and the caret is in that corner, its name selected.
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(page.getByRole('textbox', { name: 'Top left corner' })).toBeFocused()
    await page.keyboard.type('Leave be')
    await page.keyboard.press('Tab')
    await stored(async () => (await settings(page))?.corners).toEqual(['Leave be', 'Mend first', '', ''])
    const next = page.getByRole('textbox', { name: 'Top right corner' })
    await expect(next).toBeFocused()
    await expect(next).toHaveValue('Mend first')
    // Shift+Tab goes back; from the first, round to the last.
    await page.keyboard.press('Shift+Tab')
    await expect(page.getByRole('textbox', { name: 'Top left corner' })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(page.getByRole('textbox', { name: 'Bottom right corner' })).toBeFocused()
    await page.keyboard.type('Replace')
    await page.keyboard.press('Enter')
    await stored(async () => (await settings(page))?.corners).toEqual(['Leave be', 'Mend first', '', 'Replace'])
    await expect(plot(page).locator('input')).toHaveCount(0)
    // Enter gives the keys back to the page, the chart still selected: its menu opens again.
    await expect(page.getByRole('region', { name: 'Maps' })).toBeFocused()
    await page.keyboard.press('Shift+F10')
    await expect(page.getByRole('menuitem', { name: /^Corner names/ })).toBeVisible()
    await page.keyboard.press('Escape')

    // Each name was one step. At another count, or collapsed, there is nothing to name.
    await page.keyboard.press('Control+z')
    await stored(async () => (await settings(page))?.corners).toEqual(['Leave be', 'Mend first', '', ''])
    await chartEl(page).getByRole('button', { name: 'Collapse', exact: true }).click()
    await chartEl(page).locator('> header').click({ button: 'right', position: { x: 60, y: 12 } })
    await expect(page.getByRole('menuitem', { name: /^Corner names/ })).toBeDisabled()
    await page.keyboard.press('Escape')
    await chartEl(page).getByRole('button', { name: 'Expand', exact: true }).click()
    await menuPick(page, 'Bands', '3 by 3')
    await chartEl(page).locator('> header').click({ button: 'right', position: { x: 200, y: 12 } })
    await expect(page.getByRole('menuitem', { name: /^Bands/ })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /^Corner names/ })).toHaveCount(0)
  })

  test('Other… takes a count across and one up, 2 to 12', async ({ page }) => {
    await openChart(page, { x: 'c1', y: 'c2' })
    await menuPick(page, 'Bands', 'Other…')
    const dialog = page.getByRole('dialog', { name: 'Bands' })
    await expect(dialog).toBeVisible()
    const across = dialog.getByRole('textbox', { name: 'Across' })
    const up = dialog.getByRole('textbox', { name: 'Up' })
    await expect(across).toBeFocused()
    await expect(across).toHaveValue('2')
    await across.fill('13')
    await page.keyboard.press('Enter')
    await expect(across).toHaveAttribute('aria-invalid', 'true')
    await expect(dialog).toBeVisible()
    expect((await settings(page))?.bands).toBeUndefined()
    // Tab goes round its two fields, never out to the canvas behind it.
    await page.keyboard.press('Tab')
    await expect(up).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(across).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(up).toBeFocused()
    await across.fill('3')
    await up.fill('6')
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await stored(async () => (await settings(page))?.bands).toEqual({ x: 3, y: 6 })
    await expect(plot(page)).toHaveAttribute('data-chart-bands', '3x6')
    await expect(plot(page).locator('[data-chart-band="x"]')).toHaveCount(2)
    await expect(plot(page).locator('[data-chart-band="y"]')).toHaveCount(5)

    // The menu says the count beside Other…, and the popover opens holding it.
    await chartEl(page).locator('> header').click({ button: 'right', position: { x: 200, y: 12 } })
    await expect(page.getByRole('menuitem', { name: /^Bands\s*3 by 6/ })).toBeVisible()
    await page.getByRole('menuitem', { name: /^Bands/ }).click()
    await expect(page.getByRole('menuitemradio', { name: /^Other…/ })).toHaveAttribute('aria-checked', 'true')
    await page.getByRole('menuitemradio', { name: /^Other…/ }).click()
    await expect(dialog.getByRole('textbox', { name: 'Up' })).toHaveValue('6')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

    await page.keyboard.press('Control+z')
    await stored(async () => (await settings(page))?.bands ?? null).toBeNull()
    await expect(plot(page)).not.toHaveAttribute('data-chart-bands')
  })

  test('Shade by: a column with colors and a formula of the two axes shades each band from its rules', async ({ page }) => {
    await openChart(page, { x: 'c1', y: 'c2', bands: { x: 5, y: 5 } })
    await expect(plot(page).locator('[data-chart-shade]')).toHaveCount(0)
    await chartEl(page).locator('> header').click({ button: 'right', position: { x: 200, y: 12 } })
    await page.getByRole('menuitem', { name: /^Shade by/ }).click()
    // Shelf has colors but no formula: only Strain can shade.
    expect(await radios(page)).toEqual(['None', 'Strain'])
    await page.getByRole('menuitemradio', { name: 'Strain', exact: true }).click()
    await stored(async () => (await settings(page))?.shadeBy).toBe('c4')

    // Five bands over 1 to 5: each band's middle is a whole number, and the rule its product meets shades it.
    await expect(shade(page, '4:4')).toHaveAttribute('data-color', ROSE)
    await expect(shade(page, '2:4')).toHaveAttribute('data-color', ROSE)
    await expect(shade(page, '2:2')).toHaveAttribute('data-color', AMBER)
    await expect(shade(page, '1:3')).toHaveAttribute('data-color', AMBER)
    // Under 8 meets no rule: no shade.
    await expect(shade(page, '0:0')).toHaveCount(0)
    await expect(shade(page, '1:2')).toHaveCount(0)
    await expect(plot(page).locator('[data-chart-shade]')).toHaveCount(13)
    await expect(plot(page).locator(`[data-chart-shade][data-color="${ROSE}"]`)).toHaveCount(6)
    await expect(chartEl(page).locator('[data-chart-key="shade"]')).toContainText('Strain')

    // Another column across: Strain no longer reads off the two axes, and the shade goes with the pick.
    await menuPick(page, 'Across', 'Shelf')
    await stored(() => settings(page)).toEqual({ x: 'c3', y: 'c2', bands: { x: 5, y: 5 } })
    await expect(plot(page).locator('[data-chart-shade]')).toHaveCount(0)
    await page.keyboard.press('Control+z')
    await stored(async () => (await settings(page))?.shadeBy).toBe('c4')
    await expect(plot(page).locator('[data-chart-shade]')).toHaveCount(13)
  })
})

test.describe('a dot and its row', () => {
  test('light each other; a click on a dot puts the caret in its item; a right-click opens the item’s menu', async ({ page }) => {
    await openChart(page, { x: 'c1', y: 'c2' })
    const row = page.locator('tr[data-grid-row="Twine"]')
    await dot(page, 'Twine').hover()
    await expect(dot(page, 'Twine')).toHaveAttribute('data-chart-lit', '')
    await expect(page.locator('[data-map-node="Twine"][data-object-lit]')).toHaveCount(1)
    await page.mouse.move(5, 500)
    await expect(page.locator('[data-object-lit]')).toHaveCount(0)
    await expect(chartEl(page).locator('[data-chart-lit]')).toHaveCount(0)

    await row.hover()
    await expect(dot(page, 'Twine')).toHaveAttribute('data-chart-lit', '')
    await expect(chartEl(page).locator('[data-chart-label="Twine"]')).toHaveAttribute('data-chart-lit', '')
    await expect(chartEl(page).locator('g[data-chart-lit]')).toHaveCount(1)
    await page.locator('tr[data-grid-row="Lids"]').hover()
    await expect(dot(page, 'Lids')).toHaveAttribute('data-chart-lit', '')
    await expect(dot(page, 'Twine')).not.toHaveAttribute('data-chart-lit')

    // A click on the dot: the item, not the chart.
    await dot(page, 'Plums').click()
    await expect(page.locator('[data-map-words="Plums"]')).toBeFocused()
    await expect(chartEl(page)).not.toHaveAttribute('data-selected')
    await dot(page, 'Plums').click({ button: 'right' })
    await expect(page.getByRole('menu', { name: 'Item Plums' })).toBeVisible()
    await page.keyboard.press('Escape')
  })
})

test.describe('the chart as an object', () => {
  test('no line ends on it; it is not in the Outline; Remove takes it alone and undo brings it back', async ({ page }) => {
    await openChart(page, { x: 'c1', y: 'c2', bands: { x: 2, y: 2 } })
    await page.keyboard.press('l')
    await page.locator('[data-map-words="Twine"]').click()
    await chartEl(page).locator('> header').click({ position: { x: 200, y: 12 } })
    await expect(page.getByText('A line can’t end on a chart.')).toBeVisible()
    expect((await storedMap(page)).links).toEqual([])
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    await chartEl(page).locator('> header').click({ button: 'right', position: { x: 200, y: 12 } })
    await page.getByRole('menuitem', { name: 'Remove' }).click()
    await stored(async () => (await nodeOf(page, 'K')) ?? null).toBeNull()
    expect((await storedMap(page)).nodes).toHaveLength(ROWS.length + 1)
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'K'))?.chart).toEqual({ x: 'c1', y: 'c2', bands: { x: 2, y: 2 } })
    await expect(dots(page)).toHaveCount(7)

    // Collapsed, it is its title bar alone.
    await chartEl(page).getByRole('button', { name: /Collapse/ }).click()
    await expect(plot(page)).toHaveCount(0)
    await stored(async () => (await nodeOf(page, 'K'))?.folded).toBe(true)
    await chartEl(page).getByRole('button', { name: /Expand/ }).click()
    await expect(plot(page)).toHaveCount(1)

    await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Outline' }).click()
    await page.locator('[data-map-outline]').waitFor()
    await expect(page.locator('[data-outline-row="Twine"]')).toBeVisible()
    await expect(page.locator('[data-outline-row="K"]')).toHaveCount(0)
    await expect(page.locator('[data-map-outline]')).not.toContainText('Wear and use')
  })

  test('a press on its body takes it: a click selects it, a drag moves it as one step, Delete removes it', async ({ page }) => {
    await openChart(page, { x: 'c1', y: 'c2' })
    const body = await plot(page).boundingBox()
    if (!body) throw new Error('no plot')
    // An empty spot of the plot (no dot is drawn at 2 across, 5 up).
    const spot = { x: body.x + body.width * 0.3, y: body.y + body.height * 0.1 }
    await page.mouse.click(spot.x, spot.y)
    await expect(chartEl(page)).toHaveAttribute('data-selected', '')
    await expect(page.getByRole('toolbar', { name: 'Chart' })).toBeVisible()

    await page.mouse.move(spot.x, spot.y)
    await page.mouse.down()
    await page.mouse.move(spot.x + 60, spot.y + 40, { steps: 4 })
    await page.mouse.move(spot.x + 300, spot.y + 200, { steps: 6 })
    await page.mouse.up()
    await stored(async () => {
      const at = (await nodeOf(page, 'K'))?.at ?? { x: 0, y: 0 }
      return Math.abs(at.x - 360) < 12 && Math.abs(at.y - 660) < 12
    }).toBe(true)
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'K'))?.at).toEqual({ x: 60, y: 460 })

    // The view may have moved with the drag or its undo: the plot is found again.
    const again = await plot(page).boundingBox()
    if (!again) throw new Error('no plot')
    await page.mouse.click(again.x + again.width * 0.3, again.y + again.height * 0.1)
    await expect(chartEl(page)).toHaveAttribute('data-selected', '')
    await page.keyboard.press('Delete')
    await stored(async () => (await nodeOf(page, 'K')) ?? null).toBeNull()
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'K'))?.role).toBe('chart')
  })

  test('the table shown as a list again leaves the chart waiting, its picks kept', async ({ page }) => {
    await openChart(page, { x: 'c1', y: 'c2' })
    await page.locator(`[data-canvas-box="${TABLE}"] > header`).click({ button: 'right', position: { x: 300, y: 12 } })
    await page.getByRole('menuitem', { name: /^Show as/ }).click()
    await page.getByRole('menuitemradio', { name: 'List', exact: true }).click()
    await expect(chartEl(page)).toHaveAttribute('data-chart-state', 'table')
    expect([(await nodeOf(page, 'K'))?.reads, await settings(page)]).toEqual([TABLE, { x: 'c1', y: 'c2' }])
    await page.keyboard.press('Control+z')
    await expect(chartEl(page)).toHaveAttribute('data-chart-state', 'drawn')
  })

  test('Print and Save picture draw it, light and without its controls', async ({ page }, info) => {
    await openChart(page, { x: 'c1', y: 'c2', bands: { x: 2, y: 2 }, corners: ['Spare', '', '', ''] })
    await page.evaluate(() => {
      window.print = () => { window.dispatchEvent(new Event('beforeprint')) }
    })
    await page.locator('[data-map-tab="1"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Print / Save as PDF…' }).click()
    const printed = page.locator('[data-map-print] [data-map-export] [data-map-chart="K"]')
    await expect(printed.locator('g[data-chart-dot]')).toHaveCount(7)
    await expect(printed.locator('[data-chart-band]')).toHaveCount(2)
    // A named corner is drawn; an unnamed one, the menu button and the chevron are not.
    await expect(printed.locator('[data-chart-corner]')).toHaveText(['Spare'])
    expect(await printed.locator('[data-chart-corner]').evaluate((el) => getComputedStyle(el).visibility)).toBe('visible')
    await expect(printed.getByRole('button', { name: 'Chart menu' })).toHaveCount(0)
    expect(await printed.evaluate((el) => getComputedStyle(el.closest('[data-map-export]') as Element).backgroundColor)).toBe('rgb(255, 255, 255)')
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
    await expect(page.locator('[data-map-print]')).toHaveCount(0)

    const download = page.waitForEvent('download')
    await page.locator('[data-map-tab="1"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Save picture' }).click()
    const file = await download
    expect(file.suggestedFilename()).toBe('Store.png')
    const path = info.outputPath('chart.png')
    await file.saveAs(path)
    // The chart is under the table: the picture, at twice its size, is as tall as both.
    const height = await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      return (await createImageBitmap(new Blob([bytes], { type: 'image/png' }))).height
    }, readFileSync(path).toString('base64'))
    expect(height).toBeGreaterThan(2 * (460 + 300))
  })
})
