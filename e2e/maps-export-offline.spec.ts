import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { seedTaskList } from './fixtures/workspace'
import type { MapDoc, MapNode } from '../src/models/maps/map-doc'

/**
 * Save picture and Print in the offline single file (`todo2.html`, opened
 * from disk under its own policy: deny by default, `data:` images and fonts
 * only): the picture is a light PNG, drawn with nothing requested and no
 * policy broken; the print shows only the map, light, on one page. Built to
 * a temp folder, as `built-csp.spec.ts` does, so `dist/` is never touched.
 */

test.describe.configure({ mode: 'serial' })

const ROOT = resolve(import.meta.dirname, '..')
let outDir = ''
let fileUrl = ''

test.beforeAll(async () => {
  test.setTimeout(180_000)
  outDir = mkdtempSync(join(tmpdir(), 'todo2-maps-offline-'))
  const vite = join(dirname(createRequire(import.meta.url).resolve('vite/package.json')), 'bin/vite.js')
  execFileSync(process.execPath, [vite, 'build', '--config', 'vite.config.offline.ts', '--outDir', outDir, '--logLevel', 'error'], { cwd: ROOT, stdio: 'pipe' })
  fileUrl = pathToFileURL(join(outDir, 'todo2.html')).href
})

test.afterAll(() => {
  if (outDir) rmSync(outDir, { recursive: true, force: true })
})

const AT = new Date('2026-12-01T09:00:00.000Z')
const nodes: MapNode[] = [
  { id: 'ask', parentId: null, order: 0, role: 'part', text: 'The idea', at: { x: 40, y: 40 } },
  { id: 'ask1', parentId: 'ask', order: 0, role: 'item', text: 'Neighbors want a spring fair in the park' },
  { id: 'ask2', parentId: 'ask', order: 1, role: 'item', text: 'Who signs the permit?', kindId: 1 },
  { id: 'plan', parentId: null, order: 1, role: 'part', text: 'Getting ready', at: { x: 520, y: 40 }, steps: true, folded: true },
  { id: 'plan1', parentId: 'plan', order: 0, role: 'item', text: 'Draft the plan for the committee' },
  { id: 'u1', parentId: null, order: 2, role: 'item', text: 'The bakery asked twice' },
]

/** Opens the offline file on the sample map, dark; returns the CSP violations and off-machine requests seen. */
async function openOffline(page: Page): Promise<{ violations: () => string[]; remote: () => string[] }> {
  const seen: string[] = []
  const urls: string[] = []
  page.on('console', (msg) => { if (/Content Security Policy/i.test(msg.text())) seen.push(msg.text()) })
  page.on('request', (req) => { urls.push(req.url()) })
  await page.setViewportSize({ width: 1440, height: 900 })
  await seedTaskList(page, { tasks: [{ title: 'Anything' }], settings: { themeMode: 'dark' } }, { url: fileUrl })
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: {
      maps: [{ id: 1, name: 'Offline map', sortOrder: 0, view: 'canvas', nodes, links: [{ id: 'l1', from: 'ask2', to: 'u1', label: 'ask' }], createdAt: AT, modifiedAt: AT } satisfies MapDoc & { id: number }],
      mapKinds: [{ id: 1, name: 'Question', icon: 'question', color: '#5b8def', sortOrder: 0 }],
    },
  })
  await page.goto(`${fileUrl}#/maps`)
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
  const local = (u: string) => ['file:', 'data:', 'blob:', 'about:'].some((s) => u.startsWith(s)) && !(u.startsWith('file:') && new URL(u).host !== '')
  return { violations: () => [...seen], remote: () => urls.filter((u) => !local(u)) }
}

async function tabMenu(page: Page, entry: string): Promise<void> {
  await page.locator('[data-map-tab="1"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: entry }).click()
}

test('Save picture in the offline file: a light PNG, nothing requested, no policy broken', async ({ page }, info) => {
  const watch = await openOffline(page)
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  const download = page.waitForEvent('download')
  await tabMenu(page, 'Save picture')
  const file = await download
  expect(file.suggestedFilename()).toBe('Offline map.png')
  const path = info.outputPath('offline-picture.png')
  await file.saveAs(path)
  const bytes = readFileSync(path)
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG')
  const png = await page.evaluate(async (data) => {
    const img = new Image()
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = `data:image/png;base64,${data}` })
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no 2d')
    ctx.drawImage(img, 0, 0)
    return { width: img.naturalWidth, corner: Array.from(ctx.getImageData(4, 4, 1, 1).data) }
  }, bytes.toString('base64'))
  expect(png.width).toBeGreaterThan(1000)
  expect(png.corner.slice(0, 3)).toEqual([255, 255, 255])
  expect(watch.violations()).toEqual([])
  expect(watch.remote()).toEqual([])
  // Saving a picture writes nothing to the map: what is folded on screen stays folded.
  const { maps } = await readStores(page, ['maps'])
  expect((maps[0] as unknown as MapDoc).nodes.find((n) => n.id === 'plan')?.folded).toBe(true)
})

test('Print in the offline file: only the map, light, on one page', async ({ page }, info) => {
  const watch = await openOffline(page)
  await page.evaluate(() => { window.print = () => { window.dispatchEvent(new Event('beforeprint')) } })
  await tabMenu(page, 'Print / Save as PDF…')
  const root = page.locator('[data-map-print]')
  await expect(root.locator('[data-map-export]')).toHaveCount(1)
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('[data-map-canvas]')).toBeHidden()
  expect(await root.locator('[data-map-export]').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)')
  // Folded on screen, printed whole.
  await expect(root.getByText('Draft the plan for the committee')).toBeVisible()
  const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true, path: info.outputPath('offline.pdf') })
  expect((pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1)
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(root).toHaveCount(0)
  expect(watch.violations()).toEqual([])
  expect(watch.remote()).toEqual([])
})
