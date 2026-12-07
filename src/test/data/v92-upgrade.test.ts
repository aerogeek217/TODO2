import { afterEach, describe, expect, it } from 'vitest'
import { upgradeV92 } from '../../data/upgrades/v92'
import { CURRENT_DB_VERSION, db } from '../../data/database'
import { SCHEMA_UPGRADES, upgradeDataSet, type DataRow, type DataSet } from '../../data/schema-upgrades'
import { prepareImport, prepareImportText } from '../../data/import-pipeline'
import { SCHEMA_VERSION_KEY } from '../../data/file-version'
import { rowFixes, validateRow } from '../../data/import-validation'
import { restoreFromImportData } from '../../data/restore'
import { buildExportData } from '../../data/export-data'
import { layoutRepository } from '../../data/layout-repository'
import type { LayoutBody, LayoutTab } from '../../models/workspace-layout'
import { cell, grid } from '../helpers/layout-builders'
import { resetDb } from '../helpers'
import { useSettingsStore } from '../../stores/settings-store'
import { DEFAULT_PRIORITY_CUES, parsePriorityCues } from '../../utils/priority-cues'

/**
 * v92 — every calendar stores whether it shows plans: a calendar saved
 * before calendars showed them (`dateTypes` without `plan`) gets
 * `plan: true`; the priority cues keep each semibold and lose their glow;
 * a backup of a retired kind becomes a manual one (the browser database's
 * alone).
 * The transform's own tests, then the pipeline, the export →
 * restore round trip and the browser database.
 */

type Obj = Record<string, unknown>

const DATE = '2026-12-06T09:00:00.000Z'
const notes = (id: string): LayoutTab => ({ id, kind: 'notes', config: {} })
/** A calendar tab with `dateTypes` as given (an old one lacks `plan`). */
const calendar = (id: string, dateTypes: Obj, extra: Obj = {}) => ({ id, kind: 'calendar', config: { dateTypes }, ...extra }) as unknown as LayoutTab
const layout = (id: number, body: LayoutBody, extra: Obj = {}): DataRow => ({
  id, name: `L${id}`, sortOrder: id, createdAt: DATE, modifiedAt: DATE, ...body, ...extra,
})
/** A layout of a notes cell and a cell holding an old calendar (no `plan`) beside one that stores `plan: false`. */
const oldBody = (): LayoutBody => grid([[
  cell('a', [notes('n')]),
  cell('b', [calendar('old', { due: true, followup: false }, { viewState: { view: 'week', offset: 1 } }), calendar('off', { due: false, followup: true, plan: false })], { activeTabId: 'old' }),
]])
const bodyOf = (row: DataRow | undefined) => row as unknown as LayoutBody
const tabOf = (row: DataRow | undefined, c: number, t: number) => bodyOf(row).cells[c]?.tabs[t]

describe('v92: registered', () => {
  it('is the current version, its transform registered', () => {
    expect(CURRENT_DB_VERSION).toBeGreaterThanOrEqual(92)
    expect(SCHEMA_UPGRADES.get(92)).toBe(upgradeV92)
  })
})

describe('v92: a calendar stored without plans', () => {
  it('gets plan: true, its other date types, view state and place kept', () => {
    const out = upgradeV92({ layouts: [layout(1, oldBody())] }).layouts!
    expect(tabOf(out[0], 1, 0)).toEqual({ id: 'old', kind: 'calendar', config: { dateTypes: { due: true, followup: false, plan: true } }, viewState: { view: 'week', offset: 1 } })
    expect(bodyOf(out[0]).cells[1]?.activeTabId).toBe('old')
    expect(validateRow('layouts', out[0])).toBe(true)
    expect(rowFixes('layouts', out[0])).toEqual([])
  })

  it('a calendar that stores plan, true or false, the other tabs and cells, and the grid come back as the same objects', () => {
    const body = oldBody()
    const out = upgradeV92({ layouts: [layout(1, body)] }).layouts!
    expect(tabOf(out[0], 1, 1)).toBe(body.cells[1]?.tabs[1])
    expect(bodyOf(out[0]).cells[0]).toBe(body.cells[0])
    expect(bodyOf(out[0]).grid).toBe(body.grid)
  })

  it('every layout’s calendars are read; one with nothing to change comes back as the same row', () => {
    const plain = layout(1, grid([[cell('a', [calendar('c', { due: true, followup: true, plan: true })])]]))
    const old = layout(2, oldBody())
    const out = upgradeV92({ layouts: [plain, old] }).layouts!
    expect(out[0]).toBe(plain)
    expect(out[1]).not.toBe(old)
  })

  it('a plan of another value, and date types that aren’t an object, are left for the layout repair', () => {
    const data: DataSet = { layouts: [layout(1, grid([[cell('a', [calendar('x', { due: true, followup: true, plan: 'yes' }), { id: 'y', kind: 'calendar', config: { dateTypes: 3 } } as unknown as LayoutTab])]]))] }
    expect(upgradeV92(data)).toBe(data)
  })

  it('a tab of another kind holding date types is not a calendar: nothing changes', () => {
    const data: DataSet = { layouts: [layout(1, grid([[cell('a', [{ id: 'n', kind: 'notes', config: { dateTypes: { due: true, followup: true } } } as unknown as LayoutTab])]]))] }
    expect(upgradeV92(data)).toBe(data)
  })

  it('dates and every other field are carried as they are', () => {
    const created = new Date(DATE)
    const row = layout(1, oldBody(), { createdAt: created, lastUsedAt: created, hue: 'teal' })
    const out = upgradeV92({ layouts: [row] }).layouts![0]!
    expect(out.createdAt).toBe(created)
    expect(out.lastUsedAt).toBe(created)
    expect(out.modifiedAt).toBe(DATE)
    expect(out.hue).toBe('teal')
  })
})

/** The `priorityCues` value as a v91 build wrote it: each priority's glow beside its semibold. */
const OLD_CUES = JSON.stringify({ focus: { glow: true, semibold: false }, urgent: { glow: false, semibold: true }, important: { glow: true, semibold: true } })
const NEW_CUES = JSON.stringify({ focus: { semibold: false }, urgent: { semibold: true }, important: { semibold: true } })

describe('v92: the priority cues lose their glow', () => {
  it('the priorityCues row keeps each semibold and nothing else; the other settings rows are the same objects', () => {
    const other = { key: 'activeLayoutId', value: '1' }
    const out = upgradeV92({ settings: [other, { key: 'priorityCues', value: OLD_CUES }] }).settings!
    expect(out[0]).toBe(other)
    expect(out[1]).toEqual({ key: 'priorityCues', value: NEW_CUES })
    expect(parsePriorityCues(out[1]!.value)).toEqual({ focus: { semibold: false }, urgent: { semibold: true }, important: { semibold: true } })
    expect(validateRow('settings', out[1])).toBe(true)
  })

  it('cues already without a glow: the same data back', () => {
    const data: DataSet = { settings: [{ key: 'priorityCues', value: NEW_CUES }] }
    expect(upgradeV92(data)).toBe(data)
  })

  it.each([
    ['not JSON', 'nope'],
    ['not an object', '42'],
    ['a priority missing', JSON.stringify({ focus: { glow: true, semibold: false }, urgent: { glow: true, semibold: false } })],
    ['a semibold that isn’t a boolean', JSON.stringify({ focus: { semibold: 'yes' }, urgent: { semibold: false }, important: { semibold: true } })],
    ['not a string', 7],
  ])('a value it can’t read (%s) is left as it is', (_, value) => {
    const data: DataSet = { settings: [{ key: 'priorityCues', value }] }
    expect(upgradeV92(data)).toBe(data)
  })

  it('an unreadable value loads as the default cues', async () => {
    await resetDb()
    await db.settings.put({ key: 'priorityCues', value: 'nope' })
    await useSettingsStore.getState().load()
    expect(useSettingsStore.getState().priorityCues).toEqual(DEFAULT_PRIORITY_CUES)
    await resetDb()
  })
})

describe('v92: the contract', () => {
  it('pure and idempotent: the input untouched; run again, the same object back', () => {
    const data: DataSet = { layouts: [layout(1, oldBody()), layout(2, oldBody())], settings: [{ key: 'priorityCues', value: OLD_CUES }] }
    const before = JSON.parse(JSON.stringify(data)) as DataSet
    const once = upgradeV92(data)
    expect(data).toEqual(before)
    expect(once).not.toBe(data)
    expect(upgradeV92(once)).toBe(once)
  })

  it('no calendar without plans: the same data back; other tables the same arrays', () => {
    const todos: DataRow[] = [{ id: 1, uid: 'u1', title: 'Kept', isCompleted: false, sortOrder: 0, createdAt: DATE, modifiedAt: DATE }]
    const settings: DataRow[] = [{ key: 'activeLayoutId', value: '1' }]
    const plain: DataSet = { todos, settings, layouts: [layout(1, grid([[cell('a', [notes('n')])]]))] }
    expect(upgradeV92(plain)).toBe(plain)
    const out = upgradeV92({ todos, settings, layouts: [layout(1, oldBody())] })
    expect(out.todos).toBe(todos)
    expect(out.settings).toBe(settings)
    // Only the cues to change: the layouts come back as the same array.
    const layouts = [layout(1, grid([[cell('a', [notes('n')])]]))]
    expect(upgradeV92({ layouts, settings: [{ key: 'priorityCues', value: OLD_CUES }] }).layouts).toBe(layouts)
  })

  it('tolerates a missing table and malformed rows, cells and tabs', () => {
    const empty: DataSet = {}
    expect(upgradeV92(empty)).toBe(empty)
    const odd: DataSet = {
      layouts: [
        null as unknown as DataRow,
        { id: 2, cells: 'none' },
        { id: 3, cells: [null, { id: 'k', tabs: 'x' }, { id: 'j', tabs: [null, 4, { kind: 'calendar' }, { id: 'c', kind: 'calendar', config: null }] }] },
      ],
    }
    expect(upgradeV92(odd)).toBe(odd)
    const oddSettings: DataSet = { settings: [null as unknown as DataRow, 3 as unknown as DataRow, { key: 'priorityCues' }] }
    expect(upgradeV92(oddSettings)).toBe(oddSettings)
    // A malformed row among its readable parts: the calendar still gets its plans.
    const mixed: DataSet = { layouts: [{ id: 1, cells: [null, { tabs: ['x', { kind: 'calendar', config: { dateTypes: {} } }] }] }] }
    const out = upgradeV92(mixed).layouts!
    expect((out[0]!.cells as Array<{ tabs: Obj[] } | null>)[1]?.tabs[1]).toEqual({ kind: 'calendar', config: { dateTypes: { plan: true } } })
  })
})

/** A v91 file holding a calendar saved before calendars showed plans, and the priority cues with their glows. */
const v91File = () => ({
  [SCHEMA_VERSION_KEY]: 91,
  todos: [],
  layouts: [layout(1, oldBody())],
  settings: [{ key: 'priorityCues', value: OLD_CUES }],
})

describe('v92 through the pipeline', () => {
  it('a v91 file imports with the old calendar showing plans, and no warning', () => {
    const result = prepareImport(JSON.parse(JSON.stringify(v91File())))
    if (!result.ok) throw new Error(result.error)
    expect(result.upgraded).toBe(true)
    expect(result.warnings).toEqual([])
    const tabs = result.data.layouts[0]?.cells[1]?.tabs
    expect(tabs?.map((t) => (t.kind === 'calendar' ? t.config.dateTypes : null))).toEqual([
      { due: true, followup: false, plan: true },
      { due: false, followup: true, plan: false },
    ])
  })

  it('a v91 file’s priority cues import with each semibold kept and no glow', () => {
    const result = prepareImport(JSON.parse(JSON.stringify(v91File())))
    if (!result.ok) throw new Error(result.error)
    expect(result.warnings).toEqual([])
    expect(result.data.settings.find((s) => s.key === 'priorityCues')?.value).toBe(NEW_CUES)
  })

  it('the registry runs it from v87 to the current version', () => {
    const chained = upgradeDataSet(JSON.parse(JSON.stringify(v91File())) as DataSet, 87, CURRENT_DB_VERSION)
    expect(tabOf(chained.layouts![0], 1, 0)).toMatchObject({ config: { dateTypes: { plan: true } } })
  })
})

describe('v92 export → restore', () => {
  afterEach(async () => {
    await resetDb()
  })

  it('a restored v91 file exports and restores again as it is', async () => {
    await resetDb()
    const first = prepareImportText(JSON.stringify(v91File()))
    if (!first.ok) throw new Error(first.error)
    await restoreFromImportData(first.data)
    const stored = await db.layouts.toArray()
    expect((await db.settings.get('priorityCues'))?.value).toBe(NEW_CUES)

    const again = prepareImportText(JSON.stringify(await buildExportData()))
    if (!again.ok) throw new Error(again.error)
    expect(again.sourceVersion).toBe(CURRENT_DB_VERSION)
    expect(again.upgraded).toBe(false)
    expect(again.warnings).toEqual([])
    await resetDb()
    await restoreFromImportData(again.data)
    expect(await db.layouts.toArray()).toEqual(stored)
    expect((await db.settings.get('priorityCues'))?.value).toBe(NEW_CUES)
  })
})

// ── The browser database ────────────────────────────────────────────────────

type IndexSpec = [name: string, keyPath: string | string[], unique?: 'unique']

/** The v87 – v91 stores and indexes (no step since changed a store). */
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

/** A raw `todo2` database as a v91 build left it (native version 910), holding `rows` in `layouts`, `settings` in `settings` and `backups` in `backups`. */
function createV91Db(rows: DataRow[], settings: DataRow[] = [], backups: DataRow[] = []): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('todo2', 910)
    req.onupgradeneeded = () => {
      for (const [name, spec] of Object.entries(STORES)) {
        const store = req.result.createObjectStore(name, { keyPath: spec.keyPath, autoIncrement: spec.auto })
        for (const [index, keyPath, unique] of spec.indexes) store.createIndex(index, keyPath, { unique: unique === 'unique' })
      }
      for (const row of rows) req.transaction!.objectStore('layouts').add(row)
      for (const row of settings) req.transaction!.objectStore('settings').add(row)
      for (const row of backups) req.transaction!.objectStore('backups').add(row)
    }
    req.onsuccess = () => { req.result.close(); resolve() }
    req.onerror = () => reject(req.error)
  })
}

describe('v92 in the browser database', () => {
  afterEach(async () => {
    db.close()
    await db.delete()
  })

  it('a v91 database opens with the old calendar storing plan: true, and the layout reads with no repair', async () => {
    db.close()
    await db.delete()
    const dates = { createdAt: new Date(DATE), modifiedAt: new Date(DATE) }
    await createV91Db([layout(1, oldBody(), dates)])
    await db.open()
    const [row] = await db.layouts.toArray()
    expect(tabOf(row as unknown as DataRow, 1, 0)).toEqual({ id: 'old', kind: 'calendar', config: { dateTypes: { due: true, followup: false, plan: true } }, viewState: { view: 'week', offset: 1 } })
    expect(tabOf(row as unknown as DataRow, 1, 1)).toEqual({ id: 'off', kind: 'calendar', config: { dateTypes: { due: false, followup: true, plan: false } } })
    expect(row?.createdAt).toEqual(new Date(DATE))
    expect((await layoutRepository.get(1))?.fixes).toEqual([])
  })

  it('a v91 database opens with the priority cues holding each semibold alone', async () => {
    db.close()
    await db.delete()
    await createV91Db([], [{ key: 'priorityCues', value: OLD_CUES }])
    await db.open()
    expect((await db.settings.get('priorityCues'))?.value).toBe(NEW_CUES)
  })

  it('a v91 database opens with the backups of a retired kind made manual, the rest of each row and the other backups kept', async () => {
    db.close()
    await db.delete()
    const backup = (trigger: string, n: number) => ({ createdAt: `2026-11-0${n}T10:00:00.000Z`, trigger, sizeBytes: 10 + n, data: `{"n":${n}}` })
    await createV91Db([], [], [backup('auto', 1), backup('sync-file', 2), backup('sync-file-original', 3), backup('pre-destructive', 4), backup('manual', 5)])
    await db.open()
    expect(await db.backups.orderBy('id').toArray()).toEqual([
      { id: 1, ...backup('auto', 1) },
      { id: 2, ...backup('manual', 2) },
      { id: 3, ...backup('manual', 3) },
      { id: 4, ...backup('pre-destructive', 4) },
      { id: 5, ...backup('manual', 5) },
    ])
  })
})
