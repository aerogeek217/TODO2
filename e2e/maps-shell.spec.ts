import { expect, test, type Page } from '@playwright/test'
import {
  enterLayoutEdit,
  layoutEditBar,
  openCellLayoutMenu,
  pickSplit,
  seedTaskList,
  seedWorkspace,
  settingsGear,
  settingsMark,
  statusPopover,
  type WorkspaceSeed,
  type WsLayoutSeed,
} from './fixtures/workspace'
import { filterField, filterPills } from './fixtures/filters'

/**
 * The shell's two spaces: a group at the start of every desktop top row
 * picks between Tasks (`#/`) and Maps (`#/maps`) and holds the Settings
 * gear, which carries the storage status. The group sits in the same place
 * in the Tasks bar, the layout edit bar and Maps' row. The Tasks top bar,
 * with the group first, still folds, centers its filter tray and draws the
 * tally; switching space is a route change, so an unsaved layout edit asks;
 * the screen filter is kept between the two spaces; a phone at `#/maps`
 * lands on `#/`.
 */

const group = (page: Page) => page.getByRole('navigation', { name: 'Spaces' })
const mapsPage = (page: Page) => page.getByRole('region', { name: 'Maps' })
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings', exact: true })

const done = (title: string) => ({ title, completedInDays: 0 })
const TASKS = [
  { title: 'Open one', people: ['Aisha Rahman'] },
  { title: 'Open two' },
  ...Array.from({ length: 7 }, (_, i) => done(`Done ${i + 1}`)),
]

/** The Tasks top bar's parts: its fold, the tray, New task and History after it, the right zone's first control (the gear), the tally, the bar's own box. */
const geometry = (page: Page) => page.locator('header').evaluate((bar) => {
  const box = bar.getBoundingClientRect()
  const trayEl = bar.querySelector('[data-filter-row]')!
  const tray = trayEl.getBoundingClientRect()
  const actions = trayEl.nextElementSibling!.getBoundingClientRect()
  const tabs = bar.querySelector('[data-fold-part="layout"]')!.getBoundingClientRect()
  const nav = bar.querySelector('nav[aria-label="Spaces"]')!.getBoundingClientRect()
  const right = [...bar.querySelectorAll('[data-fold-part="spring"] > *')].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0)
  const tally = bar.querySelector('[data-tally]')?.getBoundingClientRect()
  const parts = [...bar.querySelectorAll('button, input')].map((p) => p.getBoundingClientRect()).filter((r) => r.width > 0)
  return {
    fold: bar.dataset.fold,
    barLeft: box.left,
    barWidth: box.width,
    barCenter: box.left + box.width / 2,
    groupLeft: nav.left,
    groupRight: nav.right,
    tabsLeft: tabs.left,
    tabsRight: tabs.right,
    trayLeft: tray.left,
    trayRight: tray.right,
    actionsRight: actions.right,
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

// The bar is the window's whole width, the group at its start: at 1024 the tray no longer fits centered, and sits at the tabs' least gap.
for (const width of [1440, 1280, 1024]) {
  test(`at ${width}px the Tasks top bar spans the window, the group first, on one line, its tray clear of both neighbors and the tally between them${width === 1280 ? ' @smoke' : ''}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await seedTaskList(page, { people: ['Aisha Rahman'], tasks: TASKS })
    await expect(page.getByRole('button', { name: '7 done today. Show them' })).toBeVisible()
    const g = await settled(page)
    // No rail beside it: the bar and the page under it start at the window's edge.
    expect(g.barLeft).toBe(0)
    expect(g.barWidth).toBe(width)
    expect((await page.locator('[data-ws-area]').boundingBox())?.x).toBe(0)
    // The group: 8px in, two 32px buttons and the rule, then 8px to the layout tabs.
    expect(g.groupLeft).toBe(8)
    expect(g.groupRight - g.groupLeft).toBe(75)
    expect(g.tabsLeft - g.groupRight).toBe(8)
    expect(g.oneLine, 'one line').toBe(true)
    expect(g.fold).toBe('none')
    expect(g.trayLeft - g.tabsRight, 'gap to the tabs').toBeGreaterThanOrEqual(19)
    expect(g.rightLeft - g.actionsRight, 'gap to the right zone').toBeGreaterThanOrEqual(19)
    // The tray with New task and History after it, centered.
    if (width >= 1280) expect(Math.abs((g.trayLeft + g.actionsRight) / 2 - g.barCenter), 'centered').toBeLessThanOrEqual(3)
    expect(g.tally, 'the tally shows').not.toBeNull()
    if (g.tally) {
      expect(g.tally.left - g.actionsRight).toBeGreaterThanOrEqual(9)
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

test('Tasks and Maps in the top row switch spaces: Maps has its own top row and page, Tasks comes back @smoke', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Open one' }] })
  const tasks = group(page).getByRole('button', { name: 'Tasks' })
  const maps = group(page).getByRole('button', { name: 'Maps' })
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

/** Where the group and each of its buttons sit, to the pixel. */
const groupBoxes = (page: Page) => group(page).evaluate((nav) => [nav, ...nav.querySelectorAll('button'), nav.lastElementChild!].map((el) => {
  const r = el.getBoundingClientRect()
  return [r.left, r.top, r.width, r.height]
}))

test('the group and the gear sit in the same places in the Tasks bar, the layout edit bar and Maps’ row; the edit bar fits at 1280px @smoke', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await seedWorkspace(page, { layouts: [notesCalendar('Main'), notesCalendar('Second')] })
  const names = () => group(page).getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))
  expect(await names()).toEqual(['Tasks', 'Maps'])
  const atRest = await groupBoxes(page)
  // 8px in, centered in the bar (40px with its hairline): two 32px buttons, then the 1px by 16px rule.
  expect(atRest).toEqual([
    [8, 3.5, 75, 32],
    [8, 3.5, 32, 32],
    [42, 3.5, 32, 32],
    [82, 11.5, 1, 16],
  ])
  // The gear ends the row: 8px from the window's right edge, centered as the group is.
  const gearAtRest = await settingsGear(page).boundingBox()
  expect(gearAtRest).toEqual({ x: 1280 - 8 - 32, y: 3.5, width: 32, height: 32 })
  await expect(group(page).locator('svg')).toHaveCount(2)
  for (const icon of await group(page).locator('svg').all()) await expect(icon).toHaveAttribute('width', '18')
  // The Tasks icon is a task's square, not a circle.
  await expect(group(page).getByRole('button', { name: 'Tasks' }).locator('svg rect')).toHaveAttribute('rx', '3.1')
  await expect(group(page).getByRole('button', { name: 'Tasks' }).locator('svg circle')).toHaveCount(0)
  // The Maps icon is branches: one point leading to two.
  await expect(group(page).getByRole('button', { name: 'Maps' }).locator('svg circle')).toHaveCount(3)

  // The layout edit bar: the same group, Tasks still lit, and the bar whole on one line.
  await enterLayoutEdit(page)
  await expect(layoutEditBar(page).getByRole('navigation', { name: 'Spaces' })).toBeVisible()
  expect(await names()).toEqual(['Tasks', 'Maps'])
  expect(await groupBoxes(page)).toEqual(atRest)
  expect(await settingsGear(page).boundingBox()).toEqual(gearAtRest)
  await expect(group(page).getByRole('button', { name: 'Tasks' })).toHaveAttribute('aria-current', 'page')
  const edit = await layoutEditBar(page).evaluate((bar) => {
    const box = bar.getBoundingClientRect()
    const parts = [...bar.querySelectorAll('button')].filter((b) => !b.closest('[data-layout-edit-tray], [role="tablist"]')).map((b) => b.getBoundingClientRect())
    return {
      oneLine: box.height === 40 && bar.scrollWidth === bar.clientWidth,
      whole: parts.every((r) => r.width > 0 && r.left >= box.left && r.right <= box.right + 0.5 && r.top >= box.top && r.bottom <= box.bottom),
    }
  })
  expect(edit).toEqual({ oneLine: true, whole: true })
  await expect(layoutEditBar(page).getByRole('button', { name: 'Done', exact: true })).toBeInViewport({ ratio: 1 })
  await expect(layoutEditBar(page).getByTestId('layout-edit-content')).toHaveText('Content')
  await layoutEditBar(page).getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(layoutEditBar(page)).toHaveCount(0)

  // Maps' row: the same group again, Maps lit.
  await group(page).getByRole('button', { name: 'Maps' }).click()
  await expect(page.getByRole('banner', { name: 'Maps' }).getByRole('navigation', { name: 'Spaces' })).toBeVisible()
  expect(await names()).toEqual(['Tasks', 'Maps'])
  expect(await groupBoxes(page)).toEqual(atRest)
  expect(await settingsGear(page).boundingBox()).toEqual(gearAtRest)
  await expect(group(page).getByRole('button', { name: 'Maps' })).toHaveAttribute('aria-current', 'page')
  await expect(group(page).getByRole('button', { name: 'Tasks' })).not.toHaveAttribute('aria-current')
})

test('on Maps’ row the group’s buttons and the gear take Enter and Space as their press and nothing else; a right-click on them opens nothing', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await seedTaskList(page, { tasks: [{ title: 'Open one' }] })
  await group(page).getByRole('button', { name: 'Maps' }).click()
  await expect(mapsPage(page)).toBeVisible()
  const gear = settingsGear(page)

  // Enter on the gear: Settings, and nothing made on the map.
  await gear.focus()
  await page.keyboard.press('Enter')
  await expect(settings(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settings(page)).toHaveCount(0)
  // Space too.
  await gear.focus()
  await page.keyboard.press('Space')
  await expect(settings(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settings(page)).toHaveCount(0)
  await expect(page).toHaveURL(/#\/maps$/)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // A right-click anywhere on the group or the gear: no menu of the row's, of a tab's or of the page's.
  for (const button of [group(page).getByRole('button', { name: 'Tasks' }), group(page).getByRole('button', { name: 'Maps' }), gear]) {
    await button.click({ button: 'right' })
    await expect(page.getByRole('menu')).toHaveCount(0)
  }
  // Past the group the row's own right-click still opens its menu.
  const bar = page.getByRole('banner', { name: 'Maps' })
  const box = (await bar.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)

  // Space on Tasks goes to Tasks; Enter on Maps comes back.
  await group(page).getByRole('button', { name: 'Tasks' }).focus()
  await page.keyboard.press('Space')
  await expect(page).toHaveURL(/#\/$/)
  await expect(page.locator('[data-ws-area]')).toBeVisible()
  await group(page).getByRole('button', { name: 'Maps' }).focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/maps$/)
  await expect(mapsPage(page)).toBeVisible()
})

test('a marked gear opens the storage status under it, on Tasks and on Maps, not Settings; its Settings… goes on; unmarked, the gear opens Settings @smoke', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  // An old completed task past the retention: the notice marks the gear.
  await seedTaskList(page, {
    settings: { completedRetentionDays: '30' },
    tasks: [{ title: 'Open one' }, { title: 'Done long ago', completedInDays: -40 }],
  })
  const gear = settingsGear(page)
  const popover = statusPopover(page)
  await expect(gear).toHaveAttribute('data-state', 'purge')
  await expect(gear).toHaveAttribute('data-tooltip', '1 old completed')
  await expect(settingsMark(page)).toHaveAttribute('data-tone', 'notice')

  for (const where of ['Tasks', 'Maps'] as const) {
    if (where === 'Maps') {
      await group(page).getByRole('button', { name: 'Maps' }).click()
      await expect(mapsPage(page)).toBeVisible()
      await expect(settingsMark(page)).toHaveAttribute('data-tone', 'notice')
    }
    await gear.click()
    await expect(popover).toBeVisible()
    await expect(settings(page)).toHaveCount(0)
    await expect(popover.locator('[data-warning="purge"]')).toContainText('1 completed task is older than 30 days.')
    const p = await popover.boundingBox()
    const g = await gear.boundingBox()
    if (!p || !g) throw new Error('no box')
    expect(Math.round(p.x + p.width), `ends at the gear's right edge on ${where}`).toBe(Math.round(g.x + g.width))
    expect(p.y, `under the gear on ${where}`).toBeGreaterThanOrEqual(g.y + g.height)
    expect(p.y + p.height, `inside the window on ${where}`).toBeLessThanOrEqual(800)
    // A second click closes it; then its Settings… row.
    await gear.click()
    await expect(popover).toHaveCount(0)
    await gear.click()
    await popover.getByRole('button', { name: 'Settings…' }).click()
    await expect(popover).toHaveCount(0)
    await expect(settings(page)).toBeVisible()
    await expect(settings(page).getByRole('heading', { level: 2, name: 'Database' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(settings(page)).toHaveCount(0)
  }

  // Not now: the notice cleared, the popover closes with it and the mark goes.
  await expect(page).toHaveURL(/#\/maps$/)
  await gear.click()
  await popover.getByRole('button', { name: 'Not now' }).click()
  await expect(popover).toHaveCount(0)
  await expect(settingsMark(page)).toHaveCount(0)
  await expect(gear).toHaveAccessibleName('Settings')

  // The plain gear opens Settings, the route as it was.
  await gear.click()
  await expect(settings(page)).toBeVisible()
  await expect(popover).toHaveCount(0)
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

  // The edit bar's own Maps button.
  const question = page.getByRole('dialog', { name: 'Save changes to layout “Main”?' })
  await layoutEditBar(page).getByRole('navigation', { name: 'Spaces' }).getByRole('button', { name: 'Maps' }).click()
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Keep editing' }).click()
  await expect(question).toHaveCount(0)
  await expect(page).toHaveURL(/#\/$/)
  await expect(page.locator('[data-layout-edit-bar]')).toBeVisible()

  await group(page).getByRole('button', { name: 'Maps' }).click()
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

  await group(page).getByRole('button', { name: 'Maps' }).click()
  await expect(mapsPage(page)).toBeVisible()
  await group(page).getByRole('button', { name: 'Tasks' }).click()
  await expect(page.locator('[data-ws-area]')).toBeVisible()
  await expect(filterPills(page)).toHaveText([/@/])
  await expect(page.locator('header [data-filter-row]')).toHaveAttribute('data-filtered', 'true')
})

const PHONE_SEED: WorkspaceSeed = { tasks: [{ title: 'Open one' }], layouts: [notesCalendar('Main')] }

test('a phone at #/maps lands on the workspace, with its tab bar and no group of spaces @smoke', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await seedWorkspace(page, PHONE_SEED, { url: '/#/maps' })
  await expect(page).toHaveURL(/#\/$/)
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible()
  await expect(group(page)).toHaveCount(0)
  await expect(settingsGear(page)).toHaveCount(0)
  await expect(mapsPage(page)).toHaveCount(0)
})
