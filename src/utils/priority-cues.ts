import { MARKER_KEYS, type MarkerKey } from '../models/filter-predicate'
import type { TodoItem } from '../models/todo-item'
import { urgentMark, type UrgentDueWithinDays } from './urgency'

/** What a priority adds to a task's row beside its ring (Settings › Tasks): a semibold title. */
interface PriorityCue {
  semibold: boolean
}

export type PriorityCues = Record<MarkerKey, PriorityCue>

export const DEFAULT_PRIORITY_CUES: PriorityCues = {
  focus: { semibold: false },
  urgent: { semibold: false },
  important: { semibold: true },
}

/** Stored JSON → cues; `undefined` when it isn't exactly each priority's semibold switch. */
export function parsePriorityCues(value: unknown): PriorityCues | undefined {
  if (typeof value !== 'string') return undefined
  let raw: unknown
  try {
    raw = JSON.parse(value)
  } catch {
    return undefined
  }
  if (typeof raw !== 'object' || raw === null) return undefined
  const out = {} as PriorityCues
  for (const key of MARKER_KEYS) {
    const cue = (raw as Record<string, unknown>)[key]
    if (typeof cue !== 'object' || cue === null || Object.keys(cue).length !== 1) return undefined
    const { semibold } = cue as Record<string, unknown>
    if (typeof semibold !== 'boolean') return undefined
    out[key] = { semibold }
  }
  return out
}

/** Whether `cues` make a task's title semibold: one of its priorities says so. A completed task's never is. */
export function rowSemibold(
  todo: Pick<TodoItem, 'isCompleted' | 'focus' | 'urgent' | 'important' | 'dueDate'>,
  cues: PriorityCues,
  today: Date,
  range: UrgentDueWithinDays,
): boolean {
  if (todo.isCompleted) return false
  const on: Record<MarkerKey, boolean> = { focus: todo.focus === true, urgent: urgentMark(todo, today, range) != null, important: todo.important === true }
  return MARKER_KEYS.some((key) => on[key] && cues[key].semibold)
}
