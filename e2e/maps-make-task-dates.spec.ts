import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Phase 5 browser verification (#2 Preserve dates in Make a task):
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
  await expect(toggle.getByRole('button', { name: 'Planned' })).toHaveAttribute('aria-pressed', 'true')
  await expect(toggle.getByRole('button', { name: 'Due' })).toHaveAttribute('aria-pressed', 'false')

  // Switch single day from Planned to Due.
  await toggle.getByRole('button', { name: 'Due' }).click()
  await expect(toggle.getByRole('button', { name: 'Due' })).toHaveAttribute('aria-pressed', 'true')

  // Focus Quick Add input and press Tab to create and open full TaskEditPopup.
  await page.locator('[role="dialog"][aria-label="Quick add task"] textarea').focus()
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
