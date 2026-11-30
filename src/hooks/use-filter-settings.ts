import { useMemo } from 'react'
import { useOftenDelayedStore } from '../stores/often-delayed-store'
import { useSettingsStore } from '../stores/settings-store'
import type { FilterSettings } from '../utils/filter-match'

/**
 * The settings a filter is evaluated with (urgent range, week
 * start, Stale after, the often delayed tasks), subscribed: pass it to the filter evaluators from a
 * memo so a change in Settings re-filters at once.
 */
export function useFilterSettings(): FilterSettings {
  const urgentRange = useSettingsStore((s) => s.urgentDueWithinDays)
  const weekStartsOn = useSettingsStore((s) => s.weekStartsOn)
  const staleAfterDays = useSettingsStore((s) => s.staleAfterDays)
  const oftenDelayedIds = useOftenDelayedStore((s) => s.ids)
  return useMemo(() => ({ urgentRange, weekStartsOn, staleAfterDays, oftenDelayedIds }), [urgentRange, weekStartsOn, staleAfterDays, oftenDelayedIds])
}
