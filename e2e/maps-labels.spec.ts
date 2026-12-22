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

async function openMap(page: Page, nodes: MapNode[], links: MapLink[] = []): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Order the bunting' }] })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Spring fair', sortOrder: 0, view: 'canvas', nodes, links, createdAt: AT, modifiedAt: AT }], mapKinds: [] },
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
    expect(box).toEqual(expect.arrayContaining(['Add tasks…', 'Type', 'Color', 'Show as', 'Add details…', 'Dates…', 'Connect', 'New view', 'Duplicate', 'Picture', 'Move to…', 'Remove']))
    // Short enough to read: what belongs together opens under one row.
    expect(box.length).toBeLessThanOrEqual(14)
    noOldWords(box)
    await page.getByRole('menu', { name: 'Item Stalls' }).getByRole('menuitem', { name: 'Show as' }).click()
    await expect.poll(() => page.getByRole('menuitemradio').evaluateAll((els) => els.map((e) => e.getAttribute('data-menu-label')))).toEqual(['Box', 'Note', 'Table', 'Comparison'])
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    // A note: its lines under Connect.
    await rightClick(page, page.locator('[data-canvas-note="Raffle"]'), 0.9, 0.85)
    const raffle = await entries(page, 'Item Raffle')
    expect(raffle).toEqual(expect.arrayContaining(['Make a task', 'Type', 'Color', 'Add details…', 'Show as', 'Dates…', 'Connect', 'Remove']))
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
