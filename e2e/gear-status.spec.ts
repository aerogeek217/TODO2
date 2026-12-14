import type { Page } from '@playwright/test'
import { expect, test } from './fixtures/test'

/**
 * The storage pill carries backup status, reminders,
 * backup snapshot warnings, folder backup errors, and the purge notice.
 */

type Store = { setState: (s: Record<string, unknown>) => void; getState: () => Record<string, unknown> }

async function setStatus(
  page: Page,
  opts: {
    folder?: Record<string, unknown>
    freshness?: Record<string, unknown>
    snapshotWarning?: string | null
    hasTodo?: boolean
  },
) {
  await page.evaluate(async ({ folder, freshness, snapshotWarning, hasTodo }) => {
    const bf = (await import(/* @vite-ignore */ '/src/services/backup-folder-store.ts' as string)) as { useBackupFolderStore: Store }
    const bs = (await import(/* @vite-ignore */ '/src/stores/backup-status-store.ts' as string)) as { useBackupStatusStore: Store }
    const ops = (await import(/* @vite-ignore */ '/src/stores/file-ops-store.ts' as string)) as { useFileOpsStore: Store }
    const ts = (await import(/* @vite-ignore */ '/src/stores/todo-store.ts' as string)) as { useTodoStore: Store }

    if (folder) {
      bf.useBackupFolderStore.setState({
        isSupported: true,
        isConnected: false,
        folderName: null,
        needsPermission: false,
        error: null,
        dismissedError: null,
        ...folder,
      })
    }
    if (freshness) {
      bs.useBackupStatusStore.setState({
        lastExportedAt: null,
        lastMutationAt: null,
        unbackedSince: null,
        reminderSnoozedUntil: null,
        ...freshness,
      })
    }
    ops.useFileOpsStore.setState({ snapshotWarning: snapshotWarning ?? null })
    if (hasTodo !== undefined) {
      ts.useTodoStore.setState({ todos: hasTodo ? [{ id: 1, uid: 'u1', title: 'Task', isCompleted: false, createdAt: new Date(), modifiedAt: new Date(), sortOrder: 1 }] : [] })
    }
  }, opts)
}

async function setTheme(page: Page, mode: 'light' | 'dark') {
  await page.evaluate(async (m) => {
    const mod = (await import(/* @vite-ignore */ '/src/stores/settings-store.ts' as string)) as {
      useSettingsStore: { getState: () => { setThemeMode: (mode: string) => Promise<void> } }
    }
    await mod.useSettingsStore.getState().setThemeMode(m)
  }, mode)
  await expect(page.locator('html')).toHaveAttribute('data-theme', mode)
}

const textColour = (page: Page) => page.getByTestId('storage-pill').evaluate((el) => getComputedStyle(el).color)

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-ws-area]').waitFor({ state: 'visible' })
})

test('every warning state in the pill, amber or red, with its icon; never a strip under the top bar', async ({ page }) => {
  const pill = page.getByTestId('storage-pill')
  const area = page.locator('[data-ws-area]')
  const topBarBottom = async () => {
    const bar = (await page.locator('header').first().boundingBox())!
    return bar.y + bar.height
  }
  const areaTop = async () => (await area.boundingBox())!.y
  const restingTop = await areaTop()
  expect(restingTop).toBeLessThanOrEqual((await topBarBottom()) + 1)

  const states = [
    { kind: 'backup-due', text: 'Folder access needed', tone: 'amber', opts: { folder: { isConnected: true, folderName: 'Backups', needsPermission: true }, freshness: {} } },
    { kind: 'backup-due', text: 'Backup due', tone: 'amber', opts: { folder: {}, freshness: { unbackedSince: '2026-01-01T00:00:00.000Z', lastExportedAt: '2026-01-01T00:00:00.000Z' }, hasTodo: true } },
    { kind: 'error', text: 'Backup error', tone: 'red', opts: { folder: { isConnected: true, folderName: 'Backups', error: 'disk full' }, freshness: {} } },
    { kind: 'backup', text: 'Backup warning', tone: 'amber', opts: { folder: {}, freshness: {}, snapshotWarning: 'Backup snapshot (auto) would not restore: bad title' } },
  ] as const

  for (const s of states) {
    await setStatus(page, s.opts)
    await expect(pill, s.kind).toHaveAttribute('data-state', s.kind)
    await expect(pill).toHaveText(s.text)
    await expect(pill.locator('svg')).toHaveCount(1)
    expect(await textColour(page), s.kind).toBe(s.tone === 'amber' ? 'rgb(245, 166, 35)' : 'rgb(238, 125, 119)')
    expect(await areaTop()).toBe(restingTop)
    await expect(page.getByRole('alert')).toHaveCount(0)
  }
})

test('two warnings: the most urgent leads, a count badge, both in the popover — beside the pill, right of the rail', async ({ page }) => {
  await setStatus(page, {
    folder: { isConnected: false },
    freshness: { unbackedSince: '2026-01-01T00:00:00.000Z', lastExportedAt: '2026-01-01T00:00:00.000Z' },
    hasTodo: true,
    snapshotWarning: 'No backup was taken before importing the file — the backup could not be saved.',
  })
  const pill = page.getByRole('button', { name: 'Storage: Backup warning, 2 warnings' })
  await expect(pill).toBeVisible()
  await expect(pill).toHaveText('Backup warning2')
  await pill.click()

  const popover = page.getByTestId('storage-popover')
  await expect(page.getByRole('dialog', { name: 'Backup warning' })).toBeVisible()
  await expect(popover.locator('[data-warning]')).toHaveCount(2)
  await expect(popover.locator('h3')).toHaveText(['Backup warning', 'Time for a backup'])
  await expect(popover.getByRole('button', { name: 'Settings…' })).toBeVisible()

  // Beside the pill (the sidebar's foot), as far right of it as it hung under it in the top bar, its bottom on the pill's bottom.
  const p = (await pill.boundingBox())!
  const b = (await popover.boundingBox())!
  expect(Math.round(b.x - (p.x + p.width))).toBe(10)
  expect(Math.abs(b.y + b.height - (p.y + p.height))).toBeLessThanOrEqual(1)
  expect(Math.round(b.width)).toBe(340)

  await popover.getByRole('button', { name: 'Dismiss' }).first().click()
  await expect(popover.locator('[data-warning]')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Storage: Backup due' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(popover).toBeHidden()
})

test('light theme: darker amber and red text that keep their contrast', async ({ page }) => {
  await setTheme(page, 'light')
  await setStatus(page, { folder: { isConnected: true, folderName: 'Backups', needsPermission: true }, freshness: {} })
  await expect(page.getByTestId('storage-pill')).toHaveAttribute('data-state', 'backup-due')
  expect(await textColour(page)).toBe('rgb(148, 96, 10)')

  await setStatus(page, { folder: { isConnected: true, folderName: 'Backups', error: 'disk full' }, freshness: {} })
  await expect(page.getByTestId('storage-pill')).toHaveAttribute('data-state', 'error')
  expect(await textColour(page)).toBe('rgb(184, 53, 47)')
})

test('in the rail, at any width: Local only and Folder backup are a dot, a warning its icon, each 28px with its words in the tooltip', async ({ page }) => {
  const pill = page.getByTestId('storage-pill')
  for (const width of [1440, 1000]) {
    await page.setViewportSize({ width, height: 800 })
    await setStatus(page, { folder: {}, freshness: {}, snapshotWarning: null, hasTodo: false })
    await expect(pill).toHaveAttribute('data-state', 'local')
    expect(Math.round((await pill.boundingBox())!.width), `${width}px`).toBe(28)
    await expect(pill.getByText('Local only')).toBeHidden()
    await expect(pill).toHaveAccessibleName('Storage: Local only')
    await expect(pill).toHaveAttribute('data-tooltip', 'Local only')
    // All well: a green dot (--color-success), not the accent.
    expect(await pill.locator('span').first().evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(79, 178, 134)')

    await setStatus(page, { folder: { isConnected: true, folderName: 'Backups' }, freshness: {}, snapshotWarning: null, hasTodo: false })
    await expect(pill).toHaveAttribute('data-state', 'folder')
    expect(Math.round((await pill.boundingBox())!.width), `${width}px`).toBe(28)
    await expect(pill.getByText('Folder backup')).toBeHidden()
    await expect(pill).toHaveAccessibleName('Storage: Folder backup')
    await expect(pill).toHaveAttribute('data-tooltip', 'Folder backup · Automatic · every 1 day')

    await setStatus(page, { folder: { isConnected: true, folderName: 'Backups', needsPermission: true }, freshness: {} })
    await expect(pill).toHaveAttribute('data-state', 'backup-due')
    await expect(pill.getByText('Folder access needed')).toBeHidden()
    await expect(pill.locator('svg')).toBeVisible()
    await expect(pill).toHaveAttribute('data-tooltip', 'Folder access needed')
    expect(Math.round((await pill.boundingBox())!.width), `${width}px`).toBe(28)
  }
})

test('keyboard: the popover takes the focus, keeps Tab inside, and gives the focus back to the pill', async ({ page }) => {
  await setStatus(page, { folder: {}, freshness: { unbackedSince: '2026-01-01T00:00:00.000Z', lastExportedAt: '2026-01-01T00:00:00.000Z' }, hasTodo: true })
  const pill = page.getByTestId('storage-pill')
  await pill.focus()
  await page.keyboard.press('Enter')
  const popover = page.getByTestId('storage-popover')
  await expect(popover).toBeVisible()
  const inside = () => popover.evaluate((el) => el.contains(document.activeElement))
  const focusedName = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
  await expect.poll(inside).toBe(true)
  const first = await focusedName()

  const count = await popover.locator('button:visible').count()
  expect(count).toBeGreaterThan(1)
  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab')
    expect(await inside()).toBe(true)
  }
  expect(await focusedName()).toBe(first)
  await page.keyboard.press('Shift+Tab')
  expect(await inside()).toBe(true)
  expect(await focusedName()).not.toBe(first)

  await page.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)
  await expect(pill).toBeFocused()
})
