import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { drag, newestUndoStep, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Bulk table editing on the Canvas, in a real browser: rectangular range
 * selection by drag and Shift+Click / Shift+Arrows with visible anchor and
 * range; fill one value; set an option across rows with dependent board
 * updating; range clear restoring inherited formulas without deleting rows
 * or touching folded descendants; Excel TSV paste (CRLF, blank cells,
 * trailing newline, single value across selection, block from active cell);
 * Maps-to-Maps copy/paste preserving explicit formulas; validation refusal
 * without partial writes; and single-step undo.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

function sample(taskId: number): MapNode[] {
  return [
    {
      id: 'T1', parentId: null, order: 0, role: 'part', text: 'Ideas', at: { x: 40, y: 40 }, form: 'grid',
      columns: [
        { id: 'c1', name: 'Impact' },
        { id: 'c2', name: 'Effort' },
        { id: 'c3', name: 'Score', formula: '=Impact * 2' },
        { id: 'c4', name: 'Stage', options: ['Draft', 'Ready', 'Done'] },
      ],
    },
    { id: 'A', parentId: 'T1', order: 0, role: 'item', text: 'Alpha', folded: true, cells: { c1: '2', c2: '1', c3: '99', c4: 'Draft' } },
    { id: 'A_sub', parentId: 'A', order: 0, role: 'item', text: 'Hidden', cells: { c1: '77', c4: 'Draft' } },
    { id: 'B', parentId: 'T1', order: 1, role: 'item', text: 'Beta', cells: { c1: '3', c2: '2', c3: '=Impact + Effort', c4: 'Draft' } },
    { id: 'H', parentId: 'T1', order: 2, role: 'part', text: 'Group' },
    { id: 'C', parentId: 'H', order: 0, role: 'item', text: 'Gamma', taskId, cells: { c1: '4', c2: '3', c4: 'Ready' } },
    {
      id: 'T2', parentId: null, order: 1, role: 'part', text: 'Copy target', at: { x: 40, y: 380 }, form: 'grid',
      columns: [
        { id: 'd1', name: 'Impact' },
        { id: 'd2', name: 'Effort' },
        { id: 'd3', name: 'Score' },
      ],
    },
    { id: 'X', parentId: 'T2', order: 0, role: 'item', text: 'Xray', cells: { d1: '10', d2: '5' } },
    { id: 'Y', parentId: 'T2', order: 1, role: 'item', text: 'Yankee', cells: { d1: '20', d2: '4' } },
    {
      id: 'B1', parentId: null, order: 2, role: 'board', text: 'Stage board', at: { x: 820, y: 40 },
      reads: 'T1', board: { lanes: 'c4', rows: 'none' },
    },
  ]
}

async function openMap(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await seedTaskList(page, { tasks: [{ title: 'Gamma', doInDays: 3, dueInDays: 7 }] })
  const { todos } = await readStores(page, ['todos'])
  const taskId = Number(todos?.find((t) => t.title === 'Gamma')?.id)
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Scoring', sortOrder: 0, view: 'canvas', nodes: sample(taskId), links: [], createdAt: AT, modifiedAt: AT }] },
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
const cell = (page: Page, row: string, col: string) => page.locator(`tr[data-grid-row="${row}"] > td[data-grid-cell="${col}"]`)

/** Dispatches a synthetic paste event carrying plain text (and optional custom Maps MIME) on the focused cell. */
async function pasteOnFocused(page: Page, plain: string, mimePayload?: string): Promise<void> {
  await page.evaluate(({ text, mime }) => {
    const dt = new DataTransfer()
    dt.setData('text/plain', text)
    if (mime) dt.setData('application/x-todo2-map-cells', mime)
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
    document.activeElement?.dispatchEvent(ev)
  }, { text: plain, mime: mimePayload })
}

/** Dispatches a synthetic copy event on the focused cell and returns plain + Maps MIME payloads. */
async function copyFromFocused(page: Page): Promise<{ plain: string; mime: string }> {
  return page.evaluate(() => {
    const dt = new DataTransfer()
    const ev = new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true })
    document.activeElement?.dispatchEvent(ev)
    return {
      plain: dt.getData('text/plain'),
      mime: dt.getData('application/x-todo2-map-cells'),
    }
  })
}

test.describe('bulk table editing', () => {
  test('drag & Shift selection, fill, multi-row option set with live board update, clear without deleting rows, and one undo step', async ({ page }) => {
    await openMap(page)

    // Drag across Impact of Alpha and Beta.
    const a1 = await cell(page, 'A', 'c:c1').boundingBox()
    const b1 = await cell(page, 'B', 'c:c1').boundingBox()
    if (!a1 || !b1) throw new Error('cells not drawn')
    await drag(page, { x: a1.x + a1.width / 2, y: a1.y + a1.height / 2 }, { x: b1.x + b1.width / 2, y: b1.y + b1.height / 2 })
    await expect(cell(page, 'A', 'c:c1')).toHaveAttribute('data-grid-range-anchor', '')
    await expect(cell(page, 'A', 'c:c1')).toHaveAttribute('data-grid-in-range', '')
    await expect(cell(page, 'B', 'c:c1')).toHaveAttribute('data-grid-in-range', '')
    await expect(page.locator('[data-grid-bulk-bar]')).toContainText('2 cells')

    // Fill both cells with "5" in one undo step; folded child A_sub must stay untouched.
    await page.locator('[data-grid-bulk-bar]').getByRole('button', { name: 'Fill…' }).click()
    await page.getByRole('textbox', { name: 'Fill 2 cells' }).fill('5')
    await page.keyboard.press('Enter')
    await stored(() => cellsOf(page, 'A')).toMatchObject({ c1: '5' })
    await stored(() => cellsOf(page, 'B')).toMatchObject({ c1: '5' })
    expect((await cellsOf(page, 'A_sub')).c1).toBe('77')
    expect(await newestUndoStep(page)).toBe('Filled 2 cells')

    // Single undo restores both rows together.
    await page.keyboard.press('Control+z')
    await stored(() => cellsOf(page, 'A')).toMatchObject({ c1: '2' })
    await stored(() => cellsOf(page, 'B')).toMatchObject({ c1: '3' })

    // Select Stage across Alpha and Beta with Shift+ArrowDown and set option to Done; dependent board updates.
    await cell(page, 'A', 'c:c4').click()
    await page.keyboard.press('Shift+ArrowDown')
    await expect(page.locator('[data-grid-bulk-bar]')).toContainText('Set Stage…')
    await page.locator('[data-grid-bulk-bar]').getByRole('button', { name: 'Set Stage…' }).click()
    await page.getByRole('menuitem', { name: 'Done', exact: true }).click()
    await stored(() => cellsOf(page, 'A')).toMatchObject({ c4: 'Done' })
    await stored(() => cellsOf(page, 'B')).toMatchObject({ c4: 'Done' })
    expect((await cellsOf(page, 'A_sub')).c4).toBe('Draft')
    const doneLane = page.locator('[data-map-board="B1"] [data-board-cell="Done"]')
    await expect(doneLane).toContainText('Alpha')
    await expect(doneLane).toContainText('Beta')

    // Range clear on Score overrides restores column formula and never deletes rows.
    await cell(page, 'A', 'c:c3').click()
    await cell(page, 'B', 'c:c3').click({ modifiers: ['Shift'] })
    await page.keyboard.press('Delete')
    await stored(async () => (await cellsOf(page, 'A')).c3).toBeUndefined()
    await stored(async () => (await cellsOf(page, 'B')).c3).toBeUndefined()
    await expect(cell(page, 'A', 'c:c3')).toHaveText('4')
    await expect(cell(page, 'B', 'c:c3')).toHaveText('6')
    await expect(page.locator('[data-grid="T1"] tbody tr')).toHaveCount(4)
  })

  test('Excel TSV paste (CRLF, blanks, trailing newline, single-value fill, block paste), Maps-to-Maps formula copy, and strict validation', async ({ page }) => {
    await openMap(page)

    // Paste 2x2 Excel block (CRLF + blank + trailing newline) starting at active cell A / Impact.
    await cell(page, 'A', 'c:c1').click()
    await pasteOnFocused(page, '6\t\r\n8\t5\r\n')
    await stored(() => cellsOf(page, 'A')).toMatchObject({ c1: '6' })
    expect((await cellsOf(page, 'A')).c2).toBeUndefined()
    await stored(() => cellsOf(page, 'B')).toMatchObject({ c1: '8', c2: '5' })
    expect(await newestUndoStep(page)).toBe('Pasted 4 cells')

    // Single pasted value fills a multi-cell selection.
    await cell(page, 'A', 'c:c2').click()
    await page.keyboard.press('Shift+ArrowDown')
    await pasteOnFocused(page, '9\r\n')
    await stored(() => cellsOf(page, 'A')).toMatchObject({ c2: '9' })
    await stored(() => cellsOf(page, 'B')).toMatchObject({ c2: '9' })

    // Copy Score range from T1 (A=manual 99, B=explicit formula =Impact + Effort -> displayed 17)
    // and paste into compatible table T2: displayed TSV for plain interchange, explicit formula preserved in T2!
    await cell(page, 'A', 'c:c3').click()
    await page.keyboard.press('Shift+ArrowDown')
    const copied = await copyFromFocused(page)
    expect(copied.plain).toBe('99\n17')
    expect(copied.mime).toContain('=Impact + Effort')

    await cell(page, 'X', 'c:d3').click()
    await pasteOnFocused(page, copied.plain, copied.mime)
    await stored(() => cellsOf(page, 'X')).toMatchObject({ d3: '99' })
    await stored(() => cellsOf(page, 'Y')).toMatchObject({ d3: '=Impact + Effort' })
    await expect(cell(page, 'Y', 'c:d3')).toHaveText('24')

    // Validation refusals leave document unchanged (no partial writes).
    const notice = page.locator('[data-snackbar-live]')
    await cell(page, 'A', 'c:c4').click()
    await pasteOnFocused(page, 'Done\r\nBogusOption\r\n')
    await expect(notice).toContainText('isn’t an option')
    expect((await cellsOf(page, 'A')).c4).toBe('Draft')

    // Protected task date refusal.
    await cell(page, 'C', 'start').click()
    await pasteOnFocused(page, '2026-12-20\r\n')
    await expect(notice).toContainText('linked task')
    expect((await nodeOf(page, 'C'))?.start).toBeUndefined()

    // Unsupported external formula refused instead of blanking.
    await cell(page, 'A', 'c:c1').click()
    await pasteOnFocused(page, '=VLOOKUP(A1,B1:C2,2,FALSE)\r\n')
    await expect(notice).toContainText('Unsupported formula')
    expect((await cellsOf(page, 'A')).c1).toBe('6')
  })

  test('spreadsheet rows pasted past the last row, or into the Item column, make rows; one undo step; a date that does not read writes nothing', async ({ page }) => {
    await openMap(page)
    const rowsOf = async (table: string) => (await storedMap(page)).nodes.filter((n) => n.parentId === table).sort((a, b) => a.order - b.order).map((n) => [n.text, n.cells?.d1 ?? '', n.cells?.d2 ?? ''])
    const seeded = [['Xray', '10', '5'], ['Yankee', '20', '4']]
    await cell(page, 'Y', 'c:d1').click()
    await pasteOnFocused(page, '1\t2\r\n3\t4\r\n5\t6\r\n')
    await stored(() => rowsOf('T2')).toEqual([['Xray', '10', '5'], ['Yankee', '1', '2'], ['', '3', '4'], ['', '5', '6']])
    await expect(page.locator('[data-snackbar-live]')).toContainText('Pasted 6 cells (2 rows added)')
    await page.keyboard.press('ControlOrMeta+z')
    await stored(() => rowsOf('T2')).toEqual(seeded)

    await page.locator('[data-canvas-item="X"] [data-map-words]').click()
    await pasteOnFocused(page, 'Oak\t\t\t7\t8\r\nElm\tsoonish\t\t9\r\n')
    await expect(page.locator('[data-snackbar-live]')).toContainText('Invalid date “soonish”')
    expect(await rowsOf('T2')).toEqual(seeded)
    await pasteOnFocused(page, 'Oak\t\t\t7\t8\r\nElm\t\t\t9\r\n')
    await stored(() => rowsOf('T2')).toEqual([['Xray', '10', '5'], ['Oak', '7', '8'], ['Elm', '9', ''], ['Yankee', '20', '4']])
    await expect(page.locator('textarea:focus')).toHaveValue('Elm')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.keyboard.press('ControlOrMeta+z')
    await stored(() => rowsOf('T2')).toEqual(seeded)
  })

  test('Fill… holds the keyboard: Tab goes round its controls, and closed or filled the focus is back on the range’s cell', async ({ page }) => {
    await openMap(page)
    await cell(page, 'A', 'c:c1').click()
    await page.keyboard.press('Shift+ArrowDown')
    const bar = page.locator('[data-grid-bulk-bar]')
    await expect(bar).toContainText('2 cells')
    await bar.getByRole('button', { name: 'Fill…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Fill 2 cells' })
    const field = dialog.getByRole('textbox', { name: 'Fill 2 cells' })
    await expect(field).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('button', { name: 'Fill', exact: true })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(field).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(dialog.getByRole('button', { name: 'Fill', exact: true })).toBeFocused()

    // Esc on a button closes it and writes nothing: the range is still selected, its first cell has the focus.
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(cell(page, 'A', 'c:c1')).toBeFocused()
    await expect(bar).toContainText('2 cells')
    expect((await cellsOf(page, 'A')).c1).toBe('2')

    // Filled with Enter, the same: the next key is the table's (Delete clears the range it filled).
    await bar.getByRole('button', { name: 'Fill…' }).click()
    await field.fill('7')
    await page.keyboard.press('Enter')
    await stored(() => cellsOf(page, 'B')).toMatchObject({ c1: '7' })
    await expect(cell(page, 'A', 'c:c1')).toBeFocused()
    await page.keyboard.press('Delete')
    await stored(async () => [(await cellsOf(page, 'A')).c1, (await cellsOf(page, 'B')).c1]).toEqual([undefined, undefined])
  })

  test('a Maps clipboard payload that does not read is passed over: the plain text is pasted', async ({ page }) => {
    await openMap(page)
    await cell(page, 'X', 'c:d3').click()
    await page.keyboard.press('Shift+ArrowDown')
    // Its cells are another text's, one formula is no formula, and it carries a date that is no day.
    const bad = JSON.stringify({ version: 1, tsv: '1\n2', cells: [[{ displayed: '1', formula: 42 }], [{ displayed: '9', dateIso: 'soon' }]] })
    await pasteOnFocused(page, '1\r\n2\r\n', bad)
    await stored(async () => [(await cellsOf(page, 'X')).d3, (await cellsOf(page, 'Y')).d3]).toEqual(['1', '2'])
    expect(await newestUndoStep(page)).toBe('Pasted 2 cells')
    // Not even JSON: the same.
    await pasteOnFocused(page, '3\r\n4\r\n', '{"version":1,')
    await stored(async () => [(await cellsOf(page, 'X')).d3, (await cellsOf(page, 'Y')).d3]).toEqual(['3', '4'])
  })
})
