import { describe, it, expect, beforeEach } from 'vitest'
import { generateDevSeed, DEV_SEED_IDS, DEV_SEED_MAP_KINDS, DEV_SEED_SCHEMA_VERSION, OFTEN_DELAYED_TITLES, type DevSeed } from '../../../scripts/dev-seed'
import { MAP_STARTER_KINDS, mapKindMeaning } from '../../models/maps/map-kind'
import { mapFixes } from '../../data/maps/map-rules'
import { kidsByParent } from '../../utils/maps/map-tables'
import { gridValues } from '../../utils/maps/map-cells'
import { cellColor } from '../../utils/maps/map-colors'
import { readChart } from '../../utils/maps/map-chart'
import { readBoard } from '../../utils/maps/map-board'
import { computeOftenDelayed } from '../../services/stats/often-delayed'
import { DEFAULT_OFTEN_DELAYED_AFTER } from '../../utils/often-delayed'
import type { PersistedTodoItem } from '../../models'
import { db, ALL_DATA_TABLES, CURRENT_DB_VERSION } from '../../data/database'
import { prepareImport } from '../../data/import-pipeline'
import { restoreFromImportData } from '../../data/restore'
import { auditData } from '../../data/audit'
import { readCheckinFilterSetting } from '../../data/checkin-filter-shape'
import { ownerLayoutId } from '../../models/list-definition'
import { pickLayoutBody, type RawLayoutBody } from '../../data/layout-shape'
import { resetDb } from '../helpers'

/**
 * The dev seed (`npm run seed:dev`, `scripts/dev-seed.ts`) is what manual
 * testing imports into the dev server. This keeps it importable: it is an
 * export in the current schema that imports with no validation errors or
 * warnings and leaves nothing for the audit to clean up.
 */

const TODAY = new Date(2026, 9, 11) // a Sunday

function seedFor(day: Date = TODAY): DevSeed {
  return generateDevSeed(day)
}

/** JSON round-trip, exactly what the import sees from the file. */
function asFile(seed: DevSeed): unknown {
  return JSON.parse(JSON.stringify(seed))
}

async function importSeed(seed: DevSeed): Promise<void> {
  const prepared = prepareImport(asFile(seed))
  if (!prepared.ok) throw new Error(`dev seed failed to import: ${prepared.error}`)
  expect(prepared.sourceVersion).toBe(CURRENT_DB_VERSION)
  expect(prepared.upgraded).toBe(false)
  expect(prepared.warnings).toEqual([])
  await restoreFromImportData(prepared.data)
}

function setting(seed: DevSeed, key: string): string | undefined {
  return seed.settings.find((s) => s.key === key)?.value
}

beforeEach(async () => {
  await resetDb()
})

describe('dev seed generator', () => {
  it('is deterministic for a day, whatever the time of day', () => {
    const morning = JSON.stringify(seedFor(new Date(2026, 9, 11, 6, 5)))
    const evening = JSON.stringify(seedFor(new Date(2026, 9, 11, 22, 40)))
    expect(evening).toBe(morning)
    expect(JSON.stringify(seedFor(new Date(2026, 9, 12)))).not.toBe(morning)
  })

  it('is written in the current schema', () => {
    expect(DEV_SEED_SCHEMA_VERSION).toBe(CURRENT_DB_VERSION)
    expect(seedFor().__schemaVersion).toBe(CURRENT_DB_VERSION)
  })

  it('is a realistic export', () => {
    const seed = seedFor()
    expect(seed.todos.length).toBeGreaterThanOrEqual(140)
    expect(new Set(seed.todos.map((t) => t.uid)).size).toBe(seed.todos.length)
    expect(seed.people).toHaveLength(16)
    expect(seed.people.filter((p) => p.name.startsWith('Org: '))).toHaveLength(4)
    expect(seed.tags.filter((t) => t.name.startsWith('Project: '))).toHaveLength(5)
    expect(seed.statuses).toHaveLength(4)

    const todayMs = TODAY.getTime()
    const ms = (iso: string | undefined) => (iso === undefined ? undefined : Date.parse(iso))
    const open = seed.todos.filter((t) => !t.isCompleted)
    const due = open.map((t) => ms(t.dueDate)).filter((v) => v !== undefined)
    expect(due.some((v) => v < todayMs), 'overdue').toBe(true)
    expect(due.some((v) => v === todayMs), 'due today').toBe(true)
    const next = open.map((t) => ms(t.nextFollowupAt)).filter((v) => v !== undefined)
    expect(next.some((v) => v < todayMs), 'overdue follow-up').toBe(true)
    expect(next.some((v) => v === todayMs), 'follow-up today').toBe(true)
    // Planned tasks (the Planner's planned day, schema v85): open ones, around today — one missed, some today, some ahead.
    const planned = seed.todos.filter((t) => t.doDate !== undefined)
    expect(planned.length).toBeGreaterThanOrEqual(5)
    expect(planned.every((t) => !t.isCompleted)).toBe(true)
    const doDays = planned.map((t) => ms(t.doDate)).filter((v) => v !== undefined)
    expect(doDays.some((v) => v < todayMs), 'a Do day missed').toBe(true)
    expect(doDays.some((v) => v === todayMs), 'planned today').toBe(true)
    expect(doDays.some((v) => v > todayMs), 'planned ahead').toBe(true)
    expect(planned.some((t) => t.recurrenceRule !== undefined), 'a repeating task planned').toBe(true)
    // A plan state is a planned day or none (schema v89): no task is held in Unplanned.
    expect(seed.todos.filter((t) => 'unplanned' in t).map((t) => t.title)).toEqual([])
    const exportedMs = Date.parse(seed.exportedAt)
    const last = seed.todos.map((t) => ms(t.lastFollowupAt)).filter((v) => v !== undefined)
    expect(last.length).toBeGreaterThan(0)
    for (const v of last) expect(v).toBeLessThanOrEqual(exportedMs)
    for (const flag of ['focus', 'urgent', 'important'] as const) {
      expect(open.some((t) => t[flag] === true), flag).toBe(true)
    }
    // A recurring task advances from its due date.
    for (const t of seed.todos.filter((x) => x.recurrenceRule)) expect(t.dueDate, t.title).toBeDefined()
    for (const t of seed.todos) expect(t.isCompleted === (t.completedAt !== undefined), t.title).toBe(true)

    const retentionMs = 30 * 86_400_000
    const completed = seed.todos.flatMap((t) => (t.completedAt ? [Date.parse(t.completedAt)] : []))
    expect(completed.some((v) => todayMs - v > retentionMs), 'old completions').toBe(true)
    expect(completed.some((v) => todayMs - v < retentionMs), 'recent completions').toBe(true)

    // Every event belongs to an existing task and never predates it.
    const created = new Map(seed.todos.map((t) => [t.id, Date.parse(t.createdAt)]))
    for (const e of seed.todoEvents) {
      const c = created.get(e.todoId)
      expect(c, `event ${String(e.id)} todo`).toBeDefined()
      expect(Date.parse(e.timestamp), `event ${String(e.id)} time`).toBeGreaterThanOrEqual(c!)
    }

    // The history log H3 (D26) ran from before the first task: each task's
    // people and tags are logged as added with it.
    const since = Date.parse(seed.settings.find((r) => r.key === 'historyLogSince')?.value ?? '')
    expect(Math.min(...created.values())).toBeGreaterThan(since)
    for (const r of seed.todoPeople) {
      expect(seed.todoEvents.some((e) => e.todoId === r.todoId && e.type === 'person' && e.toValue === r.personId), `person ${String(r.id)}`).toBe(true)
    }
    for (const r of seed.todoTags) {
      expect(seed.todoEvents.some((e) => e.todoId === r.todoId && e.type === 'tag' && e.toValue === r.tagId), `tag ${String(r.id)}`).toBe(true)
    }
  })

  it('gives tasks a few status updates in place of Progress, never after today', () => {
    const seed = seedFor()
    expect(seed.todos.some((t) => 'progress' in t)).toBe(false)
    const perTask = new Map<number, number>()
    for (const u of seed.statusUpdates) perTask.set(u.todoId, (perTask.get(u.todoId) ?? 0) + 1)
    expect(perTask.size).toBeGreaterThanOrEqual(3)
    expect([...perTask.values()].every((n) => n >= 2)).toBe(true)
    expect(seed.statusUpdates.every((u) => Date.parse(u.date) <= TODAY.getTime())).toBe(true)
    expect(seed.statusUpdates.some((u) => u.followedUp === true)).toBe(true)
  })

  it('gives every list an owner: a layout that shows it', () => {
    const seed = seedFor()
    const shown = new Map(seed.layouts.map((l) => [l.id, new Set(
      l.cells
        .flatMap((p) => p.tabs.flatMap((t) => (t.kind === 'lens' && t.config.listDefinitionId !== undefined ? [t.config.listDefinitionId] : []))),
    )]))
    for (const def of seed.listDefinitions) {
      const layoutId = ownerLayoutId(def)
      expect(layoutId, def.name).toBeDefined()
      expect(shown.get(layoutId)?.has(def.id!), `${def.name} shown by its layout`).toBe(true)
    }
    // Nothing of the removed Eisenhower.
    expect(seed.settings.filter((r) => r.key.startsWith('eisenhower'))).toEqual([])
    expect(setting(seed, 'activeLayoutId')).toBe(String(DEV_SEED_IDS.layouts.default))
    // Tables with a fixed row, a collapsed row, cells spanning tracks (D26).
    expect(seed.layouts.some((l) => l.grid.rows.some((t) => t.px != null)), 'a fixed row').toBe(true)
    expect(seed.layouts.some((l) => l.grid.rows.some((t) => t.collapsed === true)), 'a collapsed row').toBe(true)
    expect(seed.layouts.some((l) => l.cells.some((c) => c.area.rowSpan > 1)), 'a cell spanning rows').toBe(true)
    const kinds = new Set(seed.layouts.flatMap((l) => l.cells)
      .flatMap((p) => p.tabs.map((t) => t.kind)))
    expect([...kinds].sort()).toEqual(['breakdown', 'calendar', 'clusters', 'lens', 'neglect', 'notes', 'numbers', 'planner', 'shortcuts', 'trend'])
    // Every Number in a Numbers widget (v90): the fit row's four, side by side.
    const widgets = seed.layouts.flatMap((l) => l.cells).flatMap((c) => c.tabs.flatMap((t) => (t.kind === 'numbers' ? [t] : [])))
    expect(widgets.map((t) => t.config.items.length)).toEqual([4, 6])
  })

  it('shows the planned date: plans on and after real dates, a Planner filter, a list and a Number', () => {
    const seed = seedFor()
    const dayOf = (iso: string | undefined) => (iso === undefined ? undefined : new Date(iso).setHours(0, 0, 0, 0))
    const planned = seed.todos.filter((t) => t.doDate !== undefined)
    expect(planned.some((t) => dayOf(t.doDate) === dayOf(t.dueDate)), 'a plan on its due day').toBe(true)
    expect(planned.some((t) => t.dueDate !== undefined && dayOf(t.doDate)! > dayOf(t.dueDate)!), 'a plan after its due date').toBe(true)
    expect(planned.some((t) => t.nextFollowupAt !== undefined && dayOf(t.doDate)! > dayOf(t.nextFollowupAt)!), 'a plan after its follow-up').toBe(true)
    expect(planned.filter((t) => dayOf(t.doDate)! < TODAY.getTime()).length, 'Delayed').toBeGreaterThanOrEqual(2)

    const tabs = seed.layouts.flatMap((l) => l.cells.flatMap((c) => c.tabs))
    const planner = tabs.find((t) => t.kind === 'planner')
    expect(planner?.kind === 'planner' ? planner.config.unplanned?.expression : undefined).toEqual({
      kind: 'or',
      items: [{ kind: 'priority', value: 'focus' }, { kind: 'tag', id: DEV_SEED_IDS.tags['quick-win'] }],
    })
    const list = seed.listDefinitions.find((d) => d.id === DEV_SEED_IDS.lists.planned)
    expect(list && { sort: list.sort, grouping: list.grouping }).toEqual({ sort: 'planned', grouping: 'planned' })
    // Every task with a plan state: `planned any`.
    const predicate = list?.membership.kind === 'custom' ? list.membership.predicate : undefined
    expect(predicate?.dates).toEqual({ planned: { match: 'set' } })
    expect(predicate?.expression).toBeUndefined()
    const numbers = tabs.flatMap((t) => (t.kind === 'numbers' ? t.config.items : []))
    expect(numbers.some((n) => n.filter.dates.planned !== undefined), 'a Number filtered by Planned').toBe(true)
  })

  it('shows a list tab at each zoom and a Neglect map by project, kept whole by the layout repair (D25)', () => {
    const seed = seedFor()
    const tabsOf = (l: DevSeed['layouts'][number]) => l.cells.flatMap((p) => p.tabs)
    const tabs = seed.layouts.flatMap(tabsOf)
    const zooms = tabs.flatMap((t) => (t.kind === 'lens' && t.viewState?.zoom ? [t.viewState.zoom] : []))
    expect([...new Set(zooms)].sort()).toEqual(['lines', 'rows', 'stacked'])
    const neglect = tabs.filter((t) => t.kind === 'neglect')
    expect(neglect).toHaveLength(1)
    const projectTagIds = seed.tags.filter((t) => t.name.startsWith('Project: ')).map((t) => t.id)
    expect(neglect[0]?.config).toEqual({ colourBy: { kind: 'tags', tagIds: projectTagIds } })
    for (const layout of seed.layouts) {
      const picked = pickLayoutBody(JSON.parse(JSON.stringify(layout)) as RawLayoutBody)
      expect(picked.fixes, layout.name).toEqual([])
      expect(tabsOf(picked as unknown as DevSeed['layouts'][number]).map((t) => t.id), layout.name).toEqual(tabsOf(layout).map((t) => t.id))
    }
  })

  it('stores a check-in filter the app reads unchanged', () => {
    const seed = seedFor()
    const checkin = readCheckinFilterSetting(setting(seed, 'checkinTaskFilter')!)
    expect(checkin.fixes).toEqual([])
    expect(checkin.filter.statusIds).toEqual([DEV_SEED_IDS.statuses.parked])
    expect(checkin.filter.negate).toEqual({ statusIds: true })
  })
})

describe('the dev seed’s map', () => {
  it('holds the starter kinds, as the app writes them (their meanings read from their glyphs, as a kind stored without one is)', () => {
    expect(DEV_SEED_MAP_KINDS.map(({ name, icon, lineIcon, color }) => ({ name, icon, lineIcon, color }))).toEqual(MAP_STARTER_KINDS.map(({ name, icon, lineIcon, color }) => ({ name, icon, lineIcon, color })))
    expect(DEV_SEED_MAP_KINDS.map((k) => mapKindMeaning(k))).toEqual(MAP_STARTER_KINDS.map((k) => k.meaning))
    expect(seedFor().mapKinds.map((k) => k.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('is the boards’ example: 45 items in parts, a sequence, loose notes, kinds, notes, links and an arrow, dates, a timeline, a chart and a board', () => {
    const [map] = seedFor().maps
    if (!map) throw new Error('the seed has no map')
    expect(map.id).toBe(DEV_SEED_IDS.maps.springFair)
    expect(map.nodes).toHaveLength(48)
    expect(new Set(map.nodes.map((n) => n.id)).size).toBe(48)
    expect(map.nodes.filter((n) => n.role === 'part' || n.role === 'item')).toHaveLength(45)
    expect(map.nodes.filter((n) => n.role === 'chart').map((n) => n.text)).toEqual(['How big each job is'])
    expect(map.nodes.filter((n) => n.role === 'board').map((n) => n.text)).toEqual(['Who does what'])
    expect(map.nodes.filter((n) => n.role === 'timeline').map((n) => n.text)).toEqual(['Fair timeline'])
    expect(map.nodes.some((n) => n.role === 'part' && n.start !== undefined)).toBe(true)
    expect(map.nodes.filter((n) => n.role === 'item' && n.start !== undefined).length).toBeGreaterThan(3)
    expect(map.nodes.filter((n) => n.parentId === null && n.role === 'part').map((n) => n.text)).toEqual(['The idea', 'Where do we hold it?', 'What we have', 'Getting ready'])
    expect(map.nodes.some((n) => n.steps === true)).toBe(true)
    expect(map.nodes.filter((n) => n.parentId === null && n.role === 'item' && n.at !== undefined)).toHaveLength(2)
    expect(map.nodes.filter((n) => n.parentId === null && n.at === undefined)).toHaveLength(2)
    expect(map.nodes.filter((n) => n.notes !== undefined).length).toBeGreaterThan(0)
    const kindIds = new Set(map.nodes.flatMap((n) => (n.kindId === undefined ? [] : [n.kindId])))
    expect([...kindIds].every((id) => seedFor().mapKinds.some((k) => k.id === id))).toBe(true)
    expect(map.links.filter((l) => l.arrow)).toHaveLength(1)
    expect(map.links.filter((l) => !l.arrow)).toHaveLength(2)
    expect(mapFixes(JSON.parse(JSON.stringify(map)) as Record<string, unknown>)).toEqual([])
  })

  /** The seed's map as the app holds it, its table and what the table's cells show. */
  const seededTable = () => {
    const [map] = seedFor().maps
    const table = map?.nodes.find((n) => n.text === 'Getting ready')
    if (!map || !table) throw new Error('the seed has no table')
    const kids = kidsByParent(map)
    const column = (name: string) => {
      const found = table.columns?.find((c) => c.name === name)
      if (!found) throw new Error(`the table has no column ${name}`)
      return found
    }
    const values = gridValues(kids, table)
    const rows = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']
    return { map, table, kids, column, values, rows, shown: (name: string, ids: readonly string[] = rows) => ids.map((id) => values.shown(id, column(name).id)) }
  }

  it('shows “Getting ready” as a table: options, two columns of numbers, a formula worked out from them, and a sum on each heading row', () => {
    const { map, table, column, shown } = seededTable()
    expect(table.form).toBe('grid')
    expect(table.columns?.map((c) => c.name)).toEqual(['Owner', 'Helpers', 'Hours', 'Work'])
    // The options are the owners in the cells, and one nobody has yet.
    expect(column('Owner').options).toEqual(['Me', 'Stall lead', 'Kitchen', 'Street reps', 'Committee'])
    expect(shown('Owner')).toEqual(['Me', 'Stall lead', 'Kitchen', 'Me', 'Street reps', 'Me'])
    expect(shown('Helpers')).toEqual(['2', '4', '4', '1', '5', '2'])
    expect(shown('Hours')).toEqual(['4', '2', '4', '5', '2', '1'])
    // No row has a Work cell of its own: each shows the column's formula.
    expect(column('Work').formula).toBe('=Helpers * Hours')
    expect(map.nodes.some((n) => n.role === 'item' && n.cells?.[column('Work').id] !== undefined)).toBe(false)
    expect(shown('Work')).toEqual(['8', '8', '16', '5', '10', '2'])
    // Two boxes inside the table are its heading rows, each summing its own rows.
    expect(map.nodes.filter((n) => n.parentId === table.id).map((n) => [n.role, n.text])).toEqual([['part', 'The site'], ['part', 'The plan']])
    expect(shown('Helpers', ['site', 'plan'])).toEqual(['10', '8'])
    expect(shown('Work', ['site', 'plan'])).toEqual(['32', '17'])
    // Only that part is a grid.
    expect(map.nodes.filter((n) => n.form === 'grid')).toHaveLength(1)
  })

  it('colors the table: a rule per owner, a scale along the hours, and rules on the work', () => {
    const { column, values, rows } = seededTable()
    const colors = (name: string) => rows.map((id) => cellColor(column(name), values, id))
    expect(column('Owner').colors?.kind).toBe('rules')
    expect(colors('Owner')).toEqual(['#5b8def', '#4fb286', '#e9a23b', '#5b8def', '#a78bfa', '#5b8def'])
    expect(column('Hours').colors?.kind).toBe('scale')
    // The fewest hours take the low color, the most the high one, the rest something between.
    const hours = colors('Hours')
    expect(hours[5]).toBe('#5b8def')
    expect(hours[3]).toBe('#e9a23b')
    expect(new Set(hours).size).toBe(4)
    expect(colors('Work')).toEqual(['#e9a23b', '#e9a23b', '#e07a9a', '#4fb286', '#e07a9a', '#4fb286'])
    expect(column('Helpers').colors).toBeUndefined()
  })

  it('draws a chart of the table: a dot per row by hours and helpers, colored by owner, 2 by 2 with named corners shaded by the work', () => {
    const { map, kids, table, values } = seededTable()
    const node = map.nodes.find((n) => n.role === 'chart')
    if (!node) throw new Error('the seed has no chart')
    expect(node.reads).toBe(table.id)
    const chart = readChart(map, kids, node, (item) => item.text, values)
    if (chart.state !== 'drawn') throw new Error(`the chart is not drawn: ${chart.state}`)
    expect([chart.x.column.name, chart.y.column.name]).toEqual(['Hours', 'Helpers'])
    expect(chart.dots.map((d) => `${d.id} ${d.xText},${d.yText} ${d.color}`)).toEqual([
      'p1 4,2 #5b8def', 'p2 2,4 #4fb286', 'p3 4,4 #e9a23b', 'p4 5,1 #5b8def', 'p5 2,5 #a78bfa', 'p6 1,2 #5b8def',
    ])
    // No two rows on one spot.
    expect(new Set(chart.dots.map((d) => `${d.x},${d.y}`)).size).toBe(6)
    expect([chart.x.bands.length, chart.y.bands.length]).toEqual([2, 2])
    expect(chart.corners).toEqual(['Many hands', 'Big jobs', 'Small jobs', 'Long hauls'])
    expect(chart.shades).toHaveLength(4)
    expect(new Set(chart.shades.map((s) => s.color))).toEqual(new Set(['#4fb286', '#e9a23b', '#e07a9a']))
    expect(chart.colorKey?.name).toBe('Owner')
    expect(chart.shadeKey?.name).toBe('Work')
  })

  it('draws a board of the table: a lane per owner, the unused one empty, a row per box', () => {
    const { map, kids, table, values } = seededTable()
    const node = map.nodes.find((n) => n.role === 'board')
    if (!node) throw new Error('the seed has no board')
    expect(node.reads).toBe(table.id)
    const board = readBoard(map, kids, node, undefined, values)
    if (board.state !== 'drawn') throw new Error(`the board is not drawn: ${board.state}`)
    expect(board.lanes.map((l) => `${l.option} ${l.count} ${l.color}`)).toEqual(['Me 3 #5b8def', 'Stall lead 1 #4fb286', 'Kitchen 1 #e9a23b', 'Street reps 1 #a78bfa', 'Committee 0 null'])
    expect(board.rows.map((r) => [r.box?.text, r.lanes.map((cards) => cards.map((c) => c.id).join(' '))])).toEqual([
      ['The site', ['p1', 'p2', 'p3', '', '']],
      ['The plan', ['p4 p6', '', '', 'p5', '']],
    ])
  })

  it('ties two items to seeded tasks, each with the task’s title as its words', () => {
    const seed = seedFor()
    const tasks = seed.maps.flatMap((m) => m.nodes).filter((n) => n.taskId !== undefined)
    expect(tasks).toHaveLength(2)
    for (const n of tasks) expect(seed.todos.find((t) => t.id === n.taskId)?.title).toBe(n.text)
  })
})

describe('dev seed → prepareImport → restore', () => {
  it('restores every table whole', async () => {
    const seed = seedFor()
    await importSeed(seed)
    expect(db.verno).toBe(CURRENT_DB_VERSION)
    for (const table of ALL_DATA_TABLES) {
      const rows = (seed as unknown as Record<string, unknown[]>)[table.name] ?? []
      expect(await table.count(), `${table.name} count`).toBe(rows.length)
    }
  })

  it('leaves nothing for the audit', async () => {
    await importSeed(seedFor())
    const report = await auditData()
    expect(report.issues.map((i) => `${i.table}: ${i.description}`)).toEqual([])
  })

  it('holds often delayed tasks under the real rule, and a control that is not', async () => {
    const seed = seedFor()
    await importSeed(seed)
    const todos = await db.todos.toArray()
    const updates = new Map<number, { date: Date }[]>()
    for (const u of await db.statusUpdates.toArray()) updates.set(u.todoId, [...(updates.get(u.todoId) ?? []), { date: u.date }])
    const delayed = computeOftenDelayed({
      tasks: todos as PersistedTodoItem[],
      events: await db.todoEvents.toArray(),
      statusUpdates: updates,
      weekStartsOn: 1,
      planLogSince: new Date(setting(seed, 'planLogSince')!),
      historyLogSince: new Date(setting(seed, 'historyLogSince')!),
      now: new Date(seed.exportedAt),
      after: DEFAULT_OFTEN_DELAYED_AFTER,
    })
    const countOf = (title: string) => delayed.get(todos.find((t) => t.title === title)!.id!)?.count
    expect(countOf(OFTEN_DELAYED_TITLES.dueMoved)).toBe(3)
    expect(countOf(OFTEN_DELAYED_TITLES.followupMissed)).toBe(3)
    expect(countOf(OFTEN_DELAYED_TITLES.planMoved)).toBe(4)
    expect(countOf(OFTEN_DELAYED_TITLES.control)).toBeUndefined()
  })

  it('keeps the Focus list in its manual order', async () => {
    const seed = seedFor()
    await importSeed(seed)
    const focusIds = (await db.todos.toArray()).filter((t) => t.focus).map((t) => t.id)
    const ranks = (await db.listOrders.where('listDefinitionId').equals(DEV_SEED_IDS.lists.focus).toArray())
      .sort((a, b) => a.rank - b.rank)
    expect(ranks.map((r) => r.todoId).sort((a, b) => a - b)).toEqual([...focusIds].sort((a, b) => (a ?? 0) - (b ?? 0)))
    expect(ranks).toHaveLength(6)
  })
})
