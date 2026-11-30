import { expect, test, type Locator, type Page } from '@playwright/test'
import { readStore, writeStores } from './fixtures/db'
import { box } from './fixtures/geometry'
import { seedWorkspace, wsCell, wsRow, wsTab, type WsLayoutSeed } from './fixtures/workspace'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

/** Puts a finger down on `target`'s middle and keeps it there; resolves to the lift. */
async function touchHold(page: Page, target: Locator): Promise<() => Promise<void>> {
  const b = await box(target)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] })
  return async () => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await cdp.detach()
  }
}

const weekly: WsLayoutSeed = {
  name: 'Weekly review',
  columns: [
    { id: 'colA', rows: [wsRow({ id: 'a1', tabs: [{ id: 'todayTab', kind: 'lens', listDefIdx: 0 }] })] },
    {
      id: 'colC',
      rows: [wsRow({ id: 'c1', tabs: [{ id: 'waitTab', kind: 'lens', listDefIdx: 1 }, { id: 'mapTab', kind: 'neglect' }] })],
    },
  ],
}

const daily: WsLayoutSeed = {
  name: 'Daily',
  columns: [{ id: 'colD', rows: [wsRow({ id: 'd1', tabs: [{ id: 'dailyNotes', kind: 'notes' }] })] }],
}

async function seedMobile(page: Page): Promise<void> {
  await seedWorkspace(page, {
    layouts: [weekly, daily],
    people: ['Ben'],
    listDefinitions: [{ name: 'Today' }, { name: 'Waiting on', grouping: 'people' }],
    tasks: [{ title: 'Call plumber', people: ['Ben'] }, { title: 'Pay electricity bill' }],
  })
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1)
}

test.describe('@smoke mobile journeys', () => {
  test('mobile workspace renders touch rows without horizontal overflow @smoke', async ({ page }) => {
    await seedMobile(page)
    await expect(page.locator('[data-ws-mobile]')).toBeVisible()
    await expect(wsCell(page, 'a1').locator('[data-todo-id]')).toHaveCount(2)
    await expect(page.getByRole('button', { name: 'Quick add' })).toBeVisible()
    await assertNoHorizontalOverflow(page)
  })

  test('Quick add, full-screen task edit, 44px touch completion, and reload persistence @smoke', async ({ page }) => {
    await seedMobile(page)

    await page.getByRole('button', { name: 'Quick add' }).tap()
    const quickAdd = page.getByRole('dialog', { name: 'Quick add task' })
    await expect(quickAdd).toBeVisible()
    const input = quickAdd.getByPlaceholder(/New task/)
    await input.fill('Mobile errand')
    await input.press('Enter')
    await expect(wsCell(page, 'a1').locator('[data-todo-id]').filter({ hasText: 'Mobile errand' })).toBeVisible()
    await page.keyboard.press('Escape')

    // A real touch held on the row opens its menu (the row's own long-press: iOS Safari fires no contextmenu).
    const release = await touchHold(page, page.getByRole('button', { name: /Mobile errand/ }).first())
    await expect(page.getByRole('menuitem', { name: 'Open' })).toBeVisible()
    await release()
    await page.getByRole('menuitem', { name: 'Open' }).tap()
    const editor = page.getByRole('dialog', { name: 'Edit task' })
    await expect(editor).toBeVisible()
    const editorBox = await box(editor)
    expect(Math.round(editorBox.width)).toBe(390)
    await editor.getByPlaceholder('Task title').fill('Mobile errand updated')
    await editor.getByPlaceholder('Task title').blur()
    await page.keyboard.press('Escape')
    await expect(editor).toBeHidden()
    // The title's write (started by the blur, not awaited by the close) lands before the reload.
    await expect.poll(async () => (await readStore<{ title: string }>(page, 'todos')).map((t) => t.title))
      .toContain('Mobile errand updated')

    await page.reload()
    const updatedRow = wsCell(page, 'a1').locator('[data-todo-id]').filter({ hasText: 'Mobile errand updated' })
    await expect(updatedRow).toBeVisible()
    const checkbox = updatedRow.getByRole('checkbox', { name: 'Toggle complete' })
    const cbBox = await box(checkbox)
    expect(Math.round(cbBox.width)).toBeGreaterThanOrEqual(44)
    await checkbox.tap()

    await expect.poll(async () => {
      const todos = await readStore<{ title: string; isCompleted: boolean }>(page, 'todos')
      return todos.find((t) => t.title === 'Mobile errand updated')?.isCompleted
    }).toBe(true)
  })

  test('switch cell tabs and bottom-sheet layouts persist across reload @smoke', async ({ page }) => {
    await seedMobile(page)
    await wsCell(page, 'c1').scrollIntoViewIfNeeded()
    await wsTab(page, 'mapTab').tap()
    await expect(wsTab(page, 'mapTab')).toHaveAttribute('aria-selected', 'true')
    await expect(wsCell(page, 'c1').locator('[data-neglect-map="mapTab"]')).toBeVisible()

    await page.getByTestId('layout-picker').tap()
    const sheet = page.getByRole('dialog', { name: 'Layouts' })
    await expect(sheet).toBeVisible()
    await sheet.getByRole('button', { name: 'Daily' }).tap()
    await expect(wsCell(page, 'd1')).toBeVisible()

    await page.reload()
    await expect(page.getByTestId('layout-picker')).toHaveAccessibleName('Layout: Daily')
    await expect(wsCell(page, 'd1')).toBeVisible()
  })

  test('mobile SyncStatusButton opens storage sheet and reaches Settings export/import cleanly @smoke', async ({ page }) => {
    await seedMobile(page)
    const now = Date.now()
    await writeStores(page, {
      add: {
        todos: [{
          uid: crypto.randomUUID(),
          title: 'Expired done',
          isCompleted: true,
          sortOrder: 99,
          createdAt: new Date(now - 100 * 86_400_000),
          modifiedAt: new Date(now),
          completedAt: new Date(now - 60 * 86_400_000),
        }],
      },
      put: { settings: [{ key: 'completedRetentionDays', value: '30' }] },
    })
    await page.reload()

    const statusBtn = page.getByTestId('sync-status-button')
    await expect(statusBtn).toBeVisible()
    await statusBtn.tap()

    const sheet = page.getByTestId('sync-status-sheet')
    await expect(sheet).toBeVisible()
    await sheet.getByRole('button', { name: 'Backup & storage settings' }).tap()

    await expect(page.getByRole('heading', { name: 'Database' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Export JSON' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Import JSON' })).toBeVisible()
    await assertNoHorizontalOverflow(page)
  })

  test('Cell options Edit list half-sheet opens and closes on touch without horizontal overflow @smoke', async ({ page }) => {
    await seedMobile(page)
    await wsCell(page, 'a1').getByRole('button', { name: 'Cell options' }).tap()
    await page.getByRole('menu', { name: 'Cell options' }).getByRole('menuitem', { name: 'Edit list…' }).click()

    const halfSheet = page.getByRole('dialog', { name: 'Edit list Today' })
    await expect(halfSheet).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await halfSheet.getByRole('button', { name: 'Close Edit list' }).tap()
    await expect(halfSheet).toHaveCount(0)
  })
})
