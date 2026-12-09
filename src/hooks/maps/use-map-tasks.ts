import { useEffect, useMemo } from 'react'
import type { PersistedTodoItem } from '../../models'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useTodoStore } from '../../stores/todo-store'
import { useStatusUpdateStore } from '../../stores/status-update-store'
import { useSubtaskStore } from '../../stores/subtask-store'
import { useEntityAssignmentsForLoadedTodos } from '../use-entity-assignments-for-todos'

/**
 * The tasks a map's task items draw from (`todo-store`): every task by id,
 * and whether they have been read (until then a task item draws its own
 * words, its square unchecked and still).
 */
export function useTaskIndex(): { tasks: ReadonlyMap<number, PersistedTodoItem>; loaded: boolean } {
  const todos = useTodoStore((s) => s.todos)
  const loaded = useTodoStore((s) => s.loaded)
  const tasks = useMemo(() => new Map(todos.map((t) => [t.id, t])), [todos])
  return { tasks, loaded }
}

/**
 * What the Maps page loads for its task items and the task details popup it
 * hosts, as the workspace page loads them (`useWorkspaceData`): every task,
 * their people and tag joins, status updates and checklists. Then keeps the
 * maps true to the tasks (`maps-store.syncTasks`): once both are read, and
 * again whenever either changes — a task gone leaves a plain item, a task
 * item's words follow its title. Nothing runs before the tasks are read, so
 * a list still loading never strips a link.
 */
export function useMapTaskSync(): void {
  useEffect(() => {
    void useTodoStore.getState().ensureAllLoaded()
    void useStatusUpdateStore.getState().ensureLoaded()
    void useSubtaskStore.getState().ensureLoaded()
  }, [])
  useEntityAssignmentsForLoadedTodos()
  const todos = useTodoStore((s) => s.todos)
  const tasksLoaded = useTodoStore((s) => s.loaded)
  const maps = useMapsStore((s) => s.maps)
  const mapsLoaded = useMapsStore((s) => s.loaded)
  useEffect(() => {
    if (!tasksLoaded || !mapsLoaded) return
    useMapsStore.getState().syncTasks(new Map(todos.map((t) => [t.id, t.title])))
  }, [todos, tasksLoaded, maps, mapsLoaded])
}
