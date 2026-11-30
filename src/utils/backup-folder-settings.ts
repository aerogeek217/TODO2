import { MS_PER_DAY } from './date'

/** How many days of backup files the backup folder keeps, by default. */
export const DEFAULT_BACKUP_FOLDER_RETENTION = 14

/** The most days the setting takes. */
export const BACKUP_FOLDER_RETENTION_MAX = 365

/** Whether `n` is a retention the setting takes: a whole number of days, 1–365. */
export function isBackupFolderRetention(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= BACKUP_FOLDER_RETENTION_MAX
}

/** The stored retention (a whole number 1–365, as text); `undefined` when it isn't one. */
export function parseBackupFolderRetention(value: string): number | undefined {
  if (!/^[1-9]\d{0,2}$/.test(value)) return undefined
  const n = Number(value)
  return isBackupFolderRetention(n) ? n : undefined
}

/**
 * "Back up every": how old the last backup may get, with changes after it,
 * before the next is due — written by the backup folder on its own (Back up
 * automatically), else shown as Backup due.
 */
export interface BackupInterval {
  count: number
  unit: 'h' | 'd'
}

export const DEFAULT_BACKUP_INTERVAL: BackupInterval = { count: 1, unit: 'd' }

/** The most of each unit the setting takes: 720 hours (30 days), 365 days. */
export const BACKUP_INTERVAL_MAX: Record<BackupInterval['unit'], number> = { h: 720, d: 365 }

/** Whether `count` of `unit` is an interval the setting takes. */
export function isBackupInterval(count: unknown, unit: BackupInterval['unit']): count is number {
  return typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= BACKUP_INTERVAL_MAX[unit]
}

/** The stored interval (`6h`, `1d`); `undefined` when it isn't one. */
export function parseBackupInterval(value: string): BackupInterval | undefined {
  const m = /^([1-9]\d{0,2})([hd])$/.exec(value)
  if (!m) return undefined
  const count = Number(m[1])
  const unit = m[2] === 'h' ? 'h' : 'd'
  return isBackupInterval(count, unit) ? { count, unit } : undefined
}

/** The interval as stored (`6h`, `1d`). */
export function formatBackupInterval(interval: BackupInterval): string {
  return `${interval.count}${interval.unit}`
}

/** The interval in ms. */
export function backupIntervalMs(interval: BackupInterval): number {
  return interval.count * (interval.unit === 'h' ? 3_600_000 : MS_PER_DAY)
}

/** The interval in words: `1 day`, `6 hours`. */
export function backupIntervalWords(interval: BackupInterval): string {
  const word = interval.unit === 'h' ? 'hour' : 'day'
  return `${interval.count} ${interval.count === 1 ? word : `${word}s`}`
}
