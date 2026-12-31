/**
 * What made a backup: `auto` — the daily automatic snapshot (and the one at
 * startup when that is due); `manual` — Settings → Backups → Create Backup
 * Now; `pre-destructive` — the database before a destructive operation
 * (import, restore, purge, bulk delete); `pre-update` — the database as an
 * older version left it, before this one converted it
 * (`services/pre-update-backup`). Each kind keeps its own newest few
 * (`data/backup-scheduler`).
 */
export type BackupTrigger = 'auto' | 'manual' | 'pre-destructive' | 'pre-update'

export interface Backup {
  id?: number
  createdAt: string
  trigger: BackupTrigger
  sizeBytes: number
  data: string // serialized JSON snapshot
}
