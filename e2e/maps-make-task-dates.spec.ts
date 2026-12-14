import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Make a task keeps an item's dates:
 * - Two-date item prefills start -> Planned and end -> Due across year boundaries
 *   and transfers notes; Enter creates; Ctrl+Z restores original map dates & notes
 *   and deletes task; Ctrl+Y redoes.
 * - Single-day item (DST transition day) defaults to Planned and toggles to Due
 *   before creation; Tab opens TaskEditPopup with carried date already applied.
 * - Removing a carried date and typing an explicit `/plan` or `/due` in Quick Add:
 *   explicit edits win.
 * - Cancellation leaves original map dates untouched; undated items render plain
 *   Quick Add without carried-dates UI.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

function nodes(): MapNode[] {
  return [
    { id: 'P', parentId: null, order: 0, role: 'part', text: 'Schedule', at: { x: 40, y: 40 } },
    { id: 'range', parentId: 'P', order: 0, role: 'item', text: 'Year-end cutover', start: '2026-12-31', end: '2027-01-01', notes: 'Check DNS TTL' },
    { id: 'single', parentId: 'P', order: 1, role: 'item', text: 'DST audit', start: '2026-03-08' },
    { id: 'override', parentId: 'P', order: 2, role: 'item', text: 'Override dates', start: '2026-12-20', end: '2026-12-28' },
    { id: 'plain', parentId: 'P', order: 3, role: 'item', text: 'Undated item' },
  ]
}

async function openMap(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [] })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Release', sortOrder: 0, view: 'canvas', nodes: nodes(), links: [], createdAt: AT, modifiedAt: AT }] },
  })
  await page.evaluate(() => {
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
    localStorage.setItem('todo2-maps-open-map', '1')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
}

const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })

async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}

function localYmd(d: unknown): string | null {
  if (!(d instanceof Date) && typeof d !== 'string') return null
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return null
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

async function taskByTitle(page: Page, title: string) {
  const { todos } = await readStores(page, ['todos'])
  const found = todos?.find((t) => t.title === title)
  if (!found) return null
  return {
    id: found.id as number,
    title: found.title as string,
    notes: found.notes as string | undefined,
    doDate: localYmd(found.doDate),
    dueDate: localYmd(found.dueDate),
  }
}

test('two-date item carries start -> planned and end -> due across year boundary with notes transfer, undo, and redo', async ({ page }) => {
  await openMap(page)

  // Open Make a task on the year-boundary item.
  await page.locator('[data-map-node="range"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Make a task' }).click()

  const tray = page.locator('[data-map-make-task-dates]')
  await expect(tray).toBeVisible()
  // Single-date toggle is NOT shown for a two-date range.
  await expect(tray.locator('[data-make-task-single-role]')).toHaveCount(0)

  // Press Enter in Quick Add to create the task.
  await page.keyboard.press('Enter')
  await expect(tray).toHaveCount(0)

  await stored(() => taskByTitle(page, 'Year-end cutover')).toMatchObject({
    title: 'Year-end cutover',
    notes: 'Check DNS TTL',
    doDate: '2026-12-31',
    dueDate: '2027-01-01',
  })
  // After conversion, the linked task owns the dates (node.start/end cleared on map).
  await stored(async () => {
    const n = (await storedMap(page)).nodes.find((x) => x.id === 'range')
    return { hasTask: n?.taskId !== undefined, start: n?.start ?? null, end: n?.end ?? null }
  }).toEqual({ hasTask: true, start: null, end: null })

  // Undo restores original map dates & notes and removes the task.
  await page.keyboard.press('Control+z')
  await stored(() => taskByTitle(page, 'Year-end cutover')).toBeNull()
  await stored(async () => {
    const n = (await storedMap(page)).nodes.find((x) => x.id === 'range')
    return { hasTask: n?.taskId !== undefined, start: n?.start ?? null, end: n?.end ?? null, notes: n?.notes ?? null }
  }).toEqual({ hasTask: false, start: '2026-12-31', end: '2027-01-01', notes: 'Check DNS TTL' })

  // Redo recreates the task with carried dates & notes.
  await page.keyboard.press('Control+y')
  await stored(() => taskByTitle(page, 'Year-end cutover')).toMatchObject({
    doDate: '2026-12-31',
    dueDate: '2027-01-01',
    notes: 'Check DNS TTL',
  })
})

test('single-day DST item toggles Planned -> Due and Tab opens full task editor with carried due date', async ({ page }) => {
  await openMap(page)

  await page.locator('[data-map-node="single"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Make a task' }).click()

  const tray = page.locator('[data-map-make-task-dates]')
  await expect(tray).toBeVisible()
  const toggle = tray.locator('[data-make-task-single-role]')
  await expect(toggle.getByRole('radio', { name: 'Planned' })).toHaveAttribute('aria-checked', 'true')
  await expect(toggle.getByRole('radio', { name: 'Due' })).toHaveAttribute('aria-checked', 'false')

  // Switch single day from Planned to Due: the focus is back in Quick Add's field.
  await toggle.getByRole('radio', { name: 'Due' }).click()
  await expect(toggle.getByRole('radio', { name: 'Due' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('dialog', { name: 'Quick add task' }).locator('textarea')).toBeFocused()

  // Tab in Quick Add creates the task and opens the full TaskEditPopup.
  await page.keyboard.press('Tab')

  await expect(page.getByRole('dialog', { name: /Task details|Edit task/i }).or(page.locator('[data-task-edit-popup]'))).toBeVisible()
  await stored(() => taskByTitle(page, 'DST audit')).toMatchObject({
    title: 'DST audit',
    doDate: null,
    dueDate: '2026-03-08',
  })
})

test('explicit Quick Add edits and removals win; cancellation and undated items stay clean', async ({ page }) => {
  await openMap(page)

  // 1. Cancellation on a dated item leaves original dates intact and creates no task.
  await page.locator('[data-map-node="override"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Make a task' }).click()
  const tray = page.locator('[data-map-make-task-dates]')
  await expect(tray).toBeVisible()
  await tray.getByRole('button', { name: 'Clear due date' }).click()
  await page.keyboard.press('Escape')
  await expect(tray).toHaveCount(0)
  await stored(() => taskByTitle(page, 'Override dates')).toBeNull()
  await stored(async () => (await storedMap(page)).nodes.find((x) => x.id === 'override')?.end).toBe('2026-12-28')

  // 2. Remove carried Due and override Planned via `/plan` in Quick Add.
  await page.locator('[data-map-node="override"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Make a task' }).click()
  await expect(tray).toBeVisible()
  await tray.getByRole('button', { name: 'Clear due date' }).click()
  const qaInput = page.locator('[role="dialog"][aria-label="Quick add task"] textarea')
  await qaInput.click()
  await page.keyboard.press('End')
  await page.keyboard.type(' /plan 2027-02-14')
  await page.keyboard.press('Enter')

  await stored(() => taskByTitle(page, 'Override dates')).toMatchObject({
    title: 'Override dates',
    doDate: '2027-02-14',
    dueDate: null,
  })

  // 3. Undated item renders plain Quick Add without carried-dates bar.
  await page.locator('[data-map-node="plain"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Make a task' }).click()
  await expect(page.locator('[role="dialog"][aria-label="Quick add task"]')).toBeVisible()
  await expect(page.locator('[data-map-make-task-dates]')).toHaveCount(0)
  await page.keyboard.press('Escape')
})

test('the dates bar by keyboard: Shift+Tab reaches it, Tab walks it and leaves it, a date that does not read holds the task back', async ({ page }) => {
  await openMap(page)
  await page.locator('[data-map-node="single"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Make a task' }).click()
  const tray = page.locator('[data-map-make-task-dates]')
  const field = page.getByRole('dialog', { name: 'Quick add task' }).locator('textarea')
  await expect(tray).toBeVisible()
  await expect(field).toBeFocused()
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? null)

  // Shift+Tab goes to the bar's first control; nothing is made (Tab alone is Quick Add's Details).
  await page.keyboard.press('Shift+Tab')
  await expect(tray.getByRole('radio', { name: 'Planned' })).toBeFocused()
  // Tab walks the bar's controls in order and, past the last, is back in the field.
  const walked: (string | null)[] = []
  for (let i = 0; i < 12 && (await tray.evaluate((el) => el.contains(document.activeElement))); i++) {
    walked.push(await focused())
    await page.keyboard.press('Tab')
  }
  expect(walked).toEqual(['Planned', 'Due', 'Planned date', 'Pick planned date', 'Clear planned date', 'Due date', 'Pick due date'])
  await expect(field).toBeFocused()
  // Shift+Tab before the first control leaves it too.
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(field).toBeFocused()
  await expect(tray).toBeVisible()
  expect(await taskByTitle(page, 'DST audit')).toBeNull()

  // Space on Due switches the day; the focus is the field's again.
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Space')
  await expect(tray.getByRole('radio', { name: 'Due' })).toHaveAttribute('aria-checked', 'true')
  await expect(field).toBeFocused()

  // A planned day typed that is no date: marked as typed, and Enter in Quick Add makes nothing and goes to it.
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  const planned = tray.getByRole('textbox', { name: 'Planned date' })
  await expect(planned).toBeFocused()
  await page.keyboard.type('no day')
  await expect(planned).toHaveAttribute('aria-invalid', 'true')
  await expect(tray.locator('[aria-live]')).toContainText('Try')
  await page.keyboard.press('Enter')
  await expect(field).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(planned).toBeFocused()
  await expect(tray).toBeVisible()
  expect(await taskByTitle(page, 'DST audit')).toBeNull()

  // Esc puts the field back (empty: the day is Due) and returns to Quick Add; a day that reads is kept by Enter.
  await page.keyboard.press('Escape')
  await expect(field).toBeFocused()
  await expect(planned).toHaveValue('')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.type('3/2/2027')
  await page.keyboard.press('Enter')
  await expect(field).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(tray).toHaveCount(0)
  await stored(() => taskByTitle(page, 'DST audit')).toMatchObject({ doDate: '2027-03-02', dueDate: '2026-03-08' })
})
