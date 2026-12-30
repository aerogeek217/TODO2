import { useMapsStore } from '../../stores/maps/maps-store'
import { useTodoStore } from '../../stores/todo-store'
import { useUndoStore } from '../../stores/undo-store'

/**
 * Sets the status of nodes `ids` of the open map (null: none), one undo
 * step: a plain item's, box's or note's on the map, a task item's on its
 * task, as the task row's Status sets it. What a status list on Maps and a
 * board with status lanes write.
 */
export async function setMapStatus(ids: readonly string[], statusId: number | null): Promise<void> {
  const { maps, openMapId, setNodesStatus } = useMapsStore.getState()
  const nodes = maps.find((m) => m.id === openMapId)?.nodes.filter((n) => ids.includes(n.id)) ?? []
  const { todos, update, bulkSetStatus } = useTodoStore.getState()
  const live = new Set(todos.map((t) => t.id))
  const tasks = nodes.flatMap((n) => (n.taskId !== undefined && live.has(n.taskId) ? [n.taskId] : []))
  const plain = nodes.filter((n) => n.taskId === undefined).map((n) => n.id)
  const setTasks = async () => {
    const [only] = tasks
    if (tasks.length === 1 && only !== undefined) await update(only, { statusId: statusId ?? undefined })
    else await bulkSetStatus(tasks, statusId ?? undefined)
  }
  if (tasks.length === 0) setNodesStatus(plain, statusId)
  else if (plain.length === 0) await setTasks()
  else {
    await useUndoStore.getState().runGroup(`Changed the status of ${nodes.length} items`, async () => {
      setNodesStatus(plain, statusId)
      await setTasks()
    })
  }
}
