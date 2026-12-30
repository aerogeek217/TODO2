import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { readStores, writeStores } from './fixtures/db'
import { drag, newestUndoStep, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * A part shown as a grid on the Canvas, in a real browser: Show as › Box /
 * Grid (and back, keeping the columns), typing in cells with a spreadsheet's
 * keys (select, type to replace, Enter / F2 to edit, arrows, Tab, Esc,
 * Delete), a column added, renamed, moved and removed with its menu, each
 * one undo step; a date cell typed as Dates… takes it and the timeline
 * following; a task item's dates read-only; Tab from the Item cell and Enter
 * making a row; a line made onto a row; a row dragged out with its cells;
 * Save picture with a grid.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const KINDS = [{ id: 1, name: 'Action', icon: 'action', color: '#9a9a9a', sortOrder: 0 }]

/** The local day `n` days from today, as stored (`YYYY-MM-DD`). */
function dayIn(n: number): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const item = (id: string, parentId: string, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })

function sample(taskId: number, grid = true): MapNode[] {
  return [
    {
      id: 'Plan', parentId: null, order: 0, role: 'part', text: 'Plan', at: { x: 60, y: 40 }, steps: true,
      ...(grid ? { form: 'grid' as const } : {}),
      columns: [{ id: 'c1', name: 'Owner' }, { id: 'c2', name: 'Cost' }],
    },
    item('Measure', 'Plan', 0, { kindId: 1, start: dayIn(2), end: dayIn(12), cells: { c1: 'Me', c2: '2 days' } }),
    item('Agree', 'Plan', 1, { cells: { c1: 'Stall lead' } }),
    item('Book', 'Plan', 2, { taskId }),
    { id: 'Inner', parentId: 'Plan', order: 3, role: 'part', text: 'Inner' },
    item('Deep', 'Inner', 0),
    { id: 'Other', parentId: null, order: 1, role: 'part', text: 'Other', at: { x: 60, y: 420 } },
    item('Lone', 'Other', 0),
    { id: 'Note', parentId: null, order: 2, role: 'item', text: 'Note', at: { x: 700, y: 420 } },
    { id: 'T', parentId: null, order: 3, role: 'timeline', text: 'Fair timeline', at: { x: 60, y: 600 } },
  ]
}

async function openMap(page: Page, { grid = true }: { grid?: boolean } = {}): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await seedTaskList(page, { tasks: [{ title: 'Book', doInDays: 5, dueInDays: 9 }] })
  const { todos } = await readStores(page, ['todos'])
  const taskId = Number(todos?.find((t) => t.title === 'Book')?.id)
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Plan', sortOrder: 0, view: 'canvas', nodes: sample(taskId, grid), links: [], createdAt: AT, modifiedAt: AT }], mapKinds: KINDS },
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
const columnsOf = async (page: Page, id = 'Plan') => ((await nodeOf(page, id))?.columns ?? []).map((c) => c.name)

const grid = (page: Page, id = 'Plan') => page.locator(`[data-grid="${id}"]`)
const cell = (page: Page, row: string, col: string) => page.locator(`tr[data-grid-row="${row}"] > td[data-grid-cell="${col}"]`)
const header = (page: Page, id: string) => page.locator(`[data-canvas-box="${id}"] > header`)

async function menu(page: Page, target: Locator, ...path: string[]): Promise<void> {
  await target.click({ button: 'right' })
  for (const [i, name] of path.entries()) {
    const entry = page.getByRole(i === path.length - 1 && path.length > 1 ? 'menuitemradio' : 'menuitem', { name, exact: true })
    if (i < path.length - 1) await entry.hover()
    else await entry.click()
  }
}

test.describe('Show as', () => {
  test('a part’s menu shows it as a grid and back; the columns stay; each one undo step', async ({ page }) => {
    await openMap(page, { grid: false })
    await expect(grid(page)).toHaveCount(0)
    await menu(page, header(page, 'Plan'), 'Show as', 'Table')
    await expect(grid(page)).toBeVisible()
    await stored(async () => (await nodeOf(page, 'Plan'))?.form).toBe('grid')
    expect(await newestUndoStep(page)).toBe('Showed “Plan” as a table')
    // The header row: Item, Start, End, the columns, the +.
    await expect(grid(page).locator('thead th')).toHaveText(['Item', 'Start', 'End', 'Owner', 'Cost', ''])
    // A row per item in reading order; the part inside is a heading row with its items under it.
    await expect(grid(page).locator('tbody tr')).toHaveCount(5)
    await expect(page.locator('[data-grid-heading="Inner"]')).toBeVisible()
    await expect(cell(page, 'Measure', 'c:c1')).toHaveText('Me')

    await menu(page, header(page, 'Plan'), 'Show as', 'Box')
    await expect(grid(page)).toHaveCount(0)
    await stored(async () => (await nodeOf(page, 'Plan'))?.form).toBeUndefined()
    expect(await columnsOf(page)).toEqual(['Owner', 'Cost'])
    await menu(page, header(page, 'Plan'), 'Show as', 'Table')
    await expect(cell(page, 'Agree', 'c:c1')).toHaveText('Stall lead')

    // Show as is not offered on a part inside a grid.
    await page.locator('[data-grid-heading="Inner"] [data-map-words]').click({ button: 'right' })
    await expect(page.getByRole('menuitem', { name: 'Color' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Show as' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    await page.locator('[data-map-canvas]').click({ position: { x: 1200, y: 900 } })
    await page.keyboard.press('Control+z')
    await expect(grid(page)).toHaveCount(0)
  })
})

test.describe('typing in cells', () => {
  test('a click selects; typing replaces and Enter moves down; F2 edits; Esc puts back; Delete clears; each one step', async ({ page }) => {
    await openMap(page)
    await cell(page, 'Agree', 'c:c2').click()
    await expect(cell(page, 'Agree', 'c:c2')).toBeFocused()
    await page.keyboard.type('3 weeks')
    await page.keyboard.press('Enter')
    await stored(() => cellsOf(page, 'Agree')).toEqual({ c1: 'Stall lead', c2: '3 weeks' })
    expect(await newestUndoStep(page)).toBe('Edited a cell of “Agree”')
    // Enter moved down to the next item's cell.
    await expect(cell(page, 'Book', 'c:c2')).toBeFocused()

    // F2 edits in place, keeping the text; Esc puts it back.
    await cell(page, 'Measure', 'c:c1').click()
    await page.keyboard.press('F2')
    await expect(cell(page, 'Measure', 'c:c1').locator('input')).toHaveValue('Me')
    await page.keyboard.type(' and you')
    await page.keyboard.press('Escape')
    await expect(cell(page, 'Measure', 'c:c1')).toHaveText('Me')
    await expect(cell(page, 'Measure', 'c:c1')).toBeFocused()
    // A double-click edits too.
    await cell(page, 'Measure', 'c:c1').dblclick()
    await page.keyboard.type(' and you')
    await page.keyboard.press('Tab')
    await stored(() => cellsOf(page, 'Measure')).toEqual({ c1: 'Me and you', c2: '2 days' })
    // Tab committed and moved right.
    await expect(cell(page, 'Measure', 'c:c2')).toBeFocused()

    // Arrows move between cells; Delete clears the selected one.
    await page.keyboard.press('ArrowDown')
    await expect(cell(page, 'Agree', 'c:c2')).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(cell(page, 'Agree', 'c:c1')).toBeFocused()
    await page.keyboard.press('Delete')
    await stored(() => cellsOf(page, 'Agree')).toEqual({ c2: '3 weeks' })

    // Ctrl+Z on the selected cell undoes one cell at a time.
    await page.keyboard.press('Control+z')
    await stored(() => cellsOf(page, 'Agree')).toEqual({ c1: 'Stall lead', c2: '3 weeks' })
    await page.keyboard.press('Control+z')
    await stored(() => cellsOf(page, 'Measure')).toEqual({ c1: 'Me', c2: '2 days' })
  })

  test('the Item cell is the item’s line: Tab moves to Start, Enter makes the next row', async ({ page }) => {
    await openMap(page)
    await page.locator('[data-canvas-item="Agree"] [data-map-words]').click()
    await page.keyboard.press('End')
    await page.keyboard.press('Tab')
    await expect(cell(page, 'Agree', 'start')).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(page.locator('textarea[data-canvas-field="Agree"]')).toBeFocused()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Next')
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.parentId === 'Plan').sort((a, b) => a.order - b.order).map((n) => n.text))
      .toEqual(['Measure', 'Agree', 'Next', 'Book', 'Inner'])
    await expect(grid(page).locator('tbody tr')).toHaveCount(6)
  })
})

test.describe('columns', () => {
  test('+ adds one with its name selected; the chevron renames, moves and removes it; each one step', async ({ page }) => {
    await openMap(page)
    await grid(page).getByRole('button', { name: 'Add a column' }).click()
    const name = grid(page).getByRole('textbox', { name: 'Column name' })
    await expect(name).toBeFocused()
    await page.keyboard.type('Risk')
    await page.keyboard.press('Enter')
    await stored(() => columnsOf(page)).toEqual(['Owner', 'Cost', 'Risk'])

    // Left blank, a new column is named Column.
    await grid(page).getByRole('button', { name: 'Add a column' }).click()
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Enter')
    await stored(() => columnsOf(page)).toEqual(['Owner', 'Cost', 'Risk', 'Column'])

    await grid(page).getByRole('button', { name: 'Column Risk' }).click()
    await page.getByRole('menuitem', { name: 'Move left' }).click()
    await stored(() => columnsOf(page)).toEqual(['Owner', 'Risk', 'Cost', 'Column'])
    await grid(page).getByRole('button', { name: 'Column Owner' }).click()
    await expect(page.getByRole('menuitem', { name: 'Move left' })).toBeDisabled()
    await page.getByRole('menuitem', { name: 'Rename' }).click()
    await page.keyboard.type('Lead')
    await page.keyboard.press('Enter')
    await stored(() => columnsOf(page)).toEqual(['Lead', 'Risk', 'Cost', 'Column'])

    // Remove takes its cells in the same step; undo brings both back.
    await grid(page).getByRole('button', { name: 'Column Lead' }).click()
    await page.getByRole('menuitem', { name: 'Remove' }).click()
    await stored(() => columnsOf(page)).toEqual(['Risk', 'Cost', 'Column'])
    expect(await cellsOf(page, 'Measure')).toEqual({ c2: '2 days' })
    expect(await newestUndoStep(page)).toBe('Removed column “Lead” from “Plan”')
    await page.locator('[data-map-canvas]').click({ position: { x: 1200, y: 900 } })
    await page.keyboard.press('Control+z')
    await stored(() => cellsOf(page, 'Measure')).toEqual({ c1: 'Me', c2: '2 days' })
    await expect(cell(page, 'Measure', 'c:c1')).toHaveText('Me')
  })
})

test.describe('date cells', () => {
  test('typed as Dates… takes it, one step, and the timeline follows; a date that does not read stays open', async ({ page }) => {
    await openMap(page)
    await cell(page, 'Agree', 'start').click()
    await page.keyboard.type('2w')
    await page.keyboard.press('Enter')
    await stored(async () => (await nodeOf(page, 'Agree'))?.start).toBe(dayIn(14))
    expect(await newestUndoStep(page)).toBe('Set the dates of “Agree”')
    await expect(page.locator('[data-timeline-row="Agree"]')).toHaveAttribute('data-dates', dayIn(14))
    await cell(page, 'Agree', 'end').click()
    await page.keyboard.type('4w')
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-timeline-row="Agree"]')).toHaveAttribute('data-dates', `${dayIn(14)}/${dayIn(28)}`)

    await cell(page, 'Measure', 'end').click()
    await page.keyboard.type('someday')
    await page.keyboard.press('Enter')
    await expect(cell(page, 'Measure', 'end').locator('input:not([type="date"])')).toHaveAttribute('aria-invalid', 'true')
    await page.keyboard.press('Escape')
    expect((await nodeOf(page, 'Measure'))?.end).toBe(dayIn(12))
  })

  test('a date cell’s calendar picks a day; a date that does not read says why under the cell, and in a notice when it is left', async ({ page }) => {
    await openMap(page)
    // Pointed at, the cell shows its calendar: it opens the cell with the browser's date picker beside the field.
    await cell(page, 'Agree', 'start').hover()
    await cell(page, 'Agree', 'start').getByRole('button', { name: 'Pick Start of Agree' }).click()
    await expect(cell(page, 'Agree', 'start').locator('input[aria-label="Start of Agree"]')).toBeFocused()
    await cell(page, 'Agree', 'start').locator('input[type="date"]').fill(dayIn(9), { force: true })
    await stored(async () => (await nodeOf(page, 'Agree'))?.start).toBe(dayIn(9))
    expect(await newestUndoStep(page)).toBe('Set the dates of “Agree”')
    await expect(cell(page, 'Agree', 'start')).toBeFocused()
    // Alt+↓ opens it from the keyboard; Esc leaves the cell as it was.
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Alt+ArrowDown')
    await expect(cell(page, 'Agree', 'end').locator('input[type="date"]')).toHaveCount(1)
    await page.keyboard.press('Escape')
    // A task's dates are its task's: no calendar.
    await cell(page, 'Book', 'start').hover()
    await expect(cell(page, 'Book', 'start').getByRole('button')).toHaveCount(0)

    // What does not read is said under the cell; left by a click elsewhere, a notice says so and the date stays.
    await cell(page, 'Measure', 'end').click()
    await page.keyboard.type('5')
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-grid-cell-assist]')).toHaveText('Not a date. Try 2w, fri, 1/18 or Jan 18.')
    await cell(page, 'Agree', 'c:c1').click()
    await expect(page.getByText('Couldn’t read “5” as a date. Try 2w, fri, 1/18 or Jan 18.')).toBeVisible()
    expect((await nodeOf(page, 'Measure'))?.end).toBe(dayIn(12))
  })

  test('a task item’s dates are its task’s, shown and read-only', async ({ page }) => {
    await openMap(page)
    const start = cell(page, 'Book', 'start')
    await expect(start).not.toHaveText('')
    await expect(start).toHaveAttribute('aria-readonly', 'true')
    const before = await start.textContent()
    await start.click()
    await page.keyboard.type('fri')
    await page.keyboard.press('Enter')
    await expect(start.locator('input')).toHaveCount(0)
    await expect(start).toHaveText(before ?? '')
    expect((await nodeOf(page, 'Book'))?.start).toBeUndefined()
  })
})

test.describe('the built-in columns', () => {
  test('any column but Item hides and comes back from a mark where it was or any header’s menu, what it holds kept; Item, Start and End are renamed; a box with no dates starts without them', async ({ page }) => {
    await openMap(page)
    const heads = grid(page).locator('thead th')
    const head = (key: string) => grid(page).locator(`[data-grid-head="${key}"]`)
    await head('end').click()
    await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText(['Rename', 'Sort ascending', 'Sort descending', 'Column width…', 'Reset width', 'Hide column', 'Show “Status”', 'Show “Type”'])
    await page.getByRole('menuitem', { name: 'Hide column' }).click()
    await expect(heads).toHaveText(['Item', 'Start', 'Owner', 'Cost', ''])
    expect(await newestUndoStep(page)).toBe('Hid column “End” of “Plan”')
    expect((await nodeOf(page, 'Measure'))?.end).toBe(dayIn(12))
    // The heading row spans what is drawn, and Tab from the last date goes on to the added columns.
    await expect(page.locator('[data-grid-heading="Inner"] > td').first()).toHaveAttribute('colspan', '2')
    await cell(page, 'Agree', 'start').click()
    await page.keyboard.press('Tab')
    await expect(cell(page, 'Agree', 'c:c1')).toBeFocused()
    await head('start').click()
    await page.getByRole('menuitem', { name: 'Hide column' }).click()
    await expect(heads).toHaveText(['Item', 'Owner', 'Cost', ''])
    await page.locator('[data-canvas-item="Agree"] [data-map-words]').click()
    await page.keyboard.press('Tab')
    await expect(cell(page, 'Agree', 'c:c1')).toBeFocused()
    // An added column hides from its own menu; its cells stay.
    await grid(page).locator('th[data-grid-column="c1"]').click({ position: { x: 12, y: 10 } })
    await page.getByRole('menuitem', { name: 'Hide column' }).click()
    await expect(heads).toHaveText(['Item', 'Cost', ''])
    await stored(async () => (await nodeOf(page, 'Plan'))?.columns?.find((c) => c.id === 'c1')?.hidden).toBe(true)
    // A mark where they were, on Cost's left edge, names them; any header's menu offers them too.
    const mark = grid(page).locator('th[data-grid-column="c2"] [data-grid-hidden]')
    await expect(mark).toHaveAttribute('aria-label', 'Show Start, End, Owner')
    // Under the table, how many are hidden: by keyboard too, it opens the list of them.
    const count = page.locator('[data-grid-hidden-count]').first()
    await expect(count).toHaveText('3 hidden')
    await expect(count).toHaveAccessibleName('3 hidden columns: Start, End, Owner')
    await page.locator('[data-grid-add-row="Plan"]').focus()
    await page.keyboard.press('Tab')
    await expect(count).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('menu', { name: 'Hidden columns' }).getByRole('menuitem')).toHaveText(['Start', 'End', 'Owner', 'Show all 3'])
    await page.getByRole('menuitem', { name: 'Show Owner' }).click()
    await expect(heads).toHaveText(['Item', 'Owner', 'Cost', ''])
    await expect(count).toHaveText('2 hidden')
    expect(await newestUndoStep(page)).toBe('Showed column “Owner” of “Plan”')
    await page.keyboard.press('Control+z')
    await expect(count).toHaveText('3 hidden')
    await head('item').click()
    await page.getByRole('menuitem', { name: 'Show hidden column' }).click()
    await expect(page.getByRole('menuitem', { name: 'Owner', exact: true })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Show all 3' })).toBeVisible()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
    await mark.click()
    await expect(heads).toHaveText(['Item', 'Start', 'End', 'Owner', 'Cost', ''])
    expect(await newestUndoStep(page)).toBe('Showed columns “Start”, “End”, “Owner” of “Plan”')
    await stored(async () => (await nodeOf(page, 'Plan'))?.hiddenColumns).toEqual([])
    await page.keyboard.press('Control+z')
    await expect(heads).toHaveText(['Item', 'Cost', ''])
    // One column left out, by its name; after the last drawn column the mark sits before the +.
    await page.keyboard.press('Control+z')
    await expect(heads).toHaveText(['Item', 'Owner', 'Cost', ''])
    // Several left out side by side: the menu shows one of them alone, by its name.
    await head('item').click()
    await page.getByRole('menuitem', { name: 'Show hidden column' }).click()
    await page.getByRole('menuitem', { name: 'End', exact: true }).click()
    await expect(heads).toHaveText(['Item', 'End', 'Owner', 'Cost', ''])
    expect(await newestUndoStep(page)).toBe('Showed column “End” of “Plan”')
    await head('item').click()
    await page.getByRole('menuitem', { name: 'Show “Start”' }).click()
    await expect(heads).toHaveText(['Item', 'Start', 'End', 'Owner', 'Cost', ''])
    await grid(page).locator('th[data-grid-column="c2"]').click({ position: { x: 12, y: 10 } })
    await page.getByRole('menuitem', { name: 'Hide column' }).click()
    await expect(grid(page).locator('thead th').last().locator('[data-grid-hidden]')).toHaveAttribute('aria-label', 'Show Cost')
    await head('item').click()
    await page.getByRole('menuitem', { name: 'Show “Cost”' }).click()
    await expect(heads).toHaveText(['Item', 'Start', 'End', 'Owner', 'Cost', ''])
    await expect(grid(page).locator('[data-grid-hidden]')).toHaveCount(0)
    await expect(count).toHaveCount(0)

    // A double-click, or Rename, names a built-in column for this table; blank gives it its own name back.
    await head('start').dblclick()
    await page.keyboard.type('Opens')
    await page.keyboard.press('Enter')
    await head('item').click()
    await page.getByRole('menuitem', { name: 'Rename' }).click()
    await page.keyboard.type('Job')
    await page.keyboard.press('Enter')
    await expect(heads).toHaveText(['Job', 'Opens', 'End', 'Owner', 'Cost', ''])
    await stored(async () => (await nodeOf(page, 'Plan'))?.columnNames).toEqual({ start: 'Opens', item: 'Job' })
    await cell(page, 'Agree', 'start').hover()
    await expect(cell(page, 'Agree', 'start').getByRole('button', { name: 'Pick Opens of Agree' })).toBeVisible()
    await head('start').dblclick()
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Enter')
    await expect(heads).toHaveText(['Job', 'Start', 'End', 'Owner', 'Cost', ''])

    // A box with no date in it is shown as a table without the date columns.
    await menu(page, header(page, 'Other'), 'Show as', 'Table')
    await expect(grid(page, 'Other').locator('thead th')).toHaveText(['Item', ''])
    await stored(async () => (await nodeOf(page, 'Other'))?.hiddenColumns).toEqual(['start', 'end'])
    // Nothing is kept from view, so nothing is said of them.
    await expect(page.locator('[data-grid-hidden-count]')).toHaveCount(0)
  })
})

test.describe('the canvas with a grid', () => {
  test('a line made onto a row lands on its item, and is drawn', async ({ page }) => {
    await openMap(page)
    await page.locator('[data-canvas-note="Note"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Connect', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Connect to…' }).click()
    await cell(page, 'Agree', 'c:c1').click()
    await stored(async () => (await storedMap(page)).links.map((l) => [l.from, l.to])).toEqual([['Note', 'Agree']])
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-map-link]:not([hidden])')).toHaveCount(1)
    // Its end is at the row's item, inside the grid.
    const box = await grid(page).boundingBox()
    const end = await page.locator('[data-map-link] [data-end]').first().boundingBox()
    expect(box && end && end.y > box.y && end.y < box.y + box.height).toBe(true)
  })

  test('a row dragged out to another part takes its cells with it', async ({ page }) => {
    await openMap(page)
    // Taken by its words (the type glyph beside them is a button of its own, its target 20px wide).
    const from = await page.locator('[data-map-words="Measure"]').boundingBox()
    const to = await page.locator('[data-canvas-item="Lone"]').boundingBox()
    if (!from || !to) throw new Error('not drawn')
    await drag(page, { x: from.x + from.width / 2, y: from.y + from.height / 2 }, { x: to.x + 40, y: to.y + to.height - 2 })
    await stored(async () => (await nodeOf(page, 'Measure'))?.parentId).toBe('Other')
    expect(await cellsOf(page, 'Measure')).toEqual({ c1: 'Me', c2: '2 days' })
    await expect(cell(page, 'Measure', 'c:c1')).toHaveCount(0)
  })

  test('a right-click on a row opens its item’s menu; Save picture draws the grid without a fault', async ({ page }, info) => {
    await openMap(page)
    await cell(page, 'Agree', 'c:c2').click({ button: 'right' })
    await expect(page.getByRole('menu', { name: 'Item Agree' })).toBeVisible()
    await page.keyboard.press('Escape')
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const download = page.waitForEvent('download')
    await page.locator('[data-map-tab="1"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Save picture' }).click()
    const path = info.outputPath('grid.png')
    await (await download).saveAs(path)
    expect(readFileSync(path).subarray(1, 4).toString('latin1')).toBe('PNG')
    expect(errors).toEqual([])
  })
})

test.describe('add row and resizable columns', () => {
  test('Add row works on open and empty tables, appends after the last branch, and canceling a blank row leaves no debris', async ({ page }) => {
    await openMap(page)
    const addRow = page.locator('[data-grid-add-row="Plan"]')
    await expect(addRow).toBeVisible()
    await expect(addRow).toHaveAccessibleName('Add row')
    await addRow.click()
    const blank = page.locator('[data-canvas-box="Plan"] textarea[data-canvas-field]')
    await expect(blank).toBeFocused()
    // Canceling an untouched blank row removes it without leaving an undo step.
    await page.keyboard.press('Escape')
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.parentId === 'Plan').map((n) => n.id))
      .toEqual(['Measure', 'Agree', 'Book', 'Inner'])
    expect(await newestUndoStep(page)).toBeNull()

    // Keyboard activation appends a direct child after the last branch (Inner) and focuses Item.
    await addRow.focus()
    await page.keyboard.press('Enter')
    await page.keyboard.type('Trailing')
    await page.keyboard.press('Escape')
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.parentId === 'Plan').sort((a, b) => a.order - b.order).map((n) => n.text))
      .toEqual(['Measure', 'Agree', 'Book', 'Inner', 'Trailing'])

    // Works on an empty table too.
    await menu(page, header(page, 'Other'), 'Show as', 'Table')
    await page.locator('[data-canvas-item="Lone"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Remove' }).click()
    await expect(grid(page, 'Other').locator('tbody tr')).toHaveCount(0)
    await page.locator('[data-grid-add-row="Other"]').click()
    await page.keyboard.type('First empty row')
    await page.keyboard.press('Escape')
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.parentId === 'Other').map((n) => n.text))
      .toEqual(['First empty row'])
  })

  test('a blank new row takes back only its own step: once another step followed, leaving it undoes nothing', async ({ page }) => {
    await openMap(page)
    await page.locator('[data-grid-add-row="Plan"]').click()
    const blank = page.locator('[data-canvas-box="Plan"] textarea[data-canvas-field]')
    await expect(blank).toBeFocused()
    // Still blank, the row is moved up past the box inside the table: a step of its own.
    await page.keyboard.press('Alt+Shift+ArrowUp')
    const rows = async () => (await storedMap(page)).nodes.filter((n) => n.parentId === 'Plan').sort((a, b) => a.order - b.order).map((n) => n.text)
    await stored(rows).toEqual(['Measure', 'Agree', 'Book', '', 'Inner'])
    const moved = await newestUndoStep(page)
    expect(moved).not.toBe('Added item')
    // A press on the empty canvas leaves the row: the move stays, and so does its step.
    await page.mouse.click(1300, 300)
    await expect(blank).toHaveCount(0)
    await stored(rows).toEqual(['Measure', 'Agree', 'Book', '', 'Inner'])
    expect(await newestUndoStep(page)).toBe(moved)
  })

  test('columns resize by drag at zoom, Esc cancels, double-click fits, keyboard menu sets width, and widths survive reorder, rename, List/Table and reload', async ({ page }) => {
    await openMap(page)
    // Pan Plan near the center of the viewport, then zoom to 150% (100 -> 110 -> 125 -> 150).
    await page.keyboard.down('Space')
    await drag(page, { x: 200, y: 200 }, { x: 600, y: 400 })
    await page.keyboard.up('Space')
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Zoom in' }).click()
    await expect(page.locator('[data-canvas-zoom-value]')).toHaveText('150%')
    const itemHead = grid(page).locator('th[data-grid-head="item"]')
    const beforeW = await itemHead.evaluate((el: HTMLElement) => el.offsetWidth)
    const handle = grid(page).locator('[data-grid-resize="item"]')
    const hBox = await handle.boundingBox()
    if (!hBox) throw new Error('no resize handle')
    expect(hBox.x).toBeGreaterThan(0)
    expect(hBox.y).toBeGreaterThan(0)

    // Esc mid-drag cancels without writing.
    await page.mouse.move(hBox.x + hBox.width / 2, hBox.y + hBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(hBox.x + 120, hBox.y + hBox.height / 2, { steps: 5 })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    expect((await nodeOf(page, 'Plan'))?.columnWidths).toBeUndefined()

    // Drag to commit width at 150% zoom.
    await drag(page, { x: hBox.x + hBox.width / 2, y: hBox.y + hBox.height / 2 }, { x: hBox.x + hBox.width / 2 + 90, y: hBox.y + hBox.height / 2 })
    await stored(async () => (await nodeOf(page, 'Plan'))?.columnWidths?.item).toBe(Math.min(600, Math.max(100, Math.round(beforeW + 60))))

    // Keyboard width popover on an added column + survive reorder, rename, List -> Table and reload.
    await grid(page).getByRole('button', { name: 'Column Owner' }).click()
    await page.getByRole('menuitem', { name: 'Column width…' }).click()
    const widthInput = page.getByRole('textbox', { name: 'Width of Owner' })
    await expect(widthInput).toBeFocused()
    await widthInput.fill('190')
    await page.keyboard.press('Enter')
    await stored(async () => (await nodeOf(page, 'Plan'))?.columns?.find((c) => c.id === 'c1')?.width).toBe(190)

    await grid(page).getByRole('button', { name: 'Column Owner' }).click()
    await page.getByRole('menuitem', { name: 'Move right' }).click()
    await grid(page).getByRole('button', { name: 'Column Owner' }).click()
    await page.getByRole('menuitem', { name: 'Rename' }).click()
    await page.keyboard.type('Lead')
    await page.keyboard.press('Enter')
    await menu(page, header(page, 'Plan'), 'Show as', 'Box')
    await menu(page, header(page, 'Plan'), 'Show as', 'Table')
    await page.reload()
    await page.locator('[data-map-canvas]').waitFor()
    await stored(async () => (await nodeOf(page, 'Plan'))?.columns?.find((c) => c.id === 'c1')?.width).toBe(190)
    expect((await nodeOf(page, 'Plan'))?.columnWidths?.item).toBeDefined()

    // A double-click on the handle fits the column to its widest content: the width it had with none of its own.
    await grid(page).locator('[data-grid-resize="item"]').dblclick()
    await stored(async () => (await nodeOf(page, 'Plan'))?.columnWidths?.item).toBe(Math.max(100, beforeW))
  })

  test('a double-click on a column’s grip fits it to its widest cell, past the cap a name has without a width', async ({ page }) => {
    await openMap(page)
    await grid(page).locator('tr[data-grid-row="Agree"] [data-map-words]').click()
    await page.keyboard.press('End')
    await page.keyboard.type(' on the order of the stalls, the tables and the signs along the path')
    await page.keyboard.press('Escape')
    const shown = grid(page).locator('tr[data-grid-row="Agree"] [data-map-words]')
    const cut = () => shown.evaluate((el: HTMLElement) => el.scrollWidth > el.clientWidth)
    await expect.poll(cut).toBe(true)
    await grid(page).locator('[data-grid-resize="item"]').dblclick()
    await stored(async () => (await nodeOf(page, 'Plan'))?.columnWidths?.item ?? 0).toBeGreaterThan(340)
    await expect.poll(cut).toBe(false)
    expect(await newestUndoStep(page)).toBe('Resized column “Item”')
    // An added column fits too, to its header when its cells are shorter.
    await grid(page).locator('[data-grid-resize="c:c2"]').dblclick()
    const costW = await grid(page).locator('th[data-grid-column="c2"]').evaluate((el: HTMLElement) => el.offsetWidth)
    await stored(async () => (await nodeOf(page, 'Plan'))?.columns?.find((c) => c.id === 'c2')?.width).toBe(Math.max(72, costW))
  })

  test('Column width… holds the keyboard: Tab goes round its controls, Esc on a button closes it, the keys back on the page', async ({ page }) => {
    await openMap(page)
    await grid(page).getByRole('button', { name: 'Column Owner' }).click()
    await page.getByRole('menuitem', { name: 'Column width…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Width of Owner' })
    const field = dialog.getByRole('textbox', { name: 'Width of Owner' })
    await expect(field).toBeFocused()
    // No width is set yet, so Reset is off: Tab goes to Apply and round to the field, never out to the canvas.
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('button', { name: 'Apply' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(field).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(dialog.getByRole('button', { name: 'Apply' })).toBeFocused()
    // Esc there closes it as Esc in the field does: nothing is written, and the page has the keys.
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Maps' })).toBeFocused()
    expect((await nodeOf(page, 'Plan'))?.columns?.find((c) => c.id === 'c1')?.width).toBeUndefined()
  })
})
