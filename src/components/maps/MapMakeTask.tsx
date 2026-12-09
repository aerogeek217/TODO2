import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { makeTaskFromItem } from '../../services/maps/map-tasks'
import { QuickAddBar } from '../task/QuickAddBar'
import { openTask } from './map-task'

/**
 * Make a task: Quick Add open on an item's words, as on a note's line
 * (`NotesConvert`) — people, dates and tags can be typed; Enter makes the
 * task and the item is then that task (`makeTaskFromItem`). Details (Tab)
 * makes it too and opens it in the task details popup. Closed, the focus
 * goes back to the item.
 */
export function MapMakeTask() {
  const request = useMapDialogsStore((s) => s.makeTask)
  const node = useMapsStore((s) => (request && s.openMapId === request.mapId
    ? s.maps.find((m) => m.id === request.mapId)?.nodes.find((n) => n.id === request.nodeId)
    : undefined))
  if (!request || !node) return null
  const { mapId, nodeId } = request
  const close = () => {
    useMapDialogsStore.getState().closeMakeTask()
    useMapDialogsStore.getState().revealNode(mapId, nodeId, false)
  }
  return (
    <QuickAddBar
      open
      initialDraft={{ rawTitle: node.text }}
      onClose={close}
      onSubmit={async (submitted) => (await makeTaskFromItem(nodeId, submitted)) !== null}
      onOpenFullEditor={(submitted) => {
        void makeTaskFromItem(nodeId, submitted).then((id) => {
          if (id === null) return
          useMapDialogsStore.getState().closeMakeTask()
          openTask(id)
        })
      }}
    />
  )
}
