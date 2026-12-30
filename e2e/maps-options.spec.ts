import { expect, test, type Page } from '@playwright/test'
import { drag, newestUndoStep } from './fixtures/workspace'
import { cell, cellsOf, columnMenu, columnOf, grid, openTableMap, stored, tableBox, tableItem, tableNodes } from './fixtures/maps-table'
import type { MapGridColumn, MapNode } from '../src/models/maps/map-doc'

/**
 * A table column's options, in a real browser: Options… in the column's
 * menu, the list it starts from, adding, reordering (by the keyboard and by
 * a drag) and renaming, Tab kept inside the popover; a cell of
 * the column opening its list in the field's place, picked from by keyboard
 * and by mouse; what Formula… and Options… rule out for each other.
 */

const PLAIN: MapGridColumn[] = [{ id: 'c1', name: 'Shelf' }, { id: 'c2', name: 'Weight' }, { id: 'c3', name: 'Load', formula: '=Weight * 2' }]
const SHELVES: MapGridColumn[] = [{ id: 'c1', name: 'Shelf', options: ['Top', 'Middle', 'Floor'] }, { id: 'c2', name: 'Weight' }]

function rows(): MapNode[] {
  return [
    tableBox('Cold', 'Crates', 0),
    tableItem('Plums', 'Cold', 0, { c1: 'Top', c2: '20' }),
    tableItem('Pears', 'Cold', 1, { c1: 'Floor', c2: '3' }),
    tableBox('Dry', 'Crates', 1),
    tableItem('Tins', 'Dry', 0, { c1: 'top', c2: '41' }),
    tableItem('Jars', 'Dry', 1, { c1: 'Attic', c2: '12' }),
    tableItem('Lids', 'Crates', 2, { c2: '7' }),
  ]
}

const optionsOf = async (page: Page) => (await columnOf(page, 'c1'))?.options ?? null
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Options of column Shelf' })
const optionFields = (page: Page) => dialog(page).getByRole('textbox', { name: /^Option / })
const optionNames = (page: Page) => optionFields(page).evaluateAll((fields) => fields.map((f) => (f as HTMLInputElement).value))
const cellMenu = (page: Page, row: string) => page.getByRole('menu', { name: `Shelf of ${row}` })

test.describe('Options…', () => {
  test('starts from the texts in the column; an option added, moved and removed, each one step', async ({ page }) => {
    await openTableMap(page, tableNodes(PLAIN, rows()))
    await columnMenu(page, 'Shelf', 'Options…')
    await expect(dialog(page)).toBeVisible()
    // Each text once, in the order the rows are read: “top” is “Top” again.
    expect(await optionNames(page)).toEqual(['Top', 'Floor', 'Attic'])
    await expect(dialog(page).getByRole('button', { name: 'Add an option' })).toBeFocused()
    expect(await optionsOf(page)).toBeNull()

    // Enter on Add an option types a new one; Enter keeps it and goes on to the next.
    await page.keyboard.press('Enter')
    await page.keyboard.type('Middle')
    await page.keyboard.press('Enter')
    await stored(() => optionsOf(page)).toEqual(['Top', 'Floor', 'Attic', 'Middle'])
    await expect(dialog(page).getByRole('textbox', { name: 'New option' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(dialog(page).getByRole('button', { name: 'Add an option' })).toBeFocused()

    // Moved from the keyboard, by its handle: Middle up over Attic and Floor.
    const handle = dialog(page).getByRole('button', { name: 'Move Middle', exact: true })
    const live = dialog(page).getByRole('status')
    await handle.focus()
    await page.keyboard.press('Space')
    await expect(handle).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('ArrowUp')
    await expect(live).toContainText('Attic')
    await page.keyboard.press('ArrowUp')
    await expect(live).toContainText('Floor')
    await page.keyboard.press('Space')
    await stored(() => optionsOf(page)).toEqual(['Top', 'Middle', 'Floor', 'Attic'])
    expect(await newestUndoStep(page)).toBe('Reordered the options of column “Shelf”')

    // Removed: the cell that holds it keeps its text.
    await dialog(page).locator('[data-map-option="Attic"]').hover()
    await dialog(page).getByRole('button', { name: 'Remove Attic' }).click()
    await stored(() => optionsOf(page)).toEqual(['Top', 'Middle', 'Floor'])
    expect(await newestUndoStep(page)).toBe('Removed option “Attic” from column “Shelf”')
    await expect(cell(page, 'Jars', 'c1')).toHaveText('Attic')

    await page.keyboard.press('Escape')
    await expect(dialog(page)).toHaveCount(0)
  })

  test('the list found is stored as the popover closes by a press elsewhere, not by Esc', async ({ page }) => {
    await openTableMap(page, tableNodes(PLAIN, rows()))
    await columnMenu(page, 'Shelf', 'Options…')
    await expect(dialog(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toHaveCount(0)
    expect(await optionsOf(page)).toBeNull()

    await columnMenu(page, 'Shelf', 'Options…')
    await expect(dialog(page)).toBeVisible()
    await page.mouse.click(1200, 700)
    await expect(dialog(page)).toHaveCount(0)
    await stored(() => optionsOf(page)).toEqual(['Top', 'Floor', 'Attic'])
    expect(await newestUndoStep(page)).toBe('Set the options of column “Shelf”')
  })

  test('an option dragged by its handle with the mouse is reordered in one step; let go where it was, nothing is written', async ({ page }) => {
    await openTableMap(page, tableNodes(SHELVES, rows()))
    await columnMenu(page, 'Shelf', 'Options…')
    await expect(dialog(page)).toBeVisible()
    const handle = (name: string) => dialog(page).getByRole('button', { name: `Move ${name}`, exact: true })
    const middleOf = async (name: string) => {
      const box = await handle(name).boundingBox()
      if (!box) throw new Error(`no handle for ${name}`)
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }

    // Floor, the last, dragged above Top: the rows make room on the way, and letting go writes the order.
    const floor = await middleOf('Floor')
    const top = await middleOf('Top')
    await drag(page, floor, { x: top.x, y: top.y - 4 })
    await stored(() => optionsOf(page)).toEqual(['Floor', 'Top', 'Middle'])
    expect(await optionNames(page)).toEqual(['Floor', 'Top', 'Middle'])
    expect(await newestUndoStep(page)).toBe('Reordered the options of column “Shelf”')
    // The cells keep their options; the popover is still open, as after any edit in it.
    await expect(cell(page, 'Pears', 'c1')).toHaveText('Floor')
    await expect(dialog(page)).toBeVisible()

    // Top dragged down past Middle, to the end.
    const from = await middleOf('Top')
    const end = await middleOf('Middle')
    await drag(page, from, { x: end.x, y: end.y + 6 })
    await stored(() => optionsOf(page)).toEqual(['Floor', 'Middle', 'Top'])

    // Let go where it was taken: no step.
    const at = await middleOf('Middle')
    await drag(page, at, { x: at.x, y: at.y + 2 })
    await expect(dialog(page)).toBeVisible()
    expect(await optionsOf(page)).toEqual(['Floor', 'Middle', 'Top'])

    await page.keyboard.press('Control+z')
    await stored(() => optionsOf(page)).toEqual(['Floor', 'Top', 'Middle'])
    await page.keyboard.press('Control+z')
    await stored(() => optionsOf(page)).toEqual(['Top', 'Middle', 'Floor'])
  })

  test('Tab and Shift+Tab go round inside the popover, never out to the canvas behind it', async ({ page }) => {
    await openTableMap(page, tableNodes(SHELVES, rows()))
    await columnMenu(page, 'Shelf', 'Options…')
    const add = dialog(page).getByRole('button', { name: 'Add an option' })
    await expect(add).toBeFocused()
    // Add an option is its last stop: Tab goes round to the first row's handle, and Shift+Tab back.
    await page.keyboard.press('Tab')
    await expect(dialog(page).getByRole('button', { name: 'Move Top', exact: true })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(add).toBeFocused()
    // Round all of it: a handle, a field and a Remove per option, then Add an option again.
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Tab')
      expect(await dialog(page).evaluate((el) => el.contains(document.activeElement))).toBe(true)
    }
    await expect(add).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Maps' })).toBeFocused()
  })

  test('renaming an option rewrites the cells that hold it, in one step', async ({ page }) => {
    await openTableMap(page, tableNodes(SHELVES, rows()))
    await columnMenu(page, 'Shelf', 'Options…')
    const top = dialog(page).getByRole('textbox', { name: 'Option Top' })
    await top.click()
    await top.fill('Upper')
    await page.keyboard.press('Enter')
    await stored(() => optionsOf(page)).toEqual(['Upper', 'Middle', 'Floor'])
    // Both cells, whatever their case.
    await stored(() => cellsOf(page, 'Plums')).toEqual({ c1: 'Upper', c2: '20' })
    await stored(() => cellsOf(page, 'Tins')).toEqual({ c1: 'Upper', c2: '41' })
    await expect(cell(page, 'Tins', 'c1')).toHaveText('Upper')
    expect(await newestUndoStep(page)).toBe('Renamed option “Top” to “Upper”')
    // Enter moved on to the next option's name.
    await expect(dialog(page).getByRole('textbox', { name: 'Option Middle' })).toBeFocused()

    // Another option's name is refused.
    await page.keyboard.type('floor')
    await page.keyboard.press('Enter')
    await expect(dialog(page).getByRole('textbox', { name: 'Option Middle' })).toHaveAttribute('aria-invalid', 'true')
    expect(await optionsOf(page)).toEqual(['Upper', 'Middle', 'Floor'])
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toHaveCount(0)

    // One undo puts the option and the cells back.
    await cell(page, 'Lids', 'c2').click()
    await page.keyboard.press('Control+z')
    await stored(() => optionsOf(page)).toEqual(['Top', 'Middle', 'Floor'])
    await stored(() => cellsOf(page, 'Tins')).toEqual({ c1: 'top', c2: '41' })
  })

  test('a column has a formula or options, never both', async ({ page }) => {
    await openTableMap(page, tableNodes([...SHELVES, { id: 'c3', name: 'Load', formula: '=Weight * 2' }], rows()))
    await columnMenu(page, 'Shelf')
    await expect(page.getByRole('menuitem', { name: 'Formula…' })).toBeDisabled()
    await expect(page.getByRole('menuitem', { name: 'Options…' })).toBeEnabled()
    await page.keyboard.press('Escape')
    await columnMenu(page, 'Load')
    await expect(page.getByRole('menuitem', { name: 'Options…' })).toBeDisabled()
    await expect(page.getByRole('menuitem', { name: 'Formula…' })).toBeEnabled()
    await page.keyboard.press('Escape')
    await columnMenu(page, 'Weight')
    await expect(page.getByRole('menuitem', { name: 'Options…' })).toBeEnabled()
    await expect(page.getByRole('menuitem', { name: 'Formula…' })).toBeEnabled()
  })
})

test.describe('a cell of a column with options', () => {
  test('by keyboard: Enter or F2 opens its list on the cell’s own option; a pick is one step and the focus is back on the cell', async ({ page }) => {
    await openTableMap(page, tableNodes(SHELVES, rows()))
    await cell(page, 'Pears', 'c1').click()
    await expect(cell(page, 'Pears', 'c1')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(cellMenu(page, 'Pears')).toBeVisible()
    // No field: the list stands in its place.
    await expect(cell(page, 'Pears', 'c1').locator('input')).toHaveCount(0)
    await expect(page.getByRole('menuitemradio', { name: 'Floor' })).toBeFocused()
    await expect(page.getByRole('menuitemradio', { name: 'Floor' })).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Enter')
    await stored(() => cellsOf(page, 'Pears')).toEqual({ c1: 'Middle', c2: '3' })
    await expect(cellMenu(page, 'Pears')).toHaveCount(0)
    await expect(cell(page, 'Pears', 'c1')).toBeFocused()
    await expect(cell(page, 'Pears', 'c1')).toHaveText('Middle')
    expect(await newestUndoStep(page)).toBe('Edited a cell of “Pears”')

    // Esc closes the list and writes nothing; the cell keeps the focus, and the arrows still move.
    await page.keyboard.press('F2')
    await expect(cellMenu(page, 'Pears')).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Escape')
    await expect(cellMenu(page, 'Pears')).toHaveCount(0)
    await expect(cell(page, 'Pears', 'c1')).toBeFocused()
    expect(await cellsOf(page, 'Pears')).toEqual({ c1: 'Middle', c2: '3' })
    await page.keyboard.press('ArrowUp')
    await expect(cell(page, 'Plums', 'c1')).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(cell(page, 'Plums', 'c2')).toBeFocused()
  })

  test('typing opens the list on the first option that starts so; Delete clears the cell', async ({ page }) => {
    await openTableMap(page, tableNodes(SHELVES, rows()))
    await cell(page, 'Lids', 'c1').click()
    await page.keyboard.press('f')
    await expect(cellMenu(page, 'Lids')).toBeVisible()
    await expect(page.getByRole('menuitemradio', { name: 'Floor' })).toBeFocused()
    // The menu's own type-ahead goes on from there.
    await page.keyboard.press('m')
    await expect(page.getByRole('menuitemradio', { name: 'Middle' })).toBeFocused()
    await page.keyboard.press('Enter')
    await stored(() => cellsOf(page, 'Lids')).toEqual({ c1: 'Middle', c2: '7' })
    await expect(cell(page, 'Lids', 'c1')).toBeFocused()

    // Delete on the selected cell clears it; so does Delete with the list open.
    await page.keyboard.press('Delete')
    await stored(() => cellsOf(page, 'Lids')).toEqual({ c2: '7' })
    await cell(page, 'Plums', 'c1').click()
    await page.keyboard.press('Enter')
    await expect(cellMenu(page, 'Plums')).toBeVisible()
    await page.keyboard.press('Delete')
    await stored(() => cellsOf(page, 'Plums')).toEqual({ c2: '20' })
    await expect(cellMenu(page, 'Plums')).toHaveCount(0)
    await expect(cell(page, 'Plums', 'c1')).toBeFocused()
  })

  test('by mouse: a double-click opens the list and a click picks; text that is no option is shown as it is', async ({ page }) => {
    await openTableMap(page, tableNodes(SHELVES, rows()))
    // “Attic” is no option, and “top” is one in another case: both read as typed.
    await expect(cell(page, 'Jars', 'c1')).toHaveText('Attic')
    await expect(cell(page, 'Tins', 'c1')).toHaveText('top')
    await cell(page, 'Jars', 'c1').dblclick()
    await expect(cellMenu(page, 'Jars')).toBeVisible()
    // None of the options is the cell's: none is checked.
    await expect(page.getByRole('menuitemradio', { checked: true })).toHaveCount(0)
    await page.getByRole('menuitemradio', { name: 'Top' }).click()
    await stored(() => cellsOf(page, 'Jars')).toEqual({ c1: 'Top', c2: '12' })
    await expect(cell(page, 'Jars', 'c1')).toHaveText('Top')
    await expect(cell(page, 'Jars', 'c1')).toBeFocused()

    // A press elsewhere closes the list and writes nothing.
    await cell(page, 'Tins', 'c1').dblclick()
    await expect(cellMenu(page, 'Tins')).toBeVisible()
    await page.mouse.click(1200, 700)
    await expect(cellMenu(page, 'Tins')).toHaveCount(0)
    expect(await cellsOf(page, 'Tins')).toEqual({ c1: 'top', c2: '41' })

    // A heading row's cell opens the same list.
    await cell(page, 'Dry', 'c1').dblclick()
    await expect(cellMenu(page, 'Dry')).toBeVisible()
    await page.getByRole('menuitemradio', { name: 'Floor' }).click()
    await stored(() => cellsOf(page, 'Dry')).toEqual({ c1: 'Floor' })
    // A cell of a column without options still opens its field.
    await cell(page, 'Tins', 'c2').dblclick()
    await expect(cell(page, 'Tins', 'c2').locator('input')).toBeFocused()
    await expect(grid(page)).toBeVisible()
  })
})
