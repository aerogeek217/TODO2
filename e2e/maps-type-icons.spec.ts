import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapNode } from '../src/models/maps/map-doc'
import { MAP_KIND_ICONS, MAP_STARTER_KINDS } from '../src/models/maps/map-kind'

/**
 * A map type's icon, picked in Settings › Maps with the app's one icon
 * picker (as a status's is): a map glyph, an app line icon and an emoji,
 * each drawn wherever the type's mark is — an item, a note, a part's title,
 * a grid row, a timeline row, the Outline, the Type list in the menu and in
 * the bar —; Recent lists the emoji in use; a reload keeps them; Save
 * picture draws them; the built-in types look as they did.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
/** The starters in their glyphs' order. */
const KINDS = MAP_KIND_ICONS.flatMap((icon) => MAP_STARTER_KINDS.filter((k) => k.icon === icon)).map((k, i) => ({ ...k, id: i + 1, sortOrder: i }))
const IDEA = 7
const FOR = 3

function dayIn(n: number): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })

function nodes(): MapNode[] {
  return [
    { id: 'P', parentId: null, order: 0, role: 'part', text: 'Part', at: { x: 60, y: 40 }, kindId: IDEA },
    item('i1', 'P', 0, { kindId: IDEA, start: dayIn(2) }),
    item('i2', 'P', 1, { kindId: FOR }),
    item('plain', 'P', 2),
    { id: 'G', parentId: null, order: 1, role: 'part', text: 'Grid', at: { x: 60, y: 300 }, form: 'grid', columns: [{ id: 'c1', name: 'Owner' }] },
    item('g1', 'G', 0, { kindId: IDEA, start: dayIn(4), cells: { c1: 'Me' } }),
    item('N', null, 2, { at: { x: 700, y: 60 }, kindId: IDEA }),
    { id: 'T', parentId: null, order: 3, role: 'timeline', text: 'Fair timeline', at: { x: 60, y: 560 } },
  ]
}

async function openMap(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await seedTaskList(page, { tasks: [{ title: 'Unrelated' }] })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Icons', sortOrder: 0, view: 'canvas', nodes: nodes(), links: [], createdAt: AT, modifiedAt: AT }], mapKinds: KINDS },
  })
  await page.evaluate(() => {
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
    localStorage.removeItem('todo2-maps-open-map')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
}

const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' })
const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })
async function storedKind(page: Page, id: number) {
  const { mapKinds } = await readStores(page, ['mapKinds'])
  return mapKinds?.find((k) => k.id === id)
}

/** Every place the Idea type's mark is drawn on the canvas: a part's title, an item, a grid row, a note, a timeline row. */
function canvasMarks(page: Page): Record<string, Locator> {
  return {
    part: page.locator('[data-canvas-box="P"] > header [data-canvas-kind="Idea"]'),
    item: page.locator('[data-canvas-item="i1"] [data-canvas-kind="Idea"]'),
    grid: page.locator('[data-canvas-item="g1"] [data-canvas-kind="Idea"]'),
    note: page.locator('[data-canvas-note="N"] [data-canvas-kind="Idea"]'),
    timeline: page.locator('[data-timeline-row="i1"] [data-app-icon]'),
  }
}

/** What a mark draws: an emoji's character, or a line icon's drawing (its SVG's inside, whatever its size). */
async function drawn(loc: Locator): Promise<string> {
  return loc.first().evaluate((el) => {
    const icon = el.matches('[data-app-icon]') ? el : el.querySelector('[data-app-icon]')
    if (!icon) return 'none'
    const kind = icon.getAttribute('data-app-icon') ?? ''
    if (kind.startsWith('emoji')) return `${kind}:${icon.textContent ?? ''}`
    return `line:${icon.querySelector('svg')?.innerHTML ?? ''}`
  })
}

async function expectEverywhere(page: Page, look: string): Promise<void> {
  for (const [where, loc] of Object.entries(canvasMarks(page))) {
    await expect.poll(() => drawn(loc), { message: where }).toBe(look)
  }
}

/** Opens Settings › Maps on the Idea row's edit, the icon picker open. */
async function openIdeaPicker(page: Page, name = 'Idea'): Promise<Locator> {
  if (!(await settings(page).isVisible())) {
    await page.getByTestId('settings-button').click()
    await settings(page).getByRole('button', { name: 'Maps', exact: true }).click()
  }
  await settings(page).locator(`[data-map-kind-row="${name}"]`).getByText(name, { exact: true }).click()
  await settings(page).getByRole('button', { name: /^Icon: / }).click()
  const picker = page.getByRole('dialog', { name: `Icon of “${name}”` })
  await expect(picker).toBeVisible()
  return picker
}

async function saveAndClose(page: Page): Promise<void> {
  await settings(page).getByRole('button', { name: 'Save' }).click()
  await expect(settings(page).getByRole('textbox', { name: 'Type name' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(settings(page)).toHaveCount(0)
}

test('a type’s icon from the app’s picker: a map glyph, a line icon, an emoji, drawn on every mark; kept across a reload', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openMap(page)
  const forBefore = await drawn(page.locator('[data-canvas-item="i2"] [data-canvas-kind="For"]'))
  const ideaBefore = await drawn(canvasMarks(page).item)
  await expectEverywhere(page, ideaBefore)

  // A map glyph: the Question glyph, first among the Icons, the eight glyphs before the app's line icons.
  let picker = await openIdeaPicker(page)
  const cells = await picker.getByRole('group', { name: 'Icons' }).getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
  expect(cells.slice(0, 9)).toEqual(['Question', 'Option', 'For', 'Against', 'Risk', 'Decision', 'Idea', 'Action', 'List'])
  expect(cells).toContain('Flag')
  expect(cells).not.toContain('Plus')
  await expect(picker.getByRole('button', { name: 'Idea', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(picker.getByRole('button', { name: 'No icon' })).toHaveCount(0)
  const questionLook = `line:${await picker.getByRole('button', { name: 'Question', exact: true }).locator('svg').innerHTML()}`
  await picker.getByRole('button', { name: 'Question', exact: true }).click()
  await expect(picker).toBeHidden()
  await saveAndClose(page)
  await stored(async () => (await storedKind(page, IDEA))?.icon).toBe('question')
  await expectEverywhere(page, questionLook)

  // An app line icon: Flag, drawn over the glyph.
  picker = await openIdeaPicker(page)
  const flagLook = `line:${await picker.getByRole('button', { name: 'Flag', exact: true }).locator('svg').innerHTML()}`
  await picker.getByRole('button', { name: 'Flag', exact: true }).click()
  await saveAndClose(page)
  await stored(async () => storedKind(page, IDEA)).toMatchObject({ icon: 'question', lineIcon: 'flag' })
  await expectEverywhere(page, flagLook)

  // An emoji (muted), typed into the Emoji tab as the OS panel does.
  picker = await openIdeaPicker(page)
  await picker.getByRole('tab', { name: 'Emoji' }).click()
  await page.keyboard.insertText('🦊')
  await page.keyboard.press('Escape')
  await expect(picker).toBeHidden()
  await saveAndClose(page)
  await stored(async () => storedKind(page, IDEA)).toMatchObject({ icon: 'question', emoji: '🦊' })
  await expect.poll(async () => (await storedKind(page, IDEA))?.lineIcon).toBeUndefined()
  await expectEverywhere(page, 'emoji-muted:🦊')

  // Recent: another type's picker lists the emoji in use.
  picker = await openIdeaPicker(page, 'Risk')
  await picker.getByRole('tab', { name: 'Emoji' }).click()
  await expect(picker.getByRole('button', { name: 'Emoji 🦊' })).toBeVisible()
  await page.keyboard.press('Escape')
  await settings(page).getByRole('button', { name: 'Cancel' }).click()
  await page.keyboard.press('Escape')
  await expect(settings(page)).toHaveCount(0)

  // The Type list, in the item's menu and in the bar.
  await page.locator('[data-canvas-item="plain"]').getByText('plain').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Type', exact: true }).hover()
  await expect.poll(() => drawn(page.getByRole('menuitemradio', { name: 'Idea' }))).toBe('emoji-muted:🦊')
  await expect.poll(() => drawn(page.getByRole('menuitemradio', { name: 'For' }))).toBe(forBefore)
  // A pick from it is one undo step.
  await page.getByRole('menuitemradio', { name: 'Idea' }).click()
  await expect.poll(() => drawn(page.locator('[data-canvas-item="plain"] [data-canvas-kind="Idea"]'))).toBe('emoji-muted:🦊')
  await page.keyboard.press('Control+z')
  await expect(page.locator('[data-canvas-item="plain"] [data-canvas-kind="Idea"]')).toHaveCount(0)
  const noteBox = await page.locator('[data-canvas-note="N"]').boundingBox()
  if (!noteBox) throw new Error('note not drawn')
  await page.mouse.click(noteBox.x + noteBox.width - 6, noteBox.y + noteBox.height - 5)
  const barType = page.getByRole('toolbar', { name: 'Note' }).getByRole('button', { name: 'Type' })
  await expect.poll(() => drawn(barType)).toBe('emoji-muted:🦊')
  await page.keyboard.press('Escape')

  // The Outline.
  await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Outline' }).click()
  await expect.poll(() => drawn(page.locator('[data-outline-row="i1"] [data-outline-kind="Idea"]'))).toBe('emoji-muted:🦊')
  await expect.poll(() => drawn(page.locator('[data-outline-row="i2"] [data-outline-kind="For"]'))).toBe(forBefore)

  // A reload keeps them.
  await page.reload()
  await page.locator('[data-map-outline]').waitFor()
  await expect.poll(() => drawn(page.locator('[data-outline-row="i1"] [data-outline-kind="Idea"]'))).toBe('emoji-muted:🦊')
  await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Canvas' }).click()
  await page.locator('[data-map-canvas]').waitFor()
  await expectEverywhere(page, 'emoji-muted:🦊')
  expect(await drawn(page.locator('[data-canvas-item="i2"] [data-canvas-kind="For"]'))).toBe(forBefore)

  // Save picture draws them without a fault.
  const download = page.waitForEvent('download')
  await page.locator('[data-map-tab="1"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Save picture' }).click()
  expect((await download).suggestedFilename()).toBe('Icons.png')
  expect(errors).toEqual([])
})

test('what a type does stays with the type: For and Against still + and –, a Question still side by side, after their icons change to other built-in glyphs', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.setViewportSize({ width: 1600, height: 1000 })
  await seedTaskList(page, { tasks: [{ title: 'Unrelated' }] })
  const QUESTION = 1
  const OPTION = 2
  const AGAINST = 4
  const meaningNodes: MapNode[] = [
    { id: 'Q', parentId: null, order: 0, role: 'part', text: 'Which stall?', at: { x: 60, y: 40 }, kindId: QUESTION },
    { id: 'O1', parentId: 'Q', order: 0, role: 'part', text: 'Cakes', kindId: OPTION },
    { id: 'O2', parentId: 'Q', order: 1, role: 'part', text: 'Plants', kindId: OPTION },
    item('Easy to sell', 'O1', 0, { kindId: FOR }),
    item('Needs a fridge', 'O1', 1, { kindId: AGAINST }),
  ]
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Stalls', sortOrder: 0, view: 'canvas', nodes: meaningNodes, links: [], createdAt: AT, modifiedAt: AT }], mapKinds: KINDS },
  })
  await page.evaluate(() => {
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
    localStorage.removeItem('todo2-maps-open-map')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  await expect(page.locator('[data-canvas-box="Q"] > [data-row]')).toHaveCount(1)

  // Each starter's glyph swapped for another built-in one in Settings › Maps.
  for (const [name, glyph] of [['For', 'Against'], ['Against', 'For'], ['Question', 'Idea'], ['Option', 'Risk']] as const) {
    const picker = await openIdeaPicker(page, name)
    await picker.getByRole('button', { name: glyph, exact: true }).click()
    await expect(picker).toBeHidden()
    await settings(page).getByRole('button', { name: 'Save' }).click()
    await expect(settings(page).getByRole('textbox', { name: 'Type name' })).toHaveCount(0)
  }
  await page.keyboard.press('Escape')
  await expect(settings(page)).toHaveCount(0)
  await stored(async () => [(await storedKind(page, FOR))?.icon, (await storedKind(page, FOR))?.meaning]).toEqual(['against', 'for'])
  await stored(async () => [(await storedKind(page, QUESTION))?.icon, (await storedKind(page, QUESTION))?.meaning]).toEqual(['idea', 'question'])

  // The Question's options still side by side, after a reload too.
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  await expect(page.locator('[data-canvas-box="Q"] > [data-row]')).toHaveCount(1)

  // Copy as text still writes For and Against as + and –.
  await page.locator('[data-map-tab="1"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Copy as text' }).click()
  const text = await page.evaluate(() => navigator.clipboard.readText())
  expect(text).toContain('+ Easy to sell')
  expect(text).toContain('– Needs a fridge')
})
