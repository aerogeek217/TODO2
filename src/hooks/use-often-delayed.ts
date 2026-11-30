import { useEffect, useMemo } from 'react'
import { computeOftenDelayed } from '../services/stats/often-delayed'
import { useOftenDelayedStore } from '../stores/often-delayed-store'
import { useSettingsStore } from '../stores/settings-store'
import { useStatusUpdateStore } from '../stores/status-update-store'
import { useTodoStore } from '../stores/todo-store'
import type { OftenDelayed } from '../utils/often-delayed'
import { useToday } from './use-today'
import { useTrendEvents } from './use-trend-events'

/**
 * The one host of the often delayed tasks (`services/stats/often-delayed`),
 * mounted once in the app's shell (every route, once launch is done): it reads what `useWeekLoad` reads —
 * every task, the `week-load` events window (the same cache entry, so one
 * read serves both), the status updates, the first day of the week, the two
 * log stamps and the day — plus "Often delayed after", and publishes the
 * result to `often-delayed-store`. At 0 (off) it reads no events and
 * publishes an empty result.
 */
export function useOftenDelayedSync(): void {
  const today = useToday()
  const after = useSettingsStore((s) => s.oftenDelayedAfter)
  const on = after > 0
  const tasks = useTodoStore((s) => s.todos)
  const events = useTrendEvents('week-load', on)
  const statusUpdates = useStatusUpdateStore((s) => s.byTodo)
  const weekStartsOn = useSettingsStore((s) => s.weekStartsOn)
  const planLogSince = useSettingsStore((s) => s.planLogSince)
  const historyLogSince = useSettingsStore((s) => s.historyLogSince)

  useEffect(() => {
    if (on) void useStatusUpdateStore.getState().ensureLoaded()
  }, [on])

  const result = useMemo(() => {
    if (!on) return new Map<number, OftenDelayed>()
    if (!events) return null
    // A new day (`today`) recomputes; today's moves read the moment.
    const now = new Date()
    return computeOftenDelayed({
      tasks, events, statusUpdates, weekStartsOn, planLogSince, historyLogSince, after,
      now: now.getTime() < today.getTime() ? today : now,
    })
  }, [on, after, tasks, events, statusUpdates, today, weekStartsOn, planLogSince, historyLogSince])

  useEffect(() => {
    if (result) useOftenDelayedStore.getState().publish(result)
  }, [result])
}

/** `todoId`'s slips since its last success while it is often delayed; `undefined` otherwise. */
export function useOftenDelayed(todoId: number): OftenDelayed | undefined {
  return useOftenDelayedStore((s) => s.byId.get(todoId))
}
