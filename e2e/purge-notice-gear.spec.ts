import { expect, test, type Page } from '@playwright/test'
import { seedWorkspace, settingsGear, settingsMark, wsRow } from './fixtures/workspace'
import { purgeDialog } from './fixtures/purge-notice'

/**
 * The purge notice gives the storage status its words (`17 old completed`):
 * on the Settings gear it is a gray mark, the words the gear's tooltip and
 * in its name, so the gear at the top bar's end keeps its width, the group at
 * its start keeps its own, and the bar still never wraps.
 */

const header = (page: Page) => page.locator('header')

/** The bar on one line (40px, nothing past its edges), the group whole at its start, the gear whole at its end and the mark inside it. */
const fit = (page: Page) => header(page).evaluate((el) => {
  const box = el.getBoundingClientRect()
  const parts = [...el.querySelectorAll('button, input')].map((p) => p.getBoundingClientRect()).filter((r) => r.width > 0)
  const gear = el.querySelector<HTMLElement>('[data-testid="settings-button"]')!
  const group = el.querySelector('nav[aria-label="Spaces"]')!.getBoundingClientRect()
  const g = gear.getBoundingClientRect()
  const m = gear.querySelector<HTMLElement>('[data-testid="settings-mark"]')!.getBoundingClientRect()
  return {
    oneLine: box.height === 40 && el.scrollWidth === el.clientWidth
      && parts.every((r) => r.right <= box.right + 0.5 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5),
    groupWhole: group.left === box.left + 8 && group.width === 75 && g.width === 32 && g.right === box.right - 8,
    markInside: m.left >= g.left && m.right <= g.right && m.top >= g.top && m.bottom <= g.bottom,
    fold: el.dataset.fold,
  }
})

/** Two quiet animation frames: the fold's ResizeObserver loop has settled. */
async function settled(page: Page) {
  await header(page).evaluate((el) => new Promise<void>((resolve) => {
    let changed = true
    let quiet = 0
    const resized = new ResizeObserver(() => { changed = true })
    for (const node of [el, ...el.querySelectorAll('[data-fold-part], [data-fold-search], button, input')]) resized.observe(node)
    const mutated = new MutationObserver(() => { changed = true })
    mutated.observe(el, { attributes: true, childList: true, characterData: true, subtree: true })
    const frame = () => {
      quiet = changed ? 0 : quiet + 1
      changed = false
      if (quiet < 2) { requestAnimationFrame(frame); return }
      resized.disconnect()
      mutated.disconnect()
      resolve()
    }
    requestAnimationFrame(frame)
  }))
  return fit(page)
}

test('the gear is marked gray and says "17 old completed" with no dialog at launch; the group and the gear stay whole and the bar on one line from 1600 to 760px', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1600, height: 900 })
  await seedWorkspace(page, {
    people: ['Aisha Rahman', 'Marcus Chen'],
    tags: ['customer'],
    statuses: ['Waiting'],
    listDefinitions: [{ name: 'Team' }],
    settings: { completedRetentionDays: '30' },
    tasks: [
      { title: 'Open task', people: ['Aisha Rahman'] },
      ...Array.from({ length: 17 }, (_, i) => ({ title: `Old done ${i + 1}`, completedInDays: -40 - i })),
      { title: 'Recently done', completedInDays: -2 },
    ],
    layouts: [
      { name: 'Default', columns: [{ id: 'c1', rows: [wsRow({ id: 'k1', tabs: [{ id: 't1', kind: 'lens', listDefIdx: 0 }] })] }] },
      { name: 'Lists from upgrade', columns: [] },
    ],
  })
  const gear = settingsGear(page)
  await expect(gear).toHaveAttribute('data-state', 'purge')
  await expect(gear).toHaveAttribute('data-tooltip', '17 old completed')
  await expect(gear).toHaveAccessibleName('Settings, Storage: 17 old completed')
  await expect(settingsMark(page)).toHaveAttribute('data-tone', 'notice')
  // Gray (the muted text color), not amber: nothing is wrong.
  expect(await settingsMark(page).evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(143, 138, 131)')
  await expect(purgeDialog(page)).toHaveCount(0)

  for (let width = 1600; width >= 760; width -= 40) {
    await page.setViewportSize({ width, height: 900 })
    const s = await settled(page)
    expect(s, `at ${width}px`).toMatchObject({ oneLine: true, groupWhole: true, markInside: true })
  }
})
