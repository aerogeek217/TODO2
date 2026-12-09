import { useEffect, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { PersistedTodoItem } from '../../models'
import type { MapNode } from '../../models/maps/map-doc'
import { useTodoStore } from '../../stores/todo-store'
import { useUIStore } from '../../stores/ui-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import styles from './MapTaskItem.module.css'

/**
 * An item that is a task, as both drawings show it: the task's title and its
 * open or done square, nothing more (README › Maps and tasks). The title and
 * the done state are the task's (`todo-store`), read as they are drawn; the
 * item's own words are a copy (`maps-store.syncTasks`) so they outlive it.
 */

/** A task item as drawn. */
export interface MapTask {
  id: number
  title: string
  done: boolean
  /** The task has been read: the square works (before, it is drawn unchecked and still). */
  live: boolean
  /** The task's due date: its date mark is colored as a task row colors it. */
  dueDate?: Date
}

/**
 * Node `node`'s task as drawn, or null for a plain item. A task not among
 * the tasks read is gone (deleted, purged): its item is drawn plain, with
 * its own words, until Maps lets the task go.
 */
export function mapTaskOf(node: MapNode, tasks: ReadonlyMap<number, PersistedTodoItem>, loaded: boolean): MapTask | null {
  if (node.taskId === undefined) return null
  const task = tasks.get(node.taskId)
  if (task) return { id: task.id, title: task.title, done: task.isCompleted, live: true, dueDate: task.dueDate }
  return loaded ? null : { id: node.taskId, title: node.text, done: false, live: false }
}

/** Opens task `id` in the task details popup (the Maps page hosts one). */
export function openTask(id: number): void {
  useUIStore.getState().openEditPopup(id)
}

/** Checks a task off, or opens it again, on its own: the workspace's selection never widens it (as the Review card's square). */
export function toggleTask(id: number): void {
  void useTodoStore.getState().toggleComplete(id)
}

/**
 * A task item's keys while its line has the focus (its words are not typed
 * in place: the title is edited in the task's popup): Space checks it off or
 * opens it again, as on a task row; F2 or Ctrl+Enter opens the task. Whether
 * the key was taken.
 */
export function taskItemKey(e: ReactKeyboardEvent, task: MapTask): boolean {
  const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
  if (e.key === ' ' && plain) {
    if (task.live) toggleTask(task.id)
    return true
  }
  if ((e.key === 'F2' && plain) || (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey)) {
    if (task.live) openTask(task.id)
    return true
  }
  return false
}

/** Keeps the item Show on map marked until the next press or key anywhere. */
export function useMarkUntilInput(marked: boolean): void {
  useEffect(() => {
    if (!marked) return
    const unmark = () => useMapDialogsStore.getState().unmark()
    window.addEventListener('pointerdown', unmark, true)
    window.addEventListener('keydown', unmark, true)
    return () => {
      window.removeEventListener('pointerdown', unmark, true)
      window.removeEventListener('keydown', unmark, true)
    }
  }, [marked])
}

/** The class a task item's words take: the task's completed look when it is done. */
export function taskWordsClass(task: MapTask | null): string {
  if (!task) return ''
  return `${styles.taskWords} ${task.done ? styles.done : ''}`
}

/** The class of a task title's text inside its words: the line through it, drawn as a task row's title text. */
export const TASK_TEXT_CLASS = styles.taskText

/** The attribute a done task item's line carries: the line takes a completed task row's fade. */
const TASK_DONE_ATTR = 'data-map-task-done'

/** The props a line takes for its task item: the done fade (nothing on a plain item or an open task). */
export function taskLineProps(task: MapTask | null | undefined): Record<string, string | undefined> {
  return { [TASK_DONE_ATTR]: task?.done ? '' : undefined }
}
