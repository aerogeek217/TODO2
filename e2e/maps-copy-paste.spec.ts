import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Copy and Paste on the Canvas with the real keys and the browser's own
 * clipboard: boxes to another map, items into a box, and text from
 * elsewhere, which goes on as it did.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const NODES: MapNode[] = [
  { id: 'Beds', parentId: null, order: 0, role: 'part', text: 'Beds', at: { x: 100, y: 100 } },
  { id: 'Mulch', parentId: 'Beds', order: 0, role: 'item', text: 'Mulch', notes: 'Two bags' },
  { id: 'Straw', parentId: 'Beds', order: 1, role: 'item', text: 'Straw' },
  { id: 'Paths', parentId: null, order: 1, role: 'part', text: 'Paths', at: { x: 500, y: 100 } },
]

async function openCanvas(page: Page): Promise<void> {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  const map = (id: number, name: string, nodes: MapNode[]) => ({ id, name, sortOrder: id, view: 'canvas', nodes, links: [], createdAt: AT, modifiedAt: AT })
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps: [map(1, 'Garden', NODES), map(2, 'House', [])], mapKinds: [] } })
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('todo2-maps-')) localStorage.removeItem(k)
    for (const id of [1, 2]) localStorage.setItem(`todo2-maps-view-${id}`, '{"x":0,"y":0,"zoom":1}')
    localStorage.setItem('todo2-maps-open-map', '1')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
}

/** Each node of map `id` as `parent › words`, in order. */
const listed = (page: Page, id: number) => expect.poll(async () => {
  const { nodes } = (await readStores(page, ['maps'])).maps?.find((m) => m.id === id) as unknown as MapDoc
  return nodes.map((n) => `${nodes.find((p) => p.id === n.parentId)?.text ?? (n.at ? '' : 'Unsorted')} › ${n.text}`)
}, { timeout: 10_000 })
const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText())
const words = (page: Page, id: string) => page.locator(`[data-map-words="${id}"]`)

test('a box copied is pasted whole on its map and on another, never what the clipboard held before', async ({ page }) => {
  await openCanvas(page)
  await page.evaluate(() => navigator.clipboard.writeText('old words'))
  await words(page, 'Beds').click()
  await page.keyboard.press('ControlOrMeta+c')
  await expect.poll(() => clipboard(page)).toBe('Beds\n  - Mulch\n  - Straw\n')
  await page.keyboard.press('ControlOrMeta+v')
  const seeded = [' › Beds', 'Beds › Mulch', 'Beds › Straw', ' › Paths']
  await listed(page, 1).toEqual([...seeded, ' › Beds', 'Beds › Mulch', 'Beds › Straw'])
  await expect(page.locator('[data-canvas-box][data-selected]')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+z')
  await listed(page, 1).toEqual(seeded)

  await page.getByRole('tab', { name: 'House' }).click()
  await page.keyboard.press('ControlOrMeta+v')
  await listed(page, 2).toEqual([' › Beds', 'Beds › Mulch', 'Beds › Straw'])
  const house = (await readStores(page, ['maps'])).maps?.find((m) => m.id === 2) as unknown as MapDoc
  expect(house.nodes.find((n) => n.text === 'Mulch')?.notes).toBe('Two bags')
})

test('items copied are pasted into the box selected; text copied elsewhere still goes to Unsorted', async ({ page }) => {
  await openCanvas(page)
  await words(page, 'Mulch').click()
  await words(page, 'Straw').click({ modifiers: ['ControlOrMeta'] })
  await page.keyboard.press('ControlOrMeta+c')
  await expect.poll(() => clipboard(page)).toBe('- Mulch\n- Straw\n')
  await page.keyboard.press('Escape')
  await words(page, 'Paths').click()
  await page.keyboard.press('ControlOrMeta+v')
  await listed(page, 1).toEqual([' › Beds', 'Beds › Mulch', 'Beds › Straw', ' › Paths', 'Paths › Mulch', 'Paths › Straw'])

  await page.evaluate(() => navigator.clipboard.writeText('Rain barrels'))
  await page.keyboard.press('ControlOrMeta+v')
  await expect.poll(async () => ((await readStores(page, ['maps'])).maps?.find((m) => m.id === 1) as unknown as MapDoc).nodes.at(-1)).toMatchObject({ text: 'Rain barrels', parentId: null })
})

test('a box moved to another map, and one cut and pasted there, keep their tasks; the move is undone from either map', async ({ page }) => {
  await openCanvas(page)
  const taskId = Number((await readStores(page, ['todos'])).todos?.[0]?.id)
  const nodes = NODES.map((n) => (n.id === 'Mulch' ? { ...n, text: 'Anything', taskId } : n))
  await writeStores(page, { clear: ['maps'], add: { maps: [1, 2].map((id) => ({ id, name: id === 1 ? 'Garden' : 'House', sortOrder: id, view: 'canvas', nodes: id === 1 ? nodes : [], links: [], createdAt: AT, modifiedAt: AT })) } })
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  const taskOn = (id: number) => expect.poll(async () => {
    const map = (await readStores(page, ['maps'])).maps?.find((m) => m.id === id) as unknown as MapDoc
    return map.nodes.filter((n) => n.taskId !== undefined).map((n) => n.taskId)
  })
  const seeded = [' › Beds', 'Beds › Anything', 'Beds › Straw', ' › Paths']

  await words(page, 'Beds').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move to…' }).click()
  await page.keyboard.type('hou')
  await expect(page.getByRole('option', { name: 'House Map' })).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await listed(page, 1).toEqual([' › Paths'])
  await listed(page, 2).toEqual([' › Beds', 'Beds › Anything', 'Beds › Straw'])
  await taskOn(2).toEqual([taskId])

  await page.getByRole('tab', { name: 'House' }).click()
  await page.locator('[data-map-canvas]').focus()
  await page.keyboard.press('ControlOrMeta+z')
  await listed(page, 1).toEqual(seeded)
  await listed(page, 2).toEqual([])

  await page.getByRole('tab', { name: 'Garden' }).click()
  await words(page, 'Beds').click()
  await page.keyboard.press('ControlOrMeta+x')
  await listed(page, 1).toEqual([' › Paths'])
  await page.getByRole('tab', { name: 'House' }).click()
  await page.keyboard.press('ControlOrMeta+v')
  await listed(page, 2).toEqual([' › Beds', 'Beds › Anything', 'Beds › Straw'])
  await taskOn(2).toEqual([taskId])
})

test('Move to… lists another map’s boxes under it; picked, the box goes in there, one step undone from either map, and the notice counts the lines removed', async ({ page }) => {
  await openCanvas(page)
  const link = (id: string, from: string, to: string) => ({ id, from, to })
  const map = (id: number, name: string, nodes: MapNode[], links: MapDoc['links'] = []) => ({ id, name, sortOrder: id, view: 'canvas', nodes, links, createdAt: AT, modifiedAt: AT })
  const house: MapNode[] = [
    { id: 'Attic', parentId: null, order: 0, role: 'part', text: 'Attic', at: { x: 100, y: 100 } },
    { id: 'Shelf', parentId: 'Attic', order: 0, role: 'part', text: 'Shelf' },
  ]
  await writeStores(page, { clear: ['maps'], add: { maps: [map(1, 'Garden', NODES, [link('l1', 'Mulch', 'Paths'), link('l2', 'Beds', 'Paths')]), map(2, 'House', house)] } })
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  const seeded = [' › Beds', 'Beds › Mulch', 'Beds › Straw', ' › Paths']
  const notice = page.locator('[data-snackbar-live]')

  await words(page, 'Beds').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move to…' }).click()
  await expect(page.getByRole('option')).toHaveText(['Unsorted', 'House Map', 'House › Attic', 'House › Attic › Shelf'])
  await page.keyboard.type('shelf')
  await expect(page.getByRole('option').first()).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await listed(page, 1).toEqual([' › Paths'])
  await listed(page, 2).toEqual([' › Attic', 'Attic › Shelf', 'Shelf › Beds', 'Beds › Mulch', 'Beds › Straw'])
  await expect(notice).toContainText('Moved “Beds” to “Shelf” on map “House” (2 lines removed)')

  await page.getByRole('tab', { name: 'House' }).click()
  await page.locator('[data-map-canvas]').focus()
  await page.keyboard.press('ControlOrMeta+z')
  await listed(page, 1).toEqual(seeded)
  await listed(page, 2).toEqual([' › Attic', 'Attic › Shelf'])

  await page.getByRole('tab', { name: 'Garden' }).click()
  await words(page, 'Mulch').click()
  await words(page, 'Straw').click({ modifiers: ['ControlOrMeta'] })
  await page.keyboard.press('ControlOrMeta+x')
  await expect(notice).toContainText('Cut 2 items (1 line removed)')
  await listed(page, 1).toEqual([' › Beds', ' › Paths'])
  // Nothing joined to it: no word of lines.
  await page.keyboard.press('ControlOrMeta+z')
  await listed(page, 1).toEqual(seeded)
  await page.keyboard.press('Escape')
  await words(page, 'Straw').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move to…' }).click()
  await page.getByRole('option', { name: 'House Map' }).click()
  await expect(notice).toContainText('Moved “Straw” to map “House”')
  await expect(notice).not.toContainText('removed')
})

test('notes with headings are pasted as boxes in view, nested as written, clear of what is there; one undo step', async ({ page }) => {
  await openCanvas(page)
  await page.locator('[data-map-canvas]').focus()
  await page.evaluate(() => navigator.clipboard.writeText('# Fair\nIn the park\n## Stalls\n- **Cakes**\n  - [Lemon](https://example.com/lemon)\n# After\n- Tidy\n'))
  await page.keyboard.press('ControlOrMeta+v')
  const seeded = [' › Beds', 'Beds › Mulch', 'Beds › Straw', ' › Paths']
  await listed(page, 1).toEqual([...seeded, ' › Fair', 'Fair › In the park', 'Fair › Stalls', 'Stalls › Cakes', 'Cakes › Lemon', ' › After', 'After › Tidy'])
  const { nodes } = (await readStores(page, ['maps'])).maps?.find((m) => m.id === 1) as unknown as MapDoc
  expect(nodes.filter((n) => n.role === 'part').map((n) => n.text)).toEqual(['Beds', 'Paths', 'Fair', 'Stalls', 'After'])
  expect(nodes.find((n) => n.text === 'Lemon')?.notes).toBe('https://example.com/lemon')
  await expect.poll(() => page.locator('[data-canvas-box]').evaluateAll((els) => {
    const tops = els.filter((el) => !el.parentElement?.closest('[data-canvas-box]')).map((el) => el.getBoundingClientRect())
    return tops.some((a, i) => tops.some((b, j) => i < j && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom))
  })).toBe(false)
  await expect(page.getByText('In the park')).toBeInViewport()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+z')
  await listed(page, 1).toEqual(seeded)
})

test('Copy link copies an address in an item’s details, on the Canvas and in the Outline; several are a list; no item without one has it', async ({ page }) => {
  await openCanvas(page)
  await page.evaluate(() => navigator.clipboard.writeText('- [Seed list](https://example.com/seeds)\n- Two at https://example.com/a and https://example.com/b.'))
  await page.keyboard.press('ControlOrMeta+v')
  await listed(page, 1).toContain('Unsorted › Seed list')
  await page.keyboard.press('Escape')
  const url = page.url()
  const copyLink = page.getByRole('menuitem', { name: 'Copy link' })

  await page.locator('[data-map-words]', { hasText: 'Seed list' }).click({ button: 'right' })
  await copyLink.click()
  await expect.poll(() => clipboard(page)).toBe('https://example.com/seeds')
  await expect(page.locator('[data-snackbar-live]')).toContainText('Copied the link')

  await page.locator('[data-map-words]', { hasText: 'Two at' }).click({ button: 'right' })
  await copyLink.click()
  await page.getByRole('menuitem', { name: 'https://example.com/b', exact: true }).click()
  await expect.poll(() => clipboard(page)).toBe('https://example.com/b')

  await words(page, 'Straw').click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Remove' })).toBeVisible()
  await expect(copyLink).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.getByRole('radio', { name: 'Outline' }).or(page.getByRole('button', { name: 'Outline', exact: true })).first().click()
  await page.locator('[data-map-outline]').getByText('Seed list').click({ button: 'right' })
  await copyLink.click()
  await expect.poll(() => clipboard(page)).toBe('https://example.com/seeds')
  // Nothing was opened.
  expect(page.context().pages()).toHaveLength(1)
  expect(page.url()).toBe(url)
})
