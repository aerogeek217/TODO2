import type { Page } from '@playwright/test'
import { expect, test } from './fixtures/test'
import { settingsGear, settingsMark, statusPopover } from './fixtures/workspace'

/**
 * The storage status on the Settings gear: backup reminders, backup
 * snapshot warnings, folder backup errors and the purge notice mark it (red,
 * amber or gray), and a click on the marked gear opens the status popover
 * under it instead of Settings.
 */

type Store = { setState: (s: Record<string, unknown>) => void; getState: () => Record<string, unknown> }

async function setStatus(
  page: Page,
  opts: {
    folder?: Record<string, unknown>
    freshness?: Record<string, unknown>
    snapshotWarning?: string | null
    hasTodo?: boolean
    /** Old completed tasks the notice counts (retention 30 days). */
    purge?: number
  },
) {
  await page.evaluate(async ({ folder, freshness, snapshotWarning, hasTodo, purge }) => {
    const bf = (await import(/* @vite-ignore */ '/src/services/backup-folder-store.ts' as string)) as { useBackupFolderStore: Store }
    const bs = (await import(/* @vite-ignore */ '/src/stores/backup-status-store.ts' as string)) as { useBackupStatusStore: Store }
    const ops = (await import(/* @vite-ignore */ '/src/stores/file-ops-store.ts' as string)) as { useFileOpsStore: Store }
    const ts = (await import(/* @vite-ignore */ '/src/stores/todo-store.ts' as string)) as { useTodoStore: Store }
    const pn = (await import(/* @vite-ignore */ '/src/stores/purge-notice-store.ts' as string)) as { usePurgeNoticeStore: Store }
    const st = (await import(/* @vite-ignore */ '/src/stores/settings-store.ts' as string)) as { useSettingsStore: Store }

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
    st.useSettingsStore.setState({ completedRetentionDays: 30 })
    pn.usePurgeNoticeStore.setState({ count: purge ?? 0 })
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

const markColor = (page: Page) => settingsMark(page).evaluate((el) => getComputedStyle(el).backgroundColor)
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings', exact: true })

/** A backup due: a task, and changes long without a backup. */
const DUE = { folder: {}, freshness: { unbackedSince: '2026-01-01T00:00:00.000Z', lastExportedAt: '2026-01-01T00:00:00.000Z' }, hasTodo: true } as const
const ALL_WELL = { folder: {}, freshness: {}, snapshotWarning: null, hasTodo: false } as const

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-ws-area]').waitFor({ state: 'visible' })
})

test('every warning marks the gear in its tone (red, amber, gray), the status its tooltip and in its name; never a strip under the top bar', async ({ page }) => {
  const gear = settingsGear(page)
  const area = page.locator('[data-ws-area]')
  const topBarBottom = async () => {
    const bar = (await page.locator('header').first().boundingBox())!
    return bar.y + bar.height
  }
  const areaTop = async () => (await area.boundingBox())!.y
  const restingTop = await areaTop()
  expect(restingTop).toBeLessThanOrEqual((await topBarBottom()) + 1)

  const AMBER = 'rgb(245, 166, 35)'
  const RED = 'rgb(238, 125, 119)'
  const GRAY = 'rgb(143, 138, 131)'
  const states = [
    { kind: 'backup-due', text: 'Folder access needed', tone: 'warning', color: AMBER, opts: { folder: { isConnected: true, folderName: 'Backups', needsPermission: true }, freshness: {} } },
    { kind: 'backup-due', text: 'Backup due', tone: 'warning', color: AMBER, opts: DUE },
    { kind: 'error', text: 'Backup error', tone: 'danger', color: RED, opts: { folder: { isConnected: true, folderName: 'Backups', error: 'disk full' }, freshness: {} } },
    { kind: 'backup', text: 'Backup warning', tone: 'warning', color: AMBER, opts: { folder: {}, freshness: {}, snapshotWarning: 'Backup snapshot (auto) would not restore: bad title' } },
    { kind: 'purge', text: '17 old completed', tone: 'notice', color: GRAY, opts: { folder: {}, freshness: {}, purge: 17 } },
  ] as const

  for (const s of states) {
    await setStatus(page, s.opts)
    await expect(gear, s.text).toHaveAttribute('data-state', s.kind)
    await expect(gear).toHaveAttribute('data-tooltip', s.text)
    await expect(gear).not.toHaveAttribute('data-tooltip-shortcut')
    await expect(gear).toHaveAccessibleName(`Settings, Storage: ${s.text}`)
    await expect(settingsMark(page)).toHaveAttribute('data-tone', s.tone)
    expect(await markColor(page), s.text).toBe(s.color)
    // The gear keeps its icon and its size: the mark sits on its corner.
    await expect(gear.locator('svg')).toHaveCount(1)
    expect(await areaTop()).toBe(restingTop)
    await expect(page.getByRole('alert')).toHaveCount(0)
  }
})

test('the mark: 8px at the gear’s upper right, inside its 32px square, ringed in the bar’s surface', async ({ page }) => {
  await setStatus(page, DUE)
  const gear = (await settingsGear(page).boundingBox())!
  const mark = (await settingsMark(page).boundingBox())!
  expect([gear.width, gear.height]).toEqual([32, 32])
  expect([mark.width, mark.height]).toEqual([8, 8])
  expect(Math.round(mark.y - gear.y)).toBe(3)
  expect(Math.round(gear.x + gear.width - (mark.x + mark.width))).toBe(3)
  const ring = await settingsMark(page).evaluate((el) => {
    const probe = document.createElement('span')
    probe.style.color = 'var(--color-surface)'
    el.appendChild(probe)
    const surface = getComputedStyle(probe).color
    probe.remove()
    return { shadow: getComputedStyle(el).boxShadow, surface }
  })
  expect(ring.shadow).toBe(`${ring.surface} 0px 0px 0px 2px`)
})

test('all well: the gear alone at any width, named Settings with its shortcut; its click opens Settings, no popover', async ({ page }) => {
  const gear = settingsGear(page)
  for (const width of [1440, 1000]) {
    await page.setViewportSize({ width, height: 800 })
    await setStatus(page, ALL_WELL)
    await expect(gear).toHaveAttribute('data-state', 'local')
    await expect(settingsMark(page)).toHaveCount(0)
    await expect(gear).toHaveAccessibleName('Settings')
    await expect(gear).toHaveAttribute('data-tooltip', 'Settings')
    await expect(gear).toHaveAttribute('data-tooltip-shortcut', 'G then S')
    expect(Math.round((await gear.boundingBox())!.width), `${width}px`).toBe(32)

    // A connected folder is all well too.
    await setStatus(page, { ...ALL_WELL, folder: { isConnected: true, folderName: 'Backups' } })
    await expect(gear).toHaveAttribute('data-state', 'folder')
    await expect(settingsMark(page)).toHaveCount(0)
    await expect(gear).toHaveAccessibleName('Settings')
  }
  await gear.click()
  await expect(settings(page)).toBeVisible()
  await expect(statusPopover(page)).toHaveCount(0)
})

test('two warnings: the most urgent leads, their number in the tooltip, both in the popover under the gear; a second click closes it', async ({ page }) => {
  await setStatus(page, {
    ...DUE,
    folder: { isConnected: false },
    snapshotWarning: 'No backup was taken before importing the file — the backup could not be saved.',
  })
  const gear = page.getByRole('button', { name: 'Settings, Storage: Backup warning, 2 warnings' })
  await expect(gear).toBeVisible()
  await expect(gear).toHaveAttribute('data-tooltip', 'Backup warning · 2 warnings')
  await expect(gear).toHaveAttribute('aria-expanded', 'false')
  await gear.click()

  const popover = statusPopover(page)
  await expect(page.getByRole('dialog', { name: 'Backup warning' })).toBeVisible()
  await expect(gear).toHaveAttribute('aria-expanded', 'true')
  await expect(settings(page)).toHaveCount(0)
  await expect(popover.locator('[data-warning]')).toHaveCount(2)
  await expect(popover.locator('h3')).toHaveText(['Backup warning', 'Time for a backup'])
  await expect(popover.getByRole('button', { name: 'Settings…' })).toBeVisible()

  // Under the gear, ending at its right edge (the gear ends the row), its caret pointing up at the gear's middle.
  const g = (await gear.boundingBox())!
  const b = (await popover.boundingBox())!
  expect(Math.round(b.x + b.width - (g.x + g.width))).toBe(0)
  expect(Math.round(b.y - (g.y + g.height))).toBe(10)
  expect(Math.round(b.width)).toBe(340)
  const caret = (await popover.locator('[data-popover-caret="top"]').boundingBox())!
  expect(Math.abs(caret.x + caret.width / 2 - (g.x + g.width / 2))).toBeLessThanOrEqual(1)

  await popover.getByRole('button', { name: 'Dismiss' }).first().click()
  await expect(popover.locator('[data-warning]')).toHaveCount(1)
  await expect(settingsGear(page)).toHaveAccessibleName('Settings, Storage: Backup due')
  await expect(settingsGear(page)).toHaveAttribute('data-tooltip', 'Backup due')

  await settingsGear(page).click()
  await expect(popover).toHaveCount(0)
  await expect(settings(page)).toHaveCount(0)
  await settingsGear(page).click()
  await expect(popover).toBeVisible()
  await page.locator('[data-ws-area]').click({ position: { x: 600, y: 500 } })
  await expect(popover).toHaveCount(0)
})

test('light theme: the mark in the darker amber, red and gray', async ({ page }) => {
  await setTheme(page, 'light')
  await setStatus(page, { folder: { isConnected: true, folderName: 'Backups', needsPermission: true }, freshness: {} })
  await expect(settingsGear(page)).toHaveAttribute('data-state', 'backup-due')
  expect(await markColor(page)).toBe('rgb(148, 96, 10)')

  await setStatus(page, { folder: { isConnected: true, folderName: 'Backups', error: 'disk full' }, freshness: {} })
  await expect(settingsGear(page)).toHaveAttribute('data-state', 'error')
  expect(await markColor(page)).toBe('rgb(184, 53, 47)')

  await setStatus(page, { folder: {}, freshness: {}, purge: 3 })
  await expect(settingsGear(page)).toHaveAttribute('data-state', 'purge')
  expect(await markColor(page)).toBe('rgb(111, 106, 100)')
})

test('marked, the click opens the status and never Settings; G then S and the palette open Settings directly, closing the popover', async ({ page }) => {
  await setStatus(page, DUE)
  const gear = settingsGear(page)
  const popover = statusPopover(page)
  await gear.click()
  await expect(popover).toBeVisible()
  await expect(settings(page)).toHaveCount(0)

  // Its Settings… row goes on to Settings › Database.
  await popover.getByRole('button', { name: 'Settings…' }).click()
  await expect(popover).toHaveCount(0)
  await expect(settings(page).getByRole('heading', { level: 2 })).toHaveText('Database')
  await page.keyboard.press('Escape')
  await expect(settings(page)).toHaveCount(0)

  // G then S from the page: Settings, no popover.
  await page.locator('[data-ws-area]').click({ position: { x: 600, y: 500 } })
  await page.keyboard.press('g')
  await page.keyboard.press('s')
  await expect(settings(page)).toBeVisible()
  await expect(popover).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(settings(page)).toHaveCount(0)

  // The palette's Open Settings with the popover open: Settings opens and the popover goes.
  await gear.click()
  await expect(popover).toBeVisible()
  await page.keyboard.press('Control+k')
  const field = page.getByPlaceholder(/Find tasks, commands|Type to filter/)
  await expect(field).toBeFocused()
  await field.pressSequentially('open settings')
  await expect(page.getByRole('listbox').getByRole('option').first()).toHaveText(/^Open Settings/)
  await page.keyboard.press('Enter')
  await expect(settings(page)).toBeVisible()
  await expect(popover).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(settings(page)).toHaveCount(0)
  await expect(popover).toHaveCount(0)
  await expect(settingsMark(page)).toHaveAttribute('data-tone', 'warning')
})

test('the last warning cleared: the popover closes, the mark goes, and the gear opens Settings again', async ({ page }) => {
  await setStatus(page, DUE)
  const gear = settingsGear(page)
  const popover = statusPopover(page)
  await gear.click()
  await popover.getByRole('button', { name: 'Remind me later' }).click()
  await expect(popover).toHaveCount(0)
  await expect(settingsMark(page)).toHaveCount(0)
  await expect(gear).toHaveAttribute('data-state', 'local')
  await expect(gear).toHaveAccessibleName('Settings')
  await expect(gear).toBeFocused()

  // Cleared from elsewhere while the popover is open: it closes too.
  await setStatus(page, { folder: {}, freshness: {}, purge: 4 })
  await gear.click()
  await expect(popover).toBeVisible()
  await setStatus(page, { folder: {}, freshness: {}, purge: 0 })
  await expect(popover).toHaveCount(0)
  await expect(settingsMark(page)).toHaveCount(0)

  await gear.click()
  await expect(settings(page)).toBeVisible()
  await expect(popover).toHaveCount(0)
})

test('keyboard: the popover takes the focus, keeps Tab inside, and gives the focus back to the gear', async ({ page }) => {
  await setStatus(page, DUE)
  const gear = settingsGear(page)
  await gear.focus()
  await page.keyboard.press('Enter')
  const popover = statusPopover(page)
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
  await expect(gear).toBeFocused()

  // Space opens it as Enter does.
  await page.keyboard.press('Space')
  await expect(popover).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)
})
