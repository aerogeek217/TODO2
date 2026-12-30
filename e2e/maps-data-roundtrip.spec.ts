import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { readStores, writeStores } from './fixtures/db'
import { openSettings, seedTaskList } from './fixtures/workspace'

/**
 * Maps' data in a real browser (Maps phase 2): a map and its kinds, written
 * straight into the database, leave in Settings › Import / Export › Export
 * JSON and come back whole through Import JSON over other data — every
 * node and link, the task an item is, a table and the chart and the board that read it,
 * the dates as dates.
 */

test.use({ viewport: { width: 1280, height: 800 } })

const AT = new Date('2026-12-01T09:00:00.000Z')

/** Export JSON downloads a file and Import JSON opens a file input (no File System Access pickers). */
async function useDownloadAndFileInput(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showSaveFilePicker')
    Reflect.deleteProperty(window, 'showOpenFilePicker')
  })
}

function mapWithTask(taskId: number) {
  return {
    id: 4,
    name: 'Spring fair',
    sortOrder: 0,
    view: 'canvas',
    nodes: [
      { id: 'ask', parentId: null, order: 0, role: 'part', text: 'The idea', at: { x: 28, y: 24 } },
      { id: 'a1', parentId: 'ask', order: 0, role: 'item', text: 'Who signs the permit?', kindId: 1, notes: 'Ask at the next meeting' },
      { id: 'a2', parentId: 'ask', order: 1, role: 'item', text: 'Book the band', taskId },
      { id: 'plan', parentId: null, order: 1, role: 'part', text: 'Getting ready', at: { x: 600, y: 330 }, steps: true, folded: true },
      { id: 'p1', parentId: 'plan', order: 0, role: 'item', text: 'Draft the plan' },
      { id: 'l1', parentId: null, order: 2, role: 'item', text: 'Is the April date movable?' },
      { id: 'stalls', parentId: null, order: 3, role: 'part', text: 'Stalls', at: { x: 28, y: 330 }, form: 'grid', columns: [{ id: 'c1', name: 'Tables' }, { id: 'c2', name: 'Helpers' }, { id: 'c3', name: 'Booked', options: ['Asked', 'Booked'] }] },
      { id: 's1', parentId: 'stalls', order: 0, role: 'item', text: 'Cakes', cells: { c1: '3', c2: '2', c3: 'Asked' } },
      { id: 'sizes', parentId: null, order: 4, role: 'chart', text: 'Stalls by size', at: { x: 28, y: 520 }, reads: 'stalls', chart: { x: 'c1', y: 'c2', bands: { x: 2, y: 2 }, corners: ['Small', '', '', 'Busy'] } },
      { id: 'booking', parentId: null, order: 5, role: 'board', text: 'Stalls booked', at: { x: 600, y: 520 }, reads: 'stalls', board: { lanes: 'c3', rows: 'none' } },
    ],
    links: [
      { id: 'k1', from: 'a1', to: 'l1', label: 'same question' },
      { id: 'k2', from: 'a1', to: 'p1', label: 'decide first', arrow: true },
    ],
    createdAt: AT,
    modifiedAt: AT,
  }
}

const KINDS = [
  { id: 1, name: 'Question', icon: 'question', color: '#5b8def', sortOrder: 0 },
  { id: 2, name: 'Risk', icon: 'risk', color: '#e9a23b', sortOrder: 1 },
]

test('a map and its kinds leave in an export and come back whole through an import', async ({ page }) => {
  await useDownloadAndFileInput(page)
  await seedTaskList(page, { tasks: [{ title: 'Book the band' }] })
  const { todos } = await readStores(page, ['todos'])
  const taskId = todos.find((t) => t.title === 'Book the band')?.id as number
  const map = mapWithTask(taskId)
  await writeStores(page, { clear: ['maps', 'mapKinds'], add: { maps: [map], mapKinds: KINDS } })

  // Export: the file is v93 and holds both tables.
  const settings = await openSettings(page, 'Import / Export')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    settings.getByRole('button', { name: 'Export JSON' }).click(),
  ])
  const exported = readFileSync((await download.path())!, 'utf8')
  const file = JSON.parse(exported) as { __schemaVersion: number; maps: unknown[]; mapKinds: unknown[] }
  expect(file.__schemaVersion).toBe(94)
  expect(file.maps).toHaveLength(1)
  expect(file.mapKinds).toHaveLength(2)

  // The data moves on: the map is changed and a second one added.
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ ...map, name: 'Changed', nodes: [], links: [] }, { ...map, id: 5, name: 'Another' }], mapKinds: [KINDS[1]!] },
  })

  // Import the export over it.
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    settings.getByRole('button', { name: 'Import JSON' }).click(),
  ])
  await chooser.setFiles({ name: 'todo2-backup.json', mimeType: 'application/json', buffer: Buffer.from(exported, 'utf8') })
  const confirm = page.getByRole('dialog', { name: 'Import backup?' })
  await expect(confirm).toBeVisible()
  // No repair: the map is as the app writes it.
  await expect(confirm).not.toContainText('Fixed')
  await confirm.getByRole('button', { name: 'Replace & Import' }).click()
  await expect(settings.getByText(/Imported 1 task/)).toBeVisible()

  // Back as it was: the one map, every node and link, its dates as dates, both kinds (stored before kinds had a
  // meaning: each comes back with its glyph's, now its own).
  const stored = await readStores(page, ['maps', 'mapKinds', 'todos'])
  expect(stored.maps).toEqual([map])
  expect(stored.maps?.[0]?.createdAt).toBeInstanceOf(Date)
  expect(stored.mapKinds).toEqual([{ ...KINDS[0], meaning: 'question' }, { ...KINDS[1], meaning: 'risk' }])
  expect(stored.todos?.map((t) => [t.id, t.title])).toEqual([[taskId, 'Book the band']])

  // And it survives a reload of the app.
  await page.keyboard.press('Escape')
  await page.reload()
  await page.locator('[data-ws-area]').waitFor({ state: 'visible' })
  expect((await readStores(page, ['maps'])).maps).toEqual([map])
})
