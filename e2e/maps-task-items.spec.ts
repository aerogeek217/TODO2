import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import { taskRowByTitle } from './fixtures/seed'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * A task item drawn as the app draws a task row, in a real browser with
 * trusted mouse: its square at the start of the line (where a plain item has
 * its dot) in a part, a loose note, a grid row, a timeline row, Unsorted and
 * the Outline; a plain item's words and a task item's level in one part; a
 * numbered part's order (number, square, type, words); the square's size, the
 * gap after it and the done look against a real task row on the Tasks page;
 * a press on the square never drags; the words open the task; nothing moves
 * on hover; Save picture draws it.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const KINDS = [{ id: 1, name: 'Question', icon: 'question', color: '#5b8def', sortOrder: 0 }]
const TASKS = [
  { title: 'Book the stage' },
  { title: 'Bake bread', isCompleted: true },
  { title: 'Paint the signs' },
  { title: 'Order the tents', doInDays: 2, dueInDays: 6 },
  { title: 'Rent chairs' },
  { title: 'Ask the neighbors whether the lane can be closed for the afternoon of the fair' },
]

function nodes(t: Record<string, number>): MapNode[] {
  return [
    { id: 'P', parentId: null, order: 0, role: 'part', text: 'Spring fair', at: { x: 60, y: 60 }, steps: true },
    { id: 'plain', parentId: 'P', order: 0, role: 'item', text: 'Hang the banners' },
    { id: 'stage', parentId: 'P', order: 1, role: 'item', text: 'Book the stage', taskId: t['Book the stage'] },
    { id: 'bread', parentId: 'P', order: 2, role: 'item', text: 'Bake bread', taskId: t['Bake bread'], kindId: 1 },
    { id: 'lane', parentId: 'P', order: 3, role: 'item', text: 'Ask', taskId: t['Ask the neighbors whether the lane can be closed for the afternoon of the fair'] },
    { id: 'N', parentId: null, order: 1, role: 'item', text: 'Paint the signs', taskId: t['Paint the signs'], at: { x: 520, y: 60 } },
    { id: 'G', parentId: null, order: 2, role: 'part', text: 'Supplies', at: { x: 60, y: 420 }, form: 'grid' },
    { id: 'tents', parentId: 'G', order: 0, role: 'item', text: 'Order the tents', taskId: t['Order the tents'] },
    { id: 'T', parentId: null, order: 3, role: 'timeline', text: 'Fair timeline', at: { x: 60, y: 620 } },
    { id: 'U', parentId: null, order: 4, role: 'item', text: 'Rent chairs', taskId: t['Rent chairs'] },
  ]
}

async function openMap(page: Page, view: 'canvas' | 'outline' = 'canvas'): Promise<Record<string, number>> {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await seedTaskList(page, { tasks: TASKS, list: { predicate: { showCompleted: true } } })
  const { todos } = await readStores(page, ['todos'])
  const ids = Object.fromEntries(todos.map((x) => [x.title as string, x.id as number]))
  const map: MapDoc & { id: number } = { id: 1, name: 'Spring fair', sortOrder: 0, view, nodes: nodes(ids), links: [], createdAt: AT, modifiedAt: AT }
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps: [map], mapKinds: KINDS } })
  await page.evaluate(() => {
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
    localStorage.removeItem('todo2-maps-open-map')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator(view === 'outline' ? '[data-map-outline]' : '[data-map-canvas]').waitFor()
  return ids
}

async function storedNode(page: Page, id: string): Promise<MapNode | undefined> {
  const { maps } = await readStores(page, ['maps'])
  return (maps?.find((m) => m.id === 1) as unknown as MapDoc | undefined)?.nodes.find((n) => n.id === id)
}
async function storedTask(page: Page, title: string) {
  const { todos } = await readStores(page, ['todos'])
  return todos.find((x) => x.title === title)
}
const poll = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })

const box = (scope: Locator) => scope.locator('[data-map-task-square] input[type="checkbox"]')
const canvasItem = (page: Page, id: string) => page.locator(`[data-canvas-item="${id}"]`).first()
const words = (scope: Locator) => scope.locator('[data-map-words]').first()

async function rect(l: Locator) {
  const r = await l.boundingBox()
  if (!r) throw new Error('not drawn')
  return r
}

/** The square is at the start of the line: left of the title, the title 5px after it (a task row's gap). */
async function expectBoxBeforeTitle(square: Locator, title: Locator): Promise<void> {
  const b = await rect(square)
  const w = await rect(title)
  expect(b.width).toBe(18)
  expect(b.height).toBe(18)
  expect(b.x + b.width).toBeLessThanOrEqual(w.x)
  expect(w.x - (b.x + b.width)).toBeCloseTo(5, 0)
}

/** What a task row looks like, read from a real row on the Tasks page (`title` open, `doneTitle` completed). */
async function taskRowLook(page: Page, title: string, doneTitle: string) {
  await page.goto('/#/')
  const row = taskRowByTitle(page, title)
  await row.waitFor()
  const read = (r: Locator) => r.evaluate((el) => {
    const input = el.querySelector('input[type="checkbox"]') as HTMLElement
    const text = el.querySelector('[data-title-text]') as HTMLElement
    const titleEl = el.querySelector('[data-task-title]') as HTMLElement
    const b = input.getBoundingClientRect()
    const t = titleEl.getBoundingClientRect()
    const cs = getComputedStyle(text)
    return {
      // The laid-out size: the pop a box makes when checked scales its bounding rect for a moment.
      box: [input.offsetWidth, input.offsetHeight],
      gap: Math.round(t.left - b.right),
      color: getComputedStyle(titleEl).color,
      strike: [cs.backgroundImage !== 'none', cs.backgroundSize, cs.backgroundPositionY],
      opacity: getComputedStyle(el.querySelector('[data-todo-id]') as HTMLElement).opacity,
      boxCursor: getComputedStyle(input).cursor,
      boxBorder: getComputedStyle(input).borderTopWidth,
    }
  })
  return { open: await read(row), done: await read(taskRowByTitle(page, doneTitle)) }
}

test.describe('a task item drawn as a task row', () => {
  test('the square starts the line everywhere a task item is drawn; a plain item’s words and a task item’s start level', async ({ page }) => {
    await openMap(page)
    // An item in a part, a loose note, a grid row, a timeline row and an Unsorted line.
    await expectBoxBeforeTitle(box(canvasItem(page, 'stage')), words(canvasItem(page, 'stage')))
    await expectBoxBeforeTitle(box(page.locator('[data-canvas-note="N"]')), words(page.locator('[data-canvas-note="N"]')))
    const gridRow = page.locator('[data-grid-row="tents"]')
    await expectBoxBeforeTitle(box(gridRow), words(gridRow))
    const timelineRow = page.locator('[data-timeline-row="tents"]')
    await expectBoxBeforeTitle(box(timelineRow), timelineRow.locator('button').first())
    const unsorted = page.locator('[data-canvas-unsorted-row="U"]')
    await expectBoxBeforeTitle(box(unsorted), words(unsorted))
    // Nothing of the task's at the right end but what a plain item has there.
    const stageLine = await rect(canvasItem(page, 'stage'))
    expect((await rect(box(canvasItem(page, 'stage')))).x - stageLine.x).toBeLessThan(40)

    // In one part, the plain item's words and the task item's start at one x; the + line's too.
    const plainX = (await rect(words(canvasItem(page, 'plain')))).x
    expect((await rect(words(canvasItem(page, 'stage')))).x).toBeCloseTo(plainX, 0)
    expect((await rect(words(canvasItem(page, 'lane')))).x).toBeCloseTo(plainX, 0)
    await page.locator('[data-canvas-box="P"] > header').hover()
    const addLine = page.locator('[data-canvas-add="P"]')
    await expect(addLine).toBeVisible()
    // Its + in the same column as the dot (the numbers stand before the items' columns, not the + line's).
    const plainDotX = (await rect(canvasItem(page, 'plain').locator('[data-canvas-kind]'))).x
    const addWords = (await rect(addLine.locator('span').last())).x - (await rect(addLine.locator('span').first())).x
    expect(addWords).toBeCloseTo(plainX - plainDotX, 0)
    // The dot sits in the square's column.
    const dot = await rect(canvasItem(page, 'plain').locator('[data-canvas-kind]'))
    const square = await rect(box(canvasItem(page, 'stage')))
    expect(Math.abs((dot.x + dot.width / 2) - (square.x + square.width / 2))).toBeLessThan(2)

    // A wrapped title hangs under its first line, not under the square.
    const lane = words(canvasItem(page, 'lane'))
    const laneBox = await rect(lane)
    expect(laneBox.height).toBeGreaterThan(30)
    const lines = await lane.evaluate((el) => [...(el.firstElementChild ?? el).getClientRects()].map((r) => Math.round(r.left)))
    expect(lines.length).toBeGreaterThan(1)
    expect(new Set(lines).size).toBe(1)
  })

  test('a numbered part: its number, the square, the type’s icon, then the words', async ({ page }) => {
    await openMap(page)
    const line = canvasItem(page, 'bread')
    const step = await rect(line.locator('[data-canvas-step]'))
    const square = await rect(box(line))
    const kind = await rect(line.locator('[data-canvas-kind="Question"]'))
    const title = await rect(words(line))
    expect(step.x + step.width).toBeLessThanOrEqual(square.x)
    expect(square.x + square.width).toBeLessThanOrEqual(kind.x)
    expect(kind.x + kind.width).toBeLessThanOrEqual(title.x)
  })

  test('in the Outline: the square starts the line, the words level with a plain item’s', async ({ page }) => {
    await openMap(page, 'outline')
    const stage = page.locator('[data-outline-row="stage"]')
    await expectBoxBeforeTitle(box(stage), page.locator('[data-outline-field="stage"]'))
    expect((await rect(page.locator('[data-outline-field="stage"]'))).x).toBeCloseTo((await rect(page.locator('[data-outline-field="plain"]'))).x, 0)
    const bread = page.locator('[data-outline-row="bread"]')
    const step = await rect(bread.locator('[data-outline-step]'))
    const square = await rect(box(bread))
    const kind = await rect(bread.locator('[data-outline-kind="Question"]'))
    expect(step.x + step.width).toBeLessThanOrEqual(square.x)
    expect(square.x + square.width).toBeLessThanOrEqual(kind.x)
  })

  test('the square and the done look match a task row’s; the square checks the task off', async ({ page }) => {
    await openMap(page)
    const row = await taskRowLook(page, 'Book the stage', 'Bake bread')
    await page.goto('/#/maps')
    const line = canvasItem(page, 'stage')
    await line.waitFor()
    const read = () => line.evaluate((el) => {
      const input = el.querySelector('input[type="checkbox"]') as HTMLElement
      const wordsEl = el.querySelector('[data-map-words]') as HTMLElement
      const text = wordsEl.firstElementChild as HTMLElement
      const b = input.getBoundingClientRect()
      const t = wordsEl.getBoundingClientRect()
      const cs = getComputedStyle(text)
      return {
        box: [input.offsetWidth, input.offsetHeight],
        gap: Math.round(t.left - b.right),
        color: getComputedStyle(wordsEl).color,
        strike: [cs.backgroundImage !== 'none', cs.backgroundSize, cs.backgroundPositionY],
        opacity: getComputedStyle(el).opacity,
        boxCursor: getComputedStyle(input).cursor,
        boxBorder: getComputedStyle(input).borderTopWidth,
      }
    })
    const open = await read()
    expect(open.box).toEqual(row.open.box)
    expect(open.gap).toBe(row.open.gap)
    expect(open.boxCursor).toBe(row.open.boxCursor)
    expect(open.boxBorder).toBe(row.open.boxBorder)
    expect(open.strike).toEqual(row.open.strike)
    expect(open.opacity).toBe(row.open.opacity)

    await box(line).click()
    await poll(async () => (await storedTask(page, 'Book the stage'))?.isCompleted).toBe(true)
    await expect(box(line)).toBeChecked()
    await expect(line).toHaveAttribute('data-map-task-done', '')
    // The sweep ends (220 ms) before the look is read.
    await poll(async () => (await read()).strike[1]).toBe(row.done.strike[1])
    const done = await read()
    expect(done.color).toBe(row.done.color)
    expect(done.strike).toEqual(row.done.strike)
    expect(done.opacity).toBe(row.done.opacity)
    expect(done.box).toEqual(row.done.box)

    await box(line).click()
    await poll(async () => (await storedTask(page, 'Book the stage'))?.isCompleted).toBe(false)
    await expect(line).not.toHaveAttribute('data-map-task-done', '')
  })

  test('a press on the square never drags; a click on the words takes the caret, a double-click opens the task; nothing moves on hover', async ({ page }) => {
    await openMap(page)
    // An item in a part: pressed on its square and dragged, it stays where it is.
    const line = canvasItem(page, 'stage')
    const square = await rect(box(line))
    const before = await storedNode(page, 'stage')
    await page.mouse.move(square.x + 9, square.y + 9)
    await page.mouse.down()
    await page.mouse.move(square.x + 60, square.y + 140, { steps: 8 })
    await expect(page.locator('[data-map-canvas] [class*="lifted"]')).toHaveCount(0)
    await page.mouse.up()
    const after = await storedNode(page, 'stage')
    expect([after?.parentId, after?.order]).toEqual([before?.parentId, before?.order])
    // The press toggled nothing either: a click is a press and a release in place.
    expect((await storedTask(page, 'Book the stage'))?.isCompleted).toBe(false)

    // A loose note: pressed on its square and dragged, it stays where it was.
    const note = page.locator('[data-canvas-note="N"]')
    const noteSquare = await rect(box(note))
    const at = (await storedNode(page, 'N'))?.at
    await page.mouse.move(noteSquare.x + 9, noteSquare.y + 9)
    await page.mouse.down()
    await page.mouse.move(noteSquare.x + 120, noteSquare.y + 80, { steps: 8 })
    await page.mouse.up()
    expect((await storedNode(page, 'N'))?.at).toEqual(at)

    // Hover: the square and the words keep their size and place.
    const still = async () => ({ b: await rect(box(line)), w: await rect(words(line)), l: await rect(line) })
    await page.mouse.move(1500, 950)
    const rest = await still()
    await words(line).hover()
    expect(await still()).toEqual(rest)
    await box(line).hover()
    expect(await still()).toEqual(rest)

    // A click puts the caret in the words; a double-click opens the task details.
    await words(line).click()
    await expect(page.locator('textarea[data-canvas-field="stage"]')).toBeFocused()
    await expect(page.getByRole('dialog', { name: 'Edit task' })).toHaveCount(0)
    await words(line).dblclick()
    await expect(page.getByRole('dialog', { name: 'Edit task' })).toBeVisible()
  })

  test('Save picture draws the map with its task items, without an error', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await openMap(page)
    const download = page.waitForEvent('download')
    await page.locator('[data-map-tab="1"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Save picture' }).click()
    expect((await download).suggestedFilename()).toBe('Spring fair.png')
    await expect(page.locator('[data-map-export]')).toHaveCount(0)
    expect(errors).toEqual([])
  })
})
