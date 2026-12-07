import { useCallback, useEffect, useState } from 'react'
import { todoEventRepository } from '../data/todo-event-repository'
import { HISTORY_PAGE_ROWS, loadHistory } from '../services/history'
import type { HistoryRow } from '../services/history-rows'

/** How long History waits for a write's events to settle before it reads the log again, ms. */
const REFRESH_DELAY_MS = 40

/**
 * History's rows while it is open: the newest `HISTORY_PAGE_ROWS`, more by
 * the same again on each `showEarlier`, read again whenever the log changes
 * (`todoEventRepository.onChange`). `null` until the first read.
 */
export function useHistory(open: boolean): { rows: HistoryRow[] | null; more: boolean; showEarlier: () => void } {
  const [limit, setLimit] = useState(HISTORY_PAGE_ROWS)
  const [read, setRead] = useState<{ rows: HistoryRow[]; more: boolean } | null>(null)
  useEffect(() => {
    if (!open) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const load = () => {
      timer = null
      loadHistory(limit).then((next) => { if (live) setRead(next) }, (e: unknown) => {
        console.warn('[history] reading the log failed', e)
      })
    }
    load()
    const off = todoEventRepository.onChange(() => {
      if (timer == null) timer = setTimeout(load, REFRESH_DELAY_MS)
    })
    return () => {
      live = false
      off()
      if (timer != null) clearTimeout(timer)
    }
  }, [open, limit])
  // Closed: the next open starts from the newest page again.
  const [wasOpen, setWasOpen] = useState(open)
  if (wasOpen !== open) {
    setWasOpen(open)
    if (!open) {
      setLimit(HISTORY_PAGE_ROWS)
      setRead(null)
    }
  }
  const showEarlier = useCallback(() => setLimit((n) => n + HISTORY_PAGE_ROWS), [])
  return { rows: read?.rows ?? null, more: read?.more ?? false, showEarlier }
}
