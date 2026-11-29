/** How many dated backup files the backup folder keeps, by default. */
export const DEFAULT_BACKUP_FOLDER_RETENTION = 14

/** The most dated backup files the setting takes. */
export const BACKUP_FOLDER_RETENTION_MAX = 365

/** Whether `n` is a retention the setting takes: a whole number of files, 1–365. */
export function isBackupFolderRetention(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= BACKUP_FOLDER_RETENTION_MAX
}

/** The stored retention (a whole number 1–365, as text); `undefined` when it isn't one. */
export function parseBackupFolderRetention(value: string): number | undefined {
  if (!/^[1-9]\d{0,2}$/.test(value)) return undefined
  const n = Number(value)
  return isBackupFolderRetention(n) ? n : undefined
}
