import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapLink, MapNode } from '../src/models/maps/map-doc'

/**
 * Presenting and exporting a map (Maps phase 8, board 5) in a real browser:
 * Collapse all / Expand all in both drawings (one quiet write, no undo step, and
 * no part wandering off over fold / unfold cycles), typing into a part with
 * the rest folded, Copy as text (and pasting it back into a new map), Save
 * picture (a PNG, light while the app is dark) and Print (only the map, light,
 * one page from the canvas). Also run against the built app (`PW_PREVIEW=1`).
 */

const AT = new Date('2026-12-01T09:00:00.000Z')
const PREVIEW = process.env.PW_PREVIEW === '1'

const KINDS = [
  { id: 1, name: 'Question', icon: 'question', color: '#5b8def', sortOrder: 0 },
  { id: 2, name: 'Option', icon: 'option', color: '#9a9a9a', sortOrder: 1 },
  { id: 3, name: 'For', icon: 'for', color: '#4fb286', sortOrder: 2 },
  { id: 4, name: 'Against', icon: 'against', color: '#e07a9a', sortOrder: 3 },
  { id: 5, name: 'Risk', icon: 'risk', color: '#e9a23b', sortOrder: 4 },
  { id: 6, name: 'Decision', icon: 'decision', color: '#a78bfa', sortOrder: 5 },
  { id: 7, name: 'Idea', icon: 'idea', color: '#7ec4bc', sortOrder: 6 },
  { id: 8, name: 'Action', icon: 'action', color: '#9a9a9a', sortOrder: 7 },
]

const part = (id: string, order: number, text: string, x: number, y: number, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId: null, order, role: 'part', text, at: { x, y }, ...extra })
const item = (id: string, parentId: string | null, order: number, text: string, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text, ...extra })

/**
 * The sample: The idea and its question, a sequence with a done task, a
 * choice with For / Against, a loose idea with notes, two in Unsorted, an
 * arrow with a label and a link. `Choice` starts on top of `Ask` (as if
 * `Ask` had grown into it), so the canvas pushes it aside when it opens.
 */
function sample(taskId: number): { nodes: MapNode[]; links: MapLink[] } {
  return {
    nodes: [
      part('ask', 0, 'The idea', 40, 40),
      item('ask1', 'ask', 0, 'Neighbors want a spring fair in the park'),
      item('ask2', 'ask', 1, 'Do we charge for the stalls or keep them all free?', { kindId: 1 }),
      item('ask3', 'ask', 2, 'Who signs the permit?', { kindId: 1 }),
      part('choice', 1, 'Where do we hold it?', 60, 120, { kindId: 1 }),
      { id: 'opt1', parentId: 'choice', order: 0, role: 'part', text: 'The park', kindId: 2 },
      item('opt1a', 'opt1', 0, 'Room for everyone', { kindId: 3 }),
      item('opt1b', 'opt1', 1, 'Needs more helpers than we have', { kindId: 4 }),
      part('plan', 2, 'Getting ready', 520, 40, { steps: true }),
      item('plan1', 'plan', 0, 'Measure the park for the stalls', { taskId }),
      item('plan2', 'plan', 1, 'Draft the plan for the committee'),
      item('plan3', 'plan', 2, 'Pick one place', { kindId: 6 }),
      item('idea', null, 3, 'Could the library lend us chairs?', { at: { x: 560, y: 360 }, kindId: 7, notes: 'Never in the text' }),
      item('u1', null, 4, 'The bakery asked about a stall twice'),
      item('u2', null, 5, 'Is the April date movable?', { kindId: 1 }),
    ],
    links: [
      { id: 'l1', from: 'ask2', to: 'plan2', arrow: true, label: 'decide first' },
      { id: 'l2', from: 'opt1b', to: 'u1', label: 'holds up' },
    ],
  }
}

const EXPECTED_TEXT = [
  'The idea',
  '  - Neighbors want a spring fair in the park',
  '  - Question: Do we charge for the stalls or keep them all free?',
  '      then: Draft the plan for the committee (decide first)',
  '  - Question: Who signs the permit?',
  '',
  'Getting ready',
  '  1. [x] Measure the park for the stalls',
  '  2. Draft the plan for the committee',
  '  3. Decision: Pick one place',
  '',
  'Question: Where do we hold it?',
  '  Option: The park',
  '    + Room for everyone',
  '    – Needs more helpers than we have',
  '        see also: The bakery asked about a stall twice (holds up)',
  '',
  '- Idea: Could the library lend us chairs?',
  '',
  'Unsorted',
  '  - The bakery asked about a stall twice',
  '      see also: Needs more helpers than we have (holds up)',
  '  - Question: Is the April date movable?',
  '',
].join('\n')

async function openSample(page: Page, view: 'canvas' | 'outline', { theme = 'dark' }: { theme?: 'dark' | 'light' } = {}): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Measure the park for the stalls', isCompleted: true }], settings: { themeMode: theme } })
  const { todos } = await readStores(page, ['todos'])
  const taskId = todos.find((t) => t.title === 'Measure the park for the stalls')?.id as number
  const { nodes, links } = sample(taskId)
  const row: MapDoc & { id: number } = { id: 1, name: 'Spring fair', sortOrder: 0, view, nodes, links, createdAt: AT, modifiedAt: AT }
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps: [row], mapKinds: KINDS } })
  await page.evaluate(() => {
    localStorage.removeItem('todo2-maps-open-map')
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator(view === 'canvas' ? '[data-map-canvas]' : '[data-map-outline]').first().waitFor()
}

async function storedMap(page: Page, id = 1): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === id) as unknown as MapDoc
}
const poll = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })
const places = async (page: Page) => Object.fromEntries((await storedMap(page)).nodes.filter((n) => n.at).map((n) => [n.id, n.at]))
const foldedIds = async (page: Page) => (await storedMap(page)).nodes.filter((n) => n.folded).map((n) => n.id).sort()
const foldAll = (page: Page) => page.locator('[data-map-fold-all]')

/** The undo steps on the stack (the store, read through the dev server's modules). */
async function undoDepth(page: Page): Promise<number | null> {
  if (PREVIEW) return null
  return page.evaluate(async () => {
    const mod = (await import(/* @vite-ignore */ '/src/stores/undo-store.ts' as string)) as { useUndoStore: { getState: () => { undoStack: unknown[] } } }
    return mod.useUndoStore.getState().undoStack.length
  })
}

/** The clipboard's text, its line breaks as written (the OS's clipboard gives CRLF on Windows). */
function readClipboard(): Promise<string> {
  return navigator.clipboard.readText().then((t) => t.replace(/\r\n/g, '\n'))
}

async function tabMenu(page: Page, entry: string): Promise<void> {
  await page.locator('[data-map-tab="1"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: entry }).click()
}

test.describe('Collapse all', () => {
  test('on the canvas: everything folds and reads Expand all, no undo step, and three cycles leave every place as it was', async ({ page }) => {
    await openSample(page, 'canvas')
    // The canvas pushed Choice out from under The idea on opening: a quiet write.
    await poll(async () => (await places(page)).choice?.y ?? 0).toBeGreaterThan(120)
    const settled = await places(page)
    const steps = await undoDepth(page)
    await expect(foldAll(page)).toHaveText('Collapse all')
    for (let cycle = 0; cycle < 3; cycle++) {
      await foldAll(page).click()
      await poll(() => foldedIds(page)).toEqual(['ask', 'choice', 'plan'])
      await expect(foldAll(page)).toHaveText('Expand all')
      await expect(page.locator('[data-canvas-box="ask"] [data-canvas-count]')).toHaveText('3')
      await foldAll(page).click()
      await poll(() => foldedIds(page)).toEqual([])
      await expect(foldAll(page)).toHaveText('Collapse all')
      // Let the canvas measure and settle the opened parts before reading the places.
      await page.waitForFunction(() => document.querySelectorAll('[data-canvas-stack]').length >= 3)
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      expect(await places(page)).toEqual(settled)
    }
    expect(await undoDepth(page)).toBe(steps)
  })

  test('in the outline: Collapse all collapses each part to its line, Expand all opens every line', async ({ page }) => {
    await openSample(page, 'outline')
    await foldAll(page).click()
    await poll(() => foldedIds(page)).toEqual(['ask', 'choice', 'plan'])
    await expect(page.locator('[data-outline-row="ask1"]')).toHaveCount(0)
    await expect(foldAll(page)).toHaveText('Expand all')
    await foldAll(page).click()
    await poll(() => foldedIds(page)).toEqual([])
    await expect(page.locator('[data-outline-row="ask1"]')).toBeVisible()
    await expect(page.locator('[data-outline-row="opt1a"]')).toBeVisible()
  })

  test('with everything folded, a part opened while talking takes a new item; the rest stay folded', async ({ page }) => {
    await openSample(page, 'canvas')
    await foldAll(page).click()
    await poll(() => foldedIds(page)).toEqual(['ask', 'choice', 'plan'])
    await page.locator('[data-canvas-box="ask"] > header button[aria-label="Expand"]').click()
    await poll(() => foldedIds(page)).toEqual(['choice', 'plan'])
    await page.locator('[data-map-node="ask3"] [data-map-words]').click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('CFO wants cost numbers by February')
    await page.keyboard.press('Escape')
    await poll(async () => (await storedMap(page)).nodes.find((n) => n.text === 'CFO wants cost numbers by February')?.parentId).toBe('ask')
    expect(await foldedIds(page)).toEqual(['choice', 'plan'])
  })
})

test.describe('Copy as text', () => {
  test('puts the map on the clipboard as an outline; pasted into a new map’s outline it rebuilds the same branches', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await openSample(page, 'canvas')
    await tabMenu(page, 'Copy as text')
    await expect(page.getByText('Copied “Spring fair” as text')).toBeVisible()
    expect(await page.evaluate(readClipboard)).toBe(EXPECTED_TEXT)

    // A new map, drawn as its outline: the text pasted into its first line (the canvas's blank first part taken back).
    await page.getByRole('button', { name: 'New map' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Pasted back')
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-map-canvas]')).toBeVisible()
    await page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Outline' }).click()
    await page.getByRole('textbox', { name: 'New box' }).click()
    await expect(page.locator('[data-outline-field]:focus')).toHaveCount(1)
    await page.keyboard.press('Control+v')
    const { maps } = await readStores(page, ['maps'])
    const made = maps.find((m) => m.name === 'Pasted back') as unknown as MapDoc | undefined
    expect(made).toBeDefined()
    await poll(async () => (await storedMap(page, made?.id)).nodes.length).toBe(16)
    const doc = await storedMap(page, made?.id)
    const byText = (t: string) => doc.nodes.find((n) => n.text === t)
    expect(byText('The idea')?.role).toBe('part')
    expect(byText('Getting ready')).toMatchObject({ role: 'part', steps: true })
    expect(byText('Where do we hold it?')).toMatchObject({ role: 'part', kindId: 1 })
    expect(byText('The park')).toMatchObject({ role: 'part', kindId: 2, parentId: byText('Where do we hold it?')?.id })
    expect(byText('Room for everyone')?.kindId).toBe(3)
    expect(byText('Needs more helpers than we have')?.kindId).toBe(4)
    expect(byText('Could the library lend us chairs?')).toMatchObject({ role: 'item', parentId: null, kindId: 7 })
    expect(byText('Pick one place')?.kindId).toBe(6)
    expect(byText('Measure the park for the stalls')?.taskId).toBeUndefined()
    const words = (id: string) => doc.nodes.find((n) => n.id === id)?.text
    expect(doc.links.map((l) => [words(l.from), words(l.to), l.arrow ?? false, l.label])).toEqual([
      ['Do we charge for the stalls or keep them all free?', 'Draft the plan for the committee', true, 'decide first'],
      ['Needs more helpers than we have', 'The bakery asked about a stall twice', false, 'holds up'],
    ])
    // Its text reads as the first map's, but for the task's box and Unsorted (now a part of that name).
    await tabMenuOf(page, made?.id ?? 0, 'Copy as text')
    await expect.poll(() => page.evaluate(readClipboard)).toBe(EXPECTED_TEXT.replace('[x] ', ''))
  })
})

async function tabMenuOf(page: Page, id: number, entry: string): Promise<void> {
  await page.locator(`[data-map-tab="${id}"]`).click({ button: 'right' })
  await page.getByRole('menuitem', { name: entry }).click()
}

/** The PNG's size and the colors at a few places, drawn in the page from the file's bytes. */
async function readPng(page: Page, path: string): Promise<{ width: number; height: number; corner: number[]; darkShare: number }> {
  const b64 = readFileSync(path).toString('base64')
  return page.evaluate(async (data) => {
    const img = new Image()
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = `data:image/png;base64,${data}` })
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no 2d')
    ctx.drawImage(img, 0, 0)
    const all = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    let dark = 0
    for (let i = 0; i < all.length; i += 4 * 7) if ((all[i] ?? 255) < 90 && (all[i + 1] ?? 255) < 90 && (all[i + 2] ?? 255) < 90) dark++
    return { width: canvas.width, height: canvas.height, corner: Array.from(ctx.getImageData(4, 4, 1, 1).data), darkShare: dark / (all.length / (4 * 7)) }
  }, b64)
}

test.describe('Save picture', () => {
  test('downloads the whole map as a PNG named after it, dark text on white while the app is dark', async ({ page }, info) => {
    await openSample(page, 'canvas')
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
    const download = page.waitForEvent('download')
    await tabMenu(page, 'Save picture')
    const file = await download
    expect(file.suggestedFilename()).toBe('Spring fair.png')
    const path = info.outputPath('picture.png')
    await file.saveAs(path)
    const bytes = readFileSync(path)
    expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG')
    expect(bytes.length).toBeGreaterThan(20_000)
    const png = await readPng(page, path)
    // At twice its size: wider than the parts it holds, the strip beside them.
    expect(png.width).toBeGreaterThan(1600)
    expect(png.height).toBeGreaterThan(500)
    expect(png.corner.slice(0, 3)).toEqual([255, 255, 255])
    expect(png.darkShare).toBeGreaterThan(0.002)
    await expect(page.getByText('Downloading Spring fair.png — check your Downloads folder.')).toBeVisible()
    // Nothing of the drawing is left on the page.
    await expect(page.locator('[data-map-export]')).toHaveCount(0)
  })

  test('from the outline too: the picture is the canvas’s', async ({ page }, info) => {
    await openSample(page, 'outline')
    const download = page.waitForEvent('download')
    await tabMenu(page, 'Save picture')
    const path = info.outputPath('outline-picture.png')
    await (await download).saveAs(path)
    const png = await readPng(page, path)
    expect(png.width).toBeGreaterThan(1600)
    expect(png.corner.slice(0, 3)).toEqual([255, 255, 255])
  })
})

/** Print, with the browser's own dialog stood in for: `window.print()` fires `beforeprint`, and the spec ends it. */
async function standInPrint(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.print = () => { window.dispatchEvent(new Event('beforeprint')) }
  })
}

const pdfPages = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length

test.describe('Print', () => {
  test('from the canvas: only the map, light, the app’s chrome hidden, on one page', async ({ page }, info) => {
    await openSample(page, 'canvas')
    await standInPrint(page)
    await tabMenu(page, 'Print / Save as PDF…')
    const root = page.locator('[data-map-print]')
    await expect(root.locator('[data-map-export]')).toHaveCount(1)
    await page.emulateMedia({ media: 'print' })
    await expect(root).toBeVisible()
    await expect(page.locator('[data-map-canvas]')).toBeHidden()
    await expect(page.locator('header[aria-label="Maps"]')).toBeHidden()
    expect(await root.locator('[data-map-export]').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)')
    expect(await root.locator('[data-map-node="ask1"]').evaluate((el) => getComputedStyle(el).color)).not.toBe('rgb(255, 255, 255)')
    const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true, path: info.outputPath('canvas.pdf') })
    expect(pdfPages(pdf)).toBe(1)
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
    await page.emulateMedia({ media: 'screen' })
    await expect(root).toHaveCount(0)
    await expect(page.locator('[data-map-canvas]')).toBeVisible()
  })

  test('from the outline: the outline as a document, every line, light', async ({ page }, info) => {
    await openSample(page, 'outline')
    await foldAll(page).click()
    await standInPrint(page)
    await page.keyboard.press('Control+k')
    await page.getByRole('combobox').fill('Print Map')
    await page.keyboard.press('Enter')
    const doc = page.locator('[data-map-print] [data-map-print-outline]')
    await expect(doc).toHaveCount(1)
    await page.emulateMedia({ media: 'print' })
    await expect(doc).toBeVisible()
    await expect(page.locator('[data-map-outline]')).toBeHidden()
    // Folded on screen, printed whole.
    await expect(doc.getByText('Room for everyone')).toBeVisible()
    await expect(doc.locator('h1')).toHaveText('Spring fair')
    expect(await doc.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)')
    const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true, path: info.outputPath('outline.pdf') })
    expect(pdfPages(pdf)).toBeGreaterThanOrEqual(1)
    expect(pdfPages(pdf)).toBeLessThanOrEqual(2)
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
    await expect(doc).toHaveCount(0)
  })
})
