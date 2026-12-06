import { afterEach, describe, expect, it } from 'vitest'
import { upgradeV91 } from '../../data/upgrades/v91'
import { CURRENT_DB_VERSION, db } from '../../data/database'
import { SCHEMA_UPGRADES, upgradeDataSet, type DataRow, type DataSet } from '../../data/schema-upgrades'
import { prepareImport, prepareImportText } from '../../data/import-pipeline'
import { SCHEMA_VERSION_KEY } from '../../data/file-version'
import { rowFixes, validateRow } from '../../data/import-validation'
import { restoreFromImportData } from '../../data/restore'
import { buildExportData } from '../../data/export-data'
import type { LayoutBody, LayoutTab } from '../../models/workspace-layout'
import { cell, grid, numberItem, numbersTab } from '../helpers/layout-builders'
import { resetDb } from '../helpers'

/**
 * v91 — no two layouts share a tab id. A layout duplicated by an older build
 * kept its original's tab ids; the later layout (by `id`) gets `<id>-2`,
 * `-3`, … for each tab or Numbers item id an earlier one holds, its cells'
 * `activeTabId` following. The transform's own tests, then the pipeline, the
 * export → restore round trip and the browser database.
 */

type Obj = Record<string, unknown>

const DATE = '2026-12-01T09:00:00.000Z'
const notes = (id: string): LayoutTab => ({ id, kind: 'notes', config: {} })
const layout = (id: number | undefined, body: LayoutBody, extra: Obj = {}): DataRow => ({
  ...(id !== undefined ? { id } : {}), name: `L${id ?? '?'}`, sortOrder: id ?? 0, createdAt: DATE, modifiedAt: DATE, ...body, ...extra,
})
/** The body a duplicate shared with its original: two cells, a Numbers widget of two, the second cell's active tab set. */
const sharedBody = (): LayoutBody => grid([[
  cell('a', [notes('w-1'), notes('w-2')], { activeTabId: 'w-2' }),
  cell('b', [numbersTab('w-n', [numberItem('w-i1'), numberItem('w-i2', 'overdue')]), notes('w-3')], { activeTabId: 'w-n' }),
]])
const bodyOf = (row: DataRow | undefined) => row as unknown as LayoutBody
/** Every tab and item id of a layout row, in reading order. */
const tabIds = (row: DataRow | undefined): string[] => bodyOf(row).cells.flatMap((c) => c.tabs.flatMap((t) => [t.id, ...(t.kind === 'numbers' ? t.config.items.map((i) => i.id) : [])]))
const actives = (row: DataRow | undefined) => bodyOf(row).cells.map((c) => c.activeTabId)

/** A row the current schema takes as it is (no repair). */
function expectClean(row: DataRow | undefined): void {
  expect(validateRow('layouts', row)).toBe(true)
  expect(rowFixes('layouts', row)).toEqual([])
}

describe('v91: registered', () => {
  it('is the current version, its transform registered', () => {
    expect(CURRENT_DB_VERSION).toBeGreaterThanOrEqual(91)
    expect(SCHEMA_UPGRADES.get(91)).toBe(upgradeV91)
  })
})

describe('v91: a layout sharing tab ids with an earlier one', () => {
  it('the later layout’s tabs and items get new ids; the earlier one comes back as the same row', () => {
    const original = layout(1, sharedBody())
    const copy = layout(2, sharedBody())
    const out = upgradeV91({ layouts: [original, copy] }).layouts!
    expect(out[0]).toBe(original)
    expect(tabIds(out[1])).toEqual(['w-1-2', 'w-2-2', 'w-n-2', 'w-i1-2', 'w-i2-2', 'w-3-2'])
    expectClean(out[1])
  })

  it('each cell’s active tab follows its tab', () => {
    const out = upgradeV91({ layouts: [layout(1, sharedBody()), layout(2, sharedBody())] }).layouts!
    expect(actives(out[1])).toEqual(['w-2-2', 'w-n-2'])
    expect(actives(out[0])).toEqual(['w-2', 'w-n'])
  })

  it('a Numbers widget’s items are renamed with it, keeping their configs', () => {
    const out = upgradeV91({ layouts: [layout(1, sharedBody()), layout(2, sharedBody())] }).layouts!
    const widget = bodyOf(out[1]).cells[1]?.tabs[0]
    expect(widget).toEqual(numbersTab('w-n-2', [numberItem('w-i1-2'), numberItem('w-i2-2', 'overdue')]))
  })

  it('only the shared ids are renamed: a tab of the copy’s own keeps its id, and so do the tracks and cells', () => {
    const own = grid([[cell('a', [notes('w-1'), notes('mine')], { activeTabId: 'mine' })]])
    const out = upgradeV91({ layouts: [layout(1, sharedBody()), layout(2, own)] }).layouts!
    expect(tabIds(out[1])).toEqual(['w-1-2', 'mine'])
    expect(actives(out[1])).toEqual(['mine'])
    expect(bodyOf(out[1]).grid).toBe(own.grid)
    expect(bodyOf(out[1]).cells.map((c) => c.id)).toEqual(['a'])
  })

  it('the lowest id keeps its ids, whatever the array order; the output keeps the input’s order', () => {
    const later = layout(7, sharedBody())
    const earlier = layout(3, sharedBody())
    const out = upgradeV91({ layouts: [later, earlier] }).layouts!
    expect(out[1]).toBe(earlier)
    expect(tabIds(out[0])[0]).toBe('w-1-2')
  })

  it('a row without a numeric id comes after those with one, in array order', () => {
    const noId = layout(undefined, sharedBody())
    const textId = layout(undefined, sharedBody(), { id: 'x' })
    const numbered = layout(9, sharedBody())
    const out = upgradeV91({ layouts: [noId, textId, numbered] }).layouts!
    expect(out[2]).toBe(numbered)
    expect(tabIds(out[0])[0]).toBe('w-1-2')
    expect(tabIds(out[1])[0]).toBe('w-1-3')
  })

  it('a duplicate of a duplicate: each later copy numbered past the last', () => {
    const out = upgradeV91({ layouts: [layout(1, sharedBody()), layout(2, sharedBody()), layout(3, sharedBody())] }).layouts!
    expect(tabIds(out[1])[0]).toBe('w-1-2')
    expect(tabIds(out[2])[0]).toBe('w-1-3')
    expect(actives(out[2])).toEqual(['w-2-3', 'w-n-3'])
    expect(new Set(out.flatMap(tabIds)).size).toBe(18)
  })

  it('a new id is numbered past every id any layout row uses (tracks, cells, tabs, items)', () => {
    const other = layout(5, grid([[cell('w-1-2', [notes('w-1-3')])]], { colIds: ['w-1-4'] }))
    const out = upgradeV91({ layouts: [layout(1, sharedBody()), layout(2, sharedBody()), other] }).layouts!
    expect(tabIds(out[1])[0]).toBe('w-1-5')
    expect(out[2]).toBe(other)
  })

  it('one old id is renamed the same wherever it stands in a layout: a tab, an item and the active tab', () => {
    const first = layout(1, grid([[cell('a', [notes('x')])]]))
    const both = layout(2, grid([[cell('a', [numbersTab('x', [numberItem('x')])], { activeTabId: 'x' })]]))
    const out = upgradeV91({ layouts: [first, both] }).layouts!
    const widget = bodyOf(out[1]).cells[0]!
    expect(widget.activeTabId).toBe('x-2')
    expect(tabIds(out[1])).toEqual(['x-2', 'x-2'])
  })

  it('a long id is cut to 90 characters before its number: within the 100 a layout keeps', () => {
    const long = `w-${'a'.repeat(98)}`
    const body = () => grid([[cell('a', [notes(long)], { activeTabId: long })]])
    const out = upgradeV91({ layouts: [layout(1, body()), layout(2, body())] }).layouts!
    expect(tabIds(out[1])[0]).toBe(`${long.slice(0, 90)}-2`)
    expect(actives(out[1])).toEqual([`${long.slice(0, 90)}-2`])
    expectClean(out[1])
  })

  it('ids repeated inside one layout are left for the layout repair', () => {
    const data: DataSet = { layouts: [layout(1, grid([[cell('a', [notes('w'), notes('w')])]]))] }
    expect(upgradeV91(data)).toBe(data)
  })

  it('a cell or track id shared between layouts is not this step’s: nothing changes', () => {
    const data: DataSet = { layouts: [layout(1, grid([[cell('a', [notes('one')])]])), layout(2, grid([[cell('a', [notes('two')])]]))] }
    expect(upgradeV91(data)).toBe(data)
  })

  it('dates and every other field are carried as they are', () => {
    const created = new Date(DATE)
    const copy = layout(2, sharedBody(), { createdAt: created, modifiedAt: DATE, hue: 'teal', lastUsedAt: created })
    const out = upgradeV91({ layouts: [layout(1, sharedBody()), copy] }).layouts![1]!
    expect(out.createdAt).toBe(created)
    expect(out.lastUsedAt).toBe(created)
    expect(out.modifiedAt).toBe(DATE)
    expect(out.hue).toBe('teal')
  })
})

describe('v91: the contract', () => {
  it('pure and idempotent: the input untouched; run again, the same object back', () => {
    const data: DataSet = { layouts: [layout(1, sharedBody()), layout(2, sharedBody()), layout(3, sharedBody())] }
    const before = JSON.parse(JSON.stringify(data)) as DataSet
    const once = upgradeV91(data)
    expect(data).toEqual(before)
    expect(once).not.toBe(data)
    expect(upgradeV91(once)).toBe(once)
  })

  it('no ids shared: the same data back; other tables the same arrays, an untouched cell the same object', () => {
    const todos: DataRow[] = [{ id: 1, uid: 'u1', title: 'Kept', isCompleted: false, sortOrder: 0, createdAt: DATE, modifiedAt: DATE }]
    const settings: DataRow[] = [{ key: 'activeLayoutId', value: '2' }]
    const plain: DataSet = { todos, settings, layouts: [layout(1, grid([[cell('a', [notes('n1')])]])), layout(2, grid([[cell('a', [notes('n2')])]]))] }
    expect(upgradeV91(plain)).toBe(plain)
    const body = grid([[cell('a', [notes('w-1')]), cell('b', [notes('own')])]])
    const out = upgradeV91({ todos, settings, layouts: [layout(1, sharedBody()), layout(2, body)] })
    expect(out.todos).toBe(todos)
    expect(out.settings).toBe(settings)
    expect(bodyOf(out.layouts![1]).cells[1]).toBe(body.cells[1])
  })

  it('tolerates a missing table and malformed rows, cells and tabs', () => {
    const empty: DataSet = {}
    expect(upgradeV91(empty)).toBe(empty)
    const odd: DataSet = {
      layouts: [
        null as unknown as DataRow,
        { id: 2, cells: 'none' },
        { id: 3, cells: [null, { id: 'k', tabs: 'x' }, { id: 'j', tabs: [null, 4, { kind: 'notes' }, { id: 7, kind: 'notes' }] }] },
        { id: 4, grid: 'x', cells: [{ id: 'm', tabs: [{ id: 'n', kind: 'numbers', config: { items: [null, { id: 3 }] } }] }] },
      ],
    }
    expect(upgradeV91(odd)).toBe(odd)
    // A malformed layout among others: the readable parts still count.
    const mixed: DataSet = { layouts: [{ id: 1, cells: [{ tabs: [{ id: 'w-1' }, 'x'] }] }, { id: 2, grid: null, cells: [null, { tabs: [{ id: 'w-1' }] }] }] }
    const out = upgradeV91(mixed).layouts!
    expect(out[0]).toBe(mixed.layouts![0])
    expect((out[1]!.cells as Array<{ tabs: Obj[] } | null>)[1]?.tabs[0]?.id).toBe('w-1-2')
  })
})

/** A v90 file of an original and the copy an older Duplicate layout made of it. */
const v90File = () => ({
  [SCHEMA_VERSION_KEY]: 90,
  todos: [],
  layouts: [layout(1, sharedBody()), layout(2, sharedBody(), { name: 'Copy of L1' })],
  settings: [],
})

describe('v91 through the pipeline', () => {
  it('a v90 file imports with the copy’s tab ids its own, and no warning', () => {
    const result = prepareImport(JSON.parse(JSON.stringify(v90File())))
    if (!result.ok) throw new Error(result.error)
    expect(result.upgraded).toBe(true)
    expect(result.warnings).toEqual([])
    const [a, b] = result.data.layouts
    expect(tabIds(a as unknown as DataRow)).toEqual(['w-1', 'w-2', 'w-n', 'w-i1', 'w-i2', 'w-3'])
    expect(tabIds(b as unknown as DataRow)).toEqual(['w-1-2', 'w-2-2', 'w-n-2', 'w-i1-2', 'w-i2-2', 'w-3-2'])
    expect(b?.cells.map((c) => c.activeTabId)).toEqual(['w-2-2', 'w-n-2'])
  })

  it('the registry runs it from v87 to the current version', () => {
    const chained = upgradeDataSet(JSON.parse(JSON.stringify(v90File())) as DataSet, 87, CURRENT_DB_VERSION)
    expect(tabIds(chained.layouts![1])[0]).toBe('w-1-2')
  })
})

describe('v91 export → restore', () => {
  afterEach(async () => {
    await resetDb()
  })

  it('a restored v90 file exports and restores again as it is', async () => {
    await resetDb()
    const first = prepareImportText(JSON.stringify(v90File()))
    if (!first.ok) throw new Error(first.error)
    await restoreFromImportData(first.data)
    const stored = await db.layouts.toArray()
    expect(stored.map((l) => tabIds(l as unknown as DataRow)[0])).toEqual(['w-1', 'w-1-2'])

    const again = prepareImportText(JSON.stringify(await buildExportData()))
    if (!again.ok) throw new Error(again.error)
    expect(again.sourceVersion).toBe(CURRENT_DB_VERSION)
    expect(again.upgraded).toBe(false)
    expect(again.warnings).toEqual([])
    await resetDb()
    await restoreFromImportData(again.data)
    expect(await db.layouts.toArray()).toEqual(stored)
  })
})

// ── The browser database ────────────────────────────────────────────────────

type IndexSpec = [name: string, keyPath: string | string[], unique?: 'unique']

/** The v87 – v90 stores and indexes (no step since changed a store). */
const STORES: Record<string, { keyPath: string; auto: boolean; indexes: IndexSpec[] }> = {
  backups: { keyPath: 'id', auto: true, indexes: [['createdAt', 'createdAt'], ['trigger', 'trigger']] },
  layouts: { keyPath: 'id', auto: true, indexes: [] },
  listDefinitions: { keyPath: 'id', auto: true, indexes: [['sortOrder', 'sortOrder']] },
  listOrders: { keyPath: 'id', auto: true, indexes: [['[listDefinitionId+todoId]', ['listDefinitionId', 'todoId'], 'unique'], ['listDefinitionId', 'listDefinitionId'], ['todoId', 'todoId']] },
  notes: { keyPath: 'id', auto: true, indexes: [['modifiedAt', 'modifiedAt']] },
  people: { keyPath: 'id', auto: true, indexes: [['name', 'name']] },
  settings: { keyPath: 'key', auto: false, indexes: [] },
  statuses: { keyPath: 'id', auto: true, indexes: [['sortOrder', 'sortOrder']] },
  statusUpdates: { keyPath: 'id', auto: true, indexes: [['date', 'date'], ['todoId', 'todoId']] },
  subtasks: { keyPath: 'id', auto: true, indexes: [['todoId', 'todoId']] },
  tags: { keyPath: 'id', auto: true, indexes: [['name', 'name']] },
  todoEvents: { keyPath: 'id', auto: true, indexes: [['timestamp', 'timestamp'], ['todoId', 'todoId'], ['type', 'type']] },
  todoPeople: { keyPath: 'id', auto: true, indexes: [['personId', 'personId'], ['todoId', 'todoId']] },
  todoTags: { keyPath: 'id', auto: true, indexes: [['tagId', 'tagId'], ['todoId', 'todoId']] },
  todos: { keyPath: 'id', auto: true, indexes: [['dueDate', 'dueDate'], ['isCompleted', 'isCompleted'], ['sortOrder', 'sortOrder'], ['statusId', 'statusId'], ['uid', 'uid', 'unique']] },
}

/** A raw `todo2` database as a v90 build left it (native version 900), holding `rows` in `layouts`. */
function createV90Db(rows: DataRow[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('todo2', 900)
    req.onupgradeneeded = () => {
      for (const [name, spec] of Object.entries(STORES)) {
        const store = req.result.createObjectStore(name, { keyPath: spec.keyPath, autoIncrement: spec.auto })
        for (const [index, keyPath, unique] of spec.indexes) store.createIndex(index, keyPath, { unique: unique === 'unique' })
      }
      for (const row of rows) req.transaction!.objectStore('layouts').add(row)
    }
    req.onsuccess = () => { req.result.close(); resolve() }
    req.onerror = () => reject(req.error)
  })
}

describe('v91 in the browser database', () => {
  afterEach(async () => {
    db.close()
    await db.delete()
  })

  it('a v90 database opens with the copy’s tab ids its own, the original’s kept', async () => {
    db.close()
    await db.delete()
    const dates = { createdAt: new Date(DATE), modifiedAt: new Date(DATE) }
    await createV90Db([layout(2, sharedBody(), dates), layout(1, sharedBody(), dates)])
    await db.open()
    const [one, two] = await db.layouts.toArray()
    expect(tabIds(one as unknown as DataRow)).toEqual(['w-1', 'w-2', 'w-n', 'w-i1', 'w-i2', 'w-3'])
    expect(tabIds(two as unknown as DataRow)).toEqual(['w-1-2', 'w-2-2', 'w-n-2', 'w-i1-2', 'w-i2-2', 'w-3-2'])
    expect(two?.cells.map((c) => c.activeTabId)).toEqual(['w-2-2', 'w-n-2'])
    expect(two?.createdAt).toEqual(new Date(DATE))
  })
})
