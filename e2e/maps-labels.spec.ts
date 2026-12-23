import { expect, test, type Locator, type Page } from '@playwright/test'
import { writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapLink, MapNode } from '../src/models/maps/map-doc'

/**
 * The words the Canvas reads out, pinned so they cannot drift back: the
 * canvas menu, a box's menu and its Show as ›, a note's menu,
 * an item's menu, a line's menu, a timeline's Boxes shown, and the tool
 * palette's names and keys (B for Box). None of them says part, loose,
 * link, grid, steps or Shows.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const OLD_WORDS = /\b(parts?|loose|link(ed|s)?|grid|steps|shows)\b/i

const part = (id: string, x: number, y: number, order: number): MapNode => ({ id, parentId: null, order, role: 'part', text: id, at: { x, y } })
const note = (id: string, x: number, y: number, order: number): MapNode => ({ id, parentId: null, order, role: 'item', text: id, at: { x, y } })
const item = (id: string, parentId: string, order: number): MapNode => ({ id, parentId, order, role: 'item', text: id })
const timeline = (id: string, x: number, y: number, order: number): MapNode => ({ id, parentId: null, order, role: 'timeline', text: id, at: { x, y } })

async function openMap(page: Page, nodes: MapNode[], links: MapLink[] = [], kinds: Record<string, unknown>[] = []): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Order the bunting' }] })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Spring fair', sortOrder: 0, view: 'canvas', nodes, links, createdAt: AT, modifiedAt: AT }], mapKinds: kinds },
  })
  await page.evaluate(() => { for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}') })
  await page.goto('/#/maps')
  await page.locator('[data-map-canvas]').waitFor()
}

/** The labels of menu `name`'s entries, in order. */
const entries = (page: Page, name: string) => page.getByRole('menu', { name, exact: true }).locator('[data-menu-label]').evaluateAll((els) => els.map((e) => e.getAttribute('data-menu-label')))

async function rightClick(page: Page, loc: Locator, fx = 0.5, fy = 0.5): Promise<void> {
  const b = await loc.boundingBox()
  if (!b) throw new Error('not drawn')
  await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy, { button: 'right' })
}

/** Every menu entry's label read so far, so none of them uses an old word. */
function noOldWords(labels: readonly (string | null)[]): void {
  for (const l of labels) expect(l ?? '').not.toMatch(OLD_WORDS)
}

const NODES = [
  part('Stalls', 60, 60, 0),
  item('Cakes', 'Stalls', 0),
  item('Plants', 'Stalls', 1),
  note('Raffle', 560, 60, 1),
  timeline('Timeline', 60, 420, 2),
]
const LINKS: MapLink[] = [{ id: 'l1', from: 'Cakes', to: 'Raffle', label: 'prizes' }]

test.describe('the Maps words', () => {
  test('the canvas, box, note, item, line and timeline menus', async ({ page }) => {
    await openMap(page, NODES, LINKS)

    // The canvas: a right-click on an empty spot.
    const vp = await page.locator('[data-map-canvas]').boundingBox()
    if (!vp) throw new Error('no canvas')
    await page.mouse.click(vp.x + 900, vp.y + 300, { button: 'right' })
    await expect.poll(() => entries(page, 'Canvas')).toEqual(['Box', 'Note', 'Table', 'Timeline', 'Chart', 'Board', 'Comparison…', 'Add tasks…'])
    // Under a New heading, each read in full: New box … New comparison….
    const canvasMenu = page.getByRole('menu', { name: 'Canvas', exact: true })
    await expect(canvasMenu.getByText('New', { exact: true })).toBeVisible()
    await expect(canvasMenu.getByRole('menuitem', { name: 'New box', exact: true })).toBeVisible()
    await expect(canvasMenu.getByRole('menuitem', { name: 'New comparison…', exact: true })).toBeVisible()
    // Each has an icon: its tool's from the palette, the comparison's and a task's square.
    expect(await page.getByRole('menu', { name: 'Canvas', exact: true }).locator('[data-menu-label]').evaluateAll((els) => els.filter((e) => e.querySelector('svg')).length)).toBe(8)
    await page.keyboard.press('Escape')

    // An item's dot opens the Type picker; a press on the empty canvas closes it.
    await page.locator('[data-map-node="Cakes"] [data-canvas-kind]').first().click()
    await expect(page.getByRole('menu', { name: 'Type' })).toBeVisible()
    await page.mouse.click(vp.x + 900, vp.y + 300)
    await expect(page.getByRole('menu', { name: 'Type' })).toHaveCount(0)

    // The Line tool says what it waits for over the palette; pressed off any box or note it lets go, saying it again.
    const hint = page.locator('[data-canvas-tool-hint]')
    await expect(hint).toBeHidden()
    await page.locator('[data-canvas-tool="line"]').click()
    await expect(hint).toHaveText('Click a box or note to start a line')
    const head = await page.locator('[data-canvas-box="Stalls"] > header').boundingBox()
    if (!head) throw new Error('no box')
    await page.mouse.click(head.x + head.width * 0.9, head.y + head.height * 0.5)
    await expect(hint).toHaveText('Click the box or note to connect to')
    await page.keyboard.press('Escape')
    await expect(hint).toBeHidden()
    await page.locator('[data-canvas-tool="line"]').click()
    await page.mouse.click(vp.x + 900, vp.y + 300)
    await expect(hint).toBeHidden()
    await expect(page.getByText('Line: click a box or note, then the one to connect it to.')).toBeVisible()
    await expect(page.locator('[data-canvas-tool="select"]')).toHaveAttribute('aria-pressed', 'true')

    // A box: its menu, with Show as ›.
    await rightClick(page, page.locator('[data-canvas-box="Stalls"] > header'), 0.9, 0.5)
    const box = await entries(page, 'Item Stalls')
    expect(box).toEqual(['Type', 'Status', 'Color', 'Show as', 'Add details…', 'Connect', 'New view', 'Move to…', 'More', 'Remove'])
    noOldWords(box)
    await page.getByRole('menu', { name: 'Item Stalls' }).getByRole('menuitem', { name: 'Show as' }).click()
    await expect.poll(() => page.getByRole('menuitemradio').evaluateAll((els) => els.map((e) => e.getAttribute('data-menu-label')))).toEqual(['Box', 'Note', 'Table', 'Comparison'])
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    // A note: its lines under Connect.
    await rightClick(page, page.locator('[data-canvas-note="Raffle"]'), 0.9, 0.85)
    const raffle = await entries(page, 'Item Raffle')
    expect(raffle).toEqual(['Make a task', 'Type', 'Status', 'Color', 'Show as', 'Add details…', 'Connect', 'Move to…', 'More', 'Remove'])
    noOldWords(raffle)
    await page.keyboard.press('Escape')

    // An item in a box.
    await rightClick(page, page.locator('[data-map-node="Plants"] [data-map-words]').first(), 0.3)
    const plants = await entries(page, 'Item Plants')
    expect(plants).toEqual(['Make a task', 'Type', 'Status', 'Add details…', 'Dates…', 'Connect', 'Indent', 'Outdent', 'Move to…', 'Remove'])
    await page.keyboard.press('Escape')

    // A line: its own menu, named Line.
    await page.locator('[data-map-link-label="l1"]').click({ button: 'right' })
    const line = await entries(page, 'Line')
    expect(line).toEqual(['Style', 'Ends', 'Color…', 'Edit label…', 'Reverse', 'Remove'])
    await page.keyboard.press('Escape')

    // A timeline: Boxes shown ›, a row per box, then Notes.
    await rightClick(page, page.locator('[data-map-timeline="Timeline"] > header'), 0.95, 0.5)
    expect(await entries(page, 'Item Timeline')).toEqual(['Boxes shown', 'Scale', 'Duplicate', 'Picture', 'Remove'])
    await page.getByRole('menuitem', { name: 'Boxes shown' }).click()
    await expect.poll(() => page.getByRole('menuitemcheckbox').evaluateAll((els) => els.map((e) => e.getAttribute('data-menu-label')))).toEqual(['Stalls', 'Notes'])
  })

  test('the tool palette names each tool and its key: B for Box', async ({ page }) => {
    await openMap(page, NODES)
    const palette = page.getByRole('toolbar', { name: 'Tools' })
    await expect(palette.locator('[data-canvas-tool="chart"]')).toHaveCount(0)
    await palette.getByRole('button', { name: 'Insert' }).click()
    const tools = palette.locator('[data-canvas-tool]')
    expect(await tools.evaluateAll((els) => els.map((e) => [e.getAttribute('data-tooltip'), e.getAttribute('data-tooltip-shortcut')]))).toEqual([
      ['Select', 'V'], ['Hand', 'H'], ['Box', 'B'], ['Note', 'N'], ['Table', 'G'], ['Line', 'L'], ['Timeline', 'T'], ['Chart', 'C'], ['Board', 'K'],
    ])
    await page.locator('[data-map-canvas]').click({ position: { x: 900, y: 300 } })
    await page.keyboard.press('b')
    await expect(page.getByRole('button', { name: 'Box', exact: true })).toHaveAttribute('aria-pressed', 'true')
  })
})

test('the longest menus show ten entries at most, the rest under More, none lost: a box, a table, a note, an item and a row', async ({ page }) => {
  const full = { notes: 'See https://example.com/plan', start: '2026-12-10', end: '2026-12-20' }
  await openMap(page, [
    { ...part('Stalls', 60, 60, 0), ...full }, { ...item('Cakes', 'Stalls', 0), ...full, kindId: 5 }, { ...item('Icing', 'Cakes', 0) }, item('Books', 'Stalls', 1), item('Jams', 'Stalls', 2),
    { ...part('Costs', 500, 60, 1), ...full, form: 'grid', columns: [{ id: 'c1', name: 'Lane', options: ['Now', 'Later'] }] }, { ...item('Tent', 'Costs', 0), ...full, kindId: 5 }, item('Pegs', 'Tent', 0),
    { ...note('Raffle', 60, 480, 2), ...full }, item('Prizes', 'Raffle', 0),
    { id: 'Board', parentId: null, order: 3, role: 'board', text: 'Board', at: { x: 900, y: 480 }, reads: 'Costs', board: { lanes: 'c1' } },
  ], [{ id: 'l1', from: 'Stalls', to: 'Raffle' }], [{ id: 5, name: 'Question', icon: 'question', meaning: 'question', color: '#7ec4bc', sortOrder: 0 }])
  const read = async (id: string) => {
    const top = await entries(page, `Item ${id}`)
    await page.getByRole('menuitem', { name: 'More', exact: true }).click()
    const more = await entries(page, 'More')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
    expect(top.length).toBeLessThanOrEqual(10)
    expect(top.slice(-2)).toEqual(['More', 'Remove'])
    return [...top.filter((l) => l !== 'More'), ...more].sort()
  }
  const all = (...labels: string[]) => ['Type', 'Status', 'Details…', 'Copy link', 'Dates…', 'Connect', 'Move to…', 'Remove', ...labels].sort()
  const onCanvas = ['Color', 'Show as', 'Duplicate', 'Picture']

  await rightClick(page, page.locator('[data-canvas-box="Stalls"] > header'), 0.9, 0.5)
  expect(await read('Stalls')).toEqual(all(...onCanvas, 'Add tasks…', 'Focus on box', 'New view'))
  await rightClick(page, page.locator('[data-canvas-box="Costs"] > header'), 0.9, 0.5)
  expect(await read('Costs')).toEqual(all(...onCanvas, 'Add tasks…', 'Focus on box', 'New view', 'Duplicate structure'))
  await page.locator('[data-canvas-note="Raffle"] [data-map-words]').first().click({ button: 'right' })
  expect(await read('Raffle')).toEqual(all(...onCanvas, 'Make a task'))
  await page.locator('[data-canvas-item="Cakes"] [data-map-words]').click({ button: 'right' })
  expect(await read('Cakes')).toEqual(all('Make a task', 'Number the items', 'Resolved', 'Outdent'))
  await page.locator('[data-canvas-item="Tent"] [data-map-words]').click({ button: 'right' })
  expect(await read('Tent')).toEqual(all('Make a task', 'Number the items', 'Resolved', 'Move to lane'))

  // Under More an entry works as it did, its own list too.
  await rightClick(page, page.locator('[data-canvas-box="Stalls"] > header'), 0.9, 0.5)
  await page.getByRole('menuitem', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Picture', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Save as picture' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('menuitem', { name: 'Focus on box' }).click()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Exit focus' })).toBeVisible()
})
