import { numberEntryOf, type NumberItem } from '../../../models/glance-widgets'
import { openWidgetLarger } from '../../../services/widget-popup'
import { afterLeavingEditors } from '../../../stores/editor-leave'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { tabOpensLarger, type WidgetFace } from '../../../utils/widget-face'
import { CloseIcon, ExpandIcon, SplitRightIcon } from '../../shared/icons'
import type { MenuEntry } from '../../shared/MenuPopover'
import { OPEN_LARGER_LABEL } from '../../shared/widget-kind-menu-entries'
import { mergedCellMenu, transferEntries } from '../cell-menu'
import { glanceCopyActions, numberSettingEntries } from '../glance/glance-menu'
import type { GlanceSummary } from '../glance/glance-summary'

/** A Number's own ⋯ (its name, and its menu's). */
export const NUMBER_MENU_LABEL = 'Number options'

/** Move out: the Number to a cell of its own, right of its widget's. */
const MOVE_OUT_LABEL = 'Move out'

/** Remove from widget: the Number out of its widget (the widget goes with its last one). */
const REMOVE_NUMBER_LABEL = 'Remove from widget'

/** What a Number's menu acts on and shows. */
export interface NumberMenuParts {
  item: NumberItem
  /** Its widget holds other Numbers: Move out is offered. */
  hasOthers: boolean
  /** The face it shows (Open larger where its large face adds something). */
  face: WidgetFace
  /** Its lines, once it has reported them (Copy). */
  summary: GlanceSummary | undefined
  /** Move to layout › / Copy to layout › (this Number). Absent: none. */
  transfer: Parameters<typeof transferEntries>[0]
}

/**
 * A Number's own menu (C4, as a List board tile's): its settings — Edit
 * number…, Breakdown › —, Copy, Open larger (where its face opens larger),
 * then **Move out** (a widget of two or more), Move / Copy to layout › (this
 * Number, landing as a Numbers widget of one) and **Remove from widget**
 * (the widget goes with its last Number). No cell entries: those are the
 * widget's ⋯.
 */
export function numberMenuEntries({ item, hasOthers, face, summary, transfer }: NumberMenuParts): MenuEntry[] {
  const number = numberEntryOf(item)
  const own: MenuEntry[] = [
    ...numberSettingEntries(number),
    ...glanceCopyActions(summary).map((a): MenuEntry => ({ kind: 'item', label: a.label, icon: a.icon, onSelect: a.onSelect })),
    ...(tabOpensLarger(number, face)
      ? [{ kind: 'item', label: OPEN_LARGER_LABEL, icon: <ExpandIcon />, onSelect: () => { void openWidgetLarger(item.id) } } as const]
      : []),
  ]
  const leave: MenuEntry[] = [
    ...(hasOthers
      ? [{ kind: 'item', label: MOVE_OUT_LABEL, icon: <SplitRightIcon />, onSelect: () => afterLeavingEditors(() => { useWorkspaceStore.getState().moveNumberOut(item.id) }) } as const]
      : []),
    ...transferEntries(transfer, { move: 'Move to layout', copy: 'Copy to layout' }),
  ]
  const remove: MenuEntry[] = [{
    kind: 'item',
    label: REMOVE_NUMBER_LABEL,
    icon: <CloseIcon size={14} strokeWidth={1.6} />,
    onSelect: () => afterLeavingEditors(() => useWorkspaceStore.getState().removeWidget(item.id)),
  }]
  return mergedCellMenu(mergedCellMenu(own, leave), remove)
}
