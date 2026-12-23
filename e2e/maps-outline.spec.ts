import { expect, test, type Page } from '@playwright/test'
import { menuRow } from './fixtures/maps-menu'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'
import { outlineRows } from '../src/utils/maps/outline'

/**
 * Maps' outline (Maps phase 3) in a real browser: a map typed by keyboard
 * alone, where the caret lands after each key, folding, kinds, notes, steps,
 * Remove with Undo, a pasted outline, an Unsorted item moved into a part.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

const KINDS = [
  { id: 1, name: 'Question', icon: 'question', color: '#5b8def', sortOrder: 0 },
  { id: 2, name: 'Risk', icon: 'risk', color: '#e9a23b', sortOrder: 1 },
]

function mapRow(id: number, name: string, nodes: MapNode[] = [], extra: Partial<MapDoc> = {}) {
  return { id, name, sortOrder: id, view: 'outline', nodes, links: [], createdAt: AT, modifiedAt: AT, ...extra }
}

const part = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId: null, order, role: 'part', text: id, at: { x, y }, ...extra })
const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text: id, ...extra })

/** Part Ask (a1, a2; a1 holds a1x), part Plan (p1, p2), Unsorted u1, u2. */
const SAMPLE: MapNode[] = [
  part('Ask', 20, 20, 0),
  item('a1', 'Ask', 0),
  item('a1x', 'a1', 0),
  item('a2', 'Ask', 1),
  part('Plan', 400, 20, 1),
  item('p1', 'Plan', 0),
  item('p2', 'Plan', 1),
  item('u1', null, 2),
  item('u2', null, 3),
]

async function openMaps(page: Page, maps: object[], kinds: object[] = KINDS): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps, mapKinds: kinds } })
  await page.goto('/#/maps')
  await page.locator('[data-map-outline], [data-empty-state]').first().waitFor()
}

const field = (page: Page, id: string) => page.locator(`[data-outline-field="${id}"]`)
const row = (page: Page, id: string) => page.locator(`[data-outline-row="${id}"]`)
const undoBar = (page: Page) => page.locator('[data-snackbar-live]')

/** The focused line: its node id ('' for a section's blank line), words and caret. */
async function focused(page: Page): Promise<{ id: string | null; value: string | null; caret: number | null }> {
  return page.evaluate(() => {
    const el = document.activeElement
    if (!(el instanceof HTMLTextAreaElement)) return { id: null, value: null, caret: null }
    return { id: el.getAttribute('data-outline-field'), value: el.value, caret: el.selectionStart }
  })
}

async function storedMap(page: Page, id = 1): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === id) as unknown as MapDoc
}

/** A map as its outline: two spaces a level, then `|` and Unsorted. */
function outlineText(doc: MapDoc | undefined): string {
  if (!doc) return ''
  const { placed, unsorted } = outlineRows(doc)
  const line = (r: { node: MapNode; depth: number }) => `${'  '.repeat(r.depth)}${r.node.text}`
  return [...placed.map(line), '|', ...unsorted.map(line)].join('\n')
}

const stored = (page: Page, id = 1) => expect.poll(async () => outlineText(await storedMap(page, id)), { timeout: 10_000 })

test('a map of 20 items typed by keyboard alone lands as typed, the caret where a typist expects after every key', async ({ page }) => {
  await openMaps(page, [mapRow(1, 'Typed')])
  await expect(page.getByRole('region', { name: 'Maps' })).toBeFocused()

  // Tab from the page reaches the first line: the blank part.
  await page.keyboard.press('Tab')
  expect(await focused(page)).toMatchObject({ id: '', value: '' })
  await page.keyboard.type('Goals')
  expect(await focused(page)).toMatchObject({ value: 'Goals', caret: 5 })
  const goals = (await focused(page)).id

  // Enter: a blank line below, the caret in it.
  await page.keyboard.press('Enter')
  let f = await focused(page)
  expect(f).toMatchObject({ value: '', caret: 0 })
  expect(f.id).not.toBe(goals)
  // Tab: the same line moves in under Goals, the caret stays.
  await page.keyboard.press('Tab')
  expect(await focused(page)).toMatchObject({ id: f.id, value: '', caret: 0 })
  await expect(row(page, f.id ?? '')).toHaveAttribute('data-depth', '1')

  await page.keyboard.type('Plant beds')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Find two')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Head gardener')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Painter')
  await page.keyboard.press('Enter')
  // Shift+Tab: back out a level, the caret staying in the line.
  f = await focused(page)
  await page.keyboard.press('Shift+Tab')
  expect(await focused(page)).toMatchObject({ id: f.id, value: '', caret: 0 })
  await expect(row(page, f.id ?? '')).toHaveAttribute('data-depth', '1')
  await page.keyboard.type('Save seeds')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Grow herbs')
  await page.keyboard.press('Enter')
  // Out to the top level: a part.
  await page.keyboard.press('Shift+Tab')
  await expect(row(page, (await focused(page)).id ?? '')).toHaveAttribute('data-depth', '0')
  await page.keyboard.type('Risks')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Weather')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Timing')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Late frost')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.type('Scope creep')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.type('Questions')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Who owns it?')
  await page.keyboard.press('Enter')
  await page.keyboard.type('When?')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Who pays?')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Sign-off')

  // ↓ from the last line reaches Unsorted's blank line; typing there starts Unsorted.
  await page.keyboard.press('ArrowDown')
  expect(await focused(page)).toMatchObject({ id: '', value: '' })
  await page.keyboard.type('Idea one')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Idea two')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Idea three')

  const expected = [
    'Goals', '  Plant beds', '  Find two', '    Head gardener', '    Painter', '  Save seeds', '  Grow herbs',
    'Risks', '  Weather', '  Timing', '    Late frost', '  Scope creep',
    'Questions', '  Who owns it?', '  When?', '  Who pays?', '  Sign-off',
    '|', 'Idea one', 'Idea two', 'Idea three',
  ].join('\n')
  await stored(page).toBe(expected)
  const doc = await storedMap(page)
  expect(doc.nodes).toHaveLength(20)
  // The parts typed at the top level have places on the canvas; Unsorted's items have none.
  expect(doc.nodes.filter((n) => n.parentId === null && n.at).map((n) => [n.text, n.role])).toEqual([['Goals', 'part'], ['Risks', 'part'], ['Questions', 'part']])
  expect(doc.nodes.filter((n) => n.parentId === null && !n.at).map((n) => n.text)).toEqual(['Idea one', 'Idea two', 'Idea three'])

  // ↑ ↓ move between lines, keeping the caret's column where the line allows.
  await page.keyboard.press('ArrowUp')
  expect(await focused(page)).toMatchObject({ value: 'Idea two', caret: 8 })
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  expect(await focused(page)).toMatchObject({ value: 'Sign-off', caret: 8 })
  await page.keyboard.press('ArrowDown')
  expect(await focused(page)).toMatchObject({ value: 'Idea one' })

  // Enter mid-line splits it; Backspace at the start joins it back.
  await page.keyboard.press('Home')
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  expect(await focused(page)).toMatchObject({ value: ' one', caret: 0 })
  await page.keyboard.press('Backspace')
  expect(await focused(page)).toMatchObject({ value: 'Idea one', caret: 4 })

  // A blank line removed by Backspace hands the caret to the line above.
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  expect(await focused(page)).toMatchObject({ value: '' })
  await page.keyboard.press('Backspace')
  expect(await focused(page)).toMatchObject({ value: 'Idea one', caret: 8 })
  await stored(page).toBe(expected)
})

test('a key pressed with nothing focused starts an item in Unsorted', async ({ page }) => {
  await openMaps(page, [mapRow(1, 'Map', SAMPLE)])
  await page.keyboard.type('Loose thought')
  expect(await focused(page)).toMatchObject({ value: 'Loose thought' })
  await stored(page).toBe(['Ask', '  a1', '    a1x', '  a2', 'Plan', '  p1', '  p2', '|', 'u1', 'u2', 'Loose thought'].join('\n'))
})

test('a part folds and unfolds by its chevron and by Ctrl+↑ ↓, showing what it holds while folded, and stays folded', async ({ page }) => {
  await openMaps(page, [mapRow(1, 'Map', SAMPLE)])
  await row(page, 'Ask').getByRole('button', { name: 'Collapse' }).click()
  await expect(field(page, 'a1')).toHaveCount(0)
  await expect(row(page, 'Ask').locator('[data-outline-count]')).toHaveText('3')
  await expect.poll(async () => (await storedMap(page)).nodes.find((n) => n.id === 'Ask')?.folded).toBe(true)

  await field(page, 'Plan').click()
  await page.keyboard.press('Control+ArrowUp')
  await expect(field(page, 'p1')).toHaveCount(0)
  expect(await focused(page)).toMatchObject({ id: 'Plan' })
  await page.keyboard.press('Control+ArrowDown')
  await expect(field(page, 'p1')).toBeVisible()

  // From inside: Ctrl+↑ folds the line's parent and the caret goes to it.
  await field(page, 'p2').click()
  await page.keyboard.press('Control+ArrowUp')
  await expect(field(page, 'p2')).toHaveCount(0)
  expect(await focused(page)).toMatchObject({ id: 'Plan' })

  await page.reload()
  await page.locator('[data-map-outline]').waitFor()
  await expect(field(page, 'a1')).toHaveCount(0)
  await expect(row(page, 'Ask').getByRole('button', { name: 'Expand' })).toBeVisible()
})

test('a kind picked from the item’s glyph is stored and drawn; None clears it', async ({ page }) => {
  await openMaps(page, [mapRow(1, 'Map', SAMPLE)])
  await row(page, 'a2').getByRole('button', { name: 'Type: none' }).click()
  const menu = page.getByRole('menu', { name: 'Type' })
  await menu.getByRole('menuitemradio', { name: 'Risk' }).click()
  await expect(row(page, 'a2').locator('[data-outline-kind="Risk"]')).toBeVisible()
  await expect.poll(async () => (await storedMap(page)).nodes.find((n) => n.id === 'a2')?.kindId).toBe(2)
  // The caret goes back to the line.
  expect(await focused(page)).toMatchObject({ id: 'a2' })

  // From the line's menu, by keyboard: Kind › None.
  await page.keyboard.press('Shift+F10')
  const lineMenu = page.getByRole('menu', { name: 'Item a2' })
  await lineMenu.getByRole('menuitem', { name: 'Type' }).click()
  await page.getByRole('menuitemradio', { name: 'None' }).click()
  await expect.poll(async () => (await storedMap(page)).nodes.find((n) => n.id === 'a2')?.kindId).toBeUndefined()
})

test('notes typed in the popover are kept when it closes, by Esc or a click off', async ({ page }) => {
  await openMaps(page, [mapRow(1, 'Map', SAMPLE)])
  await field(page, 'p1').click()
  await page.keyboard.press('Shift+Enter')
  const notes = page.getByRole('dialog', { name: 'Details' })
  await expect(notes.getByRole('textbox')).toBeFocused()
  await page.keyboard.type('Ask the school first')
  await page.keyboard.press('Escape')
  await expect(notes).toHaveCount(0)
  await expect.poll(async () => (await storedMap(page)).nodes.find((n) => n.id === 'p1')?.notes).toBe('Ask the school first')
  expect(await focused(page)).toMatchObject({ id: 'p1' })

  // The notes glyph opens them again; a click off keeps what was added.
  await row(page, 'p1').getByRole('button', { name: 'Details' }).click()
  await expect(notes.getByRole('textbox')).toHaveText('Ask the school first')
  // Markdown, as a task’s notes: a list’s marker is drawn as a bullet, and an address is no link.
  await page.keyboard.type(', then the library\n- https://example.com/hall')
  await expect(notes.locator('[data-marker="bullet"]')).toHaveCount(1)
  await expect(notes.locator('a')).toHaveCount(0)
  await page.mouse.click(1300, 800)
  await expect(notes).toHaveCount(0)
  await expect.poll(async () => (await storedMap(page)).nodes.find((n) => n.id === 'p1')?.notes).toBe('Ask the school first, then the library\n- https://example.com/hall')
})

test('a box numbered from its menu (Number the items) numbers its children', async ({ page }) => {
  await openMaps(page, [mapRow(1, 'Map', SAMPLE)])
  await row(page, 'Plan').click({ button: 'right' })
  await (await menuRow(page, 'Number the items')).click()
  await expect(row(page, 'p1').locator('[data-outline-step]')).toHaveText('1')
  await expect(row(page, 'p2').locator('[data-outline-step]')).toHaveText('2')
  await expect.poll(async () => (await storedMap(page)).nodes.find((n) => n.id === 'Plan')?.steps).toBe(true)
  // A step typed in after them is numbered too.
  await field(page, 'p2').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('p3')
  await expect(page.locator('[data-outline-step]')).toHaveText(['1', '2', '3'])
})

test('Remove takes a branch away with an undo bar; Ctrl+Z brings it back', async ({ page }) => {
  await openMaps(page, [mapRow(1, 'Map', SAMPLE)])
  await field(page, 'a1').click()
  await page.keyboard.press('Control+Shift+Backspace')
  await expect(field(page, 'a1')).toHaveCount(0)
  await expect(field(page, 'a1x')).toHaveCount(0)
  await expect(undoBar(page)).toContainText('Removed “a1”')
  await expect(undoBar(page).getByRole('button', { name: 'Undo' })).toBeVisible()
  // The caret went to the line above.
  expect(await focused(page)).toMatchObject({ id: 'Ask' })
  await stored(page).toBe(['Ask', '  a2', 'Plan', '  p1', '  p2', '|', 'u1', 'u2'].join('\n'))

  await page.keyboard.press('Control+z')
  await expect(field(page, 'a1x')).toBeVisible()
  await stored(page).toBe(['Ask', '  a1', '    a1x', '  a2', 'Plan', '  p1', '  p2', '|', 'u1', 'u2'].join('\n'))
  await page.keyboard.press('Control+Shift+z')
  await expect(field(page, 'a1')).toHaveCount(0)

  // From the menu too, and the undo bar's Undo.
  await row(page, 'Plan').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Remove' }).click()
  await expect(field(page, 'p1')).toHaveCount(0)
  await undoBar(page).getByRole('button', { name: 'Undo' }).click()
  await expect(field(page, 'p1')).toBeVisible()
  await stored(page).toBe(['Ask', '  a2', 'Plan', '  p1', '  p2', '|', 'u1', 'u2'].join('\n'))
})

test('typing is one undo step a line, and Ctrl+Z in a line undoes the map, not just the field', async ({ page }) => {
  await openMaps(page, [mapRow(1, 'Map', SAMPLE)])
  await field(page, 'p2').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' more')
  await page.keyboard.press('Enter')
  await page.keyboard.type('new')
  await stored(page).toBe(['Ask', '  a1', '    a1x', '  a2', 'Plan', '  p1', '  p2 more', '  new', '|', 'u1', 'u2'].join('\n'))
  await page.keyboard.press('Control+z')
  await stored(page).toBe(['Ask', '  a1', '    a1x', '  a2', 'Plan', '  p1', '  p2 more', '  ', '|', 'u1', 'u2'].join('\n'))
  // One undo at a time: the undo store drops a Ctrl+Z pressed while the one before is still writing.
  await page.keyboard.press('Control+z')
  await stored(page).toBe(['Ask', '  a1', '    a1x', '  a2', 'Plan', '  p1', '  p2 more', '|', 'u1', 'u2'].join('\n'))
  await page.keyboard.press('Control+z')
  await stored(page).toBe(['Ask', '  a1', '    a1x', '  a2', 'Plan', '  p1', '  p2', '|', 'u1', 'u2'].join('\n'))
})

test('pasting an indented outline adds it as a branch', async ({ page }) => {
  await openMaps(page, [mapRow(1, 'Map', SAMPLE)])
  await field(page, 'a2').click()
  await field(page, 'a2').evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', '- Option A\n  - for: fast\n  - against: costly\n- Option B\n\tfor: cheap')
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await stored(page).toBe([
    'Ask', '  a1', '    a1x', '  a2', '  Option A', '    for: fast', '    against: costly', '  Option B', '    for: cheap',
    'Plan', '  p1', '  p2', '|', 'u1', 'u2',
  ].join('\n'))
  expect(await focused(page)).toMatchObject({ value: 'for: cheap', caret: 10 })
  await expect(undoBar(page)).toContainText('Pasted 5 items')

  // A single line pastes as ordinary text.
  await field(page, 'u1').click()
  await page.keyboard.press('End')
  await field(page, 'u1').evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', ' and more\n')
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(field(page, 'u1')).toHaveValue('u1 and more')
})

test('an Unsorted item moves into the part above by Tab, and out onto the map by Shift+Tab', async ({ page }) => {
  await openMaps(page, [mapRow(1, 'Map', SAMPLE)])
  await field(page, 'u1').click()
  await page.keyboard.press('Tab')
  expect(await focused(page)).toMatchObject({ id: 'u1' })
  await stored(page).toBe(['Ask', '  a1', '    a1x', '  a2', 'Plan', '  p1', '  p2', '  u1', '|', 'u2'].join('\n'))
  await field(page, 'u2').click()
  await page.keyboard.press('Shift+Tab')
  await stored(page).toBe(['Ask', '  a1', '    a1x', '  a2', 'Plan', '  p1', '  p2', '  u1', 'u2', '|'].join('\n'))
  const u2 = (await storedMap(page)).nodes.find((n) => n.id === 'u2')
  expect(u2?.role).toBe('part')
  expect(u2?.at).toBeDefined()
})

test('a new map opens on the canvas with a first part taking the caret, made from the empty state or from +, so typing goes there at once', async ({ page }) => {
  await openMaps(page, [])
  await page.getByRole('region', { name: 'Maps' }).getByRole('button', { name: 'New map' }).click()
  await page.getByRole('dialog', { name: 'New map' }).getByRole('textbox', { name: 'Name' }).fill('First')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-map-canvas]')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Box', exact: true })).toBeFocused()
  await page.keyboard.type('Alpha')
  const byName = async (name: string) => outlineText(((await readStores(page, ['maps'])).maps as unknown as MapDoc[] | undefined)?.find((m) => m.name === name))
  await expect.poll(() => byName('First')).toBe('Alpha\n|')

  await page.getByRole('banner', { name: 'Maps' }).getByRole('button', { name: 'New map' }).click()
  await page.getByRole('dialog', { name: 'New map' }).getByRole('textbox', { name: 'Name' }).fill('Second')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Box', exact: true })).toBeFocused()
  await page.keyboard.type('Beta')
  await expect.poll(() => byName('Second')).toBe('Beta\n|')
  expect(await focused(page)).toMatchObject({ value: 'Beta', caret: 4 })
  const second = ((await readStores(page, ['maps'])).maps as unknown as MapDoc[] | undefined)?.find((m) => m.name === 'Second')
  expect(second?.view).toBe('canvas')

  // A first part left blank is taken back: nothing is stored.
  await page.getByRole('banner', { name: 'Maps' }).getByRole('button', { name: 'New map' }).click()
  await page.getByRole('dialog', { name: 'New map' }).getByRole('textbox', { name: 'Name' }).fill('Third')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Box', exact: true })).toBeFocused()
  await expect.poll(() => byName('Third')).toBe('\n|')
  await page.keyboard.press('Escape')
  await expect.poll(() => byName('Third')).toBe('|')
})

test('on a map tab the Tasks shortcuts are held back, Ctrl+Z undoes a map edit, and a key starts an Unsorted item', async ({ page }) => {
  await openMaps(page, [mapRow(1, 'Map', SAMPLE)])
  await field(page, 'u2').click()
  await page.keyboard.press('End')
  await page.keyboard.type('X')
  await stored(page).toBe(['Ask', '  a1', '    a1x', '  a2', 'Plan', '  p1', '  p2', '|', 'u1', 'u2X'].join('\n'))

  // A click on the open map's tab leaves the focus there, as a layout tab's does.
  const tab = page.getByRole('banner', { name: 'Maps' }).getByRole('tab', { name: 'Map' })
  await tab.click()
  await expect(tab).toBeFocused()
  await page.keyboard.press('Control+z')
  await stored(page).toBe(['Ask', '  a1', '    a1x', '  a2', 'Plan', '  p1', '  p2', '|', 'u1', 'u2'].join('\n'))
  await page.keyboard.press('Control+y')
  await stored(page).toBe(['Ask', '  a1', '    a1x', '  a2', 'Plan', '  p1', '  p2', '|', 'u1', 'u2X'].join('\n'))

  // G then S (Open Settings on the Tasks side) does nothing here: the keys start an Unsorted item instead.
  await expect(tab).toBeFocused()
  await page.keyboard.press('g')
  await page.keyboard.press('s')
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toHaveCount(0)
  expect(await focused(page)).toMatchObject({ value: 'gs' })
  await stored(page).toBe(['Ask', '  a1', '    a1x', '  a2', 'Plan', '  p1', '  p2', '|', 'u1', 'u2X', 'gs'].join('\n'))
})

test('map tabs: make the first map, add, rename, switch, remove with Undo, and a reload opens the map last open', async ({ page }) => {
  await openMaps(page, [])
  const bar = page.getByRole('banner', { name: 'Maps' })
  const tabs = bar.getByRole('tab')
  await page.getByRole('button', { name: 'New map' }).first().click()
  let dialog = page.getByRole('dialog', { name: 'New map' })
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Spring fair')
  await dialog.getByRole('button', { name: 'Create map' }).click()
  await expect(tabs).toHaveText(['Spring fair'])
  await expect(page.locator('[data-map-canvas]')).toBeVisible()

  await bar.getByRole('button', { name: 'New map' }).click()
  dialog = page.getByRole('dialog', { name: 'New map' })
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Garden')
  await page.keyboard.press('Enter')
  await expect(tabs).toHaveText(['Spring fair', 'Garden'])
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')

  // Rename from the tab's menu (Name, icon and color…).
  await tabs.nth(1).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Name, icon and color…' }).click()
  dialog = page.getByRole('dialog', { name: 'Name, icon and color' })
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Garden plan')
  await dialog.getByRole('button', { name: 'Apply' }).click()
  await expect(tabs).toHaveText(['Spring fair', 'Garden plan'])

  // Something typed into one map (drawn as its outline), then switch.
  await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Outline' }).click()
  await page.getByRole('textbox', { name: 'New box' }).click()
  await page.keyboard.type('Only here')
  await tabs.nth(0).click()
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('[data-map-outline] textarea').filter({ hasText: 'Only here' })).toHaveCount(0)
  await tabs.nth(1).click()
  await expect(page.locator('[data-outline-field]').first()).toHaveValue('Only here')

  // Remove asks, then goes; Undo brings it back.
  await tabs.nth(1).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Remove map…' }).click()
  const confirm = page.getByRole('dialog', { name: 'Remove map “Garden plan”?' })
  await expect(confirm).toContainText('its item are removed')
  await confirm.getByRole('button', { name: 'Remove map' }).click()
  await expect(tabs).toHaveText(['Spring fair'])
  await expect(undoBar(page)).toContainText('Removed map “Garden plan”')
  await undoBar(page).getByRole('button', { name: 'Undo' }).click()
  await expect(tabs).toHaveText(['Spring fair', 'Garden plan'])

  await tabs.nth(1).click()
  await page.reload()
  await page.locator('[data-map-outline]').waitFor()
  await expect(page.getByRole('banner', { name: 'Maps' }).getByRole('tab', { name: 'Garden plan' })).toHaveAttribute('aria-selected', 'true')
  const { maps } = await readStores(page, ['maps'])
  expect(maps?.map((m) => m.name)).toEqual(['Spring fair', 'Garden plan'])
})

test('a new map from the top row: three lines typed are still there after a reload @smoke', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  await page.getByRole('navigation', { name: 'Spaces' }).getByRole('button', { name: 'Maps' }).click()
  await page.getByRole('region', { name: 'Maps' }).getByRole('button', { name: 'New map' }).click()
  await page.getByRole('dialog', { name: 'New map' }).getByRole('textbox', { name: 'Name' }).fill('Smoke')
  await page.keyboard.press('Enter')
  // On the canvas: the first part's title, then Enter for its first item and Enter for the next.
  await expect(page.getByRole('textbox', { name: 'Box', exact: true })).toBeFocused()
  await page.keyboard.type('One')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Two')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Three')
  const byName = async () => outlineText(((await readStores(page, ['maps'])).maps as unknown as MapDoc[] | undefined)?.find((m) => m.name === 'Smoke'))
  await expect.poll(byName, { timeout: 10_000 }).toBe('One\n  Two\n  Three\n|')

  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  await expect(page.getByRole('banner', { name: 'Maps' }).getByRole('tab', { name: 'Smoke' })).toHaveAttribute('aria-selected', 'true')
  const words = page.locator('[data-map-canvas] [data-map-words]')
  await expect.poll(() => words.allInnerTexts()).toEqual(['One', 'Two', 'Three'])
  expect(await byName()).toBe('One\n  Two\n  Three\n|')
})