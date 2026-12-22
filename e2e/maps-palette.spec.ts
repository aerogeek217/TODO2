import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { newestUndoStep, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Making map content without a right-click, in a real browser with a real
 * keyboard and mouse: the palette's New Part / New Note / New Unsorted Item,
 * its commands for the item that had the caret (and the focus coming back to
 * it), Group into a Part for a canvas selection; Unsorted's standing New item
 * line in both drawings; the notes popover's ×.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const KINDS = [
  { id: 1, name: 'Question', icon: 'question', color: '#5b8def', sortOrder: 0 },
  { id: 5, name: 'Risk', icon: 'risk', color: '#e9a23b', sortOrder: 1 },
]

const part = (id: string, x: number, y: number, order: number): MapNode => ({ id, parentId: null, order, role: 'part', text: id, at: { x, y } })
const note = (id: string, x: number, y: number, order: number): MapNode => ({ id, parentId: null, order, role: 'item', text: id, at: { x, y } })
const item = (id: string, parentId: string | null, order: number): MapNode => ({ id, parentId, order, role: 'item', text: id })

const SAMPLE: MapNode[] = [
  part('P', 80, 80, 0),
  item('a', 'P', 0),
  item('b', 'P', 1),
  item('b1', 'b', 0),
  note('N1', 80, 360, 1),
  note('N2', 320, 360, 2),
]

async function openMap(page: Page, view: 'canvas' | 'outline', nodes: MapNode[] = SAMPLE): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Plan', sortOrder: 0, view, nodes, links: [], createdAt: AT, modifiedAt: AT }], mapKinds: KINDS },
  })
  await page.evaluate(() => { for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}') })
  await page.goto('/#/maps')
  await page.locator(view === 'canvas' ? '[data-map-canvas]' : '[data-map-outline]').waitFor()
}

async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}
const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })
const nodeOf = async (page: Page, id: string) => (await storedMap(page)).nodes.find((n) => n.id === id)

const startsWith = (name: string) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)

/** Runs a palette command by its name (and its step's choice): typed into the palette's field, Enter on it as the first row. */
async function palette(page: Page, name: string, choice?: string): Promise<void> {
  await page.keyboard.press('Control+k')
  const field = page.getByRole('combobox')
  await field.fill(name)
  await expect(page.getByRole('option').first()).toHaveText(startsWith(name))
  await page.keyboard.press('Enter')
  if (choice === undefined) return
  await field.fill(choice)
  await expect(page.getByRole('option').first()).toHaveText(startsWith(choice))
  await page.keyboard.press('Enter')
}

/** The palette's command names as listed when it opens (the palette closed again). */
async function paletteNames(page: Page): Promise<string[]> {
  await page.keyboard.press('Control+k')
  const options = page.getByRole('option')
  await expect(options.first()).toBeVisible()
  const names = (await options.allInnerTexts()).map((t) => t.split('\n')[0]?.replace(/\s*›$/, '').trim() ?? '')
  await page.keyboard.press('Escape')
  return names
}

const focusedField = (page: Page) => page.evaluate(() => {
  const a = document.activeElement
  return a instanceof HTMLTextAreaElement ? { label: a.getAttribute('aria-label'), value: a.value } : null
})

test.describe('the palette on the canvas', () => {
  test('New Part, New Note and New Unsorted Item each leave the caret ready, in the middle of the view and clear of the strip', async ({ page }) => {
    await openMap(page, 'canvas')
    await palette(page, 'New Box')
    await expect(page.getByRole('textbox', { name: 'Box', exact: true })).toBeFocused()
    expect(await newestUndoStep(page)).toBe('Added box')
    await page.keyboard.type('Fresh part')
    await stored(async () => (await storedMap(page)).nodes.find((n) => n.text === 'Fresh part')?.role).toBe('part')
    const strip = await page.getByRole('group', { name: 'Unsorted' }).boundingBox()
    const made = await page.locator('[data-canvas-box]').filter({ hasText: 'Fresh part' }).boundingBox()
    expect(made && strip && made.x + made.width <= strip.x).toBe(true)

    await page.keyboard.press('Escape')
    await palette(page, 'New Note')
    await expect(page.getByRole('textbox', { name: 'Note', exact: true })).toBeFocused()
    await page.keyboard.type('Fresh note')
    await stored(async () => (await storedMap(page)).nodes.find((n) => n.text === 'Fresh note')?.at).toBeDefined()

    await page.keyboard.press('Escape')
    await palette(page, 'New Unsorted Item')
    await expect(page.getByRole('textbox', { name: 'New item in Unsorted' })).toBeFocused()
    await page.keyboard.type('Later')
    await expect(page.getByRole('textbox', { name: 'Item in Unsorted', exact: true })).toBeFocused()
    await stored(async () => (await storedMap(page)).nodes.find((n) => n.text === 'Later')).toMatchObject({ parentId: null, role: 'item' })
    expect((await nodeOf(page, (await storedMap(page)).nodes.find((n) => n.text === 'Later')?.id ?? ''))?.at).toBeUndefined()
  })

  test('the item that had the caret: its menu\'s commands, the focus back on it after each; none with nothing current', async ({ page }) => {
    await openMap(page, 'canvas')
    await page.locator('[data-map-words="a"]').click()
    await expect(page.getByRole('textbox', { name: 'Item', exact: true })).toBeFocused()
    const names = await paletteNames(page)
    expect(names.slice(0, 10)).toEqual(['Make a Task', 'Type', 'Status', 'Add Details…', 'Dates…', 'Connect to…', 'Arrow to…', 'Outdent', 'Move To…', 'Remove'])

    await palette(page, 'Type', 'Risk')
    await stored(async () => (await nodeOf(page, 'a'))?.kindId).toBe(5)
    expect(await focusedField(page)).toEqual({ label: 'Item', value: 'a' })

    // A node with children: Collapse and Number as Steps, as its chevron and its menu offer them.
    await page.locator('[data-map-words="b"]').click()
    const bNames = await paletteNames(page)
    expect(bNames).toContain('Number the Items')
    expect(bNames).toContain('Collapse')
    await palette(page, 'Collapse')
    await stored(async () => (await nodeOf(page, 'b'))?.folded).toBe(true)
    expect(await focusedField(page)).toEqual({ label: 'Item', value: 'b' })

    // Link to… goes to the picker (the focus with it); Make a Task to Quick Add.
    await palette(page, 'Connect to…')
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest('[data-map-link-picker]') != null)).toBe(true)
    await page.keyboard.press('Escape')
    await page.locator('[data-map-words="a"]').click()
    await palette(page, 'Make a Task')
    await expect(page.getByRole('dialog', { name: 'Quick add task' }).or(page.locator('[aria-label="Quick add task"]')).first()).toBeVisible()
    await page.keyboard.press('Escape')

    // Nothing current (the caret let go): only what makes content.
    await page.locator('[data-map-canvas]').click({ position: { x: 900, y: 700 } })
    const none = await paletteNames(page)
    expect(none.slice(0, 7)).toEqual(['New Box', 'New Note', 'New Timeline', 'New Chart', 'New Board', 'New Unsorted Item', 'Compare Options…'])
    expect(none).not.toContain('Type')
  })

  test('several notes selected: Group into a Part, its title taking the caret', async ({ page }) => {
    await openMap(page, 'canvas')
    await page.locator('[data-canvas-note="N1"]').click({ modifiers: ['Shift'] })
    await page.locator('[data-canvas-note="N2"]').click({ modifiers: ['Shift'] })
    await palette(page, 'Group into a Box')
    await expect(page.getByRole('textbox', { name: 'Box', exact: true })).toBeFocused()
    await stored(async () => {
      const doc = await storedMap(page)
      const group = doc.nodes.find((n) => n.role === 'part' && n.id !== 'P')
      return doc.nodes.filter((n) => n.parentId === group?.id).map((n) => n.id).sort()
    }).toEqual(['N1', 'N2'])
  })
})

test.describe('the palette in the outline', () => {
  test('New Part and New Note after the last placed node, New Unsorted Item into its New item line; an item command and the focus back', async ({ page }) => {
    await openMap(page, 'outline')
    await page.locator('[data-outline-field="b"]').click()
    await palette(page, 'Number the Items')
    await stored(async () => (await nodeOf(page, 'b'))?.steps).toBe(true)
    expect(await focusedField(page)).toEqual({ label: 'Item', value: 'b' })

    await palette(page, 'New Box')
    await page.keyboard.type('Second part')
    await palette(page, 'New Note')
    await page.keyboard.type('Second note')
    await palette(page, 'New Unsorted Item')
    await expect(page.getByRole('textbox', { name: 'New item in Unsorted' })).toBeFocused()
    await page.keyboard.type('Waiting')
    await stored(async () => {
      const doc = await storedMap(page)
      const byText = (t: string) => doc.nodes.find((n) => n.text === t)
      return [byText('Second part')?.role, byText('Second part')?.at !== undefined, byText('Second note')?.role, byText('Second note')?.at !== undefined, byText('Waiting')?.at]
    }).toEqual(['part', true, 'item', true, undefined])
  })
})

test.describe('finding items and tasks', () => {
  /** Two maps (Plan open) and four tasks: one on Plan, three on no map. */
  async function seedFind(page: Page, view: 'canvas' | 'outline'): Promise<void> {
    await page.setViewportSize({ width: 1440, height: 900 })
    await seedTaskList(page, { tasks: [{ title: 'Book the venue' }, { title: 'Venue deposit' }, { title: 'Pay the band' }, { title: 'Anything' }] })
    const { todos } = await readStores(page, ['todos'])
    const booked = todos.find((t) => t.title === 'Book the venue')?.id as number
    const plan: MapNode[] = [
      { id: 'P', parentId: null, order: 0, role: 'part', text: 'Venue part', at: { x: 80, y: 80 }, folded: true },
      { ...item('hid', 'P', 0), text: 'Hidden venue line' },
      { ...item('task', 'P', 1), text: 'Old words', taskId: booked },
      { ...note('N', 80, 400, 1), text: 'Loose venue note' },
      { ...item('u', null, 2), text: 'Unsorted venue idea' },
    ]
    const support: MapNode[] = [{ ...item('s', null, 0), text: 'Venue contacts', at: { x: 40, y: 40 } }]
    await writeStores(page, {
      clear: ['maps', 'mapKinds'],
      add: {
        maps: [
          { id: 1, name: 'Plan', sortOrder: 0, view, nodes: plan, links: [], createdAt: AT, modifiedAt: AT },
          { id: 2, name: 'Support', sortOrder: 1, view: 'outline', nodes: support, links: [], createdAt: AT, modifiedAt: AT },
        ],
        mapKinds: KINDS,
      },
    })
    await page.evaluate(() => {
      localStorage.setItem('todo2-maps-open-map', '1')
      for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
    })
    await page.goto('/#/maps')
    await page.reload()
    await page.locator(`[data-map-${view}="1"]`).waitFor()
  }

  /** Types `words` into the palette and picks the result named `name`. */
  async function find(page: Page, words: string, name: string): Promise<void> {
    await page.keyboard.press('Control+k')
    await page.getByRole('combobox').fill(words)
    await page.getByRole('group', { name: 'Search Results' }).getByRole('option').filter({ hasText: name }).click()
    await expect(page.getByRole('combobox')).toHaveCount(0)
  }

  const mapsRegion = (page: Page) => page.getByRole('region', { name: 'Maps' })
  const map = async (page: Page, id: number) => (await readStores(page, ['maps'])).maps?.find((m) => m.id === id) as unknown as MapDoc

  test('the results: the open map’s items, then the other map’s, then tasks on no map, each saying where it is', async ({ page }) => {
    await seedFind(page, 'canvas')
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('combobox')).toHaveAttribute('placeholder', 'Find items, tasks, commands… (> for commands only)')
    await page.getByRole('combobox').fill('venue')
    const results = page.getByRole('group', { name: 'Search Results' }).getByRole('option')
    const rows = (await results.allInnerTexts()).map((t) => t.split('\n').map((s) => s.trim()).filter(Boolean).join(' | '))
    expect(rows).toEqual([
      'Venue part | Plan',
      'Hidden venue line | Plan',
      'Book the venue | Plan',
      'Loose venue note | Plan',
      'Unsorted venue idea | Plan',
      'Venue contacts | Support',
      'Venue deposit | Task',
    ])
    // `>`: commands only, no items or tasks.
    await page.getByRole('combobox').fill('>venue')
    await expect(page.getByRole('group', { name: 'Search Results' })).toHaveCount(0)
    await expect(page.getByRole('option').filter({ hasText: 'Unsorted venue idea' })).toHaveCount(0)
    // No query: the Maps heading first, then Navigation.
    await page.getByRole('combobox').fill('')
    const groups = await page.getByRole('listbox').getByRole('group').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
    expect(groups).toEqual(['Maps', 'Navigation'])
  })

  test('canvas: an item inside a collapsed part is shown and marked, the page taking the focus; a part and an Unsorted item too', async ({ page }) => {
    await seedFind(page, 'canvas')
    await find(page, 'hidden', 'Hidden venue line')
    await stored(async () => (await map(page, 1)).nodes.find((n) => n.id === 'P')?.folded).toBeUndefined()
    await expect(page.locator('[data-map-node="hid"]')).toHaveAttribute('class', /marked/)
    await expect(mapsRegion(page)).toBeFocused()

    await find(page, 'unsorted venue', 'Unsorted venue idea')
    await expect(page.locator('[data-map-node="u"]')).toHaveAttribute('class', /marked/)
    await expect(page.locator('[data-map-node="hid"]')).not.toHaveAttribute('class', /marked/)

    await find(page, 'venue part', 'Venue part')
    await expect(page.locator('[data-canvas-box="P"]')).toHaveAttribute('class', /marked/)
    await page.mouse.click(700, 700)
    await expect(page.locator('[data-canvas-box="P"]')).not.toHaveAttribute('class', /marked/)
  })

  test('outline: the item’s line takes the caret and is marked; an item on another map opens that map', async ({ page }) => {
    await seedFind(page, 'outline')
    await find(page, 'hidden', 'Hidden venue line')
    await expect(page.locator('[data-outline-field="hid"]')).toBeFocused()
    await expect(page.locator('[data-outline-row="hid"]')).toHaveAttribute('data-map-marked', '')

    await find(page, 'contacts', 'Venue contacts')
    await expect(page.locator('[data-map-outline="2"]')).toBeVisible()
    await expect(page.locator('[data-outline-field="s"]')).toBeFocused()
    await expect(page.locator('[data-outline-row="s"]')).toHaveAttribute('data-map-marked', '')
  })

  test('a task on no map opens its task details over the map', async ({ page }) => {
    await seedFind(page, 'outline')
    await find(page, 'deposit', 'Venue deposit')
    const popup = page.getByRole('dialog', { name: 'Edit task' })
    await expect(popup).toBeVisible()
    await expect(page).toHaveURL(/#\/maps$/)
  })
})

test.describe('the order of the results', () => {
  const field = (page: Page) => page.getByRole('combobox')
  const optionNames = (page: Page) => page.getByRole('option').evaluateAll((els) => els.map((e) => e.querySelector('span')?.textContent ?? ''))

  test('an item named by what was typed goes above a command matching it loosely; Enter goes to the item', async ({ page }) => {
    await openMap(page, 'canvas', [...SAMPLE, { ...note('tents', 560, 360, 3), text: 'Tents' }])
    await page.keyboard.press('Control+k')
    await expect(field(page)).toBeFocused()
    await page.keyboard.type('tent')
    await expect(page.getByRole('option').first()).toHaveText(/^Tents/)
    const names = await optionNames(page)
    expect(names.indexOf('Copy Map as Text')).toBeGreaterThan(0)
    await page.keyboard.press('Enter')
    await expect(field(page)).toHaveCount(0)
    await expect(page.locator('[data-map-node="tents"]')).toHaveAttribute('class', /marked/)
  })

  test('a command typed by its name stays on top of an item naming it too; Enter runs it', async ({ page }) => {
    await openMap(page, 'canvas', [...SAMPLE, { ...note('nb', 560, 360, 3), text: 'New note ideas' }])
    await page.keyboard.press('Control+k')
    await expect(field(page)).toBeFocused()
    await page.keyboard.type('new note')
    await expect(field(page)).toHaveValue('new note')
    await expect(page.getByRole('option').first()).toHaveText(/^New Note/)
    expect(await optionNames(page)).toContain('New note ideas')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('textbox', { name: 'Note', exact: true })).toBeFocused()
  })

  test('> lists commands only, in their usual order', async ({ page }) => {
    await openMap(page, 'canvas', [...SAMPLE, { ...note('tents', 560, 360, 3), text: 'Tents' }])
    await page.keyboard.press('Control+k')
    await expect(field(page)).toBeFocused()
    await page.keyboard.type('>tent')
    await expect(field(page)).toHaveValue('>tent')
    await expect(page.getByRole('option').first()).toBeVisible()
    await expect(page.getByRole('group', { name: 'Search Results' })).toHaveCount(0)
    expect(await optionNames(page)).not.toContain('Tents')
    // The Maps group first, as at rest.
    const groups = await page.getByRole('listbox').getByRole('group').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
    expect(groups[0]).toBe('Maps')
  })
})

test.describe('Unsorted’s New item line', () => {
  for (const view of ['canvas', 'outline'] as const) {
    test(`${view}: click it, type, Enter adds another; one left blank stores nothing`, async ({ page }) => {
      await openMap(page, view)
      const line = page.getByRole('textbox', { name: 'New item in Unsorted' })
      await expect(line).toBeVisible()
      await line.click()
      await page.keyboard.type('U1')
      await page.keyboard.press('Enter')
      await page.keyboard.type('U2')
      const unsorted = async () => (await storedMap(page)).nodes.filter((n) => n.parentId === null && n.at === undefined).sort((a, b) => a.order - b.order).map((n) => n.text)
      await stored(unsorted).toEqual(['U1', 'U2'])
      // The line still stands at the end; clicked and left, nothing more is stored.
      await line.click()
      await expect(line).toBeFocused()
      await page.keyboard.press('Escape')
      await page.mouse.click(900, 860)
      await stored(unsorted).toEqual(['U1', 'U2'])
      expect((await storedMap(page)).nodes).toHaveLength(SAMPLE.length + 2)
    })
  }
})

test.describe('the notes popover', () => {
  test('its × closes it keeping what was typed; Tab reaches the ×; Esc still closes and keeps', async ({ page }) => {
    await openMap(page, 'outline')
    await page.locator('[data-outline-field="a"]').click()
    await page.keyboard.press('Shift+Enter')
    const notes = page.getByRole('dialog', { name: 'Details' })
    await expect(notes).toBeVisible()
    await page.keyboard.type('First words')
    await page.keyboard.press('Tab')
    const close = notes.getByRole('button', { name: 'Close' })
    await expect(close).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(notes).toHaveCount(0)
    await stored(async () => (await nodeOf(page, 'a'))?.notes).toBe('First words')
    // Back on the line.
    expect(await focusedField(page)).toEqual({ label: 'Item', value: 'a' })

    await page.keyboard.press('Shift+Enter')
    await page.keyboard.type(', more')
    await notes.getByRole('button', { name: 'Close' }).click()
    await expect(notes).toHaveCount(0)
    await stored(async () => (await nodeOf(page, 'a'))?.notes).toBe('First words, more')

    await page.keyboard.press('Shift+Enter')
    await page.keyboard.type('!')
    await page.keyboard.press('Escape')
    await expect(notes).toHaveCount(0)
    await stored(async () => (await nodeOf(page, 'a'))?.notes).toBe('First words, more!')
  })
})
