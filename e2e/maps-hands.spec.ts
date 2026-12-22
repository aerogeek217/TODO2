import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { drag, newestUndoStep, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * How the Canvas is handled, in a real browser with trusted mouse and keys:
 * a drag on the empty canvas selects, Space / Hand pan (from a timeline's
 * mark, a chart's dot and a board's card too), a click selects and
 * a double-click / Enter / typing edits, Delete and the arrows act on the
 * selection, the tool palette places parts, notes, timelines and lines (by
 * click, drag and key), a part's + line, Tab in a note, Unsorted's pill, the
 * fit on first open and its keys, and a right-click anywhere on the Maps
 * page opening the app's menu of what is under the pointer.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

const part = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId: null, order, role: 'part', text: id, at: { x, y }, ...extra })
const note = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId: null, order, role: 'item', text: id, at: { x, y }, ...extra })
const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text: id, ...extra })
const timeline = (id: string, x: number, y: number, order: number): MapNode =>
  ({ id, parentId: null, order, role: 'timeline', text: 'Timeline', at: { x, y } })

/** Opens map 1 on the canvas; `view: false` opens it as this browser's first time (no remembered view). */
async function openCanvas(page: Page, nodes: MapNode[], opts: { view?: boolean; links?: MapDoc['links'] } = {}): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  // Every right-click's outcome, read after the app's handlers ran (a listener on the window, last).
  await page.addInitScript(() => {
    const w = window as unknown as { __menus: boolean[] }
    w.__menus = []
    window.addEventListener('contextmenu', (e) => { w.__menus.push(e.defaultPrevented) })
  })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Hands', sortOrder: 0, view: 'canvas', nodes, links: opts.links ?? [], createdAt: AT, modifiedAt: AT }], mapKinds: [] },
  })
  await page.evaluate((view) => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('todo2-maps-')) localStorage.removeItem(k)
    if (view) localStorage.setItem('todo2-maps-view-1', JSON.stringify({ x: 0, y: 0, zoom: 1 }))
  }, opts.view !== false)
  await page.goto('/#/maps')
  await page.locator('[data-map-canvas]').waitFor()
}

async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}
const nodeOf = async (page: Page, id: string) => (await storedMap(page)).nodes.find((n) => n.id === id)
const placeOf = async (page: Page, id: string) => (await nodeOf(page, id))?.at
const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })

const topEl = (page: Page, id: string) => page.locator(`[data-canvas-top="${id}"]`)
const head = (page: Page, id: string) => page.locator(`[data-canvas-box="${id}"] > header`)
const words = (page: Page, id: string) => page.locator(`[data-map-words="${id}"]`)
const field = (page: Page, id: string) => page.locator(`[data-canvas-field="${id}"]`)
const selected = (page: Page) => page.locator('[data-map-canvas] [data-selected]')
const tool = (page: Page, name: string) => page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name, exact: true })
const canvas = (page: Page) => page.locator('[data-map-canvas]')

async function pointIn(loc: Locator, fx = 0.5, fy = 0.5): Promise<{ x: number; y: number }> {
  const b = await loc.boundingBox()
  if (!b) throw new Error('not drawn')
  return { x: b.x + b.width * fx, y: b.y + b.height * fy }
}

async function vp(page: Page) {
  const b = await canvas(page).boundingBox()
  if (!b) throw new Error('not drawn')
  return b
}

/** Whether the last right-click's default (the browser's menu) was held back. */
const lastMenuPrevented = (page: Page) => page.evaluate(() => (window as unknown as { __menus: boolean[] }).__menus.at(-1))

async function rightClickAt(page: Page, p: { x: number; y: number }): Promise<void> {
  await page.mouse.click(p.x, p.y, { button: 'right' })
}

test.describe('selecting and moving', () => {
  test('a plain drag on the empty canvas draws the box and selects parts, notes and the timeline it touches; dragging one moves them all', async ({ page }) => {
    await openCanvas(page, [part('P', 100, 100, 0), item('p1', 'P', 0), note('N', 420, 120, 1), timeline('T', 100, 420, 2), note('Far', 1000, 600, 3)])
    const v = await vp(page)
    await drag(page, { x: v.x + 60, y: v.y + 60 }, { x: v.x + 700, y: v.y + 500 }, {
      during: async () => { await expect(page.locator('[data-canvas-marquee]')).toBeVisible() },
    })
    await expect(selected(page)).toHaveCount(3)
    await expect(page.locator('[data-canvas-note="Far"]')).not.toHaveAttribute('data-selected', '')
    // Nothing panned: the drag was a box.
    expect(await placeOf(page, 'P')).toEqual({ x: 100, y: 100 })

    const n = await pointIn(topEl(page, 'N'), 0.8, 0.5)
    await drag(page, n, { x: n.x + 40, y: n.y + 30 })
    await stored(async () => [await placeOf(page, 'P'), await placeOf(page, 'N'), await placeOf(page, 'T')])
      .toEqual([{ x: 140, y: 130 }, { x: 460, y: 150 }, { x: 140, y: 450 }])
    expect(await placeOf(page, 'Far')).toEqual({ x: 1000, y: 600 })

    // Esc lets go; so does a click on the empty canvas.
    await page.keyboard.press('Escape')
    await expect(selected(page)).toHaveCount(0)
    await topEl(page, 'N').click({ position: { x: 150, y: 30 } })
    await expect(selected(page)).toHaveCount(1)
    await page.mouse.click(v.x + 900, v.y + 300)
    await expect(selected(page)).toHaveCount(0)
  })

  test('a drag started in a part’s padding is not swallowed: it moves the part', async ({ page }) => {
    await openCanvas(page, [part('P', 100, 100, 0), item('p1', 'P', 0), item('p2', 'P', 1)])
    const box = await page.locator('[data-canvas-box="P"]').boundingBox()
    if (!box) throw new Error('not drawn')
    const from = { x: box.x + box.width - 3, y: box.y + box.height / 2 }
    await drag(page, from, { x: from.x + 50, y: from.y + 20 })
    await stored(() => placeOf(page, 'P')).toEqual({ x: 150, y: 120 })
  })

  test('Space and a drag pan, over a note too; the Hand tool pans with a plain drag; the middle button pans', async ({ page }) => {
    await openCanvas(page, [note('N', 400, 300, 0)])
    const v = await vp(page)
    const at = async () => pointIn(topEl(page, 'N'), 0, 0)
    let before = await at()
    await page.keyboard.down('Space')
    await expect(canvas(page)).toHaveAttribute('data-space', '')
    await expect(canvas(page)).toHaveCSS('cursor', 'grab')
    // Starting on the note: still a pan, the note stays where it is on the map.
    const onNote = await pointIn(topEl(page, 'N'))
    await drag(page, onNote, { x: onNote.x - 60, y: onNote.y - 40 })
    await page.keyboard.up('Space')
    let after = await at()
    expect([Math.round(after.x - before.x), Math.round(after.y - before.y)]).toEqual([-60, -40])
    expect(await placeOf(page, 'N')).toEqual({ x: 400, y: 300 })
    await expect(canvas(page)).not.toHaveAttribute('data-space', '')

    await tool(page, 'Hand').click()
    await expect(tool(page, 'Hand')).toHaveAttribute('aria-pressed', 'true')
    before = await at()
    await drag(page, { x: v.x + 900, y: v.y + 500 }, { x: v.x + 800, y: v.y + 400 })
    after = await at()
    expect([Math.round(after.x - before.x), Math.round(after.y - before.y)]).toEqual([-100, -100])
    await expect(selected(page)).toHaveCount(0)

    await page.keyboard.press('v')
    await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true')
    before = await at()
    await page.mouse.move(v.x + 900, v.y + 500)
    await page.mouse.down({ button: 'middle' })
    await page.mouse.move(v.x + 960, v.y + 520, { steps: 6 })
    await page.mouse.up({ button: 'middle' })
    after = await at()
    expect([Math.round(after.x - before.x), Math.round(after.y - before.y)]).toEqual([60, 20])
  })

  test('Space or the Hand tool pans from a table’s and a chart’s and a board’s own controls too: none of them is pressed', async ({ page }) => {
    const nodes: MapNode[] = [
      part('Beds', 60, 40, 0, { form: 'grid', columns: [{ id: 'c1', name: 'Rows' }, { id: 'c2', name: 'Depth' }, { id: 'c3', name: 'Spot', options: ['Sun', 'Shade'] }] }),
      item('Carrots', 'Beds', 0, { cells: { c1: '2', c2: '4', c3: 'Sun' } }),
      item('Leeks', 'Beds', 1, { cells: { c1: '4', c3: 'Shade' } }),
      item('Chard', 'Beds', 2, { cells: { c1: '3', c2: '1' } }),
      { id: 'K', parentId: null, order: 1, role: 'chart', text: 'Chart', at: { x: 60, y: 360 }, reads: 'Beds', chart: { x: 'c1', y: 'c2' } },
      { id: 'B', parentId: null, order: 2, role: 'board', text: 'Board', at: { x: 720, y: 360 }, reads: 'Beds', board: { lanes: 'c3', unassigned: true } },
      { id: 'B2', parentId: null, order: 3, role: 'board', text: 'Other board', at: { x: 720, y: 640 }, reads: 'Beds', board: { lanes: 'c3' } },
    ]
    await openCanvas(page, nodes)
    // Room for the chart's foot and the second board's.
    await page.setViewportSize({ width: 1700, height: 1250 })
    const before = await storedMap(page)
    const origin = async () => pointIn(topEl(page, 'Beds'), 0, 0)
    // A column's grip is the last 8 px of its header; it is not drawn while a press would pan, so it is found by its place.
    await expect(page.locator('[data-grid="Beds"] [data-grid-resize="c:c1"]')).toBeVisible()
    const grips: Array<[string, Locator, number?]> = [
      ['Add row', page.locator('[data-grid-add-row="Beds"]')],
      ['a column’s grip', page.locator('[data-grid="Beds"] th[data-grid-column="c1"]'), 0.97],
      ['a column’s header', page.locator('[data-grid="Beds"] th[data-grid-column="c2"]')],
      ['the chart’s count of items shown', page.locator('[data-map-chart="K"] [data-chart-coverage]')],
      ['an Unassigned card', page.locator('[data-map-board="B"] [data-board-unassigned-cell] [data-board-card="Chard"]')],
      ['a board’s count of unassigned rows', page.locator('[data-map-board="B2"] button[data-board-unassigned-count]')],
    ]
    /** The canvas moved by the drag and by nothing else: no row added, no menu or list opened, no width or lane set. */
    const panned = async (what: string, by: { x: number; y: number }, was: { x: number; y: number }) => {
      const now = await origin()
      expect([what, Math.round(now.x - was.x), Math.round(now.y - was.y)]).toEqual([what, by.x, by.y])
      await expect(page.locator('[data-canvas-field]'), what).toHaveCount(0)
      await expect(page.getByRole('menu'), what).toHaveCount(0)
      await expect(page.locator('[data-chart-omitted], [data-board-drag], [data-dragging]'), what).toHaveCount(0)
      await expect(selected(page), what).toHaveCount(0)
      await expect(page.locator('[data-grid-col-resizing], [data-map-column-width]'), what).toHaveCount(0)
      expect((await storedMap(page)).nodes, what).toEqual(before.nodes)
    }

    for (const [what, grip, fx] of grips) {
      await expect(grip, what).toBeVisible()
      const from = await pointIn(grip, fx)
      const was = await origin()
      await page.keyboard.down('Space')
      await expect(canvas(page)).toHaveAttribute('data-space', '')
      await drag(page, from, { x: from.x + 40, y: from.y + 30 })
      await page.keyboard.up('Space')
      await panned(what, { x: 40, y: 30 }, was)
    }

    await page.keyboard.press('h')
    await expect(tool(page, 'Hand')).toHaveAttribute('aria-pressed', 'true')
    for (const [what, grip, fx] of grips) {
      await expect(grip, `Hand: ${what}`).toBeVisible()
      const from = await pointIn(grip, fx)
      const was = await origin()
      await drag(page, from, { x: from.x - 40, y: from.y - 30 })
      await panned(`Hand: ${what}`, { x: -40, y: -30 }, was)
    }

    // Back on Select they are pressed as ever, and the board's count is reached by Tab and pressed by key.
    await page.keyboard.press('v')
    await page.locator('[data-map-chart="K"] [data-chart-coverage]').click()
    await expect(page.locator('[data-chart-omitted]')).toBeVisible()
    await page.keyboard.press('Escape')
    const count = page.locator('[data-map-board="B2"] button[data-board-unassigned-count]')
    await expect(count).toHaveAccessibleName('1 unassigned: show the Unassigned lane')
    expect(await count.evaluate((el) => (el as HTMLElement).tabIndex)).toBe(0)
    await count.focus()
    await page.keyboard.press('Enter')
    await stored(async () => (await nodeOf(page, 'B2'))?.board?.unassigned).toBe(true)
    await expect(page.locator('[data-map-board="B2"] [data-board-unassigned-cell] [data-board-card="Chard"]')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Maps' })).toBeFocused()
  })

  test('Space or the Hand tool pans from a timeline’s mark, a chart’s dot and a board’s card too: nothing is moved, and the drag’s end is no click', async ({ page }) => {
    const nodes: MapNode[] = [
      part('Beds', 60, 40, 0, { form: 'grid', columns: [{ id: 'c1', name: 'Rows' }, { id: 'c2', name: 'Depth' }, { id: 'c3', name: 'Spot', options: ['Sun', 'Shade'] }] }),
      item('Carrots', 'Beds', 0, { cells: { c1: '2', c2: '4', c3: 'Sun' }, start: '2026-12-03', end: '2026-12-12' }),
      item('Leeks', 'Beds', 1, { cells: { c1: '4', c2: '2', c3: 'Shade' }, start: '2026-12-08', end: '2026-12-20' }),
      timeline('T', 60, 240, 1),
      { id: 'K', parentId: null, order: 2, role: 'chart', text: 'Chart', at: { x: 60, y: 480 }, reads: 'Beds', chart: { x: 'c1', y: 'c2' } },
      { id: 'B', parentId: null, order: 3, role: 'board', text: 'Board', at: { x: 720, y: 480 }, reads: 'Beds', board: { lanes: 'c3' } },
    ]
    await openCanvas(page, nodes)
    const before = await storedMap(page)
    const origin = async () => pointIn(topEl(page, 'Beds'), 0, 0)
    const grips: Array<[string, Locator]> = [
      ['a timeline’s bar', page.locator('[data-map-timeline="T"] [data-timeline-row="Carrots"] [data-timeline-mark="bar"]')],
      ['a chart’s dot', page.locator('[data-map-chart="K"] g[data-chart-dot="Leeks"]')],
      ['a dot’s words', page.locator('[data-map-chart="K"] [data-chart-label="Carrots"]')],
      ['a board’s card', page.locator('[data-map-board="B"] [data-board-card="Carrots"]')],
    ]
    /** The canvas moved by the drag and by nothing else: no field opened, nothing selected, the map as it was. */
    const panned = async (what: string, by: { x: number; y: number }, was: { x: number; y: number }) => {
      const now = await origin()
      expect([what, Math.round(now.x - was.x), Math.round(now.y - was.y)]).toEqual([what, by.x, by.y])
      await expect(page.locator('[data-canvas-field]'), what).toHaveCount(0)
      await expect(page.locator('[data-board-drag], [data-dragging]'), what).toHaveCount(0)
      await expect(selected(page), what).toHaveCount(0)
      expect((await storedMap(page)).nodes, what).toEqual(before.nodes)
    }

    // Space held: the press on each is the canvas's, as it is on a box or a note.
    for (const [what, grip] of grips) {
      const from = await pointIn(grip)
      const was = await origin()
      await page.keyboard.down('Space')
      await expect(canvas(page)).toHaveAttribute('data-space', '')
      await drag(page, from, { x: from.x + 40, y: from.y + 30 })
      await page.keyboard.up('Space')
      await panned(what, { x: 40, y: 30 }, was)
    }

    // The Hand tool: the same with a plain drag.
    await page.keyboard.press('h')
    await expect(tool(page, 'Hand')).toHaveAttribute('aria-pressed', 'true')
    for (const [what, grip] of grips) {
      const from = await pointIn(grip)
      const was = await origin()
      await drag(page, from, { x: from.x - 40, y: from.y - 30 })
      await panned(`Hand: ${what}`, { x: -40, y: -30 }, was)
    }

    // Back on Select, the same drags are the mark's and the card's own again.
    await page.keyboard.press('v')
    const card = page.locator('[data-map-board="B"] [data-board-card="Carrots"]')
    await drag(page, await pointIn(card), await pointIn(page.locator('[data-map-board="B"] [data-board-cell="Shade"]'), 0.5, 0.8))
    await stored(async () => (await nodeOf(page, 'Carrots'))?.cells?.c3).toBe('Shade')
    const bar = page.locator('[data-map-timeline="T"] [data-timeline-row="Leeks"] [data-timeline-mark="bar"]')
    const at = await pointIn(bar)
    await drag(page, at, { x: at.x + 60, y: at.y })
    await stored(async () => (await nodeOf(page, 'Leeks'))?.start).not.toBe('2026-12-08')
  })

  test('Ctrl+A selects every top-level thing; Delete removes them as one step with the undo bar, and Ctrl+Z brings them back', async ({ page }) => {
    await openCanvas(page, [part('P', 100, 100, 0), item('p1', 'P', 0), note('N', 500, 100, 1), timeline('T', 100, 400, 2), item('u1', null, 3)])
    await page.keyboard.press('Control+a')
    await expect(selected(page)).toHaveCount(3)
    await page.keyboard.press('Delete')
    await stored(async () => (await storedMap(page)).nodes.map((n) => n.id)).toEqual(['u1'])
    expect(await newestUndoStep(page)).toBe('Removed 3 items')
    await expect(page.locator('[data-snackbar-live]')).toContainText('Removed 3 items')
    await page.keyboard.press('Control+z')
    await stored(async () => (await storedMap(page)).nodes.length).toBe(5)
  })
})

test.describe('select, then edit', () => {
  test('a click on a part’s title selects it and types nothing; a click on its words then puts the caret there', async ({ page }) => {
    await openCanvas(page, [part('Plan', 100, 100, 0), item('p1', 'Plan', 0)])
    await words(page, 'Plan').click()
    await expect(page.locator('[data-canvas-box="Plan"]')).toHaveAttribute('data-selected', '')
    await expect(field(page, 'Plan')).toHaveCount(0)
    await expect(words(page, 'Plan')).toHaveCSS('cursor', 'text')
    await words(page, 'Plan').click()
    await expect(field(page, 'Plan')).toBeFocused()
    // An item inside the part types at once on a click, as ever.
    await words(page, 'p1').click()
    await expect(field(page, 'p1')).toBeFocused()
  })

  test('a note: Enter edits, Esc leaves it selected and a second Esc lets go; a letter typed then goes after its words; a double-click edits', async ({ page }) => {
    await openCanvas(page, [note('Idea', 300, 200, 0), note('Other', 700, 200, 1)])
    await topEl(page, 'Idea').click({ position: { x: 150, y: 30 } })
    await expect(page.locator('[data-canvas-note="Idea"]')).toHaveAttribute('data-selected', '')
    await page.keyboard.press('Enter')
    await expect(field(page, 'Idea')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('region', { name: 'Maps' })).toBeFocused()
    await expect(page.locator('[data-canvas-note="Idea"]')).toHaveAttribute('data-selected', '')
    await page.keyboard.press('Escape')
    await expect(selected(page)).toHaveCount(0)
    await topEl(page, 'Idea').click({ position: { x: 150, y: 30 } })
    // A character that is no tool's letter starts words after the note's own, and puts the caret there.
    await page.keyboard.type('q')
    await expect(field(page, 'Idea')).toBeFocused()
    await page.keyboard.type('uickly')
    await page.keyboard.press('Escape')
    await stored(async () => (await nodeOf(page, 'Idea'))?.text).toBe('Idea quickly')
    await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true')

    await topEl(page, 'Other').dblclick({ position: { x: 150, y: 30 } })
    await expect(field(page, 'Other')).toBeFocused()
  })

  test('Delete removes the one selected with the undo bar; arrows nudge it 8, Shift 32, one undo step a run, pushing a neighbor', async ({ page }) => {
    await openCanvas(page, [part('A', 100, 100, 0), item('a1', 'A', 0), part('B', 100, 300, 1), item('b1', 'B', 0), note('N', 700, 100, 2)])
    await words(page, 'A').click()
    await expect(page.locator('[data-canvas-box="A"]')).toHaveAttribute('data-selected', '')
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Shift+ArrowDown')
    await stored(() => placeOf(page, 'A')).toEqual({ x: 124, y: 132 })
    await page.keyboard.press('Control+z')
    await stored(() => placeOf(page, 'A')).toEqual({ x: 100, y: 100 })

    // Nudged down into B: B is pushed, as after a drag, and both go back in one step.
    const a = await page.locator('[data-canvas-top="A"]').evaluate((el: HTMLElement) => el.offsetHeight)
    const steps = Math.ceil((300 - 100 - a) / 32) + 1
    for (let i = 0; i < steps; i++) await page.keyboard.press('Shift+ArrowDown')
    await stored(async () => (await placeOf(page, 'B'))?.y).toBeGreaterThan(300)
    await page.keyboard.press('Control+z')
    await stored(async () => [await placeOf(page, 'A'), await placeOf(page, 'B')]).toEqual([{ x: 100, y: 100 }, { x: 100, y: 300 }])

    await topEl(page, 'N').click({ position: { x: 150, y: 30 } })
    await page.keyboard.press('Backspace')
    await stored(async () => (await nodeOf(page, 'N'))).toBeUndefined()
    expect(await newestUndoStep(page)).toBe('Removed “N”')
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'N'))?.at).toEqual({ x: 700, y: 100 })
  })
})

test.describe('the tool palette', () => {
  test('Note by click then click: placed there with the caret, the tool back to Select; Esc disarms', async ({ page }) => {
    await openCanvas(page, [part('A', 40, 40, 0)])
    const v = await vp(page)
    await tool(page, 'Note').click()
    await expect(tool(page, 'Note')).toHaveAttribute('aria-pressed', 'true')
    await expect(canvas(page)).toHaveCSS('cursor', 'crosshair')
    await page.mouse.click(v.x + 600, v.y + 400)
    await page.keyboard.type('Placed')
    await page.keyboard.press('Escape')
    await stored(async () => (await storedMap(page)).nodes.find((n) => n.text === 'Placed')?.at).toEqual({ x: 588, y: 386 })
    await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true')

    await tool(page, 'Box').click()
    await page.keyboard.press('Escape')
    await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true')
    await page.mouse.click(v.x + 900, v.y + 500)
    expect((await storedMap(page)).nodes).toHaveLength(2)
  })

  test('Part dragged out of the palette is placed where it is let go, its title taking the caret', async ({ page }) => {
    await openCanvas(page, [])
    const v = await vp(page)
    const from = await pointIn(tool(page, 'Box'))
    await drag(page, from, { x: v.x + 500, y: v.y + 300 }, {
      during: async () => { await expect(page.locator('[data-canvas-tool-ghost="part"]')).toBeVisible() },
    })
    await page.keyboard.type('Dropped')
    await page.keyboard.press('Escape')
    await stored(async () => (await storedMap(page)).nodes.find((n) => n.text === 'Dropped'))
      .toMatchObject({ role: 'part', at: { x: 488, y: 286 } })
    await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true')
  })

  test('the keys: T then a click makes a timeline; P a part; L, then two items, a line', async ({ page }) => {
    await openCanvas(page, [part('A', 40, 40, 0), item('a1', 'A', 0), note('N', 600, 60, 1)])
    const v = await vp(page)
    await page.keyboard.press('t')
    await expect(tool(page, 'Timeline')).toHaveAttribute('aria-pressed', 'true')
    await page.mouse.click(v.x + 200, v.y + 500)
    await page.keyboard.press('Escape')
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'timeline').length).toBe(1)

    await page.keyboard.press('b')
    await page.mouse.click(v.x + 800, v.y + 500)
    // (A part left blank is taken back: it is named.)
    await page.keyboard.type('Two')
    await page.keyboard.press('Escape')
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'part').length).toBe(2)

    await page.keyboard.press('l')
    await expect(tool(page, 'Line')).toHaveAttribute('aria-pressed', 'true')
    await words(page, 'a1').click()
    await expect(canvas(page)).toHaveAttribute('data-linking', '')
    await topEl(page, 'N').click({ position: { x: 150, y: 30 } })
    await stored(async () => (await storedMap(page)).links.map((l) => [l.from, l.to])).toEqual([['a1', 'N']])
    await page.keyboard.press('Escape')
  })

  test('the Table tool places a table named Table, its name selected; G arms it', async ({ page }) => {
    await openCanvas(page, [])
    const canvas = await page.locator('[data-map-canvas]').boundingBox()
    if (!canvas) throw new Error('no canvas')
    await tool(page, 'Table').click()
    await expect(tool(page, 'Table')).toHaveAttribute('aria-pressed', 'true')
    await page.mouse.click(canvas.x + 300, canvas.y + 200)
    // Ready to type in: one column of its own beside Item, three blank rows, no date columns.
    await stored(async () => (await storedMap(page)).nodes.map((n) => [n.role, n.form, n.text, n.at !== undefined]))
      .toEqual([['part', 'grid', 'Table', true], ['item', undefined, '', false], ['item', undefined, '', false], ['item', undefined, '', false]])
    await expect(page.locator('[data-grid] thead th')).toHaveText(['Item', 'Column', ''])
    await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.type('Stalls')
    await stored(async () => (await storedMap(page)).nodes.map((n) => n.text)).toEqual(['Stalls', '', '', ''])
    // Enter in its name goes to the first blank row, Tab on to the column, Enter down the column.
    await page.keyboard.press('Enter')
    await page.keyboard.type('Cakes')
    await page.keyboard.press('Tab')
    await page.keyboard.type('12')
    await page.keyboard.press('Enter')
    await stored(async () => (await storedMap(page)).nodes.map((n) => [n.text, n.cells?.c1])).toEqual([['Stalls', undefined], ['Cakes', '12'], ['', undefined], ['', undefined]])
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.keyboard.press('g')
    await expect(tool(page, 'Table')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Escape')
  })

  test('Enter at the end of a table row goes down into a blank row below, and makes one only past the last', async ({ page }) => {
    await openCanvas(page, [])
    const canvas = await page.locator('[data-map-canvas]').boundingBox()
    if (!canvas) throw new Error('no canvas')
    await tool(page, 'Table').click()
    await page.mouse.click(canvas.x + 300, canvas.y + 200)
    await page.keyboard.type('Stalls')
    // The table's name, then its rows in their order.
    const texts = async () => {
      const nodes = (await storedMap(page)).nodes
      const rows = nodes.filter((n) => n.parentId !== null).sort((x, y) => x.order - y.order)
      return [...nodes.filter((n) => n.parentId === null), ...rows].map((n) => n.text)
    }
    // Down the three blank rows a new table starts with, typing in each: no row made above them.
    for (const name of ['Cakes', 'Pies', 'Jam']) {
      await page.keyboard.press('Enter')
      await page.keyboard.type(name)
    }
    await stored(texts).toEqual(['Stalls', 'Cakes', 'Pies', 'Jam'])
    // Past the last row a new one is made, and taken back when left blank.
    await page.keyboard.press('Enter')
    await stored(async () => (await texts()).length).toBe(5)
    await page.keyboard.press('Escape')
    await stored(texts).toEqual(['Stalls', 'Cakes', 'Pies', 'Jam'])
    // A row with words below: Enter makes a row between, as before.
    await page.locator('[data-map-words]', { hasText: 'Cakes' }).click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Bread')
    await stored(texts).toEqual(['Stalls', 'Cakes', 'Bread', 'Pies', 'Jam'])
  })

  test('each tool’s tooltip names it and its key', async ({ page }) => {
    await openCanvas(page, [])
    await tool(page, 'Insert').press('Enter')
    await expect(tool(page, 'Timeline')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(tool(page, 'Insert')).toBeFocused()
    await tool(page, 'Insert').click()
    for (const [name, key] of [['Select', 'V'], ['Hand', 'H'], ['Box', 'B'], ['Note', 'N'], ['Table', 'G'], ['Timeline', 'T'], ['Chart', 'C'], ['Board', 'K'], ['Line', 'L']]) {
      await expect(tool(page, name)).toHaveAttribute('data-tooltip', name)
      await expect(tool(page, name)).toHaveAttribute('data-tooltip-shortcut', key)
    }
  })
})

test.describe('making inside', () => {
  test('a part’s + line adds an item at the foot of its stack, the caret in it', async ({ page }) => {
    await openCanvas(page, [part('P', 100, 100, 0), item('p1', 'P', 0)])
    await head(page, 'P').hover()
    const add = page.locator('[data-canvas-add="P"]')
    await expect(add).toBeVisible()
    await add.click()
    await page.keyboard.type('Second')
    await page.keyboard.press('Escape')
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.parentId === 'P').sort((a, b) => a.order - b.order).map((n) => n.text))
      .toEqual(['p1', 'Second'])
  })

  test('Tab in a note after another note makes it an item under that note; Shift+Tab makes it a note again', async ({ page }) => {
    await openCanvas(page, [note('First', 300, 100, 0), note('Second', 300, 220, 1)])
    await topEl(page, 'Second').dblclick({ position: { x: 150, y: 20 } })
    await page.keyboard.press('Tab')
    await stored(async () => (await nodeOf(page, 'Second'))?.parentId).toBe('First')
    await expect(field(page, 'Second')).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await stored(async () => (await nodeOf(page, 'Second'))?.parentId).toBeNull()
    const back = await nodeOf(page, 'Second')
    expect(back?.role).toBe('item')
    expect((back?.at?.y ?? 0) > 100).toBe(true)
  })

  test('a blank note made by Enter in a note and left by Esc is taken back', async ({ page }) => {
    await openCanvas(page, [note('Only', 300, 200, 0)])
    await topEl(page, 'Only').dblclick({ position: { x: 150, y: 20 } })
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await storedMap(page)).nodes.length).toBe(2)
    await page.keyboard.press('Escape')
    await stored(async () => (await storedMap(page)).nodes.length).toBe(1)
  })

  test('a blank item made by Enter and left untouched is taken back, its bar’s menu open or not; one typed in, or made above the caret, stays', async ({ page }) => {
    await openCanvas(page, [part('Risks', 300, 200, 0), item('Alpha', 'Risks', 0)])
    const count = async () => (await storedMap(page)).nodes.length
    // Enter at an item's end, then Esc: taken back, its box selected.
    await words(page, 'Alpha').click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await stored(count).toBe(3)
    await page.keyboard.press('Escape')
    await stored(count).toBe(2)
    await expect(page.locator('[data-canvas-box="Risks"]')).toHaveAttribute('data-selected', '')
    // Enter on the box's title (its first item), then a click on the empty canvas: taken back too.
    await words(page, 'Risks').click()
    await expect(field(page, 'Risks')).toBeFocused()
    await page.keyboard.press('Enter')
    await stored(count).toBe(3)
    const v = await vp(page)
    await page.mouse.click(v.x + 900, v.y + 500)
    await stored(count).toBe(2)
    // Typed in: it stays.
    await words(page, 'Alpha').click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Beta')
    await page.keyboard.press('Escape')
    await stored(async () => (await storedMap(page)).nodes.map((n) => n.text).sort()).toEqual(['Alpha', 'Beta', 'Risks'])
    // Its bar's Type pressed while it is blank: it stays while the menu is open; the menu closed and the item left
    // untouched, it is taken back.
    const beta = (await storedMap(page)).nodes.find((n) => n.text === 'Beta')?.id ?? ''
    await words(page, beta).click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await stored(count).toBe(4)
    await page.mouse.move(v.x + 10, v.y + 10)
    await page.locator('[data-map-item-bar]').getByRole('button', { name: 'Type' }).click()
    await expect(page.getByRole('menu')).toBeVisible()
    await expect.poll(count).toBe(4)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
    // The caret back in it.
    await expect(page.locator('textarea[data-canvas-field]')).toBeFocused()
    await page.keyboard.press('Escape')
    await stored(count).toBe(3)
    // Enter at the start of an item's words: a blank line above, the caret staying put; Esc keeps it.
    await words(page, 'Alpha').click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Enter')
    await stored(count).toBe(4)
    await expect(field(page, 'Alpha')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect.poll(count).toBe(4)
  })
})

test.describe('Unsorted and the view', () => {
  test('Unsorted collapses to a pill by its chevron, stays so after a reload, and its header’s menu opens it again', async ({ page }) => {
    await openCanvas(page, [part('A', 40, 40, 0), item('u1', null, 1), item('u2', null, 2)])
    const strip = page.getByRole('group', { name: 'Unsorted' })
    await strip.getByRole('button', { name: 'Collapse' }).click()
    await expect(strip.getByRole('button', { name: /Unsorted\s*2/ })).toBeVisible()
    await expect(page.locator('[data-canvas-unsorted-row]')).toHaveCount(0)
    await page.reload()
    await page.locator('[data-map-canvas]').waitFor()
    await expect(page.locator('[data-canvas-unsorted][data-folded]')).toBeVisible()
    await rightClickAt(page, await pointIn(page.locator('[data-canvas-unsorted]')))
    expect(await lastMenuPrevented(page)).toBe(true)
    await page.getByRole('menu', { name: 'Unsorted' }).getByRole('menuitem', { name: 'Expand' }).click()
    await expect(page.locator('[data-canvas-unsorted-row]')).toHaveCount(2)
  })

  test('a map opened for the first time opens fitted; Shift+0 is 100% and Shift+1 fits again; the zoom menu names the keys', async ({ page }) => {
    await openCanvas(page, [part('A', 40, 40, 0), item('a1', 'A', 0), note('Far', 2400, 1400, 1)], { view: false })
    const readout = page.locator('[data-canvas-zoom-value]')
    await expect(readout).not.toHaveText('100%')
    const fitted = await readout.textContent()
    await page.keyboard.press('Shift+Digit0')
    await expect(readout).toHaveText('100%')
    await page.keyboard.press('Shift+Digit1')
    await expect(readout).toHaveText(fitted ?? '')
    await readout.click()
    const menu = page.getByRole('menu', { name: 'Zoom' })
    await expect(menu.getByRole('menuitem', { name: /Zoom to fit/ })).toContainText('Shift+1')
    await expect(menu.getByRole('menuitem', { name: /Zoom to 100%/ })).toContainText('Shift+0')
  })
})

test.describe('a right-click anywhere opens the app’s menu', () => {
  test('on an item’s field with the caret (right of its words too), its dot, a part’s padding, a grid’s edge, a timeline, the canvas', async ({ page }) => {
    await openCanvas(page, [
      part('P', 100, 80, 0), item('p1', 'P', 0, { text: 'Neighbors want a fair' }),
      part('G', 600, 80, 1, { form: 'grid' }), item('g1', 'G', 0),
      timeline('T', 100, 400, 2),
    ])
    const menu = page.getByRole('menu')
    // The field with the caret, far right of its words.
    await words(page, 'p1').click()
    const f = await field(page, 'p1').boundingBox()
    if (!f) throw new Error('not drawn')
    await rightClickAt(page, { x: f.x + f.width - 4, y: f.y + f.height / 2 })
    expect(await lastMenuPrevented(page)).toBe(true)
    await expect(menu).toHaveAttribute('aria-label', 'Item Neighbors want a fair')
    await page.keyboard.press('Escape')

    // With words selected in the field, the browser keeps its menu (Copy, Paste).
    await words(page, 'p1').click()
    await field(page, 'p1').evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 6))
    await rightClickAt(page, { x: f.x + 10, y: f.y + f.height / 2 })
    expect(await lastMenuPrevented(page)).toBe(false)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    // The item's handle, just right of its words.
    await words(page, 'p1').hover()
    const dot = page.locator('[data-map-link-handle][data-side="right"]:not([hidden])')
    await expect(dot).toBeVisible()
    await rightClickAt(page, await pointIn(dot))
    expect(await lastMenuPrevented(page)).toBe(true)
    await expect(menu).toHaveAttribute('aria-label', 'Item Neighbors want a fair')
    await page.keyboard.press('Escape')

    // A part's padding, and a grid part's padding past its table: the part's menu.
    const pBox = await page.locator('[data-canvas-box="P"]').boundingBox()
    if (!pBox) throw new Error('not drawn')
    await rightClickAt(page, { x: pBox.x + pBox.width - 3, y: pBox.y + pBox.height / 2 })
    await expect(menu).toHaveAttribute('aria-label', 'Item P')
    await page.keyboard.press('Escape')
    const gBox = await page.locator('[data-canvas-box="G"]').boundingBox()
    if (!gBox) throw new Error('not drawn')
    await rightClickAt(page, { x: gBox.x + gBox.width - 3, y: gBox.y + gBox.height - 4 })
    expect(await lastMenuPrevented(page)).toBe(true)
    await expect(menu).toHaveAttribute('aria-label', 'Item G')
    await page.keyboard.press('Escape')

    // A timeline's body: its own menu (Shows ›).
    await rightClickAt(page, await pointIn(page.locator('[data-map-timeline="T"]'), 0.9, 0.85))
    await expect(menu.getByRole('menuitem', { name: 'Boxes shown' })).toBeVisible()
    await page.keyboard.press('Escape')

    // The empty canvas, and the zoom readout.
    const v = await vp(page)
    await rightClickAt(page, { x: v.x + 1100, y: v.y + 600 })
    await expect(page.getByRole('menu', { name: 'Canvas' })).toBeVisible()
    await page.keyboard.press('Escape')
    await rightClickAt(page, await pointIn(page.locator('[data-canvas-zoom]'), 0.1))
    await expect(page.getByRole('menu', { name: 'Zoom' })).toBeVisible()
    await page.keyboard.press('Escape')
    expect(await page.evaluate(() => (window as unknown as { __menus: boolean[] }).__menus.filter((p) => !p).length)).toBe(1)
  })

  test('in the Outline past the lines, and on the Maps top row past the tabs', async ({ page }) => {
    await openCanvas(page, [part('A', 40, 40, 0), item('a1', 'A', 0)])
    await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Outline' }).click()
    const row = await page.locator('[data-outline-row="a1"]').boundingBox()
    const outline = await page.locator('[data-map-outline]').boundingBox()
    if (!row || !outline) throw new Error('not drawn')
    // Beside the outline's column, level with a1.
    await rightClickAt(page, { x: outline.x + outline.width + 60, y: row.y + row.height / 2 })
    expect(await lastMenuPrevented(page)).toBe(true)
    await expect(page.getByRole('menu', { name: 'Item a1' })).toBeVisible()
    await page.keyboard.press('Escape')

    const bar = await page.getByRole('banner', { name: 'Maps' }).or(page.locator('header[data-maps-top-row]')).first().boundingBox()
    if (!bar) throw new Error('not drawn')
    const tabs = await page.locator('[data-map-tab]').last().boundingBox()
    if (!tabs) throw new Error('not drawn')
    await rightClickAt(page, { x: tabs.x + tabs.width + 120, y: bar.y + bar.height / 2 })
    expect(await lastMenuPrevented(page)).toBe(true)
    await expect(page.getByRole('menu', { name: 'Map Hands' })).toBeVisible()
  })
})
