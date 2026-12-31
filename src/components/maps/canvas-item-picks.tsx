import type { MapNode } from '../../models/maps/map-doc'
import type { PersistedMapKind } from '../../models/maps/map-kind'
import type { MenuEntry } from '../shared/MenuPopover'
import { CheckCircleIcon, CloseIcon, MoreIcon, MoveIcon, TrashIcon } from '../shared/icons'
import { CalendarIcon } from '../shared/CommandIcons'
import { formatShortcut } from '../../utils/platform'
import { MapKindMark } from './MapKindGlyph'
import { CompareGlyph, GroupGlyph, TypeGlyph } from './MapBarGlyphs'
import { kindEntries } from './map-item-menu'
import { statusEntry } from './map-status'
import type { ActionBarItem } from './MapActionBar'
import type { AlignHow } from '../../utils/maps/canvas-snap'

/**
 * What a selection across boxes, notes, tables and Unsorted offers: its bar
 * (in the tool palette's slot) and its menu (a right-click on a selected row,
 * Shift+F10, the bar's More…, the palette). Type and Status set those of all of
 * them; Dates… the same dates on those that are not tasks (a task item's
 * dates are its task's); Remove takes them all, one step.
 */

/** The selected items' shared type, else null (none, or several). */
function sharedKind(ids: readonly string[], kindOf: (id: string) => number | undefined): number | null {
  const set = new Set(ids.map(kindOf))
  return set.size === 1 ? ([...set][0] ?? null) : null
}

interface PickActions {
  ids: readonly string[]
  nodes: readonly MapNode[]
  kinds: readonly PersistedMapKind[]
  kindOf: (id: string) => number | undefined
  /** The selected items that are not tasks (the ones Dates… sets). */
  dated: readonly string[]
  openType: (button: HTMLButtonElement) => void
  openDates: (button?: HTMLButtonElement) => void
  remove: () => void
  group: () => void
  move: () => void
  /** Several rows of one table under no other row, side by side in a comparison beside it; null when the items are not. */
  compare: (() => void) | null
  /** Make tasks… on those that can be tasks; null when none can. */
  makeTasks: (() => void) | null
  openMenu: (button: HTMLButtonElement, byKey: boolean) => void
  typeOpen: boolean
  menuOpen: boolean
}

export function organizeActions(group: (() => void) | null, move: () => void): ActionBarItem[] {
  return [
    ...(group ? [{ id: 'group', label: 'Group into a box', caption: 'Group', shortcut: formatShortcut('Mod-G'), icon: <GroupGlyph />, onPress: group }] : []),
    { id: 'move', label: 'Move to…', caption: 'Move to…', popup: 'dialog', icon: <MoveIcon />, onPress: move },
  ]
}

export function clearAction(clear: () => void): ActionBarItem {
  return { id: 'clear', label: 'Clear selection', divided: true, shortcut: 'Esc', icon: <CloseIcon />, onPress: clear }
}

/** Make tasks… for several selected (none when `open` is null: nothing among them can be a task). */
export function makeTasksEntries(open: (() => void) | null): MenuEntry[] {
  return open ? [{ kind: 'item', label: 'Make tasks…', icon: <CheckCircleIcon />, onSelect: open }] : []
}

/** Make tasks…, Dates and Remove stay in the menu. */
export function pickBarItems(a: PickActions): ActionBarItem[] {
  const kindId = sharedKind(a.ids, a.kindOf)
  const kind = a.kinds.find((k) => k.id === kindId)
  return [
    ...organizeActions(a.group, a.move),
    {
      id: 'type',
      label: 'Type',
      popup: 'menu',
      expanded: a.typeOpen,
      icon: kind ? <span style={{ color: kind.color, display: 'inline-flex' }}><MapKindMark kind={kind} /></span> : <TypeGlyph />,
      onPress: (b) => a.openType(b),
    },
    {
      id: 'more',
      label: 'More…',
      shortcut: formatShortcut('Shift-F10'),
      popup: 'menu',
      expanded: a.menuOpen,
      icon: <MoreIcon />,
      divided: true,
      onPress: (b, byKey) => a.openMenu(b, byKey),
    },
  ]
}

/** The selection menu includes Make tasks…, organizing actions, Dates… and Remove. */
export function pickMenuEntries(a: PickActions): MenuEntry[] {
  return [
    ...makeTasksEntries(a.makeTasks),
    { kind: 'item', label: 'Type', children: kindEntries(a.ids, sharedKind(a.ids, a.kindOf), a.kinds), childrenWidth: 200 },
    statusEntry(a.nodes),
    ...(a.dated.length > 0 ? [{ kind: 'item', label: 'Dates…', icon: <CalendarIcon />, onSelect: () => a.openDates() } satisfies MenuEntry] : []),
    { kind: 'item', label: 'Group into a box', kbd: formatShortcut('Mod-G'), icon: <GroupGlyph />, onSelect: a.group },
    { kind: 'item', label: 'Move to…', onSelect: a.move },
    ...(a.compare ? [{ kind: 'item', label: 'Compare rows', icon: <CompareGlyph />, onSelect: a.compare } satisfies MenuEntry] : []),
    { kind: 'separator' },
    { kind: 'item', label: 'Remove', icon: <TrashIcon />, danger: true, kbd: 'Del', onSelect: a.remove },
  ]
}

/**
 * The selection's Align › (two or more things) and Distribute › (three or
 * more) entries: one step each, the push following.
 */
export function alignEntries(count: number, align: (how: AlignHow) => void, distribute: (axis: 'x' | 'y') => void): MenuEntry[] {
  if (count < 2) return []
  const row = (label: string, how: AlignHow): MenuEntry => ({ kind: 'item', label, onSelect: () => align(how) })
  return [
    {
      kind: 'item',
      label: 'Align',
      childrenWidth: 160,
      children: [row('Left', 'left'), row('Center', 'center'), row('Right', 'right'), { kind: 'separator' }, row('Top', 'top'), row('Middle', 'middle'), row('Bottom', 'bottom')],
    },
    ...(count >= 3
      ? [{
        kind: 'item',
        label: 'Distribute',
        childrenWidth: 160,
        children: [
          { kind: 'item', label: 'Horizontally', onSelect: () => distribute('x') },
          { kind: 'item', label: 'Vertically', onSelect: () => distribute('y') },
        ],
      } satisfies MenuEntry]
      : []),
  ]
}
