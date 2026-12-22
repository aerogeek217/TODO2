import type { MapNode } from '../../models/maps/map-doc'
import { setMapStatus } from '../../services/maps/map-status'
import { useStatusStore } from '../../stores/status-store'
import { useTodoStore } from '../../stores/todo-store'
import { useUIStore } from '../../stores/ui-store'
import type { MenuEntry } from '../shared/MenuPopover'
import { StatusIcon } from '../shared/StatusIcon'
import { StatusMark } from '../shared/StatusMark'

/** The status `nodes` share, their tasks' for task items; null when they have none, or several. */
function sharedStatus(nodes: readonly MapNode[]): number | null {
  const { todos } = useTodoStore.getState()
  const set = new Set(nodes.map((n) => (n.taskId === undefined ? n.statusId : todos.find((t) => t.id === n.taskId)?.statusId)))
  return set.size === 1 ? ([...set][0] ?? null) : null
}

/** The app's statuses as radio entries, No Status first, the one `nodes` share checked; a pick sets it on each, one step. */
export function statusEntries(nodes: readonly MapNode[]): MenuEntry[] {
  const { statuses } = useStatusStore.getState()
  const current = sharedStatus(nodes)
  const set = (statusId: number | null) => { void setMapStatus(nodes.map((n) => n.id), statusId) }
  return [
    { kind: 'item', label: 'No Status', icon: <StatusIcon icon="circle" />, radio: true, checked: !statuses.some((s) => s.id === current), onSelect: () => set(null) },
    ...statuses.flatMap((s): MenuEntry[] => {
      const { id } = s
      return id === undefined ? [] : [{
        kind: 'item',
        label: s.name,
        icon: <span style={{ display: 'inline-flex', color: s.color }}><StatusMark status={s} filled /></span>,
        radio: true,
        checked: current === id,
        onSelect: () => set(id),
      }]
    }),
    { kind: 'separator' },
    { kind: 'item', label: 'Edit statuses…', onSelect: () => useUIStore.getState().openSettings('entities') },
  ]
}

/** The Status › row of a menu over `nodes`. */
export function statusEntry(nodes: readonly MapNode[]): MenuEntry {
  return { kind: 'item', label: 'Status', children: statusEntries(nodes), childrenWidth: 200 }
}
