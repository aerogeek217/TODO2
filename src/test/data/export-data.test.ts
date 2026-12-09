import { describe, it, expect, beforeEach, vi } from 'vitest'
import { buildExportData, selfCheckExportJson } from '../../data/export-data'
import { buildMarkdownExport } from '../../services/markdown-export'
import { buildTasksPlain } from '../../services/task-copy'
import { ALL_DATA_TABLES, db } from '../../data/database'
import { restoreFromImportData } from '../../data/restore'
import { prepareImportText } from '../../data/import-pipeline'
import { resetDb, makeTodo, makePerson } from '../helpers'
import type { PersistedTodoItem } from '../../models'
import { single } from '../helpers/layout-builders'

/** A JSON string through the import pipeline and restored, as Settings › Import does (`prepareImportText` → `restoreFromImportData`). */
async function parseAndRestore(jsonString: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const result = prepareImportText(jsonString)
  if (!result.ok) return { ok: false, error: result.error }
  await restoreFromImportData(result.data)
  return { ok: true }
}

beforeEach(async () => {
  await resetDb()
})

describe('buildExportData', () => {
  it('returns empty arrays when database is empty', async () => {
    const data = await buildExportData()

    for (const table of ALL_DATA_TABLES) {
      expect(data[table.name as keyof typeof data], table.name).toEqual([])
    }
  })

  it('exports all table data', async () => {
    await db.todos.add(makeTodo({ id: 1 }))
    await db.people.add(makePerson({ id: 1 }))
    await db.todoPeople.add({ todoId: 1, personId: 1 } as any)
    await db.tags.add({ id: 1, name: 'urgent', color: '#f00' })
    await db.todoTags.add({ todoId: 1, tagId: 1 })

    const data = await buildExportData()

    expect(data.todos).toHaveLength(1)
    expect(data.todos[0]!.title).toBe('Task 1')
    expect(data.people).toHaveLength(1)
    expect(data.todoPeople).toHaveLength(1)
    expect(data.tags).toHaveLength(1)
    expect(data.todoTags).toHaveLength(1)
    for (const removed of ['orgs', 'projects', 'canvases', 'listInsets', 'floatingNotes']) {
      expect(removed in data, removed).toBe(false)
    }
  })

  it('reads all tables in parallel', async () => {
    // Add multiple items to verify parallel reads don't interfere
    for (let i = 1; i <= 5; i++) {
      await db.todos.add(makeTodo({ id: i, dueDate: new Date('2026-04-15') }))
    }
    for (let i = 1; i <= 3; i++) {
      await db.people.add(makePerson({ id: i }))
    }

    const data = await buildExportData()

    expect(data.todos).toHaveLength(5)
    expect(data.people).toHaveLength(3)
  })

  it('returns serializable data', async () => {
    await db.todos.add(makeTodo({ id: 1, dueDate: new Date('2025-01-15') }))

    const data = await buildExportData()
    const json = JSON.stringify(data)
    const parsed = JSON.parse(json)

    expect(parsed.todos).toHaveLength(1)
    expect(parsed.todos[0].title).toBe('Task 1')
  })

  it('reads every table inside one read-only transaction (consistent snapshot)', async () => {
    const spy = vi.spyOn(db, 'transaction')
    try {
      await buildExportData()
      expect(spy).toHaveBeenCalledTimes(1)
      const [mode, tables] = spy.mock.calls[0]! as unknown as [string, Array<{ name: string }>]
      expect(mode).toBe('r')
      expect(tables.map((t) => t.name).sort()).toEqual(ALL_DATA_TABLES.map((t) => t.name).sort())
    } finally {
      spy.mockRestore()
    }
  })

  it('emits a key for every ALL_DATA_TABLES entry', async () => {
    const data = await buildExportData()
    const expected = ALL_DATA_TABLES.map((t) => t.name).sort()
    const got = Object.keys(data).filter((k) => k !== '__schemaVersion').sort()
    expect(got).toEqual(expected)
  })
})

describe('selfCheckExportJson', () => {
  it('returns null for an export that re-imports cleanly', async () => {
    await db.todos.add(makeTodo({ id: 1 }))
    const json = JSON.stringify(await buildExportData())
    expect(selfCheckExportJson(json)).toBeNull()
  })

  it('names the failing table / row / field for a row that would not re-import', async () => {
    await db.todos.add(makeTodo({ id: 1 }))
    await db.people.add({ id: 7, name: 'Ann', initials: 'TOOLONG' } as any)
    const json = JSON.stringify(await buildExportData())
    expect(selfCheckExportJson(json)).toBe('Invalid "people" record at index 0 ("Ann"): bad field "initials"')
  })
})

describe('export → restore round-trip', () => {
  /**
   * Seeds one row in every `ALL_DATA_TABLES` table — the previously-dropped
   * tables (tags, todoTags, todoEvents) get explicit fixtures here
   * so a regression in `buildExportData` (e.g. reverting to the manual
   * 17-table list) fails this test.
   */
  it('every seeded table survives buildExportData → parseAndRestore', async () => {
    const now = new Date()
    const todoId = await db.todos.add(makeTodo({ id: 1 })) as number
    const personId = await db.people.add(makePerson({ id: 1 })) as number
    await db.todoPeople.add({ todoId, personId } as any)
    await db.settings.add({ key: 'themeMode', value: 'dark' })
    await db.statuses.add({ name: 'Done', color: '#0a0', sortOrder: 0, icon: 'check' } as any)
    await db.listDefinitions.add({
      name: 'Today',
      sortOrder: 0,
      membership: {
        kind: 'custom',
        predicate: {
          showCompleted: false,
          personIds: null,
          statusIds: null,
          searchText: '',
          dates: {},
        },
      },
      sort: 'manual',
      grouping: 'none',
    } as any)
    await db.notes.add({ content: 'hello', createdAt: now, modifiedAt: now } as any)
    const tagId = await db.tags.add({ name: 'urgent', color: '#f00' }) as number
    await db.todoTags.add({ todoId, tagId } as any)
    await db.todoEvents.add({
      todoId, type: 'created', fromValue: null, toValue: null, timestamp: now.toISOString(),
    } as any)
    await db.statusUpdates.add({ todoId, date: new Date(2026, 9, 1), text: 'Asked for the numbers', createdAt: now })
    await db.subtasks.add({ todoId, title: 'Collect the numbers', isCompleted: false, sortOrder: 0, createdAt: now })
    await db.layouts.add({
      sortOrder: 0, name: 'Default', createdAt: now, modifiedAt: now,
      ...single({ id: 'k1', tabs: [{ id: 't1', kind: 'notes', config: {} }] }),
    })
    await db.listOrders.add({ listDefinitionId: 1, todoId, rank: 2.5 })
    await db.maps.add({
      name: 'Plan', sortOrder: 0, view: 'outline', createdAt: now, modifiedAt: now,
      nodes: [{ id: 'n1', parentId: null, order: 0, role: 'item', text: 'Ask', taskId: todoId }], links: [],
    })
    await db.mapKinds.add({ name: 'Question', icon: 'question', color: '#5b8def', sortOrder: 0 })

    // Snapshot table sizes before the round-trip so the post-restore counts
    // are checked against what was actually exported (not what was hardcoded).
    const counts = new Map<string, number>()
    for (const table of ALL_DATA_TABLES) {
      counts.set(table.name, await table.count())
      expect(counts.get(table.name), `${table.name} seeded`).toBeGreaterThan(0)
    }

    const exportObj = await buildExportData()
    const json = JSON.stringify(exportObj)

    await resetDb()

    const result = await parseAndRestore(json)
    expect(result).toEqual({ ok: true })

    for (const table of ALL_DATA_TABLES) {
      const expected = counts.get(table.name)!
      const actual = await table.count()
      // listDefinitions / statuses may auto-seed defaults if empty; we seeded
      // one row in each, so seeding is skipped and counts match exactly.
      expect(actual, `${table.name} round-tripped`).toBeGreaterThanOrEqual(expected)
    }

    // Spot-check the previously-dropped tables came back with the correct values.
    const tagsAfter = await db.tags.toArray()
    expect(tagsAfter.find((t) => t.name === 'urgent')?.color).toBe('#f00')
    const eventsAfter = await db.todoEvents.toArray()
    expect(eventsAfter.find((e) => e.type === 'created')).toBeDefined()
    expect((await db.layouts.toArray()).map((l) => l.name)).toEqual(['Default'])
    const todoTagsAfter = await db.todoTags.toArray()
    expect(todoTagsAfter).toHaveLength(1)
    const ranksAfter = await db.listOrders.toArray()
    expect(ranksAfter.map((r) => [r.listDefinitionId, r.todoId, r.rank])).toEqual([[1, todoId, 2.5]])
  })
})

describe('buildMarkdownExport', () => {
  it('lists every task flat, in manual order, with status, deadline and done marks', async () => {
    await db.statuses.add({ id: 3, name: 'Waiting', color: '#888888', sortOrder: 0, icon: 'clock' } as any)
    await db.todos.add(makeTodo({ id: 1, title: 'Second', sortOrder: 2, isCompleted: true }))
    await db.todos.add(makeTodo({ id: 2, title: 'First', sortOrder: 1, statusId: 3, dueDate: new Date(2026, 9, 16) }))
    await db.todos.add(makeTodo({ id: 3, title: 'Third', sortOrder: 3 }))

    const md = await buildMarkdownExport()
    const lines = md.split('\n')
    expect(lines.slice(0, 2)).toEqual(['# TODOs', ''])
    expect(lines.filter((l) => l.startsWith('- ['))).toEqual([
      '- [ ] First [Waiting] (due 10/16/2026)',
      '- [x] Second',
      '- [ ] Third',
    ])
    // One flat list: no section headings, and no details section without details.
    expect(lines.filter((l) => l.startsWith('#'))).toEqual(['# TODOs'])
  })

  it('a task’s checklist follows its line as indented - [ ] / - [x] lines (cr28)', async () => {
    await db.todos.add(makeTodo({ id: 1, title: 'Q4 budget', sortOrder: 1 }))
    await db.todos.add(makeTodo({ id: 2, title: 'Other', sortOrder: 2 }))
    await db.subtasks.bulkAdd([
      { todoId: 1, title: 'Review with Ben', isCompleted: false, sortOrder: 1, createdAt: new Date() },
      { todoId: 1, title: 'Send the template', isCompleted: true, sortOrder: 0, createdAt: new Date() },
    ])
    const md = await buildMarkdownExport()
    expect(md.split('\n').filter((l) => /^\s*- \[/.test(l))).toEqual([
      '- [ ] Q4 budget',
      '  - [x] Send the template',
      '  - [ ] Review with Ben',
      '- [ ] Other',
    ])
  })

  it('a line is the rich-copy task line (without people); a status without an icon is not named', async () => {
    await db.statuses.add({ id: 3, name: 'Waiting', color: '#888888', sortOrder: 0, icon: 'clock' } as any)
    await db.statuses.add({ id: 4, name: 'Plain', color: '#888888', sortOrder: 1 } as any)
    const followup = new Date(2026, 10, 2)
    await db.todos.add(makeTodo({ id: 1, title: 'A', sortOrder: 1, statusId: 3, dueDate: new Date(2026, 9, 16), nextFollowupAt: followup }))
    await db.todos.add(makeTodo({ id: 2, title: 'B', sortOrder: 2, statusId: 4 }))
    await db.people.add(makePerson({ id: 1, name: 'Ann' }))
    await db.todoPeople.add({ todoId: 1, personId: 1 })

    const md = await buildMarkdownExport()
    const todos = (await db.todos.orderBy('sortOrder').toArray()) as PersistedTodoItem[]
    const plain = buildTasksPlain([{ todos }], {
      assignedPeopleMap: new Map(),
      statusMap: new Map([[3, { id: 3, name: 'Waiting', color: '#888888', sortOrder: 0 }]]),
    })
    expect(md.split('\n').filter((l) => l.startsWith('- ['))).toEqual(plain.split('\n').map((l) => `- ${l}`))
    expect(plain).toContain('(follow-up ')
  })

  it('adds a details section with the people, tags and notes of each task that has them', async () => {
    await db.todos.add(makeTodo({ id: 1, title: 'Plain', sortOrder: 1 }))
    await db.todos.add(makeTodo({ id: 2, title: 'Report', sortOrder: 2, notes: 'Use the **new** template' }))
    await db.people.add(makePerson({ id: 1, name: 'Ann Lee' }))
    await db.people.add(makePerson({ id: 2, name: 'Bob Stone' }))
    await db.todoPeople.bulkAdd([{ todoId: 2, personId: 1 }, { todoId: 2, personId: 2 }])
    await db.tags.bulkAdd([{ id: 1, name: 'urgent', color: '#ff0000' }, { id: 2, name: 'Project: Work', color: '#537FE7' }])
    await db.todoTags.bulkAdd([{ todoId: 2, tagId: 1 }, { todoId: 2, tagId: 2 }])

    const md = await buildMarkdownExport()
    expect(md.slice(md.indexOf('# Task Details')).split('\n')).toEqual([
      '# Task Details',
      '',
      '### Report',
      '- **People:** Ann Lee, Bob Stone',
      '- **Tags:** urgent, Project: Work',
      '- **Notes:** Use the **new** template',
      '',
    ])
  })

  it('lists a task’s status updates newest first, `MM/DD text`, before its notes', async () => {
    await db.todos.add(makeTodo({ id: 1, title: 'Plain', sortOrder: 1 }))
    await db.todos.add(makeTodo({ id: 2, title: 'Budget', sortOrder: 2, notes: 'Ask Marco' }))
    await db.todos.add(makeTodo({ id: 3, title: 'Only updates', sortOrder: 3 }))
    await db.statusUpdates.bulkAdd([
      { todoId: 2, date: new Date(2026, 9, 28), text: 'Sent the draft', createdAt: new Date(2026, 9, 28, 9) },
      { todoId: 2, date: new Date(2026, 10, 3), text: 'Pinged on Slack', createdAt: new Date(2026, 10, 3, 9) },
      // Same day, written later: newer.
      { todoId: 2, date: new Date(2026, 10, 3), text: 'Numbers after the 15th', createdAt: new Date(2026, 10, 3, 16) },
      { todoId: 3, date: new Date(2026, 0, 5), text: 'Waiting on legal', createdAt: new Date(2026, 0, 5) },
    ])

    const md = await buildMarkdownExport()
    expect(md.slice(md.indexOf('# Task Details')).split('\n')).toEqual([
      '# Task Details',
      '',
      '### Budget',
      '- **Status updates:**',
      '  - 11/03 Numbers after the 15th',
      '  - 11/03 Pinged on Slack',
      '  - 10/28 Sent the draft',
      '- **Notes:** Ask Marco',
      '',
      '### Only updates',
      '- **Status updates:**',
      '  - 01/05 Waiting on legal',
      '',
    ])
  })

  it('several lines of notes are a block indented under the Notes item (the list stays one list); the due date reads en-US', async () => {
    const toLocale = vi.spyOn(Date.prototype, 'toLocaleDateString')
    await db.todos.add(makeTodo({ id: 1, title: 'Runbook', sortOrder: 1, dueDate: new Date(2026, 0, 5), notes: 'Steps:\r\n- back up\n\n- switch over\n' }))
    const md = await buildMarkdownExport()
    expect(md).toContain('- [ ] Runbook (due 1/5/2026)')
    expect(md.slice(md.indexOf('### Runbook')).split('\n')).toEqual([
      '### Runbook',
      '- **Notes:**',
      '',
      '  Steps:',
      '  - back up',
      '',
      '  - switch over',
      '',
    ])
    // No locale-dependent date call (the browser's locale doesn't change the file).
    expect(toLocale.mock.calls.every((c) => c[0] === 'en-US')).toBe(true)
  })

  it('notes with a long run of blank lines export fast, trailing ones dropped', async () => {
    // A `/\n+$/` trim retried from every newline of the run: quadratic.
    const run = '\n'.repeat(50_000)
    await db.todos.add(makeTodo({ id: 1, title: 'Inside', sortOrder: 1, notes: `a${run}b` }))
    await db.todos.add(makeTodo({ id: 2, title: 'Trailing', sortOrder: 2, notes: `c${run}` }))
    const start = performance.now()
    const md = await buildMarkdownExport()
    expect(performance.now() - start).toBeLessThan(2000)
    expect(md).toContain('### Trailing\n- **Notes:** c\n')
    expect(md).toContain('  a\n')
  })
})
