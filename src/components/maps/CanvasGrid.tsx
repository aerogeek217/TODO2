import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { DEFAULT_COLUMN_NAME, MAP_CELL_MAX, MAP_COLUMN_NAME_MAX, MAP_GRID_COL_WIDTH_MAX, type MapGridColumn, type MapNode } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { parseFollowupInput } from '../../utils/followup'
import { registerModuleReset } from '../../utils/module-reset'
import { keyOf, rowDay } from '../../utils/maps/map-dates'
import { useSettingsStore } from '../../stores/settings-store'
import { startOfDay } from '../../utils/date'
import { gridValues } from '../../utils/maps/map-cells'
import { cellColor } from '../../utils/maps/map-colors'
import { clampColumnWidth, columnWidthMin, columnWidthOf, columnsOf, gridGroups, optionIndex, type GridColumnWidthKey, type GridRow } from '../../utils/maps/map-grid'
import type { GridSortBy } from '../../utils/maps/map-sort'
import { MenuPopover, type MenuEntry } from '../shared/MenuPopover'
import { pointBelow } from '../shared/filters/popover-point'
import { ChevronDownIcon, PlusIcon, TrashIcon, WarningIcon } from '../shared/icons'
import { Chevron, KindButton, Lead, NotesButton, Words } from './CanvasNodes'
import { MapColorRulesPopover } from './MapColorRulesPopover'
import { MapColumnWidthPopover } from './MapColumnWidthPopover'
import { MapFormulaField } from './MapFormulaField'
import { MapFormulaPopover } from './MapFormulaPopover'
import { MapOptionsPopover } from './MapOptionsPopover'
import { countUnder } from './canvas-shape'
import { taskLineProps } from './map-task'
import {
  BOX_ATTR,
  CHILD_ATTR,
  GRAB_ATTR,
  GRID_ATTR,
  GRID_CELL_ATTR,
  GRID_ROW_ATTR,
  NODE_ATTR,
  PICKED_ATTR,
  STACK_ATTR,
  TASK_ATTR,
  focusGridCell,
  useCanvas,
} from './canvas-context'
import canvasStyles from './MapCanvas.module.css'
import styles from './MapGrid.module.css'

/** The Item column: the item's words, with the list's keys (`MapCanvas`'s field). */
const ITEM = 'item'
const START = 'start'
const END = 'end'
const columnKey = (id: string) => `c:${id}`
const widthKeyOf = (key: string): GridColumnWidthKey => (key === ITEM || key === START || key === END ? key : { columnId: key.slice(2) })
const colWidthStyle = (w: number | undefined): CSSProperties | undefined => (w === undefined ? undefined : { width: w, minWidth: w, maxWidth: w })

/** What a date cell's typing says when it does not read. */
const BAD_DATE = 'Try 2w, fri, 1/18 or Jan 18'

/** Numbers each request to name a column (a fresh `token` selects its name again). */
let namingSerial = 0
registerModuleReset(() => { namingSerial = 0 })

const plain = (e: ReactKeyboardEvent) => !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey

/** A date cell names no columns. */
const NO_COLUMNS: readonly MapGridColumn[] = []

/** Where an arrow moves: rows down, columns right. */
const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
}

/** A cell being typed in: its text, the text it opened with, and how it opened (typing replaces; F2, Enter or a double-click edits). */
interface CellEdit {
  row: string
  col: string
  draft: string
  initial: string
  replace: boolean
  error?: string
}

/**
 * A part shown as a grid on the canvas (the part's box keeps its title): a
 * header row — Item, Start, End, the part's added columns, a quiet + that
 * adds one — and a row per item in reading order, items inside items
 * indented under theirs, a part inside it a heading row across the grid
 * (its own form ignored) with cells under the added columns. The Item cell
 * is the item's line as the list draws it; Start and End show its dates (a
 * task item's are its task's, read-only here); an added column's cell shows
 * its text, or what a formula works out to: its own (text from `=`), or in
 * an item's row with a blank cell the column's (`map-cells.gridValues`). A
 * number, typed or worked out, is set to the right; a formula that cannot
 * be worked out leaves a quiet mark, its reason in the tooltip.
 *
 * A column with options opens its list in a cell instead of the field; a
 * column with color rules or a scale tints its cells (`map-colors.cellColor`).
 * Every column's header opens a menu: an added column's whole menu, and for
 * Item, Start and End the two sorts.
 *
 * Keys, as a spreadsheet's: a click selects a cell (its focus ring), typing
 * replaces it, Enter, F2 or a double-click edits it in place; arrows, Tab
 * and Shift+Tab move; Enter commits and moves down, Esc puts the value
 * back; Delete or Backspace clears a selected cell. Each committed cell is
 * one undo step. A cell opens with its own text: one showing its column's
 * result opens empty, and left empty keeps showing it.
 *
 * The table is the part's stack for a drag (each child of the part and its
 * rows one `CHILD_ATTR` group), so items are dragged in, out and within as
 * in a list.
 */
export function CanvasGrid({ part }: { part: MapNode }) {
  const { map, kids, api, dates } = useCanvas()
  const groups = useMemo(() => gridGroups(kids, part), [kids, part])
  const columns = columnsOf(part)
  /** The added columns' cells, then an item's: Item, Start, End and those. A heading row has Item and the added ones. */
  const added = useMemo(() => columns.map((c) => columnKey(c.id)), [columns])
  const cols = useMemo(() => [ITEM, START, END, ...added], [added])
  const colsOf = (heading: boolean) => (heading ? [ITEM, ...added] : cols)
  /** The rows a cell moves between, in the order drawn. */
  const rows = useMemo(() => groups.flatMap((g) => g.rows).map((r) => ({ id: r.node.id, heading: r.heading })), [groups])
  /** What each added column's cell shows: its text, or a formula's result. */
  const values = useMemo(() => gridValues(kids, part), [kids, part])
  const [edit, setEditState] = useState<CellEdit | null>(null)
  const editRef = useRef<CellEdit | null>(null)
  const setEdit = (next: CellEdit | null) => {
    editRef.current = next
    setEditState(next)
  }
  /** A column being named in its header (`token` changes with each request, so its name is selected again). */
  const [naming, setNaming] = useState<{ id: string; draft: string; token: number } | null>(null)
  /** A column's menu, open under its header (`head`): `key` is Item, Start, End or an added column's cell key. */
  const [colMenu, setColMenu] = useState<{ key: string; head: HTMLElement; x: number; y: number } | null>(null)
  /** The column whose formula, options or color rules are open in a popover under its header. */
  const [popover, setPopover] = useState<{ kind: 'formula' | 'options' | 'colors'; id: string; anchor: HTMLElement } | null>(null)
  /** Column width popover opened from a column header's menu (Item, Start, End or an added column). */
  const [widthPopover, setWidthPopover] = useState<{ key: string; label: string; currentWidth: number; anchor: HTMLElement } | null>(null)
  /** Live column width preview during a resize-handle drag (never written until commit). */
  const [resizePreview, setResizePreview] = useState<{ key: string; width: number } | null>(null)
  const colResizeRef = useRef<{ key: string; pointerId: number; startX: number; startW: number; width: number; moved: boolean } | null>(null)
  const suppressHeadClick = useRef(false)
  /** The list of a cell in a column with options, open under the cell (`typed`: the key that opened it). */
  const [optionMenu, setOptionMenu] = useState<{ row: string; col: string; point: ReturnType<typeof pointBelow>; typed: string | null } | null>(null)
  const tableRef = useRef<HTMLTableElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)

  const store = useMapsStore.getState
  const datesOf = (id: string) => dates.get(id)
  /** Dates are written in the user's row-date words (Settings' row dates), as a task row writes them. */
  const rowMode = useSettingsStore((s) => s.rowDates)
  const today = startOfDay(new Date())
  const nodeNow = (id: string) => store().maps.find((m) => m.id === map.id)?.nodes.find((n) => n.id === id)

  /** Effective width (preview while dragging, else persisted, else undefined for auto). */
  const effectiveWidth = (key: string): number | undefined => {
    if (resizePreview?.key === key) return resizePreview.width
    return columnWidthOf(part, widthKeyOf(key))
  }
  const itemW = effectiveWidth(ITEM)
  const startW = effectiveWidth(START)
  const endW = effectiveWidth(END)
  const headingMaxWidth = itemW !== undefined || startW !== undefined || endW !== undefined
    ? (itemW ?? 340) + (startW ?? 64) + (endW ?? 64)
    : undefined

  // Track pointer drag & Esc cancel while resizing a column header handle.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const r = colResizeRef.current
      if (!r || r.pointerId !== e.pointerId) return
      if (!r.moved && Math.abs(e.clientX - r.startX) < 2) return
      e.preventDefault()
      r.moved = true
      const next = clampColumnWidth(widthKeyOf(r.key), r.startW + (e.clientX - r.startX) / api.getZoom())
      r.width = next
      setResizePreview({ key: r.key, width: next })
      requestAnimationFrame(() => api.emitFrame())
    }
    const finish = (e: PointerEvent) => {
      const r = colResizeRef.current
      if (!r || r.pointerId !== e.pointerId) return
      const { key, width, moved } = r
      colResizeRef.current = null
      setResizePreview(null)
      api.setColumnResizing(false)
      if (!moved) return
      suppressHeadClick.current = true
      window.setTimeout(() => { suppressHeadClick.current = false }, 0)
      if (e.type === 'pointerup') store().setColumnWidth(part.id, widthKeyOf(key), width)
      else requestAnimationFrame(() => api.emitFrame())
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !colResizeRef.current) return
      e.preventDefault()
      e.stopPropagation()
      colResizeRef.current = null
      setResizePreview(null)
      api.setColumnResizing(false)
      requestAnimationFrame(() => api.emitFrame())
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [api, part.id, store])

  useEffect(() => () => {
    if (colResizeRef.current) {
      colResizeRef.current = null
      api.setColumnResizing(false)
    }
  }, [api])

  // A cell opened for typing takes the caret at its end.
  const editKey = edit ? `${edit.row}|${edit.col}` : null
  useLayoutEffect(() => {
    const input = inputRef.current
    if (!editKey || !input) return
    input.focus({ preventScroll: true })
    input.setSelectionRange(input.value.length, input.value.length)
  }, [editKey])

  // A press outside an open menu closes it. The canvas holds back a press's default, so the `mousedown` the
  // menu's own outside-click listens for may never come: the press itself is heard.
  const menuOpen = colMenu !== null || optionMenu !== null
  useEffect(() => {
    if (!menuOpen) return
    const onPress = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('[role="menu"]')) return
      setColMenu(null)
      setOptionMenu(null)
    }
    document.addEventListener('pointerdown', onPress, true)
    return () => document.removeEventListener('pointerdown', onPress, true)
  }, [menuOpen])

  // A column being named has its name selected, so typing names it.
  const namingToken = naming?.token ?? null
  useLayoutEffect(() => {
    if (namingToken === null) return
    nameRef.current?.focus({ preventScroll: true })
    nameRef.current?.select()
  }, [namingToken])

  /** Selects the cell of row `row` in column `col` (the Item column: the caret in the item's words). */
  const select = (row: string, col: string) => {
    if (col === ITEM) api.editWords(row, 'end')
    else focusGridCell(tableRef.current, row, col)
  }

  /**
   * From the cell at `row` / `col`, one column right or left (`dc`) in its own row, or one row down or up
   * (`dr`) to the next row that has that column (a heading row has no Start or End); whether it moved.
   */
  const move = (row: string, col: string, dr: number, dc: number): boolean => {
    const at = rows.findIndex((r) => r.id === row)
    const from = rows[at]
    if (!from) return false
    if (dc !== 0) {
      const own = colsOf(from.heading)
      const ci = own.indexOf(col)
      const to = ci < 0 || ci + dc < 0 ? undefined : own[ci + dc]
      if (to === undefined) return false
      select(row, to)
      return true
    }
    if (dr === 0) return false
    for (let i = at + dr; i >= 0 && i < rows.length; i += dr) {
      const r = rows[i]
      if (!r || !colsOf(r.heading).includes(col)) continue
      select(r.id, col)
      return true
    }
    return false
  }

  /** A task item's dates are its task's: read-only here. */
  const readOnly = (row: string, col: string) => (col === START || col === END) && nodeNow(row)?.taskId !== undefined

  /**
   * Cell `col` of `node` as it opens for typing: a date in the user's row-date words; an added column's own
   * text (its formula as typed; empty when it shows its column's result).
   */
  const ownText = (node: MapNode, col: string, dates: { start: string; end?: string } | undefined): string => {
    if (col === START) return dates ? rowDay(dates.start, today, rowMode) : ''
    if (col === END) return dates?.end ? rowDay(dates.end, today, rowMode) : ''
    return node.cells?.[col.slice(2)] ?? ''
  }

  /** Writes a cell's text (a date cell: typed as Dates… takes it); false when a date does not read. */
  const write = (row: string, col: string, text: string): boolean => {
    const node = nodeNow(row)
    if (!node) return true
    if (col === START || col === END) {
      const parsed = parseFollowupInput(text, new Date(), 'future')
      if (parsed.kind === 'invalid') return false
      const key = parsed.kind === 'empty' ? null : keyOf(parsed.date)
      store().setNodeDates(row, col === START ? key : (node.start ?? null), col === END ? key : (node.end ?? null))
      return true
    }
    store().setCell(row, col.slice(2), text)
    return true
  }

  /** Commits the cell being typed in (unchanged text writes nothing); false when it stays open (a date that does not read). */
  const commit = (): boolean => {
    const e = editRef.current
    if (!e) return true
    if (e.draft !== e.initial && !write(e.row, e.col, e.draft)) {
      setEdit({ ...e, error: BAD_DATE })
      return false
    }
    setEdit(null)
    return true
  }

  /** The added column a cell key names. */
  const columnOf = (col: string) => columns.find((c) => columnKey(c.id) === col)

  const startEdit = (row: string, col: string, typed: string | null) => {
    if (readOnly(row, col)) return
    const node = nodeNow(row)
    if (!node) return
    // A column with options: its list opens under the cell, in the field's place.
    if (columnOf(col)?.options !== undefined) {
      focusGridCell(tableRef.current, row, col)
      const cell = document.activeElement
      if (!(cell instanceof HTMLElement) || cell.getAttribute(GRID_CELL_ATTR) !== col) return
      setOptionMenu({ row, col, point: pointBelow(cell), typed })
      return
    }
    const initial = ownText(node, col, datesOf(row))
    setEdit({ row, col, draft: typed ?? initial, initial, replace: typed !== null })
  }

  const onCellKey = (e: ReactKeyboardEvent<HTMLTableCellElement>, row: string, col: string) => {
    if (e.nativeEvent.isComposing || e.target !== e.currentTarget) return
    const go = (fn: () => void) => {
      e.preventDefault()
      e.stopPropagation()
      fn()
    }
    const k = e.key
    if (k === 'ArrowLeft' && plain(e)) return go(() => move(row, col, 0, -1))
    if (k === 'ArrowRight' && plain(e)) return go(() => move(row, col, 0, 1))
    if (k === 'ArrowUp' && plain(e)) return go(() => move(row, col, -1, 0))
    if (k === 'ArrowDown' && plain(e)) return go(() => move(row, col, 1, 0))
    if (k === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) return go(() => move(row, col, 0, e.shiftKey ? -1 : 1))
    if ((k === 'Enter' || k === 'F2') && plain(e)) return go(() => startEdit(row, col, null))
    if ((k === 'Delete' || k === 'Backspace') && plain(e)) return go(() => { if (!readOnly(row, col)) write(row, col, '') })
    if (k === 'Escape' && plain(e)) return go(() => api.toPage())
    if (k === 'ContextMenu' || (k === 'F10' && e.shiftKey)) {
      const r = e.currentTarget.getBoundingClientRect()
      return go(() => api.openItemMenu(row, r.left, r.bottom + 4))
    }
    if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) return go(() => startEdit(row, col, k))
  }

  const onInputKey = (e: ReactKeyboardEvent<HTMLInputElement>, row: string, col: string) => {
    if (e.nativeEvent.isComposing) return
    const cur = editRef.current
    const go = (fn: () => void) => {
      e.preventDefault()
      e.stopPropagation()
      fn()
    }
    // Typing that replaced the cell: an arrow commits it and moves, as in a spreadsheet; F2's editing keeps the caret's.
    const arrow = cur?.replace === true && plain(e)
      ? ARROWS[e.key]
      : undefined
    if (arrow) {
      return go(() => {
        if (!commit()) return
        if (!move(row, col, arrow[0], arrow[1])) focusGridCell(tableRef.current, row, col)
      })
    }
    if (e.key === 'Enter' && plain(e)) {
      return go(() => {
        if (!commit()) return
        if (!move(row, col, 1, 0)) focusGridCell(tableRef.current, row, col)
      })
    }
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      return go(() => {
        if (!commit()) return
        focusGridCell(tableRef.current, row, col)
        move(row, col, 0, e.shiftKey ? -1 : 1)
      })
    }
    if (e.key === 'Escape') {
      return go(() => {
        setEdit(null)
        focusGridCell(tableRef.current, row, col)
      })
    }
    // Everything else is the field's own (the map's keys stay out).
    e.stopPropagation()
  }

  // ── Columns ────────────────────────────────────────────────────────────

  const addColumn = () => {
    const id = store().addColumn(part.id)
    if (id) setNaming({ id, draft: DEFAULT_COLUMN_NAME, token: ++namingSerial })
  }

  /** Ends naming a column: `keep` writes the name typed (blank: `Column`). The field is marked done, so the blur that follows does nothing. */
  const finishNaming = (field: HTMLInputElement, keep: boolean) => {
    if (!naming || field.dataset.done) return
    field.dataset.done = ''
    setNaming(null)
    if (keep) store().renameColumn(part.id, naming.id, naming.draft)
  }

  /** Sort ascending and Sort descending by column `by`: the rows' dates are the canvas's (a task item's are its task's). */
  const sortEntries = (by: GridSortBy): MenuEntry[] => [
    { kind: 'item', label: 'Sort ascending', onSelect: () => { store().sortGrid(part.id, by, 'asc', dates) } },
    { kind: 'item', label: 'Sort descending', onSelect: () => { store().sortGrid(part.id, by, 'desc', dates) } },
  ]

  /** Width and Reset width entries shared by built-in and added column menus. */
  const widthEntries = (key: string, label: string, head: HTMLElement): MenuEntry[] => {
    const wKey = widthKeyOf(key)
    const hasWidth = columnWidthOf(part, wKey) !== undefined
    return [
      { kind: 'item', label: 'Column width…', onSelect: () => setWidthPopover({ key, label, currentWidth: head.offsetWidth || columnWidthMin(wKey), anchor: head }) },
      { kind: 'item', label: 'Reset width', disabled: !hasWidth, onSelect: () => { store().setColumnWidth(part.id, wKey, null) } },
    ]
  }

  /** A column's menu: sorts + width controls for Item, Start and End; added column entries round them. */
  const columnEntries = (key: string, head: HTMLElement): MenuEntry[] => {
    if (key === ITEM || key === START || key === END) {
      const label = key === ITEM ? 'Item' : key === START ? 'Start' : 'End'
      return [...sortEntries(key), { kind: 'separator' }, ...widthEntries(key, label, head)]
    }
    const i = columns.findIndex((c) => columnKey(c.id) === key)
    const column = columns[i]
    if (!column) return []
    const { id, name } = column
    return [
      { kind: 'item', label: 'Rename', onSelect: () => setNaming({ id, draft: name, token: ++namingSerial }) },
      {
        kind: 'item',
        label: 'Formula…',
        disabled: column.options !== undefined,
        title: column.options !== undefined ? 'A column with options has no formula' : undefined,
        onSelect: () => setPopover({ kind: 'formula', id, anchor: head }),
      },
      {
        kind: 'item',
        label: 'Options…',
        disabled: column.formula !== undefined,
        title: column.formula !== undefined ? 'A column with a formula has no options' : undefined,
        onSelect: () => setPopover({ kind: 'options', id, anchor: head }),
      },
      { kind: 'item', label: 'Color rules…', onSelect: () => setPopover({ kind: 'colors', id, anchor: head }) },
      { kind: 'separator' },
      ...sortEntries({ columnId: id }),
      { kind: 'separator' },
      ...widthEntries(key, name, head),
      { kind: 'separator' },
      { kind: 'item', label: 'Move left', disabled: i <= 0, onSelect: () => { store().moveColumn(part.id, id, -1) } },
      { kind: 'item', label: 'Move right', disabled: i >= columns.length - 1, onSelect: () => { store().moveColumn(part.id, id, 1) } },
      { kind: 'separator' },
      { kind: 'item', label: 'Remove', icon: <TrashIcon />, danger: true, onSelect: () => { store().removeColumn(part.id, id) } },
    ]
  }

  const popoverColumn = popover ? columns.find((c) => c.id === popover.id) : undefined
  const closePopover = (byKey: boolean) => {
    setPopover(null)
    if (byKey) api.toPage()
  }

  const openColumnMenu = (key: string, head: HTMLElement) => {
    const r = head.getBoundingClientRect()
    setColMenu({ key, head, x: r.left, y: r.bottom + 4 })
  }

  /** Starts a column resize drag from a header's edge handle. */
  const startColumnResize = (key: string, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || api.isPanningTool()) return
    const th = e.currentTarget.closest('th')
    if (!th) return
    e.preventDefault()
    e.stopPropagation()
    setColMenu(null)
    const startW = th.offsetWidth
    colResizeRef.current = { key, pointerId: e.pointerId, startX: e.clientX, startW, width: startW, moved: false }
    api.setColumnResizing(true)
  }

  /** Keyboard-accessible resize handle on the right edge of a column header. */
  const resizeHandle = (key: string, name: string) => {
    if (!api.interactive) return null
    const wKey = widthKeyOf(key)
    const min = columnWidthMin(wKey)
    const now = effectiveWidth(key)
    return (
      <span
        role="separator"
        aria-orientation="vertical"
        aria-label={`Resize ${name} column`}
        aria-valuemin={min}
        aria-valuemax={MAP_GRID_COL_WIDTH_MAX}
        aria-valuenow={now}
        tabIndex={0}
        className={`${styles.colResize} ${resizePreview?.key === key ? styles.colResizing : ''}`}
        data-grid-resize={key}
        data-map-control=""
        data-tooltip="Resize · double-click to reset"
        onPointerDown={(e) => startColumnResize(key, e)}
        onMouseDown={(e) => { if (!api.isPanningTool()) e.stopPropagation() }}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          store().setColumnWidth(part.id, wKey, null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault()
            e.stopPropagation()
            const th = e.currentTarget.closest('th')
            const base = effectiveWidth(key) ?? th?.offsetWidth ?? min
            const step = e.shiftKey ? 32 : 16
            const next = clampColumnWidth(wKey, base + (e.key === 'ArrowRight' ? step : -step))
            store().setColumnWidth(part.id, wKey, next, `maps:colw:${map.id}:${part.id}:${key}`)
          } else if (e.key === 'Delete' || e.key === 'Backspace' || e.key === 'Home' || e.key === '0') {
            e.preventDefault()
            e.stopPropagation()
            store().setColumnWidth(part.id, wKey, null)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            api.toPage()
          }
        }}
      >
        <span className={styles.colResizeBar} aria-hidden="true" />
      </span>
    )
  }

  /** The small chevron at a header's right: its menu's button. */
  const menuButton = (key: string, name: string) => (
    <button
      type="button"
      className={styles.headMenu}
      tabIndex={-1}
      aria-label={`Column ${name}`}
      aria-haspopup="menu"
      data-map-control=""
      onMouseDown={(e) => { if (!api.isPanningTool()) e.preventDefault() }}
      onClick={(e) => {
        if (api.isPanningTool() || suppressHeadClick.current) return
        e.stopPropagation()
        if (e.detail > 1) return
        openColumnMenu(key, e.currentTarget.closest('th') ?? e.currentTarget)
      }}
    >
      <ChevronDownIcon size={10} />
    </button>
  )

  /** The header of Item, Start or End: its name, menu (sorts + width), and resize handle. */
  const fixedHead = (key: string, name: string) => {
    const w = effectiveWidth(key)
    return (
      <th
        className={`${styles.head} ${styles.menuHead} ${key === ITEM ? '' : styles.dateHead}`}
        style={colWidthStyle(w)}
        scope="col"
        data-grid-head={key}
        data-col-sized={w !== undefined ? '' : undefined}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          openColumnMenu(key, e.currentTarget)
        }}
        onMouseDown={(e) => { if (!api.isPanningTool()) e.preventDefault() }}
        onClick={(e) => {
          if (api.isPanningTool() || suppressHeadClick.current) return
          openColumnMenu(key, e.currentTarget)
        }}
      >
        <span className={styles.headInner}>
          <span className={styles.headName}>{name}</span>
          {menuButton(key, name)}
        </span>
        {resizeHandle(key, name)}
      </th>
    )
  }

  /** The list of the cell whose options are open: an entry per option, the cell's own checked. */
  const optionColumn = optionMenu ? columnOf(optionMenu.col) : undefined
  const optionNode = optionMenu ? rows.some((r) => r.id === optionMenu.row) ? nodeNow(optionMenu.row) : undefined : undefined
  const optionEntries = (): MenuEntry[] => {
    if (!optionMenu || !optionColumn || !optionNode) return []
    const { row, col } = optionMenu
    const held = optionIndex(optionColumn, optionNode.cells?.[optionColumn.id] ?? '')
    return (optionColumn.options ?? []).map((option, i) => ({
      kind: 'item',
      label: option,
      radio: true,
      checked: i === held,
      onSelect: () => { write(row, col, option) },
    }))
  }

  /** A cell of `node`'s row under `col` (Start, End or an added column), selected, typed in and drawn. */
  const cellOf = (node: MapNode, col: string, heading: boolean) => {
    const typing = edit?.row === node.id && edit.col === col ? edit : null
    const date = col === START || col === END
    const locked = date && node.taskId !== undefined
    const value = date ? null : values.cell(node.id, col.slice(2))
    const text = date ? ownText(node, col, datesOf(node.id)) : values.shown(node.id, col.slice(2))
    const fault = value?.kind === 'fault' ? value.reason : undefined
    const number = value?.kind === 'text' ? value.number !== null : value?.kind === 'result' && value.value !== null
    const column = date ? undefined : columnOf(col)
    const tint = column ? cellColor(column, values, node.id) : null
    const w = effectiveWidth(col)
    const cellStyle: CSSProperties | undefined = tint || w !== undefined
      ? { ...(tint ? { '--cell-tint': tint } : {}), ...(colWidthStyle(w) ?? {}) } as CSSProperties
      : undefined
    return (
      <td
        key={col}
        className={[
          styles.cell,
          tint ? styles.tinted : '',
          date ? styles.dateCell : styles.textCell,
          heading ? styles.headingValue : '',
          locked ? styles.locked : '',
          typing ? styles.typing : '',
          typing?.error ? styles.invalid : '',
          number && !typing ? styles.number : '',
          value?.kind === 'result' && !heading ? styles.result : '',
        ].join(' ')}
        style={cellStyle}
        tabIndex={-1}
        aria-readonly={locked || undefined}
        aria-haspopup={column?.options !== undefined ? 'menu' : undefined}
        data-tooltip={locked ? 'The task’s dates' : typing ? typing.error : fault}
        data-grid-fault={fault !== undefined && !typing ? '' : undefined}
        data-grid-tint={tint ?? undefined}
        data-col-sized={w !== undefined ? '' : undefined}
        {...{ [GRID_CELL_ATTR]: col }}
        onKeyDown={(e) => onCellKey(e, node.id, col)}
        onDoubleClick={(e) => {
          e.stopPropagation()
          startEdit(node.id, col, null)
        }}
      >
        {typing ? (
          <MapFormulaField
            inputRef={inputRef}
            className={styles.input}
            columns={date ? NO_COLUMNS : columns}
            value={typing.draft}
            maxLength={date ? undefined : MAP_CELL_MAX}
            aria-label={`${col === START ? 'Start' : col === END ? 'End' : (column?.name ?? 'Cell')} of ${node.text || (heading ? 'box' : 'item')}`}
            aria-invalid={typing.error ? true : undefined}
            placeholder={date ? '2w, fri or 1/18' : undefined}
            onChange={(e) => setEdit({ ...typing, draft: e.target.value, error: undefined })}
            onKeyDown={(e) => onInputKey(e, node.id, col)}
            onBlur={() => {
              const cur = editRef.current
              if (!cur || cur.row !== node.id || cur.col !== col) return
              // A date that doesn't read is put back as the cell is left.
              if (!commit()) setEdit(null)
            }}
          />
        ) : fault !== undefined ? (
          <span className={styles.fault} role="img" aria-label={`Formula error: ${fault}`}><WarningIcon size={12} /></span>
        ) : (
          <span className={styles.text}>{text}</span>
        )}
      </td>
    )
  }

  return (
    <>
      <table
        ref={tableRef}
        className={styles.grid}
        {...{ [GRID_ATTR]: part.id, [STACK_ATTR]: part.id }}
      >
        <thead>
          <tr className={styles.headRow}>
            {fixedHead(ITEM, 'Item')}
            {fixedHead(START, 'Start')}
            {fixedHead(END, 'End')}
            {columns.map((c) => {
              const key = columnKey(c.id)
              const w = effectiveWidth(key)
              return (
                <th
                  key={c.id}
                  className={`${styles.head} ${styles.menuHead} ${styles.addedHead}`}
                  style={colWidthStyle(w)}
                  scope="col"
                  data-grid-column={c.id}
                  data-col-sized={w !== undefined ? '' : undefined}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    openColumnMenu(key, e.currentTarget)
                  }}
                  // A click anywhere on the header opens its menu; a double-click renames it (the second click opens nothing).
                  onMouseDown={(e) => { if (naming?.id !== c.id && !api.isPanningTool()) e.preventDefault() }}
                  onClick={(e) => {
                    if (naming?.id === c.id || e.detail > 1 || api.isPanningTool() || suppressHeadClick.current) return
                    openColumnMenu(key, e.currentTarget)
                  }}
                  onDoubleClick={(e) => {
                    if (api.isPanningTool()) return
                    e.stopPropagation()
                    setColMenu(null)
                    setNaming({ id: c.id, draft: c.name, token: ++namingSerial })
                  }}
                >
                  <span className={styles.headInner}>
                    {naming?.id === c.id ? (
                      <input
                        ref={nameRef}
                        className={styles.nameInput}
                        value={naming.draft}
                        aria-label="Column name"
                        maxLength={MAP_COLUMN_NAME_MAX}
                        onChange={(e) => setNaming({ ...naming, draft: e.target.value })}
                        onKeyDown={(e) => {
                          e.stopPropagation()
                          if (e.key === 'Enter' || e.key === 'Tab') {
                            e.preventDefault()
                            finishNaming(e.currentTarget, true)
                            api.toPage()
                          } else if (e.key === 'Escape') {
                            e.preventDefault()
                            finishNaming(e.currentTarget, false)
                            api.toPage()
                          }
                        }}
                        onBlur={(e) => finishNaming(e.currentTarget, true)}
                      />
                    ) : (
                      <>
                        <span className={styles.headName}>{c.name}</span>
                        {c.formula !== undefined && <span className={styles.fx} data-grid-fx="" data-tooltip={c.formula}>fx</span>}
                      </>
                    )}
                    {menuButton(key, c.name)}
                  </span>
                  {resizeHandle(key, c.name)}
                </th>
              )
            })}
            <th className={styles.addHead} scope="col" data-map-control="">
              <button
                type="button"
                className={styles.add}
                tabIndex={-1}
                aria-label="Add a column"
                data-tooltip="Add a column"
                onMouseDown={(e) => e.preventDefault()}
                onClick={addColumn}
              >
                <PlusIcon size={13} />
              </button>
            </th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.child.id} className={styles.group} {...{ [CHILD_ATTR]: g.child.id }}>
            {g.rows.map((r) => (r.heading
              ? <HeadingRow key={r.node.id} row={r} maxWidth={headingMaxWidth}>{added.map((col) => cellOf(r.node, col, true))}</HeadingRow>
              : <ItemRow key={r.node.id} row={r} itemWidth={itemW}>{cols.slice(1).map((col) => cellOf(r.node, col, false))}</ItemRow>))}
          </tbody>
        ))}
      </table>
      {api.interactive && (
        <button
          type="button"
          className={styles.addRow}
          data-map-control=""
          data-grid-add-row={part.id}
          onPointerDown={(e) => { if (!api.isPanningTool()) e.stopPropagation() }}
          onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              api.toPage()
            }
          }}
          onClick={() => {
            if (api.isPanningTool()) return
            if (!commit()) return
            api.addItem(part.id)
          }}
        >
          <PlusIcon size={12} />
          <span>Add row</span>
        </button>
      )}
      {colMenu && columnEntries(colMenu.key, colMenu.head).length > 0 && (
        <MenuPopover
          point={{ x: colMenu.x, y: colMenu.y }}
          width={180}
          label="Column"
          entries={columnEntries(colMenu.key, colMenu.head)}
          restoreFocus
          closeOnScroll
          onClose={() => setColMenu(null)}
        />
      )}
      {widthPopover && (
        <MapColumnWidthPopover
          mapId={map.id}
          partId={part.id}
          colKey={widthKeyOf(widthPopover.key)}
          label={widthPopover.label}
          currentWidth={widthPopover.currentWidth}
          storedWidth={columnWidthOf(part, widthKeyOf(widthPopover.key))}
          anchor={widthPopover.anchor}
          onClose={(byKey) => {
            setWidthPopover(null)
            if (byKey) api.toPage()
          }}
        />
      )}
      {popover?.kind === 'formula' && popoverColumn && (
        <MapFormulaPopover mapId={map.id} partId={part.id} column={popoverColumn} columns={columns} anchor={popover.anchor} onClose={closePopover} />
      )}
      {popover?.kind === 'options' && popoverColumn && (
        <MapOptionsPopover mapId={map.id} partId={part.id} column={popoverColumn} anchor={popover.anchor} onClose={closePopover} />
      )}
      {popover?.kind === 'colors' && popoverColumn && (
        <MapColorRulesPopover mapId={map.id} partId={part.id} column={popoverColumn} numbers={values.items.some((id) => values.number(id, popoverColumn.id) !== null)} anchor={popover.anchor} onClose={closePopover} />
      )}
      {optionMenu && optionColumn && optionNode && (
        <CellOptions
          label={`${optionColumn.name} of ${optionNode.text || (optionNode.role === 'part' ? 'box' : 'item')}`}
          point={optionMenu.point}
          entries={optionEntries()}
          typed={optionMenu.typed}
          onClear={() => {
            write(optionMenu.row, optionMenu.col, '')
            setOptionMenu(null)
          }}
          onClose={() => setOptionMenu(null)}
        />
      )}
    </>
  )
}

/**
 * The list of a cell in a column with options: the app's menu under the
 * cell, the cell's own option checked and focused. Opened by typing, the
 * first option that starts with the key has the focus instead (the menu's
 * own type-ahead goes on from there). Delete or Backspace clears the cell.
 * The focus goes back to the cell however it closes.
 */
function CellOptions({ label, point, entries, typed, onClear, onClose }: {
  label: string
  point: ReturnType<typeof pointBelow>
  entries: readonly MenuEntry[]
  typed: string | null
  onClear: () => void
  onClose: () => void
}) {
  // After the menu's own first focus (a child's effect runs before this one).
  useEffect(() => {
    if (!typed) return
    const menu = Array.from(document.querySelectorAll('[role="menu"]')).find((m) => m.getAttribute('aria-label') === label)
    const hit = Array.from(menu?.querySelectorAll<HTMLElement>('button[data-menu-label]') ?? [])
      .find((b) => (b.dataset.menuLabel ?? '').toLowerCase().startsWith(typed.toLowerCase()))
    hit?.focus()
  }, [typed, label])
  return (
    // The menu is drawn on the page's top layer; its keys still come up through here.
    <span
      hidden
      onKeyDown={(e) => {
        if ((e.key !== 'Delete' && e.key !== 'Backspace') || !plain(e)) return
        e.preventDefault()
        e.stopPropagation()
        onClear()
      }}
    >
      <MenuPopover point={point} label={label} entries={entries} focusChecked restoreFocus closeOnScroll onClose={onClose} />
    </span>
  )
}

/** An item's row: its Item cell (the list's line, indented by depth) and its cells. */
function ItemRow({ row, itemWidth, children }: { row: GridRow; itemWidth: number | undefined; children: ReactNode }) {
  const { kids, editing, lifted, tasks, marked, picked } = useCanvas()
  const { node, depth, step, hasChildren } = row
  const cls = [canvasStyles.item, styles.item, editing?.id === node.id ? canvasStyles.editing : '', marked === node.id ? canvasStyles.marked : ''].join(' ')
  return (
    <tr
      className={`${styles.row} ${picked.has(node.id) ? styles.picked : ''} ${lifted.has(node.id) ? canvasStyles.ghosted : ''}`}
      {...{ [GRID_ROW_ATTR]: node.id, [PICKED_ATTR]: picked.has(node.id) ? '' : undefined }}
    >
      <td className={styles.itemCell} style={colWidthStyle(itemWidth)} data-col-sized={itemWidth !== undefined ? '' : undefined}>
        <div
          className={cls}
          style={{ paddingLeft: 4 + depth * 18 }}
          {...{ [GRAB_ATTR]: node.id, [NODE_ATTR]: node.id, [TASK_ATTR]: tasks.get(node.id)?.id }}
          {...taskLineProps(tasks.get(node.id))}
          data-canvas-item={node.id}
        >
          {hasChildren && <Chevron node={node} has />}
          {step !== undefined && <span className={canvasStyles.step} data-canvas-step="">{step}</span>}
          <Lead node={node} dot={!hasChildren} />
          <Words node={node} placeholder="Item" label="Item" />
          {node.folded && hasChildren && <span className={canvasStyles.count} data-canvas-count="">{countUnder(kids, node.id)}</span>}
          <NotesButton node={node} />
        </div>
      </td>
      {children}
    </tr>
  )
}

/**
 * A part inside the grid: its title as a heading row under Item, Start and End (dropping onto it puts a node
 * at its end), then its cells under the added columns.
 */
function HeadingRow({ row, maxWidth, children }: { row: GridRow; maxWidth: number | undefined; children: ReactNode }) {
  const { kids, editing, lifted, marked, picked } = useCanvas()
  const { node, depth, step, hasChildren } = row
  const cls = [styles.heading, editing?.id === node.id ? canvasStyles.editing : '', marked === node.id ? styles.headingMarked : ''].join(' ')
  return (
    <tr
      className={`${styles.headingRow} ${picked.has(node.id) ? styles.picked : ''} ${lifted.has(node.id) ? canvasStyles.ghosted : ''}`}
      data-grid-heading={node.id}
      {...{ [GRID_ROW_ATTR]: node.id, [PICKED_ATTR]: picked.has(node.id) ? '' : undefined }}
    >
      <td colSpan={3} className={styles.headingCell}>
        <div className={cls} style={{ paddingLeft: 4 + depth * 18, ...(maxWidth !== undefined ? { maxWidth } : {}) }} {...{ [GRAB_ATTR]: node.id, [NODE_ATTR]: node.id, [BOX_ATTR]: node.id }}>
          <Chevron node={node} has={hasChildren} />
          {step !== undefined && <span className={canvasStyles.step}>{step}</span>}
          <KindButton node={node} dot={false} />
          <Words node={node} placeholder="Box" label="Box" />
          {node.folded && hasChildren && <span className={canvasStyles.count} data-canvas-count="">{countUnder(kids, node.id)}</span>}
          <NotesButton node={node} />
        </div>
      </td>
      {children}
    </tr>
  )
}
