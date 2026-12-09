import { expect, test, type Locator, type Page } from '@playwright/test'
import { box } from './fixtures/geometry'
import { taskRowByTitle } from './fixtures/seed'
import { pickInReview, seedWorkspace, wsCell, wsRow, type WorkspaceSeed } from './fixtures/workspace'

/**
 * Board BL · the reviewer, revised — the one task layout in the task
 * editor and the Review widget, in a real browser:
 * plain fact headings (the standard section label, no colour, no icon) in
 * the fact band (task layout B); the Notes box always there, one line while
 * empty; the Status updates heading always there, its log and update line at
 * the bottom of its column, straight above the footer; one left edge in each
 * column; the editor as tall as the task (its taller column), up to the
 * window; the queue's two-line rows; the widget's faces. With `REVIEWER_SHOTS=<folder>` it also saves screenshots
 * (1440 × 900, the dark theme, and a few of the light one).
 */

const SHOTS = process.env.REVIEWER_SHOTS

test.use({ viewport: { width: 1440, height: 900 } })

const LIST = 'l1'
const HEAVY_NOTES = Array.from({ length: 24 }, (_, i) => `Line ${i + 1} of the plan`).join('\n')

const TASKS: NonNullable<WorkspaceSeed['tasks']> = [
  { title: 'Q4 headcount plan', people: ['Aisha'], followupInDays: 29, dueInDays: 10, lastFollowupInDays: 0 },
  { title: 'Onboarding checklist', people: ['Aisha'], followupInDays: 0 },
  {
    // The board's typical task: notes, 4 subtasks, 3 updates, 2 people, 2 tags.
    title: 'Vendor contract renewal',
    people: ['Aisha', 'Ben'],
    tags: ['Project: Atlas', 'legal'],
    status: 'Waiting',
    urgent: true,
    dueInDays: -4,
    followupInDays: 6,
    lastFollowupInDays: -15,
    notes: 'Legal wants the indemnity clause reworded before we sign.\n- Ask Ben for the 2025 terms\n- Check auto-renew notice (60 days?)',
    subtasks: [
      { title: 'Get 2025 terms from Ben', done: true },
      { title: 'Redline indemnity clause', done: true },
      { title: 'Vendor sign-off' },
      { title: 'File signed copy' },
    ],
    statusUpdates: [
      { text: 'Sent redlines to vendor; waiting on their legal.', inDays: -7 },
      { text: 'Ben confirmed budget for another 12 months.', inDays: -15 },
      { text: 'Renewal notice received.', inDays: -29 },
    ],
  },
  { title: 'Hiring scorecard template', people: ['Aisha'], followupInDays: 1, dueInDays: 8 },
  // Light: a little of everything, less than the facts column is tall.
  { title: 'Offsite agenda', people: ['Aisha'], followupInDays: 29, notes: 'Book the room.', subtasks: [{ title: 'Ask for dates' }], statusUpdates: [{ text: 'Venue shortlisted.', inDays: -3 }] },
  { title: 'Support escalation path', people: ['Aisha'], urgent: true, followupInDays: 10, dueInDays: 3 },
  // Heavy: more written than a window holds.
  {
    title: 'Long running migration',
    people: ['Aisha'],
    followupInDays: 14,
    notes: HEAVY_NOTES,
    subtasks: Array.from({ length: 14 }, (_, i) => ({ title: `Step ${i + 1}`, done: i < 3 })),
    statusUpdates: Array.from({ length: 9 }, (_, i) => ({ text: `Update ${9 - i}`, inDays: -(i + 1) })),
  },
  { title: 'Empty task', people: ['Aisha'], followupInDays: 21 },
]

const SEED: WorkspaceSeed = {
  people: [{ name: 'Aisha', color: '#c8743a' }, { name: 'Ben', color: '#6c9bd2' }],
  tags: [{ name: 'Project: Atlas', color: '#7ec4bc' }, { name: 'legal', color: '#d8a35a' }],
  statuses: ['Waiting'],
  tasks: TASKS,
  listDefinitions: [{ name: 'Aisha 1:1', grouping: 'none', sort: 'manual' }],
  layouts: [{
    name: 'Main',
    columns: [{ id: 'c1', rows: [wsRow({ id: 'k1', tabs: [{ id: LIST, kind: 'lens', listDefIdx: 0 }] })] }],
  }],
}

async function settle(el: Locator) {
  await el.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished)))
}

async function shot(page: Page, name: string, target?: Locator) {
  if (!SHOTS) return
  await page.mouse.move(2, 2)
  await (target ?? page).screenshot({ path: `${SHOTS}/${name}.png` })
}

const editor = (page: Page) => page.getByRole('dialog', { name: 'Edit task' })

async function openEditor(page: Page, title: string): Promise<Locator> {
  await taskRowByTitle(page, title).locator(`span[data-task-title="${title}"]`).dblclick()
  await expect(editor(page)).toBeVisible()
  await settle(editor(page))
  return editor(page)
}

/** The layout's facts: each heading's computed look. */
async function headingLooks(scope: Locator) {
  return scope.locator('[data-task-facts] [data-fact]').evaluateAll((facts) => facts.map((fact) => {
    const heading = fact.querySelector('[id]') as HTMLElement
    const cs = getComputedStyle(heading)
    return { text: heading.textContent, size: cs.fontSize, weight: cs.fontWeight, color: cs.color, transform: cs.textTransform, icons: heading.querySelectorAll('svg').length }
  }))
}

test.describe('the task editor (board BL)', () => {
  test('fact headings are the standard section label, in the band; Status updates’ line at the bottom, above the footer; one left edge per column', async ({ page }) => {
    await seedWorkspace(page, SEED)
    const dialog = await openEditor(page, 'Vendor contract renewal')
    expect(await dialog.evaluate((el) => (el as HTMLElement).offsetWidth)).toBe(1040)
    const band = dialog.locator('[data-task-facts]')

    // The headings: the Notes label's look — 11px bold caps, one muted colour, no icon.
    const notesLabel = await dialog.locator('[data-task-notes] > div').first().evaluate((el) => {
      const cs = getComputedStyle(el)
      return { size: cs.fontSize, weight: cs.fontWeight, color: cs.color, transform: cs.textTransform }
    })
    expect(notesLabel).toEqual({ size: '11px', weight: '700', color: notesLabel.color, transform: 'uppercase' })
    const looks = await headingLooks(dialog)
    expect(looks.map((l) => l.text)).toEqual(['Priority', 'Status', 'People', 'Tags', 'Due', 'Planned'])
    for (const look of looks) {
      expect({ size: look.size, weight: look.weight, color: look.color, transform: look.transform }).toEqual(notesLabel)
      expect(look.icons).toBe(0)
    }
    // The band: its own darker ground, a hairline under it.
    const bandLook = await band.evaluate((el) => {
      const cs = getComputedStyle(el)
      return { bg: cs.backgroundColor, border: cs.borderBottomWidth }
    })
    expect(bandLook.bg).not.toBe('rgba(0, 0, 0, 0)')
    expect(bandLook.border).toBe('1px')

    // The writing: Subtasks and Notes; Status updates in its own column, its add line at the bottom.
    const scroll = dialog.locator('[data-task-writing]')
    const updatesCol = dialog.locator('[data-task-updates]')
    await expect(scroll.locator('[data-task-notes]')).toBeVisible()
    await expect(scroll.locator('[data-subtasks]')).toBeVisible()
    await expect(updatesCol.locator('[data-status-updates]')).toBeVisible()
    const [u, b, add, f] = [await box(updatesCol), await box(dialog.locator('[data-task-body]')), await box(dialog.getByRole('textbox', { name: 'New status update' })), await box(dialog.getByRole('button', { name: 'Done' }))]
    expect(Math.abs(u.y + u.height - (b.y + b.height))).toBeLessThan(1)
    // The line ends near the body's end: straight above the footer.
    expect(b.y + b.height - (add.y + add.height)).toBeLessThan(24)
    expect(f.y).toBeGreaterThan(b.y + b.height)

    // One left edge: the labels, the notes box, the checkboxes, the add line's plus, the update dates.
    const left = async (l: Locator) => Math.round((await box(l)).x)
    const edge = await left(dialog.locator('[data-task-notes] > div').first())
    expect(await left(dialog.locator('[data-task-notes-box]'))).toBe(edge)
    expect(await left(dialog.locator('[data-subtasks] > div').first())).toBe(edge)
    for (const check of await dialog.locator('[data-subtasks]').getByRole('checkbox').all()) expect(await left(check)).toBe(edge)
    // The add line's plus sits in the checkboxes' column (15px wide, the 13px glyph centred).
    const plus = await left(dialog.locator('[data-subtasks] svg').last())
    expect(plus).toBeGreaterThanOrEqual(edge)
    expect(plus).toBeLessThanOrEqual(edge + 2)
    // Status updates' column has its own: the heading, the dates, the add line.
    const updatesEdge = await left(dialog.locator('[data-status-updates] > div').first())
    expect(updatesEdge).toBeGreaterThan(edge + 200)
    for (const date of await dialog.locator('[data-status-update] button > span:first-child').all()) expect(await left(date)).toBe(updatesEdge)
    expect(await left(dialog.getByRole('textbox', { name: 'New status update' }))).toBe(updatesEdge)
    await shot(page, 'task-details')

    // A row's grip hangs in the gutter left of that edge, inside the writing (not clipped).
    const item = dialog.locator('[data-subtasks] li').nth(2)
    await item.hover()
    const grip = await box(item.getByRole('button', { name: /^Move / }))
    expect(grip.x + grip.width).toBeLessThanOrEqual(edge)
    expect(grip.x).toBeGreaterThan((await box(scroll)).x)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/task-details-subtask-hover.png` })
    await dialog.locator('[data-status-update]').nth(1).hover()
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/task-details-update-hover.png` })
  })

  test('an empty task: the Notes box is there, one line; the Subtasks and Status updates headings show', async ({ page }) => {
    await seedWorkspace(page, SEED)
    const dialog = await openEditor(page, 'Empty task')
    await expect(dialog.getByRole('button', { name: 'Add notes' })).toHaveCount(0)
    const notesBox = dialog.locator('[data-task-notes-box]')
    await expect(notesBox.locator('.cm-content')).toBeVisible()
    await expect(notesBox.locator('.cm-placeholder')).toHaveText('Add notes…')
    // The toolbar shows only while Notes has the focus.
    await expect(notesBox.getByRole('toolbar', { name: 'Notes formatting' })).toBeHidden()
    // One line of the editor (13px at 1.7), the box under 40px.
    const lineHeight = await notesBox.locator('.cm-line').first().evaluate((el) => el.getBoundingClientRect().height)
    expect((await box(notesBox.locator('.cm-content'))).height).toBeGreaterThanOrEqual(lineHeight - 0.5)
    expect((await box(notesBox)).height).toBeLessThan(40)

    // The headings are drawn, with no count beside them.
    for (const label of ['Notes', 'Subtasks', 'Status updates']) {
      const heading = dialog.locator('[data-task-body]').getByText(label, { exact: true })
      await expect(heading).toBeVisible()
      expect((await box(heading)).height).toBeGreaterThanOrEqual(10)
    }
    await expect(dialog.locator('[data-status-update-count]')).toHaveCount(0)
    await expect(dialog.locator('[data-subtask-count-text]')).toHaveCount(0)
    await expect(dialog.getByPlaceholder('Add subtask')).toBeVisible()
    await expect(dialog.getByRole('textbox', { name: 'New status update' })).toBeVisible()

    // The update line at the bottom of its column; Notes takes no more than its one line; the body is short.
    const [add, body] = [await box(dialog.getByRole('textbox', { name: 'New status update' })), await box(dialog.locator('[data-task-body]'))]
    expect(body.y + body.height - (add.y + add.height)).toBeLessThan(24)
    expect((await box(dialog.locator('[data-task-notes]'))).height).toBeLessThan(64)
    expect(body.height).toBeLessThan(220)

    await shot(page, 'task-details-empty')
  })

  test('the Notes box grows with its text to 300px, then scrolls inside; the editor grows with the writing', async ({ page }) => {
    await seedWorkspace(page, SEED)
    const dialog = await openEditor(page, 'Vendor contract renewal')
    const notesBox = dialog.locator('[data-task-notes-box]')
    const add = dialog.getByRole('textbox', { name: 'New status update' })
    // The box is as tall as its text.
    const [before, addBefore] = [await box(notesBox), await box(add)]
    await notesBox.locator('.cm-content').click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('\nfive\nsix\nseven')
    await expect.poll(async () => (await box(notesBox)).height).toBeGreaterThan(before.height + 40)
    // The card grew with it as far as the window lets it (82vh; then the writing scrolls): Status
    // updates' line moved down with the body's end, still straight above the footer.
    await expect.poll(async () => (await box(add)).y).toBeGreaterThan(addBefore.y)
    const body = await box(dialog.locator('[data-task-body]'))
    const a = await box(add)
    expect(body.y + body.height - (a.y + a.height)).toBeLessThan(24)

    // Past 300px the box stops growing and its text scrolls inside.
    await page.keyboard.type('\n8\n9\n10\n11\n12\n13\n14\n15\n16\n17\n18\n19\n20')
    await expect.poll(async () => Math.round((await box(notesBox)).height)).toBe(300)
    expect(await notesBox.locator('.cm-scroller').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
    await shot(page, 'task-details-typed')
  })
})

test.describe('the Review widget’s queue (board BL)', () => {
  test('the queue’s rows are two lines: mark · box · title, then the follow-up (flag) and the due date (clock) under the title', async ({ page }) => {
    await seedWorkspace(page, {
      ...SEED,
      layouts: [{
        name: 'Large',
        table: {
          areas: ['rv notes'],
          cols: [1160, 280],
          cells: [
            { id: 'rv', tabs: [{ id: 'rev1', kind: 'review' }] },
            { id: 'notes', tabs: [{ id: 'n1', kind: 'notes' }] },
          ],
        },
      }],
    })
    const w = page.locator('[data-review-widget="rev1"]')
    await pickInReview(page, 'rev1', 'Aisha')
    await expect(w).toHaveAttribute('data-review-face', 'large')
    const rowOf = (title: string) => w.locator('[data-review-row]').filter({ hasText: title })
    await w.getByTestId('review-sort').click()
    await page.getByRole('menu', { name: 'Sort the queue' }).getByRole('menuitemradio', { name: /^Next follow-up/ }).click()
    await rowOf('Vendor contract renewal').click()
    await expect(w.getByTestId('review-card-title')).toHaveValue('Vendor contract renewal')

    const row = rowOf('Vendor contract renewal')
    const [title, dates] = [await box(row.locator('[data-review-row-title]')), await box(row.locator('[data-review-row-dates]'))]
    expect(dates.y).toBeGreaterThanOrEqual(title.y + title.height - 1)
    expect(Math.abs(dates.x - title.x)).toBeLessThan(1)
    // The follow-up after a flag, the due date after a clock; a late due date in the deadline colour.
    await expect(row.locator('[data-review-row-dates] svg')).toHaveCount(2)
    const colours = await row.locator('[data-review-row-dates] > span').evaluateAll((els) => els.map((el) => getComputedStyle(el).color))
    expect(colours[0]).not.toBe(colours[1])
    await expect(row.locator('[data-due-past]')).toBeVisible()
    // The whole title: not cut in a 300px rail.
    expect(await row.locator('[data-review-row-title]').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    // A row with one date has just that one; its name still says it.
    const emptyRow = rowOf('Empty task')
    await expect(emptyRow.locator('[data-review-row-dates] svg')).toHaveCount(1)
    await expect(emptyRow).toHaveAccessibleName(/^Empty task, follow-up /)

    // The current row: the accent's tint and a 2px accent edge on its left.
    const look = (l: Locator) => l.evaluate((el) => { const cs = getComputedStyle(el); return { bg: cs.backgroundColor, shadow: cs.boxShadow } })
    const current = await look(row)
    expect(current.bg).not.toBe('rgba(0, 0, 0, 0)')
    expect(current.shadow).toMatch(/2px 0px 0px 0px inset/)
    expect((await look(emptyRow)).shadow).toBe('none')

    // Followed up today (✓): its title is dimmer than a row still to do.
    const done = rowOf('Q4 headcount plan')
    await expect(done).toHaveAttribute('data-mark', 'done')
    const titleColour = (l: Locator) => l.locator('[data-review-row-title]').evaluate((el) => getComputedStyle(el).color)
    expect(await titleColour(done)).not.toBe(await titleColour(emptyRow))

    // The keys still step: → on a row skips, ← goes back.
    await row.focus()
    await page.keyboard.press('ArrowRight')
    await expect(row).toHaveAttribute('data-mark', 'skipped')
    await page.keyboard.press('ArrowLeft')
    await expect(w.getByTestId('review-card-title')).toHaveValue('Vendor contract renewal')
    await shot(page, 'widget-queue')
  })
})
test.describe('the Review widget’s faces (boards BL, BM)', () => {
  const widget = (page: Page, tabId: string) => page.locator(`[data-review-widget="${tabId}"]`)

  test('medium face: the Status updates heading, the latest two entries and the update line', async ({ page }) => {
    await seedWorkspace(page, {
      ...SEED,
      tasks: TASKS.filter((t) => t.title === 'Vendor contract renewal' || t.title === 'Empty task'),
      layouts: [{
        name: 'Faces',
        table: {
          areas: ['med notes'],
          cols: [460, 980],
          // Room for the whole medium face: two entries, the update line and the Next row.
          rows: [{ px: 360 }],
          cells: [
            { id: 'med', tabs: [{ id: 'rm', kind: 'review' }] },
            { id: 'notes', tabs: [{ id: 'n1', kind: 'notes' }] },
          ],
        },
      }],
    })
    const med = widget(page, 'rm')
    await pickInReview(page, 'rm', 'Aisha')
    await expect(med).toHaveAttribute('data-review-face', 'medium')
    await expect(med.getByTestId('review-card-title')).toHaveValue('Vendor contract renewal')
    const dock = med.locator('[data-review-dock]')
    const heading = dock.getByRole('heading', { name: /Status updates/ })
    await expect(heading).toBeVisible()
    await expect(heading.locator('[data-status-update-count]')).toHaveText('3')
    // The latest two of three, oldest first; the newest in the primary colour.
    const entries = dock.locator('[data-status-update]')
    await expect(entries).toHaveCount(2)
    await expect(entries.nth(0)).toContainText('Ben confirmed budget')
    await expect(entries.nth(1)).toContainText('Sent redlines to vendor')
    await expect(entries.nth(1)).toHaveAttribute('data-newest', 'true')
    for (const entry of await entries.all()) await expect(entry).toBeVisible()
    // Heading, entries, update line: top to bottom, the line last, over the footer.
    const line = med.getByLabel('Status update · today')
    const ys = [await box(heading), await box(entries.nth(0)), await box(entries.nth(1)), await box(line)].map((b) => b.y)
    expect([...ys].sort((a, b) => a - b)).toEqual(ys)
    const [d, f] = [await box(dock), await box(med.locator('[data-review-footer]'))]
    expect(Math.abs(d.y + d.height - f.y)).toBeLessThan(1)
    await shot(page, 'widget-medium', wsCell(page, 'med'))
    if (SHOTS) await shot(page, 'widget-medium-page')

    // A task with none: the heading still shows, no count, no entries.
    await med.getByRole('button', { name: /^Skip/ }).click()
    await expect(med.getByTestId('review-card-title')).toHaveValue('Empty task')
    await expect(dock.getByRole('heading', { name: 'Status updates' })).toBeVisible()
    await expect(dock.locator('[data-status-update]')).toHaveCount(0)
    await expect(dock.locator('[data-status-update-count]')).toHaveCount(0)
  })

  for (const { name, cols, queue } of [
    // The columns share the page beside the sidebar's 44px rail: 1160 of 1396 keeps the cell as wide as it was.
    { name: 'a wide cell: the queue 300px', cols: [1160, 236], queue: [300, 300] },
    { name: 'a small cell: the queue gives way (220px at the least)', cols: [940, 500], queue: [220, 260] },
  ]) {
    test(`large face, ${name}; the band over the columns, the update line above the footer, which spans the widget`, async ({ page }) => {
      await seedWorkspace(page, {
        ...SEED,
        layouts: [{
          name: 'Large',
          table: {
            areas: ['rv notes'],
            cols,
            cells: [
              { id: 'rv', tabs: [{ id: 'rev1', kind: 'review' }] },
              { id: 'notes', tabs: [{ id: 'n1', kind: 'notes' }] },
            ],
          },
        }],
      })
      const w = widget(page, 'rev1')
      await pickInReview(page, 'rev1', 'Aisha')
      await expect(w).toHaveAttribute('data-review-face', 'large')
      await w.locator('[data-review-row]').filter({ hasText: 'Vendor contract renewal' }).click()
      await expect(w.getByTestId('review-card-title')).toHaveValue('Vendor contract renewal')
      const [q, band, wr, up, whole] = [
        await box(w.locator('[data-review-rail]')),
        await box(w.locator('[data-task-facts]')),
        await box(w.locator('[data-task-writing]')),
        await box(w.locator('[data-task-updates]')),
        await box(w),
      ]
      expect(q.width).toBeGreaterThanOrEqual(queue[0]! - 0.5)
      expect(q.width).toBeLessThanOrEqual(queue[1]! + 0.5)
      // Queue, then the card: the band over the writing and Status updates, side by side.
      expect(q.x + q.width).toBeLessThanOrEqual(band.x + 0.5)
      expect(wr.y).toBeGreaterThanOrEqual(band.y + band.height - 1)
      expect(wr.x + wr.width).toBeLessThanOrEqual(up.x + 0.5)
      // The card fills its cell: the columns reach the footer, which spans queue and card alike.
      const f = await box(w.locator('[data-review-footer]'))
      expect(Math.abs(up.y + up.height - f.y)).toBeLessThan(1)
      expect(Math.abs(f.x - whole.x)).toBeLessThan(1)
      expect(Math.abs(f.width - whole.width)).toBeLessThan(1)
      const line = await box(w.getByLabel('Status update · today'))
      expect(f.y - (line.y + line.height)).toBeLessThan(28)
      // Notes takes no more than its text: the cell's room to spare stays in the column.
      expect((await box(w.locator('[data-task-notes-box]'))).height).toBeLessThan(300)
      // The queue's rows are the dialog's: two lines.
      const row = w.locator('[data-review-row]').filter({ hasText: 'Vendor contract renewal' })
      const [title, dates] = [await box(row.locator('[data-review-row-title]')), await box(row.locator('[data-review-row-dates]'))]
      expect(dates.y).toBeGreaterThanOrEqual(title.y + title.height - 1)
      await shot(page, cols[0] === 1160 ? 'widget-large' : 'widget-large-small-cell')
    })
  }
})
