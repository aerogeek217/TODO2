import { useRef, useState } from 'react'
import { useFlashMessage } from '../../../hooks/use-flash-message'
import type { ImportData } from '../../../data/import-validation'
import type { ArchiveLogSince } from '../../../data/import-pipeline'
import { buildJsonExport, exportFileTimestamp, exportImportProblem, readImportFile, recordJsonBackupSaved } from '../../../services/data-files'
import { useBackupFolderStore } from '../../../services/backup-folder-store'
import { BackupIntervalSetting } from './BackupFolderSection'
import { useIsMobile } from '../../../hooks/use-is-mobile'
import { buildMarkdownExport } from '../../../services/markdown-export'
import { saveLastPickerHandle } from '../../../services/file-handle-idb'
import { getOpenFilePicker } from '../../../utils/file-picker'
import { downloadedMessage, getPickerStartIn, saveTextFile } from '../../../services/save-file'
import { findAppendDuplicatesInDb, runAppendImport, type AppendCandidate, type AppendChoice } from '../../../services/append-import'
import { AppendImportDialog } from '../../overlays/AppendImportDialog'
import { ConfirmDialog } from '../../shared/Dialog'
import { NO_BACKUP_NOTE } from '../../../stores/safety-snapshot'
import { useBackupStatusStore } from '../../../stores/backup-status-store'
import { SettingRow } from './SettingRow'
import { useStackedLayer } from './settings-layer'
import { plural } from '../../../utils/text'
import styles from './sections.module.css'
import { dayKey, formatRelativeTime } from '../../../utils/date'
import { restoreFromImport } from '../../../services/replace-data'

/** Pending full import: prepared file awaiting user confirmation before replacing DB. */
interface PendingImport {
  fileName: string
  data: ImportData
  warnings: string[]
  sourceVersion: number
  upgraded: boolean
}

/** Pending append import: the prepared file waiting in the duplicate picker. */
interface PendingAppend {
  fileName: string
  data: ImportData
  candidates: AppendCandidate[]
  warnings: string[]
  archiveSince?: ArchiveLogSince
}

/** A plain download's message stays long enough to read the file name. */
const DOWNLOADED_MESSAGE_MS = 8000

function formatImportSummary(data: ImportData): string {
  const personWord = data.people.length === 1 ? 'person' : 'people'
  return `${plural(data.todos.length, 'task')}, ${plural(data.layouts.length, 'layout')}, ${plural(data.listDefinitions.length, 'list')}, ${data.people.length} ${personWord}, ${plural(data.tags.length, 'tag')}`
}

function formatImportedCounts(data: ImportData): string {
  return `${plural(data.todos.length, 'task')}, ${plural(data.layouts.length, 'layout')}, ${plural(data.listDefinitions.length, 'list')}`
}

/**
 * Export JSON (with a re-import self-check) / Markdown, Import JSON (full
 * restore) and Import tasks (append — the duplicate picker).
 */
export function ImportExportSection() {
  const [message, showMessage] = useFlashMessage('')
  /** Persistent: set when the last JSON export failed its re-import self-check. */
  const [exportWarning, setExportWarning] = useState<string | null>(null)
  /** Persistent: set when an import fails so long validation errors stay readable until dismissed. */
  const [importError, setImportError] = useState<string | null>(null)
  const importRef = useRef<HTMLInputElement>(null)
  const appendImportRef = useRef<HTMLInputElement>(null)
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null)
  const [pendingAppend, setPendingAppend] = useState<PendingAppend | null>(null)
  const [appendBusy, setAppendBusy] = useState(false)
  const [appendError, setAppendError] = useState<string | null>(null)
  const lastExportedAt = useBackupStatusStore((s) => s.lastExportedAt)
  const storagePersisted = useBackupStatusStore((s) => s.storagePersisted)
  useStackedLayer(pendingAppend !== null || pendingImport !== null)
  const isMobile = useIsMobile()
  // Where backup folders don't work (a phone, Firefox, Safari), "Back up every" sets the reminder here.
  const folderSupported = useBackupFolderStore((s) => s.isSupported)

  /** Runs an export; a failure says so in the result line (an export never fails silently). */
  const exporting = (run: () => Promise<void>) => async () => {
    try {
      await run()
    } catch (err) {
      console.error('[export] failed', err)
      showMessage(`Export failed — ${err instanceof Error ? err.message : String(err)}`, DOWNLOADED_MESSAGE_MS)
    }
  }

  const handleExport = exporting(async () => {
    const now = new Date()
    const json = await buildJsonExport(now)
    const timestamp = exportFileTimestamp(now)

    // Self-check: the file is saved regardless, but if it would not import
    // back, say so persistently (until dismissed / the next export).
    const problem = exportImportProblem(json)
    if (problem) console.warn(`[export] export would not re-import: ${problem}`)
    setExportWarning(problem)

    const fileName = `todo2-backup-${timestamp}.json`
    const saved = await saveTextFile({
      text: json,
      suggestedName: fileName,
      description: 'JSON',
      mimeType: 'application/json',
      extension: '.json',
    })
    if (saved === 'cancelled') return
    if (saved === 'downloaded') showMessage(downloadedMessage(fileName), DOWNLOADED_MESSAGE_MS)
    else showMessage('Exported!', 2000)
    await recordJsonBackupSaved(saved, fileName, now, isMobile)
  })

  /** Open a JSON file via the picker, or the hidden `<input>` fallback. */
  const pickJsonFile = async (fallbackInput: HTMLInputElement | null, onFile: (file: File) => Promise<void>) => {
    const showOpenFilePicker = getOpenFilePicker()
    if (showOpenFilePicker) {
      try {
        const startIn = await getPickerStartIn()
        const [handle] = await showOpenFilePicker({
          types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }],
          startIn,
        })
        if (!handle) return
        saveLastPickerHandle(handle).catch(() => {})
        const file = await handle.getFile()
        await onFile(file)
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return // user cancelled
      }
    } else {
      fallbackInput?.click()
    }
  }

  const executeImport = async (data: ImportData, warnings: string[]) => {
    setImportError(null)
    let result: Awaited<ReturnType<typeof restoreFromImport>>
    try {
      result = await restoreFromImport(data)
    } catch (err) {
      console.error('[import] the page could not show the imported data', err)
      setImportError('Your data was imported, but this page can’t show it yet. Reload the page.')
      return
    }
    if (result.status === 'failed') {
      setImportError('Import failed — your data couldn’t be saved, so nothing changed. Browser storage may be full.')
      return
    }
    if (result.status === 'cancelled') {
      showMessage('Import canceled — nothing changed.', 4000)
      return
    }
    useBackupStatusStore.getState().markExported()
    const counts = formatImportedCounts(data)
    const notes = [...(result.noBackup ? [NO_BACKUP_NOTE] : []), ...warnings]
    showMessage(
      notes.length > 0 ? `Imported ${counts}. ${notes.join(' ')}` : `Imported ${counts}.`,
      notes.length > 0 ? 8000 : 5000,
    )
  }

  const doImport = async (file: File) => {
    setImportError(null)
    try {
      const result = await readImportFile(file)
      if (!result.ok && result.reason === 'file-too-large') {
        setImportError('Import failed — file too large (50 MB max).')
        return
      }
      if (!result.ok) {
        setImportError(`Import failed — ${result.error}`)
        return
      }
      setPendingImport({
        fileName: file.name,
        data: result.data,
        warnings: result.warnings,
        sourceVersion: result.sourceVersion,
        upgraded: result.upgraded,
      })
    } catch (err) {
      setImportError(`Import failed — ${err instanceof Error ? err.message : 'could not read the file'}`)
    }
  }

  const showAppendPicker = async (
    fileName: string,
    data: ImportData,
    warnings: string[],
    archiveSince?: ArchiveLogSince,
  ) => {
    const candidates = await findAppendDuplicatesInDb(data.todos)
    setAppendError(null)
    setPendingAppend({ fileName, data, candidates, warnings, archiveSince })
  }

  /** "Import tasks (append)…": prepare, then open the duplicate picker. */
  const doAppendImport = async (file: File) => {
    setImportError(null)
    try {
      const result = await readImportFile(file, { purpose: 'append' })
      if (!result.ok && result.reason === 'file-too-large') {
        setImportError('Import failed — file too large (50 MB max).')
        return
      }
      if (!result.ok) {
        setImportError(`Import failed — ${result.error}`)
        return
      }
      if (result.data.todos.length === 0) {
        showMessage('Nothing to import — the file has no tasks.', 4000)
        return
      }
      await showAppendPicker(file.name, result.data, result.warnings, result.archiveSince)
    } catch (err) {
      setImportError(`Import failed — ${err instanceof Error ? err.message : 'could not read the file'}`)
    }
  }

  const confirmAppendImport = async (choices: Map<string, AppendChoice>) => {
    if (!pendingAppend) return
    setAppendBusy(true)
    setAppendError(null)
    try {
      const result = await runAppendImport(pendingAppend.data, choices, pendingAppend.archiveSince)
      if (result.status === 'cancelled') {
        // Back in the duplicate picker, nothing imported.
        setAppendError('Nothing was imported — the backup could not be saved.')
        return
      }
      const { warnings } = pendingAppend
      setPendingAppend(null)
      const skipped = result.skipped > 0 ? ` Skipped ${plural(result.skipped, 'duplicate')}.` : ''
      const notes = [...(result.noBackup ? [NO_BACKUP_NOTE] : []), ...warnings]
      showMessage(`Imported ${plural(result.imported, 'task')}.${skipped}${notes.length > 0 ? ` ${notes.join(' ')}` : ''}`, notes.length > 0 ? 8000 : 6000)
    } catch (err) {
      setAppendError(`Import failed — ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setAppendBusy(false)
    }
  }

  const handleExportMarkdown = exporting(async () => {
    const md = await buildMarkdownExport()
    // Today's local day (not UTC's, which is tomorrow late in the evening west of Greenwich).
    const fileName = `todos-${dayKey(new Date())}.md`
    const saved = await saveTextFile({
      text: md,
      suggestedName: fileName,
      description: 'Markdown',
      mimeType: 'text/markdown',
      extension: '.md',
    })
    if (saved === 'cancelled') return
    if (saved === 'downloaded') showMessage(downloadedMessage(fileName), DOWNLOADED_MESSAGE_MS)
    else showMessage('Markdown exported!', 2000)
  })

  const secondary = `${styles.button} ${styles.buttonSecondary}`
  const persistenceLabel = storagePersisted === true
    ? 'Persistent'
    : storagePersisted === false
      ? 'Not guaranteed by browser'
      : 'Checking…'

  return (
    <div className={styles.section}>
      <SettingRow label="Export" help="A full backup (JSON) you can import again, or a readable Markdown list.">
        <button type="button" className={`${styles.button} ${styles.buttonPrimary}`} onClick={handleExport}>
          Export JSON
        </button>
        <button type="button" className={secondary} onClick={handleExportMarkdown}>
          Export Markdown
        </button>
      </SettingRow>
      {!folderSupported && <BackupIntervalSetting />}
      <SettingRow label="Import" help="Import JSON replaces all data with a backup. Append adds the tasks from a backup or task archive.">
        <button
          type="button"
          className={secondary}
          onClick={() => pickJsonFile(importRef.current, doImport)}
          data-tooltip="Replace all data with a full backup"
        >
          Import JSON
        </button>
        <button
          type="button"
          className={secondary}
          onClick={() => pickJsonFile(appendImportRef.current, doAppendImport)}
          data-tooltip="Add the tasks from a task archive or backup to your current data"
        >
          Import tasks (append)…
        </button>
        <input
          ref={importRef}
          type="file"
          accept=".json"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            await doImport(file)
            if (importRef.current) importRef.current.value = ''
          }}
          data-testid="import-json-input"
        />
        <input
          ref={appendImportRef}
          type="file"
          accept=".json"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            await doAppendImport(file)
            if (appendImportRef.current) appendImportRef.current.value = ''
          }}
          data-testid="append-import-input"
        />
      </SettingRow>
      <div className={styles.storageStatusLine} data-testid="import-export-status">
        Last JSON backup: {lastExportedAt ? formatRelativeTime(new Date(lastExportedAt)) : 'never in this browser'} · Browser storage: {persistenceLabel}
      </div>
      {message && <div className={styles.successMsg}>{message}</div>}
      {importError && (
        <div className={`${styles.errorMsg} ${styles.exportWarning}`} role="alert" data-testid="import-error">
          <span>{importError}</span>
          <button type="button" className={secondary} onClick={() => setImportError(null)}>
            Dismiss
          </button>
        </div>
      )}
      {exportWarning && (
        <div className={`${styles.errorMsg} ${styles.exportWarning}`} role="alert" data-testid="export-self-check-warning">
          <span>The file was saved, but it would not import back: {exportWarning}</span>
          <button type="button" className={secondary} onClick={() => setExportWarning(null)}>
            Dismiss
          </button>
        </div>
      )}

      <ConfirmDialog
        open={pendingImport !== null}
        title="Import backup?"
        message={pendingImport && (
          <div className={styles.importConfirmBody}>
            <div><strong>{pendingImport.fileName}</strong>: {formatImportSummary(pendingImport.data)}.</div>
            {pendingImport.upgraded && (
              <div className={styles.muted}>Upgraded from schema v{pendingImport.sourceVersion}.</div>
            )}
            {pendingImport.warnings.length > 0 && (
              <div className={styles.warningText}>{pendingImport.warnings.join(' ')}</div>
            )}
            <div>This replaces all data in this browser. Your current data is backed up first.</div>
          </div>
        )}
        confirmLabel="Replace & Import"
        nested
        onConfirm={() => {
          const current = pendingImport
          setPendingImport(null)
          if (current) void executeImport(current.data, current.warnings)
        }}
        onCancel={() => {
          setPendingImport(null)
          showMessage('Import canceled — nothing changed.', 4000)
        }}
      />

      {pendingAppend && (
        <AppendImportDialog
          fileName={pendingAppend.fileName}
          candidates={pendingAppend.candidates}
          busy={appendBusy}
          error={appendError}
          onConfirm={(choices) => { void confirmAppendImport(choices) }}
          onCancel={() => setPendingAppend(null)}
        />
      )}
    </div>
  )
}
