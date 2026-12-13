import { expect, type Locator, type Page } from '@playwright/test'
import { readStores, writeStores } from './db'
import { seedTaskList } from './workspace'
import type { MapDoc, MapGridColumn, MapNode } from '../../src/models/maps/map-doc'

/**
 * One map holding one box shown as a table, for the specs of a table's
 * options, colors and sorting: the table is the box `Crates`, with two boxes
 * inside it (`Cold`, `Dry`) and one row outside them. A node's id is its
 * text.
 */

const AT = new Date('2026-12-01T09:00:00.000Z')

export const TABLE = 'Crates'

export const tableItem = (id: string, parentId: string, order: number, cells?: Record<string, string>, extra: Partial<MapNode> = {}): MapNode =>
  ({ id, parentId, order, role: 'item', text: id, ...(cells ? { cells } : {}), ...extra })

export const tableBox = (id: string, parentId: string, order: number, cells?: Record<string, string>): MapNode =>
  ({ id, parentId, order, role: 'part', text: id, ...(cells ? { cells } : {}) })

/** The table's box with `columns`, then `rows` (the nodes under it). */
export function tableNodes(columns: MapGridColumn[], rows: MapNode[]): MapNode[] {
  return [{ id: TABLE, parentId: null, order: 0, role: 'part', text: TABLE, at: { x: 60, y: 40 }, form: 'grid', columns }, ...rows]
}

/**
 * Opens the map holding `nodes`. With `tasks`, those tasks are seeded first
 * and `nodes` is called with a lookup of each one's id by its title, for the
 * items that are tasks.
 */
export async function openTableMap(
  page: Page,
  given: MapNode[] | ((taskId: (title: string) => number) => MapNode[]),
  tasks: Array<{ title: string; isCompleted?: boolean }> = [],
): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await seedTaskList(page, { tasks })
  const todos = tasks.length > 0 ? (await readStores(page, ['todos'])).todos ?? [] : []
  const nodes = typeof given === 'function' ? given((title) => Number(todos.find((t) => t.title === title)?.id)) : given
  await writeStores(page, {
    clear: ['maps', 'mapKinds'],
    add: { maps: [{ id: 1, name: 'Store', sortOrder: 0, view: 'canvas', nodes, links: [], createdAt: AT, modifiedAt: AT }] },
  })
  await page.evaluate(() => {
    for (let i = 1; i < 10; i++) localStorage.setItem(`todo2-maps-view-${i}`, '{"x":0,"y":0,"zoom":1}')
    localStorage.removeItem('todo2-maps-open-map')
  })
  await page.goto('/#/maps')
  await page.reload()
  await page.locator('[data-map-canvas]').waitFor()
}

export async function storedMap(page: Page): Promise<MapDoc> {
  const { maps } = await readStores(page, ['maps'])
  return maps?.find((m) => m.id === 1) as unknown as MapDoc
}

export const stored = <T>(fn: () => Promise<T>) => expect.poll(fn, { timeout: 10_000 })

export const nodeOf = async (page: Page, id: string) => (await storedMap(page)).nodes.find((n) => n.id === id)
export const cellsOf = async (page: Page, id: string) => (await nodeOf(page, id))?.cells ?? {}
export const columnOf = async (page: Page, columnId: string) => (await nodeOf(page, TABLE))?.columns?.find((c) => c.id === columnId)

/** The ids under `parentId` as stored, in order. */
export async function storedUnder(page: Page, parentId: string): Promise<string[]> {
  return (await storedMap(page)).nodes.filter((n) => n.parentId === parentId).sort((a, b) => a.order - b.order).map((n) => n.id)
}

export const grid = (page: Page): Locator => page.locator(`[data-grid="${TABLE}"]`)
export const cell = (page: Page, row: string, columnId: string): Locator => page.locator(`tr[data-grid-row="${row}"] > td[data-grid-cell="c:${columnId}"]`)

/** The table's rows as drawn, top to bottom. */
export const drawnRows = (page: Page): Promise<string[]> =>
  grid(page).locator('tr[data-grid-row]').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-grid-row') ?? ''))

/** Opens the menu of column `name` by its header's button; with `entry`, picks it. */
export async function columnMenu(page: Page, name: string, entry?: string): Promise<void> {
  await grid(page).getByRole('button', { name: `Column ${name}`, exact: true }).click()
  await expect(page.getByRole('menu', { name: 'Column' })).toBeVisible()
  if (entry) await page.getByRole('menuitem', { name: entry, exact: true }).click()
}

/** The entries of the open menu, as written. */
export const menuEntries = (page: Page): Promise<string[]> => page.getByRole('menu').getByRole('menuitem').allTextContents()
