import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { newestUndoStep, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapLink, MapNode } from '../src/models/maps/map-doc'

/**
 * How lines are drawn, attached, labeled and styled on the Canvas, in a real
 * browser with a trusted mouse and keys: the handles on a node's sides and
 * their measured targets at two zooms; a line kept to the sides it was
 * dragged from and dropped on, through a move; lines to a part, a nested
 * part, a grid part and a part's heading row in a grid; a timeline refused
 * with its reason; a click selects a line and shows its bar, Delete removes
 * it, a double-click labels it; Style, Ends, Color, Reverse with undo; a
 * selected line's end moved; an old map drawn as it always was; the hit band
 * zoomed out; Save picture with styled lines.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

const part = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId: null, order, role: 'part', text: id, at: { x, y }, ...extra })
const note = (id: string, x: number, y: number, order: number): MapNode =>
  ({ id, parentId: null, order, role: 'item', text: id, at: { x, y } })
const item = (id: string, parentId: string | null, order: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text: id, ...extra })

async function openMap(page: Page, nodes: MapNode[], links: MapLink[] = [], zoom = 1): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps: [{ id: 1, name: 'Lines', sortOrder: 0, view: 'canvas', nodes, links, createdAt: AT, modifiedAt: AT }], mapKinds: [] } })
  await page.evaluate((z) => { for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, JSON.stringify({ x: 0, y: 0, zoom: z })) }, zoom)
  await page.goto('/#/maps')
  await page.locator('[data-map-canvas]').waitFor()
}

async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}
const storedLinks = async (page: Page) => (await storedMap(page)).links
const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })

type Pt = { x: number; y: number }

const nodeEl = (page: Page, id: string) => page.locator(`[data-map-node="${id}"]`).first()
const lineOf = (page: Page, id: string) => page.locator(`[data-map-link="${id}"]`)
const handleOf = (page: Page, id: string, side: string) => page.locator(`[data-map-link-handle][data-node="${id}"][data-side="${side}"]:not([hidden])`)
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Line' })
const toPage = (page: Page) => page.getByRole('region', { name: 'Maps' }).focus()

async function middleOf(loc: Locator, fx = 0.5, fy = 0.5): Promise<Pt> {
  const b = await loc.boundingBox()
  if (!b) throw new Error('not drawn')
  return { x: b.x + b.width * fx, y: b.y + b.height * fy }
}

/** A point a fraction `t` along line `id`'s drawn path, in page pixels. */
async function onLine(page: Page, id: string, t = 0.5): Promise<Pt> {
  // Drawn once its ends are measured.
  await expect(page.locator(`[data-map-link="${id}"] path[data-line]`).first()).toHaveAttribute('d', /^M/)
  return page.evaluate(([linkId, f]) => {
    const world = document.querySelector<HTMLElement>('[data-canvas-world]')
    const path = document.querySelector<SVGPathElement>(`[data-map-link="${linkId}"] path[data-line]`)
    if (!world || !path) throw new Error('no line')
    const o = world.getBoundingClientRect()
    const zoom = Number(/scale\(([\d.]+)\)/.exec(world.style.transform)?.[1] ?? 1)
    const p = path.getPointAtLength(path.getTotalLength() * Number(f))
    return { x: o.left + p.x * zoom, y: o.top + p.y * zoom }
  }, [id, t] as const)
}

/** Line `id`'s two ends, in page pixels. */
async function lineEnds(page: Page, id: string): Promise<{ start: Pt; end: Pt; zoom: number }> {
  return page.evaluate((linkId) => {
    const world = document.querySelector<HTMLElement>('[data-canvas-world]')
    const path = document.querySelector(`[data-map-link="${linkId}"] path[data-line]`)
    if (!world || !path) throw new Error('no line')
    const o = world.getBoundingClientRect()
    const zoom = Number(/scale\(([\d.]+)\)/.exec(world.style.transform)?.[1] ?? 1)
    const n = (path.getAttribute('d') ?? '').match(/-?[\d.]+/g)?.map(Number) ?? []
    const at = (i: number) => ({ x: o.left + (n[i] ?? NaN) * zoom, y: o.top + (n[i + 1] ?? NaN) * zoom })
    return { start: at(0), end: at(6), zoom }
  }, id)
}

/** A box's or a note's four sides' middles as lines meet them (its title's middle for left and right), in page pixels: the box as drawn (under its + line while it shows). */
async function sidesOf(page: Page, id: string): Promise<Record<'left' | 'right' | 'top' | 'bottom', Pt>> {
  return page.evaluate((nodeId) => {
    const el = document.querySelector<HTMLElement>(`[data-map-node="${nodeId}"]`)
    if (!el) throw new Error('no node')
    const r = el.getBoundingClientRect()
    const head = el.querySelector(':scope > header')?.getBoundingClientRect()
    const cy = head ? head.top + head.height / 2 : r.top + r.height / 2
    return {
      left: { x: r.left, y: cy },
      right: { x: r.right, y: cy },
      top: { x: r.left + r.width / 2, y: r.top },
      bottom: { x: r.left + r.width / 2, y: r.bottom },
    }
  }, id)
}

const near = (a: Pt, b: Pt, tol = 1.5) => Math.abs(a.x - b.x) < tol && Math.abs(a.y - b.y) < tol

/**
 * Drags a line from node `from`'s handle on `fromSide` to node `to` — onto
 * its handle on `toSide`, or its middle (`toSide` null) — with a trusted
 * mouse: the target pointed at first, so its handles show.
 */
async function dragLine(page: Page, from: string, fromSide: string, to: Locator | string, toSide: string | null = null, shift = false): Promise<void> {
  await nodeEl(page, from).hover({ position: { x: 6, y: 6 }, force: true })
  const h = await middleOf(handleOf(page, from, fromSide))
  await page.mouse.move(h.x, h.y)
  await page.mouse.down()
  await page.mouse.move(h.x + 20, h.y + 20, { steps: 3 })
  await moveOnto(page, to, toSide)
  if (shift) await page.keyboard.down('Shift')
  await page.mouse.up()
  if (shift) await page.keyboard.up('Shift')
}

/**
 * Moves the pointer (a line being made) onto node `to` — its handle on
 * `toSide`, come at from just inside that side (so the node is the one
 * pointed at all the way, its handles shown) — or onto its middle.
 */
async function moveOnto(page: Page, to: Locator | string, toSide: string | null): Promise<void> {
  if (toSide === null || typeof to !== 'string') {
    const t = await middleOf(typeof to === 'string' ? nodeEl(page, to) : to)
    await page.mouse.move(t.x, t.y, { steps: 8 })
    return
  }
  const side = (await sidesOf(page, to))[toSide as 'left' | 'right' | 'top' | 'bottom']
  const inward = { left: [4, 0], right: [-4, 0], top: [0, 4], bottom: [0, -4] }[toSide as 'left'] ?? [0, 0]
  await page.mouse.move(side.x + (inward[0] ?? 0), side.y + (inward[1] ?? 0), { steps: 8 })
  const s = await middleOf(handleOf(page, to, toSide))
  await page.mouse.move(s.x, s.y, { steps: 3 })
  await expect(handleOf(page, to, toSide)).toHaveAttribute('data-active', '')
}

test.describe('handles', () => {
  for (const zoom of [1, 0.5]) {
    test(`a note, a part and an item show handles of a 22px target and a 9px dot at ${zoom * 100}%, moving and resizing nothing`, async ({ page }) => {
      await openMap(page, [note('N', 120, 120, 0), part('P', 520, 120, 1), item('p1', 'P', 0)], [], zoom)
      // (A part's + line, shown while it is pointed at, is not its size.)
      const size = () => page.locator('[data-canvas-top]').evaluateAll((els) => els.map((el) => {
        const e = el as HTMLElement
        return `${e.offsetWidth}x${e.offsetHeight - (e.querySelector<HTMLElement>('[data-canvas-add]')?.offsetHeight ?? 0)}`
      }).join())
      const before = await size()
      await expect(page.locator('[data-map-link-handle]:not([hidden])')).toHaveCount(0)
      for (const [id, sides] of [['N', ['left', 'right', 'top', 'bottom']], ['p1', ['left', 'right']], ['P', ['left', 'right', 'top', 'bottom']]] as const) {
        const target = id === 'P' ? page.locator('[data-canvas-box="P"] > header') : nodeEl(page, id)
        await target.hover({ position: { x: 4, y: 4 } })
        await expect(page.locator('[data-map-link-handle]:not([hidden])')).toHaveCount(sides.length)
        for (const side of sides) {
          const b = await handleOf(page, id, side).boundingBox()
          expect(b && Math.abs(b.width - 22) < 1 && Math.abs(b.height - 22) < 1).toBe(true)
          const dot = await handleOf(page, id, side).locator('span').boundingBox()
          expect(dot && Math.abs(dot.width - 9) < 1).toBe(true)
          await expect(handleOf(page, id, side)).toHaveCSS('cursor', 'crosshair')
        }
      }
      // A handle sits just outside the node: its target covers nothing of it.
      const n = await nodeEl(page, 'N').boundingBox()
      const r = await handleOf(page, 'P', 'left').boundingBox()
      const p = await page.locator('[data-canvas-box="P"]').boundingBox()
      expect(n && r && p && r.x + r.width <= p.x + 0.5).toBe(true)
      expect(await size()).toBe(before)
      // Space held: no handles.
      await toPage(page)
      await page.keyboard.down('Space')
      await nodeEl(page, 'N').hover({ position: { x: 10, y: 10 } })
      await expect(page.locator('[data-map-link-handle]:not([hidden])')).toHaveCount(0)
      await page.keyboard.up('Space')
    })
  }
})

test.describe('sides', () => {
  test('a line dragged from a side handle and dropped on another node’s side handle keeps both sides after the nodes move', async ({ page }) => {
    await openMap(page, [note('N', 80, 420, 0), part('B', 600, 80, 1), item('b1', 'B', 0)])
    await dragLine(page, 'N', 'top', 'B', 'bottom')
    await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'N', to: 'B', fromSide: 'top', toSide: 'bottom' }])
    // Drawn from N's top to B's bottom.
    await expect.poll(async () => {
      const { start, end, zoom } = await lineEnds(page, 'l1')
      const n = await sidesOf(page, 'N')
      const b = await sidesOf(page, 'B')
      return near(start, { x: n.top.x, y: n.top.y - 3 * zoom }) && near(end, { x: b.bottom.x, y: b.bottom.y + 3 * zoom })
    }).toBe(true)
    // B dragged by its title past N to the left and below: still bottom to top as kept.
    const from = await middleOf(page.locator('[data-canvas-box="B"] > header'), 0.3)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x, from.y + 8, { steps: 2 })
    await page.mouse.move(from.x - 500, from.y + 600, { steps: 10 })
    await page.mouse.up()
    await stored(async () => (await storedMap(page)).nodes.find((x) => x.id === 'B')?.at?.y).toBeGreaterThan(400)
    await expect.poll(async () => {
      const { start, end, zoom } = await lineEnds(page, 'l1')
      const n = await sidesOf(page, 'N')
      const b = await sidesOf(page, 'B')
      return near(start, { x: n.top.x, y: n.top.y - 3 * zoom }) && near(end, { x: b.bottom.x, y: b.bottom.y + 3 * zoom })
    }).toBe(true)
  })

  test('dragging a selected line’s end onto another node’s handle moves it there, kept to that side; one undo step', async ({ page }) => {
    await openMap(page, [note('N', 80, 300, 0), note('M', 600, 120, 1), note('O', 600, 480, 2)], [{ id: 'l1', from: 'N', to: 'M' }])
    const m = await onLine(page, 'l1')
    await page.mouse.click(m.x, m.y)
    await expect(lineOf(page, 'l1')).toHaveAttribute('data-selected', '')
    const grip = await middleOf(page.locator('[data-map-link-grip="to"]'))
    await page.mouse.move(grip.x, grip.y)
    await page.mouse.down()
    await page.mouse.move(grip.x + 10, grip.y + 30, { steps: 3 })
    await moveOnto(page, 'O', 'left')
    await page.mouse.up()
    await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'N', to: 'O', toSide: 'left' }])
    expect(await newestUndoStep(page)).toBe('Moved an end of the line between “N” and “M”')
    await toPage(page)
    await page.keyboard.press('Control+z')
    await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'N', to: 'M' }])
  })
})

test.describe('lines to parts', () => {
  test('to a part by Link to…, a nested part and a grid part by dragging, and a part’s heading row in a grid; the end sits on the box’s edge', async ({ page }) => {
    await openMap(page, [
      part('A', 40, 40, 0), item('a1', 'A', 0), item('a2', 'A', 1), item('a3', 'A', 2),
      part('B', 520, 40, 1), item('b1', 'B', 0),
      part('Q', 520, 260, 2), { id: 'O', parentId: 'Q', order: 0, role: 'part', text: 'O' }, item('o1', 'O', 0),
      part('G', 900, 40, 3, { form: 'grid' }), item('g1', 'G', 0), { id: 'H', parentId: 'G', order: 1, role: 'part', text: 'H' }, item('h1', 'H', 0),
    ])
    // Link to… from an item, then a click on B's title.
    await nodeEl(page, 'a1').locator('[data-map-words]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Connect', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Connect to…' }).click()
    const h = await middleOf(page.locator('[data-canvas-box="B"] > header'), 0.3)
    await page.mouse.move(h.x, h.y, { steps: 4 })
    await expect(nodeEl(page, 'B')).toHaveAttribute('data-link-candidate', '')
    await page.mouse.click(h.x, h.y)
    await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'a1', to: 'B' }])
    await expect.poll(async () => {
      const { end, zoom } = await lineEnds(page, 'l1')
      const b = await sidesOf(page, 'B')
      return near(end, { x: b.left.x - 3 * zoom, y: b.left.y })
    }).toBe(true)

    // A nested part, by dragging onto its title.
    await dragLine(page, 'a2', 'right', page.locator('[data-canvas-box="O"] > header'))
    // A grid part, onto its title; a part's heading row in it.
    await dragLine(page, 'a3', 'right', page.locator('[data-canvas-box="G"] > header'))
    await dragLine(page, 'b1', 'right', page.locator('[data-grid-heading="H"]'))
    await stored(async () => (await storedLinks(page)).map((l) => [l.from, l.to])).toEqual([['a1', 'B'], ['a2', 'O'], ['a3', 'G'], ['b1', 'H']])

    // A part's menu has Link to… and Arrow to…; a part to a part is fine; to what is inside it, refused.
    await page.locator('[data-canvas-box="Q"] > header').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Connect', exact: true }).click()
    await expect(page.getByRole('menuitem', { name: 'Arrow to…' })).toBeVisible()
    await page.getByRole('menuitem', { name: 'Connect to…' }).click()
    const o1 = await middleOf(nodeEl(page, 'o1').locator('[data-map-words]'))
    await page.mouse.click(o1.x, o1.y)
    await expect(page.getByText('A line can’t join a box to what is inside it.')).toBeVisible()

    // Collapsed, B still has its line, at its box; removing it takes the line, one undo puts both back.
    await page.locator('[data-canvas-box="B"] > header').getByRole('button', { name: 'Collapse' }).click()
    await expect(lineOf(page, 'l1')).toBeVisible()
    await page.locator('[data-canvas-box="B"] > header').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Remove' }).click()
    // B's line and its item's line go with it.
    await stored(async () => (await storedLinks(page)).map((l) => l.id)).toEqual(['l2', 'l3'])
    await toPage(page)
    await page.keyboard.press('Control+z')
    await stored(async () => (await storedLinks(page)).map((l) => l.id)).toEqual(['l1', 'l2', 'l3', 'l4'])
  })

  test('a timeline is never an end: the refusal says so', async ({ page }) => {
    await openMap(page, [part('A', 40, 40, 0), item('a1', 'A', 0), { id: 'T', parentId: null, order: 1, role: 'timeline', text: 'Timeline', at: { x: 520, y: 80 } }])
    await nodeEl(page, 'a1').locator('[data-map-words]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Connect', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Connect to…' }).click()
    const t = await middleOf(page.locator('[data-map-timeline="T"]'), 0.5, 0.2)
    await page.mouse.click(t.x, t.y)
    await expect(page.getByText('A line can’t end on a timeline.')).toBeVisible()
    expect(await storedLinks(page)).toEqual([])
  })
})

test.describe('selecting a line', () => {
  test('a click selects it with its bar, Esc lets go; Delete removes it with the undo bar and Ctrl+Z brings it back; a double-click labels one with none', async ({ page }) => {
    await openMap(page, [note('N', 80, 200, 0), note('M', 700, 200, 1)], [{ id: 'l1', from: 'N', to: 'M' }])
    const m = await onLine(page, 'l1')
    await page.mouse.click(m.x, m.y)
    await expect(lineOf(page, 'l1')).toHaveAttribute('data-selected', '')
    await expect(lineOf(page, 'l1')).toHaveAttribute('data-lit', '')
    await expect(nodeEl(page, 'N')).toHaveAttribute('data-link-end', '')
    await expect(bar(page)).toBeVisible()
    for (const name of ['Style', 'Ends', 'Color', 'Label', 'Reverse', 'Remove']) {
      await expect(bar(page).getByRole('button', { name })).toHaveAttribute('data-tooltip', name)
    }
    // Just above the line.
    const b = await bar(page).boundingBox()
    expect(b && b.y + b.height < m.y && b.y + b.height > m.y - 40).toBe(true)
    await page.keyboard.press('Escape')
    await expect(bar(page)).toBeHidden()
    await expect(lineOf(page, 'l1')).not.toHaveAttribute('data-selected', '')

    await page.mouse.click(m.x, m.y)
    await page.keyboard.press('Delete')
    await stored(() => storedLinks(page)).toEqual([])
    await expect(page.getByText('Removed the line between “N” and “M”')).toBeVisible()
    await page.keyboard.press('Control+z')
    await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'N', to: 'M' }])

    // A click elsewhere lets go.
    await page.mouse.click(m.x, m.y)
    await expect(bar(page)).toBeVisible()
    await page.mouse.click(m.x, m.y + 200)
    await expect(bar(page)).toBeHidden()

    // A double-click on a line with no label opens its field there.
    const q = await onLine(page, 'l1', 0.3)
    await page.mouse.dblclick(q.x, q.y)
    const field = page.getByRole('textbox', { name: 'Label' })
    await expect(field).toBeFocused()
    const pop = await page.locator('[data-map-link-label-popover]').boundingBox()
    expect(pop && Math.abs(pop.x + pop.width / 2 - q.x) < 160).toBe(true)
    await page.keyboard.type('feeds')
    await page.keyboard.press('Enter')
    await stored(async () => (await storedLinks(page))[0]?.label).toBe('feeds')
    // Nothing else was made by the double-click.
    expect((await storedMap(page)).nodes).toHaveLength(2)
  })

  test('the bar: Style, Ends, Color (a swatch and a custom color), Reverse — each one step, undone', async ({ page }) => {
    await openMap(page, [note('N', 80, 200, 0), note('M', 700, 200, 1)], [{ id: 'l1', from: 'N', to: 'M' }])
    const select = async () => {
      const m = await onLine(page, 'l1')
      await page.mouse.click(m.x, m.y)
      await expect(bar(page)).toBeVisible()
    }
    const undo = async () => {
      await toPage(page)
      await page.keyboard.press('Control+z')
    }
    const line = lineOf(page, 'l1').locator('[class*="linkLine"]')

    await select()
    await bar(page).getByRole('button', { name: 'Style' }).click()
    await page.getByRole('menuitemradio', { name: 'Dotted' }).click()
    await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'N', to: 'M', style: 'dotted' }])
    await expect(lineOf(page, 'l1')).toHaveAttribute('data-style', 'dotted')
    expect(await newestUndoStep(page)).toBe('Made the line between “N” and “M” dotted')
    await bar(page).getByRole('button', { name: 'Style' }).click()
    await page.getByRole('menuitemradio', { name: 'Solid' }).click()
    await expect(line).toHaveCSS('stroke-dasharray', 'none')
    await undo()
    await stored(async () => (await storedLinks(page))[0]?.style).toBe('dotted')
    await undo()
    await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'N', to: 'M' }])

    await select()
    await bar(page).getByRole('button', { name: 'Ends' }).click()
    await page.getByRole('menuitemradio', { name: 'Both ends' }).click()
    await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'N', to: 'M', ends: 'both', style: 'dashed' }])
    await expect(lineOf(page, 'l1').locator('[data-start-head]')).toHaveAttribute('d', /^M/)
    await expect(lineOf(page, 'l1').locator('[data-head]')).toHaveAttribute('d', /^M/)
    await undo()
    await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'N', to: 'M' }])

    await select()
    await bar(page).getByRole('button', { name: 'Color' }).click()
    const picker = page.getByRole('dialog', { name: 'Line color' })
    await expect(picker.getByRole('radio', { name: 'Default' })).toBeChecked()
    await picker.getByRole('radio', { name: 'Rose' }).click()
    await stored(async () => (await storedLinks(page))[0]?.color).toBe('#e07a9a')
    await expect(lineOf(page, 'l1')).toHaveCSS('color', 'rgb(224, 122, 154)')
    // A custom color typed is one step.
    await picker.locator('input[type="text"]').fill('#123456')
    await stored(async () => (await storedLinks(page))[0]?.color).toBe('#123456')
    await page.keyboard.press('Escape')
    await undo()
    await stored(async () => (await storedLinks(page))[0]?.color).toBe('#e07a9a')
    await undo()
    await stored(async () => (await storedLinks(page))[0]?.color).toBeUndefined()

    await select()
    await bar(page).getByRole('button', { name: 'Reverse' }).click()
    await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'M', to: 'N' }])
    await undo()
    await stored(() => storedLinks(page)).toEqual([{ id: 'l1', from: 'N', to: 'M' }])
  })

  test('the line’s right-click menu has Style ›, Ends ›, Color…, Edit label…, Reverse, Remove', async ({ page }) => {
    await openMap(page, [note('N', 80, 200, 0), note('M', 700, 200, 1)], [{ id: 'l1', from: 'N', to: 'M', arrow: true }])
    const m = await onLine(page, 'l1')
    await page.mouse.click(m.x, m.y, { button: 'right' })
    await expect(page.getByRole('menu', { name: 'Arrow' }).getByRole('menuitem')).toHaveText(['Style', 'Ends', 'Color…', 'Edit label…', 'Reverse', 'Remove'])
    await page.getByRole('menuitem', { name: 'Color…' }).click()
    await page.getByRole('dialog', { name: 'Line color' }).getByRole('radio', { name: 'Teal' }).click()
    await stored(async () => (await storedLinks(page))[0]?.color).toBe('#7ec4bc')
  })
})

test.describe('drawing', () => {
  test('an old map (a stored link and a stored arrow, no look) draws exactly as before', async ({ page }) => {
    await openMap(page, [note('N', 80, 120, 0), note('M', 700, 120, 1), note('O', 80, 420, 2), note('P', 700, 420, 3)], [
      { id: 'l1', from: 'N', to: 'M' },
      { id: 'l2', from: 'O', to: 'P', arrow: true },
    ])
    const probe = (token: string) => page.evaluate((t) => {
      const el = document.createElement('span')
      el.style.color = `var(${t})`
      document.body.append(el)
      const c = getComputedStyle(el).color
      el.remove()
      return c
    }, token)
    const link = lineOf(page, 'l1')
    const arrow = lineOf(page, 'l2')
    // A link: dashed 5 3, muted, a dot at each end, no head.
    await expect(link.locator('[class*="linkLine"]')).toHaveCSS('stroke-dasharray', '5px, 3px')
    await expect(link.locator('[class*="linkLine"]')).toHaveCSS('stroke-width', '1.5px')
    await expect(link).toHaveCSS('color', await probe('--color-text-muted'))
    await expect(link.locator('[data-start], [data-end]')).toHaveCount(2)
    await expect(link.locator('[data-head], [data-start-head]')).toHaveCount(0)
    // An arrow: solid, a step brighter, a dot where it starts and a head where it lands.
    await expect(arrow.locator('[class*="linkLine"]')).toHaveCSS('stroke-dasharray', 'none')
    await expect(arrow).toHaveCSS('color', await probe('--color-text-secondary'))
    await expect(arrow.locator('[data-start]')).toHaveCount(1)
    await expect(arrow.locator('[data-end], [data-start-head]')).toHaveCount(0)
    await expect(arrow.locator('[data-head]')).toHaveAttribute('d', /^M/)
    // Nothing of the look was written back.
    expect(await storedLinks(page)).toEqual([{ id: 'l1', from: 'N', to: 'M' }, { id: 'l2', from: 'O', to: 'P', arrow: true }])
  })

  test('the hit band is about 16 screen pixels wide zoomed out to 50%', async ({ page }) => {
    await openMap(page, [part('A', 80, 80, 0), item('a1', 'A', 0), part('B', 900, 80, 1), item('b1', 'B', 0)], [{ id: 'l1', from: 'a1', to: 'b1' }], 0.5)
    const m = await onLine(page, 'l1')
    const hit = (dy: number) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-map-link]') !== null, [m.x, m.y + dy] as const)
    expect(await hit(0)).toBe(true)
    expect(await hit(7)).toBe(true)
    expect(await hit(-7)).toBe(true)
    expect(await hit(11)).toBe(false)
  })

  test('Save picture draws styled lines and lines to parts without a fault', async ({ page }, info) => {
    await openMap(page, [part('A', 40, 40, 0), item('a1', 'A', 0), part('B', 600, 40, 1), item('b1', 'B', 0), note('N', 40, 400, 2)], [
      { id: 'l1', from: 'a1', to: 'B', style: 'dotted', color: '#e07a9a', toSide: 'top' },
      { id: 'l2', from: 'N', to: 'b1', ends: 'both', fromSide: 'bottom' },
      { id: 'l3', from: 'A', to: 'N', arrow: true, style: 'dashed' },
    ])
    const download = page.waitForEvent('download')
    await page.locator('[data-map-tab="1"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Save picture' }).click()
    const path = info.outputPath('lines.png')
    await (await download).saveAs(path)
    expect(readFileSync(path).subarray(1, 4).toString('latin1')).toBe('PNG')
    await expect(page.locator('[data-map-export]')).toHaveCount(0)
  })
})
