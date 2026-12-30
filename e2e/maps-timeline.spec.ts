import { expect, test, type Locator, type Page } from '@playwright/test'
import { menuRow } from './fixtures/maps-menu'
import { readStores, writeStores } from './fixtures/db'
import { newestUndoStep, seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Dates on a map's items and parts, and the timeline object on the canvas,
 * in a real browser: Dates… (typed, cleared, one undo step each; none for a
 * task item, whose bar follows its task's dates), New timeline and its
 * name, its rows, bars and diamonds against the axis, Shows ›, a row lighting
 * and revealing its item, its drag and the push, its absence from the
 * Outline and from Copy as text, Remove and its undo; the switch reading
 * Canvas · Outline and a map stored as a radial opening on the Canvas.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const KINDS = [
  { id: 1, name: 'Question', icon: 'question', color: '#5b8def', sortOrder: 0 },
  { id: 2, name: 'Action', icon: 'action', color: '#9a9a9a', sortOrder: 1 },
]

/** The local day `n` days from today, as stored (`YYYY-MM-DD`). */
function dayIn(n: number): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const part = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId: null, order, role: 'part', text: id, at: { x, y }, ...extra })
const note = (id: string, x: number, y: number, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId: null, order, role: 'item', text: id, at: { x, y }, ...extra })
const item = (id: string, parentId: string, order: number, extra: Partial<MapNode> = {}): MapNode => ({ id, parentId, order, role: 'item', text: id, ...extra })

function sample(taskId: number): MapNode[] {
  return [
    part('Plan', 60, 40, 0, { steps: true, start: dayIn(0), end: dayIn(40) }),
    item('Measure', 'Plan', 0, { kindId: 2, start: dayIn(2), end: dayIn(12) }),
    item('Decide', 'Plan', 1, { kindId: 1, start: dayIn(30) }),
    item('Undated', 'Plan', 2),
    part('Where', 520, 40, 1),
    { id: 'Helpers', parentId: 'Where', order: 0, role: 'part', text: 'Helpers' },
    item('Stall', 'Helpers', 0, { taskId }),
    note('Loose', 60, 330, 2, { start: dayIn(20), color: '#7ec4bc' }),
    { id: 'T', parentId: null, order: 3, role: 'timeline', text: 'Fair timeline', at: { x: 60, y: 460 } },
  ]
}

async function openMap(page: Page, { nodes, view = 'canvas' }: { nodes?: (taskId: number) => MapNode[]; view?: string } = {}): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await seedTaskList(page, { tasks: [{ title: 'Call the bakery', doInDays: 5, dueInDays: 9 }] })
  const { todos } = await readStores(page, ['todos'])
  const taskId = Number(todos?.find((t) => t.title === 'Call the bakery')?.id)
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Plan', sortOrder: 0, view, nodes: (nodes ?? sample)(taskId), links: [], createdAt: AT, modifiedAt: AT }], mapKinds: KINDS },
  })
  await page.evaluate(() => {
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
    localStorage.removeItem('todo2-maps-open-map')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator(view === 'outline' ? '[data-map-outline]' : '[data-map-canvas]').waitFor()
}

async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}
const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })
const nodeOf = async (page: Page, id: string) => (await storedMap(page)).nodes.find((n) => n.id === id)
const datesOf = async (page: Page, id: string) => {
  const n = await nodeOf(page, id)
  return [n?.start ?? null, n?.end ?? null]
}

const timeline = (page: Page, id = 'T') => page.locator(`[data-map-timeline="${id}"]`)
const row = (page: Page, id: string) => page.locator(`[data-timeline-row="${id}"]`)
const itemEl = (page: Page, id: string) => page.locator(`[data-canvas-item="${id}"]`)

async function openDates(page: Page, target: Locator): Promise<Locator> {
  await target.click({ button: 'right' })
  await (await menuRow(page, 'Dates…')).click()
  const dialog = page.getByRole('dialog', { name: 'Dates' })
  await expect(dialog).toBeVisible()
  return dialog
}

test('a year that ends just after New Year: the year’s name, the last on the axis, is inside it and the card', async ({ page }) => {
  await openMap(page, { nodes: () => [
    part('Fair', 60, 600, 0),
    item('Hall', 'Fair', 0, { start: '2027-01-08' }),
    item('Stalls', 'Fair', 1, { start: '2027-02-01', end: '2027-04-20' }),
    item('Signs', 'Fair', 2, { start: '2027-06-01' }),
    item('Deposit', 'Fair', 3, { start: '2027-07-05', end: '2027-07-06' }),
    item('Open day', 'Fair', 4, { start: '2027-12-30', end: '2028-01-08' }),
    { id: 'T', parentId: null, order: 1, role: 'timeline', text: 'Fair timeline', at: { x: 60, y: 40 } },
  ] })
  await expect(row(page, 'Open day')).toBeVisible()
  const axis = timeline(page).locator('[data-timeline-scale]')
  const right = (loc: Locator) => loc.evaluate((el) => el.getBoundingClientRect().right)
  await expect(axis.getByText('2028', { exact: true })).toBeVisible()
  expect(await right(axis.getByText('2028', { exact: true }))).toBeLessThanOrEqual(await right(axis))
  expect(await right(axis)).toBeLessThan(await right(timeline(page)))
})

test.describe('Dates…', () => {
  test('on an item: Start and End typed, each one undo step; one date alone stays in its field', async ({ page }) => {
    await openMap(page)
    const dialog = await openDates(page, itemEl(page, 'Undated'))
    // It opens with the caret in Start.
    await expect(dialog.getByRole('textbox', { name: 'Start date' })).toBeFocused()
    await page.keyboard.type('2w')
    await expect(dialog.locator('[data-map-date="start"]')).toContainText('→')
    await page.keyboard.press('Enter')
    await stored(() => datesOf(page, 'Undated')).toEqual([dayIn(14), null])
    expect(await newestUndoStep(page)).toBe('Set the dates of “Undated”')
    await dialog.getByRole('textbox', { name: 'End date' }).click()
    await page.keyboard.type('4w')
    await page.keyboard.press('Enter')
    await stored(() => datesOf(page, 'Undated')).toEqual([dayIn(14), dayIn(28)])
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    // Its bar is on the timeline now.
    await expect(row(page, 'Undated')).toHaveAttribute('data-dates', `${dayIn(14)}/${dayIn(28)}`)

    await page.keyboard.press('Control+z')
    await stored(() => datesOf(page, 'Undated')).toEqual([dayIn(14), null])
    await page.keyboard.press('Control+z')
    await stored(() => datesOf(page, 'Undated')).toEqual([null, null])
    await expect(row(page, 'Undated')).toHaveCount(0)

    // An end alone is an end: one day on the timeline, and in End when Dates… opens again.
    const again = await openDates(page, itemEl(page, 'Undated'))
    await again.getByRole('textbox', { name: 'End date' }).click()
    await page.keyboard.type('4w')
    await page.keyboard.press('Enter')
    await stored(() => datesOf(page, 'Undated')).toEqual([null, dayIn(28)])
    await page.keyboard.press('Escape')
    await expect(again).toBeHidden()
    await expect(row(page, 'Undated')).toHaveAttribute('data-dates', dayIn(28))
    await expect(row(page, 'Undated').locator('[data-timeline-mark="day"]')).toBeVisible()
    const third = await openDates(page, itemEl(page, 'Undated'))
    await expect(third.getByRole('textbox', { name: 'Start date' })).toHaveValue('')
    await expect(third.getByRole('textbox', { name: 'End date' })).not.toHaveValue('')
  })

  test('a past day typed again without its year stays past, and its range the right way round', async ({ page }) => {
    // Half a year from today's month, so the day is near today in no year.
    const year = new Date().getFullYear() - 2
    const month = String(((new Date().getMonth() + 6) % 12) + 1).padStart(2, '0')
    await openMap(page, { nodes: () => [{ ...part('Plan', 100, 100, 0), start: `${year}-${month}-10`, end: `${year}-${month}-20` }] })
    const dialog = await openDates(page, page.locator('[data-map-words="Plan"]'))
    const start = dialog.getByRole('textbox', { name: 'Start date' })
    await start.fill(`${month}/12`)
    await expect(dialog.locator('[data-map-date="start"]')).toContainText(`${month}/12/${year}`)
    await start.press('Tab')
    await expect(start).toHaveValue(`${month}/12/${year}`)
    await stored(() => datesOf(page, 'Plan')).toEqual([`${year}-${month}-12`, `${year}-${month}-20`])
  })

  test('on a part: what was typed is kept however it closes; Clear dates is one step', async ({ page }) => {
    await openMap(page)
    const header = page.locator('[data-canvas-box="Where"] > header')
    let dialog = await openDates(page, header)
    await page.keyboard.type('3d')
    // Closed with Esc while the field still has the caret: kept.
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await stored(() => datesOf(page, 'Where')).toEqual([dayIn(3), null])
    expect(await newestUndoStep(page)).toBe('Set the dates of “Where”')

    dialog = await openDates(page, header)
    await dialog.getByRole('button', { name: 'Clear dates' }).click()
    await expect(dialog).toBeHidden()
    await stored(() => datesOf(page, 'Where')).toEqual([null, null])
    expect(await newestUndoStep(page)).toBe('Cleared the dates of “Where”')
    await page.keyboard.press('Control+z')
    await stored(() => datesOf(page, 'Where')).toEqual([dayIn(3), null])
  })

  test('a task item has no Dates…: its bar is its task’s planned day to its due date, and follows them', async ({ page }) => {
    await openMap(page)
    await itemEl(page, 'Stall').click({ button: 'right' })
    await expect(page.getByRole('menuitem', { name: 'Type' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Dates…' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(row(page, 'Stall')).toHaveAttribute('data-dates', `${dayIn(5)}/${dayIn(9)}`)

    // Its due date changed in the task details: the bar follows.
    await page.locator('[data-map-words="Stall"]').dblclick()
    const due = page.getByRole('textbox', { name: 'Due date' })
    await due.click()
    await due.fill('3w')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await expect(row(page, 'Stall')).toHaveAttribute('data-dates', `${dayIn(5)}/${dayIn(21)}`)
  })
})

test.describe('the timeline object', () => {
  test('New timeline makes one at that spot, its name selected so typing renames it; left blank it keeps “Timeline”', async ({ page }) => {
    await openMap(page, { nodes: (id) => sample(id).filter((n) => n.id !== 'T') })
    const canvas = page.locator('[data-map-canvas]')
    const box = await canvas.boundingBox()
    if (!box) throw new Error('no canvas')
    await page.mouse.click(box.x + 700, box.y + 700, { button: 'right' })
    await page.getByRole('menuitem', { name: 'New timeline' }).click()
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'timeline').map((n) => n.text)).toEqual(['Timeline'])
    await expect(page.getByRole('textbox', { name: 'Timeline' })).toBeFocused()
    await page.keyboard.type('Roadmap')
    await page.keyboard.press('Enter')
    await stored(async () => (await storedMap(page)).nodes.find((n) => n.role === 'timeline')?.text).toBe('Roadmap')

    // A second, its name cleared and left: it keeps “Timeline”.
    await page.mouse.click(box.x + 1100, box.y + 120, { button: 'right' })
    await page.getByRole('menuitem', { name: 'New timeline' }).click()
    await expect(page.getByRole('textbox', { name: 'Timeline' })).toBeFocused()
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Escape')
    await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'timeline').map((n) => n.text).sort()).toEqual(['Roadmap', 'Timeline'])
  })

  test('its rows, bars and diamonds sit at their dates against the axis; undated items are not listed; groups name the part', async ({ page }) => {
    await openMap(page)
    const t = timeline(page)
    await expect(t.locator('[data-timeline-row]')).toHaveCount(4)
    await expect(row(page, 'Undated')).toHaveCount(0)
    await expect(t.locator('[data-timeline-group]')).toHaveText(['Plan', 'Where › Helpers', 'Notes'])
    // The part's own dates: a bracket on its line.
    await expect(t.locator('[data-timeline-group="Plan"] [data-timeline-mark="bracket"]')).toHaveCount(1)

    const body = t.locator('[data-timeline-axis-start]')
    const start = await body.getAttribute('data-timeline-axis-start') ?? ''
    const dayWidth = Number(await body.getAttribute('data-timeline-day-width'))
    const days = (key: string) => Math.round((new Date(`${key}T00:00:00`).getTime() - new Date(`${start}T00:00:00`).getTime()) / 86_400_000)
    const track = await t.locator('[data-timeline-scale]').boundingBox()
    if (!track) throw new Error('no axis')
    // Its box holds the whole axis: as wide as the label and the track.
    const box = await t.boundingBox()
    if (!box) throw new Error('not drawn')
    expect(track.x + track.width).toBeLessThanOrEqual(box.x + box.width)
    const bar = await row(page, 'Measure').locator('[data-timeline-mark="bar"]').boundingBox()
    const diamond = await row(page, 'Decide').locator('[data-timeline-mark="day"]').boundingBox()
    const today = await t.locator('[data-timeline-today]').boundingBox()
    if (!bar || !diamond || !today) throw new Error('not drawn')
    expect(Math.abs(bar.x - track.x - days(dayIn(2)) * dayWidth)).toBeLessThan(1.5)
    expect(Math.abs(bar.width - (days(dayIn(12)) - days(dayIn(2)) + 1) * dayWidth)).toBeLessThan(1.5)
    expect(Math.abs(diamond.x + diamond.width / 2 - track.x - (days(dayIn(30)) + 0.5) * dayWidth)).toBeLessThan(1.5)
    expect(Math.abs(today.x + today.width / 2 - track.x - (days(dayIn(0)) + 0.5) * dayWidth)).toBeLessThan(1.5)
    // A step's number and the item's color.
    await expect(row(page, 'Measure')).toContainText('1')
    expect(await row(page, 'Loose').locator('[data-timeline-mark]').getAttribute('style')).toContain('#7ec4bc')
  })

  test('Boxes shown › hides a box’s rows, one undo step; a check row per box, then Notes', async ({ page }) => {
    await openMap(page)
    await timeline(page).locator('> header').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Boxes shown' }).click()
    await expect(page.getByRole('menuitemcheckbox')).toHaveText(['Plan', 'Where', 'Notes'])
    await page.getByRole('menuitemcheckbox', { name: 'Plan' }).click()
    await stored(async () => (await nodeOf(page, 'T'))?.shows).toEqual({ parts: ['Where'], loose: true })
    await page.keyboard.press('Escape')
    await expect(row(page, 'Measure')).toHaveCount(0)
    await expect(row(page, 'Stall')).toHaveCount(1)
    expect(await newestUndoStep(page)).toBe('Changed what “Fair timeline” shows')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+z')
    await expect(row(page, 'Measure')).toHaveCount(1)
  })

  test('Scale gives it a window: its header dragged moves through time, an arrow brings dates outside it into view, Fit all dates takes it off', async ({ page }) => {
    await openMap(page)
    const t = timeline(page)
    const body = t.locator('[data-timeline-axis-start]')
    const spanOf = async () => (await nodeOf(page, 'T'))?.span ?? null
    const later = (key: string, days: number) => {
      const d = new Date(`${key}T00:00:00`)
      d.setDate(d.getDate() + days)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
    const scale = async (name: string) => {
      await t.locator('> header').click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Scale' }).click()
      await page.getByRole('menuitemradio', { name }).or(page.getByRole('menuitem', { name })).click()
    }
    // It fits its dates: no window, and its bar has Scale beside Boxes shown.
    await expect(body).not.toHaveAttribute('data-timeline-window')
    const fitted = (await t.boundingBox())?.width
    await t.locator('> header').click()
    await expect(page.getByRole('button', { name: 'Scale', exact: true })).toBeVisible()

    // Weeks: 44 px a week, opened on today (its dates reach round it), one step.
    await scale('Weeks')
    await stored(async () => (await spanOf())?.scale).toBe('weeks')
    expect(await newestUndoStep(page)).toBe('Changed the scale of “Fair timeline”')
    await expect(body).toHaveAttribute('data-timeline-window', 'weeks')
    expect(Number(await body.getAttribute('data-timeline-day-width'))).toBeCloseTo(44 / 7)
    await expect(t.locator('[data-timeline-today]')).toBeVisible()
    await expect(t.locator('[data-timeline-off]')).toHaveCount(0)
    const start = (await spanOf())?.start ?? ''
    await expect(body).toHaveAttribute('data-timeline-axis-start', start)

    // Its date header dragged five weeks to the left: the window is drawn five weeks later, and written when let go.
    const head = await t.locator('[data-timeline-scale]').boundingBox()
    if (!head) throw new Error('no axis')
    await page.mouse.move(head.x + 400, head.y + 12)
    await page.mouse.down()
    await page.mouse.move(head.x + 400 - 44 * 5, head.y + 12, { steps: 8 })
    await expect(body).toHaveAttribute('data-timeline-axis-start', later(start, 35))
    expect((await spanOf())?.start).toBe(start)
    await page.mouse.up()
    await stored(async () => (await spanOf())?.start).toBe(later(start, 35))
    expect(await newestUndoStep(page)).toBe('Moved the dates of “Fair timeline”')
    // It stayed where it was on the canvas, and was not selected away.
    expect((await nodeOf(page, 'T'))?.at).toEqual({ x: 60, y: 460 })

    // What the window no longer reaches has an arrow at that edge; the one still in it has its mark.
    await expect(row(page, 'Measure').locator('[data-timeline-off="before"]')).toBeVisible()
    await expect(row(page, 'Loose').locator('[data-timeline-off="before"]')).toBeVisible()
    await expect(row(page, 'Decide').locator('[data-timeline-off]')).toHaveCount(0)
    // The arrow brings its dates into view.
    await row(page, 'Measure').locator('[data-timeline-off]').click()
    await expect(row(page, 'Measure').locator('[data-timeline-off]')).toHaveCount(0)
    const track = await t.locator('[data-timeline-scale]').boundingBox()
    const bar = await row(page, 'Measure').locator('[data-timeline-mark="bar"]').boundingBox()
    if (!track || !bar) throw new Error('not drawn')
    expect(bar.x).toBeGreaterThanOrEqual(track.x - 1)
    expect(bar.x + bar.width).toBeLessThanOrEqual(track.x + track.width + 1)

    // Esc mid-drag puts the window back; nothing is written.
    const before = (await spanOf())?.start ?? ''
    await page.mouse.move(track.x + 400, track.y + 12)
    await page.mouse.down()
    await page.mouse.move(track.x + 400 - 44 * 3, track.y + 12, { steps: 6 })
    await expect(body).toHaveAttribute('data-timeline-axis-start', later(before, 21))
    await page.keyboard.press('Escape')
    await expect(body).toHaveAttribute('data-timeline-axis-start', before)
    await page.mouse.up()
    expect((await spanOf())?.start).toBe(before)

    // Another scale keeps the first day; Today brings today back; Fit all dates takes the window off.
    await scale('Months')
    await stored(spanOf).toEqual({ scale: 'months', start: before })
    await scale('Today')
    await expect(t.locator('[data-timeline-today]')).toBeVisible()
    await scale('Fit all dates')
    await stored(spanOf).toBeNull()
    await expect(body).not.toHaveAttribute('data-timeline-window')
    expect((await t.boundingBox())?.width).toBe(fitted)
  })

  test('pointing at a row lights its item where it sits; a click on its words reveals it; a right-click opens its menu', async ({ page }) => {
    await openMap(page)
    await row(page, 'Measure').hover()
    await expect(itemEl(page, 'Measure')).toHaveAttribute('data-object-lit', '')
    await page.mouse.move(5, 500)
    await expect(itemEl(page, 'Measure')).not.toHaveAttribute('data-object-lit', '')

    await row(page, 'Decide').getByRole('button', { name: 'Decide' }).click()
    await expect(itemEl(page, 'Decide')).toHaveClass(/marked/)

    await row(page, 'Measure').click({ button: 'right' })
    await expect(page.getByRole('menuitem', { name: 'Dates…' })).toBeVisible()
  })

  test('dragged by its header it moves, and a note it lands on gets out of the way', async ({ page }) => {
    await openMap(page)
    const header = timeline(page).locator('> header')
    const loose = await nodeOf(page, 'Loose')
    const from = await header.boundingBox()
    const target = await page.locator('[data-canvas-note="Loose"]').boundingBox()
    if (!from || !target) throw new Error('not drawn')
    await page.mouse.move(from.x + 60, from.y + 10)
    await page.mouse.down()
    await page.mouse.move(from.x + 70, from.y + 4, { steps: 3 })
    await page.mouse.move(target.x + 60, target.y + 12, { steps: 12 })
    await page.mouse.up()
    await stored(async () => (await nodeOf(page, 'T'))?.at?.y).toBeLessThan(460)
    await stored(async () => JSON.stringify((await nodeOf(page, 'Loose'))?.at)).not.toBe(JSON.stringify(loose?.at))
    // Nothing went into it, and it stayed a timeline at the top level.
    expect(await nodeOf(page, 'T')).toMatchObject({ role: 'timeline', parentId: null })
  })

  test('not in the Outline, nor in Copy as text; Remove takes it alone and Ctrl+Z puts it back', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await openMap(page)
    await page.locator('[data-map-tab="1"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Copy as text' }).click()
    const text = await page.evaluate(() => navigator.clipboard.readText())
    expect(text).toContain('Measure')
    expect(text).not.toContain('Fair timeline')

    await timeline(page).locator('> header').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Remove' }).click()
    await stored(async () => (await nodeOf(page, 'T')) ?? null).toBeNull()
    expect((await storedMap(page)).nodes).toHaveLength(8)
    await page.keyboard.press('Control+z')
    await stored(async () => (await nodeOf(page, 'T'))?.role).toBe('timeline')

    await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Outline' }).click()
    await page.locator('[data-map-outline]').waitFor()
    await expect(page.locator('[data-outline-row="Measure"]')).toBeVisible()
    await expect(page.locator('[data-outline-row="T"]')).toHaveCount(0)
    await expect(page.locator('[data-map-outline]')).not.toContainText('Fair timeline')
  })
})

test.describe('the drawings', () => {
  test('the switch reads Canvas · Outline, and a map stored as a radial opens on the Canvas', async ({ page }) => {
    await openMap(page, { view: 'radial' })
    await expect(page.getByRole('group', { name: 'Drawing' }).getByRole('button')).toHaveText(['Canvas', 'Outline'])
    await expect(page.locator('[data-map-canvas]')).toBeVisible()
    await expect(page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Canvas' })).toHaveAttribute('aria-pressed', 'true')
  })
})
