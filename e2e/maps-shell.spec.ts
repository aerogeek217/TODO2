import { expect, test, type Page } from '@playwright/test'
import {
  enterLayoutEdit,
  openCellLayoutMenu,
  pickSplit,
  seedTaskList,
  seedWorkspace,
  type WorkspaceSeed,
  type WsLayoutSeed,
} from './fixtures/workspace'
import { filterField, filterPills } from './fixtures/filters'

/**
 * The shell's sidebar (Maps phase 1): a 44px rail on the left picks between
 * Tasks (`#/`) and Maps (`#/maps`); the storage status and the gear sit at
 * its foot. The Tasks top bar, without those two, still folds, centers its
 * filter tray and draws the tally; switching space is a route change, so an
 * unsaved layout edit asks; the screen filter is kept between the two
 * spaces; a phone at `#/maps` lands on `#/`.
 */

const rail = (page: Page) => page.getByRole('navigation', { name: 'Spaces' })
const mapsPage = (page: Page) => page.getByRole('region', { name: 'Maps' })
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings', exact: true })

const done = (title: string) => ({ title, completedInDays: 0 })
const TASKS = [
  { title: 'Open one', people: ['Aisha Rahman'] },
  { title: 'Open two' },
  ...Array.from({ length: 7 }, (_, i) => done(`Done ${i + 1}`)),
]

/** The Tasks top bar's parts: its fold, the tray and its center, the right zone's first control, the tally, the bar's own box. */
const geometry = (page: Page) => page.locator('header').evaluate((bar) => {
  const box = bar.getBoundingClientRect()
  const tray = bar.querySelector('[data-filter-row]')!.getBoundingClientRect()
  const tabs = bar.querySelector('[data-fold-part="layout"]')!.getBoundingClientRect()
  const right = [...bar.querySelectorAll('[data-fold-part="spring"] > *')].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0)
  const tally = bar.querySelector('[data-tally]')?.getBoundingClientRect()
  const parts = [...bar.querySelectorAll('button, input')].map((p) => p.getBoundingClientRect()).filter((r) => r.width > 0)
  return {
    fold: bar.dataset.fold,
    barLeft: box.left,
    barCenter: box.left + box.width / 2,
    tabsRight: tabs.right,
    trayLeft: tray.left,
    trayRight: tray.right,
    rightLeft: Math.min(...right.map((r) => r.left)),
    tally: tally ? { left: tally.left, right: tally.right } : null,
    oneLine: box.height === 40 && bar.scrollWidth === bar.clientWidth
      && parts.every((r) => r.right <= box.right + 0.5 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5),
  }
})

/** The bar once settled: three frames in a row with nothing in it resized or changed. */
async function settled(page: Page) {
  await page.locator('header').evaluate((el) => new Promise<void>((resolve) => {
    let changed = true
    let quiet = 0
    const resized = new ResizeObserver(() => { changed = true })
    for (const node of [el, ...el.querySelectorAll('[data-fold-part], [data-filter-row] > *, button, input')]) resized.observe(node)
    const mutated = new MutationObserver(() => { changed = true })
    mutated.observe(el, { attributes: true, childList: true, characterData: true, subtree: true })
    const frame = () => {
      quiet = changed ? 0 : quiet + 1
      changed = false
      if (quiet < 3) {
        requestAnimationFrame(frame)
        return
      }
      resized.disconnect()
      mutated.disconnect()
      resolve()
    }
    requestAnimationFrame(frame)
  }))
  return geometry(page)
}

// The bar is the window less the 44px rail: at 1024 the tray no longer fits centered, and sits at the tabs' least gap.
for (const width of [1440, 1280, 1024]) {
  test(`at ${width}px the Tasks top bar starts after the rail, on one line, its tray clear of both neighbors and the tally between them${width === 1280 ? ' @smoke' : ''}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await seedTaskList(page, { people: ['Aisha Rahman'], tasks: TASKS })
    await expect(page.getByRole('button', { name: '7 done today. Show them' })).toBeVisible()
    const railBox = await rail(page).boundingBox()
    expect(railBox?.width).toBe(44)
    const g = await settled(page)
    expect(g.barLeft).toBe(44)
    expect(g.oneLine, 'one line').toBe(true)
    expect(g.fold).toBe('none')
    expect(g.trayLeft - g.tabsRight, 'gap to the tabs').toBeGreaterThanOrEqual(19)
    expect(g.rightLeft - g.trayRight, 'gap to the right zone').toBeGreaterThanOrEqual(19)
    if (width >= 1280) expect(Math.abs((g.trayLeft + g.trayRight) / 2 - g.barCenter), 'centered').toBeLessThanOrEqual(3)
    expect(g.tally, 'the tally shows').not.toBeNull()
    if (g.tally) {
      expect(g.tally.left - g.trayRight).toBeGreaterThanOrEqual(9)
      expect(g.rightLeft - g.tally.right).toBeGreaterThanOrEqual(9)
      expect(g.rightLeft - g.tally.right).toBeLessThanOrEqual(12)
    }
  })
}

test('the bar folds its layout tabs into the picker when they no longer fit, never wrapping', async ({ page }) => {
  const layouts: WsLayoutSeed[] = Array.from({ length: 8 }, (_, i) => ({ name: `Layout number ${i + 1}`, columns: [] }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedWorkspace(page, { layouts })
  expect((await settled(page)).fold).toBe('tabs')
  await expect(page.getByTestId('layout-picker')).toBeVisible()
  expect((await settled(page)).oneLine).toBe(true)
})

test('the rail switches spaces: Maps has its own top row and page, Tasks comes back @smoke', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Open one' }] })
  const tasks = rail(page).getByRole('button', { name: 'Tasks' })
  const maps = rail(page).getByRole('button', { name: 'Maps' })
  await expect(tasks).toHaveAttribute('aria-current', 'page')

  await maps.click()
  await expect(page).toHaveURL(/#\/maps$/)
  await expect(maps).toHaveAttribute('aria-current', 'page')
  await expect(mapsPage(page)).toBeVisible()
  await expect(mapsPage(page)).toBeFocused()
  await expect(page.getByRole('banner', { name: 'Maps' })).toBeVisible()
  await expect(page.locator('[data-filter-row]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'History' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'New task' })).toHaveCount(0)

  // Only the shortcuts allowed in a text field reach the page: G S doesn't open Settings, the palette opens.
  await page.keyboard.press('g')
  await page.keyboard.press('s')
  await expect(settings(page)).toHaveCount(0)
  await page.keyboard.press('Control+k')
  const options = page.getByRole('listbox').getByRole('option')
  // No map yet: New Map… and Map Types…, then the shell's two.
  await expect(options).toHaveText([/^New Map…/, /^Map Types…/, /^Go to Tasks/, /^Open Settings/])
  await page.keyboard.press('Escape')

  await tasks.click()
  await expect(page).toHaveURL(/#\/$/)
  await expect(page.locator('[data-ws-area]')).toBeVisible()
  await expect(page.locator('[data-filter-row]')).toBeVisible()
})

test('the palette on Tasks offers Go to Maps, and it goes there', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Open one' }] })
  await page.keyboard.press('Control+k')
  const field = page.getByPlaceholder(/Find tasks, commands|Type to filter/)
  await expect(field).toBeFocused()
  await field.pressSequentially('go to maps')
  await expect(page.getByRole('listbox').getByRole('option').first()).toHaveText(/^Go to Maps/)
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/maps$/)
  await expect(mapsPage(page)).toBeVisible()
})

test('the storage status opens its popover beside the rail, on Tasks and on Maps; its Settings… and the gear open Settings @smoke', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await seedTaskList(page, { tasks: [{ title: 'Open one' }] })
  const pill = rail(page).getByTestId('storage-pill')
  await expect(pill).toHaveAttribute('data-state', 'local')
  await expect(pill).toHaveAttribute('data-tooltip', /.+/)

  for (const where of ['Tasks', 'Maps'] as const) {
    if (where === 'Maps') await rail(page).getByRole('button', { name: 'Maps' }).click()
    await pill.click()
    const popover = page.getByTestId('storage-popover')
    await expect(popover).toBeVisible()
    const p = await popover.boundingBox()
    const r = await rail(page).boundingBox()
    if (!p || !r) throw new Error('no box')
    expect(p.x, `beside the rail on ${where}`).toBeGreaterThanOrEqual(r.x + r.width)
    expect(p.y + p.height, `inside the window on ${where}`).toBeLessThanOrEqual(800)
    await popover.getByRole('button', { name: 'Settings…' }).click()
    await expect(settings(page)).toBeVisible()
    await expect(settings(page).getByRole('heading', { level: 2, name: 'Database' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(settings(page)).toHaveCount(0)
  }

  await expect(page).toHaveURL(/#\/maps$/)
  await rail(page).getByRole('button', { name: 'Settings' }).click()
  await expect(settings(page)).toBeVisible()
  await expect(page).toHaveURL(/#\/maps$/)
})

const notesCalendar = (name: string): WsLayoutSeed => ({
  name,
  table: {
    areas: [`${name}-a ${name}-b`],
    cells: [
      { id: `${name}-a`, tabs: [{ id: `${name}-notes`, kind: 'notes' }] },
      { id: `${name}-b`, tabs: [{ id: `${name}-cal`, kind: 'calendar' }] },
    ],
  },
})

test('switching to Maps with an unsaved layout edit asks: Keep editing stays, Discard goes on', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedWorkspace(page, { layouts: [notesCalendar('Main')] })
  await enterLayoutEdit(page)
  await openCellLayoutMenu(page, 'Main-b')
  await pickSplit(page, 'Below')
  await expect.poll(() => page.locator('[data-ws-table] [data-ws-cell]').count()).toBe(3)

  const question = page.getByRole('dialog', { name: 'Save changes to layout “Main”?' })
  await rail(page).getByRole('button', { name: 'Maps' }).click()
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Keep editing' }).click()
  await expect(question).toHaveCount(0)
  await expect(page).toHaveURL(/#\/$/)
  await expect(page.locator('[data-layout-edit-bar]')).toBeVisible()

  await rail(page).getByRole('button', { name: 'Maps' }).click()
  await question.getByRole('button', { name: 'Discard' }).click()
  await expect(page).toHaveURL(/#\/maps$/)
  await expect(mapsPage(page)).toBeVisible()
})

test('the screen filter is kept from Tasks to Maps and back', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { people: ['Aisha Rahman'], tasks: TASKS })
  await filterField(page).click()
  await page.keyboard.type('@Aisha ')
  await page.keyboard.press('Enter')
  await expect(page.locator('header [data-filter-row]')).toHaveAttribute('data-filtered', 'true')

  await rail(page).getByRole('button', { name: 'Maps' }).click()
  await expect(mapsPage(page)).toBeVisible()
  await rail(page).getByRole('button', { name: 'Tasks' }).click()
  await expect(page.locator('[data-ws-area]')).toBeVisible()
  await expect(filterPills(page)).toHaveText([/@/])
  await expect(page.locator('header [data-filter-row]')).toHaveAttribute('data-filtered', 'true')
})

const PHONE_SEED: WorkspaceSeed = { tasks: [{ title: 'Open one' }], layouts: [notesCalendar('Main')] }

test('a phone at #/maps lands on the workspace, with its tab bar and no rail @smoke', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await seedWorkspace(page, PHONE_SEED, { url: '/#/maps' })
  await expect(page).toHaveURL(/#\/$/)
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible()
  await expect(rail(page)).toHaveCount(0)
  await expect(mapsPage(page)).toHaveCount(0)
})
