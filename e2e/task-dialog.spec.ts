import { expect, test, type Page } from '@playwright/test'
import { seedTaskList, seedWorkspace, type WorkspaceSeed } from './fixtures/workspace'

/**
 * The task dialog in a real browser: a Number opens the tasks it counts;
 * completing one keeps its row (struck through) while the number behind
 * drops; a row opens the editor on top, whose Esc closes only the editor;
 * the person chip on a task row opens that person's tasks.
 */

test.use({ viewport: { width: 1440, height: 900 } })

const SEED: WorkspaceSeed = {
  people: [{ name: 'Alice Chen', initials: 'AC', color: '#e8a25c' }, 'Ben Ortiz'],
  tags: ['q4'],
  tasks: [
    { title: 'Fix checkout outage', urgent: true, important: true, dueInDays: 0, people: ['Alice Chen'], tags: ['q4'] },
    { title: 'Plan the offsite', important: true, dueInDays: 3 },
    { title: 'Call the plumber', dueInDays: -2 },
    { title: 'Vendor contract', followupInDays: -1, people: ['Alice Chen', 'Ben Ortiz'] },
  ],
  layouts: [{
    name: 'Numbers',
    // A fit row of two Numbers: Urgent and Open.
    columns: [{ id: 'c1', rows: [{ cells: [
      { id: 'k1', tabs: [{ id: 'urgent', kind: 'number', glance: { metric: 'urgent' } }] },
      { id: 'k2', tabs: [{ id: 'open', kind: 'number', glance: { metric: 'open' } }] },
    ] }] }],
  }],
}

/** The Number of `metric` (its tab's id). */
const tile = (page: Page, metric: string) => page.locator(`[data-glance-tab="${metric}"] [data-number]`)
const tileCount = (page: Page, metric: string) => tile(page, metric).getByTestId('number-count')
const dialog = (page: Page) => page.locator('[data-task-dialog]')
const dialogRow = (page: Page, title: string) => dialog(page).locator('[data-todo-id]').filter({ hasText: title })
const editor = (page: Page) => page.getByRole('textbox', { name: 'Task title' })
const dialogTitles = (page: Page) => dialog(page).locator('[data-todo-id]').evaluateAll((rows) =>
  rows.map((r) => r.querySelector('[data-task-title]')?.textContent ?? ''))

test('a Number opens its tasks; a completed row stays, struck through, while the count drops', async ({ page }) => {
  await seedWorkspace(page, SEED)
  await expect(tileCount(page, 'urgent')).toHaveText('3')

  await tile(page, 'urgent').click()
  await expect(dialog(page)).toBeVisible()
  await expect(dialog(page).getByRole('heading')).toHaveText('Urgent')
  await expect(dialog(page).getByTestId('task-dialog-count')).toHaveText('3')
  await expect(dialog(page)).toContainText('Open tasks where Priority Urgent.')
  await expect(dialog(page).locator('[data-todo-id]')).toHaveCount(3)

  const outage = dialogRow(page, 'Fix checkout outage')
  await outage.getByRole('checkbox', { name: 'Mark complete' }).click()
  // The count behind drops at once; the row stays, struck through.
  await expect(tileCount(page, 'urgent')).toHaveText('2')
  await expect(outage).toBeVisible()
  await expect(outage.getByRole('checkbox', { name: 'Mark incomplete' })).toBeChecked()
  await expect(outage.locator('span[data-task-title="Fix checkout outage"] [data-title-text]')).toHaveCSS('background-size', '100% 1.5px')
  await expect(dialog(page).locator('[data-todo-id]')).toHaveCount(3)

  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  // Reopened, the completed task is gone.
  await tile(page, 'urgent').click()
  await expect(dialog(page).locator('[data-todo-id]')).toHaveCount(2)
})

test('a row opens the editor on top; Esc in the editor closes only the editor', async ({ page }) => {
  // Popup lists open on Settings' new-list sort: here by due date.
  await seedWorkspace(page, { ...SEED, settings: { newListSort: 'deadline' } })
  await tile(page, 'open').click()
  await expect(dialog(page).locator('[data-todo-id]')).toHaveCount(4)
  // Overdue first, then by due date, undated last.
  expect(await dialogTitles(page)).toEqual(['Call the plumber', 'Fix checkout outage', 'Plan the offsite', 'Vendor contract'])

  // Opened from a row, the editor has the focus: Esc closes it, not the dialog.
  await dialogRow(page, 'Call the plumber').locator('span[data-task-title="Call the plumber"]').click()
  await expect(editor(page)).toHaveValue('Call the plumber')
  await page.keyboard.press('Escape')
  await expect(editor(page)).toHaveCount(0)
  await expect(dialog(page)).toBeVisible()

  await dialogRow(page, 'Plan the offsite').locator('span[data-task-title="Plan the offsite"]').click()
  await expect(editor(page)).toBeVisible()
  // The editor is on top: its fields take clicks over the dialog.
  const update = page.getByRole('textbox', { name: 'New status update', exact: true })
  await update.click()
  await update.fill('Room booked')
  // Esc leaves the add line, then closes the editor — never the dialog.
  for (let i = 0; i < 3 && await editor(page).isVisible(); i++) {
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toBeVisible()
  }
  await expect(editor(page)).toHaveCount(0)
  await expect(dialog(page)).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
})

test('the person chip on a task row opens that person’s open tasks', async ({ page }) => {
  const widget = await seedTaskList(page, {
    people: ['Alice Chen', 'Ben Ortiz'],
    tasks: [
      { title: 'Vendor contract', people: ['Alice Chen'] },
      { title: 'Sign off on new logo', people: ['Alice Chen'] },
      { title: 'Old thing', people: ['Alice Chen'], isCompleted: true },
      { title: 'Not hers', people: ['Ben Ortiz'] },
    ],
  })
  const row = widget.locator('[data-todo-id]').filter({ hasText: 'Vendor contract' })
  await row.locator('[data-person-avatar]').first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Show tasks' }).click()

  await expect(dialog(page).getByRole('heading')).toHaveText('Alice Chen')
  await expect(dialog(page)).toContainText('Open tasks assigned to Alice Chen.')
  await expect(dialog(page).locator('[data-todo-id]')).toHaveCount(2)
  expect(await dialogTitles(page)).toEqual(['Vendor contract', 'Sign off on new logo'])
  await dialog(page).getByRole('button', { name: 'Close' }).last().click()
  await expect(dialog(page)).toHaveCount(0)
})

test('a row’s status menu and notes popover open above the task dialog', async ({ page }) => {
  await seedWorkspace(page, {
    statuses: ['Waiting'],
    tasks: [{ title: 'Call the plumber', notes: 'Ask about the boiler' }],
    layouts: SEED.layouts,
  })
  await tile(page, 'open').click()
  const row = dialogRow(page, 'Call the plumber')

  // A click is refused if anything covers the target, so these prove the
  // portaled menu / popover are on top of the dialog.
  await row.getByRole('button', { name: 'Set status' }).click()
  await page.getByRole('menuitemradio', { name: 'Waiting' }).click()
  await expect(row.getByRole('button', { name: 'Status: Waiting' })).toBeVisible()

  await row.getByRole('button', { name: 'Edit status and notes' }).click()
  const notes = page.getByRole('dialog', { name: 'Status and notes' })
  await notes.getByText('Ask about the boiler').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' today')
  await expect(notes).toContainText('Ask about the boiler today')
  await expect(dialog(page)).toBeVisible()
})

test('Esc in a row’s status menu or people picker over the task dialog closes only that', async ({ page }) => {
  await seedWorkspace(page, {
    statuses: ['Waiting'],
    people: ['Alice Chen'],
    tasks: [{ title: 'Call the plumber', people: ['Alice Chen'] }],
    layouts: SEED.layouts,
  })
  await tile(page, 'open').click()
  const row = dialogRow(page, 'Call the plumber')

  await row.getByRole('button', { name: 'Set status' }).click()
  const statusMenu = page.getByRole('menu', { name: 'Status' })
  await expect(statusMenu.getByRole('menuitemradio', { name: 'Waiting' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(statusMenu).toHaveCount(0)
  await expect(dialog(page)).toBeVisible()

  await row.getByRole('button', { name: 'People: Alice Chen' }).click()
  const people = page.locator('[data-anchored-picker]')
  // Above the dialog: the click lands on the picker, not the dialog under it.
  await people.getByRole('option', { name: /Alice Chen/ }).click()
  await expect(row.getByRole('button', { name: 'Assign people' })).toBeVisible()
  await expect(people.getByRole('combobox')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(people).toHaveCount(0)
  await expect(dialog(page)).toBeVisible()
})

test('a row’s follow-up popover sits over the dialog at level 2, works there, and Esc or a date closes only it', async ({ page }) => {
  await seedWorkspace(page, SEED)
  await tile(page, 'urgent').click()
  const row = dialogRow(page, 'Plan the offsite')
  await row.hover()
  await row.getByRole('button', { name: 'Set follow-up', exact: true }).click()
  const popover = page.getByRole('dialog', { name: 'Follow-up' })
  await expect(popover).toHaveAttribute('data-popover-level', '2')

  // On top where it sits: the click lands on the button, and it stays open.
  await popover.getByRole('button', { name: /^Mark followed up/ }).click()
  await expect(popover.getByText(/^Last followed up/)).toBeVisible()
  await expect(popover).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)
  await expect(dialog(page)).toBeVisible()

  // Opened from the row's date, a date set there closes it; the dialog stays.
  await row.getByRole('button', { name: /^Follow-up:/ }).click()
  await popover.getByRole('button', { name: 'Follow up in 1 week' }).click()
  await expect(popover).toHaveCount(0)
  await expect(dialog(page)).toBeVisible()
  await expect(row.getByRole('button', { name: /^Follow-up:/ })).toBeVisible()
})
