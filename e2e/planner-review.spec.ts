import { expect, test, type Page } from '@playwright/test'
import { readStore, writeStores } from './fixtures/db'
import { openCellMenu, reviewField, seedWorkspace, type WorkspaceSeed } from './fixtures/workspace'

/**
 * The Planner's reviews in a real browser: the ⋯ menu's Review › Today and
 * Delayed load a review of exactly that group's tasks — the layout's Review
 * widget when it has one, else the popup review —, and the week load
 * popover's often delayed line counts a task whose due date slipped three
 * times and opens it in the task dialog, whose Review opens the popup
 * review of exactly that task.
 */

test.use({ viewport: { width: 1440, height: 1000 } })

/** A task whose due date was moved on its own day three times, so it is often delayed (Settings' default: 3). */
const SLIPPING = 'Keeps slipping'
const DELAYED = ['Plan missed Monday', 'Plan missed last week']
const TODAY = ['Report due today', 'Planned for today']

const TASKS: NonNullable<WorkspaceSeed['tasks']> = [
  { title: DELAYED[0]!, doInDays: -2 },
  { title: DELAYED[1]!, doInDays: -5 },
  { title: TODAY[0]!, dueInDays: 0 },
  { title: TODAY[1]!, doInDays: 0 },
  { title: 'Later this week', doInDays: 3 },
  // Created a month ago, so its history counts; due in two days: in neither group.
  { title: SLIPPING, dueInDays: 2, modifiedInDays: -30 },
]

/** The Planner over a Review widget, each alone in its cell (the Review wide and tall: its large face, the rail). */
const WITH_REVIEW: WorkspaceSeed = {
  tasks: TASKS,
  layouts: [{
    name: 'Week',
    table: {
      areas: ['p', 'r'],
      cells: [{ id: 'p', tabs: [{ id: 'plan', kind: 'planner' }] }, { id: 'r', tabs: [{ id: 'rv', kind: 'review' }] }],
      rows: [1, 1],
    },
  }],
}

/** The Planner alone: no Review widget on the layout. */
const ALONE: WorkspaceSeed = {
  tasks: TASKS,
  layouts: [{ name: 'Week', table: { areas: ['p'], cells: [{ id: 'p', tabs: [{ id: 'plan', kind: 'planner' }] }] } }],
}

/** Local midnight `n` days from today, at `hour`. */
function dayAt(n: number, hour = 0): Date {
  const d = new Date()
  d.setHours(hour, 0, 0, 0)
  d.setDate(d.getDate() + n)
  return d
}

/** Seeds `seed`, then the slipping task's three moves (9, 6 and 3 days ago, each on its own day), and reloads. */
async function seedWithSlips(page: Page, seed: WorkspaceSeed): Promise<void> {
  await seedWorkspace(page, seed)
  const todos = await readStore<{ id: number; title: string }>(page, 'todos')
  const id = todos.find((t) => t.title === SLIPPING)?.id
  expect(id).toBeDefined()
  const move = (from: number, to: number) => ({
    todoId: id, type: 'deadline', fromValue: dayAt(from).toISOString(), toValue: dayAt(to).toISOString(), timestamp: dayAt(from, 10).toISOString(),
  })
  await writeStores(page, { add: { todoEvents: [move(-9, -6), move(-6, -3), move(-3, 2)] } })
  await page.reload()
  await page.locator('[data-ws-area]').waitFor({ state: 'visible' })
}

const planner = (page: Page) => page.locator('[data-planner="plan"]')
const popover = (page: Page) => page.getByRole('dialog', { name: 'Week load' })

/** Picks Review › `group` in the Planner's ⋯ menu, checking its count. */
async function reviewGroup(page: Page, group: 'Today' | 'Delayed', count: number): Promise<void> {
  await openCellMenu(page, 'p')
  await page.getByRole('menuitem', { name: /^Review/ }).hover()
  const choice = page.getByRole('menu', { name: 'Review' }).getByRole('menuitem', { name: new RegExp(`^${group}`) })
  await expect(choice).toContainText(String(count))
  await choice.click()
}

/** The review's rail holds exactly `titles`. */
async function expectReviewOf(review: ReturnType<Page['locator']>, titles: readonly string[]): Promise<void> {
  const rows = review.locator('[data-review-row]')
  await expect(rows).toHaveCount(titles.length)
  for (const title of titles) await expect(rows.filter({ hasText: title })).toHaveCount(1)
}

test('Review › Delayed and Today load the layout’s Review widget with exactly that group’s tasks', async ({ page }) => {
  await seedWithSlips(page, WITH_REVIEW)
  await expect(planner(page)).toBeVisible()
  const review = page.locator('[data-review-widget="rv"]')
  await reviewGroup(page, 'Delayed', 2)
  await expectReviewOf(review, DELAYED)
  await reviewGroup(page, 'Today', 2)
  await expectReviewOf(review, TODAY)
  // No popup: the layout's widget took it.
  await expect(page.getByTestId('widget-popup')).toHaveCount(0)
})

test('Review N late, in Today, reviews its late tasks that aren’t planned', async ({ page }) => {
  await seedWorkspace(page, {
    ...ALONE,
    tasks: [
      ...TASKS,
      { title: 'Late bill', dueInDays: -3 },
      { title: 'Late call', followupInDays: -1 },
      { title: 'Late but planned', dueInDays: -2, doInDays: 0 },
    ],
  })
  await planner(page).getByRole('button', { name: 'Review 2 late' }).click()
  await expectReviewOf(page.locator('[data-review-widget="review-popup"]'), ['Late bill', 'Late call'])
})

test('with no Review widget on the layout, Review › opens the popup review', async ({ page }) => {
  await seedWithSlips(page, ALONE)
  await expect(planner(page)).toBeVisible()
  await reviewGroup(page, 'Delayed', 2)
  const review = page.locator('[data-review-widget="review-popup"]')
  await expect(page.getByTestId('widget-popup')).toBeVisible()
  await expectReviewOf(review, DELAYED)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('widget-popup')).toHaveCount(0)
  await reviewGroup(page, 'Today', 2)
  await expectReviewOf(review, TODAY)
})

test('the week load popover counts the often delayed task; the line opens it in the task dialog, whose Review reviews it in the popup', async ({ page }) => {
  await seedWithSlips(page, WITH_REVIEW)
  const meter = planner(page).locator('[data-week-load-meter]')
  await meter.click()
  await expect(popover(page)).toBeVisible()
  const line = popover(page).getByTestId('week-load-often-delayed')
  await expect(line).toHaveText(/^1 task often delayed · last 8 weeks/)
  // Under the line of words.
  const words = await popover(page).getByTestId('week-load-words').boundingBox()
  const lineBox = await line.boundingBox()
  expect(lineBox!.y).toBeGreaterThan(words!.y + words!.height)
  await line.getByRole('button', { name: 'Show the often delayed task' }).click()
  await expect(popover(page)).toHaveCount(0)
  const dialog = page.locator('[data-task-dialog]')
  await expect(dialog.getByRole('heading')).toHaveText('Often delayed')
  await expect(dialog.locator('[data-todo-id]')).toHaveText([new RegExp(SLIPPING)])
  await dialog.getByRole('button', { name: 'Review this task' }).click()
  await expect(dialog).toHaveCount(0)
  // The popup review takes the dialog's place, though the layout has a Review widget.
  const review = page.locator('[data-review-widget="review-popup"]')
  await expect(review.getByTestId('review-field-pills')).toHaveText('Tasks from “Often delayed”')
  await expectReviewOf(review, [SLIPPING])
  await expect(reviewField(page, 'rv')).toHaveValue('')
})

test('with the line, near the viewport’s foot the popover still flips above the meter, whole on screen; Esc from its line hands the focus back', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 })
  // The Planner in the bottom quarter, under a notes cell.
  await seedWithSlips(page, {
    tasks: TASKS,
    layouts: [{
      name: 'Week',
      table: { areas: ['n', 'p'], cells: [{ id: 'n', tabs: [{ id: 'n-notes', kind: 'notes' }] }, { id: 'p', tabs: [{ id: 'plan', kind: 'planner' }] }], rows: [3000, 1000] },
    }],
  })
  const meter = planner(page).locator('[data-week-load-meter]')
  await expect(meter).toBeVisible()
  await meter.click()
  const review = popover(page).getByRole('button', { name: 'Show the often delayed task' })
  await expect(review).toBeVisible()
  const m = (await meter.boundingBox())!
  const p = (await popover(page).boundingBox())!
  expect(p.y + p.height).toBeLessThanOrEqual(m.y)
  expect(p.y).toBeGreaterThanOrEqual(8)
  // Nothing scrolls inside it: the line fits.
  expect(await popover(page).evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true)
  await review.focus()
  await page.keyboard.press('Escape')
  await expect(popover(page)).toHaveCount(0)
  await expect(meter).toBeFocused()
})
