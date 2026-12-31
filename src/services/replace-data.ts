import { backupRepository } from '../data/backup-repository'
import { backupScheduler } from '../data/backup-scheduler'
import { auditData, cleanupIssues, type AuditIssue } from '../data/audit'
import { prepareImportText } from '../data/import-pipeline'
import type { ImportData } from '../data/import-validation'
import { restoreFromImportData } from '../data/restore'
import { useFileOpsStore } from '../stores/file-ops-store'
import { useNoteStore } from '../stores/note-store'
import { takeSafetySnapshot } from '../stores/safety-snapshot'
import { beginReplaceHold, settleBeforeReplace } from '../stores/replace-hold'
import { refreshAllStores, refreshTaskStores } from './refresh-all'

/**
 * The one way the app's data is replaced underneath the stores — a Settings
 * import, a backup restore, the audit's cleanup, or an append import. `replaceData` owns
 * every step, in order:
 *
 * 1. hold the note store's saves (`holdForDataReplace`): text typed just
 *    before is saved first, so the backup holds it, and no save lands over
 *    the new notes;
 * 2. the safety snapshot of the current data (`takeSafetySnapshot`: a failed
 *    one asks "Continue without a backup?" — Cancel changes nothing), or a
 *    best-effort one when nothing can be lost;
 * 3. the write — under the hold on layout and list writes
 *    (`stores/replace-hold`, a replace only — an append import replaces no
 *    layout or list): the layout writes already running land first
 *    (`settleBeforeReplace`), and from then until the stores have reloaded,
 *    an edit can't write the layout or list still in memory — the replaced
 *    data's — over the new data;
 * 4. the stores' reload — `refreshAllStores` (it clears the undo stack, the
 *    selection, unsaved drafts …) after a replace, `refreshTaskStores` after
 *    an append import, which replaces nothing and keeps the undo history and
 *    unsaved edits;
 * 5. the `onDataReplaced` listeners.
 */

/** What replaced the data; `onDataReplaced` listeners get it. */
type DataReplaceSource = 'import' | 'backup-restore' | 'audit-cleanup' | 'append-import'

/**
 * The backup taken first. `{ operation }`: the safety snapshot (`operation`
 * completes "…before <operation>"); `best-effort`: a snapshot whose failure
 * is only logged — for a replace that can't lose anything (the browser
 * already holds the incoming data).
 */
type ReplaceBackup = { operation: string } | 'best-effort'

/**
 * `done`: written and reloaded (`noBackup`: without the backup snapshot — the
 * user chose to continue); `cancelled`: the snapshot failed and the user
 * cancelled — nothing changed.
 */
type ReplaceOutcome<T> =
  | { status: 'done'; result: T; noBackup: boolean }
  | { status: 'cancelled' }

type ReplaceListener = (source: DataReplaceSource) => void | Promise<void>

const listeners = new Set<ReplaceListener>()

/**
 * `listener` runs after each data replace, once the stores have reloaded;
 * returns its unsubscribe. Listeners run in turn, each awaited; one that
 * rejects doesn't stop the others, and the replace then rejects with its
 * error.
 */
export function onDataReplaced(listener: ReplaceListener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/**
 * Runs `fn` with the note store's saves held (`holdForDataReplace`; holds
 * nest), released however `fn` ends.
 */
async function withDataReplaceHold<T>(fn: () => Promise<T>): Promise<T> {
  const release = await useNoteStore.getState().holdForDataReplace()
  try {
    return await fn()
  } finally {
    release()
  }
}

/** Runs a data replace (see the module comment); `write` does the database write. */
export async function replaceData<T>(
  source: DataReplaceSource,
  { backup, write }: { backup: ReplaceBackup; write: () => Promise<T> },
): Promise<ReplaceOutcome<T>> {
  return withDataReplaceHold(async (): Promise<ReplaceOutcome<T>> => {
    let noBackup = false
    if (backup === 'best-effort') {
      await backupScheduler.snapshotBeforeDestructive().catch((err: unknown) => {
        console.warn(`[replace-data] snapshot before the ${source} replace failed`, err)
      })
    } else {
      const snapshot = await takeSafetySnapshot(backup.operation)
      if (snapshot === 'cancelled') return { status: 'cancelled' }
      noBackup = snapshot === 'without-backup'
    }
    const release = source === 'append-import' ? null : beginReplaceHold()
    let result: T
    let failure: { error: unknown } | null = null
    try {
      // An edit's write still running lands before the replace, never over it.
      if (release) await settleBeforeReplace()
      result = await write()
      // An audit report's ids are of the data it scanned: after any other
      // replace they may name rows that are valid now.
      if (source !== 'audit-cleanup') useFileOpsStore.getState().setAuditReport(null)
      try {
        await (source === 'append-import' ? refreshTaskStores() : refreshAllStores())
      } catch (error) {
        failure = { error }
      }
    } finally {
      release?.()
    }
    for (const listener of [...listeners]) {
      try {
        await listener(source)
      } catch (error) {
        failure ??= { error }
      }
    }
    if (failure) throw failure.error
    return { status: 'done', result, noBackup }
  })
}

/**
 * A replace from Settings: `done` (`noBackup` — it ran without the backup
 * snapshot, the user chose to continue), `cancelled` — nothing changed — or
 * `failed` — the data couldn't be written, and nothing changed either. One
 * that fails after the write (the stores' reload, a listener) rejects.
 */
type ImportOutcome =
  | { status: 'done'; noBackup: boolean }
  | { status: 'cancelled' }
  | { status: 'failed' }

/** A backup restore: an import's outcome, or the backup is missing / unreadable. */
type RestoreOutcome = ImportOutcome | { status: 'error'; error: string }

/**
 * Audit cleanup: `cleaned` records fixed or deleted, `cancelled` — nothing
 * changed, `changed` — the data no longer matches the report on show, so
 * nothing was cleaned and the fresh report (`remaining` issues) is on show —
 * or `failed`: it couldn't be written, and nothing changed (`partly`: some of
 * it was cleaned before, and the report on show is of what is left).
 */
type CleanupOutcome =
  | { status: 'done'; cleaned: number; noBackup: boolean }
  | { status: 'cancelled' }
  | { status: 'changed'; remaining: number }
  | { status: 'failed'; partly: boolean }

/** `replaceData` with its backup; a write that fails is logged and is the outcome `failed`. */
async function replaceOrFail<T>(source: DataReplaceSource, operation: string, write: () => Promise<T>): Promise<ReplaceOutcome<T> | { status: 'failed' }> {
  let written = false
  try {
    return await replaceData(source, {
      backup: { operation },
      write: async () => {
        const result = await write()
        written = true
        return result
      },
    })
  } catch (error) {
    if (written) throw error
    console.error(`[replace-data] the ${source} could not be written`, error)
    return { status: 'failed' }
  }
}

/** Whether two audits found the same issues: same table, fix, ids, keys and field, in the same order. */
function sameIssues(a: readonly AuditIssue[], b: readonly AuditIssue[]): boolean {
  const sameList = (x: readonly (number | string)[] = [], y: readonly (number | string)[] = []) =>
    x.length === y.length && x.every((v, i) => v === y[i])
  return a.length === b.length && a.every((issue, i) => {
    const other = b[i]
    return other !== undefined
      && issue.table === other.table
      && issue.fix === other.fix
      && issue.field === other.field
      && sameList(issue.ids, other.ids)
      && sameList(issue.keys, other.keys)
  })
}

/** Replaces the database with imported data (Settings › Import JSON), backing up the current data first. */
export async function restoreFromImport(data: ImportData): Promise<ImportOutcome> {
  const outcome = await replaceOrFail('import', 'importing the file', () => restoreFromImportData(data))
  return outcome.status === 'done' ? { status: 'done', noBackup: outcome.noBackup } : outcome
}

/** Restores a backup (Settings › Backups), backing up the current data first; the backup list reloads after. */
export async function restoreBackup(id: number): Promise<RestoreOutcome> {
  // Read and check the backup before snapshotting: the snapshot's pruning
  // may delete the oldest backup — possibly this one.
  const backup = await backupRepository.getSnapshot(id)
  if (!backup) return { status: 'error', error: 'Backup not found' }
  const prepared = prepareImportText(backup.data)
  if (!prepared.ok) return { status: 'error', error: prepared.error }
  const outcome = await replaceOrFail('backup-restore', 'restoring the backup', () => restoreFromImportData(prepared.data))
  if (outcome.status !== 'done') return outcome
  await useFileOpsStore.getState().loadBackups()
  return { status: 'done', noBackup: outcome.noBackup }
}

/**
 * Cleans the issues of the audit report on show (Settings › Data integrity),
 * backing up the database first; the report goes once cleaned, and stays
 * when the user cancels. The data is audited again first: when it no longer
 * finds the same issues, the fresh report replaces it and nothing is cleaned.
 */
export async function cleanupCurrentAudit(): Promise<CleanupOutcome> {
  const report = useFileOpsStore.getState().auditReport
  if (!report) return { status: 'done', cleaned: 0, noBackup: false }
  // The cleanup deletes by the report's ids; data changed since the scan
  // could hold valid rows under them.
  const fresh = await auditData()
  if (!sameIssues(report.issues, fresh.issues)) {
    useFileOpsStore.getState().setAuditReport(fresh)
    return { status: 'changed', remaining: fresh.totalOrphans }
  }
  const outcome = await replaceOrFail('audit-cleanup', 'cleaning up the database', () => cleanupIssues(fresh.issues))
  if (outcome.status === 'failed') {
    const left = await auditData()
    useFileOpsStore.getState().setAuditReport(left)
    return { status: 'failed', partly: !sameIssues(fresh.issues, left.issues) }
  }
  if (outcome.status === 'cancelled') return outcome
  useFileOpsStore.getState().setAuditReport(null)
  return { status: 'done', cleaned: outcome.result, noBackup: outcome.noBackup }
}
