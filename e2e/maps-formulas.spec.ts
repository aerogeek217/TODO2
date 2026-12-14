import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { newestUndoStep, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapGridColumn, MapNode } from '../src/models/maps/map-doc'

/**
 * Formulas in a box shown as a table, in a real browser: a formula typed in
 * a cell; a column's formula set, changed, refused and taken off through
 * Formula… in its menu, with the fx mark; a heading row's cells and its sum
 * of the rows under it; a value typed over a result and cleared again; the
 * quiet mark of a formula that cannot be worked out, its reason in the
 * tooltip.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

const item = (id: string, parentId: string, order: number, cells?: Record<string, string>): MapNode => ({ id, parentId, order, role: 'item', text: id, ...(cells ? { cells } : {}) })

const COLUMNS: MapGridColumn[] = [{ id: 'c1', name: 'Hours' }, { id: 'c2', name: 'Rate' }, { id: 'c3', name: 'Cost' }]

/** A stall's jobs: a table with two boxes inside it and one row outside them. */
function sample(columns: MapGridColumn[] = COLUMNS): MapNode[] {
  return [
    { id: 'Stall', parentId: null, order: 0, role: 'part', text: 'Stall', at: { x: 60, y: 40 }, form: 'grid', columns },
    { id: 'Setup', parentId: 'Stall', order: 0, role: 'part', text: 'Setup' },
    item('Frame', 'Setup', 0, { c1: '3', c2: '20' }),
    item('Signs', 'Setup', 1, { c1: '1.5', c2: '30' }),
    { id: 'Running', parentId: 'Stall', order: 1, role: 'part', text: 'Running' },
    item('Till', 'Running', 0, { c1: '8', c2: '0' }),
    item('Stock', 'Running', 1, { c1: '2', c2: 'by the box' }),
    item('Sweep', 'Stall', 2, { c1: '1' }),
  ]
}

async function openMap(page: Page, columns?: MapGridColumn[]): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await seedTaskList(page, { tasks: [] })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Fair', sortOrder: 0, view: 'canvas', nodes: sample(columns), links: [], createdAt: AT, modifiedAt: AT }] },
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
const cellsOf = async (page: Page, id: string) => (await nodeOf(page, id))?.cells ?? {}
const formulaOf = async (page: Page, columnId: string) => (await nodeOf(page, 'Stall'))?.columns?.find((c) => c.id === columnId)?.formula ?? null

const grid = (page: Page) => page.locator('[data-grid="Stall"]')
/** Where `inner` sits against `outer`: its left edge against the other's, its top against the other's bottom, in px. */
async function under(page: Page, outer: string, inner: string): Promise<[number, number] | null> {
  const [a, b] = await Promise.all([page.locator(outer).boundingBox(), page.locator(inner).boundingBox()])
  return a && b ? [Math.round(b.x - a.x) + 0, Math.round(b.y - (a.y + a.height)) + 0] : null
}
const cell = (page: Page, row: string, columnId: string) => page.locator(`tr[data-grid-row="${row}"] > td[data-grid-cell="c:${columnId}"]`)
const head = (page: Page, columnId: string) => grid(page).locator(`th[data-grid-column="${columnId}"]`)
const align = (page: Page, row: string, columnId: string) => cell(page, row, columnId).evaluate((el) => getComputedStyle(el).textAlign)
const formulaField = (page: Page) => page.getByRole('dialog', { name: /^Formula of column/ }).getByRole('textbox', { name: 'Formula' })

async function openFormula(page: Page, column: string): Promise<void> {
  await grid(page).getByRole('button', { name: `Column ${column}`, exact: true }).click()
  await page.getByRole('menuitem', { name: 'Formula…' }).click()
  await expect(formulaField(page)).toBeFocused()
}

const COST: MapGridColumn[] = [{ id: 'c1', name: 'Hours' }, { id: 'c2', name: 'Rate' }, { id: 'c3', name: 'Cost', formula: '=Hours * Rate' }]

test.describe('a formula in a cell', () => {
  test('text from = is worked out; numbers, typed or worked out, line up on the right', async ({ page }) => {
    await openMap(page)
    await cell(page, 'Frame', 'c3').click()
    await page.keyboard.type('=Hours * Rate + 0.5')
    await page.keyboard.press('Enter')
    await stored(() => cellsOf(page, 'Frame')).toEqual({ c1: '3', c2: '20', c3: '=Hours * Rate + 0.5' })
    await expect(cell(page, 'Frame', 'c3')).toHaveText('60.5')
    expect(await newestUndoStep(page)).toBe('Edited a cell of “Frame”')
    // The column's other cells stay blank: the formula is that cell's alone.
    await expect(cell(page, 'Signs', 'c3')).toHaveText('')

    expect(await align(page, 'Frame', 'c3')).toBe('right')
    expect(await align(page, 'Frame', 'c1')).toBe('right')
    expect(await align(page, 'Stock', 'c2')).not.toBe('right')

    // It follows the cells it names, and opens with its own text.
    await cell(page, 'Frame', 'c1').click()
    await page.keyboard.type('4')
    await page.keyboard.press('Enter')
    await expect(cell(page, 'Frame', 'c3')).toHaveText('80.5')
    await cell(page, 'Frame', 'c3').click()
    await page.keyboard.press('F2')
    await expect(cell(page, 'Frame', 'c3').locator('input')).toHaveValue('=Hours * Rate + 0.5')
    await page.keyboard.press('Escape')
    await expect(cell(page, 'Frame', 'c3')).toBeFocused()
  })
})

test.describe('a column’s formula', () => {
  test('Formula… sets it for every row, with an fx after the name; one step', async ({ page }) => {
    await openMap(page)
    await expect(grid(page).locator('[data-grid-fx]')).toHaveCount(0)
    await openFormula(page, 'Cost')
    await expect(formulaField(page)).toHaveValue('=')
    await page.keyboard.type('hours * Rate')
    await page.keyboard.press('Enter')
    await stored(() => formulaOf(page, 'c3')).toBe('=hours * Rate')
    expect(await newestUndoStep(page)).toBe('Set the formula of column “Cost”')
    await expect(formulaField(page)).toHaveCount(0)
    await expect(head(page, 'c3').locator('[data-grid-fx]')).toBeVisible()
    await expect(cell(page, 'Frame', 'c3')).toHaveText('60')
    await expect(cell(page, 'Signs', 'c3')).toHaveText('45')
    await expect(cell(page, 'Till', 'c3')).toHaveText('0')
    // A cell that is no number, or blank, makes the result nothing.
    await expect(cell(page, 'Stock', 'c3')).toHaveText('')
    await expect(cell(page, 'Sweep', 'c3')).toHaveText('')
    await expect(grid(page).locator('[data-grid-fault]')).toHaveCount(0)
    // Nothing was written into the rows.
    expect(await cellsOf(page, 'Frame')).toEqual({ c1: '3', c2: '20' })

    // A row added later has it too.
    await page.locator('[data-canvas-item="Sweep"] [data-map-words]').click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Pack')
    await page.keyboard.press('Tab')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.type('2')
    await page.keyboard.press('Tab')
    await page.keyboard.type('12')
    await page.keyboard.press('Tab')
    const pack = (await storedMap(page)).nodes.find((n) => n.text === 'Pack')?.id ?? ''
    await expect(cell(page, pack, 'c3')).toHaveText('24')

    await page.locator('[data-map-canvas]').click({ position: { x: 1200, y: 900 } })
    await page.keyboard.press('Control+z')
  })

  test('one that does not read keeps the popover open with the reason; Esc drops it; blank takes it off', async ({ page }) => {
    await openMap(page, COST)
    await openFormula(page, 'Cost')
    await expect(formulaField(page)).toHaveValue('=Hours * Rate')
    await page.keyboard.type(' *')
    await page.keyboard.press('Enter')
    await expect(formulaField(page)).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByRole('alert')).toHaveText('Ends too soon')
    // Typing on clears the mark; a name that is no column is refused the same way, and so is the column's own.
    await page.keyboard.type(' Days')
    await expect(formulaField(page)).not.toHaveAttribute('aria-invalid', 'true')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('alert')).toHaveText('No column named “Days”')
    await formulaField(page).fill('=Cost + 1')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('alert')).toHaveText('Refers to itself')
    // Tab stays in the popover: its one field keeps the focus, nothing behind it takes it.
    await page.keyboard.press('Tab')
    await expect(formulaField(page)).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(formulaField(page)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(formulaField(page)).toHaveCount(0)
    expect(await formulaOf(page, 'c3')).toBe('=Hours * Rate')

    // A click elsewhere keeps one that reads.
    await openFormula(page, 'Cost')
    await formulaField(page).fill('=Hours * Rate * 2')
    await page.locator('[data-map-canvas]').click({ position: { x: 1200, y: 900 } })
    await expect(formulaField(page)).toHaveCount(0)
    await stored(() => formulaOf(page, 'c3')).toBe('=Hours * Rate * 2')
    await expect(cell(page, 'Frame', 'c3')).toHaveText('120')

    // Blank takes it off: the column is a plain one again.
    await openFormula(page, 'Cost')
    await formulaField(page).fill('')
    await page.keyboard.press('Enter')
    await stored(() => formulaOf(page, 'c3')).toBeNull()
    expect(await newestUndoStep(page)).toBe('Removed the formula of column “Cost”')
    await expect(head(page, 'c3').locator('[data-grid-fx]')).toHaveCount(0)
    await expect(cell(page, 'Frame', 'c3')).toHaveText('')
    await page.keyboard.press('Control+z')
    await stored(() => formulaOf(page, 'c3')).toBe('=Hours * Rate * 2')
  })

  test('renaming a column it names keeps it reading', async ({ page }) => {
    await openMap(page, COST)
    await grid(page).getByRole('button', { name: 'Column Rate', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Rename' }).click()
    await page.keyboard.type('Per hour (net)')
    await page.keyboard.press('Enter')
    await stored(() => formulaOf(page, 'c3')).toBe('=Hours * [Per hour (net)]')
    await expect(cell(page, 'Frame', 'c3')).toHaveText('60')
  })
})

test.describe('a heading row', () => {
  test('has cells under the added columns, reached by the keys; =sum(…) adds up the rows under its box', async ({ page }) => {
    await openMap(page, COST)
    // No cells under Start and End.
    await expect(page.locator('tr[data-grid-row="Setup"] > td[data-grid-cell]')).toHaveCount(3)
    await cell(page, 'Setup', 'c1').click()
    await expect(cell(page, 'Setup', 'c1')).toBeFocused()
    await page.keyboard.type('=sum(Hours)')
    await page.keyboard.press('Tab')
    await stored(() => cellsOf(page, 'Setup')).toEqual({ c1: '=sum(Hours)' })
    await expect(cell(page, 'Setup', 'c1')).toHaveText('4.5')
    expect(await newestUndoStep(page)).toBe('Edited a cell of “Setup”')
    // Tab moved right; the last column's sum is over worked-out cells.
    await expect(cell(page, 'Setup', 'c2')).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.type('=sum(Cost)')
    await page.keyboard.press('Enter')
    await expect(cell(page, 'Setup', 'c3')).toHaveText('105')
    // Enter moved down, to the first row under it.
    await expect(cell(page, 'Frame', 'c3')).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(cell(page, 'Setup', 'c3')).toBeFocused()

    // The other box's sum is its own rows'; in an item's row a sum is over every row of the table.
    await cell(page, 'Running', 'c1').click()
    await page.keyboard.type('=sum(Hours)')
    await page.keyboard.press('Enter')
    // Worked-out numbers are written with the same decimals down a column: Setup's 4.5 gives this one its .0.
    await expect(cell(page, 'Running', 'c1')).toHaveText('10.0')
    await cell(page, 'Sweep', 'c2').click()
    await page.keyboard.type('=sum(Hours)')
    await page.keyboard.press('Enter')
    await expect(cell(page, 'Sweep', 'c2')).toHaveText('15.5')

    // From a heading row's words Tab goes to its first cell; ← from there goes back to its words; a date column is passed over going up.
    await page.locator('[data-grid-heading="Running"] [data-map-words]').click()
    await page.keyboard.press('Tab')
    await expect(cell(page, 'Running', 'c1')).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(page.locator('textarea[data-canvas-field="Running"]')).toBeFocused()
    await page.locator('tr[data-grid-row="Till"] > td[data-grid-cell="start"]').click()
    await page.keyboard.press('ArrowUp')
    await expect(page.locator('tr[data-grid-row="Signs"] > td[data-grid-cell="start"]')).toBeFocused()

    // Delete clears a heading row's cell.
    await cell(page, 'Running', 'c1').click()
    await page.keyboard.press('Delete')
    await stored(() => cellsOf(page, 'Running')).toEqual({})
    await expect(cell(page, 'Running', 'c1')).toHaveText('')
  })
})

test.describe('a value over a result', () => {
  test('typing over a result stores a value for that row; clearing brings the column’s formula back', async ({ page }) => {
    await openMap(page, COST)
    await expect(cell(page, 'Frame', 'c3')).toHaveText('60')
    // A cell showing its column's result opens empty, as a blank cell; left so, nothing is written.
    await cell(page, 'Frame', 'c3').click()
    await page.keyboard.press('F2')
    await expect(cell(page, 'Frame', 'c3').locator('input')).toHaveValue('')
    await page.keyboard.press('Enter')
    await expect(cell(page, 'Frame', 'c3')).toHaveText('60')
    expect(await cellsOf(page, 'Frame')).toEqual({ c1: '3', c2: '20' })
    await cell(page, 'Frame', 'c3').dblclick()
    await expect(cell(page, 'Frame', 'c3').locator('input')).toHaveValue('')
    await page.keyboard.press('Escape')

    await page.keyboard.type('75')
    await page.keyboard.press('Enter')
    await stored(() => cellsOf(page, 'Frame')).toEqual({ c1: '3', c2: '20', c3: '75' })
    await expect(cell(page, 'Frame', 'c3')).toHaveText('75')
    // The other rows keep the formula.
    await expect(cell(page, 'Signs', 'c3')).toHaveText('45')

    await cell(page, 'Frame', 'c3').click()
    await page.keyboard.press('Delete')
    await stored(() => cellsOf(page, 'Frame')).toEqual({ c1: '3', c2: '20' })
    await expect(cell(page, 'Frame', 'c3')).toHaveText('60')
  })
})

test.describe('a formula that cannot be worked out', () => {
  test('leaves a quiet mark in the cell, its reason in the tooltip', async ({ page }) => {
    await openMap(page, [{ id: 'c1', name: 'Hours' }, { id: 'c2', name: 'Rate' }, { id: 'c3', name: 'Share', formula: '=Hours / Rate' }])
    // Rate is 0 in one row; text or blank in others (nothing, not a fault).
    await expect(grid(page).locator('[data-grid-fault]')).toHaveCount(1)
    const fault = cell(page, 'Till', 'c3')
    await expect(fault).toHaveAttribute('data-grid-fault', '')
    await expect(fault.getByRole('img', { name: 'Formula error: Divides by zero' })).toBeVisible()
    await fault.hover()
    await expect(page.getByRole('tooltip')).toHaveText('Divides by zero')
    await page.mouse.move(1200, 900)

    // A name that is no column, typed in a cell.
    await cell(page, 'Sweep', 'c2').click()
    await page.keyboard.type('=Days * 2')
    await page.keyboard.press('Enter')
    await expect(cell(page, 'Sweep', 'c2').getByRole('img', { name: 'Formula error: No column named “Days”' })).toBeVisible()
    // It still opens with what was typed, to be put right.
    await cell(page, 'Sweep', 'c2').click()
    await page.keyboard.press('F2')
    await expect(cell(page, 'Sweep', 'c2').locator('input')).toHaveValue('=Days * 2')
    await page.keyboard.press('Escape')

    // Removing a column a formula names warns with the affected formulas first: Cancel keeps it, Remove deletes it.
    await grid(page).getByRole('button', { name: 'Column Rate', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Remove' }).click()
    const confirm = page.getByRole('dialog', { name: 'Remove column “Rate”?' })
    await expect(confirm).toBeVisible()
    await expect(confirm.locator('[data-remove-column-refs]')).toContainText('Share')
    await expect(confirm.locator('[data-remove-column-refs]')).toContainText('=Hours / Rate')
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(confirm).toHaveCount(0)
    await expect(head(page, 'c2')).toBeVisible()

    await grid(page).getByRole('button', { name: 'Column Rate', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Remove' }).click()
    await page.getByRole('dialog', { name: 'Remove column “Rate”?' }).getByRole('button', { name: 'Remove' }).click()
    await expect(cell(page, 'Frame', 'c3').getByRole('img', { name: 'Formula error: No column named “Rate”' })).toBeVisible()
  })
})

test.describe('formula assist, header insertion, overrides and parsed reference warnings', () => {
  test('autocomplete, header-click escaped insertion and live preview work without writing until committed', async ({ page }) => {
    const cols: MapGridColumn[] = [
      { id: 'c1', name: 'Hours' },
      { id: 'c2', name: 'Per hour (net)' },
      { id: 'c3', name: 'Cost' },
    ]
    await openMap(page, cols)

    // Column formula editor: autocomplete + header click + labeled live preview without mutating doc.
    await openFormula(page, 'Cost')
    await page.keyboard.type('ho')
    await expect(page.locator('[data-formula-suggestions]')).toBeVisible()
    await expect(page.locator('[data-formula-suggestion="c1"]')).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(formulaField(page)).toHaveValue('=Hours')
    await page.keyboard.type(' * ')
    await head(page, 'c2').click()
    await expect(formulaField(page)).toBeFocused()
    await expect(formulaField(page)).toHaveValue('=Hours * [Per hour (net)]')
    await expect(page.locator('[data-formula-preview]')).toContainText('Frame:')
    await expect(page.locator('[data-formula-preview]')).toContainText('60')
    // Preview did not write to the document yet.
    expect(await formulaOf(page, 'c3')).toBeNull()
    await page.keyboard.press('Enter')
    await stored(() => formulaOf(page, 'c3')).toBe('=Hours * [Per hour (net)]')
    await expect(cell(page, 'Frame', 'c3')).toHaveText('60')

    // Cell formula editor: function autocomplete, header click insertion and live preview.
    await cell(page, 'Setup', 'c3').click()
    await page.keyboard.type('=su')
    await expect(page.locator('[data-grid-cell-assist] [data-formula-suggestion="sum"]')).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(cell(page, 'Setup', 'c3').locator('input')).toHaveValue('=sum(')
    await head(page, 'c3').click()
    await page.keyboard.type(')')
    await expect(page.locator('[data-grid-cell-assist] [data-formula-preview]')).toContainText('105')
    // Not written yet until Enter.
    expect(await cellsOf(page, 'Setup')).toEqual({})
    await page.keyboard.press('Enter')
    await stored(() => cellsOf(page, 'Setup')).toEqual({ c3: '=sum(Cost)' })
    await expect(cell(page, 'Setup', 'c3')).toHaveText('105')
  })

  test('a column name of two words is one name: whole, Enter keeps it and Tab moves on; part typed, Enter completes it once', async ({ page }) => {
    const cols: MapGridColumn[] = [
      { id: 'c1', name: 'Hours' },
      { id: 'c2', name: 'Unit cost' },
      { id: 'c3', name: 'Cost' },
      { id: 'c4', name: 'Net' },
    ]
    await openMap(page, cols)
    const assist = page.locator('[data-grid-cell-assist] [data-formula-suggestions]')

    // In a cell, the whole name typed: Enter keeps the formula as typed.
    await cell(page, 'Frame', 'c3').click()
    await page.keyboard.type('=Hours * Unit cost')
    await expect(assist).toHaveCount(0)
    await page.keyboard.press('Enter')
    await stored(() => cellsOf(page, 'Frame')).toEqual({ c1: '3', c2: '20', c3: '=Hours * Unit cost' })
    await expect(cell(page, 'Frame', 'c3')).toHaveText('60')

    // Tab keeps it too and moves on to the next cell.
    await cell(page, 'Signs', 'c3').click()
    await page.keyboard.type('=Unit cost')
    await page.keyboard.press('Tab')
    await stored(() => cellsOf(page, 'Signs')).toEqual({ c1: '1.5', c2: '30', c3: '=Unit cost' })
    await expect(cell(page, 'Signs', 'c4')).toBeFocused()

    // Part of the name: Enter completes it, replacing every word typed of it, and the next Enter keeps it.
    await cell(page, 'Till', 'c3').click()
    await page.keyboard.type('=Unit co')
    await expect(assist.locator('[data-formula-suggestion="c2"]')).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(cell(page, 'Till', 'c3').locator('input')).toHaveValue('=Unit cost')
    await page.keyboard.press('Enter')
    await stored(() => cellsOf(page, 'Till')).toEqual({ c1: '8', c2: '0', c3: '=Unit cost' })

    // The same in Formula….
    await openFormula(page, 'Net')
    await page.keyboard.type('Hours * Unit co')
    await page.keyboard.press('Enter')
    await expect(formulaField(page)).toHaveValue('=Hours * Unit cost')
    await page.keyboard.press('Enter')
    await stored(() => formulaOf(page, 'c4')).toBe('=Hours * Unit cost')
  })

  test('manual and custom formula overrides are marked and Restore column formula restores the column formula', async ({ page }) => {
    await openMap(page, COST)
    // Manual override on Frame.
    await cell(page, 'Frame', 'c3').click()
    await page.keyboard.type('75')
    await page.keyboard.press('Enter')
    await expect(cell(page, 'Frame', 'c3')).toHaveAttribute('data-grid-override', 'manual')
    await expect(cell(page, 'Signs', 'c3')).not.toHaveAttribute('data-grid-override')

    // Custom formula override on Signs.
    await cell(page, 'Signs', 'c3').click()
    await page.keyboard.type('=Hours * Rate + 5')
    await page.keyboard.press('Enter')
    await expect(cell(page, 'Signs', 'c3')).toHaveAttribute('data-grid-override', 'formula')
    await expect(cell(page, 'Signs', 'c3')).toHaveText('50')

    // Restore via right-click context menu on Frame.
    await cell(page, 'Frame', 'c3').click({ button: 'right' })
    const menu = page.getByRole('menu', { name: 'Item Frame' })
    await expect(menu.getByRole('menuitem', { name: 'Restore column formula' })).toBeVisible()
    await menu.getByRole('menuitem', { name: 'Restore column formula' }).click()
    await stored(() => cellsOf(page, 'Frame')).toEqual({ c1: '3', c2: '20' })
    await expect(cell(page, 'Frame', 'c3')).toHaveText('60')
    await expect(cell(page, 'Frame', 'c3')).not.toHaveAttribute('data-grid-override')

    // Restore via cell editor assist button on Signs.
    await cell(page, 'Signs', 'c3').click()
    await page.keyboard.press('F2')
    await page.locator('[data-grid-cell-assist]').getByRole('button', { name: 'Restore column formula' }).click()
    await stored(() => cellsOf(page, 'Signs')).toEqual({ c1: '1.5', c2: '30' })
    await expect(cell(page, 'Signs', 'c3')).toHaveText('45')
    await expect(cell(page, 'Signs', 'c3')).not.toHaveAttribute('data-grid-override')
  })

  test('removing a similarly named unreferenced column does not trigger a false warning', async ({ page }) => {
    const cols: MapGridColumn[] = [
      { id: 'c1', name: 'Rate' },
      { id: 'c2', name: 'Rating' },
      { id: 'c3', name: 'Score', formula: '=Rating * 2' },
    ]
    await openMap(page, cols)
    await grid(page).getByRole('button', { name: 'Column Rate', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Remove' }).click()
    await expect(page.getByRole('dialog', { name: /Remove column/ })).toHaveCount(0)
    await stored(async () => ((await nodeOf(page, 'Stall'))?.columns ?? []).map((c) => c.name)).toEqual(['Rating', 'Score'])
  })

  test('the formula assist stays under its cell while the canvas pans and zooms', async ({ page }) => {
    await openMap(page)
    const cell = 'tr[data-grid-row="Frame"] > td[data-grid-cell="c:c3"]'
    const assist = '[data-grid-cell-assist]'
    await page.locator(cell).dblclick()
    await page.keyboard.type('=Ho')
    await expect(page.locator(`${assist} [data-formula-suggestion="c1"]`)).toBeVisible()
    // Under the cell: its left edge on the cell's, a small gap below it.
    expect(await under(page, cell, assist)).toEqual([0, 4])
    const before = await page.locator(cell).boundingBox()

    // The wheel pans the canvas: the cell moves, and the assist with it.
    await page.mouse.move(1100, 760)
    await page.mouse.wheel(60, 90)
    await expect.poll(async () => Math.round(((await page.locator(cell).boundingBox())?.y ?? 0) - (before?.y ?? 0))).toBe(-90)
    await expect.poll(() => under(page, cell, assist)).toEqual([0, 4])

    // Ctrl + wheel zooms it: the cell is drawn larger elsewhere, the assist still under it at its own size.
    const width = (await page.locator(assist).boundingBox())?.width
    const near = await page.locator(cell).boundingBox()
    await page.mouse.move((near?.x ?? 0) + 200, (near?.y ?? 0) + 120)
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -240)
    await page.keyboard.up('Control')
    await expect.poll(async () => ((await page.locator(cell).boundingBox())?.width ?? 0) > (before?.width ?? 0) + 4).toBe(true)
    await expect.poll(() => under(page, cell, assist)).toEqual([0, 4])
    expect((await page.locator(assist).boundingBox())?.width).toBe(width)

    // The field kept its text and its caret throughout; panned out of sight, the assist is not left at the window's edge.
    await expect(page.locator(`${cell} input`)).toHaveValue('=Ho')
    await page.mouse.wheel(0, 2400)
    await expect(page.locator(assist)).toBeHidden()
    await page.mouse.wheel(0, -2400)
    await expect.poll(() => under(page, cell, assist)).toEqual([0, 4])
  })

  test('a popover opened from a column follows it while the canvas pans and zooms; a menu on the canvas closes', async ({ page }) => {
    await openMap(page, COST)
    await openFormula(page, 'Cost')
    const column = '[data-grid="Stall"] th[data-grid-column="c3"]'
    const popover = '[role="dialog"][aria-label^="Formula of column"]'
    const at = await under(page, column, popover)
    expect(at).not.toBeNull()
    const before = await page.locator(column).boundingBox()

    // The wheel pans the canvas: the column moves, and its popover with it.
    await page.mouse.move(1100, 760)
    await page.mouse.wheel(-60, -90)
    await expect.poll(async () => Math.round(((await page.locator(column).boundingBox())?.y ?? 0) - (before?.y ?? 0))).toBe(90)
    await expect.poll(() => under(page, column, popover)).toEqual(at)

    // Ctrl + wheel zooms it: the popover keeps its place under the column, at its own size.
    const width = (await page.locator(popover).boundingBox())?.width
    const near = await page.locator(column).boundingBox()
    await page.mouse.move((near?.x ?? 0) - 100, (near?.y ?? 0) + 12)
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -240)
    await page.keyboard.up('Control')
    await expect.poll(async () => ((await page.locator(column).boundingBox())?.width ?? 0) > (before?.width ?? 0) + 4).toBe(true)
    await expect.poll(async () => (await under(page, column, popover))?.[1]).toBe(at?.[1])
    expect((await page.locator(popover).boundingBox())?.width).toBe(width)

    // What was typed and the caret stay: the popover was moved, not opened again.
    await expect(formulaField(page)).toHaveValue('=Hours * Rate')
    await expect(formulaField(page)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.locator(popover)).toHaveCount(0)

    // A menu opened at a point of the canvas has nothing to follow: a pan closes it.
    await page.locator('[data-map-canvas]').click({ button: 'right', position: { x: 1200, y: 820 } })
    await expect(page.getByRole('menu')).toBeVisible()
    await page.mouse.move(700, 600)
    await page.mouse.wheel(0, 60)
    await expect(page.getByRole('menu')).toHaveCount(0)
  })
})
