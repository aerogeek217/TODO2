import { useMemo, type RefObject } from 'react'
import type { PersistedTodoItem } from '../../../models'
import { useToday } from '../../../hooks/use-today'
import { markFollowedUpWithUpdate } from '../../../services/mark-followed-up'
import { useStatusUpdateStore } from '../../../stores/status-update-store'
import { useTodoStore } from '../../../stores/todo-store'
import { isFollowedUpToday, sharedNextFollowup } from '../../../utils/followup'
import { FollowupPopover } from '../../shared/followup/FollowupPopover'

/**
 * The follow-up popover for several selected tasks (a list's bulk bar, the
 * Planner's), opened from `anchorRef`. It edits "the selection": it starts
 * from the tasks' shared next follow-up (none when none has one), or mixed,
 * and shows the newest status update when every task's newest is the same.
 */
export function BulkFollowupPopover({ tasks, anchorRef, onClose }: {
  tasks: readonly PersistedTodoItem[]
  anchorRef: RefObject<HTMLElement | null>
  onClose: () => void
}) {
  const today = useToday()
  const followupNow = useMemo(() => sharedNextFollowup([...tasks]), [tasks])
  const statusUpdates = useStatusUpdateStore((s) => s.byTodo)
  const newestUpdate = useMemo(() => {
    const newest = tasks.map((t) => statusUpdates.get(t.id)?.at(0))
    const [first] = newest
    if (!first) return undefined
    const same = newest.every((u) => u && u.text === first.text && u.date.getTime() === first.date.getTime())
    return same ? first : undefined
  }, [tasks, statusUpdates])
  const seed = tasks[0]
  if (!seed) return null
  const ids = tasks.map((t) => t.id)
  return (
    <FollowupPopover
      todo={seed}
      anchor={{ kind: 'ref', ref: anchorRef }}
      onClose={onClose}
      onSetNext={(d) => { void useTodoStore.getState().bulkSetFollowup(ids, d) }}
      onFollowedUp={(next, update) => { void markFollowedUpWithUpdate(ids, next === undefined ? undefined : { next }, update) }}
      current={followupNow}
      newestUpdate={newestUpdate}
      followedUpToday={tasks.every((t) => isFollowedUpToday(t, today))}
    />
  )
}
