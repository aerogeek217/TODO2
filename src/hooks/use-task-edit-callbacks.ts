import { useCallback, useMemo } from 'react'
import { useTodoStore } from '../stores/todo-store'
import { usePersonStore } from '../stores/person-store'
import { useTagStore } from '../stores/tag-store'
import { useUIStore } from '../stores/ui-store'
import { useUndoStore } from '../stores/undo-store'
import type { Person, Tag, TodoChanges } from '../models'
import { createEditorTask } from '../services/create-task'
import type { EditorTaskFields } from '../services/task-draft'

const NO_PEOPLE: Person[] = []
const NO_TAGS: Tag[] = []

/**
 * The other multi-selected tasks an edit of `primaryId` also goes to — none
 * when the edited task isn't in the selection (opened from a Planner or a
 * calendar while list rows stay selected).
 */
function getOtherSelectedIds(primaryId: number): number[] {
  const { selectedTodoIds } = useUIStore.getState()
  if (selectedTodoIds.size <= 1 || !selectedTodoIds.has(primaryId)) return []
  return [...selectedTodoIds].filter(id => id !== primaryId)
}

/** Runs the editor's write and the same write on the other selected tasks as one undo step; rejects, once all have settled, with the first failure. */
function asOneEdit(count: number, writes: () => Promise<unknown>[]): void {
  void useUndoStore.getState().runGroup(`Edited ${count} tasks`, async () => {
    const failed = (await Promise.allSettled(writes())).find((r) => r.status === 'rejected')
    if (failed) throw failed.reason
  })
}

/**
 * Shared callbacks for TaskEditPopup wiring: create (`createEditorTask`),
 * and the edit-mode callbacks that also apply to the other selected tasks.
 */
export function useTaskEditCallbacks() {
  // Selectors only: the editor re-renders for its own task, its people / tags
  // and the lists to pick from — not for every other task's write, a hover or
  // a selection click.
  const selectedTodoId = useUIStore((s) => s.selectedTodoId)
  const editPopupMode = useUIStore((s) => s.editPopupMode)
  const openEditPopup = useUIStore((s) => s.openEditPopup)
  const closeEditPopup = useUIStore((s) => s.closeEditPopup)
  const updateTodo = useTodoStore((s) => s.update)
  const selectedTodo = useTodoStore((s) =>
    selectedTodoId == null ? null : s.todos.find((t) => t.id === selectedTodoId) ?? null)
  const people = usePersonStore((s) => s.people)
  const assignedPeople = usePersonStore((s) => (selectedTodoId == null ? undefined : s.assignedPeopleMap.get(selectedTodoId)))
  const assignPerson = usePersonStore((s) => s.assignPerson)
  const unassignPerson = usePersonStore((s) => s.unassignPerson)
  const tags = useTagStore((s) => s.tags)
  const assignedTags = useTagStore((s) => (selectedTodoId == null ? undefined : s.assignedTagsMap.get(selectedTodoId)))
  const assignTag = useTagStore((s) => s.assignTag)
  const unassignTag = useTagStore((s) => s.unassignTag)

  const onCreate = useCallback(async (partial: EditorTaskFields, assignments?: { personIds: number[]; tagIds?: number[] }) => {
    const id = await createEditorTask(partial, {
      personIds: assignments?.personIds ?? [],
      tagIds: assignments?.tagIds ?? [],
    })
    if (id != null) useUIStore.getState().showRecentlyCreated(id)
    return id
  }, [])

  /**
   * Saves the editor's changes to the task, and applies the bulk-applicable
   * ones to the other selected tasks: status, due date and both follow-up
   * dates (like "Mark followed up").
   */
  const bulkAwareUpdate = useCallback((id: number, changes: TodoChanges) => {
    // The task's values before this edit (the optimistic update replaces them).
    const current = useTodoStore.getState().todos.find(t => t.id === id)
    const otherIds = getOtherSelectedIds(id)

    const store = useTodoStore.getState()
    const bulk: (() => Promise<void>)[] = []
    if (otherIds.length > 0 && current) {
      if ('statusId' in changes && changes.statusId !== current.statusId)
        bulk.push(() => store.bulkSetStatus(otherIds, changes.statusId))
      if ('dueDate' in changes && changes.dueDate?.getTime() !== current.dueDate?.getTime())
        bulk.push(() => store.bulkSetDeadline(otherIds, changes.dueDate ?? null))
      if ('nextFollowupAt' in changes && changes.nextFollowupAt?.getTime() !== current.nextFollowupAt?.getTime())
        bulk.push(() => store.bulkSetFollowup(otherIds, changes.nextFollowupAt ?? null))
      if ('lastFollowupAt' in changes && changes.lastFollowupAt?.getTime() !== current.lastFollowupAt?.getTime())
        bulk.push(() => store.bulkSetLastFollowup(otherIds, changes.lastFollowupAt ?? null))
    }

    if (bulk.length === 0) {
      void updateTodo(id, changes)
      return
    }
    asOneEdit(otherIds.length + 1, () => [updateTodo(id, changes), ...bulk.map(write => write())])
  }, [updateTodo])

  const editProps = useMemo(() => {
    if (!selectedTodo) return null

    const bulkAssign = (
      singleFn: (todoId: number, entityId: number) => Promise<void>,
      bulkFn: (ids: number[], entityId: number) => Promise<void>,
    ) => (entityId: number) => {
      if (!selectedTodoId) return
      const otherIds = getOtherSelectedIds(selectedTodoId)
      if (otherIds.length === 0) {
        void singleFn(selectedTodoId, entityId)
        return
      }
      asOneEdit(otherIds.length + 1, () => [singleFn(selectedTodoId, entityId), bulkFn(otherIds, entityId)])
    }

    return {
      todo: selectedTodo,
      assignedPeople: assignedPeople ?? NO_PEOPLE,
      assignedTags: assignedTags ?? NO_TAGS,
      onUpdate: (changes: TodoChanges) => bulkAwareUpdate(selectedTodo.id, changes),
      onToggleComplete: () => useTodoStore.getState().toggleComplete(selectedTodo.id),
      onFollowedUp: () => {
        useTodoStore.getState().markFollowedUp([selectedTodo.id, ...getOtherSelectedIds(selectedTodo.id)])
      },
      onDelete: () => {
        const ids = getOtherSelectedIds(selectedTodo.id)
        useUIStore.getState().showBulkConfirmation('delete', [selectedTodo.id, ...ids])
      },
      onDuplicate: async () => {
        const newId = await useTodoStore.getState().duplicate(selectedTodo.id)
        if (newId) { closeEditPopup(); openEditPopup(newId) }
      },
      onAssignPerson: bulkAssign(assignPerson, usePersonStore.getState().bulkAssignPerson),
      onUnassignPerson: bulkAssign(unassignPerson, usePersonStore.getState().bulkUnassignPerson),
      onAssignTag: bulkAssign(assignTag, useTagStore.getState().bulkAssignTag),
      onUnassignTag: bulkAssign(unassignTag, useTagStore.getState().bulkUnassignTag),
    }
  }, [selectedTodo, selectedTodoId, assignedPeople, assignedTags, bulkAwareUpdate, closeEditPopup, openEditPopup, assignPerson, unassignPerson, assignTag, unassignTag])

  const entityCreators = useMemo(() => ({
    onCreatePerson: (name: string) => usePersonStore.getState().getOrCreate(name),
    onCreateTag: (name: string) => useTagStore.getState().add(name),
  }), [])

  return {
    selectedTodo,
    editPopupMode,
    closeEditPopup,
    allPeople: people,
    allTags: tags,
    onCreate,
    editProps,
    entityCreators,
  }
}
