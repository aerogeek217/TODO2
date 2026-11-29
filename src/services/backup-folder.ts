import { useBackupStatusStore } from '../stores/backup-status-store'
import { useSettingsStore } from '../stores/settings-store'
import { dayKey } from '../utils/date'
import { getDirectoryPicker, queryHandlePermission, requestHandlePermission } from '../utils/file-picker'
import { registerModuleReset } from '../utils/module-reset'
import { buildJsonExport, exportImportProblem } from './data-files'
import { backupHandleStore } from './file-handle-idb'

const BACKUP_FILE_RE = /^todo2-backup-\d{4}-\d{2}-\d{2}\.json$/
const FOLDER_STATE_KEY = 'todo2-backup-folder-state'
const LEGACY_SYNC_STATE_KEY = 'todo2-file-sync-state'
const LEGACY_SYNC_BANNER_KEY = 'todo2-file-sync-banner-dismissed'
const AUTO_CHECK_INTERVAL_MS = 60 * 60 * 1000
const HANDLE_TIMEOUT_MS = 5_000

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

function readStoredLastBackupAt(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(FOLDER_STATE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    const stamp = (parsed as { lastBackupAt?: unknown }).lastBackupAt
    return typeof stamp === 'string' && stamp.length > 0 && !Number.isNaN(Date.parse(stamp)) ? stamp : null
  } catch {
    return null
  }
}

function writeStoredLastBackupAt(lastBackupAt: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return
    if (lastBackupAt === null) {
      localStorage.removeItem(FOLDER_STATE_KEY)
    } else {
      localStorage.setItem(FOLDER_STATE_KEY, JSON.stringify({ lastBackupAt }))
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
 * Whether the folder is due a backup: none yet today, or changes made since
 * the last one (`lastMutationAt` after it) and that one an hour old — today's
 * file is then written again, so it is never more than about an hour behind.
 */
function isDueForBackup(lastBackupAt: string | null, lastMutationAt: string | null, now: Date): boolean {
  if (!lastBackupAt) return true
  const lastMs = Date.parse(lastBackupAt)
  if (Number.isNaN(lastMs)) return true
  if (dayKey(new Date(lastMs)) !== dayKey(now)) return true
  const mutatedMs = lastMutationAt === null ? Number.NaN : Date.parse(lastMutationAt)
  return mutatedMs > lastMs && now.getTime() - lastMs >= AUTO_CHECK_INTERVAL_MS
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
    const lastBackupAt = readStoredLastBackupAt()
    this.update({ isSupported, lastBackupAt })

    await this.migrateLegacySyncHandle()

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

  private async migrateLegacySyncHandle(): Promise<void> {
    if (typeof indexedDB !== 'undefined') {
      const legacyName = await withTimeout(backupHandleStore.readLegacySyncName().catch(() => null), null)
      if (legacyName) {
        const store = useBackupStatusStore.getState()
        if (!store.legacySyncFileName) {
          store.setLegacySyncNotice(legacyName)
        }
        await withTimeout(backupHandleStore.clearLegacySync().catch(() => undefined), undefined)
      }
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
        perm = await withTimeout(
          requestHandlePermission(handle, 'readwrite').catch((): PermissionState => 'denied'),
          'denied',
        )
      }
      if (perm !== 'granted') {
        this.stopTimer()
        this.update({ needsPermission: true, isBackingUp: false })
        return false
      }

      const json = await buildJsonExport(now)
      const problem = exportImportProblem(json)

      const fileName = `todo2-backup-${dayKey(now)}.json`
      const fileHandle = await handle.getFileHandle(fileName, { create: true })
      const writable = await fileHandle.createWritable()
      await writable.write(json)
      await writable.close()

      // A file that would not import back is kept (a partly restorable
      // backup beats none), but it is no backup: freshness isn't stamped,
      // older files aren't pruned, and the next hourly check tries again.
      if (problem) {
        console.warn(`[backup-folder] backup would not import back: ${problem}`)
        this.update({ error: `Saved, but it would not import back: ${problem}`, isBackingUp: false })
        return false
      }

      await this.pruneOldBackups(handle)

      const iso = now.toISOString()
      writeStoredLastBackupAt(iso)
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
    if (!isDueForBackup(this._status.lastBackupAt, useBackupStatusStore.getState().lastMutationAt, now)) return
    await this.backupNow(now)
  }

  private async pruneOldBackups(handle: FileSystemDirectoryHandle): Promise<void> {
    const datedNames: string[] = []
    for await (const [name, entry] of handle.entries()) {
      if (entry.kind === 'file' && BACKUP_FILE_RE.test(name)) {
        datedNames.push(name)
      }
    }
    datedNames.sort((a, b) => b.localeCompare(a))
    // Settings' "Keep the newest": a lowered count prunes the rest here, at the next backup.
    for (const stale of datedNames.slice(useSettingsStore.getState().backupFolderRetention)) {
      await handle.removeEntry(stale).catch((err) => {
        console.warn('[backup-folder] pruning old backup failed', stale, err)
      })
    }
  }

  async disconnect(): Promise<void> {
    this.stopTimer()
    this.handle = null
    writeStoredLastBackupAt(null)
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
    this._status = defaultStatus()
    const snapshot = this.status
    for (const listener of [...this.listeners]) listener(snapshot)
  }
}

export const backupFolderService = new BackupFolderService()

registerModuleReset(() => {
  backupFolderService.reset()
})
