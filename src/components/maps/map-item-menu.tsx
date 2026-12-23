import { isMapObjectRole, type MapDoc, type MapNode } from '../../models/maps/map-doc'
import type { PersistedMapKind } from '../../models/maps/map-kind'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useUIStore } from '../../stores/ui-store'
import { copyAddress, nodeAddresses } from '../../services/maps/map-export'
import { formatShortcut } from '../../utils/platform'
import { isOpenMatter, setResolved } from '../../utils/maps/review'
import { HUE_NAMES } from '../../models/workspace-layout'
import { HUE_LABEL, HUE_PRESET_HEX, presetHueOf } from '../../utils/layout-hue'
import type { MenuEntry } from '../shared/MenuPopover'
import { CheckCircleIcon, CopyIcon, LinkIcon, NotesIcon, OpenIcon, TrashIcon } from '../shared/icons'
import { CalendarIcon } from '../shared/CommandIcons'
import type { BoxForm } from '../../utils/maps/box-form'
import { ToolIcon } from './CanvasTools'
import { CompareGlyph } from './MapBarGlyphs'
import { statusEntry } from './map-status'
import { ArrowGlyph, MapKindMark } from './MapKindGlyph'
import styles from './MapItemMenu.module.css'

/**
 * An item's menu and its kind picker, one for both drawings: right-click or
 * Shift+F10 on a line of the outline, an item, a part's title or a note on
 * the canvas.
 */

/** The kinds as radio entries (None first); a pick sets the kind of each of `ids`. */
export function kindEntries(ids: readonly string[], checkedKind: number | undefined | null, kinds: readonly PersistedMapKind[]): MenuEntry[] {
  const set = (kindId: number | null) => {
    const store = useMapsStore.getState()
    if (ids.length === 1) {
      const [only] = ids
      if (only !== undefined) store.setNodeKind(only, kindId)
      return
    }
    const name = kindId === null ? 'none' : (kinds.find((k) => k.id === kindId)?.name ?? 'a type')
    store.edit(`Changed the type of ${ids.length} items to ${name}`, (doc) => ({
      ...doc,
      nodes: doc.nodes.map((n) => {
        if (!ids.includes(n.id)) return n
        const { kindId: _old, ...rest } = n
        void _old
        return kindId === null ? rest : { ...rest, kindId }
      }),
    }))
  }
  return [
    {
      kind: 'item',
      label: 'None',
      icon: <span className={styles.menuDot} aria-hidden="true" />,
      radio: true,
      checked: checkedKind === null || checkedKind === undefined || !kinds.some((k) => k.id === checkedKind),
      onSelect: () => set(null),
    },
    ...kinds.map((k): MenuEntry => ({
      kind: 'item',
      label: k.name,
      icon: <span className={styles.menuGlyph} style={{ color: k.color }}><MapKindMark kind={k} /></span>,
      radio: true,
      checked: checkedKind === k.id,
      onSelect: () => set(k.id),
    })),
    { kind: 'separator' },
    { kind: 'item', label: EDIT_TYPES, onSelect: openTypesSettings },
  ]
}

/** The row at the foot of every Type list: Settings › Maps, where types are made. */
const EDIT_TYPES = 'Edit types…'

/** Opens Settings on its Maps section (the types). */
function openTypesSettings(): void {
  useUIStore.getState().openSettings('maps')
}

/**
 * A part's or a note's own color as radio entries: Same as type (none of its
 * own) first, then the app's preset hues, and (`onCustom`) **Custom color…**,
 * which opens the app's color picker — checked, with its swatch, while the
 * color is none of the presets. A pick colors each of `ids`, one step.
 */
export function colorEntries(ids: readonly string[], checkedColor: string | undefined | null, onCustom?: (ids: readonly string[]) => void): MenuEntry[] {
  const set = (color: string | null) => { useMapsStore.getState().setNodesColor(ids, color) }
  const preset = presetHueOf(checkedColor)
  const custom = checkedColor !== null && checkedColor !== undefined && checkedColor !== '' && preset === null ? checkedColor : null
  const customEntry: MenuEntry[] = onCustom
    ? [{ kind: 'separator' }, {
      kind: 'item',
      label: 'Custom color…',
      icon: custom
        ? <span className={styles.menuSwatch} style={{ background: custom }} aria-hidden="true" />
        : <span className={styles.menuWheel} aria-hidden="true" />,
      radio: true,
      checked: custom !== null,
      onSelect: () => onCustom(ids),
    }]
    : []
  return [
    {
      kind: 'item',
      label: 'Same as type',
      icon: <span className={styles.menuDot} aria-hidden="true" />,
      radio: true,
      checked: checkedColor === null || checkedColor === undefined,
      onSelect: () => set(null),
    },
    ...HUE_NAMES.map((h): MenuEntry => ({
      kind: 'item',
      label: HUE_LABEL[h],
      icon: <span className={styles.menuSwatch} style={{ background: HUE_PRESET_HEX[h] }} aria-hidden="true" />,
      radio: true,
      checked: preset === h,
      onSelect: () => set(HUE_PRESET_HEX[h]),
    })),
    ...customEntry,
  ]
}

/**
 * What a box or a note on the canvas is shown as (`utils/maps/box-form`), as radio entries in the New menu's words and
 * order, `current` checked; then what goes with the look (`extra`). `forms`: those offered; one in `off` says why it can't be.
 */
export function formEntries(forms: readonly BoxForm[], current: BoxForm, pick: (form: BoxForm) => void, off: Partial<Record<BoxForm, string>> = {}, extra: readonly MenuEntry[] = []): MenuEntry[] {
  return [
    ...forms.map((form): MenuEntry => ({
      kind: 'item',
      label: FORM_LABEL[form],
      icon: form === 'comparison' ? <CompareGlyph /> : <ToolIcon tool={form === 'box' ? 'part' : form} />,
      radio: true,
      checked: form === current,
      onSelect: () => { if (form !== current) pick(form) },
      ...(off[form] !== undefined ? { disabled: true, note: off[form] } : {}),
    })),
    ...(extra.length > 0 ? [{ kind: 'separator' } satisfies MenuEntry, ...extra] : []),
  ]
}

const FORM_LABEL: Readonly<Record<BoxForm, string>> = { box: 'Box', note: 'Note', table: 'Table', comparison: 'Comparison' }

/** Number the items: a check on a box, or on anything that holds something. */
export function numberEntry(node: MapNode): MenuEntry {
  return { kind: 'item', label: 'Number the items', checkbox: true, checked: node.steps === true, onSelect: () => { useMapsStore.getState().setNodeSteps(node.id, !node.steps) } }
}

/** Whether node `node` takes a color of its own: a part, or a loose note (an item in a stack shows its type's in its glyph). */
function takesColor(node: MapNode): boolean {
  return node.role === 'part' || (node.parentId === null && node.at !== undefined)
}

/** What an item's menu offers for lines, under Connect ›: Connect to… and Arrow to… (`start`), and, on the canvas, its lines (`lines`). */
interface ItemMenuLinks {
  start: (arrow: boolean) => void
  lines?: readonly MenuEntry[]
}

/** What an item's menu offers for tasks. */
interface ItemMenuTasks {
  /** The item is a task (drawn as one): no Make a task, and it stays an item. */
  isTask: boolean
  /** Whether its notes (a task item's: the task's) hold anything. */
  hasNotes: boolean
  /** Make a task (a plain item): Quick Add on its words. */
  makeTask: () => void
  /** Add tasks… (a part): the panel that brings tasks into it. */
  addTasks: () => void
  /** Open (a task item): the task details, as a double-click on it opens them. */
  openTask?: () => void
}

/**
 * One node's menu: Make a task (a plain item), Open (a task item) or Add tasks… (a part), Type, Status,
 * Details, Dates…, Connect › (Connect to…, Arrow to…, its lines), Resolved, Remove. On the canvas a box or a note has
 * Show as › (`showAs`: its rows, Number the items among them); elsewhere Number the items and Make it a box / a note are rows
 * of the menu. Remove takes the item off the map; a task stays in
 * Tasks.
 */
export function itemMenuEntries(node: MapNode, map: Pick<MapDoc, 'nodes'>, kinds: readonly PersistedMapKind[], openNotes: (id: string) => void, links?: ItemMenuLinks, tasks?: ItemMenuTasks, openDates?: (id: string) => void, showAs?: readonly MenuEntry[], openColor?: (ids: readonly string[]) => void): MenuEntry[] {
  const store = useMapsStore.getState()
  const hasChildren = map.nodes.some((n) => n.parentId === node.id)
  const placed = node.parentId === null && node.at !== undefined
  const isTask = tasks?.isTask === true
  const taskEntries: MenuEntry[] = !tasks
    ? []
    : node.role === 'part'
      ? [{ kind: 'item', label: 'Add tasks…', icon: <CheckCircleIcon />, onSelect: tasks.addTasks }]
      : isTask
        ? (tasks.openTask ? [{ kind: 'item', label: 'Open', icon: <OpenIcon />, kbd: 'F2', onSelect: tasks.openTask }] : [])
        : [{ kind: 'item', label: 'Make a task', icon: <CheckCircleIcon />, onSelect: tasks.makeTask }]
  // A line joins items, notes and parts; never an object.
  const linkEntries: MenuEntry[] = links && !isMapObjectRole(node.role)
    ? [{
      kind: 'item',
      label: 'Connect',
      icon: <LinkIcon size={14} />,
      childrenWidth: 240,
      children: [
        { kind: 'item', label: 'Connect to…', icon: <LinkIcon size={14} />, onSelect: () => links.start(false) },
        { kind: 'item', label: 'Arrow to…', icon: <ArrowGlyph />, onSelect: () => links.start(true) },
        ...(links.lines?.length ? [{ kind: 'separator' } satisfies MenuEntry, ...links.lines] : []),
      ],
    }]
    : []
  const addresses = nodeAddresses(node)
  const only = addresses.at(0)
  const copyEntries: MenuEntry[] = only === undefined
    ? []
    : addresses.length === 1
      ? [{ kind: 'item', label: 'Copy link', icon: <CopyIcon />, onSelect: () => { void copyAddress(only) } }]
      : [{
        kind: 'item',
        label: 'Copy link',
        icon: <CopyIcon />,
        childrenWidth: 320,
        children: addresses.map((a) => ({ kind: 'item', label: a, onSelect: () => { void copyAddress(a) } }) satisfies MenuEntry),
      }]
  return [
    ...taskEntries,
    { kind: 'item', label: 'Type', children: kindEntries([node.id], node.kindId, kinds), childrenWidth: 200 },
    statusEntry([node]),
    ...(takesColor(node) ? [{ kind: 'item', label: 'Color', children: colorEntries([node.id], node.color, openColor), childrenWidth: 200 } satisfies MenuEntry] : []),
    ...(showAs ? [{ kind: 'item', label: 'Show as', children: showAs, childrenWidth: 220 } satisfies MenuEntry] : []),
    { kind: 'item', label: (tasks?.hasNotes ?? Boolean(node.notes)) ? 'Details…' : 'Add details…', icon: <NotesIcon size={14} />, kbd: formatShortcut('Shift-Enter'), onSelect: () => openNotes(node.id) },
    ...copyEntries,
    // A task item's dates are its task's, set in the task details.
    ...(openDates && !isTask
      ? [{ kind: 'item', label: 'Dates…', icon: <span className={styles.menuIcon}><CalendarIcon /></span>, onSelect: () => openDates(node.id) } satisfies MenuEntry]
      : []),
    ...linkEntries,
    ...(!showAs && (hasChildren || node.role === 'part') ? [numberEntry(node)] : []),
    // Resolved, on what Unresolved lists (and what is resolved already): a check after its words, and out of the list.
    ...(!isTask && (node.resolved === true || isOpenMatter(node, kinds))
      ? [{ kind: 'item', label: 'Resolved', checkbox: true, checked: node.resolved === true, onSelect: () => { store.edit(node.resolved ? 'Reopened item' : 'Resolved item', (d) => setResolved(d, node.id, !node.resolved)) } } satisfies MenuEntry]
      : []),
    ...(placed && !isTask && !showAs
      ? [{ kind: 'item', label: node.role === 'part' ? 'Make it a note' : 'Make it a box', onSelect: () => { store.setNodeRole(node.id, node.role === 'part' ? 'item' : 'part') } } satisfies MenuEntry]
      : []),
    { kind: 'separator' },
    { kind: 'item', label: 'Remove', icon: <TrashIcon />, danger: true, kbd: formatShortcut('Mod-Shift-Backspace'), onSelect: () => { store.removeNode(node.id) } },
  ]
}

/** The most entries a box's, a note's or an item's menu shows, More and Remove among them. */
const MENU_ROWS = 10

/** What goes under More first: what fewest items have, then what a key, a bar or a drag does too. */
const MORE_FIRST: readonly string[] = [
  'Copy link', 'Duplicate structure', 'Picture', 'Outdent', 'Indent', 'Number the items', 'Make it a box', 'Make it a note',
  'Dates…', 'Duplicate', 'Focus on box', 'Add tasks…', 'Resolved', 'New view', 'Move to lane', 'Color',
]

/**
 * `entries` cut to `MENU_ROWS`: past that, the ones least often wanted (`MORE_FIRST`, then the last ones) stand under
 * **More**, in the menu's order, before Remove. A menu short enough is left as it is. The palette lists them all.
 */
export function shortMenu(entries: readonly MenuEntry[]): MenuEntry[] {
  const rows = entries.filter((e) => e.kind === 'item')
  if (rows.length <= MENU_ROWS) return [...entries]
  const rank = (e: MenuEntry & { kind: 'item' }) => { const at = MORE_FIRST.indexOf(e.label); return at < 0 ? MORE_FIRST.length : at }
  const last = rows.at(-1)
  const under = new Set<MenuEntry>([...rows].reverse().filter((e) => e !== last)
    .sort((a, b) => rank(a) - rank(b)).slice(0, rows.length - MENU_ROWS + 1))
  const kept = entries.filter((e) => !under.has(e))
  // No separator first or beside another one, now that what stood between them is gone.
  const tidy = kept.filter((e, i) => e.kind !== 'separator' || (i > 0 && kept[i - 1]?.kind !== 'separator'))
  const more: MenuEntry = { kind: 'item', label: 'More', childrenWidth: 220, children: rows.filter((e) => under.has(e)) }
  return [...tidy.slice(0, -2), more, ...tidy.slice(-2)]
}
