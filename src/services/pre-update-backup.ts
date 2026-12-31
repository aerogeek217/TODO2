import { backupRepository } from '../data/backup-repository'
import { selfCheckExportJson } from '../data/export-data'
import { backUpBeforeUpgrade, readRawDatabaseExport } from '../data/old-database'
import { useUIStore } from '../stores/ui-store'
import { registerModuleReset } from '../utils/module-reset'
import { exportFileTimestamp } from './data-files'
import { saveTextFile } from './save-file'

/** The run under way: launch asks once, however often it is started (React's strict mode starts it twice). */
let running: Promise<void> | null = null
registerModuleReset(() => { running = null })

/**
 * Launch's step before the database opens: an update that converts the
 * stored data first makes a backup of it as it is
 * (`data/old-database.backUpBeforeUpgrade`). Nothing may open the database
 * before this resolves — the first open is what converts it.
 *
 * When the backup can't be stored nothing has changed yet, so it asks:
 * **Save to a file…** (the data as a file, then the update), **Continue
 * without** (leaves a Backup warning in the storage status) or **Try
 * again** (Esc too). A file not saved asks again.
 */
export function backUpBeforeUpdate(): Promise<void> {
  if (running) return running
  const run = backUpOrAsk().finally(() => {
    if (running === run) running = null
  })
  running = run
  return run
}

async function backUpOrAsk(): Promise<void> {
  for (;;) {
    try {
      const json = await backUpBeforeUpgrade()
      const problem = json === null ? null : selfCheckExportJson(json)
      if (problem) backupRepository.reportSnapshotWarning(`The backup made before the update would not restore: ${problem}`)
      return
    } catch (err) {
      console.warn('[backup] the backup before the update failed', err)
    }
    const answer = await useUIStore.getState().askChoice({
      title: 'Couldn’t back up your data before the update',
      message: 'This version of TODO2 changes how your data is stored, so it makes a backup first. '
        + 'That didn’t work, probably because the browser’s storage is full. '
        + 'Nothing has changed yet. Save your data to a file, and then the update can go on.',
      confirmLabel: 'Save to a file…',
      discardLabel: 'Continue without',
      cancelLabel: 'Try again',
    })
    if (answer === 'confirm' && await saveToFile()) return
    if (answer === 'discard') {
      backupRepository.reportSnapshotWarning('No backup was made before the last update, because it could not be saved.')
      return
    }
  }
}

/** The data as the older version left it, saved as a file; false when the user cancelled or it failed. */
async function saveToFile(): Promise<boolean> {
  try {
    const old = await readRawDatabaseExport()
    if (!old) return true
    const saved = await saveTextFile({
      text: old.json,
      suggestedName: `todo2-before-update-v${old.storedVersion}-${exportFileTimestamp()}.json`,
      description: 'JSON',
      mimeType: 'application/json',
      extension: '.json',
    })
    return saved !== 'cancelled'
  } catch (err) {
    console.warn('[backup] the data could not be saved to a file before the update', err)
    return false
  }
}
