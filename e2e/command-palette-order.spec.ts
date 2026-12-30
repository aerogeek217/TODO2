import { expect, test, type Page } from '@playwright/test'
import { seedWorkspace, wsCell, type WorkspaceSeed } from './fixtures/workspace'

/**
 * The Tasks palette's order for a typed query, in a real browser with a real
 * keyboard: a row whose name contains what was typed goes above a command
 * that matches it only loosely, so Enter opens the task; a command typed by
 * its name stays on top; `>` lists commands only, in their usual order. The
 * Maps side: `maps-palette.spec.ts`.
 */

const SEED: WorkspaceSeed = {
  tasks: [
    { title: 'Settle the venue invoice' },
    { title: 'Print the keyboard shortcuts' },
  ],
  layouts: [
    { name: 'Main', table: { areas: ['a'], cells: [{ id: 'a', tabs: [{ id: 'aTab', kind: 'notes' }] }] } },
  ],
}

test.use({ viewport: { width: 1440, height: 900 } })

const field = (page: Page) => page.getByPlaceholder(/Find tasks, commands/)
const options = (page: Page) => page.getByRole('listbox').getByRole('option')
const optionNames = (page: Page) => options(page).evaluateAll((els) => els.map((e) => e.querySelector('span')?.textContent ?? ''))
const groupNames = (page: Page) => page.getByRole('listbox').getByRole('group').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))

async function openPalette(page: Page): Promise<void> {
  await seedWorkspace(page, SEED)
  await wsCell(page, 'a').waitFor({ state: 'visible' })
  await page.keyboard.press('Control+k')
  await expect(field(page)).toBeFocused()
}

test('a task whose title contains the word goes above the commands matching it loosely; Enter opens it', async ({ page }) => {
  await openPalette(page)
  await page.keyboard.type('settle')
  await expect(options(page).first()).toHaveText('Settle the venue invoice')
  // Open Settings and Select All Tasks match `settle` loosely: listed, below.
  const names = await optionNames(page)
  expect(names.slice(1)).toEqual(expect.arrayContaining(['Open Settings', 'Select All Tasks']))
  expect((await groupNames(page))[0]).toBe('Search Results')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Edit task' })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Settings' })).toHaveCount(0)
})

test('a command typed by its name stays on top of a task naming it too; Enter runs it', async ({ page }) => {
  await openPalette(page)
  await page.keyboard.type('keyboard shortcuts')
  await expect(options(page).first()).toHaveText(/^Keyboard Shortcuts/)
  expect(await optionNames(page)).toContain('Print the keyboard shortcuts')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Keyboard Shortcuts' })).toBeVisible()
})

test('> lists commands only, in their usual order', async ({ page }) => {
  await openPalette(page)
  await page.keyboard.type('>settle')
  await expect(options(page).first()).toBeVisible()
  expect(await groupNames(page)).not.toContain('Search Results')
  const names = await optionNames(page)
  expect(names).not.toContain('Settle the venue invoice')
  // Navigation's group ahead of Tasks', as at rest.
  expect(names.indexOf('Open Settings')).toBeGreaterThanOrEqual(0)
  expect(names.indexOf('Open Settings')).toBeLessThan(names.indexOf('Select All Tasks'))
})
