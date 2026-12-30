import { expect, test, type Locator, type Page } from '@playwright/test'
import { newestUndoStep } from './fixtures/workspace'
import { cell, columnMenu, columnOf, openTableMap, stored, tableBox, tableItem, tableNodes } from './fixtures/maps-table'
import type { MapGridColumn, MapNode } from '../src/models/maps/map-doc'

/**
 * A table column's colors, in a real browser: Color rules… in the column's
 * menu; rules on a column with options and on a column of numbers, the
 * first that fits coloring a cell; a scale from the column's lowest to its
 * highest; the tint a colored cell is drawn with, its words unchanged.
 */

const GREEN = '#4fb286'
const BLUE = '#5b8def'
const AMBER = '#e9a23b'
const ROSE = '#e07a9a'

const COLUMNS: MapGridColumn[] = [{ id: 'c1', name: 'Shelf', options: ['Top', 'Middle', 'Floor'] }, { id: 'c2', name: 'Weight' }, { id: 'c3', name: 'Kind' }]

function rows(): MapNode[] {
  return [
    tableBox('Cold', 'Crates', 0, { c2: '=sum(Weight)' }),
    tableItem('Plums', 'Cold', 0, { c1: 'Top', c2: '20', c3: 'fruit' }),
    tableItem('Pears', 'Cold', 1, { c1: 'Floor', c2: '3', c3: 'fruit' }),
    tableBox('Dry', 'Crates', 1),
    tableItem('Tins', 'Dry', 0, { c1: 'top', c2: '41', c3: 'metal' }),
    tableItem('Jars', 'Dry', 1, { c1: 'Attic', c2: '12', c3: 'glass' }),
    tableItem('Lids', 'Crates', 2, { c2: '7', c3: 'metal' }),
  ]
}

const colorsOf = async (page: Page, columnId: string) => (await columnOf(page, columnId))?.colors ?? null
const dialog = (page: Page, column: string) => page.getByRole('dialog', { name: `Color rules of column ${column}` })
/** The color a cell is tinted with (the rule's or the scale's own), or null. */
const tint = (c: Locator) => c.getAttribute('data-grid-tint')
const tints = async (page: Page, columnId: string, rowIds: string[]) => Promise.all(rowIds.map((r) => tint(cell(page, r, columnId))))
const style = (c: Locator, property: 'backgroundColor' | 'color') => c.evaluate((el, p) => getComputedStyle(el)[p], property)
const ITEMS = ['Plums', 'Pears', 'Tins', 'Jars', 'Lids']

/** The red, green and blue of a computed color (`rgb(…)`, `rgba(…)` or `color(srgb …)`), 0 to 255, and its alpha. */
function channels(color: string): { rgb: number[]; alpha: number } {
  const numbers = (color.match(/-?\d*\.?\d+(e-?\d+)?/g) ?? []).map(Number)
  const scale = color.startsWith('color(') ? 255 : 1
  return { rgb: numbers.slice(0, 3).map((n) => n * scale), alpha: numbers[3] ?? 1 }
}

test.describe('Color rules…', () => {
  test('a rule on a column with options: its value is picked from them, and the cells that hold it are tinted', async ({ page }) => {
    await openTableMap(page, tableNodes(COLUMNS, rows()))
    expect(await tints(page, 'c1', ITEMS)).toEqual([null, null, null, null, null])
    await columnMenu(page, 'Shelf', 'Color rules…')
    const d = dialog(page, 'Shelf')
    await expect(d.getByRole('tab', { name: 'Rules' })).toHaveAttribute('aria-selected', 'true')

    // The first rule is on the first option, the second on the next.
    await d.getByRole('button', { name: 'Add a rule' }).click()
    await stored(() => colorsOf(page, 'c1')).toEqual({ kind: 'rules', rules: [{ test: 'is', value: 'Top', color: GREEN }] })
    expect(await newestUndoStep(page)).toBe('Changed the colors of column “Shelf”')
    await d.getByRole('button', { name: 'Add a rule' }).click()
    await d.getByRole('button', { name: 'Value of rule 2' }).click()
    await expect(page.getByRole('menuitemradio')).toHaveText(['Top', 'Middle', 'Floor'])
    await page.getByRole('menuitemradio', { name: 'Floor' }).click()
    await d.getByRole('button', { name: 'Color of rule 2' }).click()
    await d.getByRole('radio', { name: 'Rose' }).click()
    await stored(() => colorsOf(page, 'c1')).toEqual({ kind: 'rules', rules: [{ test: 'is', value: 'Top', color: GREEN }, { test: 'is', value: 'Floor', color: ROSE }] })

    // The cells follow as each change is made: “top” is Top; “Attic” and the blank fit no rule.
    expect(await tints(page, 'c1', ITEMS)).toEqual([GREEN, ROSE, GREEN, null, null])
    await page.keyboard.press('Escape')
    await expect(d).toHaveCount(0)

    // A tinted cell: a thin wash of its color, the words as any cell's (the pointer off the table: a lit row has a fill of its own).
    await page.mouse.move(1200, 700)
    const tinted = cell(page, 'Plums', 'c1')
    const plain = cell(page, 'Jars', 'c1')
    const wash = channels(await style(tinted, 'backgroundColor'))
    expect(wash.alpha).toBeGreaterThan(0.15)
    expect(wash.alpha).toBeLessThan(0.3)
    expect(wash.rgb.map(Math.round)).toEqual([0x4f, 0xb2, 0x86])
    expect(channels(await style(plain, 'backgroundColor')).alpha).toBe(0)
    expect(await style(tinted, 'color')).toBe(await style(plain, 'color'))
  })

  test('rules on numbers: the first that fits wins, worked-out numbers and a heading’s cell included', async ({ page }) => {
    await openTableMap(page, tableNodes(COLUMNS, rows()))
    await columnMenu(page, 'Weight', 'Color rules…')
    const d = dialog(page, 'Weight')

    // A column of numbers starts a rule as “at least”.
    await d.getByRole('button', { name: 'Add a rule' }).click()
    await expect(d.getByRole('button', { name: 'Test of rule 1' })).toHaveText('at least')
    await d.getByRole('textbox', { name: 'Value of rule 1' }).fill('20')
    await d.getByRole('button', { name: 'Add a rule' }).click()
    await d.getByRole('button', { name: 'Test of rule 2' }).click()
    await expect(page.getByRole('menuitemradio')).toHaveText(['is', 'at least', 'over', 'at most', 'under'])
    await page.getByRole('menuitemradio', { name: 'over' }).click()
    await d.getByRole('textbox', { name: 'Value of rule 2' }).fill('5')
    await d.getByRole('button', { name: 'Add a rule' }).click()
    await d.getByRole('button', { name: 'Test of rule 3' }).click()
    await page.getByRole('menuitemradio', { name: 'is', exact: true }).click()
    await d.getByRole('textbox', { name: 'Value of rule 3' }).fill('3.0')
    await stored(() => colorsOf(page, 'c2')).toEqual({
      kind: 'rules',
      rules: [{ test: 'atLeast', value: '20', color: GREEN }, { test: 'over', value: '5', color: BLUE }, { test: 'is', value: '3.0', color: AMBER }],
    })

    // 20 and 41 are at least 20 (the first rule, though the second fits too); 12 and 7 are over 5; 3 is 3.0.
    expect(await tints(page, 'c2', ITEMS)).toEqual([GREEN, AMBER, GREEN, BLUE, BLUE])
    // The heading's sum of its rows (23) is colored as a number is; the heading with nothing in the cell is not.
    await expect(cell(page, 'Cold', 'c2')).toHaveText('23')
    expect(await tint(cell(page, 'Cold', 'c2'))).toBe(GREEN)
    expect(await tint(cell(page, 'Dry', 'c2'))).toBeNull()

    // A rule removed lets the next one color the cell; the last one removed takes the colors off.
    await d.getByRole('button', { name: 'Remove rule 1' }).click()
    expect(await tints(page, 'c2', ITEMS)).toEqual([BLUE, AMBER, BLUE, BLUE, BLUE])
    await d.getByRole('button', { name: 'Remove rule 1' }).click()
    await d.getByRole('button', { name: 'Remove rule 1' }).click()
    await stored(() => colorsOf(page, 'c2')).toBeNull()
    expect(await newestUndoStep(page)).toBe('Removed the colors of column “Weight”')
    expect(await tints(page, 'c2', ITEMS)).toEqual([null, null, null, null, null])
    // The focus went on to Add a rule each time, so Esc still closes it.
    await expect(d.getByRole('button', { name: 'Add a rule' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(d).toHaveCount(0)
  })

  test('a text rule compares without regard to case, and a typed value is one undo step', async ({ page }) => {
    await openTableMap(page, tableNodes(COLUMNS, rows()))
    await columnMenu(page, 'Kind', 'Color rules…')
    const d = dialog(page, 'Kind')
    await d.getByRole('button', { name: 'Add a rule' }).click()
    await expect(d.getByRole('button', { name: 'Test of rule 1' })).toHaveText('is')
    await d.getByRole('textbox', { name: 'Value of rule 1' }).click()
    await page.keyboard.type('METAL')
    await stored(() => colorsOf(page, 'c3')).toEqual({ kind: 'rules', rules: [{ test: 'is', value: 'METAL', color: GREEN }] })
    expect(await tints(page, 'c3', ITEMS)).toEqual([null, null, GREEN, null, GREEN])
    // Tab goes round inside the popover (its last stop is Add a rule), never out to the canvas behind it.
    await d.getByRole('button', { name: 'Add a rule' }).focus()
    await page.keyboard.press('Tab')
    await expect(d.getByRole('tab', { name: 'Rules' })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(d.getByRole('button', { name: 'Add a rule' })).toBeFocused()
    await page.keyboard.press('Escape')

    // Two steps: the rule added, then the value typed. Undo takes the whole value back, then the rule.
    await cell(page, 'Lids', 'c2').click()
    await page.keyboard.press('Control+z')
    await stored(() => colorsOf(page, 'c3')).toEqual({ kind: 'rules', rules: [{ test: 'is', value: '', color: GREEN }] })
    await page.keyboard.press('Control+z')
    await stored(() => colorsOf(page, 'c3')).toBeNull()
  })
})

test.describe('a scale', () => {
  test('colors a column of numbers from its lowest to its highest; From and To set the ends', async ({ page }) => {
    await openTableMap(page, tableNodes(COLUMNS, rows()))
    await columnMenu(page, 'Weight', 'Color rules…')
    const d = dialog(page, 'Weight')
    await d.getByRole('tab', { name: 'Scale' }).click()
    await stored(() => colorsOf(page, 'c2')).toEqual({ kind: 'scale', low: BLUE, high: AMBER })
    await expect(d.locator('[data-map-color-scale]')).toBeVisible()

    // The lowest (3) is the low color, the highest (41) the high one, the rest between and all different.
    const first = await tints(page, 'c2', ITEMS)
    expect(first[1]).toBe(BLUE)
    expect(first[2]).toBe(AMBER)
    expect(new Set(first).size).toBe(5)
    for (const color of first) expect(color).toMatch(/^#[0-9a-f]{6}$/)

    // To 20: 20 and everything over it is the high color.
    await d.getByRole('textbox', { name: 'To' }).fill('20')
    await stored(() => colorsOf(page, 'c2')).toEqual({ kind: 'scale', low: BLUE, high: AMBER, to: 20 })
    const capped = await tints(page, 'c2', ITEMS)
    expect([capped[0], capped[1], capped[2]]).toEqual([AMBER, BLUE, AMBER])
    // From 12: 12 and everything under it is the low color.
    await d.getByRole('textbox', { name: 'From' }).fill('12')
    const floored = await tints(page, 'c2', ITEMS)
    expect(floored).toEqual([AMBER, BLUE, AMBER, BLUE, BLUE])

    // Text that is no number is marked and not kept.
    await d.getByRole('textbox', { name: 'To' }).fill('plenty')
    await expect(d.getByRole('textbox', { name: 'To' })).toHaveAttribute('aria-invalid', 'true')
    expect(await colorsOf(page, 'c2')).toEqual({ kind: 'scale', low: BLUE, high: AMBER, from: 12, to: 20 })

    // A middle color: the cell halfway takes it.
    await d.getByRole('textbox', { name: 'To' }).fill('20')
    await d.getByRole('textbox', { name: 'From' }).fill('4')
    await d.getByRole('button', { name: 'Add a middle color' }).click()
    await d.getByRole('button', { name: 'Middle color', exact: true }).click()
    await d.getByRole('radio', { name: 'Rose' }).click()
    await stored(() => colorsOf(page, 'c2')).toEqual({ kind: 'scale', low: BLUE, high: AMBER, mid: ROSE, from: 4, to: 20 })
    // 12 is halfway from 4 to 20.
    expect(await tint(cell(page, 'Jars', 'c2'))).toBe(ROSE)

    // Rules and back: the scale is kept while the popover is open.
    await d.getByRole('tab', { name: 'Rules' }).click()
    await stored(() => colorsOf(page, 'c2')).toBeNull()
    expect(await tints(page, 'c2', ITEMS)).toEqual([null, null, null, null, null])
    await d.getByRole('tab', { name: 'Scale' }).click()
    await stored(() => colorsOf(page, 'c2')).toEqual({ kind: 'scale', low: BLUE, high: AMBER, mid: ROSE, from: 4, to: 20 })
  })

  test('on a column with options the scale runs along the list', async ({ page }) => {
    await openTableMap(page, tableNodes(COLUMNS, rows()))
    await columnMenu(page, 'Shelf', 'Color rules…')
    const d = dialog(page, 'Shelf')
    await d.getByRole('tab', { name: 'Scale' }).click()
    await expect(d.getByRole('textbox', { name: 'From' })).toHaveCount(0)
    // Top the low color, Floor the high one; “Attic” is on no place of the list.
    const drawn = await tints(page, 'c1', ITEMS)
    expect([drawn[0], drawn[1], drawn[2], drawn[3], drawn[4]]).toEqual([BLUE, AMBER, BLUE, null, null])
    await page.mouse.click(1200, 700)
    await expect(d).toHaveCount(0)
  })

  test('a tinted cell keeps its color when it is selected, typed in, and in the light theme', async ({ page }) => {
    const colored: MapGridColumn[] = [COLUMNS[0] as MapGridColumn, { id: 'c2', name: 'Weight', colors: { kind: 'rules', rules: [{ test: 'atLeast', value: '20', color: ROSE }] } }, COLUMNS[2] as MapGridColumn]
    await openTableMap(page, tableNodes(colored, rows()))
    const c = cell(page, 'Tins', 'c2')
    const resting = channels(await style(c, 'backgroundColor'))
    expect(resting.rgb.map(Math.round)).toEqual([0xe0, 0x7a, 0x9a])

    // Selected: the focus ring, over the same wash.
    await c.click()
    await expect(c).toBeFocused()
    expect(await c.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none')
    // Typed in: the field's fill, the color still in it.
    await page.keyboard.press('F2')
    await expect(c.locator('input')).toBeFocused()
    const typing = channels(await style(c, 'backgroundColor'))
    expect(typing.alpha).toBeGreaterThan(0.15)
    expect(typing.rgb[0]).toBeGreaterThan((typing.rgb[1] ?? 0) + 40)
    await page.keyboard.press('Escape')

    // Under the pointer, in a lit row, the color is mixed into the row's fill.
    const lit = channels(await style(c, 'backgroundColor'))
    expect(lit.alpha).toBe(1)
    expect(lit.rgb[0]).toBeGreaterThan((lit.rgb[1] ?? 0) + 10)

    // The words are the theme's own in both themes.
    const words = await style(c, 'color')
    expect(words).toBe(await style(cell(page, 'Lids', 'c2'), 'color'))
    await page.evaluate(async () => {
      const mod = (await import(/* @vite-ignore */ '/src/stores/settings-store.ts' as string)) as {
        useSettingsStore: { getState: () => { setThemeMode: (mode: 'dark' | 'light') => Promise<void> } }
      }
      await mod.useSettingsStore.getState().setThemeMode('light')
    })
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await page.mouse.move(1200, 700)
    const light = await style(c, 'color')
    expect(light).not.toBe(words)
    expect(light).toBe(await style(cell(page, 'Lids', 'c2'), 'color'))
    expect(channels(await style(c, 'backgroundColor')).rgb.map(Math.round)).toEqual([0xe0, 0x7a, 0x9a])
  })
})
