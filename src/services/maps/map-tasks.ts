import { useMapsStore } from '../../stores/maps/maps-store'
import { useUndoStore } from '../../stores/undo-store'
import { usePersonStore } from '../../stores/person-store'
import { useStatusStore } from '../../stores/status-store'
import { useTagStore } from '../../stores/tag-store'
import { useSettingsStore } from '../../stores/settings-store'
import { createTaskFromDraft } from '../create-task'
import { createTasksFromDrafts } from '../note-tasks'
import { draftFromResolved, draftFromText, type TaskDraft } from '../task-draft'
import { taskableItems } from '../../utils/maps/item-selection'
import { initialCarriedDates, mergeCarriedTaskDates, ownDates, type CarriedTaskDates } from '../../utils/maps/map-dates'

/** What Quick Add's text resolves to (`QuickAddDraft.resolved`). */
type ResolvedInput = Parameters<typeof draftFromResolved>[0]

/**
 * Make a task: one item of the open map becomes a task, as a note's line
 * does (`NotesConvert`) — Quick Add's text, on the item's words, makes the
 * task (`createTaskFromDraft`), with the item's notes as its notes, and the
 * item is then that task. Both are one undo step (`runGroup`): its undo lets
 * the item go and deletes the task, never one without the other. Maps has
 * no filter bar, so the task takes no defaults from the screen filter: what
 * is typed, and Settings' default status.
 */

/** An item's words as a step names it: quoted, cut short. */
function quoted(text: string): string {
  const t = text.trim()
  if (t === '') return 'an item'
  return `“${t.length > 40 ? `${t.slice(0, 40)}…` : t}”`
}

/** Makes item `nodeId` of the open map a task from Quick Add's text and optional carried map dates; the task's id, or null when nothing was made. */
export async function makeTaskFromItem(
  nodeId: string,
  submitted: { title: string; resolved: ResolvedInput },
  carried?: CarriedTaskDates | null,
): Promise<number | null> {
  const { maps, openMapId } = useMapsStore.getState()
  const node = maps.find((m) => m.id === openMapId)?.nodes.find((n) => n.id === nodeId)
  if (!node || node.taskId !== undefined) return null
  const description = `Made ${quoted(node.text)} a task`
  const undo = useUndoStore.getState()
  return undo.runGroup(description, async (token) => {
    const { statuses } = useStatusStore.getState()
    const baseDraft = draftFromResolved(submitted.resolved, submitted.title, {
      people: usePersonStore.getState().people,
      statuses,
      tags: useTagStore.getState().tags,
      // The item's own status goes with it, unless Quick Add's text names another.
      defaultStatusId: statuses.some((s) => s.id === node.statusId) ? node.statusId : useSettingsStore.getState().defaultStatusId,
      today: new Date(),
    })
    const mergedDates = mergeCarriedTaskDates(submitted.resolved, carried)
    const draft = { ...baseDraft, ...mergedDates }
    const id = await createTaskFromDraft(node.notes ? { ...draft, notes: node.notes } : draft)
    if (id === null) return null
    // The map changed under Quick Add (the item gone, a replace's hold): the task goes again, nothing half made stays.
    if (!useMapsStore.getState().setNodeTask(nodeId, id, description, { takeNotes: true })) {
      await useUndoStore.getState().abortGroup(token, description)
      return null
    }
    return id
  })
}

/** An item of the open map and the task it would become. */
export interface ItemDraft {
  nodeId: string
  draft: TaskDraft
}

/**
 * Those of the open map's items `ids` that can be made tasks
 * (`taskableItems`), in reading order, each with the task it would become:
 * its words read as Quick Add reads them (`@ # ! /`), its details as the
 * notes, its start and end as the planned day and the due date (a `/plan` or
 * `/due` in the words wins), its own status, else Settings' default. What
 * Make tasks… lists; nothing is stored.
 */
export function draftsFromItems(ids: readonly string[]): ItemDraft[] {
  const { maps, openMapId } = useMapsStore.getState()
  const map = maps.find((m) => m.id === openMapId)
  if (!map) return []
  const { statuses } = useStatusStore.getState()
  const context = {
    people: usePersonStore.getState().people,
    statuses,
    tags: useTagStore.getState().tags,
    today: new Date(),
  }
  return taskableItems(map, ids).map((node) => {
    const draft = draftFromText(node.text.replace(/\s*[\r\n]+\s*/g, ' '), {
      ...context,
      defaultStatusId: statuses.some((s) => s.id === node.statusId) ? node.statusId : useSettingsStore.getState().defaultStatusId,
    })
    return {
      nodeId: node.id,
      draft: {
        ...draft,
        ...mergeCarriedTaskDates(draft, initialCarriedDates(ownDates(node))),
        ...(node.notes ? { notes: node.notes } : {}),
      },
    }
  })
}

/**
 * Makes each item of the open map its task, as the preview left them: the
 * tasks are created together (`createTasksFromDrafts`), then every item is
 * its own. One undo step takes it all back. False when nothing was made — it
 * says so.
 */
export async function makeTasksFromItems(items: readonly ItemDraft[]): Promise<boolean> {
  const [first] = items
  if (!first) return false
  const description = items.length === 1 ? `Made ${quoted(first.draft.title)} a task` : `Turned ${items.length} items into tasks`
  const undo = useUndoStore.getState()
  try {
    return await undo.runGroup(description, async (token) => {
      const created = await createTasksFromDrafts(items.map((i) => i.draft), { description })
      const pairs = items.flatMap((item, i) => {
        const task = created[i]
        return task ? [{ id: item.nodeId, taskId: task.id }] : []
      })
      if (useMapsStore.getState().setNodesTasks(pairs, description)) return true
      // The map changed under the preview (an item gone, a replace's hold): the tasks go again, nothing half made stays.
      await useUndoStore.getState().abortGroup(token, description)
      useUndoStore.getState().notify('The map changed in the meantime, so no tasks were created. Please try again.')
      return false
    })
  } catch (e) {
    console.error('Making tasks from map items failed:', e)
    useUndoStore.getState().notify('Couldn’t create the tasks. Nothing was changed.')
    return false
  }
}
