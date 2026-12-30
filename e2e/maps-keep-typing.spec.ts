import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Words typed on the Canvas are never lost, in a real browser with trusted
 * keys: into the box or note selected, else into Unsorted, a word typed
 * slowly or begun with tool letters whole; a blank new note kept while
 * another window has the focus; and details and a cell kept when the page is
 * reloaded in the middle of typing.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

const NODES: MapNode[] = [
  { id: 'Beds', parentId: null, order: 0, role: 'part', text: 'Beds', at: { x: 100, y: 100 }, folded: true },
  { id: 'b1', parentId: 'Beds', order: 0, role: 'item', text: 'Mulch' },
  { id: 'Idea', parentId: null, order: 1, role: 'item', text: 'Ask the library', at: { x: 500, y: 100 } },
  { id: 'Tools', parentId: null, order: 2, role: 'part', text: 'Tools', at: { x: 100, y: 400 }, form: 'grid', columns: [{ id: 'c1', name: 'Count' }] },
  { id: 't1', parentId: 'Tools', order: 0, role: 'item', text: 'Rake' },
]

async function openCanvas(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Garden', sortOrder: 0, view: 'canvas', nodes: NODES, links: [], createdAt: AT, modifiedAt: AT }], mapKinds: [] },
  })
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('todo2-maps-')) localStorage.removeItem(k)
    localStorage.setItem('todo2-maps-view-1', '{"x":0,"y":0,"zoom":1}')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
}

async function nodes(page: Page): Promise<MapNode[]> {
  const { maps } = await readStores(page, ['maps'])
  return (maps?.find((m) => m.id === 1) as unknown as MapDoc).nodes
}
/** The words of the items under `parentId`, as stored (null: Unsorted's). */
const under = (page: Page, parentId: string | null) => expect.poll(async () =>
  (await nodes(page)).filter((n) => n.parentId === parentId && !n.at).sort((a, b) => a.order - b.order).map((n) => n.text), { timeout: 10_000 })
const wordsOf = (page: Page, id: string) => expect.poll(async () => (await nodes(page)).find((n) => n.id === id)?.text, { timeout: 10_000 })

const tool = (page: Page, name: string) => page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name, exact: true })
const words = (page: Page, id: string) => page.locator(`[data-map-words="${id}"]`)

test('with a box selected, a word typed is a new last item in it, opened if it was collapsed', async ({ page }) => {
  await openCanvas(page)
  await words(page, 'Beds').click()
  // It begins with a tool's letter.
  await page.keyboard.type('buy straw')
  await under(page, 'Beds').toEqual(['Mulch', 'buy straw'])
  await expect(words(page, 'b1')).toBeVisible()
  await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true')
  await under(page, null).toEqual([])
})

test('with a table selected it is a new last row; with a note selected it goes after the note’s words', async ({ page }) => {
  await openCanvas(page)
  await words(page, 'Tools').click()
  await page.keyboard.type('Spade')
  await under(page, 'Tools').toEqual(['Rake', 'Spade'])
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await words(page, 'Idea').click()
  await page.keyboard.type('about chairs')
  await wordsOf(page, 'Idea').toBe('Ask the library about chairs')
})

test('with nothing selected, a word typed slowly or begun with tool letters and a space arrives whole in Unsorted', async ({ page }) => {
  await openCanvas(page)
  await page.keyboard.press('b')
  await expect(tool(page, 'Box')).toHaveAttribute('aria-pressed', 'true')
  // A slow typist: far past the time letters in a row take.
  await page.waitForTimeout(1200)
  await page.keyboard.type('uy milk')
  await under(page, null).toEqual(['buy milk'])
  await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await page.keyboard.type('tv ads')
  await under(page, null).toEqual(['buy milk', 'tv ads'])
})

test('B, then Space held to pan, still draws a box where pressed', async ({ page }) => {
  await openCanvas(page)
  await page.keyboard.press('b')
  await page.keyboard.down('Space')
  await page.keyboard.down('Space')
  await page.mouse.move(900, 500)
  await page.mouse.down()
  await page.mouse.move(850, 500, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  await expect(tool(page, 'Box')).toHaveAttribute('aria-pressed', 'true')
  await under(page, null).toEqual([])
})

test('a blank new note stays while another window has the focus, and goes when it is left', async ({ page }) => {
  await openCanvas(page)
  await page.mouse.dblclick(900, 600)
  const blank = page.locator('textarea[data-canvas-field]')
  await expect(blank).toBeFocused()
  await expect.poll(async () => (await nodes(page)).length).toBe(NODES.length + 1)
  // What the browser does as its window is left: the field blurs, still the active element, the page without the focus.
  await page.evaluate(() => {
    const has = document.hasFocus.bind(document)
    document.hasFocus = () => false
    document.activeElement?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    document.hasFocus = has
  })
  await expect(blank).toBeFocused()
  await page.keyboard.type('Rain barrels')
  await expect.poll(async () => (await nodes(page)).at(-1)?.text).toBe('Rain barrels')

  await page.mouse.dblclick(900, 750)
  await expect.poll(async () => (await nodes(page)).length).toBe(NODES.length + 2)
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await nodes(page)).length).toBe(NODES.length + 1)
})

test('details and a cell being typed are kept when the page is reloaded at once', async ({ page }) => {
  await openCanvas(page)
  await words(page, 'Idea').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Add details…' }).click()
  await page.getByRole('textbox', { name: 'Details' }).fill('Two rooms are free on Fridays')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  await expect.poll(async () => (await nodes(page)).find((n) => n.id === 'Idea')?.notes).toBe('Two rooms are free on Fridays')

  await page.locator('tr[data-grid-row="t1"] > td[data-grid-cell="c:c1"]').click()
  await page.keyboard.type('12')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  await expect.poll(async () => (await nodes(page)).find((n) => n.id === 't1')?.cells?.c1).toBe('12')
})
