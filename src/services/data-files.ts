import { buildExportData, selfCheckExportJson } from '../data/export-data'
import { prepareImportText, type PrepareImportOptions, type PrepareImportResult } from '../data/import-pipeline'
import { MAX_IMPORT_SIZE_BYTES } from '../data/import-validation'
import { useBackupStatusStore } from '../stores/backup-status-store'
import { useUIStore } from '../stores/ui-store'

/**
 * The JSON data files the user exports and imports (Settings → Import /
 * Export), over the data layer's export builder and import pipeline.
 */

/** A full export as the file's text (`exportedAt` = `now`). */
export async function buildJsonExport(now: Date = new Date()): Promise<string> {
  const tables = await buildExportData()
  return JSON.stringify({ ...tables, exportedAt: now.toISOString() }, null, 2)
}

/**
 * Counts a JSON backup just handed over (`saveTextFile` → `saved` /
 * `downloaded`, its data read at `now`) as an off-browser copy
 * (`markExported`). A file written through the save picker counts at once,
 * and so does a download on a computer. On a phone a download can be
 * cancelled or lost in its sheet, so it counts only once the user says the
 * file was kept. Resolves to whether it was counted.
 */
export async function recordJsonBackupSaved(
  saved: 'saved' | 'downloaded',
  fileName: string,
  now: Date,
  onPhone: boolean,
): Promise<boolean> {
  if (saved === 'downloaded' && onPhone) {
    const kept = await useUIStore.getState().askConfirmation({
      title: 'Did the backup save?',
      message: `A download on a phone can be cancelled or lost. Only a kept file is a backup off this phone: ${fileName}.`,
      confirmLabel: 'Yes, I kept it',
      cancelLabel: 'No',
    })
    if (!kept) return false
  }
  useBackupStatusStore.getState().markExported(now)
  return true
}

/** Why an export's text would not import back, or `null` when it would. */
export function exportImportProblem(json: string): string | null {
  return selfCheckExportJson(json)
}

/** A file timestamp: `2026-10-16_12-30-00-000`. */
export function exportFileTimestamp(now: Date = new Date()): string {
  return now.toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
}

/** An import file read and prepared, or `too-large` (over the import cap) before reading it. */
export async function readImportFile(file: File, options?: PrepareImportOptions): Promise<PrepareImportResult | { ok: false; reason: 'file-too-large' }> {
  if (file.size > MAX_IMPORT_SIZE_BYTES) return { ok: false, reason: 'file-too-large' }
  return prepareImportText(await file.text(), options)
}
