import { describe, it, expect, vi } from 'vitest'
import { SCHEMA_VERSION_KEY } from '../../data/file-version'

/**
 * Older-build refusal tests: each schema version compares the imported file's
 * `__schemaVersion` and the stored IndexedDB version against its pinned
 * `CURRENT_DB_VERSION`. Refusing newer data prevents silent layout/task loss
 * on downgrade.
 */

const CASES = [
  {
    readerVersion: 87,
    newerVersion: 88,
    what: 'v87 (List wall) reading v88 (List board)',
    filePayload: {
      layouts: [{
        id: 1, name: 'Home', sortOrder: 0, createdAt: '2026-11-23T09:00:00.000Z', modifiedAt: '2026-11-23T09:00:00.000Z',
        grid: { columns: [{ id: 'c', weight: 1 }], rows: [{ id: 'r', weight: 1 }] },
        cells: [{ id: 'k', area: { col: 0, row: 0, colSpan: 1, rowSpan: 1 }, tabs: [{ id: 'w', kind: 'shortcuts', config: { source: 'layout' } }] }],
      }],
      settings: [],
    },
  },
  {
    readerVersion: 88,
    newerVersion: 89,
    what: 'v88 (held Unplanned) reading v89',
    filePayload: {
      todos: [{
        id: 1, uid: 'u1', title: 'Call', isCompleted: false, sortOrder: 0, nextFollowupAt: '2026-11-23T09:00:00.000Z',
        createdAt: '2026-11-23T09:00:00.000Z', modifiedAt: '2026-11-23T09:00:00.000Z',
      }],
      settings: [],
    },
  },
  {
    readerVersion: 89,
    newerVersion: 90,
    what: 'v89 reading v90 (Numbers widgets)',
    filePayload: {
      layouts: [{
        id: 1, name: 'Daily', sortOrder: 0, createdAt: '2026-11-24T09:00:00.000Z', modifiedAt: '2026-11-24T09:00:00.000Z',
        grid: { columns: [{ id: 'c1', weight: 1000 }], rows: [{ id: 'r1', weight: 1000 }] },
        cells: [{ id: 'k', area: { col: 0, row: 0, colSpan: 1, rowSpan: 1 }, tabs: [{ id: 'w', kind: 'numbers', config: { items: [] } }] }],
      }],
      settings: [],
    },
  },
  {
    readerVersion: 90,
    newerVersion: 91,
    what: 'v90 reading v91 (no tab id shared between layouts)',
    filePayload: {
      layouts: [1, 2].map((id) => ({
        id, name: `Layout ${id}`, sortOrder: id, createdAt: '2026-12-06T09:00:00.000Z', modifiedAt: '2026-12-06T09:00:00.000Z',
        grid: { columns: [{ id: 'c1', weight: 1000 }], rows: [{ id: 'r1', weight: 1000 }] },
        cells: [{ id: 'k', area: { col: 0, row: 0, colSpan: 1, rowSpan: 1 }, tabs: [{ id: id === 1 ? 'w' : 'w-2', kind: 'notes', config: {} }] }],
      })),
      settings: [],
    },
  },
  {
    readerVersion: 91,
    newerVersion: 92,
    what: 'v91 reading v92 (every calendar stores its plans)',
    filePayload: {
      layouts: [{
        id: 1, name: 'Week', sortOrder: 0, createdAt: '2026-12-06T09:00:00.000Z', modifiedAt: '2026-12-06T09:00:00.000Z',
        grid: { columns: [{ id: 'c1', weight: 1000 }], rows: [{ id: 'r1', weight: 1000 }] },
        cells: [{ id: 'k', area: { col: 0, row: 0, colSpan: 1, rowSpan: 1 }, tabs: [{ id: 'cal', kind: 'calendar', config: { dateTypes: { due: true, followup: true, plan: false } } }] }],
      }],
      settings: [],
    },
  },
  {
    readerVersion: 92,
    newerVersion: 93,
    what: 'v92 reading v93 (Maps)',
    filePayload: {
      maps: [{
        id: 1, name: 'Plan', sortOrder: 0, view: 'outline', createdAt: '2026-12-07T09:00:00.000Z', modifiedAt: '2026-12-07T09:00:00.000Z',
        nodes: [{ id: 'n1', parentId: null, order: 0, role: 'item', text: 'Ask' }], links: [],
      }],
      mapKinds: [{ id: 1, name: 'Question', icon: 'question', color: '#5b8def', sortOrder: 0 }],
      settings: [],
    },
  },
  {
    readerVersion: 93,
    newerVersion: 94,
    what: 'v93 (Focus a priority) reading v94 (Urgent and Important)',
    filePayload: {
      todos: [{
        id: 1, uid: 'u1', title: 'Call', isCompleted: false, sortOrder: 0, important: true,
        createdAt: '2026-12-20T09:00:00.000Z', modifiedAt: '2026-12-20T09:00:00.000Z',
      }],
      settings: [],
    },
  },
] as const

async function loadAtVersion(readerVersion: number) {
  vi.resetModules()
  vi.doMock('../../data/database', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../data/database')>()),
    CURRENT_DB_VERSION: readerVersion,
  }))
  const { prepareImport } = await import('../../data/import-pipeline')
  const { db } = await import('../../data/database')
  const { checkTooNewDB } = await import('../../services/migration-check')
  return { prepareImport, db, checkTooNewDB }
}

describe.each(CASES)('older build $what', ({ readerVersion, newerVersion, filePayload }) => {
  it(`refuses a v${newerVersion} file as too new for v${readerVersion}`, async () => {
    const { prepareImport } = await loadAtVersion(readerVersion)
    const result = prepareImport({
      [SCHEMA_VERSION_KEY]: newerVersion,
      ...filePayload,
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reason).toBe('too-new')
    expect(result.error).toContain(`schema v${newerVersion}`)
    expect(result.error).toContain(`up to v${readerVersion}`)
  })

  it(`refuses a browser database a v${newerVersion} (or later) build opened`, async () => {
    const { db, checkTooNewDB } = await loadAtVersion(readerVersion)
    await db.open()
    db.close()
    const found = await checkTooNewDB()
    expect(found?.buildVersion).toBe(readerVersion)
    expect(found?.storedVersion).toBeGreaterThanOrEqual(newerVersion)
    await db.delete()
  })
})
