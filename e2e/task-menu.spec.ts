import { expect, test, type Page } from '@playwright/test'
import { taskRowByTitle } from './fixtures/seed'
import { seedTaskList, seedWorkspace, TASK_LIST_TAB, wsListWidget, wsRow } from './fixtures/workspace'

/**
 * The task menu, the tooltip and the list bulk bar's ⋯ More in a real
 * browser: focus handoff (open → first item, Esc → back to the cell it was
 * opened from), arrow-key
 * navigation into and out of the Follow-up submenu, submenu placement beside
 * its item (flipped left near the right edge), the 400 ms tooltip delay, and
 * the bulk bar's width. JSDOM is not authoritative for any of these.
 */

const focusedLabel = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('data-menu-label') ?? document.activeElement?.getAttribute('aria-label') ?? null)

test.describe('task menu', () => {
  test.beforeEach(async ({ page }) => {
    await seedTaskList(page, { tasks: [{ title: 'alpha', followupInDays: 3 }, { title: 'beta', urgent: true }] })
  })

  test('rows have no ⋯; Shift+F10 on a focused cell opens the menu by it; arrows move, Esc returns focus to the cell', async ({ page }) => {
    const row = taskRowByTitle(page, 'alpha')
    await row.hover()
    await expect(row.getByRole('button', { name: 'Task actions' })).toHaveCount(0)
    const cell = row.locator('[data-row-cell="due"]')
    await cell.focus()
    await page.keyboard.press('Shift+F10')
    const menu = page.getByRole('menu', { name: 'Task actions' })
    await expect(menu).toBeVisible()
    // Anchored under the focused cell (or flipped above it), overlapping it horizontally.
    const cb = (await cell.boundingBox())!
    const pb = (await menu.boundingBox())!
    expect(pb.y >= cb.y + cb.height - 1 || pb.y + pb.height <= cb.y + 1).toBe(true)
    expect(pb.x + pb.width).toBeGreaterThan(cb.x - 1)
    expect(pb.x).toBeLessThan(cb.x + cb.width + 1)

    expect(await focusedLabel(page)).toBe('Open')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    expect(await focusedLabel(page)).toBe('Copy')
    await page.keyboard.press('ArrowDown')
    expect(await focusedLabel(page)).toBe('Plan for day')
    await page.keyboard.press('ArrowDown')
    expect(await focusedLabel(page)).toBe('Set due date…')
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowUp')
    expect(await focusedLabel(page)).toBe('Delete')
    // Type-ahead.
    await page.keyboard.press('a')
    expect(await focusedLabel(page)).toBe('Assign people…')
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(cell).toBeFocused()
  })

  test('Follow-up ›: → opens the submenu beside the item with focus inside; ← closes it; an interval sets the date', async ({ page }) => {
    // Right-click near the row's left end, so there is room on the right.
    await taskRowByTitle(page, 'alpha').locator('span[data-task-title="alpha"]').click({ button: 'right' })
    const item = page.getByRole('menuitem', { name: /^Follow-up/ })
    await item.focus()
    await page.keyboard.press('ArrowRight')
    const sub = page.getByRole('menu', { name: 'Follow-up' })
    await expect(sub).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /^1 day/ })).toBeFocused()
    const ib = (await item.boundingBox())!
    const sb = (await sub.boundingBox())!
    // Beside the parent menu, its first item level with the parent item.
    expect(sb.x).toBeGreaterThanOrEqual(ib.x + ib.width)
    expect(Math.abs(sb.y + 4 - ib.y)).toBeLessThanOrEqual(2)

    await page.keyboard.press('ArrowLeft')
    await expect(sub).toHaveCount(0)
    await expect(item).toBeFocused()
    // Esc with the submenu open closes only the submenu.
    await item.click()
    await expect(sub).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sub).toHaveCount(0)
    await expect(page.getByRole('menu', { name: 'Task actions' })).toBeVisible()

    await item.click()
    await page.getByRole('menuitem', { name: /^1 week/ }).click()
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(taskRowByTitle(page, 'alpha').locator('[data-row-cell="followup"]')).toHaveAttribute('data-followup', 'upcoming')
  })

  test('the submenu flips to the left of the menu near the right edge', async ({ page }) => {
    const vp = page.viewportSize()!
    // Right-click the row near the right edge of the viewport.
    const row = taskRowByTitle(page, 'alpha')
    const rb = (await row.boundingBox())!
    await page.mouse.click(Math.min(rb.x + rb.width - 10, vp.width - 10), rb.y + rb.height / 2, { button: 'right' })
    const menu = page.getByRole('menu', { name: 'Task actions' })
    await expect(menu).toBeVisible()
    await page.getByRole('menuitem', { name: /^Follow-up/ }).hover()
    const sub = page.getByRole('menu', { name: 'Follow-up' })
    await expect(sub).toBeVisible()
    const mb = (await menu.boundingBox())!
    const sb = (await sub.boundingBox())!
    expect(sb.x + sb.width).toBeLessThanOrEqual(vp.width)
    // No room on the right of the menu, so the submenu sits on its left.
    expect(mb.x + mb.width + sb.width).toBeGreaterThan(vp.width - 8)
    expect(sb.x + sb.width).toBeLessThanOrEqual(mb.x + 1)
  })

  test('markers are checkbox items; Urgent is checked for a flagged task', async ({ page }) => {
    await taskRowByTitle(page, 'beta').locator('span[data-task-title="beta"]').click({ button: 'right' })
    await expect(page.getByRole('menuitemcheckbox', { name: 'Urgent' })).toHaveAttribute('aria-checked', 'true')
    await page.getByRole('menuitemcheckbox', { name: 'Important' }).click()
    await expect(taskRowByTitle(page, 'beta').getByRole('button', { name: 'Priority: Urgent, Important' })).toBeVisible()
  })

  test('tooltip: the follow-up cell tooltip opens after 400 ms, not before', async ({ page }) => {
    const pill = taskRowByTitle(page, 'alpha').locator('[data-row-cell="followup"]')
    // Timed in the page from the pointer entering the pill (the event that
    // starts the delay) — not from a later evaluate, whose start lags the
    // hover by however long the round trip takes.
    await pill.evaluate((el) => {
      const w = window as Window & { tooltipShownAfter?: number }
      el.addEventListener('pointerenter', () => {
        const enteredAt = performance.now()
        const tick = () => {
          if (document.querySelector('[role="tooltip"]')) w.tooltipShownAfter = performance.now() - enteredAt
          else requestAnimationFrame(tick)
        }
        tick()
      }, { once: true })
    })
    await pill.hover()
    const shownAfter = await (await page.waitForFunction(
      () => (window as Window & { tooltipShownAfter?: number }).tooltipShownAfter,
    )).jsonValue()
    expect(shownAfter).toBeGreaterThanOrEqual(395)
    const tip = page.getByRole('tooltip')
    await expect(tip).toContainText('Next follow-up')
    await expect(tip).toContainText('Never followed up')
    await expect(pill).toHaveAttribute('aria-describedby', (await tip.getAttribute('id'))!)
    await page.mouse.move(0, 0)
    await expect(tip).toHaveCount(0)
  })
})

test('list bulk bar fits 320px; ⋯ More holds Mark followed up and the markers (mixed)', async ({ page }) => {
  await seedWorkspace(page, {
    listDefinitions: [{ name: 'Tasks' }],
    tasks: [{ title: 'one', important: true }, { title: 'two' }],
    layouts: [{ name: 'Main', columns: [{ id: 'col', rows: [wsRow({ id: 'cell', tabs: [{ id: TASK_LIST_TAB, kind: 'lens', listDefIdx: 0 }] })] }] }],
  })
  await wsListWidget(page, TASK_LIST_TAB).waitFor({ state: 'visible' })
  await taskRowByTitle(page, 'one').locator('span[data-task-title="one"]').click()
  await taskRowByTitle(page, 'two').locator('span[data-task-title="two"]').click({ modifiers: ['Shift'] })
  const bar = page.getByTestId('list-bulk-bar')
  await expect(bar).toBeVisible()
  expect((await bar.boundingBox())!.width).toBeLessThanOrEqual(320)

  const more = bar.getByRole('button', { name: 'More' })
  await more.click()
  const menu = page.getByRole('menu', { name: 'More actions' })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /^Mark followed up/ })).toBeFocused()
  const focus = menu.getByRole('menuitemcheckbox', { name: /Important/ })
  await expect(focus).toHaveAttribute('aria-checked', 'mixed')
  await expect(focus).toContainText('1 of 2')
  await focus.click()
  await expect(menu).toHaveCount(0)
  await more.click()
  await expect(page.getByRole('menuitemcheckbox', { name: /Important/ })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
})
