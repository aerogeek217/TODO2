import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc } from '../src/models/maps/map-doc'

/**
 * A map's own icon and color, as a layout's, in a real browser: the tab's
 * menu's Name, icon and color… opens the dialog with the name, the app's
 * icon picker and the app's color picker, in the layout dialog's order; a
 * line icon, an emoji and a color are drawn on the tab (the open tab glows
 * in the color, its icon in it); the change is one undo step; a reload
 * keeps it; Duplicate map… starts from the map's values and carries them;
 * a map that never had one draws the map glyph in the accent.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

async function openMaps(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }] })
  const map = (id: number, name: string, sortOrder: number): MapDoc & { id: number } =>
    ({ id, name, sortOrder, view: 'canvas', nodes: [], links: [], createdAt: AT, modifiedAt: AT })
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps: [map(1, 'Spring fair', 0), map(2, 'Garden', 1)], mapKinds: [] } })
  await page.evaluate(() => {
    localStorage.setItem('todo2-maps-open-map', '1')
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
}

async function storedMaps(page: Page): Promise<MapDoc[]> {
  const { maps } = await readStores(page, ['maps'])
  return (maps ?? []) as unknown as MapDoc[]
}

const tab = (page: Page, id: number) => page.locator(`[data-map-tab="${id}"]`)
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Name, icon and color' })

async function openLookDialog(page: Page, id: number): Promise<void> {
  await tab(page, id).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Name, icon and color…' }).click()
  await expect(dialog(page)).toBeVisible()
}

test('Name, icon and color…: a name, a line icon, an emoji and a color on the tab; one undo step; kept across a reload; carried by a duplicate', async ({ page }) => {
  await openMaps(page)
  // Never picked: the map glyph, in the accent on the open tab.
  await expect(tab(page, 1).locator('[data-map-tab-icon] svg')).toBeVisible()
  await expect(tab(page, 1)).toHaveAttribute('data-map-hue', 'none')

  await openLookDialog(page, 1)
  // The layout dialog's fields, in its order: Name, Icon, then the color (None and the app's picker).
  await expect(dialog(page).getByRole('textbox', { name: 'Name' })).toBeFocused()
  await expect(dialog(page).getByRole('button', { name: 'Icon: Map icon (the default). Change' })).toBeVisible()
  await expect(dialog(page).getByRole('group', { name: 'Color' })).toBeVisible()
  await expect(dialog(page).getByRole('radio', { name: 'None (the accent)' })).toBeChecked()
  await expect(dialog(page).getByRole('radiogroup', { name: 'Preset colors' })).toBeVisible()

  await page.keyboard.press('Control+a')
  await page.keyboard.type('Fair day')
  await dialog(page).getByRole('button', { name: /^Icon: / }).click()
  const picker = page.getByRole('dialog', { name: 'Icon of “Fair day”' })
  await picker.getByRole('button', { name: 'Flag', exact: true }).click()
  await expect(picker).toBeHidden()
  await dialog(page).getByRole('radio', { name: 'Green' }).check()
  await dialog(page).getByRole('button', { name: 'Apply' }).click()
  await expect(dialog(page)).toBeHidden()

  await expect.poll(async () => (await storedMaps(page)).find((m) => m.id === 1)).toMatchObject({ name: 'Fair day', icon: { kind: 'line', key: 'flag' }, hue: 'green' })
  await expect(tab(page, 1)).toHaveText(/Fair day/)
  await expect(tab(page, 1)).toHaveAttribute('data-map-hue', 'green')
  // The open tab's icon is drawn in the color (the dark theme's green), as a layout's tab draws its hue.
  await expect(tab(page, 1).locator('[data-map-tab-icon]')).toHaveCSS('color', 'rgb(79, 178, 134)')

  // An emoji, from the OS panel (typed into the picker's field), and a custom color.
  await openLookDialog(page, 1)
  await dialog(page).getByRole('button', { name: /^Icon: / }).click()
  const again = page.getByRole('dialog', { name: 'Icon of “Fair day”' })
  await again.getByRole('tab', { name: 'Emoji' }).click()
  await expect(again.getByRole('textbox', { name: 'Emoji' })).toBeFocused()
  await page.keyboard.insertText('🎪')
  await page.keyboard.press('Escape')
  await expect(again).toBeHidden()
  await dialog(page).locator('[data-hue-custom] input[type="text"]').fill('3a7d44')
  await dialog(page).getByRole('button', { name: 'Apply' }).click()
  await expect.poll(async () => (await storedMaps(page)).find((m) => m.id === 1)).toMatchObject({ icon: { kind: 'emoji', emoji: '🎪' }, hue: '#3a7d44' })
  await expect(tab(page, 1).locator('[data-app-icon="emoji-muted"]')).toContainText('🎪')
  await expect(tab(page, 1)).toHaveAttribute('data-map-hue', 'custom')

  // One undo step: the flag and green back.
  await page.getByRole('region', { name: 'Maps' }).focus()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedMaps(page)).find((m) => m.id === 1)).toMatchObject({ icon: { kind: 'line', key: 'flag' }, hue: 'green' })

  // Kept across a reload.
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  await expect(tab(page, 1)).toHaveAttribute('data-map-hue', 'green')
  await expect(tab(page, 1).locator('[data-map-tab-icon] [data-app-icon]')).toBeVisible()

  // Duplicate map… starts from its values and carries them.
  await tab(page, 1).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Duplicate map…' }).click()
  const dup = page.getByRole('dialog', { name: 'Duplicate map' })
  await expect(dup.getByRole('radio', { name: 'Green' })).toBeChecked()
  await expect(dup.getByRole('button', { name: 'Icon: Flag icon. Change' })).toBeVisible()
  await dup.getByRole('button', { name: 'Duplicate' }).click()
  await expect.poll(async () => (await storedMaps(page)).find((m) => m.name === 'Fair day copy')).toMatchObject({ icon: { kind: 'line', key: 'flag' }, hue: 'green' })

  // The other map, never given one, still draws the map glyph.
  await expect(tab(page, 2).locator('[data-map-tab-icon] svg')).toBeVisible()
  await expect(tab(page, 2)).toHaveAttribute('data-map-hue', 'none')
})

test('No icon leaves the tab with its name alone; New map… gives a new map its icon and color', async ({ page }) => {
  await openMaps(page)
  await openLookDialog(page, 2)
  await dialog(page).getByRole('button', { name: /^Icon: / }).click()
  await page.getByRole('dialog', { name: 'Icon of “Garden”' }).getByRole('button', { name: 'No icon' }).click()
  await dialog(page).getByRole('button', { name: 'Apply' }).click()
  await expect.poll(async () => (await storedMaps(page)).find((m) => m.id === 2)?.icon).toEqual({ kind: 'none' })
  await expect(tab(page, 2).locator('[data-map-tab-icon]')).toHaveCount(0)

  await page.getByRole('button', { name: 'New map' }).click()
  const fresh = page.getByRole('dialog', { name: 'New map' })
  await fresh.getByRole('textbox', { name: 'Name' }).fill('Picnic')
  await fresh.getByRole('radio', { name: 'Rose' }).check()
  await fresh.getByRole('button', { name: 'Create map' }).click()
  await expect.poll(async () => (await storedMaps(page)).find((m) => m.name === 'Picnic')?.hue).toBe('rose')
})
