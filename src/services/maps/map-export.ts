import type { MapNode } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useTodoStore } from '../../stores/todo-store'
import { useUndoStore } from '../../stores/undo-store'
import { webAddresses } from '../../utils/maps/web-addresses'
import { mapAsText, type MapTextTask } from '../../utils/maps/map-text'

/**
 * A map's exports, from its tab's menu and the palette: Copy as text (the
 * outline on the clipboard), Save picture and Print (the map drawn light by
 * the Maps page, `MapExportHost`). Each confirms in the undo bar's notice, as
 * the task copy does.
 */

/** What the bar says when the browser refuses the clipboard (the task copy's words). */
const MAP_COPY_REFUSED = 'Couldn’t copy: the browser didn’t allow access to the clipboard.'

/** A task item's task as drawn: its live title and state; one not among the tasks read, its own words while the tasks load. */
export function storeTaskOf(): (node: MapNode) => MapTextTask | null {
  const { todos, loaded } = useTodoStore.getState()
  const byId = new Map(todos.map((t) => [t.id, t]))
  return (node) => {
    if (node.taskId === undefined) return null
    const task = byId.get(node.taskId)
    if (task) return { title: task.title, done: task.isCompleted }
    return loaded ? null : { title: node.text, done: false }
  }
}

/** Map `mapId` as text (`mapAsText`), or null when there is no such map. */
function mapTextOf(mapId: number): string | null {
  const { maps, kinds } = useMapsStore.getState()
  const doc = maps.find((m) => m.id === mapId)
  return doc ? mapAsText(doc, { kinds, taskOf: storeTaskOf() }) : null
}

/**
 * Copy as text: map `mapId` as an indented outline on the clipboard, then
 * `Copied “name” as text` in the bar. An empty map copies nothing (the
 * clipboard keeps what it holds). Whether it was copied.
 */
export async function copyMapAsText(mapId: number): Promise<boolean> {
  const text = mapTextOf(mapId)
  const name = useMapsStore.getState().maps.find((m) => m.id === mapId)?.name ?? ''
  if (!text) return false
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    useUndoStore.getState().notify(MAP_COPY_REFUSED)
    return false
  }
  useUndoStore.getState().notify(`Copied “${name}” as text`)
  return true
}

/** The addresses in a map item's words and details (a task item's: its task's title and notes), for Copy link. */
export function nodeAddresses(node: MapNode): string[] {
  const task = node.taskId === undefined ? undefined : useTodoStore.getState().todos.find((t) => t.id === node.taskId)
  return task ? webAddresses(task.title, task.notes) : webAddresses(node.text, node.notes)
}

/** Copy link: `address` on the clipboard, then `Copied the link` in the bar. Nothing is opened. */
export async function copyAddress(address: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(address)
  } catch {
    useUndoStore.getState().notify(MAP_COPY_REFUSED)
    return
  }
  useUndoStore.getState().notify('Copied the link')
}

/** Save picture / Print for map `mapId`: the map opens (if it isn't), and the Maps page draws it light and saves or prints it. */
export function exportMap(mapId: number, kind: 'picture' | 'print'): void {
  if (useMapsStore.getState().openMapId !== mapId) useMapsStore.getState().openMap(mapId)
  useMapDialogsStore.getState().requestExport(mapId, kind)
}
