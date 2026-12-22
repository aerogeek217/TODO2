import Dexie, { type DBCoreMutateRequest, type Table } from 'dexie'
import type { TodoItem, Person, TodoPerson, Backup, Status, Note, Tag, TodoTag, TodoEvent, StatusUpdate, Subtask, ListOrder } from '../models'
import type { ListDefinition } from '../models/list-definition'
import type { WorkspaceLayout } from '../models/workspace-layout'
import type { MapDoc } from '../models/maps/map-doc'
import type { MapKind } from '../models/maps/map-kind'
import { MUTATION_NEUTRAL_SETTING_KEYS, SETTING_KEYS } from './setting-keys'
import { DEFAULT_ENTITY_COLOR } from '../constants'
import { DATA_TABLE_NAMES, type DataTableName, type DataTableRows } from './tables'
import { registerModuleReset } from '../utils/module-reset'
import { applySchemaUpgradeInTx } from './schema-upgrades'
import { retagRetiredBackups } from './upgrades/v92'

export interface SettingRow {
  key: string
  value: string
}

/**
 * Authoritative current Dexie schema version: the highest `this.version(N)`
 * the database declares below — a schema step raises this constant in the
 * same edit. Exports are stamped with it, and a database or file above it (a
 * newer build saved it) is refused (`services/migration-check`,
 * `DatabaseTooNewError`, `prepareImport`). A vitest asserts
 * `db.verno === CURRENT_DB_VERSION` after open, so a `this.version(N+1)`
 * without raising this constant fails the suite.
 */
export const CURRENT_DB_VERSION = 94

/**
 * Lowest database version this build reads. A browser database whose
 * on-disk version — or a file (export, backup, task archive) whose
 * `__schemaVersion` — is below this floor, or a file with no version marker,
 * is refused: nothing in it is read, nothing is written, and there is no way
 * to go on anyway (the upgrades for older shapes are gone). The refusal says
 * which build can still upgrade it (`BELOW_FLOOR_BUILD`).
 *
 * Files at or above the floor import through the permanent upgrade pipeline
 * (`data/schema-upgrades.ts` → `upgradeDataSet`), which runs the same
 * per-version transforms as the Dexie `.upgrade()` callbacks.
 *
 * Policy: PINNED as a literal. Never raise it automatically (and never derive
 * it from CURRENT_DB_VERSION) — raising it is a deliberate, user-approved
 * decision, because it stops older backups and exports from importing.
 * Raising it also permits deleting the registry entries at or below the new
 * floor.
 *
 * Raised from 68 to 87 on 2026-11-23 (user-approved): the upgrades from v68
 * to v87 were removed with it.
 */
export const OLDEST_SUPPORTED_DB_VERSION = 87

/**
 * The build that still upgrades data below the floor (the last one before
 * the floor was raised; an earlier build would re-export it at its own, still
 * too old, version) — named in every below-floor refusal. Changes with the
 * floor.
 */
export const BELOW_FLOOR_BUILD = 'the last TODO2 build from before 2026-11-23'

/** What a build says when the browser's database was written by a newer one (schema `storedVersion`). */
export function tooNewDatabaseMessage(storedVersion: number, buildVersion: number = CURRENT_DB_VERSION): string {
  return `This browser’s TODO2 data was saved by a newer version of TODO2 (schema v${storedVersion}); this version supports up to v${buildVersion}. Nothing was read or changed. Reload the page to get the newer version.`
}

/**
 * What a build says when the browser's database is below the floor (schema
 * `storedVersion`; `null` when the browser can't tell — the open refused it).
 */
export function tooOldDatabaseMessage(storedVersion: number | null, floorVersion: number = OLDEST_SUPPORTED_DB_VERSION): string {
  const saved = storedVersion === null ? 'an older version of TODO2' : `an older version of TODO2 (schema v${storedVersion})`
  return `This browser’s TODO2 data was saved by ${saved}; this version reads v${floorVersion} and newer. Nothing was read or changed. To keep it, open it in ${BELOW_FLOOR_BUILD}, which upgrades it, then reload this version.`
}

/**
 * The browser's database was written by a newer build (its version is above
 * `CURRENT_DB_VERSION`): opening it fails with this, so nothing in it is
 * read or written here — Dexie would otherwise open it at its own version
 * and this build would read data it doesn't understand (and could write
 * that loss back).
 */
export class DatabaseTooNewError extends Error {
  readonly storedVersion: number

  constructor(storedVersion: number) {
    super(tooNewDatabaseMessage(storedVersion))
    this.name = 'DatabaseTooNewError'
    this.storedVersion = storedVersion
  }
}

/**
 * The browser's database is below the floor (`OLDEST_SUPPORTED_DB_VERSION`):
 * opening it fails with this from inside Dexie's upgrade, so the upgrade is
 * aborted and the database stays exactly as it was. `storedVersion` is
 * `null`: Dexie's upgrade doesn't say which version it found.
 */
export class DatabaseTooOldError extends Error {
  readonly storedVersion: number | null

  constructor(storedVersion: number | null) {
    super(tooOldDatabaseMessage(storedVersion))
    this.name = 'DatabaseTooOldError'
    this.storedVersion = storedVersion
  }
}

/** The error of class `type` behind `error` (Dexie wraps an open failure in the errors of later calls), if any. */
function findWrapped<T extends Error>(error: unknown, type: new (...args: never[]) => T): T | null {
  for (let e: unknown = error, depth = 0; e != null && depth < 5; depth++) {
    if (e instanceof type) return e
    e = (e as { inner?: unknown }).inner
  }
  return null
}

/** The `DatabaseTooNewError` behind `error`, if any. */
export function findDatabaseTooNew(error: unknown): DatabaseTooNewError | null {
  return findWrapped(error, DatabaseTooNewError)
}

/** The `DatabaseTooOldError` behind `error`, if any. */
export function findDatabaseTooOld(error: unknown): DatabaseTooOldError | null {
  return findWrapped(error, DatabaseTooOldError)
}

/** What another tab did to the database this tab has open: opened it at a newer version (upgrading it), or deleted it. */
export type DatabaseChangeElsewhere = 'upgraded' | 'deleted'

const changeListeners = new Set<(change: DatabaseChangeElsewhere) => void>()
const mutationListeners = new Set<() => void>()
let mutationTrackingSuppressed = 0
registerModuleReset(() => {
  changeListeners.clear()
  mutationTrackingSuppressed = 0
})

/**
 * Subscribes `listener` to committed writes across data tables (excluding
 * `backups` and `MUTATION_NEUTRAL_SETTING_KEYS`), once per transaction;
 * returns its unsubscribe.
 */
export function onLocalDataMutated(listener: () => void): () => void {
  mutationListeners.add(listener)
  return () => { mutationListeners.delete(listener) }
}

/** Runs `fn` with local mutation notifications suppressed (e.g. during a full DB restore). */
export async function withoutMutationTracking<T>(fn: () => Promise<T>): Promise<T> {
  mutationTrackingSuppressed++
  try {
    return await fn()
  } finally {
    mutationTrackingSuppressed--
  }
}

/** Tells the listeners a counted write committed (the middleware below decides what counts, when it is made). */
function notifyLocalMutation(): void {
  for (const listener of [...mutationListeners]) listener()
}

/**
 * Subscribes `listener` to another tab (or window) upgrading or deleting the
 * database while this tab has it open; returns its unsubscribe. Dexie then
 * closes this tab's connection so the other can go on, and every later write
 * here fails (the next open finds a newer database, `DatabaseTooNewError`):
 * the app blocks the page and asks for a reload (`DatabaseChangedElsewhereGuard`).
 */
export function onDatabaseChangedElsewhere(listener: (change: DatabaseChangeElsewhere) => void): () => void {
  changeListeners.add(listener)
  return () => { changeListeners.delete(listener) }
}

/**
 * The floor version's `.upgrade()`: Dexie runs a version's upgrade only for a
 * database older than that version, so for the floor's declaration that is
 * exactly a database below the floor. Throwing aborts the version-change
 * transaction — IndexedDB then undoes every store and index change of the
 * open, and the database keeps its old version and data.
 */
function refuseBelowFloor(): never {
  throw new DatabaseTooOldError(null)
}

/**
 * The store layout at the floor (v87): every table and index, as the
 * versions up to it left them. A later version's declaration lists only
 * what it changes.
 */
export interface StoreSchemaSpec {
  keyPath: string
  autoIncrement: boolean
  indexes: Array<{ name: string; keyPath: string | string[]; unique: boolean }>
}

/** Parses one Dexie store specification string (e.g. `'++id, &[a+b]'`) into IDB store & index metadata. */
export function parseDexieStoreSpec(spec: string): StoreSchemaSpec {
  const parts = spec.split(',').map((s) => s.trim()).filter(Boolean)
  const pk = parts[0]!
  const autoIncrement = pk.startsWith('++')
  const keyPath = autoIncrement ? pk.slice(2) : pk
  const indexes = parts.slice(1).map((raw) => {
    const unique = raw.startsWith('&')
    const name = unique ? raw.slice(1) : raw
    const idxKeyPath = name.startsWith('[') && name.endsWith(']')
      ? name.slice(1, -1).split('+').map((k) => k.trim())
      : name
    return { name, keyPath: idxKeyPath, unique }
  })
  return { keyPath, autoIncrement, indexes }
}

export const FLOOR_STORES = {
  todos: '++id, isCompleted, dueDate, sortOrder, statusId, &uid',
  people: '++id, name',
  settings: 'key',
  todoPeople: '++id, todoId, personId',
  backups: '++id, createdAt, trigger',
  statuses: '++id, sortOrder',
  listDefinitions: '++id, sortOrder',
  notes: '++id, modifiedAt',
  tags: '++id, name',
  todoTags: '++id, todoId, tagId',
  todoEvents: '++id, todoId, type, timestamp',
  statusUpdates: '++id, todoId, date',
  subtasks: '++id, todoId',
  layouts: '++id',
  listOrders: '++id, listDefinitionId, todoId, &[listDefinitionId+todoId]',
} as const

export class Todo2Database extends Dexie {
  todos!: Table<TodoItem, number>
  people!: Table<Person, number>
  settings!: Table<SettingRow, string>
  todoPeople!: Table<TodoPerson, number>
  backups!: Table<Backup, number>
  statuses!: Table<Status, number>
  listDefinitions!: Table<ListDefinition, number>
  notes!: Table<Note, number>
  tags!: Table<Tag, number>
  todoTags!: Table<TodoTag, number>
  todoEvents!: Table<TodoEvent, number>
  statusUpdates!: Table<StatusUpdate, number>
  subtasks!: Table<Subtask, number>
  layouts!: Table<WorkspaceLayout, number>
  listOrders!: Table<ListOrder, number>
  maps!: Table<MapDoc, number>
  mapKinds!: Table<MapKind, number>

  constructor() {
    super('todo2')

    // The floor (`OLDEST_SUPPORTED_DB_VERSION`), its whole store layout in
    // one declaration. Dexie (4.x) needs no declaration of the versions
    // before it: opening a database it diffs the stores it finds against the
    // declared ones, and runs only the upgrades of versions above the
    // database's own. So the floor's upgrade runs exactly for a database
    // below the floor — which it refuses (`refuseBelowFloor`), rolling the
    // open back with the database untouched.
    this.version(OLDEST_SUPPORTED_DB_VERSION).stores(FLOOR_STORES).upgrade(refuseBelowFloor)

    // v88: every List wall tab becomes a List board of its layout's lists (no store changes).
    this.version(88).stores({}).upgrade((tx) => applySchemaUpgradeInTx(tx, 88))

    // v89: a task's plan state is a planned day or none — `unplanned` and Planned's `held` clause go (no store changes).
    this.version(89).stores({}).upgrade((tx) => applySchemaUpgradeInTx(tx, 89))

    // v90: the Pivot goes; every Number lives in a Numbers widget — a cell of Numbers one, a Number among other kinds one of its own (no store changes).
    this.version(90).stores({}).upgrade((tx) => applySchemaUpgradeInTx(tx, 90))

    // v91: no two layouts share a tab id — a layout duplicated by an older build gets new ones (no store changes).
    this.version(91).stores({}).upgrade((tx) => applySchemaUpgradeInTx(tx, 91))

    // v92: every calendar stores whether it shows plans — one saved before calendars showed them gets plan: true; the priority cues keep each semibold and drop the row glow;
    // a backup of a kind no longer made becomes a manual one, here only — the registry skips `backups` (no store changes).
    this.version(92).stores({}).upgrade(async (tx) => {
      await applySchemaUpgradeInTx(tx, 92)
      await retagRetiredBackups(tx)
    })

    // v93: Maps — a map is one row holding its nodes and links; the kinds are rows of their own (two new tables, no transform).
    this.version(93).stores({ maps: '++id, sortOrder', mapKinds: '++id, sortOrder' })

    // v94: Focus goes — a task in Focus becomes Important, and every stored filter, the history log and the settings with it (no store changes).
    this.version(94).stores({}).upgrade((tx) => applySchemaUpgradeInTx(tx, 94))

    // The next schema step N goes here, after the last:
    //
    //   this.version(N).stores({ /* only what N adds, changes or drops (null) */ })
    //     .upgrade((tx) => applySchemaUpgradeInTx(tx, N))
    //
    // with its transform registered in `SCHEMA_UPGRADES`
    // (`schema-upgrades.ts` says what else it needs) and
    // `CURRENT_DB_VERSION` raised to N — a test asserts `db.verno` equals it.

    // A database a newer build wrote is never read or written: Dexie opens
    // one at its own (higher) version, so the open fails here instead.
    // (`services/migration-check.checkTooNewDB` says so before the app
    // starts; this holds should anything open it without that check — though
    // only once Dexie has opened it, which may patch a store in first.)
    // Measured against the highest version declared (`verno`, which equals
    // `CURRENT_DB_VERSION` — a test asserts it).
    this.on('ready', (vipDb) => {
      const stored = Math.floor(vipDb.backendDB().version / 10)
      if (stored > vipDb.verno) throw new DatabaseTooNewError(stored)
    }, true)

    // Another tab opens the database at a newer version (or deletes it):
    // Dexie's own handler closes this connection so that one can go on; the
    // app is told, since nothing this tab writes from now on is saved.
    this.on('versionchange', (ev) => {
      const change: DatabaseChangeElsewhere = ev.newVersion ? 'upgraded' : 'deleted'
      for (const listener of [...changeListeners]) listener(change)
    })
  }
}

export const db = new Todo2Database()

/**
 * Seeds the built-in "Assigned" status when the settings pointer to it is
 * missing or dangling. Runs after every full restore.
 */
export async function ensureSeededStatuses(
  statusesTable: Table<Status, number>,
  settingsTable: Table<SettingRow, string>,
): Promise<{ assignedId: number }> {
  const assignedSetting = await settingsTable.get(SETTING_KEYS.seededAssignedStatusId)
  const seededAssignedId = assignedSetting ? Number(assignedSetting.value) : null
  const existingAssigned = seededAssignedId != null
    ? await statusesTable.get(seededAssignedId)
    : undefined

  let assignedId = existingAssigned?.id
  if (assignedId == null) {
    const all = await statusesTable.toArray()
    const maxSort = all.reduce((m, s) => Math.max(m, s.sortOrder), -1)
    const seedAssigned: Status = {
      name: 'Assigned', color: DEFAULT_ENTITY_COLOR, sortOrder: maxSort + 1,
      icon: 'person',
    }
    assignedId = (await statusesTable.add(seedAssigned)) as number
  }

  await settingsTable.put({ key: SETTING_KEYS.seededAssignedStatusId, value: String(assignedId) })

  return { assignedId }
}

/**
 * The data tables (the registry in `tables.ts`) by name, typed by row.
 * Assigning `db` here is the compile-time check that the Dexie class
 * declares every registry table with the registry's row type.
 */
export const DATA_TABLES: { readonly [K in DataTableName]: Table<DataTableRows[K], K extends 'settings' ? string : number> } = db

/** All data tables (excludes backups), in export order. Used for export and restore. */
export const ALL_DATA_TABLES: readonly Table[] = DATA_TABLE_NAMES.map((name) => DATA_TABLES[name] as Table)

/** Whether a write to `settings` touches only `MUTATION_NEUTRAL_SETTING_KEYS`. */
function isNeutralSettingsWrite(req: DBCoreMutateRequest): boolean {
  if (req.type === 'deleteRange') return false
  const keys: unknown[] = req.type === 'delete'
    ? req.keys
    : req.keys ?? req.values.map((v) => (v as { key?: unknown } | null)?.key)
  return keys.length > 0 && keys.every((k) => typeof k === 'string' && MUTATION_NEUTRAL_SETTING_KEYS.has(k))
}

/** Transactions already counted: one notification per committed transaction, however many rows it wrote. */
const countedTransactions = new WeakSet<object>()
const DATA_TABLE_NAME_SET: ReadonlySet<string> = new Set(DATA_TABLE_NAMES)

/**
 * Counts writes to the data tables (`onLocalDataMutated`) at the write level
 * (a DBCore middleware): it reads nothing first, unlike table hooks, which
 * make every write fetch the rows it replaces. A transaction is counted once
 * it commits; one rolled back is not.
 */
db.use({
  stack: 'dbcore',
  name: 'local-mutation-tracking',
  create: (down) => ({
    ...down,
    table: (name) => {
      const table = down.table(name)
      if (!DATA_TABLE_NAME_SET.has(name)) return table
      return {
        ...table,
        mutate: (req) => {
          const counts = mutationTrackingSuppressed === 0
            && mutationListeners.size > 0
            && !(name === 'settings' && isNeutralSettingsWrite(req))
          return table.mutate(req).then((res) => {
            if (counts && !countedTransactions.has(req.trans)) {
              countedTransactions.add(req.trans)
              const idb = req.trans as Partial<IDBTransaction>
              if (typeof idb.addEventListener === 'function') {
                idb.addEventListener('complete', notifyLocalMutation, { once: true })
              } else {
                notifyLocalMutation()
              }
            }
            return res
          })
        },
      }
    },
  }),
})

