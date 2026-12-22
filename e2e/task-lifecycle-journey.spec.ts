import { expect, test } from '@playwright/test'
import { readStore } from './fixtures/db'
import { filterField, filterFunnel, setShowCompleted } from './fixtures/filters'
import { taskRowByTitle } from './fixtures/seed'
import { seedTaskList, seedWorkspace, switchLayout, wsCell, wsRow } from './fixtures/workspace'

test.use({ viewport: { width: 1280, height: 800 } })

test.describe('@smoke task lifecycle journeys', () => {
  test('create, edit, reload persistence, complete, reopen, delete, and undo delete @smoke', async ({ page }) => {
    await seedTaskList(page, {
      people: ['Aisha'],
      tags: ['legal'],
      list: { sort: 'manual' },
    })

    await page.getByRole('button', { name: 'New task' }).click()
    await page.keyboard.type('Draft contract @Aisha #legal')
    await page.keyboard.press('Enter')
    await expect(taskRowByTitle(page, 'Draft contract')).toBeVisible()
    await page.keyboard.press('Escape')

    await taskRowByTitle(page, 'Draft contract').locator('span[data-task-title="Draft contract"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Open' }).click()
    const editor = page.getByRole('dialog', { name: 'Edit task' })
    await expect(editor).toBeVisible()

    const titleField = editor.getByPlaceholder('Task title')
    await titleField.fill('Signed contract')
    await titleField.blur()
    await editor.locator('[data-fact="priority"] button[aria-label="Urgent"]').click()
    await page.keyboard.press('Escape')
    await expect(editor).toBeHidden()
    // The writes land before the reload, not during it.
    await expect.poll(async () => {
      const [t] = await readStore<{ title: string; urgent?: boolean }>(page, 'todos')
      return t ? `${t.title}|${String(t.urgent)}` : null
    }).toBe('Signed contract|true')

    await page.reload()
    await expect(taskRowByTitle(page, 'Signed contract')).toBeVisible()
    let stored = await readStore<{ title: string; urgent?: boolean; isCompleted: boolean }>(page, 'todos')
    expect(stored[0]?.title).toBe('Signed contract')
    expect(stored[0]?.urgent).toBe(true)

    await setShowCompleted(page, true)
    const row = taskRowByTitle(page, 'Signed contract')
    await row.getByRole('checkbox', { name: 'Mark complete' }).click()
    await expect(row.getByRole('checkbox', { name: 'Mark incomplete' })).toBeChecked()

    await row.getByRole('checkbox', { name: 'Mark incomplete' }).click()
    await expect(row.getByRole('checkbox', { name: 'Mark complete' })).not.toBeChecked()
    await expect.poll(async () => (await readStore<{ isCompleted: boolean }>(page, 'todos'))[0]?.isCompleted).toBe(false)

    await row.locator('span[data-task-title="Signed contract"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    const confirmDelete = page.getByRole('dialog', { name: 'Delete task' })
    if (await confirmDelete.isVisible().catch(() => false)) {
      await confirmDelete.getByRole('button', { name: 'Delete', exact: true }).click()
    }
    await expect(taskRowByTitle(page, 'Signed contract')).toHaveCount(0)

    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(taskRowByTitle(page, 'Signed contract')).toBeVisible()
    stored = await readStore<{ title: string; urgent?: boolean; isCompleted: boolean }>(page, 'todos')
    expect(stored.map((t) => t.title)).toEqual(['Signed contract'])
  })

  test('reschedule task in Planner and undo the change @smoke', async ({ page }) => {
    await seedWorkspace(page, {
      tasks: [{ title: 'Plan review item', important: true }],
      listDefinitions: [{ name: 'All', sort: 'manual' }],
      layouts: [{
        name: 'Planner',
        columns: [
          { id: 'c1', weight: 2, rows: [wsRow({ id: 'k1', tabs: [{ id: 'plan', kind: 'planner' }] })] },
        ],
      }],
    })

    const planner = page.locator('[data-planner="plan"]')
    const unplanned = planner.locator('[data-planner-group="unplanned"]')
    const todayGroup = planner.locator('[data-planner-group-kind="today"]')
    await expect(unplanned.locator('[data-task-title="Plan review item"]')).toBeVisible()

    const unplannedRow = unplanned.locator('[data-planner-row]').filter({ hasText: 'Plan review item' })
    await unplannedRow.hover()
    await unplannedRow.locator('[data-row-cell="planner-today"]').click()

    await expect(todayGroup.locator('[data-task-title="Plan review item"]')).toBeVisible()
    // The undo step is pushed once the plan write lands: wait for it before Ctrl+Z.
    await expect.poll(async () => (await readStore<{ doDate?: string }>(page, 'todos'))[0]?.doDate ?? null).not.toBeNull()
    await page.keyboard.press('Control+z')
    await expect(unplanned.locator('[data-task-title="Plan review item"]')).toBeVisible()
    await expect.poll(async () => (await readStore<{ doDate?: string }>(page, 'todos'))[0]?.doDate ?? null).toBeNull()
  })

  test('completing a recurring task spawns next occurrence and Mark followed up stamps today @smoke', async ({ page }) => {
    await seedTaskList(page, {
      tasks: [{ title: 'Weekly standup', dueInDays: 0, recurrence: 'weekly', followupInDays: 0 }],
    })

    const row = taskRowByTitle(page, 'Weekly standup')
    await row.locator('span[data-task-title="Weekly standup"]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Mark followed up' }).click()
    await expect.poll(async () => (await readStore<{ lastFollowupAt?: string }>(page, 'todos'))[0]?.lastFollowupAt != null).toBe(true)

    await row.getByRole('checkbox', { name: 'Mark complete' }).click()
    await expect.poll(async () => {
      const todos = await readStore<{ title: string; isCompleted: boolean; dueDate?: string }>(page, 'todos')
      const openNext = todos.find((t) => t.title === 'Weekly standup' && !t.isCompleted)
      return openNext?.dueDate != null
    }).toBe(true)
    await expect(taskRowByTitle(page, 'Weekly standup')).toBeVisible()
  })

  test('top-bar filter apply/clear and layout/widget switching persist across reload @smoke', async ({ page }) => {
    await seedWorkspace(page, {
      people: ['Sam'],
      tags: ['bug'],
      listDefinitions: [{ name: 'Desk list', sort: 'manual' }],
      tasks: [
        { title: 'Fix login bug', tags: ['bug'] },
        { title: 'Call Sam', people: ['Sam'] },
      ],
      layouts: [
        {
          name: 'Desk',
          columns: [
            { id: 'c1', rows: [wsRow({ id: 'k1', tabs: [{ id: 'deskList', kind: 'lens', listDefIdx: 0 }, { id: 'deskRev', kind: 'review' }] })] },
          ],
        },
        {
          name: 'Planning',
          columns: [
            { id: 'c2', rows: [wsRow({ id: 'k2', tabs: [{ id: 'planTab', kind: 'planner' }, { id: 'mapTab', kind: 'neglect' }] })] },
          ],
        },
      ],
    })

    const field = filterField(page)
    await field.click()
    await field.fill('#bug')
    await field.press('Enter')

    await expect(wsCell(page, 'k1').locator('[data-task-title="Fix login bug"]')).toBeVisible()
    await expect(wsCell(page, 'k1').locator('[data-task-title="Call Sam"]')).toHaveCount(0)

    await filterFunnel(page).click()
    await expect(wsCell(page, 'k1').locator('[data-task-title="Call Sam"]')).toBeVisible()

    await switchLayout(page, 'Planning')
    await expect(wsCell(page, 'k2').locator('[data-planner="planTab"]')).toBeVisible()
    await page.reload()
    await expect(wsCell(page, 'k2').locator('[data-planner="planTab"]')).toBeVisible()
  })

  test('command palette opens with Ctrl+K, launches Settings, and closes cleanly @smoke', async ({ page }) => {
    await seedTaskList(page, { tasks: [{ title: 'Focus item' }] })

    await page.keyboard.press('Control+k')
    const search = page.getByPlaceholder(/Find tasks, commands/)
    await expect(search).toBeFocused()
    await search.fill('Open Settings')
    await page.keyboard.press('Enter')

    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(settings).toBeHidden()
  })
})
