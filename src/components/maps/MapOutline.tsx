import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from 'react'
import { MAP_TEXT_MAX, type MapDoc, type MapNode, type PersistedMapDoc } from '../../models/maps/map-doc'
import type { PersistedMapKind } from '../../models/maps/map-kind'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore, type MapCurrentItem, type MapPaletteEntry } from '../../stores/maps/map-dialogs-store'
import { useMapPalette } from '../../hooks/maps/use-map-palette'
import { useStartUnsortedOnKey } from '../../hooks/maps/use-start-unsorted'
import { useQuickCapture } from '../../hooks/maps/use-quick-capture'
import { useMapMatch } from './map-matches'
import { keepsBrowserMenu } from '../../hooks/maps/map-key-target'
import { addNode, setNodeText } from '../../utils/maps/map-edits'
import { outlineRows, outlineTop, placeAfter, type OutlineRow, type OutlineSection } from '../../utils/maps/outline'
import {
  addTopNode,
  backspaceAtStart,
  enterAt,
  indentNode,
  moveAmongSiblings,
  outdentNode,
  pasteBranches,
  type OutlineEdit,
} from '../../utils/maps/outline-edits'
import { oneLine, parseOutlinePaste, type OutlineBranch } from '../../utils/maps/outline-paste'
import { MenuPopover, type MenuEntry } from '../shared/MenuPopover'
import { ChevronDownIcon, ChevronRightIcon, LinkIcon, NotesIcon } from '../shared/icons'
import { useUndoStore } from '../../stores/undo-store'
import { linkRefs, parentsOf, type LinkRef } from '../../utils/maps/map-links'
import { ArrowGlyph, MapKindMark } from './MapKindGlyph'
import { linkMenuEntries } from './map-link-menu'
import { MapLinkPicker } from './MapLinkPicker'
import { MoveRowsDialog } from './MapOrganizeDialogs'
import { MapLinkLabelPopover } from './MapLinkLabelPopover'
import { MapLinkColorPopover } from './MapLinkColorPopover'
import { MapNotesPopover } from './MapNotesPopover'
import { TaskNotePopover } from '../task/TaskNotePopover'
import { MapDatesPopover } from './MapDatesPopover'
import { MapKindPicker } from './MapKindPicker'
import { itemMenuEntries, kindEntries, shortMenu } from './map-item-menu'
import { MapStatusMark } from './MapStatusMark'
import { statusEntries } from './map-status'
import { menuToPalette } from './map-palette'
import { useTaskIndex } from '../../hooks/maps/use-map-tasks'
import { mapTaskOf, onTaskControl, openTask, taskItemKey, taskLineProps, taskWordsClass, useMarkUntilInput, useTaskTitleDraft, type MapTask } from './map-task'
import { MapTaskSquare } from './MapTaskSquare'
import { MapDateMark } from './MapDateMark'
import { MapResolvedMark } from './MapResolvedMark'
import { MapNodeColorPopover } from './MapNodeColorPopover'
import { ownDates, taskDates, type MapDates } from '../../utils/maps/map-dates'
import styles from './MapOutline.module.css'

/** Where the caret goes after an edit: a row, and a place in its words. `ifLost`: only when the focus is nowhere. */
interface FocusRequest {
  id: string
  caret: number | 'end'
  ifLost?: boolean
}

/** A section's blank line — the placed section's while it holds nothing, Unsorted's always, last: typing into it makes a node. */
const GHOST: Record<OutlineSection, string> = { placed: '\u0000ghost-placed', unsorted: '\u0000ghost-unsorted' }

/** A line the arrows move between: a node's row or a section's blank line. */
type Line = { kind: 'row'; row: OutlineRow } | { kind: 'ghost'; section: OutlineSection }

const lineId = (l: Line) => (l.kind === 'row' ? l.row.node.id : GHOST[l.section])

/** An item's words as a step names it: quoted, cut short. */
function quoted(text: string): string {
  const t = text.trim()
  if (t === '') return 'an item'
  return `“${t.length > 40 ? `${t.slice(0, 40)}…` : t}”`
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

function countBranches(branches: readonly OutlineBranch[]): number {
  return branches.reduce((sum, b) => sum + 1 + countBranches(b.children), 0)
}

/** Focuses a line's field with the caret at `caret` (its end for `end`). */
function focusField(field: HTMLTextAreaElement, caret: number | 'end'): void {
  field.focus()
  const at = caret === 'end' ? field.value.length : Math.min(caret, field.value.length)
  field.setSelectionRange(at, at)
}

const quoteAttr = (v: string) => v.replace(/["\\]/g, '\\$&')

/** The reference to line `linkId` on item `at`'s line. */
function refElement(root: HTMLElement | null, linkId: string, at: string): HTMLElement | null {
  return root?.querySelector<HTMLElement>(`[data-outline-ref="${quoteAttr(linkId)}"][data-ref-at="${quoteAttr(at)}"]`) ?? null
}

/** A keydown with Ctrl (⌘ on a Mac) and nothing but `shift` as given. */
const mod = (e: ReactKeyboardEvent, shift = false) => (e.ctrlKey || e.metaKey) && !e.altKey && e.shiftKey === shift
const plain = (e: ReactKeyboardEvent) => !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey

/**
 * A map drawn as an outline (board 3): a folding, indented list edited like
 * a document. The placed parts and loose items come first, in the order
 * they sit on the canvas, then Unsorted. Every line is a text field:
 *
 * - Enter adds a line below (splitting the words at the caret; at a line's
 *   start, a line above), Tab moves a line in under the one above, Shift+Tab
 *   out; ↑ ↓ move between lines; Backspace at a line's start removes a blank
 *   line or joins it to the line above.
 * - Alt+Shift+↑ ↓ move a line among its siblings; Ctrl+↑ ↓ fold and unfold;
 *   Shift+Enter opens the notes; Ctrl+Shift+Backspace removes the branch;
 *   right-click or Shift+F10 opens the line's menu (kind, notes, steps,
 *   Remove).
 * - Pasting indented text or a bullet list adds it as a branch.
 *
 * Typing is one undo step per line; the rest of the typing keys are a step
 * each with no undo bar, and the menu's changes, Remove and a paste show
 * the undo bar. A key pressed with nothing focused starts an item in
 * Unsorted.
 */
export function MapOutline({ map, rootRef, onMenuFallback }: {
  map: PersistedMapDoc
  rootRef: RefObject<HTMLElement | null>
  /** Given what a right-click on the page that no line took opens (the nearest line's menu); null when the outline goes. */
  onMenuFallback?: (open: ((x: number, y: number) => void) | null) => void
}) {
  const kinds = useMapsStore((s) => s.kinds)
  const rows = useMemo(() => outlineRows(map), [map])
  const lines = useMemo<Line[]>(() => [
    ...(rows.placed.length > 0 ? rows.placed.map((row): Line => ({ kind: 'row', row })) : [{ kind: 'ghost', section: 'placed' } as const]),
    // Unsorted always ends with its blank New item line: click it and type to add one.
    ...rows.unsorted.map((row): Line => ({ kind: 'row', row })),
    { kind: 'ghost', section: 'unsorted' } as const,
  ], [rows])
  const fields = useRef(new Map<string, HTMLTextAreaElement>())
  const rowEls = useRef(new Map<string, HTMLDivElement>())
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null)
  const handled = useRef<FocusRequest | null>(null)
  /** The line last focused, and where it was: where the focus goes back to when it disappears. */
  const lastFocus = useRef<{ id: string; index: number } | null>(null)
  const [moveId, setMoveId] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [kindFor, setKindFor] = useState<{ id: string; anchor: HTMLElement; status?: true } | null>(null)
  const [notesFor, setNotesFor] = useState<{ id: string; anchor: HTMLElement; ref: { current: HTMLElement | null } } | null>(null)
  const [datesFor, setDatesFor] = useState<{ id: string; anchor: HTMLElement } | null>(null)
  const [lineMenu, setLineMenu] = useState<{ id: string; anchor: HTMLElement; x: number; y: number } | null>(null)
  const [pickerFor, setPickerFor] = useState<{ from: string; arrow: boolean; anchor: HTMLElement } | null>(null)
  /** A line's label being typed, at its reference on line `at` (found as drawn: a line just made has one). */
  const [labelFor, setLabelFor] = useState<{ id: string; at: string; find: () => HTMLElement | null } | null>(null)
  /** A line's color being picked, at its reference on line `at`. */
  const [colorFor, setColorFor] = useState<{ id: string; at: string; find: () => HTMLElement | null } | null>(null)
  /** A part's or a loose note's color being picked (Color › Custom color…), at its line. */
  const [nodeColorFor, setNodeColorFor] = useState<string | null>(null)
  const outlineRef = useRef<HTMLDivElement>(null)
  // A right-click past the lines (beside them, on a blank line, on Unsorted's heading): the nearest line's menu.
  useLayoutEffect(() => {
    if (!onMenuFallback) return
    onMenuFallback((x, y) => {
      let best: { id: string; d: number } | null = null
      for (const [id, el] of rowEls.current) {
        const r = el.getBoundingClientRect()
        const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0
        if (!best || d < best.d) best = { id, d }
      }
      if (best) setMenu({ id: best.id, x, y })
    })
    return () => onMenuFallback(null)
  }, [onMenuFallback])
  const refsOf = useMemo(() => {
    const out = new Map<string, LinkRef[]>()
    for (const n of map.nodes) {
      const refs = linkRefs(map, n.id)
      if (refs.length > 0) out.set(n.id, refs)
    }
    return out
  }, [map])

  const store = useMapsStore.getState
  const nodeOf = (id: string): MapNode | undefined => map.nodes.find((n) => n.id === id)
  const { tasks, loaded: tasksLoaded } = useTaskIndex()
  const taskOf = (node: MapNode | undefined): MapTask | null => (node ? mapTaskOf(node, tasks, tasksLoaded) : null)
  /** A node's notes as its notes glyph shows them: a task item's are its task's. */
  const notesOf = (node: MapNode): string | undefined => {
    const task = taskOf(node)
    return task?.live ? tasks.get(task.id)?.notes : node.notes
  }
  /** A node's dates as its date mark shows them: a task item's are its task's. */
  const datesOf = (node: MapNode): MapDates | null => {
    const task = taskOf(node)
    if (!task) return ownDates(node)
    const live = task.live ? tasks.get(task.id) : undefined
    return live ? taskDates(live) : null
  }
  const taskMenuOf = (node: MapNode) => ({
    isTask: taskOf(node) !== null,
    hasNotes: Boolean(notesOf(node)),
    openTask: () => { const task = taskOf(node); if (task?.live) openTask(task.id) },
    makeTask: () => useMapDialogsStore.getState().openMakeTask(map.id, node.id),
    addTasks: () => useMapDialogsStore.getState().openAddTasks(map.id, { parentId: node.id }),
  })
  /** The item a Show on map marked: it stays marked until the next press or key. */
  const marked = useMapDialogsStore((s) => (s.marked?.mapId === map.id ? s.marked.nodeId : null))
  useMarkUntilInput(marked !== null)

  /** Runs an outline edit as one step (quiet unless `description` should show the undo bar) and moves the caret where it says. */
  const run = (description: string, fn: (doc: MapDoc) => OutlineEdit, loud = false) => {
    const result: Pick<OutlineEdit, 'focus' | 'notice'> = {}
    store().edit(description, (doc) => {
      const out = fn(doc)
      result.notice = out.notice
      result.focus = out.focus
      return out.doc
    }, { quiet: !loud })
    if (result.notice) useUndoStore.getState().notify(result.notice)
    const { focus } = result
    if (focus) setFocusRequest({ id: focus.id, caret: focus.caret })
  }

  const setText = (id: string, text: string) => {
    store().edit('Edited item', (doc) => setNodeText(doc, id, text), { mergeKey: `maps:text:${map.id}:${id}`, quiet: true })
  }

  const focusLine = (index: number, caret: number | 'end') => {
    const line = lines[index]
    if (line) setFocusRequest({ id: lineId(line), caret })
  }

  // The caret goes where the last edit said, once its line is drawn.
  useLayoutEffect(() => {
    if (!focusRequest || handled.current === focusRequest) return
    const field = fields.current.get(focusRequest.id)
    if (!field) return
    handled.current = focusRequest
    if (focusRequest.ifLost) {
      // Only taken back from nowhere, or from the row's own buttons: a press elsewhere keeps its focus.
      const active = document.activeElement
      const lost = !active || active === document.body || active === rootRef.current
        || (active !== field && (rowEls.current.get(focusRequest.id)?.contains(active) ?? false))
      if (!lost) return
    }
    focusField(field, focusRequest.caret)
  }, [focusRequest, lines, rootRef])

  // A focused line that disappears (removed, undone, folded away) hands the
  // focus to its nearest drawn parent, else to the line above where it was.
  useLayoutEffect(() => {
    const last = lastFocus.current
    if (!last) return
    const active = document.activeElement
    if (active && active !== document.body) return
    const drawn = new Set(lines.map(lineId))
    if (drawn.has(last.id)) return
    const byId = new Map(map.nodes.map((n) => [n.id, n]))
    let target: string | undefined
    for (let n = byId.get(last.id); n && n.parentId !== null && !target;) {
      if (drawn.has(n.parentId)) target = n.parentId
      n = byId.get(n.parentId)
    }
    const fallback = lines[Math.max(0, Math.min(last.index - 1, lines.length - 1))]
    const id = target ?? (fallback ? lineId(fallback) : undefined)
    const field = id === undefined ? undefined : fields.current.get(id)
    if (id === undefined || !field) return
    lastFocus.current = { id, index: lines.findIndex((l) => lineId(l) === id) }
    focusField(field, 'end')
  }, [lines, map])

  // A map just made takes the caret into its first line (its blank part), ready to type.
  const focusFirst = useMapDialogsStore((s) => s.focusFirstLineOf === map.id)
  useLayoutEffect(() => {
    if (!focusFirst) return
    const first = lines[0]
    const field = first ? fields.current.get(lineId(first)) : undefined
    if (!field) return
    useMapDialogsStore.getState().focusFirstLine(null)
    focusField(field, 'end')
  }, [focusFirst, lines])

  // An item asked for (Show on map, back from Quick Add): its folded parents unfold, its line takes the caret
  // and comes into view; Show on map marks it until the next press or key.
  const reveal = useMapDialogsStore((s) => (s.reveal?.mapId === map.id ? s.reveal : null))
  useLayoutEffect(() => {
    if (!reveal) return
    const id = reveal.nodeId
    const folded = parentsOf(map, id).filter((p) => p.folded)
    if (folded.length > 0) {
      for (const p of folded) store().setNodeFolded(p.id, false)
      return
    }
    const field = fields.current.get(id)
    if (!field) return
    useMapDialogsStore.getState().revealed(reveal.token)
    const pos = reveal.position
    field.focus({ preventScroll: true })
    const start = pos?.start ?? field.value.length
    field.setSelectionRange(start, pos?.end ?? start)
    rowEls.current.get(id)?.scrollIntoView({ block: pos ? 'nearest' : 'center' })
  }, [reveal, map, lines, store])

  // A key pressed with nothing of the map's focused — on the page itself, or
  // on a map tab — starts an item in Unsorted.
  useStartUnsortedOnKey(rootRef, (id) => setFocusRequest({ id, caret: 'end' }))

  const toggleFold = (node: MapNode) => store().setNodeFolded(node.id, !node.folded)

  const remove = (node: MapNode) => {
    store().removeNode(node.id)
  }

  const openNotes = (id: string) => {
    // Looked up in the page, not a ref: the line's menu offers this while it is drawn.
    const anchor = document.querySelector<HTMLElement>(`[data-outline-row="${id.replace(/["\\]/g, '\\$&')}"]`)
    if (anchor) setNotesFor({ id, anchor, ref: { current: anchor } })
  }

  const openDates = (id: string) => {
    const anchor = document.querySelector<HTMLElement>(`[data-outline-row="${quoteAttr(id)}"]`)
    if (anchor) setDatesFor({ id, anchor })
  }

  const openMenuAt = (id: string) => {
    const r = rowEls.current.get(id)?.getBoundingClientRect()
    if (r) setMenu({ id, x: r.left + 24, y: r.bottom + 4 })
  }

  // ── Lines ──────────────────────────────────────────────────────────────

  /** Item `id`'s line: its folded parents unfolded, the caret at its end. */
  const goTo = (id: string) => {
    for (const p of parentsOf(map, id)) if (p.folded) store().setNodeFolded(p.id, false)
    setFocusRequest({ id, caret: 'end' })
  }

  /** Makes the line (one step) and opens its label at the new reference; says why when there is none. */
  const makeLink = (from: string, to: string, arrow: boolean) => {
    const out = store().linkItems({ from, to, arrow })
    if ('id' in out) {
      const root = outlineRef.current
      const rows = rowEls.current
      setLabelFor({ id: out.id, at: from, find: () => refElement(root, out.id, from) ?? rows.get(from) ?? null })
      return
    }
    if (out.refused === 'linked') useUndoStore.getState().notify(`${quoted(nodeOf(from)?.text ?? '')} and ${quoted(nodeOf(to)?.text ?? '')} are already connected.`)
    else if (out.refused === 'inside') useUndoStore.getState().notify('A line can’t join a box to what is inside it.')
  }

  /** The keys of a node's line. */
  const onRowKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>, row: OutlineRow, index: number) => {
    if (e.nativeEvent.isComposing) return
    const { node } = row
    const field = e.currentTarget
    const caret = field.selectionStart
    const end = field.selectionEnd
    const id = node.id
    const handle = (fn: () => void) => {
      e.preventDefault()
      fn()
    }
    const task = taskOf(node)
    if (task) {
      // A task's words are its title, typed in place: F2 / Ctrl+Enter open the task; Enter adds a line below,
      // never splitting the title; Backspace at its start joins nothing.
      if (taskItemKey(e, task)) return handle(() => {})
      const len = node.text.length
      if (e.key === 'Enter' && plain(e)) return handle(() => run('Added item', (doc) => enterAt(doc, id, len, len)))
      if (e.key === 'Backspace' && plain(e) && caret === 0 && end === 0) return handle(() => {})
    }
    if (e.key === 'Enter' && plain(e)) return handle(() => run('Added item', (doc) => enterAt(doc, id, caret, end)))
    if (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) return handle(() => openNotes(id))
    if (e.key === 'Tab' && plain(e)) return handle(() => run(`Moved ${quoted(node.text)} in`, (doc) => ({ doc: indentNode(doc, id), focus: { id, caret } })))
    if (e.key === 'Tab' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      return handle(() => run(`Moved ${quoted(node.text)} out`, (doc) => ({ doc: outdentNode(doc, id), focus: { id, caret } })))
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const delta = e.key === 'ArrowUp' ? -1 : 1
      return handle(() => run(`Moved ${quoted(node.text)}`, (doc) => ({ doc: moveAmongSiblings(doc, id, delta), focus: { id, caret } })))
    }
    if (e.key === 'ArrowUp' && mod(e)) {
      return handle(() => {
        if (row.hasChildren && !node.folded) toggleFold(node)
        else if (node.parentId !== null) {
          store().setNodeFolded(node.parentId, true)
          setFocusRequest({ id: node.parentId, caret: 'end' })
        }
      })
    }
    if (e.key === 'ArrowDown' && mod(e)) return handle(() => { if (row.hasChildren && node.folded) toggleFold(node) })
    if (e.key === 'ArrowUp' && plain(e) && index > 0) return handle(() => focusLine(index - 1, caret))
    if (e.key === 'ArrowDown' && plain(e) && index < lines.length - 1) return handle(() => focusLine(index + 1, caret))
    if (e.key === 'Backspace' && mod(e, true)) return handle(() => remove(node))
    if (e.key === 'Backspace' && plain(e) && caret === 0 && end === 0) {
      const above = lines[index - 1]
      const previousId = above?.kind === 'row' ? above.row.node.id : null
      if (row.hasChildren || previousId === null) return
      // Words don't join into a task's title (a blank line still goes).
      if (node.text !== '' && taskOf(above?.kind === 'row' ? above.row.node : undefined)) return handle(() => {})
      return handle(() => run(node.text === '' ? 'Removed a blank item' : 'Joined two items', (doc) => backspaceAtStart(doc, id, previousId)))
    }
    if (e.key === 'ArrowRight' && plain(e) && caret === end && caret === field.value.length) {
      // Past the words' end: on to the line's references.
      const first = rowEls.current.get(id)?.querySelector<HTMLElement>('[data-outline-ref]')
      if (first) return handle(() => first.focus())
    }
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) return handle(() => openMenuAt(id))
  }

  /** A paste into a node's line: an outline becomes a branch; text with line breaks, one line. */
  const onRowPaste = (e: ClipboardEvent<HTMLTextAreaElement>, node: MapNode) => {
    const text = e.clipboardData.getData('text/plain')
    const branches = parseOutlinePaste(text)
    if (branches) {
      e.preventDefault()
      run(`Pasted ${plural(countBranches(branches), 'item')}`, (doc) => pasteBranches(doc, node.id, branches, kinds), true)
      return
    }
    // A task's title is edited in its popup.
    if (taskOf(node)) {
      e.preventDefault()
      return
    }
    if (!/[\r\n]/.test(text)) return
    e.preventDefault()
    const field = e.currentTarget
    const words = oneLine(text)
    const next = `${field.value.slice(0, field.selectionStart)}${words}${field.value.slice(field.selectionEnd)}`.slice(0, MAP_TEXT_MAX)
    setText(node.id, next)
    setFocusRequest({ id: node.id, caret: field.selectionStart + words.length })
  }

  /** Typing or pasting into a section's blank line: its first node. */
  const startSection = (section: OutlineSection, text: string, branches?: readonly OutlineBranch[]) => {
    run(section === 'placed' ? 'Added box' : 'Added item', (doc) => {
      const out = addTopNode(doc, section, branches ? '' : text)
      if (!out.id) return { doc }
      if (branches) {
        const pasted = pasteBranches(out.doc, out.id, branches, kinds)
        return pasted.notice ? { doc, notice: pasted.notice } : pasted
      }
      return { doc: out.doc, focus: { id: out.id, caret: text.length } }
    }, branches !== undefined)
  }

  useQuickCapture(rootRef, () => setFocusRequest({ id: GHOST.unsorted, caret: 0 }),
    (text) => startSection('unsorted', oneLine(text), parseOutlinePaste(text) ?? undefined))

  const onGhostKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>, index: number) => {
    if (e.key === 'ArrowUp' && plain(e) && index > 0) {
      e.preventDefault()
      focusLine(index - 1, 'end')
    } else if (e.key === 'ArrowDown' && plain(e) && index < lines.length - 1) {
      e.preventDefault()
      focusLine(index + 1, 0)
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      if (e.key === 'Enter' || !e.shiftKey) e.preventDefault()
    }
  }

  /** Node `node`'s menu; `collapse` adds Collapse / Expand before Remove for a node with children, as its chevron does (the palette's). */
  const itemEntries = (node: MapNode, collapse = false): MenuEntry[] => {
    const entries = itemMenuEntries(node, map, kinds, openNotes, {
      start: (arrow) => {
        // Looked up in the page, not a ref, as Notes is: the menu offers this while the line is drawn.
        const anchor = document.querySelector<HTMLElement>(`[data-outline-row="${quoteAttr(node.id)}"]`)
        if (anchor) setPickerFor({ from: node.id, arrow, anchor })
      },
    }, taskMenuOf(node), openDates, undefined, (ids) => { if (ids[0] !== undefined) setNodeColorFor(ids[0]) })
    entries.splice(-2, 0, { kind: 'item', label: 'Move to…', onSelect: () => setMoveId(node.id) })
    if (!collapse) return shortMenu(entries)
    if (!map.nodes.some((n) => n.parentId === node.id)) return entries
    const fold: MenuEntry = { kind: 'item', label: node.folded ? 'Expand' : 'Collapse', onSelect: () => toggleFold(node) }
    return [...entries.slice(0, -2), fold, ...entries.slice(-2)]
  }

  /**
   * The palette's commands from the outline: the current item's menu (the
   * line that had the caret when it opened), then New Box (after the last
   * placed node), New Note (likewise) and New Unsorted Item (its New item line).
   */
  const paletteEntries = (cur: MapCurrentItem | null): MapPaletteEntry[] => {
    const out: MapPaletteEntry[] = []
    const node = cur?.mapId === map.id ? nodeOf(cur.nodeId) : undefined
    if (node) out.push(...menuToPalette(itemEntries(node, true), `item-${node.id}`, () => setFocusRequest({ id: node.id, caret: 'end' })))
    const newTop = (role: 'part' | 'item') => run(role === 'part' ? 'Added box' : 'Added note', (doc) => {
      const last = outlineTop(doc).placed.at(-1)
      const made = addNode(doc, { parentId: null, role, at: placeAfter(doc, last?.id ?? null) })
      return made.id ? { doc: made.doc, focus: { id: made.id, caret: 0 } } : { doc }
    })
    out.push(
      { id: 'new-part', name: 'New Box', run: () => newTop('part') },
      { id: 'new-note', name: 'New Note', run: () => newTop('item') },
      { id: 'new-unsorted', name: 'New Unsorted Item', run: () => setFocusRequest({ id: GHOST.unsorted, caret: 0 }) },
    )
    return out
  }
  useMapPalette(rootRef, map.id, (el) => el.closest('[data-outline-row]')?.getAttribute('data-outline-row') ?? null, paletteEntries)

  const menuNode = menu ? nodeOf(menu.id) : undefined
  const menuLine = lineMenu ? map.links.find((l) => l.id === lineMenu.id) : undefined
  const labelLine = labelFor ? map.links.find((l) => l.id === labelFor.id) : undefined
  /** Back to the line a popover was opened from, when the focus is nowhere. */
  const backTo = (id: string | undefined) => { if (id !== undefined) setFocusRequest({ id, caret: 'end', ifLost: true }) }
  const kindNode = kindFor ? nodeOf(kindFor.id) : undefined
  const notesNode = notesFor ? nodeOf(notesFor.id) : undefined

  const renderLine = (line: Line, index: number) => {
    if (line.kind === 'ghost') {
      const id = GHOST[line.section]
      return (
        <div key={id} className={`${styles.row} ${line.section === 'placed' ? styles.top : styles.inUnsorted}`} data-outline-ghost={line.section}>
          <span className={styles.chev} />
          <textarea
            ref={(el) => { if (el) fields.current.set(id, el); else fields.current.delete(id) }}
            className={styles.field}
            rows={1}
            value=""
            placeholder={line.section === 'placed' ? 'New box' : 'New item'}
            aria-label={line.section === 'placed' ? 'New box' : 'New item in Unsorted'}
            aria-keyshortcuts={line.section === 'unsorted' ? 'Alt+I' : undefined}
            data-tooltip={line.section === 'unsorted' ? 'New item · Alt+I' : undefined}
            data-outline-field=""
            onFocus={() => { lastFocus.current = { id, index } }}
            onChange={(e) => startSection(line.section, e.target.value.replace(/[\r\n]+/g, ' '))}
            onKeyDown={(e) => onGhostKeyDown(e, index)}
            onPaste={(e) => {
              const branches = parseOutlinePaste(e.clipboardData.getData('text/plain'))
              if (!branches) return
              e.preventDefault()
              startSection(line.section, '', branches)
            }}
          />
        </div>
      )
    }
    const { row } = line
    const { node } = row
    return (
      <OutlineLine
        key={node.id}
        row={row}
        task={taskOf(node)}
        notes={notesOf(node)}
        dates={datesOf(node)}
        onOpenDates={() => {
          const task = taskOf(node)
          if (!task) openDates(node.id)
          else if (task.live) openTask(task.id)
        }}
        marked={marked === node.id}
        kind={kinds.find((k) => k.id === node.kindId)}
        setRow={(el) => { if (el) rowEls.current.set(node.id, el); else rowEls.current.delete(node.id) }}
        setField={(el) => { if (el) fields.current.set(node.id, el); else fields.current.delete(node.id) }}
        onFocus={() => { lastFocus.current = { id: node.id, index } }}
        onText={(text) => setText(node.id, text)}
        onKeyDown={(e) => onRowKeyDown(e, row, index)}
        onPaste={(e) => onRowPaste(e, node)}
        onToggleFold={() => toggleFold(node)}
        onPickKind={(anchor) => setKindFor({ id: node.id, anchor })}
        onPickStatus={(anchor) => setKindFor({ id: node.id, anchor, status: true })}
        onOpenNotes={() => openNotes(node.id)}
        onMenu={(x, y) => setMenu({ id: node.id, x, y })}
        refs={refsOf.get(node.id)}
        onGoTo={goTo}
        onRefMenu={(linkId, anchor, x, y) => setLineMenu({ id: linkId, anchor, x, y })}
        onLeaveRefs={(delta) => focusLine(index + delta, 'end')}
      />
    )
  }

  // The placed section's lines: its rows, or its blank line.
  const placedLines = Math.max(1, rows.placed.length)
  const unsortedCount = rows.unsorted.filter((r) => r.depth === 0).length
  return (
    <div ref={outlineRef} className={styles.outline} data-map-outline={map.id}>
      {lines.slice(0, placedLines).map((l, i) => renderLine(l, i))}
      <div className={styles.unsortedHead} data-outline-unsorted="">
        <span className={styles.chev} />
        <span>Unsorted</span>
        {unsortedCount > 0 && <span className={styles.count}>{unsortedCount}</span>}
      </div>
      {lines.slice(placedLines).map((l, i) => renderLine(l, i + placedLines))}

      {moveId && <MoveRowsDialog map={map} ids={[moveId]} onClose={() => setMoveId(null)}
        newPlace={() => placeAfter(map, outlineTop(map).placed.at(-1)?.id ?? null)} />}
      {menu && menuNode && (
        <MenuPopover
          point={{ x: menu.x, y: menu.y }}
          width={240}
          label={`Item ${menuNode.text}`}
          entries={itemEntries(menuNode)}
          restoreFocus
          closeOnScroll
          onClose={() => setMenu(null)}
        />
      )}
      {lineMenu && menuLine && (
        <MenuPopover
          point={{ x: lineMenu.x, y: lineMenu.y }}
          width={200}
          label={menuLine.arrow ? 'Arrow' : 'Line'}
          entries={linkMenuEntries(menuLine, {
            editLabel: () => {
              const { anchor } = lineMenu
              setLabelFor({ id: menuLine.id, at: anchor.getAttribute('data-ref-at') ?? menuLine.from, find: () => anchor })
            },
            openColor: () => {
              const { anchor } = lineMenu
              setColorFor({ id: menuLine.id, at: anchor.getAttribute('data-ref-at') ?? menuLine.from, find: () => anchor })
            },
          })}
          restoreFocus
          closeOnScroll
          onClose={() => setLineMenu(null)}
        />
      )}
      {pickerFor && (
        <MapLinkPicker
          map={map}
          from={pickerFor.from}
          arrow={pickerFor.arrow}
          anchor={pickerFor.anchor}
          onPick={(to) => {
            setPickerFor(null)
            makeLink(pickerFor.from, to, pickerFor.arrow)
          }}
          onClose={() => {
            setPickerFor(null)
            backTo(pickerFor.from)
          }}
        />
      )}
      {colorFor && map.links.some((l) => l.id === colorFor.id) && (
        <MapLinkColorPopover
          key={colorFor.id}
          mapId={map.id}
          linkId={colorFor.id}
          findAnchor={colorFor.find}
          onClose={() => {
            setColorFor(null)
            backTo(colorFor.at)
          }}
        />
      )}
      {labelFor && labelLine && (
        <MapLinkLabelPopover
          key={labelFor.id}
          mapId={map.id}
          linkId={labelFor.id}
          from={labelFor.at}
          findAnchor={labelFor.find}
          onClose={() => {
            setLabelFor(null)
            backTo(labelFor.at)
          }}
        />
      )}
      {kindFor && kindNode && (
        <MapKindPicker
          anchor={kindFor.anchor}
          label={kindFor.status ? 'Status' : 'Type'}
          entries={kindFor.status ? statusEntries([kindNode]) : kindEntries([kindNode.id], kindNode.kindId, kinds)}
          onClose={() => {
            setKindFor(null)
            setFocusRequest({ id: kindNode.id, caret: 'end', ifLost: true })
          }}
        />
      )}
      {notesFor && notesNode && (taskOf(notesNode)?.live && notesNode.taskId !== undefined
        // A task item's notes are its task's: the app's own notes popover (its Status line, the Markdown notes).
        ? (
          <TaskNotePopover
            key={notesNode.id}
            todoId={notesNode.taskId}
            anchorRef={notesFor.ref}
            onClose={() => {
              setNotesFor(null)
              setFocusRequest({ id: notesNode.id, caret: 'end', ifLost: true })
            }}
          />
        )
        : (
          <MapNotesPopover
            mapId={map.id}
            nodeId={notesNode.id}
            anchor={notesFor.anchor}
            onClose={() => {
              setNotesFor(null)
              setFocusRequest({ id: notesNode.id, caret: 'end', ifLost: true })
            }}
          />
        ))}
      {nodeColorFor !== null && nodeOf(nodeColorFor) && (
        <MapNodeColorPopover
          key={nodeColorFor}
          mapId={map.id}
          ids={[nodeColorFor]}
          findAnchor={() => rowEls.current.get(nodeColorFor) ?? null}
          onClose={() => {
            setNodeColorFor(null)
            backTo(nodeColorFor)
          }}
        />
      )}
      {datesFor && nodeOf(datesFor.id) && (
        <MapDatesPopover
          key={datesFor.id}
          mapId={map.id}
          nodeId={datesFor.id}
          anchor={datesFor.anchor}
          onClose={() => {
            setDatesFor(null)
            setFocusRequest({ id: datesFor.id, caret: 'end', ifLost: true })
          }}
        />
      )}
    </div>
  )
}

/** One node's line: fold, number, kind, words, folded count, notes. */
function OutlineLine({ row, task, notes, dates, onOpenDates, marked, kind, setRow, setField, onFocus, onText, onKeyDown, onPaste, onToggleFold, onPickKind, onPickStatus, onOpenNotes, onMenu, refs, onGoTo, onRefMenu, onLeaveRefs }: {
  row: OutlineRow
  /** The task the item is: its words are the task's title (typed in place; a double-click opens the task) and its square comes before them. */
  task: MapTask | null
  /** Its notes (a task item's: the task's). */
  notes: string | undefined
  /** Its dates (a task item's: the task's), drawn as its date mark after its words. */
  dates: MapDates | null
  /** A click on the date mark: Dates…, or a task item's task. */
  onOpenDates: () => void
  /** Marked by Show on map. */
  marked: boolean
  kind: PersistedMapKind | undefined
  setRow: (el: HTMLDivElement | null) => void
  setField: (el: HTMLTextAreaElement | null) => void
  onFocus: () => void
  onText: (text: string) => void
  onKeyDown: (e: ReactKeyboardEvent<HTMLTextAreaElement>) => void
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => void
  onToggleFold: () => void
  onPickKind: (anchor: HTMLElement) => void
  onPickStatus: (anchor: HTMLElement) => void
  onOpenNotes: () => void
  onMenu: (x: number, y: number) => void
  /** Its lines, as references after its words. */
  refs: readonly LinkRef[] | undefined
  /** Goes to the item at a reference's other end. */
  onGoTo: (id: string) => void
  onRefMenu: (linkId: string, anchor: HTMLElement, x: number, y: number) => void
  /** ↑ / ↓ from a reference: the line above or below. */
  onLeaveRefs: (delta: -1 | 1) => void
}) {
  const { node, depth, hasChildren, section } = row
  const fieldRef = useRef<HTMLTextAreaElement | null>(null)
  const title = useTaskTitleDraft(task)
  const heading = depth === 0 && section === 'placed' && node.role === 'part'
  const strong = heading || (hasChildren && depth > 0)
  // A task item's square stands in the bullet's column, its type's icon (if any) after it; a plain item shows its type or its dot there.
  const showKind = kind !== undefined || (task === null && node.role === 'item' && !hasChildren)
  // The field grows with its words (a long item wraps), and again when its width changes (references
  // after the words, the fonts loading).
  useLayoutEffect(() => {
    const el = fieldRef.current
    if (!el) return
    const fit = () => {
      el.style.height = '0px'
      el.style.height = `${el.scrollHeight}px`
    }
    fit()
    let live = true
    void document.fonts?.ready.then(() => { if (live) fit() })
    if (typeof ResizeObserver === 'undefined') return () => { live = false }
    // A fit that changes nothing changes no size, so this settles after one more call.
    const observer = new ResizeObserver(() => fit())
    observer.observe(el)
    return () => {
      live = false
      observer.disconnect()
    }
  }, [node.text, task?.title, title.value])
  const keepFocus = (e: ReactMouseEvent) => e.preventDefault()
  const indent = depth + (section === 'unsorted' ? 1 : 0)
  return (
    <div
      ref={setRow}
      className={[styles.row, heading ? styles.top : '', strong ? styles.strong : '', marked ? styles.marked : ''].join(' ')}
      style={{ paddingLeft: 6 + indent * 22 }}
      data-outline-row={node.id}
      data-map-match={useMapMatch(node.id)}
      data-depth={depth}
      data-map-task={task ? task.id : undefined}
      data-map-marked={marked ? '' : undefined}
      {...taskLineProps(task)}
      onMouseDown={(e) => {
        // A press on the line past its words puts the caret at their end.
        if (e.target !== e.currentTarget || e.button !== 0 || !fieldRef.current) return
        e.preventDefault()
        focusField(fieldRef.current, 'end')
      }}
      onContextMenu={(e) => {
        // A field holding selected text keeps the browser's menu (Copy, Paste).
        if (keepsBrowserMenu(e.target)) return
        e.preventDefault()
        onMenu(e.clientX, e.clientY)
      }}
      // A task's words or line, double-clicked (not its square, type, date mark or details glyph): the task details, as on a task row.
      onDoubleClick={(e) => {
        if (!task?.live || (e.target instanceof Element && onTaskControl(e.target))) return
        openTask(task.id)
      }}
    >
      <span className={styles.chev}>
        {hasChildren && (
          <button
            type="button"
            className={styles.iconButton}
            tabIndex={-1}
            aria-label={node.folded ? 'Expand' : 'Collapse'}
            aria-expanded={!node.folded}
            onMouseDown={keepFocus}
            onClick={onToggleFold}
          >
            {node.folded ? <ChevronRightIcon /> : <ChevronDownIcon />}
          </button>
        )}
      </span>
      {row.step !== undefined && <span className={styles.step} data-outline-step="">{row.step}</span>}
      {task && <MapTaskSquare task={task} />}
      {showKind && (
        <button
          type="button"
          className={`${styles.iconButton} ${styles.kind} ${task ? '' : styles.lead}`}
          style={kind ? { color: kind.color } : undefined}
          tabIndex={-1}
          aria-label={`Type: ${kind?.name ?? 'none'}`}
          aria-haspopup="menu"
          data-tooltip="Type"
          data-outline-kind={kind?.name ?? ''}
          onMouseDown={keepFocus}
          onClick={(e) => onPickKind(e.currentTarget)}
        >
          {kind ? <MapKindMark kind={kind} /> : <span className={styles.dot} aria-hidden="true" />}
        </button>
      )}
      <textarea
        ref={(el) => { fieldRef.current = el; setField(el) }}
        className={`${styles.field} ${taskWordsClass(task)}`}
        rows={1}
        value={task ? title.value : node.text}
        readOnly={task !== null && !task.live}
        maxLength={MAP_TEXT_MAX}
        aria-label={task ? `Task ${task.title}` : heading ? 'Box' : 'Item'}
        data-outline-field={node.id}
        onFocus={onFocus}
        onChange={(e) => {
          const text = e.target.value.replace(/[\r\n]+/g, ' ')
          if (task) title.change(text)
          else onText(text)
        }}
        onBlur={() => { if (task) title.commit() }}
        onKeyDown={(e) => {
          // Esc puts a task's title back as it was, as on a task row.
          if (task && e.key === 'Escape') title.discard()
          onKeyDown(e)
        }}
        onPaste={onPaste}
      />
      <MapStatusMark node={node} task={task} onOpen={onPickStatus} />
      {dates && <MapDateMark nodeId={node.id} dates={dates} task={task} onOpen={onOpenDates} />}
      {node.resolved && <MapResolvedMark nodeId={node.id} />}
      {node.folded && hasChildren && <span className={styles.count} data-outline-count="">{row.descendants}</span>}
      {notes && (
        <button
          type="button"
          className={`${styles.iconButton} ${styles.notes}`}
          tabIndex={-1}
          aria-label="Details"
          data-tooltip="Details"
          onMouseDown={keepFocus}
          onClick={onOpenNotes}
        >
          <NotesIcon />
        </button>
      )}
      {refs && (
        <span
          className={styles.refs}
          onMouseDown={(e) => {
            // A press between or past the references is a press on the line: the caret to the words' end.
            if (e.target !== e.currentTarget || e.button !== 0 || !fieldRef.current) return
            e.preventDefault()
            focusField(fieldRef.current, 'end')
          }}
        >
      {refs.map(({ link, other }) => {
        const words = other.text.trim() || 'Untitled item'
        return (
          <button
            key={link.id}
            type="button"
            className={styles.ref}
            tabIndex={-1}
            aria-label={`${link.arrow ? 'Arrow to' : 'Connected to'} ${words}${link.label ? `: ${link.label}` : ''}`}
            data-outline-ref={link.id}
            data-ref-at={node.id}
            onMouseDown={keepFocus}
            onClick={() => onGoTo(other.id)}
            onContextMenu={(e) => {
              e.preventDefault()
              e.stopPropagation()
              onRefMenu(link.id, e.currentTarget, e.clientX, e.clientY)
            }}
            onKeyDown={(e) => {
              const el = e.currentTarget
              const step = (to: Element | null | undefined) => {
                e.preventDefault()
                if (to instanceof HTMLElement && to.hasAttribute('data-outline-ref')) to.focus()
                else if (fieldRef.current) focusField(fieldRef.current, 'end')
              }
              if (e.key === 'ArrowLeft') step(el.previousElementSibling)
              else if (e.key === 'ArrowRight') {
                e.preventDefault()
                if (el.nextElementSibling?.hasAttribute('data-outline-ref')) step(el.nextElementSibling)
              } else if (e.key === 'Escape') step(null)
              else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault()
                onLeaveRefs(e.key === 'ArrowUp' ? -1 : 1)
              } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
                e.preventDefault()
                const r = el.getBoundingClientRect()
                onRefMenu(link.id, el, r.left, r.bottom + 4)
              }
            }}
          >
            <span className={styles.refIcon}>{link.arrow ? <ArrowGlyph size={12} /> : <LinkIcon size={12} />}</span>
            <span className={styles.refText}>{link.label ? `${link.label} · ${words}` : words}</span>
          </button>
        )
      })}
        </span>
      )}
    </div>
  )
}
