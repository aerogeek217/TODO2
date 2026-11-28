import { CURRENT_DB_VERSION, OLDEST_SUPPORTED_DB_VERSION } from './database'
import { upgradeDataSet, type DataRow, type DataSet } from './schema-upgrades'
import { MAX_IMPORT_SIZE_BYTES, MAX_RECORDS_PER_TABLE, validateImportData, type ImportData } from './import-validation'
import { SCHEMA_VERSION_KEY, tooOldFileMessage } from './file-version'
import { layoutSizeProblem } from './layout-size'
import { isRecord } from '../utils/is-record'

export type PrepareImportFailure =
  | 'too-large'
  | 'invalid-json'
  | 'not-object'
  | 'too-new'
  | 'too-old'
  | 'upgrade-failed'
  | 'invalid'
  | 'task-archive'

/**
 * `kind` marker of a task archive: the purged-task file written by
 * "Export & delete". Same envelope as a full export (`__schemaVersion`,
 * `exportedAt`) but only the task tables — see `services/task-archive.ts`.
 * A file without `kind` is a full export.
 */
export const TASK_ARCHIVE_KIND = 'task-archive'

/**
 * What the caller will do with the data:
 * - `restore` (default): replace the whole database — needs a full export;
 *   a task archive is rejected (`task-archive`).
 * - `append`: add tasks to the current database (Settings → "Import tasks
 *   (append)…") — accepts a task archive or a full export, so the
 *   full-database requirements (tasks and settings) are not enforced.
 */
type ImportPurpose = 'restore' | 'append'

export interface PrepareImportOptions {
  purpose?: ImportPurpose
}

export interface ArchiveLogSince {
  historyLogSince?: string
  planLogSince?: string
}

export type PrepareImportResult =
  | {
      ok: true
      /** Validated, current-shape rows ready for `restoreFromImportData`. */
      data: ImportData
      /** Non-fatal notes (e.g. dropped unrecognized setting keys). */
      warnings: string[]
      /** The file's `__schemaVersion` (the floor or later). */
      sourceVersion: number
      /** True when the file was older than CURRENT and went through the registry. */
      upgraded: boolean
      /** `task-archive` for a purged-task archive, else `full`. */
      kind: 'full' | 'task-archive'
      /** Optional log-start timestamps carried on a task-archive envelope. */
      archiveSince?: ArchiveLogSince
    }
  | { ok: false; reason: PrepareImportFailure; error: string }

function readKind(raw: Record<string, unknown>): 'full' | 'task-archive' {
  return raw.kind === TASK_ARCHIVE_KIND ? 'task-archive' : 'full'
}

function readSchemaVersion(raw: Record<string, unknown>): number | null {
  const v = raw[SCHEMA_VERSION_KEY]
  return typeof v === 'number' && Number.isInteger(v) ? v : null
}

/**
 * The single import entry point. Every path that turns an export /
 * backup snapshot / sync file into database rows goes through here:
 * Settings → Import JSON and the append import, backup restore
 * (`replace-data.restoreBackup` → `prepareImportText`), and file-storage
 * `loadFromFile`.
 *
 * 1. Reads `__schemaVersion`.
 *    - > `CURRENT_DB_VERSION` → rejected (`too-new`): a newer build wrote it.
 *    - missing / < floor (`OLDEST_SUPPORTED_DB_VERSION`) → rejected
 *      (`too-old`, `tooOldFileMessage`): nothing in it is read further.
 *    - floor ≤ v < CURRENT → upgraded through `upgradeDataSet`.
 *    - = CURRENT → validated as-is.
 *    Before either, the size caps that bound that work: 100,000 rows a
 *    table, and the layouts' parts (`layout-size`: a layout holding far
 *    more parts than the app keeps is refused, with a message).
 * 2. Validates the upgraded dataset (`validateImportData`, strict except for
 *    unrecognized setting keys and a layout it repairs, which become
 *    `warnings`).
 *
 * Task archives (`kind: 'task-archive'`) take the same path — the
 * registry transforms tolerate their missing tables — but are only accepted
 * for `purpose: 'append'`; `append` validates without the full-database
 * requirement (tasks and settings).
 *
 * Pure — no database access. Restoring / appending is the caller's job.
 */
export function prepareImport(raw: unknown, options: PrepareImportOptions = {}): PrepareImportResult {
  const purpose = options.purpose ?? 'restore'
  if (!isRecord(raw)) {
    return { ok: false, reason: 'not-object', error: 'Import data is not an object' }
  }

  const kind = readKind(raw)
  if (kind === 'task-archive' && purpose === 'restore') {
    return {
      ok: false,
      reason: 'task-archive',
      error: 'This file is a task archive, not a full backup. Use "Import tasks (append)…" in Settings to add its tasks.',
    }
  }

  const sourceVersion = readSchemaVersion(raw)
  if (sourceVersion !== null && sourceVersion > CURRENT_DB_VERSION) {
    return {
      ok: false,
      reason: 'too-new',
      error: `This file is from a newer version of TODO2 (schema v${sourceVersion}); this build supports up to v${CURRENT_DB_VERSION}. Update TODO2 to load it.`,
    }
  }

  // Below the floor (or no marker): no upgrade path exists, so nothing more
  // of the file is read.
  if (sourceVersion === null || sourceVersion < OLDEST_SUPPORTED_DB_VERSION) {
    return { ok: false, reason: 'too-old', error: tooOldFileMessage(sourceVersion) }
  }
  const fromVersion = sourceVersion

  // Split table arrays (the DataSet the transforms see) from everything else
  // (`__schemaVersion`, `exportedAt`, `savedAt`, and any malformed non-array
  // table value, which validation must still see in order to reject it).
  // Prototype-less, and a `__proto__` key (which `JSON.parse` makes an own
  // property) is no table: it is skipped, never assigned.
  const tables: DataSet = Object.create(null) as DataSet
  const rest: Record<string, unknown> = Object.create(null) as Record<string, unknown>
  for (const [key, value] of Object.entries(raw)) {
    if (key === '__proto__') continue
    if (Array.isArray(value)) tables[key] = value as DataRow[]
    else rest[key] = value
  }

  // The per-table record cap, checked before the transforms run (validation
  // checks it again on the upgraded tables): it bounds their work, and covers
  // any table a transform drops, which validation never sees.
  for (const [key, rows] of Object.entries(tables)) {
    if (rows.length > MAX_RECORDS_PER_TABLE) {
      return {
        ok: false,
        reason: 'invalid',
        error: `"${key}" has too many records (${rows.length}). Maximum is ${MAX_RECORDS_PER_TABLE}.`,
      }
    }
  }

  // The layouts' size, likewise before the transforms (and before the layout
  // check): a layout holding far more parts than the app keeps is refused
  // here, with a message — reading it takes time with the square of its
  // parts (`layout-size`).
  const tooLarge = layoutSizeProblem(tables.layouts ?? [])
  if (tooLarge) return { ok: false, reason: 'invalid', error: tooLarge }

  let upgradedTables: DataSet
  try {
    upgradedTables = upgradeDataSet(tables, fromVersion, CURRENT_DB_VERSION)
  } catch (err) {
    // A `RangeError` is the engine's own (`Maximum call stack size exceeded`:
    // a transform walked parts nested thousands deep, or was handed a list
    // too long): said in words, as the file's fault it is.
    const detail = err instanceof RangeError
      ? 'it holds parts nested too deeply, or a list too long, to read'
      : err instanceof Error ? err.message : String(err)
    return {
      ok: false,
      reason: 'upgrade-failed',
      error: `Could not upgrade this file from schema v${fromVersion} to v${CURRENT_DB_VERSION}: ${detail}`,
    }
  }

  // `rest` last: a malformed non-array table value must reach validation even
  // if a transform defaulted the (absent-from-DataSet) table to `[]`.
  const validated = validateImportData({ ...upgradedTables, ...rest }, { requireFullDatabase: purpose === 'restore' })
  if (!validated.ok) {
    return { ok: false, reason: 'invalid', error: validated.error }
  }
  for (const w of validated.warnings) console.warn(`[import] ${w}`)

  const archiveSince: ArchiveLogSince = {}
  if (typeof rest.historyLogSince === 'string' && !Number.isNaN(Date.parse(rest.historyLogSince))) {
    archiveSince.historyLogSince = rest.historyLogSince
  }
  if (typeof rest.planLogSince === 'string' && !Number.isNaN(Date.parse(rest.planLogSince))) {
    archiveSince.planLogSince = rest.planLogSince
  }

  return {
    ok: true,
    data: validated.data,
    warnings: validated.warnings,
    sourceVersion,
    upgraded: fromVersion < CURRENT_DB_VERSION,
    kind,
    ...(archiveSince.historyLogSince != null || archiveSince.planLogSince != null ? { archiveSince } : {}),
  }
}

/**
 * `prepareImport` over a JSON string; a parse failure is an `invalid-json`
 * result. Text over the import size cap (`MAX_IMPORT_SIZE_BYTES`, the cap the
 * file pickers and the sync file check by file size) is `too-large`, before
 * parsing. Its length in UTF-16 units never exceeds its UTF-8 size, so text
 * from a file within the cap always passes.
 */
export function prepareImportText(text: string, options: PrepareImportOptions = {}): PrepareImportResult {
  if (text.length > MAX_IMPORT_SIZE_BYTES) {
    return { ok: false, reason: 'too-large', error: `The data is too large to import (${MAX_IMPORT_SIZE_BYTES / (1024 * 1024)} MB max).` }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    const detail = err instanceof SyntaxError ? `: ${err.message}` : ''
    return { ok: false, reason: 'invalid-json', error: `File contains invalid JSON${detail}` }
  }
  return prepareImport(parsed, options)
}
