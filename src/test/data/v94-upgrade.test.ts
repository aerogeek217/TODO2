import { afterEach, describe, expect, it } from 'vitest'
import { upgradeV94 } from '../../data/upgrades/v94'
import { CURRENT_DB_VERSION, db } from '../../data/database'
import { SCHEMA_UPGRADES, type DataRow, type DataSet } from '../../data/schema-upgrades'
import { prepareImport, prepareImportText } from '../../data/import-pipeline'
import { SCHEMA_VERSION_KEY } from '../../data/file-version'
import { restoreFromImportData } from '../../data/restore'
import { buildExportData } from '../../data/export-data'
import { emptyPredicate } from '../../models'
import type { LayoutTab } from '../../models/workspace-layout'
import { cell, grid } from '../helpers/layout-builders'
import { resetDb } from '../helpers'
import { useSettingsStore } from '../../stores/settings-store'

/**
 * v94 — Focus goes: its tasks are Important, and so is every stored filter,
 * expression and history event that named it; its theme colours and its cue
 * are deleted. The transform's own tests, then the pipeline, the export →
 * restore round trip and the browser database.
 */

type Obj = Record<string, unknown>

const DATE = '2026-12-20T09:00:00.000Z'
const task = (id: number, extra: Obj = {}): DataRow => ({
  id, uid: `u${id}`, title: `Task ${id}`, isCompleted: false, sortOrder: id, createdAt: DATE, modifiedAt: DATE, ...extra,
})
const predicate = (extra: Obj = {}): Obj => ({ ...emptyPredicate(), ...extra })
const list = (id: number, pred: Obj, extra: Obj = {}): DataRow => ({
  id, name: `List ${id}`, sortOrder: id, sort: 'manual', grouping: 'none', membership: { kind: 'custom', predicate: pred }, ...extra,
})
const priority = (value: string) => ({ kind: 'priority', value })
const focus = priority('focus')
const important = priority('important')
const urgent = priority('urgent')
const ann = { kind: 'person', id: 1 }
const not = (item: unknown) => ({ kind: 'not', item })
const and = (...items: unknown[]) => ({ kind: 'and', items })
const or = (...items: unknown[]) => ({ kind: 'or', items })

/** What a list's predicate becomes. */
function upgraded(pred: Obj): Obj {
  const row = upgradeV94({ listDefinitions: [list(1, pred)] }).listDefinitions![0]!
  return (row.membership as { predicate: Obj }).predicate
}
const markersAfter = (markers: unknown[]) => upgraded(predicate({ markers })).markers
const expressionAfter = (expression: unknown) => upgraded(predicate({ expression })).expression

describe('v94: registered', () => {
  it('is registered, at or under the current version', () => {
    expect(CURRENT_DB_VERSION).toBeGreaterThanOrEqual(94)
    expect(SCHEMA_UPGRADES.get(94)).toBe(upgradeV94)
  })
})

describe('v94: tasks', () => {
  it('a task in Focus is Important, no `focus` left; its other fields, stamps included, kept', () => {
    const out = upgradeV94({ todos: [task(1, { focus: true, urgent: true, notes: 'n' }), task(2, { focus: true, important: true })] }).todos!
    expect(out).toEqual([task(1, { urgent: true, notes: 'n', important: true }), task(2, { important: true })])
    expect(out.some((t) => 'focus' in t)).toBe(false)
  })

  it('a stored `focus: false` goes and makes nothing Important; a task without the key is the same object', () => {
    const plain = task(2, { important: true })
    const out = upgradeV94({ todos: [task(1, { focus: false }), plain] }).todos!
    expect(out[0]).toEqual(task(1))
    expect(out[1]).toBe(plain)
  })

  it('a completed task in Focus is Important too', () => {
    expect(upgradeV94({ todos: [task(1, { focus: true, isCompleted: true, completedAt: DATE })] }).todos![0]).toMatchObject({ important: true, isCompleted: true })
  })
})

describe('v94: a filter’s Priority conditions', () => {
  it.each([
    ['Focus alone', [{ values: ['focus'] }], [{ values: ['important'] }]],
    ['is not Focus', [{ values: ['focus'], not: true }], [{ values: ['important'], not: true }]],
    ['Focus or Urgent', [{ values: ['focus', 'urgent'] }], [{ values: ['important', 'urgent'] }]],
    ['Focus or Important: said once', [{ values: ['focus', 'important'] }], [{ values: ['important'] }]],
    ['Focus and Important: one condition', [{ values: ['focus'] }, { values: ['important'] }], [{ values: ['important'] }]],
    ['Focus and Urgent', [{ values: ['focus'] }, { values: ['urgent'] }], [{ values: ['important'] }, { values: ['urgent'] }]],
    ['Important, not Focus: the "not" would keep nothing', [{ values: ['important'] }, { values: ['focus'], not: true }], [{ values: ['important'] }]],
    ['Focus, neither Important nor Urgent: not Urgent stays', [{ values: ['focus'] }, { values: ['important', 'urgent'], not: true }], [{ values: ['important'] }, { values: ['urgent'], not: true }]],
  ])('%s', (_, before, after) => {
    expect(markersAfter(before)).toEqual(after)
  })
})

describe('v94: a filter’s expression', () => {
  it.each([
    ['/focus', focus, important],
    ['not /focus', not(focus), not(important)],
    ['/focus or @Ann', or(focus, ann), or(important, ann)],
    ['/focus or /important', or(focus, important), important],
    ['/focus and /important and @Ann', and(focus, important, ann), and(important, ann)],
    ['(/focus or /important) and @Ann', and(or(focus, important), ann), and(important, ann)],
    ['/important and not /focus', and(important, not(focus)), important],
    ['/focus and not (/important or @Ann)', and(focus, not(or(important, ann))), and(important, not(ann))],
    ['@Ann and not /focus', and(ann, not(focus)), and(ann, not(important))],
    ['/urgent or not (/focus and @Ann)', or(urgent, not(and(focus, ann))), or(urgent, not(and(important, ann)))],
  ])('%s', (_, before, after) => {
    expect(expressionAfter(before)).toEqual(after)
  })
})

describe('v94: where filters are stored', () => {
  it('a list keeps its name, sort and grouping', () => {
    const out = upgradeV94({ listDefinitions: [list(3, predicate({ markers: [{ values: ['focus'] }] }), { name: 'Focus', grouping: 'priority' })] })
    expect(out.listDefinitions![0]).toEqual(list(3, predicate({ markers: [{ values: ['important'] }] }), { name: 'Focus', grouping: 'priority' }))
  })

  it('a layout tab’s filters, at any depth; the other tabs and cells are the same objects', () => {
    const planner = { id: 'p', kind: 'planner', config: { unplanned: predicate({ expression: or(focus, ann) }) } } as unknown as LayoutTab
    const numbers = { id: 'k', kind: 'numbers', config: { items: [{ id: 'i', filter: predicate({ markers: [{ values: ['focus'] }] }) }] } } as unknown as LayoutTab
    const row: DataRow = { id: 1, name: 'L', sortOrder: 0, ...grid([[cell('a', [{ id: 'n', kind: 'notes', config: {} }]), cell('b', [planner, numbers])]]) }
    const out = upgradeV94({ layouts: [row] }).layouts![0] as unknown as { cells: Array<{ tabs: Array<{ config: Obj }> }> }
    expect(out.cells[0]).toBe((row.cells as unknown[])[0])
    expect((out.cells[1]!.tabs[0]!.config.unplanned as Obj).expression).toEqual(or(important, ann))
    expect((out.cells[1]!.tabs[1]!.config.items as Obj[])[0]).toEqual({ id: 'i', filter: predicate({ markers: [{ values: ['important'] }] }) })
  })

  it('the check-in’s task filter', () => {
    const out = upgradeV94({ settings: [{ key: 'checkinTaskFilter', value: JSON.stringify(predicate({ markers: [{ values: ['focus'] }] })) }] })
    expect(JSON.parse(out.settings![0]!.value as string)).toEqual(predicate({ markers: [{ values: ['important'] }] }))
  })

  it('text that only says "focus" is left alone: names, search text, a tab id', () => {
    const data: DataSet = {
      todos: [task(1, { title: 'focus' })],
      listDefinitions: [list(1, predicate({ searchText: 'focus' }), { name: 'Focus' })],
      layouts: [{ id: 1, name: 'focus', ...grid([[cell('a', [{ id: 'focus', kind: 'notes', config: {} }])]]) }],
    }
    expect(upgradeV94(data)).toBe(data)
  })
})

describe('v94: history', () => {
  const event = (id: number, fromValue: unknown, toValue: unknown, type = 'marker'): DataRow => ({ id, todoId: 1, type, fromValue, toValue, timestamp: DATE })

  it('a marker event reads Important for Focus; one left changing nothing goes', () => {
    const out = upgradeV94({
      todoEvents: [event(1, null, 'focus'), event(2, 'focus', 'urgent,focus'), event(3, 'important', 'important,focus'), event(4, 'urgent,important,focus', 'urgent')],
    }).todoEvents!
    expect(out).toEqual([event(1, null, 'important'), event(2, 'important', 'urgent,important'), event(4, 'urgent,important', 'urgent')])
  })

  it('every other event is the same object', () => {
    const others = [event(1, 'focus', 'x', 'title'), event(2, null, 'urgent')]
    const out = upgradeV94({ todoEvents: [...others, event(3, null, 'focus')] }).todoEvents!
    expect(out[0]).toBe(others[0])
    expect(out[1]).toBe(others[1])
  })
})

describe('v94: settings', () => {
  it('Focus’s colours go and its cue; the other colours and cues stay', () => {
    const kept = { key: 'color.dark.important', value: '#112233' }
    const out = upgradeV94({
      settings: [
        kept, { key: 'color.dark.focus', value: '#445566' }, { key: 'color.light.focus', value: '#445566' },
        { key: 'priorityCues', value: JSON.stringify({ focus: { semibold: true }, urgent: { semibold: true }, important: { semibold: false } }) },
      ],
    }).settings!
    expect(out[0]).toBe(kept)
    expect(out).toHaveLength(2)
    expect(JSON.parse(out[1]!.value as string)).toEqual({ urgent: { semibold: true }, important: { semibold: false } })
  })

  it('a value it can’t read is left as it is', () => {
    const data: DataSet = { settings: [{ key: 'priorityCues', value: 'nope' }, { key: 'checkinTaskFilter', value: 4 }] }
    expect(upgradeV94(data)).toBe(data)
  })
})

/** A v92 data set naming Focus in every place it was stored. */
const v92Data = () => ({
  todos: [task(1, { focus: true }), task(2)],
  listDefinitions: [list(1, predicate({ markers: [{ values: ['focus'] }] }), { name: 'Focus', layoutId: 1 })],
  layouts: [{
    id: 1, name: 'Home', sortOrder: 0, createdAt: DATE, modifiedAt: DATE,
    ...grid([[cell('a', [
      { id: 'l', kind: 'lens', config: { listDefinitionId: 1 } } as unknown as LayoutTab,
      { id: 'p', kind: 'planner', config: { unplanned: predicate({ expression: or(focus, not(urgent)) }) } } as unknown as LayoutTab,
    ])]]),
  }],
  todoEvents: [{ id: 1, todoId: 1, type: 'marker', fromValue: null, toValue: 'focus', timestamp: DATE }],
  settings: [
    { key: 'color.dark.focus', value: '#445566' },
    { key: 'priorityCues', value: JSON.stringify({ focus: { semibold: true }, urgent: { semibold: true }, important: { semibold: false } }) },
  ],
})

describe('v94: the contract', () => {
  it('pure and idempotent: the input untouched; run again, the same object back', () => {
    const data = v92Data() as unknown as DataSet
    const before = structuredClone(data)
    const once = upgradeV94(data)
    expect(data).toEqual(before)
    expect(once).not.toBe(data)
    expect(upgradeV94(once)).toBe(once)
    expect(JSON.stringify({ ...once, listDefinitions: once.listDefinitions!.map((l) => ({ ...l, name: '' })) })).not.toMatch(/focus/i)
  })

  it('tolerates missing tables and malformed rows', () => {
    const empty: DataSet = {}
    expect(upgradeV94(empty)).toBe(empty)
    const odd: DataSet = {
      todos: [null as unknown as DataRow, 3 as unknown as DataRow],
      listDefinitions: [{ id: 1, membership: null }, { id: 2, membership: { predicate: { markers: 'focus', expression: 7 } } }],
      layouts: [{ id: 1, cells: [null, { tabs: 'x' }] }],
      todoEvents: [{ type: 'marker' }],
      settings: [null as unknown as DataRow],
    }
    expect(upgradeV94(odd)).toBe(odd)
  })
})

describe('v94 through the pipeline, and back out', () => {
  afterEach(resetDb)

  it('a v92 file imports with no warning, restores, and its export restores as it is', async () => {
    await resetDb()
    const first = prepareImport(JSON.parse(JSON.stringify({ [SCHEMA_VERSION_KEY]: 92, ...v92Data() })))
    if (!first.ok) throw new Error(first.error)
    expect(first.upgraded).toBe(true)
    expect(first.warnings).toEqual([])
    await restoreFromImportData(first.data)
    const [one, two] = await db.todos.orderBy('id').toArray()
    expect(one).toMatchObject({ title: 'Task 1', important: true })
    expect(two?.important).toBeUndefined()
    const lists = await db.listDefinitions.toArray()
    expect(lists[0]?.membership).toMatchObject({ predicate: { markers: [{ values: ['important'] }] } })
    const layouts = await db.layouts.toArray()

    const again = prepareImportText(JSON.stringify(await buildExportData()))
    if (!again.ok) throw new Error(again.error)
    expect(again.sourceVersion).toBe(CURRENT_DB_VERSION)
    expect(again.upgraded).toBe(false)
    expect(again.warnings).toEqual([])
    await resetDb()
    await restoreFromImportData(again.data)
    expect(await db.listDefinitions.toArray()).toEqual(lists)
    expect(await db.layouts.toArray()).toEqual(layouts)
    expect((await db.todos.orderBy('id').toArray())[0]).toEqual(one)
  })
})

describe('v94 in the browser database', () => {
  afterEach(async () => {
    db.close()
    await db.delete()
  })

  /** The stores a database at `version` has (v93 added the Maps tables, no other step since v87 changed one), holding `data`. */
  async function createDbAt(version: number, data: DataSet): Promise<void> {
    await db.open()
    const stores = db.tables.filter((t) => version >= 93 || (t.name !== 'maps' && t.name !== 'mapKinds')).map((t) => ({ name: t.name, schema: t.schema }))
    db.close()
    await db.delete()
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('todo2', version * 10)
      req.onupgradeneeded = () => {
        for (const { name, schema } of stores) {
          const store = req.result.createObjectStore(name, { keyPath: schema.primKey.keyPath ?? null, autoIncrement: schema.primKey.auto })
          for (const i of schema.indexes) store.createIndex(i.name, i.keyPath as string | string[], { unique: i.unique, multiEntry: i.multi })
          for (const row of data[name] ?? []) store.add(row)
        }
      }
      req.onsuccess = () => { req.result.close(); resolve() }
      req.onerror = () => reject(req.error ?? new Error('open failed'))
    })
  }

  // 93 too: a browser that ran a Maps build gets its Focus tasks converted.
  it.each([92, 93])('a v%i database opens with no Focus anywhere, and the settings load', async (version) => {
    db.close()
    await db.delete()
    await createDbAt(version, v92Data() as unknown as DataSet)
    await db.open()
    const todos = await db.todos.orderBy('id').toArray()
    expect(todos.map((t) => t.important)).toEqual([true, undefined])
    expect(todos.some((t) => 'focus' in t)).toBe(false)
    expect((await db.todoEvents.toArray()).map((e) => [e.fromValue, e.toValue])).toEqual([[null, 'important']])
    expect(await db.settings.get('color.dark.focus')).toBeUndefined()
    await useSettingsStore.getState().load()
    expect(useSettingsStore.getState().priorityCues).toEqual({ urgent: { semibold: true }, important: { semibold: false } })
  })

  it('a v93 database keeps its maps and types whole, a task on a map included', async () => {
    db.close()
    await db.delete()
    const map = {
      id: 1, name: 'Plan', sortOrder: 0, view: 'canvas', createdAt: DATE, modifiedAt: DATE,
      nodes: [
        { id: 'n1', parentId: null, order: 0, role: 'part', text: 'Focus', at: { x: 0, y: 0 } },
        { id: 'n2', parentId: 'n1', order: 0, role: 'item', text: 'Task 1', taskId: 1 },
      ],
      links: [],
    }
    const kind = { id: 1, name: 'Focus', icon: 'question', color: '#5b8def', sortOrder: 0 }
    await createDbAt(93, { ...v92Data(), maps: [map], mapKinds: [kind] } as unknown as DataSet)
    await db.open()
    expect(await db.maps.toArray()).toEqual([map])
    expect(await db.mapKinds.toArray()).toEqual([kind])
    expect((await db.todos.get(1))?.important).toBe(true)
  })
})
