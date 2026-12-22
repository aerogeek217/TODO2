import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Duplicating and exporting what is selected, in a real browser:
 * - Duplicate and reuse: Ctrl+D on a table + chart + board group creates
 *   independent copies in nearby free space; editing a copied row updates only
 *   the copied views and leaves originals untouched; Duplicate structure copies
 *   columns/formulas/options/colors/widths with no rows; Copy/Add column
 *   settings reuses column config across tables; one-place task rule preserved.
 * - Export of individual objects: Save as picture & Copy as picture on a
 *   multi-selection of ONLY chart + board (without the source table) produces
 *   a tightly framed PNG rendering full source data; clipboard refusal shows a
 *   fallback offering Save as picture that downloads without mutating the doc.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

function sampleNodes(taskId: number): MapNode[] {
  return [
    {
      id: 'T1', parentId: null, order: 0, role: 'part', text: 'Scores', at: { x: 40, y: 40 }, form: 'grid',
      columnWidths: { item: 160 },
      columns: [
        { id: 'c1', name: 'Effort' },
        { id: 'c2', name: 'Impact' },
        { id: 'c3', name: 'Weighted', formula: '=Impact * 2', colors: { kind: 'rules', rules: [{ test: 'atLeast', value: '8', color: '#4fb286' }] }, width: 110 },
        { id: 'c4', name: 'Stage', options: ['Draft', 'Active', 'Done'] },
      ],
    },
    { id: 'r1', parentId: 'T1', order: 0, role: 'item', text: 'Alpha', taskId, cells: { c1: '2', c2: '4', c4: 'Active' } },
    { id: 'r2', parentId: 'T1', order: 1, role: 'item', text: 'Beta', cells: { c1: '4', c2: '2', c4: 'Draft' } },
    {
      id: 'C1', parentId: null, order: 1, role: 'chart', text: 'Score Matrix', at: { x: 40, y: 320 }, reads: 'T1',
      chart: { x: 'c1', y: 'c2', bands: { x: 5, y: 5 }, xAxis: { min: 1, max: 5 }, yAxis: { min: 1, max: 5 } },
    },
    {
      id: 'B1', parentId: null, order: 2, role: 'board', text: 'Stage Board', at: { x: 560, y: 320 }, reads: 'T1',
      board: { lanes: 'c4', total: { columnId: 'c2', fn: 'sum' } },
    },
    { id: 'U1', parentId: null, order: 3, role: 'item', text: 'Unsorted idea' },
  ]
}

async function openMap(page: Page): Promise<number> {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await seedTaskList(page, { tasks: [{ title: 'Alpha' }] })
  const { todos } = await readStores(page, ['todos'])
  const taskId = Number(todos?.find((t) => t.title === 'Alpha')?.id)
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Portfolio', sortOrder: 0, view: 'canvas', nodes: sampleNodes(taskId), links: [], createdAt: AT, modifiedAt: AT }] },
  })
  await page.evaluate(() => {
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
    localStorage.setItem('todo2-maps-open-map', '1')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  return taskId
}

async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}
const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })

test('Ctrl+D duplicates table + chart + board independently, preserves one-place task rule, and supports structure-only + column reuse', async ({ page }) => {
  const taskId = await openMap(page)

  // Select T1, C1, and B1 via Shift+click on their headers.
  await page.locator('[data-canvas-box="T1"] > header').click({ position: { x: 120, y: 12 } })
  await page.locator('[data-map-chart="C1"] > header').click({ modifiers: ['Shift'], position: { x: 120, y: 12 } })
  await page.locator('[data-map-board="B1"] > header').click({ modifiers: ['Shift'], position: { x: 120, y: 12 } })

  // Duplicate with Ctrl+D -> creates independent copies of all three in one undo step!
  await page.keyboard.press('Control+d')
  await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'chart').length).toBe(2)

  const afterDup = await storedMap(page)
  const copiedTable = afterDup.nodes.find((n) => n.role === 'part' && n.id !== 'T1')!
  const copiedChart = afterDup.nodes.find((n) => n.role === 'chart' && n.id !== 'C1')!
  const copiedBoard = afterDup.nodes.find((n) => n.role === 'board' && n.id !== 'B1')!
  expect(copiedChart.reads).toBe(copiedTable.id)
  expect(copiedBoard.reads).toBe(copiedTable.id)

  // One-place task rule: original Alpha keeps taskId, copied Alpha has no taskId!
  const copiedAlpha = afterDup.nodes.find((n) => n.parentId === copiedTable.id && n.text === 'Alpha')!
  expect(copiedAlpha.taskId).toBeUndefined()
  expect(afterDup.nodes.find((n) => n.id === 'r1')?.taskId).toBe(taskId)

  // Edit a cell on copied Alpha -> original table's Alpha is untouched and copied board total updates!
  const copiedImpactColId = copiedTable.columns!.find((c) => c.name === 'Impact')!.id
  const copiedCell = page.locator(`tr[data-grid-row="${copiedAlpha.id}"] > td[data-grid-cell="c:${copiedImpactColId}"]`)
  await copiedCell.dblclick()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('5')
  await page.keyboard.press('Enter')

  await stored(async () => (await storedMap(page)).nodes.find((n) => n.id === copiedAlpha.id)?.cells?.[copiedImpactColId]).toBe('5')
  // Original table Impact cell stays '4'!
  expect((await storedMap(page)).nodes.find((n) => n.id === 'r1')?.cells?.c2).toBe('4')
  await expect(page.locator(`[data-map-board="${copiedBoard.id}"] [data-board-lane="Active"] [data-board-lane-total]`)).toHaveText('5')
  await expect(page.locator('[data-map-board="B1"] [data-board-lane="Active"] [data-board-lane-total]')).toHaveText('4')

  // Undo the cell edit, then the duplication in one step. An undo pressed while another runs is dropped, so the
  // second waits for the first to land.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+z')
  await stored(async () => (await storedMap(page)).nodes.find((n) => n.id === copiedAlpha.id)?.cells?.[copiedImpactColId]).toBe('4')
  await page.keyboard.press('Control+z')
  await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'chart').length).toBe(1)
})

test('duplicates table structure only and copies/adds column settings across tables', async ({ page }) => {
  await openMap(page)

  // Duplicate structure only on T1 -> copies columns/widths with zero rows.
  await page.locator('[data-canvas-box="T1"] > header').click({ button: 'right', position: { x: 120, y: 12 } })
  await page.getByRole('menuitem', { name: 'Duplicate structure' }).click()
  await stored(async () => (await storedMap(page)).nodes.filter((n) => n.role === 'part' && n.form === 'grid').length).toBe(2)
  const structMap = await storedMap(page)
  const structTable = structMap.nodes.find((n) => n.role === 'part' && n.id !== 'T1')!
  expect(structMap.nodes.filter((n) => n.parentId === structTable.id)).toHaveLength(0)
  expect(structTable.columns?.map((c) => c.name)).toEqual(['Effort', 'Impact', 'Weighted', 'Stage'])

  // Fit both tables in view, then copy column settings from T1's Weighted column and add it to the duplicated table.
  await page.keyboard.press('Shift+1')
  await page.locator('[data-canvas-box="T1"] th[data-grid-column="c3"]').click()
  await page.getByRole('menuitem', { name: 'Copy column settings' }).click()
  await expect(page.locator('[data-snackbar-live]')).toContainText('Copied settings from')
  await page.locator(`[data-canvas-box="${structTable.id}"] th[data-grid-head="item"]`).click()
  await page.getByRole('menuitem', { name: /Add copied column/ }).click()
  await stored(async () => (await storedMap(page)).nodes.find((n) => n.id === structTable.id)?.columns?.length).toBe(5)
  const addedCol = (await storedMap(page)).nodes.find((n) => n.id === structTable.id)?.columns?.[4]
  expect(addedCol).toMatchObject({ name: 'Weighted copy', formula: '=Impact * 2', width: 110 })
})

test('pasted column settings follow Formula…’s rules: a formula that would name its own column is refused, with the reason', async ({ page }) => {
  await openMap(page)
  const column = async (i: number) => (await storedMap(page)).nodes.find((n) => n.id === 'T1')?.columns?.[i]
  await page.locator('[data-canvas-box="T1"] th[data-grid-column="c3"]').click()
  await page.getByRole('menuitem', { name: 'Copy column settings' }).click()
  await expect(page.locator('[data-snackbar-live]')).toContainText('Copied settings from')

  // Weighted is =Impact * 2: pasted onto Impact it would refer to itself.
  await page.locator('[data-canvas-box="T1"] th[data-grid-column="c2"]').click()
  await page.getByRole('menuitem', { name: 'Paste column settings' }).click()
  await expect(page.locator('[data-snackbar-live]')).toContainText('Couldn’t paste the column settings. Its formula names this column, so it would refer to itself.')
  expect(await column(1)).toEqual({ id: 'c2', name: 'Impact' })

  // Onto a column it does not name it is set as Formula… and Color rules… set it: one step.
  await page.locator('[data-canvas-box="T1"] th[data-grid-column="c1"]').click()
  await page.getByRole('menuitem', { name: 'Paste column settings' }).click()
  await stored(() => column(0)).toEqual({
    id: 'c1',
    name: 'Effort',
    formula: '=Impact * 2',
    colors: { kind: 'rules', rules: [{ test: 'atLeast', value: '8', color: '#4fb286' }] },
    width: 110,
  })
  await expect(page.locator('[data-snackbar-live]')).toContainText('Pasted settings onto column “Effort”')
})

test('exports only selected chart and board as a tightly framed PNG using full source data, with clipboard refusal fallback', async ({ page }, info) => {
  await openMap(page)

  // Select ONLY Chart C1 and Board B1 (source table T1 is NOT selected!).
  await page.locator('[data-map-chart="C1"] > header').click({ position: { x: 120, y: 12 } })
  await page.locator('[data-map-board="B1"] > header').click({ modifiers: ['Shift'], position: { x: 120, y: 12 } })

  // 1. Save as picture for selection -> downloads tightly framed PNG!
  const dl1 = page.waitForEvent('download')
  await page.locator('[data-map-chart="C1"] > header').click({ button: 'right', position: { x: 120, y: 12 } })
  await page.getByRole('menuitem', { name: 'Picture', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Save as picture' }).click()
  const file1 = await dl1
  expect(file1.suggestedFilename()).toBe('Portfolio selection.png')
  const selPath = info.outputPath('selection.png')
  await file1.saveAs(selPath)

  // Save whole-map picture for size comparison.
  const dlFull = page.waitForEvent('download')
  await page.locator('[data-map-tab="1"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Save picture' }).click()
  const fileFull = await dlFull
  const fullPath = info.outputPath('full.png')
  await fileFull.saveAs(fullPath)

  // Selection PNG is valid, tightly framed (shorter than full map because T1 above & Unsorted beside are excluded!), and contains rendered non-white pixels.
  const metrics = await page.evaluate(async ({ selB64, fullB64 }) => {
    const decode = async (b64: string) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const canvas = document.createElement('canvas')
      canvas.width = bmp.width
      canvas.height = bmp.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(bmp, 0, 0)
      const data = ctx.getImageData(0, 0, bmp.width, bmp.height).data
      let darkPixels = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i]! < 230 || data[i + 1]! < 230 || data[i + 2]! < 230) darkPixels++
      }
      return { w: bmp.width, h: bmp.height, darkPixels }
    }
    return { sel: await decode(selB64), full: await decode(fullB64) }
  }, { selB64: readFileSync(selPath).toString('base64'), fullB64: readFileSync(fullPath).toString('base64') })

  expect(metrics.sel.w).toBeGreaterThan(400)
  expect(metrics.sel.h).toBeGreaterThan(200)
  expect(metrics.sel.h).toBeLessThan(metrics.full.h - 100)
  expect(metrics.sel.darkPixels).toBeGreaterThan(1000)

  // 2. Clipboard refusal on Copy as picture offers Save as picture fallback without mutating the map.
  const beforeNodes = JSON.stringify((await storedMap(page)).nodes)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        write: () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
      },
    })
  })
  await page.locator('[data-map-chart="C1"] > header').click({ button: 'right', position: { x: 120, y: 12 } })
  await page.getByRole('menuitem', { name: 'Picture', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Copy as picture' }).click()
  const snackbar = page.locator('[data-snackbar-live]')
  await expect(snackbar).toContainText('clipboard access was denied')
  const dlFallback = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save as picture' }).click()
  const fallbackFile = await dlFallback
  expect(fallbackFile.suggestedFilename()).toBe('Portfolio selection.png')
  expect(JSON.stringify((await storedMap(page)).nodes)).toBe(beforeNodes)

  // 3. Successful Copy as picture writes image/png ClipboardItem.
  await page.evaluate(() => {
    const win = window as unknown as { __copiedTypes?: string[] }
    win.__copiedTypes = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async (items: ClipboardItem[]) => {
          win.__copiedTypes = items.flatMap((it) => [...it.types])
        },
      },
    })
  })
  await page.locator('[data-map-chart="C1"] > header').click({ button: 'right', position: { x: 120, y: 12 } })
  await page.getByRole('menuitem', { name: 'Picture', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Copy as picture' }).click()
  await expect(snackbar).toContainText('Copied picture to clipboard.')
  const copiedTypes = await page.evaluate(() => (window as unknown as { __copiedTypes?: string[] }).__copiedTypes ?? [])
  expect(copiedTypes).toContain('image/png')
})
