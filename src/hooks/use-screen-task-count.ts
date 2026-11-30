import { useMemo } from 'react'
import { screenTaskCounts, type ScreenTaskCounts } from '../services/task-dialog'
import { useScreenFilter } from '../stores/screen-filter'
import { usePersonStore } from '../stores/person-store'
import { useStatusStore } from '../stores/status-store'
import { useTagStore } from '../stores/tag-store'
import { useTodoStore } from '../stores/todo-store'
import { useStatusUpdateStore } from '../stores/status-update-store'
import { useSubtaskStore } from '../stores/subtask-store'
import { useSettingsStore } from '../stores/settings-store'
import { useFilterSettings } from './use-filter-settings'
import { useToday } from './use-today'

/**
 * What the screen filter (the top bar's chips) keeps — what its task
 * dialog lists (open ones, completed too under Show completed) — of every
 * such task (`screenTaskCounts`), and its badge — the open tasks it shows that are
 * due / due for a follow-up inside the tab badge ranges — kept current.
 */
export function useScreenTaskCounts(): ScreenTaskCounts {
  const todos = useTodoStore((s) => s.todos)
  const screen = useScreenFilter().filters
  const assignedPeopleMap = usePersonStore((s) => s.assignedPeopleMap)
  const assignedTagsMap = useTagStore((s) => s.assignedTagsMap)
  const statuses = useStatusStore((s) => s.statuses)
  const statusUpdatesByTodo = useStatusUpdateStore((s) => s.byTodo)
  const subtasksByTodo = useSubtaskStore((s) => s.byTodo)
  const { urgentRange, weekStartsOn, staleAfterDays, oftenDelayedIds } = useFilterSettings()
  const today = useToday()
  const badgeRanges = useSettingsStore((s) => s.tabBadges)
  return useMemo(
    () => screenTaskCounts({
      todos, screen, assignedPeopleMap, assignedTagsMap, statuses, statusUpdatesByTodo, subtasksByTodo, today, weekStartsOn,
      markerSettings: { urgentRange, staleAfterDays, oftenDelayedIds },
    }, badgeRanges),
    [todos, screen, assignedPeopleMap, assignedTagsMap, statuses, statusUpdatesByTodo, subtasksByTodo, today, weekStartsOn, urgentRange, staleAfterDays, oftenDelayedIds, badgeRanges],
  )
}

/** How many tasks the screen filter matches — what its task dialog lists — kept current. */
export function useScreenTaskCount(): number {
  return useScreenTaskCounts().shown
}
