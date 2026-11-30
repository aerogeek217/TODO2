import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStore, writeStores } from './fixtures/db'
import { box } from './fixtures/geometry'
import { openSettings, seedTaskList, type WorkspaceSeed } from './fixtures/workspace'

/**
 * The often delayed dog-ear in a real browser: a task whose due date was
 * moved on its own day three times folds its checkbox's bottom-right corner
 * (the box's own border hidden, the folded outline drawn over it); a press
 * on that corner of the 24px hit target still completes the task, and
 * Settings › Appearance › Task rows › Dog-ears on often delayed tasks takes
 * the mark away.
 */

type TaskSeed = NonNullable<WorkspaceSeed['tasks']>[number]

/** Local midnight `n` days from today, as an ISO string (how a `deadline` event stores a day). */
function dayIso(n: number): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + n)
  return d.toISOString()
}

/** `n` days from today at 10:00, as an ISO string. */
function atTen(n: number): string {
  const d = new Date()
  d.setHours(10, 0, 0, 0)
  d.setDate(d.getDate() + n)
  return d.toISOString()
}

/**
 * Seeds a list of `tasks` and gives each title in `delayed` three moves of
 * its due date on the day (12, 11 and 10 days ago), the last to its seeded
 * due date: three slips, so often delayed at the default threshold of 3.
 */
async function seedDelayed(page: Page, tasks: TaskSeed[], delayed: readonly string[]): Promise<Locator> {
  const widget = await seedTaskList(page, { tasks })
  const todos = await readStore<{ id: number; title: string }>(page, 'todos')
  const events = delayed.flatMap((title) => {
    const todo = todos.find((t) => t.title === title)
    const task = tasks.find((t) => t.title === title)
    if (!todo || !task) throw new Error(`no task "${title}"`)
    return [
      { todoId: todo.id, type: 'deadline', fromValue: dayIso(-12), toValue: dayIso(-11), timestamp: atTen(-12) },
      { todoId: todo.id, type: 'deadline', fromValue: dayIso(-11), toValue: dayIso(-10), timestamp: atTen(-11) },
      { todoId: todo.id, type: 'deadline', fromValue: dayIso(-10), toValue: dayIso(task.dueInDays ?? 5), timestamp: atTen(-10) },
    ]
  })
  await writeStores(page, { clear: ['todoEvents'], add: { todoEvents: events } })
  await page.reload()
  await widget.waitFor({ state: 'visible' })
  return widget
}

const row = (widget: Locator, title: string) => widget.locator('[data-todo-id]', { has: widget.page().locator(`span[data-task-title="${title}"]`) })
const checkbox = (r: Locator) => r.locator('[data-row-cell="checkbox"]')
const dogEar = (r: Locator) => r.locator('[data-dog-ear]')

const TASKS: TaskSeed[] = [
  { title: 'Renew the domain', dueInDays: 5, modifiedInDays: -20 },
  { title: 'Book the venue', dueInDays: 5, modifiedInDays: -20 },
]

test('an often delayed task’s checkbox folds its corner, says how often, and its border gives way to the fold', async ({ page }) => {
  const widget = await seedDelayed(page, TASKS, ['Renew the domain'])
  const delayed = row(widget, 'Renew the domain')
  await expect(dogEar(delayed)).toHaveCount(1)
  await expect(dogEar(row(widget, 'Book the venue'))).toHaveCount(0)
  await expect(checkbox(delayed)).toHaveAttribute('aria-description', /^Delayed 3 times since /)
  // The box's own border is hidden under the folded outline; the plain row's isn't.
  const border = (r: Locator) => checkbox(r).evaluate((el) => getComputedStyle(el).borderTopColor)
  await expect.poll(() => border(delayed)).toBe('rgba(0, 0, 0, 0)')
  expect(await border(row(widget, 'Book the venue'))).not.toBe('rgba(0, 0, 0, 0)')
  // The outline sits on the box.
  const b = await box(checkbox(delayed))
  const d = await box(dogEar(delayed))
  expect(Math.abs(d.x - b.x)).toBeLessThan(0.5)
  expect(Math.abs(d.y - b.y)).toBeLessThan(0.5)
  expect(Math.abs(d.width - b.width)).toBeLessThan(0.5)
})

test('a press on the bottom-right corner of the checkbox’s hit target still completes the task', async ({ page }) => {
  const widget = await seedDelayed(page, TASKS, ['Renew the domain'])
  const delayed = row(widget, 'Renew the domain')
  await expect(dogEar(delayed)).toHaveCount(1)
  const b = await box(checkbox(delayed))
  // The 24px target reaches 3px past the 18px box: press 1px in from its bottom-right corner.
  const x = b.x + b.width + 2
  const y = b.y + b.height + 2
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('data-row-cell') ?? null, { x, y })
  expect(hit).toBe('checkbox')
  await page.mouse.click(x, y)
  await expect.poll(async () => (await readStore<{ title: string; isCompleted: boolean }>(page, 'todos'))
    .find((t) => t.title === 'Renew the domain')?.isCompleted).toBe(true)
})

test('Dog-ears on often delayed tasks off takes the mark away; on brings it back', async ({ page }) => {
  const widget = await seedDelayed(page, TASKS, ['Renew the domain'])
  const delayed = row(widget, 'Renew the domain')
  await expect(dogEar(delayed)).toHaveCount(1)
  const settings = await openSettings(page, 'Task rows')
  const toggle = settings.getByRole('switch', { name: 'Dog-ears on often delayed tasks' })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press('Escape')
  await expect(settings).toBeHidden()
  await expect(dogEar(delayed)).toHaveCount(0)
  // The words stay: the switch hides the mark, not the state.
  await expect(checkbox(delayed)).toHaveAttribute('aria-description', /^Delayed 3 times since /)
  await expect.poll(async () => checkbox(delayed).evaluate((el) => getComputedStyle(el).borderTopColor)).not.toBe('rgba(0, 0, 0, 0)')

  await openSettings(page, 'Task rows')
  await toggle.click()
  await page.keyboard.press('Escape')
  await expect(dogEar(delayed)).toHaveCount(1)
})
