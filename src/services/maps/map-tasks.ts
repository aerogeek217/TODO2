import { useMapsStore } from '../../stores/maps/maps-store'
import { useUndoStore } from '../../stores/undo-store'
import { usePersonStore } from '../../stores/person-store'
import { useStatusStore } from '../../stores/status-store'
import { useTagStore } from '../../stores/tag-store'
import { useSettingsStore } from '../../stores/settings-store'
import { createTaskFromDraft } from '../create-task'
import { draftFromResolved } from '../task-draft'
import { mergeCarriedTaskDates, type CarriedTaskDates } from '../../utils/maps/map-dates'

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
