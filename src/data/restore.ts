import { db, ensureSeededStatuses, withoutMutationTracking, type Todo2Database } from './database'
import type { ImportData } from './import-validation'
import { DATA_TABLE_NAMES } from './tables'

/**
 * Clear all data tables and bulk-add validated rows verbatim. After the
 * bulk pass, `ensureSeededStatuses` fills in the seeded statuses if the
 * imported data lacks them. List definitions are not seeded — an import with
 * none restores with none. `database`: the app's (default), or a fresh
 * instance (`replaceUnreadableDatabase`, after a refused open left the app's
 * with the floor's tables only).
 */
export async function restoreFromImportData(v: ImportData, database: Todo2Database = db): Promise<void> {
  await withoutMutationTracking(async () => {
    const tables = DATA_TABLE_NAMES.map((name) => database.table(name))
    await database.transaction('rw', tables, async () => {
      for (const table of tables) await table.clear()

      for (const name of DATA_TABLE_NAMES) {
        const rows = v[name]
        if (rows.length === 0) continue
        // Insert rows with explicit primary keys before auto-numbered rows so
        // an earlier auto-generated id cannot collide with a later explicit id.
        if (name === 'settings') {
          await database.table(name).bulkAdd(rows)
          continue
        }
        const typed = rows as ReadonlyArray<{ id?: number }>
        const hasMissing = typed.some((r) => r.id == null)
        const hasExplicit = typed.some((r) => r.id != null)
        const ordered = hasMissing && hasExplicit
          ? [...typed.filter((r) => r.id != null), ...typed.filter((r) => r.id == null)]
          : rows
        await database.table(name).bulkAdd(ordered)
      }

      await ensureSeededStatuses(database.statuses, database.settings)
    })
  })
}

