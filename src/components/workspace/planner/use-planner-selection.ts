import { useCallback, useEffect, type RefObject } from 'react'
import { useWidgetSelection } from '../../../hooks/use-widget-selection'
import { useUIStore } from '../../../stores/ui-store'
import { readScopeRows } from '../../../utils/scoped-selection'

/** The Planner's selected rows, as its rows read them. */
export interface PlannerSelection {
  /** The selected tasks. */
  ids: ReadonlySet<number>
  /** The keyboard cursor's row (`rowKey`); null with none. */
  cursorKey: string | null
  /** A row's click: Ctrl / ⌘ adds or takes off the row, Shift selects up to it, a plain one opens the task. */
  onSelect: (key: string, todoId: number, mods: { shift: boolean; ctrl: boolean }) => void
}

/**
 * Row selection in the Planner `tabId`: a list's (`useWidgetSelection`, the
 * tab its scope, so Space, Delete, the arrows and Esc act on it), but a
 * plain click opens the task and leaves the selection as it is. The rows are
 * those drawn in `hostRef`, in the page's order. A task the Planner no longer
 * shows (`shown`: its open tasks) leaves the selection.
 */
export function usePlannerSelection(tabId: string, hostRef: RefObject<HTMLElement | null>, shown: ReadonlySet<number>): PlannerSelection {
  const { inScope, selectedIds, cursorKey, onSelect: select } = useWidgetSelection(tabId, () => (hostRef.current ? readScopeRows(hostRef.current) : []))
  const onSelect = useCallback<PlannerSelection['onSelect']>((key, todoId, mods) => {
    if (mods.shift || mods.ctrl) select(key, todoId, mods)
    else useUIStore.getState().openEditPopup(todoId)
  }, [select])

  useEffect(() => {
    if (!inScope) return
    const kept = [...selectedIds].filter((id) => shown.has(id))
    if (kept.length === selectedIds.size) return
    const ui = useUIStore.getState()
    const last = kept.at(-1)
    if (last == null) {
      ui.clearSelection()
      return
    }
    ui.setScopedSelection(tabId, {
      ids: new Set(kept),
      anchorKey: ui.selectionAnchorKey ?? '',
      cursorKey: ui.selectionCursorKey ?? '',
      cursorTodoId: last,
    })
  }, [inScope, selectedIds, shown, tabId])

  return { ids: selectedIds, cursorKey, onSelect }
}
