import { MS_PER_DAY } from './date'
import { registerModuleReset } from './module-reset'

const BACKUP_FRESHNESS_KEY = 'todo2-backup-freshness'
const MUTATION_THROTTLE_MS = 60_000
export const EXPORT_STALE_DAYS = 14
const DEFAULT_SNOOZE_DAYS = 7

export interface BackupFreshnessState {
  lastExportedAt: string | null
  lastMutationAt: string | null
  /**
   * The first change after the last off-browser copy (an export or a folder
   * backup) — null when every change has one. Recorded at once, not
   * throttled, so a change right after an export is never missed.
   */
  unbackedSince: string | null
  dismissedEmptyAt: string | null
  reminderSnoozedUntil: string | null
  legacySyncFileName: string | null
}

const EMPTY_STATE: BackupFreshnessState = {
  lastExportedAt: null,
  lastMutationAt: null,
  unbackedSince: null,
  dismissedEmptyAt: null,
  reminderSnoozedUntil: null,
  legacySyncFileName: null,
}

/** Whether stamp `a` is later than stamp `b` (a missing `b` is earlier than anything). */
function isLater(a: string | null, b: string | null): boolean {
  if (a === null) return false
  return b === null || Date.parse(a) > Date.parse(b)
}

let lastMutationWriteMs = -Infinity
registerModuleReset(() => {
  lastMutationWriteMs = -Infinity
})

function validStamp(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null
  return Number.isNaN(Date.parse(value)) ? null : value
}

function validNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

/** Reads persisted backup-freshness metadata, returning clean defaults on missing, blocked, or corrupt localStorage. */
export function readBackupFreshness(): BackupFreshnessState {
  try {
    if (typeof localStorage === 'undefined') return { ...EMPTY_STATE }
    const raw = localStorage.getItem(BACKUP_FRESHNESS_KEY)
    if (!raw) return { ...EMPTY_STATE }
    const parsed = JSON.parse(raw) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ...EMPTY_STATE }
    }
    const rec = parsed as Record<string, unknown>
    const lastExportedAt = validStamp(rec.lastExportedAt)
    const lastMutationAt = validStamp(rec.lastMutationAt)
    // State saved without `unbackedSince`: the last change, if it came after the last export, stands in for it.
    const unbackedSince = 'unbackedSince' in rec
      ? validStamp(rec.unbackedSince)
      : isLater(lastMutationAt, lastExportedAt) ? lastMutationAt : null
    return {
      lastExportedAt,
      lastMutationAt,
      unbackedSince,
      dismissedEmptyAt: validStamp(rec.dismissedEmptyAt),
      reminderSnoozedUntil: validStamp(rec.reminderSnoozedUntil),
      legacySyncFileName: validNonEmptyString(rec.legacySyncFileName),
    }
  } catch {
    return { ...EMPTY_STATE }
  }
}

function writeBackupFreshness(next: BackupFreshnessState): BackupFreshnessState {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(BACKUP_FRESHNESS_KEY, JSON.stringify(next))
    }
  } catch {
    // Private browsing or blocked storage: state stays in memory only.
  }
  return next
}

/**
 * Records a successful off-browser export or folder backup taken at `now`
 * (when its data was read) and clears any active stale-backup snooze. A
 * change recorded after `now` is not in it, and stays unbacked.
 */
export function recordBackupExport(now: Date = new Date()): BackupFreshnessState {
  const cur = readBackupFreshness()
  const exportedAt = now.toISOString()
  return writeBackupFreshness({
    ...cur,
    lastExportedAt: exportedAt,
    unbackedSince: isLater(cur.lastMutationAt, exportedAt) ? cur.lastMutationAt : null,
    reminderSnoozedUntil: null,
  })
}

/**
 * Records a local data mutation, throttled in-memory to once per minute so
 * rapid edits incur negligible localStorage work — except the first change
 * after an off-browser copy, which starts `unbackedSince` at once.
 */
export function recordLocalMutation(now: Date = new Date()): BackupFreshnessState | null {
  const nowMs = now.getTime()
  const cur = readBackupFreshness()
  const first = cur.unbackedSince === null
  if (!first && cur.lastMutationAt !== null && nowMs - lastMutationWriteMs < MUTATION_THROTTLE_MS) {
    return null
  }
  lastMutationWriteMs = nowMs
  const stamp = now.toISOString()
  return writeBackupFreshness({
    ...cur,
    lastMutationAt: stamp,
    unbackedSince: first ? stamp : cur.unbackedSince,
  })
}

/** Marks the empty-browser import onboarding banner as dismissed in this browser. */
export function dismissEmptyBrowserBanner(now: Date = new Date()): BackupFreshnessState {
  const cur = readBackupFreshness()
  return writeBackupFreshness({
    ...cur,
    dismissedEmptyAt: now.toISOString(),
  })
}

/** Snoozes the stale-export reminder for `days` days. */
export function snoozeBackupReminder(days: number = DEFAULT_SNOOZE_DAYS, now: Date = new Date()): BackupFreshnessState {
  const cur = readBackupFreshness()
  const until = new Date(now.getTime() + days * MS_PER_DAY)
  return writeBackupFreshness({
    ...cur,
    reminderSnoozedUntil: until.toISOString(),
  })
}

/** Stores or clears the one-time legacy sync-file migration notice name. */
export function setLegacySyncNotice(fileName: string | null): BackupFreshnessState {
  const cur = readBackupFreshness()
  return writeBackupFreshness({
    ...cur,
    legacySyncFileName: fileName,
  })
}

/**
 * Whether changes lack an off-browser copy for too long:
 * - never exported, and the first such change is at least a day old; or
 * - the last export is `thresholdDays` old and changes came after it.
 */
export function isExportStale(
  state: BackupFreshnessState,
  hasData: boolean,
  now: Date = new Date(),
  thresholdDays: number = EXPORT_STALE_DAYS,
): boolean {
  if (!hasData) return false
  const nowMs = now.getTime()
  if (state.reminderSnoozedUntil) {
    const snoozedMs = Date.parse(state.reminderSnoozedUntil)
    if (!Number.isNaN(snoozedMs) && nowMs < snoozedMs) return false
  }
  if (state.unbackedSince === null) return false
  const unbackedMs = Date.parse(state.unbackedSince)
  if (Number.isNaN(unbackedMs)) return false
  if (state.lastExportedAt === null) {
    return nowMs - unbackedMs >= MS_PER_DAY
  }
  const exportedMs = Date.parse(state.lastExportedAt)
  if (Number.isNaN(exportedMs)) return false
  return nowMs - exportedMs >= thresholdDays * MS_PER_DAY
}
