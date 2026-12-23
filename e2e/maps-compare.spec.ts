import { expect, test, type Locator, type Page } from '@playwright/test'
import { TABLE, cellsOf, nodeOf, openTableMap, stored, storedMap, tableBox, tableItem, tableNodes } from './fixtures/maps-table'
import { writeStores } from './fixtures/db'
import { newestUndoStep } from './fixtures/workspace'
import type { MapCompare, MapGridColumn, MapNode } from '../src/models/maps/map-doc'

/**
 * A comparison of a table's rows on the Maps canvas in a real browser:
 * made from a table's menu (every row), from rows picked in it (those rows)
 * or from New comparison's Rows of a table (the rows left ticked); its
 * options side by side with their values (dates included) and points, read
 * from the table as it is, so a rename or a typed cell there shows at once;
 * a value edited in place as its cell is in the table; a column's best
 * value starred, picked from its name or the menu; its picks (Table,
 * Rows, Columns) from its menu; a click on an option puts the caret in its
 * row; a reason button adds a row under the option's row in the table; with
 * no table, New table; a right-click on an option opens its item's menu.
 */

const COLUMNS: MapGridColumn[] = [
  { id: 'c1', name: 'Cost' },
  { id: 'c2', name: 'Stage', options: ['Asked', 'Booked'], colors: { kind: 'rules', rules: [{ test: 'is', value: 'Booked', color: '#4fb286' }] } },
]

/** Three stalls: two rows in the table, one in a box in it; a point under the first. */
const rows = (): MapNode[] => [
  tableItem('Cakes', TABLE, 0, { c1: '12', c2: 'Booked' }),
  tableItem('Shade', 'Cakes', 0),
  tableBox('Games', TABLE, 1),
  tableItem('Hoops', 'Games', 0, { c1: '4' }),
  tableItem('Pies', TABLE, 2, { c2: 'Asked' }),
]

/** The day `n` days from today, as stored. */
function dayIn(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const compareNode = (compare: MapCompare | null, extra: Partial<MapNode> = {}): MapNode =>
  ({ id: 'K', parentId: null, order: 9, role: 'comparison', text: 'Which stall', at: { x: 60, y: 420 }, reads: TABLE, ...(compare ? { compare } : {}), ...extra })

async function openCompare(page: Page, compare: MapCompare | null = null): Promise<void> {
  await openTableMap(page, [...tableNodes(COLUMNS, rows()), compareNode(compare)])
  await expect(compareEl(page)).toBeVisible()
}

const compareEl = (page: Page, id = 'K'): Locator => page.locator(`[data-map-comparison="${id}"]`)
/** The options as drawn, left to right. */
const options = (page: Page, id = 'K') => compareEl(page, id).locator('[data-compare-option]:not([data-compare-value])').evaluateAll((els) => els.map((el) => el.getAttribute('data-compare-option')))
/** Each option's value in column `columnId`, left to right. */
const values = (page: Page, columnId: string, id = 'K') => compareEl(page, id).locator(`[data-compare-value="${columnId}"]`).allTextContents()

test.describe('a comparison of a table’s rows', () => {
  test('draws the table’s rows side by side, with their values and points, and follows the table as it changes @smoke', async ({ page }) => {
    await openCompare(page)
    await expect.poll(() => options(page)).toEqual(['Cakes', 'Hoops', 'Pies'])
    await expect.poll(() => values(page, 'c1')).toEqual(['12', '4', '—'])
    await expect.poll(() => values(page, 'c2')).toEqual(['Booked', '—', 'Asked'])
    // A cell's color comes with it.
    await expect(compareEl(page).locator('[data-compare-value="c2"][data-compare-option="Cakes"]')).toHaveAttribute('style', /--cell-tint: #4fb286/)
    await expect(compareEl(page).locator('[data-compare-points="Cakes"] [data-compare-point="Shade"]')).toHaveText('Shade')

    // A rename and a typed cell in the table show at once: nothing is copied.
    await page.locator('tr[data-grid-row="Pies"] [data-map-words]').click()
    await page.keyboard.press('End')
    await page.keyboard.type(' and tarts')
    await page.keyboard.press('Escape')
    await expect(compareEl(page).locator('[data-compare-option="Pies"]').first()).toHaveText('Pies and tarts')
    await page.locator('tr[data-grid-row="Hoops"] > td[data-grid-cell="c:c1"]').click()
    await page.keyboard.type('6')
    await page.keyboard.press('Enter')
    await expect.poll(() => values(page, 'c1')).toEqual(['12', '6', '—'])
  })

  test('a click on an option puts the caret in its row; a reason button adds a row under it in the table', async ({ page }) => {
    await openCompare(page)
    await compareEl(page).locator('[data-compare-option="Hoops"]').first().click()
    await expect(page.locator('[data-canvas-field="Hoops"]')).toBeFocused()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    // A type that means For: its button under Pies adds a For row under Pies, the caret in it.
    await writeStores(page, { add: { mapKinds: [{ id: 3, name: 'For', icon: 'for', meaning: 'for', color: '#4fb286', sortOrder: 0 }] } })
    await page.reload()
    await expect(compareEl(page)).toBeVisible()
    await compareEl(page).hover()
    await compareEl(page).locator('[data-compare-points="Pies"]').getByRole('button', { name: 'Add For' }).click()
    await page.keyboard.type('Near the gate')
    await page.keyboard.press('Escape')
    const under = async () => (await storedMap(page)).nodes.filter((n) => n.parentId === 'Pies').map((n) => n.text)
    await stored(under).toEqual(['Near the gate'])
    await expect(compareEl(page).locator('[data-compare-points="Pies"] [data-compare-point]')).toHaveText(['Near the gate'])
  })

  test('New view › Comparison in a table’s menu compares every row; Compare rows for rows picked in it, those rows', async ({ page }) => {
    await openTableMap(page, tableNodes(COLUMNS, rows()))
    await page.locator(`[data-canvas-box="${TABLE}"] > header`).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'New view', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Create comparison' }).click()
    const made = async () => (await storedMap(page)).nodes.filter((n) => n.role === 'comparison')
    await stored(async () => (await made()).map((n) => [n.text, n.reads, n.compare])).toEqual([[`${TABLE} comparison`, TABLE, undefined]])
    const first = (await made())[0]?.id ?? ''
    await expect.poll(() => options(page, first)).toEqual(['Cakes', 'Hoops', 'Pies'])
    // Its name is selected, ready to type.
    await page.keyboard.type('Every stall')
    await page.keyboard.press('Escape')
    await stored(async () => (await nodeOf(page, first))?.text).toBe('Every stall')

    await page.keyboard.press('Escape')
    await page.locator('tr[data-grid-row="Cakes"] [data-map-words]').click()
    await page.locator('tr[data-grid-row="Pies"] [data-map-words]').click({ modifiers: ['Control'] })
    await page.locator('tr[data-grid-row="Pies"] [data-map-words]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Compare rows' }).click()
    await stored(async () => (await made()).length).toBe(2)
    const second = (await made()).find((n) => n.id !== first)
    expect(second?.compare).toEqual({ rows: ['Cakes', 'Pies'] })
    await expect.poll(() => options(page, second?.id ?? '')).toEqual(['Cakes', 'Pies'])
    // A row under a row is a point: picked with an option, there is no Compare rows.
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.locator('tr[data-grid-row="Cakes"] [data-map-words]').click()
    await page.locator('tr[data-grid-row="Shade"] [data-map-words]').click({ modifiers: ['Control'] })
    await page.locator('tr[data-grid-row="Shade"] [data-map-words]').click({ button: 'right' })
    await expect(page.getByRole('menu', { name: 'Items' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Compare rows' })).toHaveCount(0)
  })

  test('its picks from its menu: Rows and Columns are checks that keep the menu open; Table reads another; each a step', async ({ page }) => {
    await openCompare(page)
    await compareEl(page).getByRole('button', { name: 'Comparison menu' }).click()
    const menu = page.getByRole('menu', { name: 'Comparison menu' }).or(page.getByRole('menu').first())
    await expect(menu.getByRole('menuitem', { name: /^Rows/ })).toContainText('All')
    await menu.getByRole('menuitem', { name: /^Rows/ }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Hoops' }).click()
    // Still open: the next row can be taken off too.
    await expect(page.getByRole('menuitemcheckbox', { name: 'Hoops' })).toHaveAttribute('aria-checked', 'false')
    await stored(async () => (await nodeOf(page, 'K'))?.compare).toEqual({ rows: ['Cakes', 'Pies'] })
    expect(await newestUndoStep(page)).toBe('Changed the rows of “Which stall”')
    await expect.poll(() => options(page)).toEqual(['Cakes', 'Pies'])
    await page.getByRole('menuitemcheckbox', { name: 'All rows' }).click()
    await stored(async () => (await nodeOf(page, 'K'))?.compare).toBeUndefined()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    await compareEl(page).getByRole('button', { name: 'Comparison menu' }).click()
    await page.getByRole('menuitem', { name: /^Columns/ }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Cost' }).click()
    await stored(async () => (await nodeOf(page, 'K'))?.compare).toEqual({ omit: ['c1'] })
    await expect(compareEl(page).locator('[data-compare-value="c1"]')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    await page.keyboard.press('ControlOrMeta+z')
    await stored(async () => (await nodeOf(page, 'K'))?.compare).toBeUndefined()
  })

  test('the table’s Start and End are lines too, a task’s its task’s dates; Columns › leaves one out, and so does the table', async ({ page }) => {
    await openTableMap(page, (taskId) => [
      ...tableNodes(COLUMNS, [
        tableItem('Cakes', TABLE, 0, { c1: '12' }, { start: '2027-03-04', end: '2027-03-09' }),
        tableItem('Order cups', TABLE, 1, undefined, { taskId: taskId('Order cups') }),
      ]),
      compareNode(null),
    ], [{ title: 'Order cups' }])
    const lines = () => compareEl(page).locator('[data-compare-column]').allTextContents()
    await expect.poll(lines).toEqual(['Start', 'End', 'Cost', 'Stage'])
    // Each says what its cell says in the table.
    const cellSays = (key: string) => page.locator(`tr[data-grid-row="Cakes"] > td[data-grid-cell="${key}"]`).innerText()
    await expect.poll(() => values(page, 'start')).toEqual([(await cellSays('start')).trim(), '—'])
    await expect.poll(() => values(page, 'end')).toEqual([(await cellSays('end')).trim(), '—'])
    expect((await values(page, 'end'))[0]).toContain('9')

    await compareEl(page).getByRole('button', { name: 'Comparison menu' }).click()
    await page.getByRole('menuitem', { name: /^Columns/ }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Start' }).click()
    await stored(async () => (await nodeOf(page, 'K'))?.compare).toEqual({ omitDates: ['start'] })
    await expect.poll(lines).toEqual(['End', 'Cost', 'Stage'])
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    // End left out of the table is left out here.
    await page.locator('th[data-grid-head="end"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Hide column' }).click()
    await expect.poll(lines).toEqual(['Cost', 'Stage'])
  })

  test('a value is edited in place as its cell is: typing, Enter, Tab, the arrows, Esc and Delete; the table’s cell is written, one step', async ({ page }) => {
    await openCompare(page)
    const value = (row: string, column: string) => compareEl(page).locator(`[data-compare-option="${row}"][data-compare-value="${column}"]`)
    // A click selects it: the caret stays out of the table, and nothing is written.
    await value('Cakes', 'c1').click()
    await expect(value('Cakes', 'c1')).toBeFocused()
    await expect(page.locator('[data-canvas-field]')).toHaveCount(0)
    // Typing replaces it; Tab writes it and goes to the next option.
    await page.keyboard.type('15')
    await page.keyboard.press('Tab')
    await expect(value('Hoops', 'c1')).toBeFocused()
    await stored(() => cellsOf(page, 'Cakes')).toEqual({ c1: '15', c2: 'Booked' })
    expect(await newestUndoStep(page)).toBe('Edited a cell of “Cakes”')
    await expect(page.locator('tr[data-grid-row="Cakes"] > td[data-grid-cell="c:c1"]')).toHaveText('15')
    // F2 edits what is there; Esc drops what was typed and keeps the value selected.
    await page.keyboard.press('F2')
    await expect(value('Hoops', 'c1').getByRole('textbox')).toHaveValue('4')
    await page.keyboard.type('00')
    await page.keyboard.press('Escape')
    await expect(value('Hoops', 'c1')).toBeFocused()
    await expect(value('Hoops', 'c1')).toHaveText('4')
    // A double-click edits; Enter writes it and goes down a line, here to a column with options, whose list Enter opens.
    await value('Pies', 'c1').dblclick()
    await page.keyboard.type('=2 * 4')
    await page.keyboard.press('Enter')
    await expect(value('Pies', 'c1')).toHaveText('8')
    await expect(value('Pies', 'c2')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('menuitemradio', { name: 'Asked' })).toHaveAttribute('aria-checked', 'true')
    await page.getByRole('menuitemradio', { name: 'Booked' }).click()
    await stored(() => cellsOf(page, 'Pies')).toEqual({ c1: '=2 * 4', c2: 'Booked' })
    await expect(value('Pies', 'c2')).toBeFocused()
    // The arrows go to the first option's; Delete clears it, and only it: the comparison stays.
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await expect(value('Cakes', 'c2')).toBeFocused()
    await page.keyboard.press('Delete')
    await stored(() => cellsOf(page, 'Cakes')).toEqual({ c1: '15' })
    await expect(compareEl(page)).toBeVisible()
    // One undo a value, back to the start.
    await page.keyboard.press('ControlOrMeta+z')
    await stored(() => cellsOf(page, 'Cakes')).toEqual({ c1: '15', c2: 'Booked' })
    await page.keyboard.press('ControlOrMeta+z')
    await stored(() => cellsOf(page, 'Pies')).toEqual({ c1: '=2 * 4', c2: 'Asked' })
    await page.keyboard.press('ControlOrMeta+z')
    await stored(() => cellsOf(page, 'Pies')).toEqual({ c2: 'Asked' })
    await page.keyboard.press('ControlOrMeta+z')
    await stored(() => cellsOf(page, 'Cakes')).toEqual({ c1: '12', c2: 'Booked' })
  })

  test('a date is typed or picked in place; one that does not read stays open with why; a task’s dates are read-only', async ({ page }) => {
    await openTableMap(page, (taskId) => [
      ...tableNodes(COLUMNS, [
        tableItem('Cakes', TABLE, 0, undefined, { start: dayIn(3) }),
        tableItem('Order cups', TABLE, 1, undefined, { taskId: taskId('Order cups') }),
      ]),
      compareNode(null),
    ], [{ title: 'Order cups' }])
    const value = (row: string, column: string) => compareEl(page).locator(`[data-compare-option="${row}"][data-compare-value="${column}"]`)
    await value('Cakes', 'end').click()
    await page.keyboard.type('nonsense')
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-compare-assist]')).toContainText('Not a date.')
    await expect(value('Cakes', 'end').getByRole('textbox')).toBeFocused()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type('2w')
    await page.keyboard.press('Enter')
    await stored(async () => { const n = await nodeOf(page, 'Cakes'); return [n?.start, n?.end] }).toEqual([dayIn(3), dayIn(14)])
    // Its calendar opens the field with the browser's picker; a day picked there is written.
    await value('Cakes', 'end').hover()
    await value('Cakes', 'end').getByRole('button', { name: 'Pick End of Cakes' }).click()
    await value('Cakes', 'end').locator('input[type="date"]').fill(dayIn(20), { force: true })
    await stored(async () => (await nodeOf(page, 'Cakes'))?.end).toBe(dayIn(20))
    // The task's: no calendar, and typing opens nothing.
    await value('Order cups', 'end').click()
    await page.keyboard.type('3')
    await expect(value('Order cups', 'end').getByRole('textbox')).toHaveCount(0)
    await value('Order cups', 'end').hover()
    await expect(value('Order cups', 'end').getByRole('button')).toHaveCount(0)
  })

  test('a column’s name picks its best value: the highest or the lowest is starred in its line, and follows what is typed; Best value › has every column', async ({ page }) => {
    await openTableMap(page, [
      ...tableNodes(COLUMNS, [
        tableItem('Cakes', TABLE, 0, { c1: '12', c2: 'Booked' }, { start: dayIn(3) }),
        tableItem('Hoops', TABLE, 1, { c1: '4' }, { start: dayIn(30) }),
        tableItem('Pies', TABLE, 2, { c1: '30' }),
      ]),
      compareNode(null),
    ])
    const best = () => compareEl(page).locator('[data-compare-best]').evaluateAll((els) => els.map((el) => `${el.getAttribute('data-compare-option')} ${el.getAttribute('data-compare-value')}`))
    const line = (column: string) => compareEl(page).locator(`[data-compare-column="${column}"]`)
    expect(await best()).toEqual([])
    await line('c1').getByRole('button', { name: 'Cost: mark the best value' }).click()
    await expect(page.getByRole('menuitemradio')).toHaveText(['None', 'Highest', 'Lowest'])
    await page.getByRole('menuitemradio', { name: 'Lowest' }).click()
    await expect.poll(best).toEqual(['Hoops c1'])
    await stored(async () => (await nodeOf(page, 'K'))?.compare).toEqual({ best: { c1: 'low' } })
    expect(await newestUndoStep(page)).toBe('Changed the best values of “Which stall”')
    await expect(line('c1')).toHaveText('Costlowest')
    // The name has room beside it.
    expect(await line('c1').getByText('Cost', { exact: true }).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    await expect(compareEl(page).getByRole('img', { name: 'The lowest Cost' })).toHaveCount(1)
    // Words have no best: their column's name is only a name.
    await expect(line('c2').getByRole('button')).toHaveCount(0)
    // It follows the table: a tie marks both.
    await compareEl(page).locator('[data-compare-option="Pies"][data-compare-value="c1"]').click()
    await page.keyboard.type('4')
    await page.keyboard.press('Enter')
    await expect.poll(best).toEqual(['Hoops c1', 'Pies c1'])

    // The menu lists every column that can mark one, a date by its day; the bar has the same.
    await compareEl(page).getByRole('button', { name: 'Comparison menu' }).click()
    await expect(page.getByRole('menuitem', { name: /^Best value/ })).toContainText('Lowest · Cost')
    await page.getByRole('menuitem', { name: /^Best value/ }).click()
    await page.getByRole('menuitem', { name: /^Start/ }).click()
    await page.getByRole('menuitemradio', { name: 'Earliest' }).click()
    await expect.poll(best).toEqual(['Cakes start', 'Hoops c1', 'Pies c1'])
    await stored(async () => (await nodeOf(page, 'K'))?.compare).toEqual({ best: { c1: 'low' }, bestDates: { start: 'low' } })
    await line('c1').getByRole('button', { name: 'Cost: best is lowest' }).click()
    await page.getByRole('menuitemradio', { name: 'None' }).click()
    await expect.poll(best).toEqual(['Cakes start'])
  })

  for (const older of [false, true]) {
    test(`${older ? 'an older side-by-side box is turned into' : 'Show as › Comparison on a box makes'} a table with a comparison that reads it, one undo step`, async ({ page }) => {
      const box: MapNode = { id: 'Where', parentId: null, order: 0, role: 'part', text: 'Where', at: { x: 60, y: 80 }, ...(older ? { form: 'comparison' as const } : {}) }
      const option = (id: string, order: number): MapNode => ({ id, parentId: 'Where', order, role: older ? 'part' : 'item', text: id })
      await openTableMap(page, [box, option('Garden', 0), option('Hall', 1), { id: 'Shade', parentId: 'Garden', order: 0, role: 'item', text: 'Shade' }])
      await page.locator('[data-canvas-box="Where"] > header').first().click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Show as' }).click()
      await page.getByRole(older ? 'menuitem' : 'menuitemradio', { name: older ? 'Comparison beside it' : 'Comparison' }).click()
      const made = async () => (await storedMap(page)).nodes.find((n) => n.role === 'comparison')
      await stored(async () => (await made())?.reads).toBe('Where')
      const id = (await made())?.id ?? ''
      await expect.poll(() => options(page, id)).toEqual(['Garden', 'Hall'])
      await expect(compareEl(page, id).locator('[data-compare-points="Garden"]')).toContainText('Shade')
      await expect(page.locator('tr[data-grid-row="Garden"]')).toBeVisible()
      // Its name is selected, ready to type; then one undo each for the name and the making.
      await page.keyboard.type('Best place')
      await page.keyboard.press('Escape')
      await stored(async () => (await made())?.text).toBe('Best place')
      await page.keyboard.press('Escape')
      await page.keyboard.press('Control+z')
      await page.keyboard.press('Control+z')
      await stored(async () => [await made(), (await nodeOf(page, 'Where'))?.form, (await nodeOf(page, 'Hall'))?.role]).toEqual([undefined, older ? 'comparison' : undefined, older ? 'part' : 'item'])
    })
  }

  test('New comparison… with typed options makes a table of them and a comparison that reads it', async ({ page }) => {
    await openTableMap(page, [])
    await page.locator('[data-map-canvas]').click({ button: 'right', position: { x: 300, y: 120 } })
    await page.getByRole('menuitem', { name: 'New comparison…' }).click()
    const dialog = page.getByRole('dialog', { name: 'New comparison' })
    await dialog.getByLabel('Question').fill('Where to plant?')
    await dialog.getByLabel('Options').fill('Garden\nHall\nRoof')
    await dialog.getByRole('button', { name: 'Compare' }).click()
    const nodes = async () => (await storedMap(page)).nodes
    await stored(async () => (await nodes()).map((n) => [n.text, n.role, n.form])).toEqual([
      ['Where to plant?', 'part', 'grid'], ['Garden', 'item', undefined], ['Hall', 'item', undefined], ['Roof', 'item', undefined], ['Where to plant? comparison', 'comparison', undefined],
    ])
    await expect(page.locator('[data-compare-option]:not([data-compare-value])')).toHaveCount(3)
    await expect(page.locator('tr[data-grid-row]')).toHaveCount(3)
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodes()).length).toBe(0)
  })

  test('New comparison… on a map with a table: Rows of a table compares the rows left ticked, named by the question', async ({ page }) => {
    await openTableMap(page, tableNodes(COLUMNS, rows()))
    await page.locator('[data-map-canvas]').click({ button: 'right', position: { x: 900, y: 500 } })
    await page.getByRole('menuitem', { name: 'New comparison…' }).click()
    const dialog = page.getByRole('dialog', { name: 'New comparison' })
    await dialog.getByRole('textbox', { name: 'Question' }).fill('Which stall first')
    await dialog.getByRole('tab', { name: 'Rows of a table' }).click()
    // One table: its rows, every one ticked; a row under a row is a point, not listed.
    const ticks = dialog.locator('[data-compare-rows]').getByRole('checkbox')
    await expect(dialog.locator('[data-compare-rows] label')).toHaveText(['Cakes', 'Hoops', 'Pies'])
    await expect(dialog.locator('[data-compare-tables]')).toHaveCount(0)
    await ticks.nth(1).uncheck()
    await dialog.getByRole('button', { name: 'Compare' }).click()
    await expect(dialog).toBeHidden()
    const made = async () => (await storedMap(page)).nodes.filter((n) => n.role === 'comparison')
    await stored(async () => (await made()).map((n) => [n.text, n.reads, n.compare])).toEqual([['Which stall first', TABLE, { rows: ['Cakes', 'Pies'] }]])
    await expect.poll(async () => options(page, (await made())[0]?.id ?? '')).toEqual(['Cakes', 'Pies'])
    // Where it was asked for, not beside the table.
    const at = (await made())[0]?.at
    expect(at?.x).toBeGreaterThan(700)

    // Every row ticked compares every row, those added later too.
    await page.keyboard.press('Escape')
    await page.locator('[data-map-canvas]').click({ button: 'right', position: { x: 900, y: 150 } })
    await page.getByRole('menuitem', { name: 'New comparison…' }).click()
    await dialog.getByRole('textbox', { name: 'Question' }).fill('Every stall')
    await dialog.getByRole('tab', { name: 'Rows of a table' }).click()
    await dialog.getByRole('button', { name: 'Compare' }).click()
    await stored(async () => (await made()).find((n) => n.text === 'Every stall')?.compare).toBeUndefined()
    await stored(async () => (await made()).length).toBe(2)
  })

  test('with no table it offers one; a right-click on an option opens its item’s menu', async ({ page }) => {
    await openTableMap(page, [compareNode(null, { reads: undefined })])
    await expect(compareEl(page).locator('[data-compare-empty="table"]')).toContainText('No table on this map')
    await compareEl(page).getByRole('button', { name: 'New table' }).click()
    await stored(async () => (await nodeOf(page, 'K'))?.reads).toBeTruthy()
    // A new table's three blank rows are its options.
    await expect.poll(() => options(page)).toHaveLength(3)
    await page.keyboard.press('Escape')
    const [firstOption] = await options(page)
    await compareEl(page).locator(`[data-compare-option="${firstOption}"]`).first().click({ button: 'right' })
    await expect(page.getByRole('menu', { name: 'Item' }).or(page.getByRole('menu').first())).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /^Dates/ })).toBeVisible()
  })
})
