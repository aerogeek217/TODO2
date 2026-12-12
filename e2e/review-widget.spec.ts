import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStore } from './fixtures/db'
import { expectLayoutStored, openCellMenu, pickInReview, pickWidgetKind, reviewField, seedWorkspace, wsCell, type WorkspaceSeed } from './fixtures/workspace'

/**
 * Item 12 · the Review widget in the real browser (widget feedback 2A, board
 * Review-field): added from the cell's ⋯; one field that takes a filter
 * expression — no kind — temporary (gone with a reload, never in the
 * layout); a click lists people, tags and statuses with their open tasks
 * under the field, bare letters match all three and ⏎ takes the first, a
 * second pick joins with `or` (the same sort) or `and`; `@` still opens the
 * expression popup; a filter that doesn't read keeps the queue on the last
 * one that did, Esc putting its text back; the check-in buttons while the
 * filter names only people; the default Priority sort and a row's
 * double-click; a follow-up from the widget, the live queue, and its
 * faces by the cell's size. With `REVIEW_SHOTS=<folder>` it
 * also saves screenshots (dark, 1440 × 900) for the design review.
 */

const SHOTS = process.env.REVIEW_SHOTS

test.use({ viewport: { width: 1440, height: 900 } })

const TASKS: NonNullable<WorkspaceSeed['tasks']> = [
  { title: 'Vendor contract renewal', people: ['Aisha'], tags: ['legal'], dueInDays: -3, followupInDays: 4, lastFollowupInDays: -14, urgent: true, notes: 'Legal wants the indemnity clause reworded before we sign.', statusUpdates: [{ text: 'Sent redlines; waiting on their legal.', inDays: -6 }], subtasks: [{ title: 'Draft redlines', done: true }, { title: 'Vendor sign-off' }, { title: 'File signed copy' }], status: 'Waiting' },
  { title: 'Q4 headcount plan', people: ['Aisha'], dueInDays: 6, followupInDays: 1 },
  { title: 'Onboarding checklist', people: ['Aisha', 'Ben'], followupInDays: 0, important: true },
  { title: 'Hiring scorecard', people: ['Aisha'], tags: ['legal'], dueInDays: 9 },
  { title: 'Ben’s own task', people: ['Ben'] },
]

const BASE: Omit<WorkspaceSeed, 'layouts'> = {
  people: [{ name: 'Aisha', color: '#c8743a' }, { name: 'Ben', color: '#5a8fd8' }, { name: 'Marcus Chen', color: '#8fbf6a' }],
  tags: ['legal'],
  statuses: ['Waiting'],
  tasks: TASKS,
}

const widget = (page: Page, tabId: string) => page.locator(`[data-review-widget="${tabId}"]`)
const cardTitle = (page: Page, tabId: string) => widget(page, tabId).getByTestId('review-card-title')
const railRows = (page: Page, tabId: string) => widget(page, tabId).locator('[data-review-row]')
const popup = (page: Page) => page.locator('[data-nlp-popup]')

async function storedTask(page: Page, title: string) {
  return (await readStore<{ id: number; title: string; lastFollowupAt?: Date }>(page, 'todos')).find((t) => t.title === title)
}

async function storedReviewTab(page: Page, tabId: string) {
  const layouts = await readStore<{ cells: Array<{ tabs: Array<{ id: string; config: Record<string, unknown>; viewState?: Record<string, unknown> }> }> }>(page, 'layouts')
  return layouts.flatMap((l) => l.cells.flatMap((c) => c.tabs)).find((t) => t.id === tabId)
}

const isToday = (d: Date | undefined) => !!d && new Date(d).toDateString() === new Date().toDateString()

async function shot(page: Page, name: string, target: Locator | Page = page) {
  if (!SHOTS) return
  await target.screenshot({ path: `${SHOTS}/${name}.png` })
}

/** A Review widget beside a Notes cell. */
function largeSeed(): WorkspaceSeed {
  return {
    ...BASE,
    layouts: [{
      name: 'Main',
      table: {
        areas: ['rv list'],
        cols: [1000, 420],
        cells: [
          { id: 'rv', tabs: [{ id: 'rev1', kind: 'review' }] },
          { id: 'list', tabs: [{ id: 'n1', kind: 'notes' }] },
        ],
      },
    }],
  }
}

test('added from the cell’s ⋯: nothing to review; a click lists who or what under the field; picks join; a task followed up', async ({ page }) => {
  await seedWorkspace(page, {
    ...BASE,
    layouts: [{ name: 'Main', table: { areas: ['a'], cells: [{ id: 'a', tabs: [{ id: 'n1', kind: 'notes' }] }] } }],
  })
  await openCellMenu(page, 'a')
  await pickWidgetKind(page, 'Change widget', 'Review')
  const w = page.locator('[data-review-widget]')
  const tabId = await w.getAttribute('data-review-widget') ?? ''
  // Its own top line (alone in the cell): the name — no progress yet — over the field's row; no kind.
  await expect(w.locator('[data-widget-top-line]')).toContainText('Review')
  await expect(w.getByTestId('review-widget-progress')).toHaveCount(0)
  await expect(w.getByTestId('review-by')).toHaveCount(0)
  const empty = w.getByTestId('review-empty')
  await expect(empty).toContainText('Pick who or what to review')
  await expect(empty).toContainText('Type @person, #tag, !status or any filter.')
  const field = reviewField(page, tabId)
  await expect(field).toHaveAttribute('placeholder', 'Who or what to review…')
  await page.mouse.move(0, 0)
  await shot(page, 'rf-empty')

  // Pick focuses the field and lists the sweeps, people, tags and statuses, each with its open tasks.
  await empty.getByRole('button', { name: 'Pick' }).click()
  await expect(field).toBeFocused()
  await expect(popup(page)).toBeVisible()
  await expect(popup(page)).toContainText('Sweeps')
  await expect(popup(page)).toContainText('People')
  await expect(popup(page)).toContainText('Tags')
  await expect(popup(page)).toContainText('Status')
  const options = popup(page).getByRole('option')
  // Only the sweeps with tasks.
  await expect(options).toHaveText([
    /Needs attention\s*2$/,
    /Aisha\s*4$/, /Ben\s*2$/, /Marcus Chen\s*0$/, /legal\s*2$/, /Waiting\s*1$/,
  ])
  // The list hangs under the field.
  const fieldBox = await w.locator('[data-prompt-row]').boundingBox()
  const popupBox = await popup(page).boundingBox()
  if (!fieldBox || !popupBox) throw new Error('the field and its list have boxes')
  expect(popupBox.y).toBeGreaterThanOrEqual(fieldBox.y + 20)
  expect(popupBox.y).toBeLessThanOrEqual(fieldBox.y + fieldBox.height + 12)
  await shot(page, 'rf-click')

  // A click adds the name; the queue is its open tasks.
  await options.filter({ hasText: 'Aisha' }).click()
  await expect(field).toHaveValue('@Aisha ')
  await expect(popup(page)).toHaveCount(0)
  await expect(w.getByTestId('review-widget-progress')).toHaveText('4 left · 0 followed up')
  await expect(railRows(page, tabId)).toHaveCount(4)

  // Bare letters match people, tags and statuses at once; ⏎ takes the first — a second person joins with or.
  await field.press('End')
  await field.pressSequentially('be')
  await expect(options).toHaveText([/Ben\s*2$/])
  await shot(page, 'rf-typing')
  await field.press('Enter')
  await expect(field).toHaveValue('@Aisha or @Ben ')
  await expect(railRows(page, tabId)).toHaveCount(5)
  await expect(w.getByRole('button', { name: 'Check-in' })).toBeVisible()
  await page.mouse.move(0, 0)
  await shot(page, 'rf-two-people')

  // A follow-up from the widget: ⏎ in the update line.
  const line = w.getByLabel('Status update · today')
  await line.click()
  await line.fill('Legal signed off the clause')
  await page.keyboard.press('Enter')
  await expect(w.getByTestId('review-widget-progress')).toHaveText('4 left · 1 followed up')
})

test('a tag joins with and; @ still opens the expression popup; the field is temporary — nothing in the layout, gone with a reload', async ({ page }) => {
  await seedWorkspace(page, largeSeed())
  const w = widget(page, 'rev1')
  const field = reviewField(page, 'rev1')
  await field.click()
  await field.pressSequentially('@Ai')
  await expect(popup(page)).toContainText('People')
  await field.press('Enter')
  await expect(field).toHaveValue('@Aisha ')
  // A click where a term may go lists everything; the tag joins with and.
  await field.click()
  await field.press('End')
  await popup(page).getByRole('option').filter({ hasText: 'legal' }).click()
  await expect(field).toHaveValue('@Aisha and #legal ')
  await expect(railRows(page, 'rev1')).toHaveText([/Vendor contract/, /Hiring scorecard/])
  // Not only people: no check-in buttons.
  await expect(w.getByRole('button', { name: 'Check-in' })).toHaveCount(0)
  // A third pick joins as chips combine: a person joins the person, the tag still narrows both (not Aisha's legal tasks, or all of Ben's).
  await field.click()
  await field.press('End')
  await popup(page).getByRole('option').filter({ hasText: 'Ben' }).click()
  await expect(field).toHaveValue('(@Aisha or @Ben) and #legal ')
  await expect(railRows(page, 'rev1')).toHaveText([/Vendor contract/, /Hiring scorecard/])
  // Nothing written to the layout: no undo step, and the stored row holds no filter (and no kind).
  await expect(page.locator('[data-snackbar-live]').getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0)
  expect((await storedReviewTab(page, 'rev1'))?.config).toEqual({})
  // Skip one, so the review has a place and a mark.
  await w.getByRole('button', { name: /^Skip/ }).click()
  await expect(railRows(page, 'rev1').first()).toHaveAttribute('data-mark', 'skipped')

  await page.reload()
  await expect(field).toHaveValue('')
  await expect(w.getByTestId('review-empty')).toContainText('Pick who or what to review')
  await expectLayoutStored(page)
  await pickInReview(page, 'rev1', 'Aisha')
  await expect(railRows(page, 'rev1').first()).not.toHaveAttribute('data-mark')
})

test('a filter that doesn’t read: the error under the field, the queue on the last one that read; Esc puts its text back; × clears', async ({ page }) => {
  await seedWorkspace(page, largeSeed())
  const w = widget(page, 'rev1')
  const field = reviewField(page, 'rev1')
  await pickInReview(page, 'rev1', 'Ben')
  await expect(field).toHaveValue('@Ben')
  await expect(railRows(page, 'rev1')).toHaveCount(2)
  await field.click()
  await field.press('End')
  await field.pressSequentially(' and')
  await field.press('Enter')
  const error = w.getByTestId('review-field-error')
  await expect(error).toBeVisible()
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(railRows(page, 'rev1')).toHaveCount(2)
  await shot(page, 'rf-error', wsCell(page, 'rv'))
  await field.press('Escape')
  await expect(field).toHaveValue('@Ben')
  await expect(error).toHaveCount(0)
  // The × clears the field and the review; the focus stays in the field.
  await w.getByRole('button', { name: 'Clear the review filter' }).click()
  await expect(field).toHaveValue('')
  await expect(field).toBeFocused()
  await expect(w.getByTestId('review-empty')).toContainText('Pick who or what to review')
})

test('names with a space round-trip: a pick writes them quoted, the queue reads them', async ({ page }) => {
  await seedWorkspace(page, { ...largeSeed(), tasks: [...TASKS, { title: 'Marcus’s plan', people: ['Marcus Chen'] }] })
  const field = reviewField(page, 'rev1')
  await field.click()
  await field.pressSequentially('mar')
  await field.press('Enter')
  await expect(field).toHaveValue('@"Marcus Chen" ')
  await expect(railRows(page, 'rev1')).toHaveText([/Marcus’s plan/])
  await field.blur()
  await expect(field).toHaveValue('@"Marcus Chen"')
})

test('check-ins: two quiet buttons while the filter names only people — Check-in opens the check-in dialog for them (no menu); Paste reply opens the import', async ({ page }) => {
  await seedWorkspace(page, largeSeed())
  const w = widget(page, 'rev1')
  await pickInReview(page, 'rev1', 'Aisha', 'Ben')
  const checkin = w.getByRole('button', { name: 'Check-in' })
  await expect(checkin).toBeVisible()
  await checkin.click()
  await expect(page.getByRole('menu')).toHaveCount(0)
  const dialog = page.getByRole('dialog', { name: 'Task check-ins' })
  await expect(dialog.getByRole('listbox', { name: 'People' }).getByRole('option', { selected: true })).toContainText('Aisha')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(checkin).toBeFocused()
  await w.getByRole('button', { name: 'Paste reply' }).click()
  await expect(page.getByLabel('Paste the reply here')).toBeVisible()
})

test('large face: sorted by Priority unless a sort is stored; a double-click on a row opens the task; ⏎ on a typed update follows up and stays, ⏎ in the empty line moves on; ← / → step', async ({ page }) => {
  await seedWorkspace(page, largeSeed())
  const w = widget(page, 'rev1')
  await pickInReview(page, 'rev1', 'Aisha')
  await expect(w).toHaveAttribute('data-review-face', 'large')
  await expect(w.getByTestId('review-sort')).toContainText('Priority')
  // Priority: the urgent task, then the important one, then the rest in the queue's order.
  await expect(railRows(page, 'rev1')).toHaveText([/Vendor contract/, /Onboarding checklist/, /Q4 headcount/, /Hiring scorecard/])
  await expect(cardTitle(page, 'rev1')).toHaveValue('Vendor contract renewal')
  await shot(page, 'review-widget-large', page.locator('[data-ws-area]'))

  // A single click shows the card; a double-click opens the task's editor.
  await railRows(page, 'rev1').nth(2).click()
  await expect(cardTitle(page, 'rev1')).toHaveValue('Q4 headcount plan')
  await railRows(page, 'rev1').nth(2).dblclick()
  const editor = page.getByRole('dialog', { name: 'Edit task' })
  await expect(editor).toBeVisible()
  await expect(editor.getByRole('textbox').first()).toHaveValue('Q4 headcount plan')
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)

  await railRows(page, 'rev1').first().click()
  const line = w.getByLabel('Status update · today')
  await line.click()
  await line.fill('Legal signed off the clause')
  await page.keyboard.press('Enter')
  // The update is in the log and the task followed up; the card stays, its line empty and focused.
  await expect(railRows(page, 'rev1').first()).toHaveAttribute('data-mark', 'done')
  await expect(w.getByTestId('review-widget-progress')).toHaveText('3 left · 1 followed up')
  await expect.poll(async () => isToday((await storedTask(page, 'Vendor contract renewal'))?.lastFollowupAt)).toBe(true)
  await expect(cardTitle(page, 'rev1')).toHaveValue('Vendor contract renewal')
  await expect(w.locator('[data-task-updates]')).toContainText('Legal signed off the clause')
  await expect(line).toHaveValue('')
  await expect(line).toBeFocused()
  // ⏎ in the empty line is Mark followed up: the next card.
  await page.keyboard.press('Enter')
  await expect(cardTitle(page, 'rev1')).toHaveValue('Onboarding checklist')
  await expect(w.getByLabel('Status update · today')).toBeFocused()

  await railRows(page, 'rev1').nth(1).focus()
  await page.keyboard.press('ArrowRight')
  await expect(cardTitle(page, 'rev1')).toHaveValue('Q4 headcount plan')
  await expect(railRows(page, 'rev1').nth(1)).toHaveAttribute('data-mark', 'skipped')
  await page.keyboard.press('ArrowLeft')
  await expect(cardTitle(page, 'rev1')).toHaveValue('Onboarding checklist')

  // The rail's sort is view state, saved at once — the layout stays saved, and a reload keeps it.
  await w.getByTestId('review-sort').click()
  await page.getByRole('menu', { name: 'Sort the queue' }).getByRole('menuitemradio', { name: /^Title/ }).click()
  await expectLayoutStored(page)
  await expect.poll(async () => (await storedReviewTab(page, 'rev1'))?.viewState).toEqual({ sort: 'title' })
  await page.reload()
  await pickInReview(page, 'rev1', 'Aisha')
  await expect(w.getByTestId('review-sort')).toContainText('Title')
})

test('the field’s ▾ opens the browse list with the sweeps on top; a sweep picked fills the field and reviews it', async ({ page }) => {
  await seedWorkspace(page, largeSeed())
  const w = widget(page, 'rev1')
  const field = reviewField(page, 'rev1')
  const browse = w.getByRole('button', { name: 'Browse' })
  // 24 × 24 at the field's end, inside its border; its tooltip says what it lists.
  const [browseBox, fieldBox] = [await browse.boundingBox(), await w.locator('[data-prompt-row] > div > div').first().boundingBox()]
  if (!browseBox || !fieldBox) throw new Error('the ▾ and the field have boxes')
  expect(Math.round(browseBox.width)).toBe(24)
  expect(Math.round(browseBox.height)).toBe(24)
  expect(browseBox.x + browseBox.width).toBeLessThanOrEqual(fieldBox.x + fieldBox.width)
  expect(browseBox.x + browseBox.width).toBeGreaterThan(fieldBox.x + fieldBox.width - 6)
  await browse.hover()
  await expect(page.getByRole('tooltip')).toHaveText('Browse people, tags, statuses and sweeps')

  await browse.click()
  await expect(field).toBeFocused()
  await expect(popup(page)).toBeVisible()
  const options = popup(page).getByRole('option')
  // Only the sweeps with tasks: Forgotten has none here.
  await expect(options.first()).toHaveText(/Needs attention\s*2$/)
  await expect(popup(page)).toContainText(/^Sweeps.*People.*Tags.*Status/)
  await shot(page, 'rf-sweeps')
  // A second press closes it; the field keeps the focus.
  await browse.click()
  await expect(popup(page)).toHaveCount(0)
  await expect(field).toBeFocused()

  // Needs attention: its filter in the field's words, its tasks queued — the late due date and today's follow-up.
  await browse.click()
  await options.filter({ hasText: 'Needs attention' }).click()
  await expect(field).toHaveValue('due soon or followup <= today ')
  await expect(popup(page)).toHaveCount(0)
  await expect(railRows(page, 'rev1')).toHaveText([/Vendor contract/, /Onboarding checklist/])
  await expect(w.getByTestId('review-widget-progress')).toHaveText('2 left · 0 followed up')
})

test('no place in the queue: the large face says how many are followed up; once every task has a mark, all reviewed', async ({ page }) => {
  await seedWorkspace(page, largeSeed())
  const w = widget(page, 'rev1')
  await pickInReview(page, 'rev1', 'Aisha')
  await expect(w.locator('[data-review-queue-button]')).toHaveCount(0)
  const top = w.locator('[data-widget-top-line]')
  await expect(top.getByTestId('review-widget-progress')).toHaveText('4 left · 0 followed up')
  await expect(top).not.toHaveText(/[0-9]+ of [0-9]+/)
  for (let i = 0; i < 4; i++) await w.getByRole('button', { name: /^Skip/ }).click()
  await expect(top.getByTestId('review-widget-progress')).toHaveText('All 4 reviewed · 0 followed up')
})

test('the live queue: a task leaving the filter leaves the rail — the current one stays until the review moves on', async ({ page }) => {
  await seedWorkspace(page, largeSeed())
  const w = widget(page, 'rev1')
  await pickInReview(page, 'rev1', 'Aisha')
  await expect(cardTitle(page, 'rev1')).toHaveValue('Vendor contract renewal')
  await w.locator('[data-review-card]').getByRole('checkbox', { name: 'Mark complete' }).click()
  await expect(cardTitle(page, 'rev1')).toHaveValue('Vendor contract renewal')
  await expect(railRows(page, 'rev1')).toHaveCount(4)
  await w.getByRole('button', { name: /^Skip/ }).click()
  await expect(cardTitle(page, 'rev1')).toHaveValue('Onboarding checklist')
  await expect(railRows(page, 'rev1')).toHaveCount(3)
})

test('in a cell of several widgets: no top line — the field’s row comes first and ends with the progress', async ({ page }) => {
  await seedWorkspace(page, {
    ...BASE,
    layouts: [{ name: 'Main', table: { areas: ['a'], cells: [{ id: 'a', tabs: [{ id: 'rt', kind: 'review' }, { id: 'n1', kind: 'notes' }] }] } }],
  })
  const w = widget(page, 'rt')
  await expect(w.locator('[data-widget-top-line]')).toHaveCount(0)
  await pickInReview(page, 'rt', 'Aisha')
  const row = w.locator('[data-prompt-row]')
  await expect(row.getByTestId('review-widget-progress')).toHaveText('4 left · 0 followed up')
  const rowBox = await row.boundingBox()
  const hostBox = await w.boundingBox()
  const progressBox = await row.getByTestId('review-widget-progress').boundingBox()
  const fieldBox = await reviewField(page, 'rt').boundingBox()
  if (!rowBox || !hostBox || !progressBox || !fieldBox) throw new Error('the row has boxes')
  expect(Math.abs(rowBox.y - hostBox.y)).toBeLessThanOrEqual(1)
  expect(progressBox.x).toBeGreaterThan(fieldBox.x + fieldBox.width)
  await shot(page, 'rf-tabbed', wsCell(page, 'a'))
})

/** A Review widget in a short row (the top line, the prompt row, the queue's sort and the footer leave little), over a Notes cell. */
function shortSeed(rowPx: number): WorkspaceSeed {
  return {
    ...BASE,
    layouts: [{
      name: 'Short',
      table: {
        areas: ['rv', 'notes'],
        rows: [{ px: rowPx }, 1000],
        cells: [
          { id: 'rv', tabs: [{ id: 'rev1', kind: 'review' }] },
          { id: 'notes', tabs: [{ id: 'n1', kind: 'notes' }] },
        ],
      },
    }],
  }
}

test('a short cell keeps the large face: the queue scrolls, and the card’s band and columns scroll as one down to the update line', async ({ page }) => {
  await seedWorkspace(page, shortSeed(340))
  const w = widget(page, 'rev1')
  await pickInReview(page, 'rev1', 'Aisha')
  await expect(w).toHaveAttribute('data-review-face', 'large')
  await expect(railRows(page, 'rev1')).toHaveCount(4)
  await expect(cardTitle(page, 'rev1')).toBeVisible()
  const overflow = (el: Locator) => el.evaluate((n) => ({ over: n.scrollHeight > n.clientHeight + 1, y: getComputedStyle(n).overflowY }))
  // The queue: its rows scroll under the sort.
  const list = w.locator('[data-review-rail] ol')
  expect(await overflow(list)).toEqual({ over: true, y: 'auto' })
  await railRows(page, 'rev1').last().scrollIntoViewIfNeeded()
  await expect(railRows(page, 'rev1').last()).toBeInViewport({ ratio: 1 })
  // The card: one scroller under the title — the fact band, then the columns side by side, each as tall as it is.
  const body = w.locator('[data-task-frame]')
  expect(await overflow(body)).toEqual({ over: true, y: 'auto' })
  for (const part of ['[data-task-writing]', '[data-task-updates]']) {
    expect((await overflow(w.locator(part))).over, part).toBe(false)
  }
  await body.evaluate((n) => { n.scrollTop = 0 })
  await expect(w.locator('[data-subtasks]')).toBeInViewport()
  await expect(w.locator('[data-fact="priority"]')).toBeInViewport()
  await shot(page, 'review-widget-short-top', wsCell(page, 'rv'))
  // Scrolled to its end: the update line; ⏎ there still follows up, and in the empty line moves on.
  const line = w.getByLabel('Status update · today')
  await line.scrollIntoViewIfNeeded()
  await expect(line).toBeInViewport({ ratio: 1 })
  // The follow-up fields are the footer's: in view without scrolling.
  await expect(w.getByRole('textbox', { name: 'Last follow-up' })).toBeInViewport({ ratio: 1 })
  await expect(w.getByRole('textbox', { name: 'Next follow-up' })).toBeInViewport({ ratio: 1 })
  await shot(page, 'review-widget-short-end', wsCell(page, 'rv'))
  await line.fill('Short cell update')
  await page.keyboard.press('Enter')
  await expect(line).toHaveValue('')
  await page.keyboard.press('Enter')
  await expect(cardTitle(page, 'rev1')).toHaveValue('Onboarding checklist')
  // The title and the footer never scroll away.
  await expect(cardTitle(page, 'rev1')).toBeInViewport({ ratio: 1 })
  await expect(w.getByRole('button', { name: /^Skip/ })).toBeInViewport({ ratio: 1 })
})

test('a tall cell: the card’s band and body do not scroll as one; the update line in view', async ({ page }) => {
  await seedWorkspace(page, largeSeed())
  const w = widget(page, 'rev1')
  await pickInReview(page, 'rev1', 'Aisha')
  for (const part of ['[data-task-frame]', '[data-task-body]']) {
    expect(await w.locator(part).evaluate((n) => getComputedStyle(n).overflowY), part).not.toBe('auto')
  }
  await expect(w.getByLabel('Status update · today')).toBeInViewport({ ratio: 1 })
})

test('the queue’s checkboxes: a row’s box completes its task without opening it; Undo puts it back; the current one stays, checked', async ({ page }) => {
  await seedWorkspace(page, largeSeed())
  const w = widget(page, 'rev1')
  await pickInReview(page, 'rev1', 'Aisha')
  await expect(cardTitle(page, 'rev1')).toHaveValue('Vendor contract renewal')
  // The box sits where the picture was: on the title's line, between the mark and the title.
  const row = railRows(page, 'rev1').filter({ hasText: 'Q4 headcount plan' })
  const check = w.getByRole('checkbox', { name: 'Mark “Q4 headcount plan” complete' })
  const [rb, cb, tb] = [await row.boundingBox(), await check.boundingBox(), await row.locator('[data-review-row-title]').boundingBox()]
  expect(cb!.x).toBeGreaterThan(rb!.x)
  expect(cb!.x + cb!.width).toBeLessThanOrEqual(tb!.x + 6)
  expect(Math.abs(cb!.y + cb!.height / 2 - (tb!.y + tb!.height / 2))).toBeLessThanOrEqual(1)
  await shot(page, 'review-widget-queue-checkboxes', wsCell(page, 'rv'))
  // A press on it completes the task and never picks the row.
  await check.click()
  await expect(railRows(page, 'rev1')).toHaveCount(3)
  await expect(cardTitle(page, 'rev1')).toHaveValue('Vendor contract renewal')
  await expect.poll(async () => (await readStore<{ title: string; isCompleted: boolean }>(page, 'todos')).find((t) => t.title === 'Q4 headcount plan')?.isCompleted).toBe(true)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(railRows(page, 'rev1')).toHaveCount(4)
  // The current task's box: it stays in the queue, checked, until the review moves on; its box reopens it.
  await w.getByRole('checkbox', { name: 'Mark “Vendor contract renewal” complete' }).click()
  const reopen = w.getByRole('checkbox', { name: 'Mark “Vendor contract renewal” incomplete' })
  await expect(reopen).toBeChecked()
  await expect(railRows(page, 'rev1')).toHaveCount(4)
  await expect(w.locator('[data-review-card]').getByRole('checkbox', { name: 'Mark incomplete' })).toBeChecked()
  await reopen.click()
  await expect(w.getByRole('checkbox', { name: 'Mark “Vendor contract renewal” complete' })).not.toBeChecked()
  // From the keyboard: Tab from a row reaches its box; Space checks it.
  await row.focus()
  await page.keyboard.press('Tab')
  await expect(check).toBeFocused()
  await page.keyboard.press('Space')
  await expect(railRows(page, 'rev1')).toHaveCount(3)
  // Its row went with it: the focus is on the checkbox of the row now in its place, not lost to the page.
  await expect(w.locator('[data-review-row-check]:focus')).toHaveCount(1)
  await page.keyboard.press('Space')
  await expect(railRows(page, 'rev1')).toHaveCount(2)
  await expect(w.locator('[data-review-row-check]:focus')).toHaveCount(1)
})

test('at rest each term is a pill with its own ×: it takes that term out of the filter; a press elsewhere goes back to the text', async ({ page }) => {
  await seedWorkspace(page, largeSeed())
  const w = widget(page, 'rev1')
  const field = reviewField(page, 'rev1')
  await pickInReview(page, 'rev1', 'Aisha', 'Ben')
  await expect(field).toHaveValue('@Aisha or @Ben')
  // Not focused: the terms are pills, the joining word between them; the text field is still there under them.
  const pills = w.locator('[data-review-pill]')
  await expect(pills).toHaveCount(2)
  expect(await pills.evaluateAll((els) => els.map((el) => el.getAttribute('data-review-pill')))).toEqual(['@Aisha', '@Ben'])
  await expect(w.getByTestId('review-field-pills')).toHaveText(/^@Aisha\s*or\s*@Ben$/)
  await expect(railRows(page, 'rev1')).toHaveCount(5)
  // Each × is inside its pill, on the field's one line.
  const [pb, xb] = [await pills.first().boundingBox(), await w.getByRole('button', { name: 'Remove @Aisha' }).boundingBox()]
  expect(xb!.x).toBeGreaterThan(pb!.x)
  expect(xb!.x + xb!.width).toBeLessThanOrEqual(pb!.x + pb!.width + 1)
  expect((await field.boundingBox())!.height).toBeLessThanOrEqual(22)
  await shot(page, 'review-field-pills', w.getByTestId('review-field-row'))
  // A pill's ×: that term goes, with its joining word; the queue follows; the focus doesn't move into the field.
  await w.getByRole('button', { name: 'Remove @Aisha' }).click()
  await expect(field).toHaveValue('@Ben')
  await expect(pills).toHaveCount(1)
  await expect(railRows(page, 'rev1')).toHaveCount(2)
  await expect(field).not.toBeFocused()
  // A press elsewhere in the field: the text, as typed text (no pills), the list of names open.
  await field.click()
  await expect(field).toBeFocused()
  await expect(w.getByTestId('review-field-pills')).toHaveCount(0)
  await expect(popup(page)).toBeVisible()
  await field.press('End')
  await field.pressSequentially(' and #legal')
  await field.blur()
  await expect(field).toHaveValue('@Ben and #legal')
  expect(await pills.evaluateAll((els) => els.map((el) => el.getAttribute('data-review-pill')))).toEqual(['@Ben', '#legal'])
  // The last pill's × leaves no filter.
  await w.getByRole('button', { name: 'Remove #legal' }).click()
  await w.getByRole('button', { name: 'Remove @Ben' }).click()
  await expect(field).toHaveValue('')
  await expect(w.getByTestId('review-empty')).toBeVisible()
})

test('faces by size: medium — the card’s essentials; small — the filter and what’s left, a click opens it whole with the field', async ({ page }) => {
  await seedWorkspace(page, {
    ...BASE,
    layouts: [{
      name: 'Faces',
      table: {
        areas: ['med notes', 'small notes'],
        cols: [480, 1000],
        rows: [{ px: 300 }, { px: 80 }],
        cells: [
          { id: 'med', tabs: [{ id: 'rm', kind: 'review' }] },
          { id: 'small', tabs: [{ id: 'rs', kind: 'review' }] },
          { id: 'notes', tabs: [{ id: 'n1', kind: 'notes' }] },
        ],
      },
    }],
  })
  const med = widget(page, 'rm')
  await expect(med).toHaveAttribute('data-review-face', 'medium')
  await pickInReview(page, 'rm', 'Aisha')
  await expect(med.getByTestId('review-card-title')).toHaveValue('Vendor contract renewal')
  await expect(med.getByTestId('review-widget-progress')).toHaveText('4 left · 0 followed up')
  await expect(med.getByTestId('review-facts')).toContainText('Waiting')
  await expect(med.locator('[data-review-row]')).toHaveCount(0)
  await shot(page, 'review-widget-medium', wsCell(page, 'med'))

  const small = widget(page, 'rs')
  await expect(small).toHaveAttribute('data-review-face', 'small')
  await expect(small.getByTestId('review-small-face')).toHaveText('Review · Pick who or what')

  // A click opens the whole widget in the widget popup; its field works there, its list over the popup.
  await small.click()
  const popover = page.getByTestId('widget-popup')
  await expect(popover).toBeVisible()
  const whole = popover.locator('[data-review-widget="rs"]')
  await expect(whole).toHaveAttribute('data-review-face', 'large')
  const field = whole.getByRole('textbox', { name: 'Review filter' })
  await field.click()
  await expect(popup(page)).toBeVisible()
  await field.pressSequentially('ais')
  await field.press('Enter')
  await field.pressSequentially('ben')
  await field.press('Enter')
  await expect(field).toHaveValue('@Aisha or @Ben ')
  await expect(popover).toBeVisible()
  // Wide in the popup: the queue beside the card, no Queue button.
  await expect(whole.getByTestId('review-widget-progress')).toHaveText('5 left · 0 followed up')
  // Leaving the field, then Esc closes the popup.
  await field.blur()
  await page.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)
  await expect(small.getByTestId('review-small-face')).toContainText('Review · @Aisha or @Ben')
  await expect(small.getByTestId('review-small-caption')).toHaveText('5 left · 0 followed up')
})
