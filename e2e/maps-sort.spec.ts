import { expect, test, type Page } from '@playwright/test'
import { newestUndoStep } from './fixtures/workspace'
import { cell, columnMenu, drawnRows, grid, menuEntries, openTableMap, stored, storedUnder, tableBox, tableItem, tableNodes } from './fixtures/maps-table'
import type { MapGridColumn, MapNode } from '../src/models/maps/map-doc'

/**
 * Sorting a table, in a real browser: Sort ascending and Sort descending in
 * every column's menu, Item, Start and End included; the rows sorted among
 * their siblings at each level, boxes among themselves; one undo step.
 */

const COLUMNS: MapGridColumn[] = [{ id: 'c1', name: 'Shelf', options: ['Top', 'Middle', 'Floor'] }, { id: 'c2', name: 'Weight' }]

/** Two boxes with rows, a row under a row, and two rows outside the boxes. */
function rows(headings: { cold?: Record<string, string>; dry?: Record<string, string> } = {}): MapNode[] {
  return [
    tableItem('Lids', 'Crates', 0, { c1: 'Floor', c2: '7' }, { start: '2027-03-01', end: '2027-03-05' }),
    tableBox('Dry', 'Crates', 1, headings.dry),
    tableItem('Tins', 'Dry', 0, { c1: 'Middle', c2: '41' }, { start: '2027-02-10' }),
    tableItem('Jars', 'Dry', 1, { c1: 'Top', c2: '12' }, { start: '2027-01-20', end: '2027-01-25' }),
    tableItem('Corks', 'Jars', 0, { c2: '9' }),
    tableItem('Bands', 'Jars', 1, { c2: '2' }),
    tableItem('Nets', 'Dry', 2, { c1: 'Attic', c2: 'light' }),
    tableBox('Cold', 'Crates', 2, headings.cold),
    tableItem('Plums', 'Cold', 0, { c1: 'Floor', c2: '20' }),
    tableItem('Pears', 'Cold', 1, { c1: 'Top', c2: '3' }),
    tableItem('Apples', 'Cold', 2),
    tableItem('Caps', 'Crates', 3, { c1: 'Top', c2: '1' }, { start: '2027-01-02' }),
  ]
}

const START = ['Lids', 'Dry', 'Tins', 'Jars', 'Corks', 'Bands', 'Nets', 'Cold', 'Plums', 'Pears', 'Apples', 'Caps']

async function sort(page: Page, column: string, direction: 'ascending' | 'descending'): Promise<void> {
  await columnMenu(page, column, `Sort ${direction}`)
  await expect(page.getByRole('menu')).toHaveCount(0)
}

test.describe('sorting a table', () => {
  test('by a column of numbers, both ways: siblings at every level, the boxes in place, one undo step', async ({ page }) => {
    await openTableMap(page, tableNodes(COLUMNS, rows()))
    expect(await drawnRows(page)).toEqual(START)

    await sort(page, 'Weight', 'ascending')
    // The rows outside the boxes change places among themselves; each box's rows, and the rows under Jars, among theirs.
    // Text comes after the numbers, and a blank last.
    await expect.poll(() => drawnRows(page)).toEqual(['Caps', 'Dry', 'Jars', 'Bands', 'Corks', 'Tins', 'Nets', 'Cold', 'Pears', 'Plums', 'Apples', 'Lids'])
    await stored(() => storedUnder(page, 'Crates')).toEqual(['Caps', 'Dry', 'Cold', 'Lids'])
    await stored(() => storedUnder(page, 'Dry')).toEqual(['Jars', 'Tins', 'Nets'])
    await stored(() => storedUnder(page, 'Jars')).toEqual(['Bands', 'Corks'])
    expect(await newestUndoStep(page)).toBe('Sorted “Crates” by Weight')

    await sort(page, 'Weight', 'descending')
    // Numbers high to low, still before text; the blank still last.
    await expect.poll(() => drawnRows(page)).toEqual(['Lids', 'Dry', 'Tins', 'Jars', 'Corks', 'Bands', 'Nets', 'Cold', 'Plums', 'Pears', 'Apples', 'Caps'])
    expect(await newestUndoStep(page)).toBe('Sorted “Crates” by Weight')

    // Undo, one sort at a time.
    await cell(page, 'Caps', 'c2').click()
    await page.keyboard.press('Control+z')
    await expect.poll(() => drawnRows(page)).toEqual(['Caps', 'Dry', 'Jars', 'Bands', 'Corks', 'Tins', 'Nets', 'Cold', 'Pears', 'Plums', 'Apples', 'Lids'])
    await page.keyboard.press('Control+z')
    await expect.poll(() => drawnRows(page)).toEqual(START)
    await stored(() => storedUnder(page, 'Crates')).toEqual(['Lids', 'Dry', 'Cold', 'Caps'])
  })

  test('boxes are sorted among themselves by their heading’s cell when one has a value', async ({ page }) => {
    // Cold's rows add up to 23; Dry holds 60.
    await openTableMap(page, tableNodes(COLUMNS, rows({ cold: { c2: '=sum(Weight)' }, dry: { c2: '60' } })))
    await sort(page, 'Weight', 'ascending')
    await stored(() => storedUnder(page, 'Crates')).toEqual(['Caps', 'Cold', 'Dry', 'Lids'])
    await sort(page, 'Weight', 'descending')
    await stored(() => storedUnder(page, 'Crates')).toEqual(['Lids', 'Dry', 'Cold', 'Caps'])
    await expect.poll(async () => (await drawnRows(page)).filter((r) => ['Lids', 'Dry', 'Cold', 'Caps'].includes(r))).toEqual(['Lids', 'Dry', 'Cold', 'Caps'])
  })

  test('a column with options sorts in its list’s order', async ({ page }) => {
    await openTableMap(page, tableNodes(COLUMNS, rows()))
    await sort(page, 'Shelf', 'ascending')
    // Top, then Floor; in Dry: Top, Middle, then the text that is no option; in Cold: Top, Floor, blank.
    await stored(() => storedUnder(page, 'Crates')).toEqual(['Caps', 'Dry', 'Cold', 'Lids'])
    await stored(() => storedUnder(page, 'Dry')).toEqual(['Jars', 'Tins', 'Nets'])
    await stored(() => storedUnder(page, 'Cold')).toEqual(['Pears', 'Plums', 'Apples'])
    expect(await newestUndoStep(page)).toBe('Sorted “Crates” by Shelf')
    await sort(page, 'Shelf', 'descending')
    await stored(() => storedUnder(page, 'Dry')).toEqual(['Tins', 'Jars', 'Nets'])
    await stored(() => storedUnder(page, 'Cold')).toEqual(['Plums', 'Pears', 'Apples'])
  })

  test('Item, Start and End have a menu too, holding Rename and the two sorts', async ({ page }) => {
    await openTableMap(page, tableNodes(COLUMNS, rows()))
    for (const column of ['Item', 'Start', 'End']) {
      await columnMenu(page, column)
      // A date column's ends with Hide column; Item, the row itself, has none.
      expect(await menuEntries(page)).toEqual(['Rename', 'Sort ascending', 'Sort descending', 'Column width…', 'Reset width', ...(column === 'Item' ? [] : ['Hide column']), 'Show “Status”', 'Show “Type”'])
      await page.keyboard.press('Escape')
      await expect(page.getByRole('menu')).toHaveCount(0)
    }
    // An added column's menu, in order.
    await columnMenu(page, 'Weight')
    expect(await menuEntries(page)).toEqual(['Rename', 'Formula…', 'Options…', 'Color rules…', 'Duplicate column', 'Copy column settings', 'Sort ascending', 'Sort descending', 'Column width…', 'Reset width', 'Move left', 'Move right', 'Hide column', 'Remove'])
    await page.keyboard.press('Escape')

    // A click anywhere on the header opens it, as on an added column.
    await grid(page).locator('th[data-grid-head="item"]').click({ position: { x: 12, y: 10 } })
    await expect(page.getByRole('menu', { name: 'Column' })).toBeVisible()
    await page.getByRole('menuitem', { name: 'Sort ascending' }).click()
    // By the rows' words; the boxes by their titles.
    await stored(() => storedUnder(page, 'Crates')).toEqual(['Caps', 'Cold', 'Dry', 'Lids'])
    await stored(() => storedUnder(page, 'Cold')).toEqual(['Apples', 'Pears', 'Plums'])
    await stored(() => storedUnder(page, 'Jars')).toEqual(['Bands', 'Corks'])
    expect(await newestUndoStep(page)).toBe('Sorted “Crates” by Item')

    // By day; rows without one last, and the boxes (which have no dates here) where they are.
    await sort(page, 'Start', 'descending')
    await stored(() => storedUnder(page, 'Crates')).toEqual(['Lids', 'Cold', 'Dry', 'Caps'])
    await stored(() => storedUnder(page, 'Dry')).toEqual(['Tins', 'Jars', 'Nets'])
    expect(await newestUndoStep(page)).toBe('Sorted “Crates” by Start')
    await sort(page, 'End', 'ascending')
    await stored(() => storedUnder(page, 'Crates')).toEqual(['Lids', 'Cold', 'Dry', 'Caps'])
    await stored(() => storedUnder(page, 'Dry')).toEqual(['Jars', 'Tins', 'Nets'])
    expect(await newestUndoStep(page)).toBe('Sorted “Crates” by End')
  })
})
