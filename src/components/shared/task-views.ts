import { createContext, useContext } from 'react'

/**
 * Whether the page shows the workspace's own views of tasks: the task dialog
 * (`ui-store.showTaskDialog`) and a Review widget (`services/review-jump`).
 * `MapsPage` says it doesn't: asked for there, neither would show, and the
 * task dialog would open on the next visit to Tasks.
 */
export const TaskViewsContext = createContext(true)

/** Whether a control here can open the task dialog or a review (`TaskViewsContext`). */
export function useHasTaskViews(): boolean {
  return useContext(TaskViewsContext)
}
