import { useBackupStatusStore } from '../stores/backup-status-store'
import { useSettingsStore } from '../stores/settings-store'
import { MS_PER_DAY } from '../utils/date'
import { backupIntervalMs } from '../utils/backup-folder-settings'
import { getDirectoryPicker, queryHandlePermission, requestHandlePermission } from '../utils/file-picker'
import { registerModuleReset } from '../utils/module-reset'
import { buildJsonExport, exportFileTimestamp, exportImportProblem } from './data-files'
import { backupHandleStore } from './file-handle-idb'

/**
 * A backup's file name: `todo2-backup-` and a manual export's UTC stamp
 * (`2026-11-29_21-05-03-123`, a `-2` added only if that name is taken), or
 * an older day-only name (`2026-11-29`, that local day). Pruning reads the
 * time from it.
 */
const BACKUP_FILE_RE = /^todo2-backup-(\d{4})-(\d{2})-(\d{2})(?:_(\d{2})-(\d{2})-(\d{2})-(\d{3})(?:-\d+)?)?\.json$/
const FOLDER_STATE_KEY = 'todo2-backup-folder-state'
const LEGACY_SYNC_STATE_KEY = 'todo2-file-sync-state'
const LEGACY_SYNC_BANNER_KEY = 'todo2-file-sync-banner-dismissed'
/** How often a connected folder checks whether a backup is due ("Back up every" may be an hour). */
const AUTO_CHECK_INTERVAL_MS = 15 * 60 * 1000
const HANDLE_TIMEOUT_MS = 5_000
/** Pruning never deletes the newest this many backup files, whatever their age. */
const KEEP_NEWEST_BACKUPS = 5

export interface BackupFolderStatus {
  isSupported: boolean
  isConnected: boolean
  folderName: string | null
  needsPermission: boolean
  lastBackupAt: string | null
  error: string | null
  isBackingUp: boolean
}

type StatusListener = (status: BackupFolderStatus) => void

/** The last file written that failed its self-check, and when: the next automatic try waits "Back up every" from then. */
interface UnverifiedBackup {
  at: string
  file: string
}

interface StoredFolderState {
  lastBackupAt: string | null
  unverified: UnverifiedBackup | null
}

function validStamp(stamp: unknown): string | null {
  return typeof stamp === 'string' && stamp.length > 0 && !Number.isNaN(Date.parse(stamp)) ? stamp : null
}

function readStoredState(): StoredFolderState {
  const none: StoredFolderState = { lastBackupAt: null, unverified: null }
  try {
    if (typeof localStorage === 'undefined') return none
    const raw = localStorage.getItem(FOLDER_STATE_KEY)
    if (!raw) return none
    const parsed = JSON.parse(raw) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return none
    const { lastBackupAt, unverifiedAt, unverifiedFile } = parsed as { lastBackupAt?: unknown; unverifiedAt?: unknown; unverifiedFile?: unknown }
    const at = validStamp(unverifiedAt)
    // Only a backup's name is ever removed later.
    const file = typeof unverifiedFile === 'string' && BACKUP_FILE_RE.test(unverifiedFile) ? unverifiedFile : null
    return { lastBackupAt: validStamp(lastBackupAt), unverified: at && file ? { at, file } : null }
  } catch {
    return none
  }
}

function readStoredLastBackupAt(): string | null {
  return readStoredState().lastBackupAt
}

function writeStoredState({ lastBackupAt, unverified }: StoredFolderState): void {
  try {
    if (typeof localStorage === 'undefined') return
    if (lastBackupAt === null && unverified === null) {
      localStorage.removeItem(FOLDER_STATE_KEY)
    } else {
      localStorage.setItem(FOLDER_STATE_KEY, JSON.stringify({ lastBackupAt, unverifiedAt: unverified?.at, unverifiedFile: unverified?.file }))
    }
  } catch {
    // Private browsing or blocked storage: state stays in memory only.
  }
}

function removeLegacySyncLocalStorage(): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.removeItem(LEGACY_SYNC_STATE_KEY)
    localStorage.removeItem(LEGACY_SYNC_BANNER_KEY)
  } catch {
    // Blocked localStorage: nothing to remove.
  }
}

async function withTimeout<T>(promise: Promise<T>, fallback: T, ms: number = HANDLE_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms)
      }),
    ])
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}

function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') return true
  return typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'AbortError'
}

/**
 * Whether the folder is due a backup: none yet, or changes made since the
 * last one (`lastMutationAt` after it) and that one at least Settings' "Back
 * up every" old. Nothing changed, nothing is written. A try whose file
 * failed its self-check waits "Back up every" too, so it isn't rewritten at
 * every check.
 */
function isDueForBackup(lastBackupAt: string | null, unverifiedAt: string | null, lastMutationAt: string | null, now: Date, intervalMs: number): boolean {
  if (unverifiedAt !== null && now.getTime() - Date.parse(unverifiedAt) < intervalMs) return false
  if (!lastBackupAt) return true
  const lastMs = Date.parse(lastBackupAt)
  if (Number.isNaN(lastMs)) return true
  const mutatedMs = lastMutationAt === null ? Number.NaN : Date.parse(lastMutationAt)
  return mutatedMs > lastMs && now.getTime() - lastMs >= intervalMs
}

/** When the backup in file `name` was made (ms), or null when the name isn't a backup's. */
export function backupFileTime(name: string): number | null {
  const m = BACKUP_FILE_RE.exec(name)
  if (!m) return null
  const [, y, mo, d, h, mi, s, ms] = m.map(Number)
  if (y === undefined || mo === undefined || d === undefined) return null
  // A day-only name is that local day's start.
  if (h === undefined || Number.isNaN(h)) return new Date(y, mo - 1, d).getTime()
  return Date.UTC(y, mo - 1, d, h, mi ?? 0, s ?? 0, ms ?? 0)
}

/** `base`.json, or `base`-2.json, -3, … when a file of that name is already in the folder. */
async function freeBackupName(handle: FileSystemDirectoryHandle, base: string): Promise<string> {
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${base}.json` : `${base}-${n}.json`
    const taken = await handle.getFileHandle(name).then(() => true, () => false)
    if (!taken) return name
  }
}

function defaultStatus(): BackupFolderStatus {
  return {
    isSupported: Boolean(getDirectoryPicker()),
    isConnected: false,
    folderName: null,
    needsPermission: false,
    lastBackupAt: readStoredLastBackupAt(),
    error: null,
    isBackingUp: false,
  }
}

/**
 * One-way automated off-browser JSON backups to a user-chosen local folder
 * (Chrome/Edge File System Access API). Never reads back from disk automatically
 * and never blocks app startup.
 */
class BackupFolderService {
  private handle: FileSystemDirectoryHandle | null = null
  private _status: BackupFolderStatus = defaultStatus()
  private listeners = new Set<StatusListener>()
  private timer: ReturnType<typeof setInterval> | null = null
  private initPromise: Promise<void> | null = null
  private activeBackup: Promise<boolean> | null = null
  /** Read from storage at `initialize`. */
  private unverified: UnverifiedBackup | null = null

  get status(): BackupFolderStatus {
    return { ...this._status }
  }

  onStatusChange(listener: StatusListener): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private update(patch: Partial<BackupFolderStatus>): void {
    this._status = { ...this._status, ...patch }
    const snapshot = this.status
    for (const listener of [...this.listeners]) listener(snapshot)
  }

  async initialize(): Promise<void> {
    if (this.initPromise) return this.initPromise
    this.initPromise = this.runInitialize().finally(() => {
      this.initPromise = null
    })
    return this.initPromise
  }

  private async runInitialize(): Promise<void> {
    const isSupported = Boolean(getDirectoryPicker())
    const { lastBackupAt, unverified } = readStoredState()
    this.unverified = unverified
    this.update({ isSupported, lastBackupAt })

    await this.clearLegacySync()

    if (typeof indexedDB === 'undefined') return

    const handle = await withTimeout(backupHandleStore.load().catch(() => null), null)
    if (!handle) {
      this.handle = null
      this.stopTimer()
      this.update({ isConnected: false, folderName: null, needsPermission: false, error: null })
      return
    }

    const perm = await withTimeout(
      queryHandlePermission(handle, 'readwrite').catch((): PermissionState => 'prompt'),
      'prompt',
    )
    this.handle = handle
    const granted = perm === 'granted'
    this.update({
      isConnected: true,
      folderName: handle.name,
      needsPermission: !granted,
      error: null,
    })

    if (granted) {
      this.startTimer()
      await this.maybeAutoBackup()
    } else {
      this.stopTimer()
    }
  }

  /** Clears what the retired two-way file sync left behind (its file handle and settings), silently. */
  private async clearLegacySync(): Promise<void> {
    if (typeof indexedDB !== 'undefined') {
      await withTimeout(backupHandleStore.clearLegacySync().catch(() => undefined), undefined)
    }
    removeLegacySyncLocalStorage()
  }

  async chooseFolder(): Promise<boolean> {
    const picker = getDirectoryPicker()
    if (!picker) return false
    try {
      const handle = await picker({ id: 'todo2-backups', mode: 'readwrite' })
      await backupHandleStore.save(handle)
      this.handle = handle
      // The unverified file recorded is in the previous folder: never removed from this one.
      this.unverified = null
      writeStoredState({ lastBackupAt: this._status.lastBackupAt, unverified: null })
      this.update({
        isSupported: true,
        isConnected: true,
        folderName: handle.name,
        needsPermission: false,
        error: null,
      })
      this.startTimer()
      return this.backupNow()
    } catch (err) {
      if (isAbortError(err)) return false
      const message = err instanceof Error ? err.message : 'Could not select backup folder'
      this.update({ error: message })
      console.warn('[backup-folder] choosing folder failed', err)
      return false
    }
  }

  async backupNow(now: Date = new Date()): Promise<boolean> {
    if (this.activeBackup) return this.activeBackup
    this.activeBackup = this.performBackup(now).finally(() => {
      this.activeBackup = null
    })
    return this.activeBackup
  }

  private async performBackup(now: Date): Promise<boolean> {
    const handle = this.handle
    if (!handle) return false
    this.update({ isBackingUp: true, error: null })
    try {
      let perm = await withTimeout(
        queryHandlePermission(handle, 'readwrite').catch((): PermissionState => 'prompt'),
        'prompt',
      )
      if (perm !== 'granted') {
        // No timeout: the browser's prompt waits for the person to answer.
        perm = await requestHandlePermission(handle, 'readwrite').catch((): PermissionState => 'denied')
      }
      if (perm !== 'granted') {
        this.stopTimer()
        this.update({ needsPermission: true, isBackingUp: false })
        return false
      }

      const json = await buildJsonExport(now)
      const problem = exportImportProblem(json)

      // Every backup is a new file; an existing one is never written over.
      const fileName = await freeBackupName(handle, `todo2-backup-${exportFileTimestamp(now)}`)
      const fileHandle = await handle.getFileHandle(fileName, { create: true })
      const writable = await fileHandle.createWritable()
      await writable.write(json)
      await writable.close()

      // Only the newest unverified file is kept: a newer backup replaces it.
      const previousUnverified = this.unverified
      if (previousUnverified && previousUnverified.file !== fileName) {
        await handle.removeEntry(previousUnverified.file).catch((err) => {
          console.warn('[backup-folder] removing the last unverified backup failed', previousUnverified.file, err)
        })
      }

      // A file that would not import back is kept (a partly restorable
      // backup beats none), but it is no backup: freshness isn't stamped,
      // older files aren't pruned, and the next automatic try waits
      // "Back up every" from this one.
      if (problem) {
        console.warn(`[backup-folder] backup would not import back: ${problem}`)
        this.unverified = { at: now.toISOString(), file: fileName }
        writeStoredState({ lastBackupAt: this._status.lastBackupAt, unverified: this.unverified })
        this.update({ error: `Saved, but it would not import back: ${problem}`, isBackingUp: false })
        return false
      }

      await this.pruneOldBackups(handle, now)

      const iso = now.toISOString()
      this.unverified = null
      writeStoredState({ lastBackupAt: iso, unverified: null })
      this.update({
        needsPermission: false,
        lastBackupAt: iso,
        error: null,
        isBackingUp: false,
      })
      useBackupStatusStore.getState().markExported(now)
      this.startTimer()
      return true
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Folder backup failed'
      this.update({ error: message, isBackingUp: false })
      console.warn('[backup-folder] backup failed', err)
      return false
    }
  }

  private async maybeAutoBackup(now: Date = new Date()): Promise<void> {
    // Settings' "Back up automatically" off: only Back up now writes.
    if (!this.handle || this._status.needsPermission || !useSettingsStore.getState().backupFolderAuto) return
    const intervalMs = backupIntervalMs(useSettingsStore.getState().backupInterval)
    if (!isDueForBackup(this._status.lastBackupAt, this.unverified?.at ?? null, useBackupStatusStore.getState().lastMutationAt, now, intervalMs)) return
    await this.backupNow(now)
  }

  /**
   * Settings' "Keep the last N days": deletes the backup files older than N
   * days, read from their names (a lowered count prunes here, at the next
   * backup), except the newest `KEEP_NEWEST_BACKUPS`, so a backup after a
   * long gap never leaves only itself. A file not named like a backup is
   * never touched.
   */
  private async pruneOldBackups(handle: FileSystemDirectoryHandle, now: Date): Promise<void> {
    const cutoff = now.getTime() - useSettingsStore.getState().backupFolderRetention * MS_PER_DAY
    const backups: { name: string; at: number }[] = []
    for await (const [name, entry] of handle.entries()) {
      if (entry.kind !== 'file') continue
      const at = backupFileTime(name)
      if (at !== null) backups.push({ name, at })
    }
    backups.sort((a, b) => b.at - a.at)
    const stale = backups.slice(KEEP_NEWEST_BACKUPS).filter((b) => b.at < cutoff).map((b) => b.name)
    for (const name of stale) {
      await handle.removeEntry(name).catch((err) => {
        console.warn('[backup-folder] pruning old backup failed', name, err)
      })
    }
  }

  async disconnect(): Promise<void> {
    this.stopTimer()
    this.handle = null
    this.unverified = null
    writeStoredState({ lastBackupAt: null, unverified: null })
    if (typeof indexedDB !== 'undefined') {
      await backupHandleStore.clear().catch(() => undefined)
    }
    this.update({
      isConnected: false,
      folderName: null,
      needsPermission: false,
      lastBackupAt: null,
      error: null,
      isBackingUp: false,
    })
  }

  private startTimer(): void {
    if (this.timer !== null) return
    // Also while the tab is hidden: a tab left open in the background all day still backs up.
    this.timer = setInterval(() => {
      void this.maybeAutoBackup()
    }, AUTO_CHECK_INTERVAL_MS)
  }

  private stopTimer(): void {
    if (this.timer === null) return
    clearInterval(this.timer)
    this.timer = null
  }

  stop(): void {
    this.stopTimer()
  }

  reset(): void {
    this.stopTimer()
    this.handle = null
    this.initPromise = null
    this.activeBackup = null
    this.unverified = null
    this._status = defaultStatus()
    const snapshot = this.status
    for (const listener of [...this.listeners]) listener(snapshot)
  }
}

export const backupFolderService = new BackupFolderService()

registerModuleReset(() => {
  backupFolderService.reset()
})
