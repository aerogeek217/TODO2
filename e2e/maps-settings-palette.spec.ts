import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'
import { MAP_STARTER_KINDS } from '../src/models/maps/map-kind'

/**
 * Maps phase 7 in a real browser: Settings › Maps (the kinds editor, reached
 * from the top row's gear and from the palette on Maps; add, rename, color,
 * glyph, reorder, Remove with its undo on the map; every kind removed stays
 * removed), and the palette on Maps (its map commands, each doing what the
 * Maps UI does).
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const KINDS = MAP_STARTER_KINDS.map((k, i) => ({ ...k, id: i + 1, sortOrder: i }))

const item = (id: string, parentId: string | null, order: number, text: string, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text, ...extra })
const part = (id: string, order: number, text: string, x: number, y: number): MapNode =>
  ({ id, parentId: null, order, role: 'part', text, at: { x, y } })

function mapRow(id: number, name: string, nodes: MapNode[], view: 'canvas' | 'outline' = 'outline'): MapDoc & { id: number } {
  return { id, name, sortOrder: id, view, nodes, links: [], createdAt: AT, modifiedAt: AT }
}

async function seed(page: Page, maps: MapDoc[], kinds: object[] = KINDS): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Book the venue' }, { title: 'Draft the budget' }] })
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps, mapKinds: kinds } })
  await page.evaluate(() => {
    localStorage.removeItem('todo2-maps-open-map')
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas], [data-map-outline]').first().waitFor()
}

const poll = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' })
const kindsList = (page: Page) => settings(page).getByRole('list', { name: 'Types' })
const kindNames = async (page: Page) => (await kindsList(page).getByRole('listitem').allTextContents())
async function storedKinds(page: Page) {
  const { mapKinds } = await readStores(page, ['mapKinds'])
  return [...(mapKinds ?? [])].sort((a, b) => (a.sortOrder as number) - (b.sortOrder as number))
}
async function storedNode(page: Page, nodeId: string, mapId = 1) {
  const { maps } = await readStores(page, ['maps'])
  return (maps?.find((m) => m.id === mapId) as unknown as MapDoc | undefined)?.nodes.find((n) => n.id === nodeId)
}

/** Runs a palette command from the Maps page: Ctrl+K, the query, Enter on the first match. */
async function palette(page: Page, query: string, expected: RegExp): Promise<void> {
  await page.keyboard.press('Control+k')
  const field = page.getByPlaceholder(/Find items, tasks, commands|Type to filter/)
  await expect(field).toBeFocused()
  await field.pressSequentially(query)
  await expect(page.getByRole('listbox').getByRole('option').first()).toHaveText(expected)
  await page.keyboard.press('Enter')
  await expect(field).toHaveCount(0)
}

test('Settings › Maps from the top row’s gear and from the palette; kinds added, renamed, recolored, reglyphed and reordered', async ({ page }) => {
  await seed(page, [mapRow(1, 'Event', [item('a', null, 0, 'Late caterer', { kindId: 5 })])])
  await page.getByRole('navigation', { name: 'Spaces' }).getByRole('button', { name: 'Settings' }).click()
  await settings(page).getByRole('button', { name: 'Maps', exact: true }).click()
  await expect(kindsList(page).getByRole('listitem')).toHaveCount(8)
  await page.keyboard.press('Escape')
  await expect(settings(page)).toHaveCount(0)

  await palette(page, 'map types', /^Map Types…/)
  await expect(settings(page).locator('h2')).toHaveText('Maps')
  expect(await kindNames(page)).toEqual(MAP_STARTER_KINDS.map((k) => k.name))

  // Add one: a name, the Question glyph, the green preset.
  await settings(page).getByRole('button', { name: '+ Add Type' }).click()
  await page.keyboard.type('Assumption')
  await settings(page).getByRole('button', { name: /^Icon: Idea/ }).click()
  await page.getByRole('dialog', { name: 'Icon of “Assumption”' }).getByRole('button', { name: 'Question' }).click()
  await settings(page).getByRole('radio', { name: 'Green' }).check()
  await settings(page).getByRole('button', { name: 'Add', exact: true }).click()
  await poll(async () => (await storedKinds(page)).at(-1)).toMatchObject({ name: 'Assumption', icon: 'question' })

  // Rename one in place: Enter saves.
  await kindsList(page).getByText('Option', { exact: true }).click()
  const name = settings(page).getByRole('textbox', { name: 'Type name' })
  await expect(name).toBeFocused()
  await name.fill('Choice')
  await page.keyboard.press('Enter')
  await poll(async () => (await storedKinds(page)).map((k) => k.name)).toContain('Choice')

  // Reorder: Action's handle dragged to the top.
  const row = kindsList(page).getByRole('listitem').filter({ hasText: 'Action' })
  await row.hover()
  const handle = kindsList(page).getByRole('button', { name: 'Move Action', exact: true })
  const from = await handle.boundingBox()
  const top = await kindsList(page).getByRole('listitem').first().boundingBox()
  if (!from || !top) throw new Error('not drawn')
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, from.y - 20, { steps: 6 })
  await page.mouse.move(from.x + from.width / 2, top.y + 4, { steps: 12 })
  await page.mouse.up()
  await poll(async () => (await storedKinds(page))[0]?.name).toBe('Action')
  expect(await kindNames(page)).toEqual(['Action', 'Question', 'Choice', 'For', 'Against', 'Risk', 'Decision', 'Idea', 'Assumption'])

  // The item's kind picker on the map shows the edited list.
  await page.keyboard.press('Escape')
  await expect(settings(page)).toHaveCount(0)
  await page.locator('[data-outline-row="a"]').getByRole('button', { name: 'Type: Risk' }).click()
  const picker = page.getByRole('menu', { name: 'Type' })
  await expect(picker.getByRole('menuitemradio').or(picker.getByRole('menuitem'))).toHaveText(['None', 'Action', 'Question', 'Choice', 'For', 'Against', 'Risk', 'Decision', 'Idea', 'Assumption', 'Edit types…'])
})

test('Remove a kind an item has: asked first, the item loses it; Ctrl+Z on the map gives both back', async ({ page }) => {
  await seed(page, [mapRow(1, 'Event', [item('a', null, 0, 'Late caterer', { kindId: 5 }), item('b', null, 1, 'Budget', { kindId: 5 })])])
  await palette(page, 'map types', /^Map Types…/)
  await kindsList(page).getByRole('listitem').filter({ hasText: 'Risk' }).hover()
  await kindsList(page).getByRole('button', { name: 'Remove Risk' }).click()
  const confirm = page.getByRole('dialog', { name: 'Remove type' })
  await expect(confirm).toContainText('Remove Risk? On 2 items.')
  await confirm.getByRole('button', { name: 'Remove' }).click()
  await poll(async () => (await storedNode(page, 'a'))?.kindId).toBeUndefined()
  expect(await kindNames(page)).not.toContain('Risk')
  await expect(settings(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settings(page)).toHaveCount(0)
  await expect(page.locator('[data-outline-row="a"]').getByRole('button', { name: 'Type: none' })).toBeVisible()

  await page.locator('[data-outline-field="b"]').focus()
  await page.keyboard.press('Control+z')
  await poll(async () => (await storedNode(page, 'a'))?.kindId).toBe(5)
  await poll(async () => (await storedKinds(page)).map((k) => k.name)).toContain('Risk')
  await expect(page.locator('[data-outline-row="a"]').getByRole('button', { name: 'Type: Risk' })).toBeVisible()
})

test('every kind removed with a map there stays removed after a reload', async ({ page }) => {
  await seed(page, [mapRow(1, 'Event', [item('a', null, 0, 'Late caterer')])], KINDS.slice(0, 2))
  await palette(page, 'map types', /^Map Types…/)
  for (const name of ['Question', 'Option']) {
    await kindsList(page).getByRole('listitem').filter({ hasText: name }).hover()
    await kindsList(page).getByRole('button', { name: `Remove ${name}` }).click()
    await page.getByRole('dialog', { name: 'Remove type' }).getByRole('button', { name: 'Remove' }).click()
  }
  await expect(settings(page).getByText('No types yet')).toBeVisible()
  await poll(async () => (await storedKinds(page)).length).toBe(0)
  await page.reload()
  await page.locator('[data-map-outline]').waitFor()
  expect((await storedKinds(page)).length).toBe(0)
  await page.locator('[data-outline-row="a"]').getByRole('button', { name: 'Type: none' }).click()
  await expect(page.getByRole('menu', { name: 'Type' }).getByRole('menuitemradio').or(page.getByRole('menu', { name: 'Type' }).getByRole('menuitem'))).toHaveText(['None', 'Edit types…'])
})

test('the palette on Maps: new map, another map, rename, the drawing, zoom, Add tasks, Go to Tasks', async ({ page }) => {
  await seed(page, [
    mapRow(1, 'Event', [part('p', 0, 'Venue', 0, 0), item('i', 'p', 0, 'Book it'), part('q', 1, 'Far away', 2600, 1600), item('j', 'q', 0, 'Later')], 'canvas'),
    mapRow(2, 'Support', [item('s', null, 0, 'Hotline')]),
  ])
  const zoom = page.locator('[data-canvas-zoom-value]')
  await expect(zoom).toHaveText('100%')
  await palette(page, 'zoom to fit', /^Zoom to Fit/)
  await expect(zoom).not.toHaveText('100%')
  await palette(page, 'zoom to 100', /^Zoom to 100%/)
  await expect(zoom).toHaveText('100%')

  // The drawing switch.
  await palette(page, 'outline', /Outline/)
  await expect(page.locator('[data-map-outline]')).toBeVisible()
  await poll(async () => {
    const { maps } = await readStores(page, ['maps'])
    return maps?.find((m) => m.id === 1)?.view
  }).toBe('outline')

  // Rename the open map.
  await palette(page, 'map name', /^Map Name, Icon and Color…/)
  const rename = page.getByRole('dialog', { name: 'Name, icon and color' })
  await expect(rename.getByRole('textbox', { name: 'Name' })).toBeFocused()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('Launch event')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-map-tab="1"]')).toHaveText(/Launch event/)

  // Open another map.
  await palette(page, 'support', /Support/)
  await expect(page.locator('[data-map-tab="2"]')).toHaveAttribute('aria-selected', 'true')

  // Add tasks into Unsorted.
  await palette(page, 'add tasks', /^Add Tasks…/)
  await expect(page.getByRole('dialog', { name: 'Add tasks to Unsorted' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Add tasks to Unsorted' })).toHaveCount(0)

  // A new map.
  await palette(page, 'new map', /^New Map…/)
  const dialog = page.getByRole('dialog', { name: 'New map' })
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused()
  await page.keyboard.type('Garden')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('tab', { name: 'Garden' })).toHaveAttribute('aria-selected', 'true')

  // Back to Tasks.
  await palette(page, 'go to tasks', /^Go to Tasks/)
  await expect(page).toHaveURL(/#\/$/)
  await expect(page.locator('[data-ws-area]')).toBeVisible()
})
