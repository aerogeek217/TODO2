import { useEffect } from 'react'
import type { TodoEvent } from '../models'
import type { EventsWindow } from '../utils/trend-window'
import { useSettingsStore } from '../stores/settings-store'
import { trendEventsKey, useTrendEventsStore } from '../stores/trend-events-store'
import { useToday } from './use-today'

/**
 * The history events `computeTrend` needs for `range` (or, for `history`,
 * the ones a Number's `filter-history` needs), ending today: read
 * once per (range, day) through `trend-events-store`, and read again after
 * any event write (the store invalidates itself). `null` until the first read
 * lands; afterwards the last read stays on show while a re-read runs.
 * `enabled: false` reads nothing and returns `null` (a caller with nothing
 * to compute, as the often delayed host at Often delayed after 0).
 */
export function useTrendEvents(range: EventsWindow, enabled = true): readonly TodoEvent[] | null {
  const today = useToday()
  const weekStartsOn = useSettingsStore((s) => s.weekStartsOn)
  const key = trendEventsKey(range, today, weekStartsOn)
  const entry = useTrendEventsStore((s) => (enabled ? s.entries.get(key) : undefined))

  const needsLoad = enabled && (entry == null || (entry.stale && !entry.loading))
  useEffect(() => {
    if (needsLoad) void useTrendEventsStore.getState().load(range, today, weekStartsOn)
  }, [needsLoad, range, today, weekStartsOn])

  return entry?.events ?? null
}
