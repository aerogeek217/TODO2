import { expect, test, type Locator, type Page } from '@playwright/test'
import { seedWorkspace, withSpareLayouts, wsListWidget, type WorkspaceSeed, wsRow } from './fixtures/workspace'
import { rowTitles } from './fixtures/seed'
import {
  clearAllFilters, completedChip, filterField, filterPills, filterMenu, filterMenuButton, filterMenuRow, openFilterMenu, openFilterPicker,
  setShowCompleted,
} from './fixtures/filters'

/**
 * The screen filter's tasks. Desktop: the top bar's Show N tasks (while a
 * filter is on) and the palette drop the filtered-tasks panel from the
 * filter tray, joined to it; the tray stays the filter's editor (the field,
 * the Filter menu and the chips: their pickers open above the panel and take
 * the first Esc; a change re-resolves the rows and the workspace behind
 * follows). Opening it changes nothing in the bar's layout. A scrim dims and
 * blurs the workspace and a press on it closes the panel. On a phone the
 * Filters sheet ends with the button and the task dialog's Filters edit the
 * filter.
 */

const SEED: WorkspaceSeed = {
  people: ['Ann', 'Bob'],
  tags: ['q4'],
  statuses: ['Waiting'],
  listDefinitions: [{ name: 'Team' }],
  tasks: [
    { title: 'Ann plan', people: ['Ann'], tags: ['q4'] },
    { title: 'Ann call', people: ['Ann'] },
    { title: 'Bob task', people: ['Bob'], tags: ['q4'] },
    { title: 'Nobody task' },
  ],
  layouts: [{ name: 'Main', columns: [{ id: 'c1', rows: [wsRow({ id: 'k1', tabs: [{ id: 't1', kind: 'lens', listDefIdx: 0 }] })] }] }],
}

const ALL = ['Ann plan', 'Ann call', 'Bob task', 'Nobody task']
const workspaceTitles = (page: Page) => rowTitles(wsListWidget(page, 't1'))
const panel = (page: Page) => page.locator('[data-filter-panel]')
const panelTitles = (page: Page) => rowTitles(panel(page))
const dialog = (page: Page) => page.locator('[data-task-dialog]')
const header = (page: Page) => page.locator('header')
const tray = (page: Page) => header(page).getByRole('group', { name: 'Screen filters — apply to every widget' })
const showTasks = (page: Page) => tray(page).getByRole('button', { name: /^\d+ of \d+ (open )?tasks shown(, .+)?\. Show them$/ })

/** Whether the element on top at `locator`'s centre is inside it (nothing covers it). */
async function onTop(locator: Locator): Promise<boolean> {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return hit != null && el.contains(hit)
  })
}

/** The top bar on one line: its height, its overflow and how many of its controls lie outside it. */
const fit = (page: Page) => header(page).evaluate((bar) => {
  const box = bar.getBoundingClientRect()
  const parts = [...bar.querySelectorAll('button, input')].filter((el) => !el.closest('[data-top-bar-pill]')).map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0)
  return {
    height: box.height,
    overflow: bar.scrollWidth - bar.clientWidth,
    outside: parts.filter((r) => r.right > box.right + 0.5 || r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5).length,
  }
})
const ONE_LINE = { height: 40, overflow: 0, outside: 0 }

/** The panel's top and left edges against the tray's bottom and left, and its room to the window's right, px. */
const joint = (page: Page) => page.evaluate(() => {
  const t = document.querySelector('header [data-filter-row]')!.getBoundingClientRect()
  const p = document.querySelector('[data-filter-panel]')!.getBoundingClientRect()
  return { top: Math.round(p.top - t.bottom), left: Math.round(p.left - t.left), right: Math.round(window.innerWidth - p.right) }
})

/** Ticks `option` in a filter's picker, opened from the Filter menu; closes the picker and the menu. */
async function pickFilter(page: Page, field: 'People' | 'Tags', option: string) {
  await openFilterPicker(page, field)
  await page.getByRole('option', { name: option }).click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(filterMenu(page)).toHaveCount(0)
}

/** The People filter on Ann. */
async function filterToAnn(page: Page) {
  await pickFilter(page, 'People', 'Ann')
  await expect.poll(() => workspaceTitles(page)).toEqual(['Ann plan', 'Ann call'])
}

/** What the bar shows and where: its fold, the tray's edges, the right zone's left edge, how many layout tabs. */
const bar = (page: Page) => header(page).evaluate((el) => {
  const t = el.querySelector('[data-filter-row]')!.getBoundingClientRect()
  const spring = el.querySelector('[data-fold-part="spring"]')!.getBoundingClientRect()
  return {
    fold: el.dataset.fold,
    trayLeft: Math.round(t.left),
    trayRight: Math.round(t.right),
    springLeft: Math.round(spring.left),
    tabs: el.querySelectorAll('[data-testid="layout-tab"]').length,
  }
})

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('Show N tasks drops the panel joined to the tray; nothing in the bar moves', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 800 })
    await seedWorkspace(page, withSpareLayouts(SEED, 1))
    await expect.poll(() => workspaceTitles(page)).toEqual(ALL)
    await expect(showTasks(page)).toHaveCount(0)
    await filterToAnn(page)
    await expect(filterPills(page)).toHaveText([/@Ann/])
    await expect.poll(() => fit(page)).toEqual(ONE_LINE)
    const closed = await bar(page)
    expect(closed).toMatchObject({ fold: 'none', tabs: 2 })

    const show = tray(page).getByRole('button', { name: '2 of 4 open tasks shown. Show them' })
    await show.hover()
    await expect(page.getByRole('tooltip')).toContainText('2 of 4 open tasks shown')
    await show.click()
    await expect(panel(page)).toBeVisible()
    await expect(show).toHaveAttribute('aria-expanded', 'true')
    await expect(panel(page)).toBeFocused()
    await expect(panel(page).getByRole('heading')).toHaveText('Filtered tasks')
    await expect(panel(page).getByTestId('task-dialog-count')).toHaveText('2')
    await expect.poll(() => panelTitles(page)).toEqual(['Ann plan', 'Ann call'])
    // Open: the bar exactly as it was — the tabs, the tray where it was, its pill.
    expect(await bar(page)).toEqual(closed)
    await expect(filterPills(page)).toHaveText([/@Ann/])
    await expect.poll(() => fit(page)).toEqual(ONE_LINE)
    // Joined: its top on the tray's bottom border, its left on the tray's left.
    await expect.poll(() => joint(page)).toMatchObject({ top: -1, left: 0 })
    expect((await joint(page)).right).toBeGreaterThanOrEqual(16)
    // No task dialog: the panel is the list.
    await expect(dialog(page)).toHaveCount(0)

    await show.click()
    await expect(panel(page)).toHaveCount(0)
    expect(await bar(page)).toEqual(closed)
  })

  test('in a narrow bar the panel changes nothing in the bar; the Filter menu over it edits the filter — every time', async ({ page }) => {
    await page.setViewportSize({ width: 724, height: 800 })
    await seedWorkspace(page, withSpareLayouts(SEED, 1))
    await filterToAnn(page)
    // Closed: the field narrowed, its pill in it; the Filter button counts it.
    await expect(filterPills(page)).toHaveText([/@Ann/])
    await expect(filterMenuButton(page)).toHaveAccessibleName('Filter, 1 active')
    await expect.poll(() => fit(page)).toEqual(ONE_LINE)
    const closed = await bar(page)

    const show = tray(page).getByRole('button', { name: /^\d of 4 open tasks shown\. Show them$/ })
    for (const close of ['scrim', 'toggle', 'escape'] as const) {
      await show.click()
      await expect(panel(page)).toBeVisible()
      expect(await bar(page)).toEqual(closed)
      // Hung from the tray (slid left as far as its least width needs in a window this narrow).
      await expect.poll(async () => (await joint(page)).top).toBe(-1)
      await expect.poll(() => fit(page)).toEqual(ONE_LINE)
      // The menu's People row shows the value and opens its picker above the panel.
      const row = (await openFilterMenu(page)).getByRole('button', { name: /^People filter: / })
      expect(await onTop(row)).toBe(true)
      await page.keyboard.press('Escape')
      await expect(filterMenu(page)).toHaveCount(0)
      await expect(panel(page)).toBeVisible()

      if (close === 'scrim') await page.mouse.click(640, 700)
      else if (close === 'toggle') await show.click()
      else await page.keyboard.press('Escape')
      await expect(panel(page)).toHaveCount(0)
      expect(await bar(page)).toEqual(closed)
      await expect.poll(() => fit(page)).toEqual(ONE_LINE)
    }
  })

  test('a filter changed over the panel: on close the bar shows as it would for the new filter', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 })
    await seedWorkspace(page, withSpareLayouts(SEED, 1))
    await filterToAnn(page)

    await tray(page).getByRole('button', { name: '2 of 4 open tasks shown. Show them' }).click()
    await pickFilter(page, 'People', 'Bob')
    await pickFilter(page, 'Tags', 'q4')
    await expect.poll(() => panelTitles(page)).toEqual(['Ann plan', 'Bob task'])
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    const after = await bar(page)

    // The same filter set without the panel, from a fresh load.
    await page.reload()
    await expect.poll(() => workspaceTitles(page)).toEqual(ALL)
    await pickFilter(page, 'People', 'Ann')
    await pickFilter(page, 'People', 'Bob')
    await pickFilter(page, 'Tags', 'q4')
    await expect.poll(() => workspaceTitles(page)).toEqual(['Ann plan', 'Bob task'])
    await expect.poll(() => bar(page)).toEqual(after)

    // Cleared over the panel: on close the bar is back at rest.
    await tray(page).getByRole('button', { name: '2 of 4 open tasks shown. Show them' }).click()
    await expect(panel(page)).toBeVisible()
    await clearAllFilters(page)
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await expect(filterPills(page)).toHaveCount(0)
    await expect(filterMenuButton(page)).toHaveAccessibleName('Filter')
    await expect.poll(() => fit(page)).toEqual(ONE_LINE)
  })

  test('a filter set and cleared without the panel: the bar comes back as it was', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 })
    await seedWorkspace(page, withSpareLayouts(SEED, 1))
    const none = await bar(page)
    await filterToAnn(page)
    await expect(filterPills(page)).toHaveText([/@Ann/])
    await clearAllFilters(page)
    await expect(filterPills(page)).toHaveCount(0)
    await expect.poll(() => bar(page)).toEqual(none)
  })

  test('a picker from the Filter menu opens above the panel and edits its rows and the workspace; Esc closes the picker, the menu, then the panel', async ({ page }) => {
    await seedWorkspace(page, SEED)
    await filterToAnn(page)
    await tray(page).getByRole('button', { name: '2 of 4 open tasks shown. Show them' }).click()
    await expect.poll(() => panelTitles(page)).toEqual(['Ann plan', 'Ann call'])

    await openFilterPicker(page, 'Tags')
    const q4 = page.getByRole('option', { name: 'q4' })
    await expect(q4).toBeVisible()
    expect(await onTop(q4)).toBe(true)
    await q4.click()
    await expect.poll(() => panelTitles(page)).toEqual(['Ann plan'])
    await expect(panel(page).getByTestId('task-dialog-count')).toHaveText('1')
    await expect.poll(() => workspaceTitles(page)).toEqual(['Ann plan'])

    // Esc: the picker first (the focus back on its row), then the menu (back on the Filter button), then the panel.
    await page.keyboard.press('Escape')
    await expect(q4).toBeHidden()
    await expect(panel(page)).toBeVisible()
    await expect(filterMenuRow(page, 'Tags')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(filterMenu(page)).toHaveCount(0)
    await expect(panel(page)).toBeVisible()
    await expect(filterMenuButton(page)).toBeFocused()
    // Its pill is in the field now, beside Ann's.
    await expect(filterPills(page)).toHaveText([/#q4/, /@Ann/])
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await expect(tray(page).getByRole('button', { name: '1 of 4 open tasks shown. Show them' })).toBeFocused()
  })

  test('the Dates and Priority pickers open above the panel and take the first Esc too', async ({ page }) => {
    await seedWorkspace(page, SEED)
    await setShowCompleted(page, true)
    await tray(page).getByRole('button', { name: '4 of 4 tasks shown. Show them' }).click()
    await expect(panel(page)).toBeVisible()
    for (const field of ['Dates', 'Priority'] as const) {
      await openFilterMenu(page)
      const row = filterMenuRow(page, field)
      await row.click()
      await expect(row).toHaveAttribute('aria-expanded', 'true')
      const picker = field === 'Dates'
        ? page.getByRole('dialog', { name: 'Date filters' })
        : page.getByRole('group', { name: 'Priority', exact: true })
      await expect(picker).toBeVisible()
      expect(await onTop(picker)).toBe(true)
      // The focus in it: Esc is its own from then on.
      await expect.poll(() => picker.evaluate((el) => el.contains(document.activeElement))).toBe(true)
      await page.keyboard.press('Escape')
      await expect(row).toHaveAttribute('aria-expanded', 'false')
      await expect(panel(page)).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(filterMenu(page)).toHaveCount(0)
      await expect(panel(page)).toBeVisible()
    }
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
  })

  test('the tray and the panel are one Tab cycle: the funnel, the field, the Filter button, the counter, then the panel', async ({ page }) => {
    await seedWorkspace(page, SEED)
    await filterToAnn(page)
    await setShowCompleted(page, true)
    const show = tray(page).getByRole('button', { name: /^\d of 4 tasks shown\. Show them$/ })
    await show.click()
    await expect(panel(page)).toBeFocused()
    await filterField(page).focus()
    const order: string[] = []
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab')
      order.push(await page.evaluate(() => {
        const el = document.activeElement as HTMLElement
        if (el.closest('[data-filter-panel]')) return 'panel'
        return el.getAttribute('aria-label') ?? el.textContent ?? ''
      }))
    }
    expect(order.slice(0, 2)).toEqual(['Filter, 2 active', expect.stringMatching(/^\d of 4 tasks shown\. Show them$/)])
    expect(order[2]).toBe('panel')
    // Shift+Tab from the field goes back to the funnel (the pills' × are no tab stops).
    await filterField(page).focus()
    await page.keyboard.press('Shift+Tab')
    await expect(tray(page).getByRole('button', { name: 'Clear the filter' })).toBeFocused()
    await show.focus()
    await page.keyboard.press('Tab')
    // Shift+Tab from the panel's first control goes back to the counter.
    await page.keyboard.press('Shift+Tab')
    await expect(show).toBeFocused()
  })

  test('a row opens the editor above the panel; Esc closes the editor, then the panel', async ({ page }) => {
    await seedWorkspace(page, SEED)
    await filterToAnn(page)
    await tray(page).getByRole('button', { name: '2 of 4 open tasks shown. Show them' }).click()
    await panel(page).locator('[data-todo-id]').filter({ hasText: 'Ann call' }).locator('[data-title-text]').click()
    const editor = page.getByRole('dialog', { name: 'Edit task' })
    await expect(editor).toBeVisible()
    expect(await onTop(editor.getByRole('button', { name: 'Done' }))).toBe(true)
    await page.keyboard.press('Escape')
    await expect(editor).toHaveCount(0)
    await expect(panel(page)).toBeVisible()
    await expect(panel(page)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
  })

  test('the scrim dims and blurs the workspace below the top bar; a press on it, or on the bar outside the tray, closes the panel', async ({ page }) => {
    await seedWorkspace(page, SEED)
    await filterToAnn(page)
    await tray(page).getByRole('button', { name: '2 of 4 open tasks shown. Show them' }).click()
    const scrim = page.locator('[data-filter-panel-scrim]')
    await expect(scrim).toBeVisible()
    // It covers the workspace, not the top bar, and blurs it as a modal's backdrop does.
    expect(await scrim.evaluate((el) => el.getBoundingClientRect().top)).toBe(40)
    expect(await scrim.evaluate((el) => getComputedStyle(el).backdropFilter)).toMatch(/^blur\(\d+(\.\d+)?px\)$/)
    expect(await onTop(filterMenuButton(page))).toBe(true)
    expect(await onTop(wsListWidget(page, 't1'))).toBe(false)
    await page.mouse.click(640, 700)
    await expect(panel(page)).toHaveCount(0)
    await expect.poll(() => workspaceTitles(page)).toEqual(['Ann plan', 'Ann call'])

    // History: closes the panel, then opens History.
    await tray(page).getByRole('button', { name: '2 of 4 open tasks shown. Show them' }).click()
    await expect(panel(page)).toBeVisible()
    await header(page).getByRole('button', { name: 'History' }).click()
    await expect(panel(page)).toHaveCount(0)
    await expect(page.getByRole('dialog', { name: 'History' })).toBeVisible()
  })

  test('Clear all keeps it open on every open task; rows stay fixed between filter changes; the field narrows them with no dropdown', async ({ page }) => {
    await seedWorkspace(page, SEED)
    const search = filterField(page)
    await search.fill('ann')
    await tray(page).getByRole('button', { name: '2 of 4 open tasks shown. Show them' }).click()
    await expect.poll(() => panelTitles(page)).toEqual(['Ann plan', 'Ann call'])

    // Completed here: the row stays, struck through.
    const call = panel(page).locator('[data-todo-id]').filter({ hasText: 'Ann call' })
    await call.getByRole('checkbox', { name: 'Mark complete' }).click()
    await expect(call.getByRole('checkbox', { name: 'Mark incomplete' })).toBeChecked()
    await expect.poll(() => panelTitles(page)).toEqual(['Ann plan', 'Ann call'])
    await expect.poll(() => workspaceTitles(page)).toEqual(['Ann plan'])

    // Typing in the tray's field narrows the rows; no results dropdown over the panel.
    await search.fill('ann pl')
    await expect.poll(() => panelTitles(page)).toEqual(['Ann plan'])
    await expect(page.locator('#search-results')).toHaveCount(0)

    await clearAllFilters(page)
    await expect(panel(page)).toBeVisible()
    await expect.poll(() => panelTitles(page)).toEqual(['Ann plan', 'Bob task', 'Nobody task'])
    await expect(search).toHaveValue('')
    await expect(panel(page)).toContainText('Every open task: no screen filter is on.')
    await expect.poll(() => workspaceTitles(page)).toEqual(['Ann plan', 'Bob task', 'Nobody task'])
    // The toggle stays while it is open; closed with no filter, it goes.
    await expect(tray(page).getByRole('button', { name: '3 of 3 open tasks shown. Show them' })).toHaveAttribute('aria-expanded', 'true')
    await panel(page).getByRole('button', { name: /^Close\s*Esc$/ }).click()
    await expect(panel(page)).toHaveCount(0)
    await expect(showTasks(page)).toHaveCount(0)
  })

  test('the palette’s Show Tasks Matching the Filter opens it (with no filter, every open task)', async ({ page }) => {
    await seedWorkspace(page, SEED)
    await page.keyboard.press('ControlOrMeta+k')
    await page.getByRole('combobox').fill('matching the filter')
    const option = page.getByRole('option', { name: /Show Tasks Matching the Filter/ })
    await expect(option).toContainText('4 tasks')
    await option.click()
    await expect(panel(page)).toBeVisible()
    await expect(panel(page)).toBeFocused()
    await expect.poll(() => panelTitles(page)).toEqual(ALL)
    await expect(tray(page).getByRole('button', { name: '4 of 4 open tasks shown. Show them' })).toHaveAttribute('aria-expanded', 'true')
  })

  test('in the narrowest bar the panel still fits, the bar as it was', async ({ page }) => {
    await page.setViewportSize({ width: 740, height: 800 })
    await seedWorkspace(page, withSpareLayouts(SEED))
    await filterToAnn(page)
    const closed = await bar(page)
    await tray(page).getByRole('button', { name: '2 of 4 open tasks shown. Show them' }).click()
    await expect(panel(page)).toBeVisible()
    await expect(filterMenuButton(page)).toHaveAccessibleName('Filter, 1 active')
    expect(await bar(page)).toEqual(closed)
    await expect.poll(() => fit(page)).toEqual(ONE_LINE)
    const j = await joint(page)
    expect(j.top).toBe(-1)
    expect(j.right).toBeGreaterThanOrEqual(16)
    expect(await panel(page).evaluate((el) => el.getBoundingClientRect().left)).toBeGreaterThanOrEqual(16)
  })

  test('without a filter Show N tasks isn’t there and the room comes back', async ({ page }) => {
    await seedWorkspace(page, SEED)
    await setShowCompleted(page, true)
    await expect(tray(page).getByRole('button', { name: '4 of 4 tasks shown. Show them' })).toBeVisible()
    await expect.poll(() => fit(page)).toEqual(ONE_LINE)
    await clearAllFilters(page)
    await expect(showTasks(page)).toHaveCount(0)
    await expect(completedChip(page)).toHaveCount(0)
    await expect(filterMenuButton(page)).toHaveAccessibleName('Filter')
    await expect.poll(() => fit(page)).toEqual(ONE_LINE)
  })
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('the Filters sheet ends with Show N tasks; the dialog’s Filters edit the screen filter', async ({ page }) => {
    await seedWorkspace(page, SEED)
    const rows = page.locator('[data-ws-area] [data-todo-id]')
    await expect(rows).toHaveCount(4)
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Filters', exact: true }).click()
    await expect(page.getByRole('button', { name: /^Show \d+ tasks?$/ })).toHaveCount(0)
    const sheet = page.getByRole('dialog', { name: 'Filters' })
    await sheet.getByPlaceholder('Filter…').fill('ann')
    await page.getByRole('button', { name: 'Show 2 tasks' }).click()
    await expect(sheet).toHaveCount(0)
    await expect(dialog(page)).toBeVisible()
    // Phone rows: their text (no title attribute on a phone row).
    const dialogRows = dialog(page).locator('[data-todo-id]')
    await expect(dialogRows).toHaveCount(2)
    await expect(dialogRows.nth(0)).toContainText('Ann plan')
    await expect(dialogRows.nth(1)).toContainText('Ann call')

    const filters = dialog(page).getByRole('button', { name: 'Filters', exact: true })
    await expect(filters).toHaveAttribute('aria-expanded', 'false')
    await filters.click()
    await dialog(page).getByText('Show / hide', { exact: true }).click()
    await dialog(page).getByRole('switch', { name: 'Show completed' }).click()
    await expect(dialog(page).getByRole('button', { name: 'Filters, 1 active' })).toBeVisible()
    await dialog(page).getByRole('textbox', { name: 'Filter tasks' }).fill('')
    await expect(dialogRows).toHaveCount(4)
    await expect(rows).toHaveCount(4)
  })
})
