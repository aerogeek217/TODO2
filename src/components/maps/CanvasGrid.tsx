import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { DEFAULT_COLUMN_NAME, MAP_CELL_MAX, MAP_COLUMN_NAME_MAX, MAP_GRID_COL_WIDTH_MAX, type MapGridColumn, type MapNode } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useUndoStore } from '../../stores/undo-store'
import { columnTemplateFault, extractColumnTemplate } from '../../utils/maps/map-duplicate'
import { parseFollowupInput } from '../../utils/followup'
import { registerModuleReset } from '../../utils/module-reset'
import { DATE_TEXT_HINT, dayOf, keyOf, rowDay } from '../../utils/maps/map-dates'
import { useSettingsStore } from '../../stores/settings-store'
import { startOfDay } from '../../utils/date'
import { formatShortcut } from '../../utils/platform'
import { gridValues, isFormulaOverride, previewCellFormula } from '../../utils/maps/map-cells'
import { cellColor } from '../../utils/maps/map-colors'
import { formatColumnRef, formulaSuggestions, insertFormulaRef, isFormula, type FormulaSuggestion } from '../../utils/maps/map-formula'
import {
  clampColumnWidth,
  columnFormulaReferences,
  columnWidthMin,
  columnWidthOf,
  columnsOf,
  dateColumnsOf,
  hiddenColumnRuns,
  hideableColumnName,
  shownColumnsOf,
  type HideableColumnKey,
  fixedColumnName,
  gridGroups,
  optionIndex,
  type ColumnFormulaReference,
  type GridColumnWidthKey,
  type GridRow,
} from '../../utils/maps/map-grid'
import {
  MAP_CELLS_MIME,
  buildRangeCopy,
  isMultiCellRange,
  matchCopiedCells,
  normalizeRange,
  rangeContains,
  rangeDimensions,
  rememberCopiedCells,
  validateBulkClear,
  validateBulkFill,
  validateBulkPaste,
  validateBulkRestoreFormula,
  type CellCoord,
  type CellRange,
  type VisibleGridRow,
} from '../../utils/maps/map-grid-bulk'
import type { GridSortBy } from '../../utils/maps/map-sort'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { usePopoverFocus } from '../shared/use-popover-focus'
import { Dialog, DialogActions } from '../shared/Dialog'
import { MenuPopover, type MenuEntry } from '../shared/MenuPopover'
import { pointBelow } from '../shared/filters/popover-point'
import { ChevronDownIcon, PlusIcon, TrashIcon, WarningIcon } from '../shared/icons'
import { StatusIcon } from '../shared/StatusIcon'
import { FollowupDateButton } from '../shared/followup/FollowupDateButton'
import { Chevron, KindButton, Lead, NotesButton, Words } from './CanvasNodes'
import { MapColorRulesPopover } from './MapColorRulesPopover'
import { MapColumnWidthPopover } from './MapColumnWidthPopover'
import { MapFormulaAssist } from './MapFormulaAssist'
import { MapFormulaField } from './MapFormulaField'
import { MapFormulaPopover } from './MapFormulaPopover'
import { MapOptionsPopover } from './MapOptionsPopover'
import { countUnder } from './canvas-shape'
import { taskLineProps } from './map-task'
import {
  BOX_ATTR,
  CANVAS_ATTR,
  CANVAS_FRAME_EVENT,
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
  pressPans,
  useCanvas,
} from './canvas-context'
import canvasStyles from './MapCanvas.module.css'
import dialogStyles from './MapDialogs.module.css'
import styles from './MapGrid.module.css'

/** The Item column: the item's words, with the list's keys (`MapCanvas`'s field). */
const ITEM = 'item'
const START = 'start'
const END = 'end'
const columnKey = (id: string) => `c:${id}`
const widthKeyOf = (key: string): GridColumnWidthKey => (key === ITEM || key === START || key === END ? key : { columnId: key.slice(2) })
const colWidthStyle = (w: number | undefined): CSSProperties | undefined => (w === undefined ? undefined : { width: w, minWidth: w, maxWidth: w })

/** Numbers each request to name a column (a fresh `token` selects its name again). */
let namingSerial = 0
registerModuleReset(() => { namingSerial = 0 })

const plain = (e: ReactKeyboardEvent) => !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
const shiftOnly = (e: ReactKeyboardEvent) => e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey

/** A date cell names no columns. */
const NO_COLUMNS: readonly MapGridColumn[] = []

/** The formula assist's gap to its cell, and to the window's edge, in px. */
const ASSIST_GAP = 4
const ASSIST_EDGE = 8

/** Opens the browser's date picker of a date cell being typed in (its calendar button's own hidden input). */
function openDatePicker(cell: Element | null): void {
  const picker = cell?.querySelector<HTMLInputElement>('input[type="date"]')
  if (!picker) return
  try {
    if (typeof picker.showPicker === 'function') picker.showPicker()
    else picker.focus()
  } catch {
    picker.focus()
  }
}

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
  heading: boolean
  anchor: HTMLElement | null
  draft: string
  initial: string
  replace: boolean
  caret: number
  activeIdx: number
  navigated: boolean
  suggestionsHidden: boolean
  error?: string
  /** A date cell opened by its calendar button (or Alt+↓): the browser's date picker opens with it. */
  pick?: boolean
}

/**
 * A part shown as a grid on the canvas (the part's box keeps its title): a
 * header row — Item, Start, End, the part's added columns (each resizable), a
 * quiet + that adds one — rows in reading order, and a quiet keyboard-accessible
 * `+ Add row` control. Supports formula editing with live previews, suggestions,
 * header-click reference insertion, override indicators and restore, safe
 * referenced-column removal, and rectangular bulk selection, fill, clear,
 * option assignment, and TSV/Maps copy-paste.
 */
export function CanvasGrid({ part }: { part: MapNode }) {
  const { map, kids, api, dates } = useCanvas()
  const groups = useMemo(() => gridGroups(kids, part), [kids, part])
  const columns = columnsOf(part)
  /** The added columns drawn: those the table does not leave out. */
  const shown = useMemo(() => shownColumnsOf({ columns }), [columns])
  /** The added columns' cells, then an item's: Item, Start, End and those. A heading row has Item and the added ones. */
  const added = useMemo(() => shown.map((c) => columnKey(c.id)), [shown])
  /** The columns left out, in runs, each with the drawn column it comes before (null: after the last). */
  const hiddenRuns = useMemo(() => hiddenColumnRuns({ columns: part.columns, hiddenColumns: part.hiddenColumns }), [part.columns, part.hiddenColumns])
  const hiddenKeys = hiddenRuns.flatMap((r) => r.keys)
  /** The date columns this table draws: Start and End, but for those it leaves out. */
  const hidden = part.hiddenColumns
  const dateCols = useMemo(() => dateColumnsOf({ hiddenColumns: hidden }), [hidden])
  const cols = useMemo(() => [ITEM, ...dateCols, ...added], [dateCols, added])
  /** Data columns that participate in rectangular range selection (Start, End, added). */
  const dataCols = useMemo(() => [...dateCols, ...added], [dateCols, added])
  /** What Item, Start and End are called here. */
  const fixedName = (key: string) => fixedColumnName(part, key === START ? 'start' : key === END ? 'end' : 'item')
  const colsOf = (heading: boolean) => (heading ? [ITEM, ...added] : cols)
  /** Visible rows in reading order (excluding folded descendants). */
  const rows = useMemo<VisibleGridRow[]>(
    () => groups.flatMap((g) => g.rows).map((r) => ({ id: r.node.id, node: r.node, heading: r.heading })),
    [groups],
  )
  /** What each added column's cell shows: its text, or a formula's result. */
  const values = useMemo(() => gridValues(kids, part), [kids, part])
  const [edit, setEditState] = useState<CellEdit | null>(null)
  const editRef = useRef<CellEdit | null>(null)
  const pendingCellCaret = useRef<number | null>(null)
  const setEdit = (next: CellEdit | null) => {
    editRef.current = next
    setEditState(next)
  }
  /** Rectangular cell range selection over visible `rows` and `dataCols`. */
  const [rawRange, setRangeState] = useState<CellRange | null>(null)
  const rangeRef = useRef<CellRange | null>(null)
  const setRange = useCallback((next: CellRange | null) => {
    rangeRef.current = next
    setRangeState(next)
  }, [])
  const draggingRangeRef = useRef<{ pointerId: number; anchor: CellCoord; moved: boolean } | null>(null)
  const [rangeMenu, setRangeMenu] = useState<{ x: number; y: number } | null>(null)
  const [bulkFill, setBulkFill] = useState<{ anchor: HTMLElement; draft: string; error?: string } | null>(null)
  const [bulkOptionMenu, setBulkOptionMenu] = useState<{ column: MapGridColumn; point: ReturnType<typeof pointBelow>; typed: string | null } | null>(null)
  /** A column being named in its header: an added column's id, or Item, Start or End's key (`token` changes with each request, so its name is selected again). */
  const [naming, setNaming] = useState<{ id: string; draft: string; token: number } | null>(null)
  /** A column's menu, open under its header (`head`): `key` is Item, Start, End or an added column's cell key. */
  const [colMenu, setColMenu] = useState<{ key: string; head: HTMLElement; x: number; y: number } | null>(null)
  /** The column whose formula, options or color rules are open in a popover under its header. */
  const [popover, setPopover] = useState<{ kind: 'formula' | 'options' | 'colors'; id: string; anchor: HTMLElement } | null>(null)
  /** Confirmation dialog before removing a column referenced by formulas. */
  const [removeConfirm, setRemoveConfirm] = useState<{ column: MapGridColumn; refs: ColumnFormulaReference[] } | null>(null)
  const cancelRemoveRef = useRef<HTMLButtonElement>(null)
  /** Callback registered by `MapFormulaPopover` so header clicks insert escaped refs. */
  const popoverInsertRef = useRef<((col: MapGridColumn) => void) | null>(null)
  const registerPopoverInsert = useCallback((fn: ((col: MapGridColumn) => void) | null) => {
    popoverInsertRef.current = fn
  }, [])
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

  // Clamp selection range to current visible rows and data columns.
  const range = useMemo<CellRange | null>(() => {
    if (!rawRange || rows.length === 0 || dataCols.length === 0) return null
    const clampR = (r: number) => Math.max(0, Math.min(rows.length - 1, r))
    const clampC = (c: number) => Math.max(0, Math.min(dataCols.length - 1, c))
    return {
      anchor: { rowIndex: clampR(rawRange.anchor.rowIndex), colIndex: clampC(rawRange.anchor.colIndex) },
      focus: { rowIndex: clampR(rawRange.focus.rowIndex), colIndex: clampC(rawRange.focus.colIndex) },
    }
  }, [rawRange, rows.length, dataCols.length])
  const multiRange = isMultiCellRange(range) ? range : null
  useLayoutEffect(() => { rangeRef.current = range }, [range])

  /** Effective width (preview while dragging, else persisted, else undefined for auto). */
  const effectiveWidth = (key: string): number | undefined => {
    if (resizePreview?.key === key) return resizePreview.width
    return columnWidthOf(part, widthKeyOf(key))
  }
  const itemW = effectiveWidth(ITEM)
  const startW = effectiveWidth(START)
  const endW = effectiveWidth(END)
  const headingMaxWidth = itemW !== undefined || startW !== undefined || endW !== undefined
    ? (itemW ?? 340) + (dateCols.includes(START) ? startW ?? 64 : 0) + (dateCols.includes(END) ? endW ?? 64 : 0)
    : undefined

  /** Whether a formula is currently being composed (column formula popover or cell formula starting with `=`). */
  const composingFormula = popover?.kind === 'formula' || (edit !== null && edit.col.startsWith('c:') && isFormula(edit.draft))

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

  // Track pointer drag for rectangular cell selection inside this table.
  const rowsRef = useRef(rows)
  const dataColsRef = useRef(dataCols)
  useLayoutEffect(() => {
    rowsRef.current = rows
    dataColsRef.current = dataCols
  })
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = draggingRangeRef.current
      if (!d || d.pointerId !== e.pointerId) return
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(`td[${GRID_CELL_ATTR}]`)
      if (!el || !tableRef.current?.contains(el)) return
      const rowId = el.closest('tr')?.getAttribute(GRID_ROW_ATTR)
      const colKey = el.getAttribute(GRID_CELL_ATTR)
      if (!rowId || !colKey) return
      const rowIndex = rowsRef.current.findIndex((r) => r.id === rowId)
      const colIndex = dataColsRef.current.indexOf(colKey)
      if (rowIndex < 0 || colIndex < 0) return
      if (rowIndex !== d.anchor.rowIndex || colIndex !== d.anchor.colIndex) {
        d.moved = true
        e.preventDefault()
      }
      setRange({ anchor: d.anchor, focus: { rowIndex, colIndex } })
    }
    const onUp = (e: PointerEvent) => {
      const d = draggingRangeRef.current
      if (!d || d.pointerId !== e.pointerId) return
      draggingRangeRef.current = null
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [setRange])

  // A cell opened for typing takes the caret at its end.
  const editKey = edit ? `${edit.row}|${edit.col}` : null
  useLayoutEffect(() => {
    const input = inputRef.current
    if (!editKey || !input) return
    input.focus({ preventScroll: true })
    input.setSelectionRange(input.value.length, input.value.length)
  }, [editKey])

  // A date cell opened by its calendar button: the browser's date picker opens with it (the click is still the
  // user's own, which the browser asks for).
  const pickKey = edit?.pick ? editKey : null
  useLayoutEffect(() => {
    if (pickKey) openDatePicker(inputRef.current?.closest('td') ?? null)
  }, [pickKey])

  // After inserting a formula suggestion or clicked header reference into the cell input, restore caret.
  useLayoutEffect(() => {
    const pos = pendingCellCaret.current
    const input = inputRef.current
    if (pos === null || !input) return
    pendingCellCaret.current = null
    input.focus({ preventScroll: true })
    input.setSelectionRange(pos, pos)
  }, [edit?.draft])

  // A press outside an open menu closes it. The canvas holds back a press's default, so the `mousedown` the
  // menu's own outside-click listens for may never come: the press itself is heard.
  const menuOpen = colMenu !== null || optionMenu !== null || rangeMenu !== null || bulkOptionMenu !== null
  useEffect(() => {
    if (!menuOpen) return
    const onPress = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('[role="menu"]')) return
      setColMenu(null)
      setOptionMenu(null)
      setRangeMenu(null)
      setBulkOptionMenu(null)
    }
    document.addEventListener('pointerdown', onPress, true)
    return () => document.removeEventListener('pointerdown', onPress, true)
  }, [menuOpen])

  // Clear rectangular range when user clicks completely outside this table and its bulk controls.
  useEffect(() => {
    if (!range) return
    const onPress = (e: PointerEvent) => {
      if (!(e.target instanceof Element)) return
      if (tableRef.current?.contains(e.target)) return
      if (e.target.closest('[data-grid-bulk-bar], [role="menu"], [data-anchored-picker], [role="dialog"]')) return
      setRange(null)
    }
    document.addEventListener('pointerdown', onPress, true)
    return () => document.removeEventListener('pointerdown', onPress, true)
  }, [range, setRange])

  // A column being named has its name selected, so typing names it.
  const namingToken = naming?.token ?? null
  useLayoutEffect(() => {
    if (namingToken === null) return
    nameRef.current?.focus({ preventScroll: true })
    nameRef.current?.select()
  }, [namingToken])

  /** Looks up the `(rowIndex, colIndex)` of a data cell (`Start`, `End`, or added column). */
  const coordOf = (rowId: string, col: string): CellCoord | null => {
    const rowIndex = rows.findIndex((r) => r.id === rowId)
    const colIndex = dataCols.indexOf(col)
    return rowIndex >= 0 && colIndex >= 0 ? { rowIndex, colIndex } : null
  }

  /** Finds a cell DOM element inside this table. */
  const cellElOf = (rowId: string, col: string): HTMLElement | null => {
    const q = (v: string) => v.replace(/["\\]/g, '\\$&')
    return tableRef.current?.querySelector<HTMLElement>(`tr[${GRID_ROW_ATTR}="${q(rowId)}"] > td[${GRID_CELL_ATTR}="${q(col)}"]`) ?? null
  }

  /** Selects the cell of row `row` in column `col` (the Item column: the caret in the item's words). */
  const select = (row: string, col: string) => {
    if (col === ITEM) {
      setRange(null)
      api.editWords(row, 'end')
    } else {
      const coord = coordOf(row, col)
      if (coord) setRange({ anchor: coord, focus: coord })
      focusGridCell(tableRef.current, row, col)
    }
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
  const ownText = (node: MapNode, col: string, datesVal: { start: string; end?: string } | undefined): string => {
    if (col === START) return datesVal ? rowDay(datesVal.start, today, rowMode) : ''
    if (col === END) return datesVal?.end ? rowDay(datesVal.end, today, rowMode) : ''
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
      setEdit({ ...e, error: DATE_TEXT_HINT })
      return false
    }
    setEdit(null)
    return true
  }

  /** The added column a cell key names. */
  const columnOf = (col: string) => columns.find((c) => columnKey(c.id) === col)

  const startEdit = (row: string, col: string, typed: string | null, pick = false) => {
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
    const draft = typed ?? initial
    setEdit({
      row,
      col,
      heading: node.role === 'part',
      anchor: cellElOf(row, col),
      draft,
      initial,
      replace: typed !== null,
      caret: draft.length,
      activeIdx: 0,
      navigated: false,
      suggestionsHidden: false,
      ...(pick ? { pick: true } : {}),
    })
  }

  /** A day picked from the calendar for date cell `col` of `row`: written as a typed one is, the cell selected again. */
  const pickCellDate = (row: string, col: string, date: Date | null) => {
    const node = nodeNow(row)
    setEdit(null)
    if (node) {
      const key = date ? keyOf(date) : null
      store().setNodeDates(row, col === START ? key : (node.start ?? null), col === END ? key : (node.end ?? null))
    }
    focusGridCell(tableRef.current, row, col)
  }

  // ── Formula assist for active cell editor ─────────────────────────────

  const cellCompletion = useMemo(() => {
    if (!edit || !edit.col.startsWith('c:') || edit.suggestionsHidden) return null
    return formulaSuggestions(edit.draft, edit.caret, columns, {
      excludeColumnId: edit.heading ? undefined : edit.col.slice(2),
    })
  }, [edit, columns])

  const cellPreview = useMemo(() => {
    if (!edit || !edit.col.startsWith('c:')) return null
    return previewCellFormula(kids, part, edit.row, edit.col.slice(2), edit.draft)
  }, [edit, kids, part])

  const cellEditOverride = useMemo(() => {
    if (!edit || edit.heading || !edit.col.startsWith('c:')) return null
    const rowNode = rows.find((r) => r.id === edit.row)?.node
    return rowNode ? isFormulaOverride(part, rowNode, edit.col.slice(2)) : null
  }, [edit, part, rows])

  const applyCellSuggestion = (item: FormulaSuggestion) => {
    const cur = editRef.current
    if (!cur || !cellCompletion) return
    const next = cur.draft.slice(0, cellCompletion.replaceStart) + item.insert + cur.draft.slice(cellCompletion.replaceEnd)
    const nextPos = cellCompletion.replaceStart + item.insert.length
    pendingCellCaret.current = nextPos
    setEdit({ ...cur, draft: next, caret: nextPos, activeIdx: 0, navigated: false, suggestionsHidden: false, error: undefined })
  }

  /** Inserts an escaped column reference into whichever formula editor is active (column popover or cell editor). */
  const insertHeaderIntoFormula = (col: MapGridColumn) => {
    if (popover?.kind === 'formula') {
      popoverInsertRef.current?.(col)
      return
    }
    const cur = editRef.current
    if (!cur || !cur.col.startsWith('c:') || !isFormula(cur.draft)) return
    const input = inputRef.current
    const s = input?.selectionStart ?? cur.draft.length
    const e = input?.selectionEnd ?? cur.draft.length
    const ref = formatColumnRef(col, columns)
    const next = insertFormulaRef(cur.draft, s, e, ref)
    pendingCellCaret.current = next.caret
    setEdit({ ...cur, draft: next.value, caret: next.caret, activeIdx: 0, navigated: false, suggestionsHidden: false, error: undefined })
  }

  // ── Bulk range operations ─────────────────────────────────────────────

  /** If `r` spans a single column that has options, returns that column. */
  const singleOptionsCol = (r: CellRange): MapGridColumn | null => {
    const norm = normalizeRange(r)
    if (norm.c0 !== norm.c1) return null
    const colKey = dataCols[norm.c0]
    if (!colKey?.startsWith('c:')) return null
    const col = columnOf(colKey)
    return col?.options !== undefined ? col : null
  }

  /** True if any cell in `r` overrides a column formula. */
  const rangeHasOverride = (r: CellRange): boolean => {
    const norm = normalizeRange(r)
    for (let ri = norm.r0; ri <= norm.r1; ri++) {
      const row = rows[ri]
      if (!row || row.heading) continue
      for (let ci = norm.c0; ci <= norm.c1; ci++) {
        const col = dataCols[ci]
        if (col?.startsWith('c:') && isFormulaOverride(part, row.node, col.slice(2)) !== null) return true
      }
    }
    return false
  }

  const runBulkClear = (r: CellRange) => {
    const plan = validateBulkClear(part, rows, dataCols, r)
    if (!plan.ok) {
      useUndoStore.getState().notify(plan.error)
      return
    }
    if (plan.edits.length === 0) return
    store().applyBulkCells(`Cleared ${plan.cellCount === 1 ? '1 cell' : `${plan.cellCount} cells`}`, plan.edits)
  }

  const runBulkRestore = (r: CellRange) => {
    const plan = validateBulkRestoreFormula(part, rows, dataCols, r)
    if (!plan.ok) {
      useUndoStore.getState().notify(plan.error)
      return
    }
    if (plan.edits.length === 0) return
    store().applyBulkCells(`Restored column formula on ${plan.cellCount === 1 ? '1 cell' : `${plan.cellCount} cells`}`, plan.edits)
  }

  const runBulkOption = (r: CellRange, option: string) => {
    const plan = validateBulkFill(part, rows, dataCols, r, option)
    if (!plan.ok) {
      useUndoStore.getState().notify(plan.error)
      return
    }
    if (plan.edits.length === 0) return
    store().applyBulkCells(`Set “${option}” on ${plan.rowCount === 1 ? '1 row' : `${plan.rowCount} rows`}`, plan.edits)
  }

  const copyRangeToClipboard = (r: CellRange) => {
    const payload = buildRangeCopy(rows, dataCols, r, values, dates, today, rowMode)
    rememberCopiedCells(payload)
    const clip = navigator.clipboard
    if (clip?.writeText) {
      void clip.writeText(payload.tsv).then(
        () => useUndoStore.getState().notify(`Copied ${rangeDimensions(r).cells === 1 ? '1 cell' : `${rangeDimensions(r).cells} cells`}`),
        () => useUndoStore.getState().notify('Couldn’t copy: the browser didn’t allow access to the clipboard.'),
      )
    }
  }

  const openBulkFillFor = (r: CellRange, initial = '') => {
    const anchorRow = rows[r.anchor.rowIndex]
    const anchorCol = dataCols[r.anchor.colIndex]
    const anchorEl = (anchorRow && anchorCol ? cellElOf(anchorRow.id, anchorCol) : null) ?? tableRef.current
    if (!anchorEl) return
    setBulkFill({ anchor: anchorEl, draft: initial })
  }

  /** Closes Fill…. From inside it (filled, Esc, Cancel) the focus goes back to the cell it was opened on, the range still selected. */
  const closeBulkFill = (byKey: boolean) => {
    const opener = bulkFill?.anchor
    setBulkFill(null)
    if (!byKey) return
    if (opener?.isConnected && opener.matches('td')) opener.focus({ preventScroll: true })
    else api.toPage()
  }

  const rangeHandlers = useRef<{ fill: typeof openBulkFillFor } | null>(null)
  useLayoutEffect(() => { rangeHandlers.current = { fill: openBulkFillFor } })
  const [rangeApi] = useState(() => ({ fill: (r: CellRange) => rangeHandlers.current?.fill(r) }))

  const openBulkOptionsFor = (r: CellRange, col: MapGridColumn, typed: string | null) => {
    const anchorRow = rows[r.anchor.rowIndex]
    const anchorCol = dataCols[r.anchor.colIndex]
    const anchorEl = (anchorRow && anchorCol ? cellElOf(anchorRow.id, anchorCol) : null) ?? tableRef.current
    if (!anchorEl) return
    setBulkOptionMenu({ column: col, point: pointBelow(anchorEl), typed })
  }

  const onTableCopy = (e: ReactClipboardEvent<HTMLTableElement>) => {
    const target = e.target
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return
    if (!range) return
    const payload = buildRangeCopy(rows, dataCols, range, values, dates, today, rowMode)
    rememberCopiedCells(payload)
    e.clipboardData.setData('text/plain', payload.tsv)
    e.clipboardData.setData(MAP_CELLS_MIME, JSON.stringify(payload))
    e.preventDefault()
    e.stopPropagation()
  }

  const onTablePaste = (e: ReactClipboardEvent<HTMLTableElement>) => {
    const target = e.target
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return
    if (!range) return
    e.preventDefault()
    e.stopPropagation()
    const plainText = e.clipboardData.getData('text/plain')
    const rawMime = e.clipboardData.getData(MAP_CELLS_MIME)
    const rich = matchCopiedCells(plainText, rawMime)
    const plan = validateBulkPaste(part, rows, dataCols, range, plainText, rich, new Date())
    if (!plan.ok) {
      useUndoStore.getState().notify(plan.error)
      return
    }
    if (plan.edits.length === 0) return
    store().applyBulkCells(`Pasted ${plan.cellCount === 1 ? '1 cell' : `${plan.cellCount} cells`}`, plan.edits)
  }

  const onCellKey = (e: ReactKeyboardEvent<HTMLTableCellElement>, row: string, col: string) => {
    if (e.nativeEvent.isComposing || e.target !== e.currentTarget) return
    const go = (fn: () => void) => {
      e.preventDefault()
      e.stopPropagation()
      fn()
    }
    const k = e.key
    // Shift+Arrows extend rectangular range selection over visible rows and data columns.
    const shiftArrow = shiftOnly(e) ? ARROWS[k] : undefined
    if (shiftArrow) {
      return go(() => {
        const curCoord = coordOf(row, col)
        const base = range ?? (curCoord ? { anchor: curCoord, focus: curCoord } : null)
        if (!base) return
        const nextRow = Math.max(0, Math.min(rows.length - 1, base.focus.rowIndex + shiftArrow[0]))
        const nextCol = Math.max(0, Math.min(dataCols.length - 1, base.focus.colIndex + shiftArrow[1]))
        setRange({ anchor: base.anchor, focus: { rowIndex: nextRow, colIndex: nextCol } })
        const rObj = rows[nextRow]
        const cKey = dataCols[nextCol]
        if (rObj && cKey && colsOf(rObj.heading).includes(cKey)) focusGridCell(tableRef.current, rObj.id, cKey)
      })
    }
    if (k === 'ArrowLeft' && plain(e)) return go(() => move(row, col, 0, -1))
    if (k === 'ArrowRight' && plain(e)) return go(() => move(row, col, 0, 1))
    if (k === 'ArrowUp' && plain(e)) return go(() => move(row, col, -1, 0))
    if (k === 'ArrowDown' && plain(e)) return go(() => move(row, col, 1, 0))
    if (k === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) return go(() => move(row, col, 0, e.shiftKey ? -1 : 1))
    // Alt+↓ on a date cell: its calendar, as a list opens.
    if (k === 'ArrowDown' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (col === START || col === END) && !multiRange) {
      return go(() => startEdit(row, col, null, true))
    }
    if ((k === 'Enter' || k === 'F2') && plain(e)) {
      if (multiRange) {
        const optCol = singleOptionsCol(multiRange)
        return go(() => (optCol ? openBulkOptionsFor(multiRange, optCol, null) : openBulkFillFor(multiRange)))
      }
      return go(() => startEdit(row, col, null))
    }
    if ((k === 'Delete' || k === 'Backspace') && plain(e)) {
      if (multiRange) return go(() => runBulkClear(multiRange))
      return go(() => { if (!readOnly(row, col)) write(row, col, '') })
    }
    if (k === 'Escape' && plain(e)) {
      if (multiRange) {
        return go(() => {
          const anchor = multiRange.anchor
          setRange({ anchor, focus: anchor })
          const rObj = rows[anchor.rowIndex]
          const cKey = dataCols[anchor.colIndex]
          if (rObj && cKey) focusGridCell(tableRef.current, rObj.id, cKey)
        })
      }
      return go(() => {
        setRange(null)
        api.toPage()
      })
    }
    if (k === 'ContextMenu' || (k === 'F10' && e.shiftKey)) {
      const r = e.currentTarget.getBoundingClientRect()
      if (multiRange) return go(() => setRangeMenu({ x: r.left, y: r.bottom + 4 }))
      const rowNode = nodeNow(row)
      const restoreColId = col.startsWith('c:') && rowNode && isFormulaOverride(part, rowNode, col.slice(2)) !== null ? col.slice(2) : undefined
      return go(() => api.openItemMenu(row, r.left, r.bottom + 4, restoreColId))
    }
    if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (multiRange) {
        const optCol = singleOptionsCol(multiRange)
        return go(() => (optCol ? openBulkOptionsFor(multiRange, optCol, k) : openBulkFillFor(multiRange, k)))
      }
      return go(() => startEdit(row, col, k))
    }
  }

  const onInputKey = (e: ReactKeyboardEvent<HTMLInputElement>, row: string, col: string) => {
    if (e.nativeEvent.isComposing) return
    const cur = editRef.current
    const go = (fn: () => void) => {
      e.preventDefault()
      e.stopPropagation()
      fn()
    }
    const suggestions = cellCompletion?.items ?? []
    if (e.key === 'ArrowDown' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (col === START || col === END)) {
      return go(() => openDatePicker(e.currentTarget.closest('td')))
    }
    if (suggestions.length > 0 && cur && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      return go(() => {
        const nextIdx = e.key === 'ArrowDown' ? (cur.activeIdx + 1) % suggestions.length : (cur.activeIdx - 1 + suggestions.length) % suggestions.length
        setEdit({ ...cur, activeIdx: nextIdx, navigated: true })
      })
    }
    if (cellCompletion && suggestions.length > 0 && cur && (!cellCompletion.exactColumn || cur.navigated) && e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const chosen = suggestions[Math.min(cur.activeIdx, suggestions.length - 1)]
      if (chosen) return go(() => applyCellSuggestion(chosen))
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
      if (cellCompletion && suggestions.length > 0 && cur && (!cellCompletion.exactColumn || cur.navigated)) {
        const chosen = suggestions[Math.min(cur.activeIdx, suggestions.length - 1)]
        if (chosen) return go(() => applyCellSuggestion(chosen))
      }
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
      if (cellCompletion && suggestions.length > 0 && cur && !cellCompletion.exactColumn) {
        return go(() => setEdit({ ...cur, suggestionsHidden: true }))
      }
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
    if (!keep) return
    if (naming.id === ITEM || naming.id === START || naming.id === END) store().renameFixedColumn(part.id, naming.id, naming.draft)
    else store().renameColumn(part.id, naming.id, naming.draft)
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

  const copiedColumn = useMapDialogsStore((s) => s.copiedColumn)
  /**
   * Paste column settings onto column `columnId`, or Add copied column (null): held to the rules of
   * editing a column by hand, so settings whose formula does not read here are refused, with the reason.
   */
  const takeCopiedColumn = (columnId: string | null) => {
    if (copiedColumn === null) return
    const fault = columnTemplateFault(map, part.id, columnId, copiedColumn)
    if (fault !== null) {
      useUndoStore.getState().notify(`${columnId === null ? 'Couldn’t add the copied column' : 'Couldn’t paste the column settings'}. ${fault}`)
      return
    }
    if (columnId === null) store().addColumnFromTemplate(part.id, copiedColumn)
    else store().applyColumnTemplate(part.id, columnId, copiedColumn)
  }
  /**
   * Hide column (any but Item: `null`) and the columns left out (while the table leaves any out), as in a spreadsheet:
   * one by its name; several in a submenu, each by its name, then Show all.
   */
  const hideEntries = (key: HideableColumnKey | null): MenuEntry[] => {
    const show = (keys: HideableColumnKey[]) => () => { store().setColumnsHidden(part.id, keys, false) }
    const only = hiddenKeys.length === 1 ? hiddenKeys[0] : undefined
    return [
      ...(key !== null ? [{ kind: 'item' as const, label: 'Hide column', onSelect: () => { store().setColumnsHidden(part.id, [key], true) } }] : []),
      ...(only !== undefined ? [{ kind: 'item' as const, label: `Show “${hideableColumnName(part, only)}”`, onSelect: show([only]) }] : []),
      ...(hiddenKeys.length > 1
        ? [{
          kind: 'item' as const,
          label: 'Show hidden column',
          children: [
            ...hiddenKeys.map((k): MenuEntry => ({ kind: 'item', label: hideableColumnName(part, k), onSelect: show([k]) })),
            { kind: 'separator' },
            { kind: 'item', label: `Show all ${hiddenKeys.length}`, onSelect: show(hiddenKeys) },
          ] satisfies MenuEntry[],
          childrenWidth: 200,
        }]
        : []),
    ]
  }

  /** `entries` with a separator before them (or after), none when there are none. */
  const withSeparator = (entries: MenuEntry[], side: 'before' | 'after' = 'before'): MenuEntry[] =>
    entries.length === 0 ? [] : side === 'before' ? [{ kind: 'separator' }, ...entries] : [...entries, { kind: 'separator' }]

  /** A column's menu: sorts + width controls for Item, Start and End; added column entries round them. */
  const columnEntries = (key: string, head: HTMLElement): MenuEntry[] => {
    if (key === ITEM || key === START || key === END) {
      const label = fixedName(key)
      return [
        { kind: 'item', label: 'Rename', onSelect: () => setNaming({ id: key, draft: label, token: ++namingSerial }) },
        { kind: 'separator' },
        ...sortEntries(key),
        { kind: 'separator' },
        ...widthEntries(key, label, head),
        ...withSeparator(hideEntries(key === ITEM ? null : key)),
        ...(key === ITEM && copiedColumn !== null
          ? [
            { kind: 'separator' as const },
            { kind: 'item' as const, label: `Add copied column (“${copiedColumn.name}”)`, onSelect: () => takeCopiedColumn(null) },
          ]
          : []),
      ]
    }
    const i = shown.findIndex((c) => columnKey(c.id) === key)
    const column = shown[i]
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
      ...((column.options?.length ?? 0) > 0
        ? [{ kind: 'item' as const, label: 'Create board from this column', onSelect: () => api.createBoardFromColumn(part.id, id) }]
        : []),
      { kind: 'separator' },
      { kind: 'item', label: 'Duplicate column', onSelect: () => { store().duplicateColumn(part.id, id) } },
      {
        kind: 'item',
        label: 'Copy column settings',
        onSelect: () => {
          const tpl = extractColumnTemplate(part, id)
          if (!tpl) return
          useMapDialogsStore.getState().setCopiedColumn(tpl)
          useUndoStore.getState().notify(`Copied settings from “${name}”.`)
        },
      },
      ...(copiedColumn !== null
        ? [
          { kind: 'item' as const, label: 'Paste column settings', onSelect: () => takeCopiedColumn(id) },
          { kind: 'item' as const, label: `Add copied column (“${copiedColumn.name}”)`, onSelect: () => takeCopiedColumn(null) },
        ]
        : []),
      { kind: 'separator' },
      ...sortEntries({ columnId: id }),
      { kind: 'separator' },
      ...widthEntries(key, name, head),
      { kind: 'separator' },
      { kind: 'item', label: 'Move left', disabled: i <= 0, onSelect: () => { store().moveColumn(part.id, id, -1) } },
      { kind: 'item', label: 'Move right', disabled: i >= shown.length - 1, onSelect: () => { store().moveColumn(part.id, id, 1) } },
      { kind: 'separator' },
      ...withSeparator(hideEntries({ columnId: id }), 'after'),
      {
        kind: 'item',
        label: 'Remove',
        icon: <TrashIcon />,
        danger: true,
        onSelect: () => {
          const refs = columnFormulaReferences(map, part.id, id)
          if (refs.length > 0) setRemoveConfirm({ column, refs })
          else store().removeColumn(part.id, id)
        },
      },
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
    if (e.button !== 0 || pressPans(e.currentTarget)) return
    const th = e.currentTarget.closest('th')
    if (!th) return
    e.preventDefault()
    e.stopPropagation()
    setColMenu(null)
    const startW = th.offsetWidth
    colResizeRef.current = { key, pointerId: e.pointerId, startX: e.clientX, startW, width: startW, moved: false }
    api.setColumnResizing(true)
  }

  /**
   * The width (canvas units) that shows the column `key` whole, its header and every cell, as a spreadsheet's
   * double-click fits a column: its header and cells are drawn for a moment with no width of their own and no cap on
   * an item's words (`data-grid-fitting`), the header's width is read, and all is put back before the next paint.
   */
  const fitWidth = (key: string, th: HTMLElement): number | null => {
    const table = th.closest('table')
    if (!table) return null
    const cells = key === ITEM
      ? [...table.querySelectorAll<HTMLElement>(`:scope > tbody > tr > td.${styles.itemCell}`)]
      : [...table.querySelectorAll<HTMLElement>(`:scope > tbody > tr > td[${GRID_CELL_ATTR}="${key}"]`)]
    const els = [th, ...cells]
    const saved = els.map((el) => ({ width: el.style.width, minWidth: el.style.minWidth, maxWidth: el.style.maxWidth, sized: el.hasAttribute('data-col-sized') }))
    for (const el of els) {
      el.style.width = ''
      el.style.minWidth = ''
      el.style.maxWidth = ''
      el.removeAttribute('data-col-sized')
    }
    table.setAttribute('data-grid-fitting', '')
    const width = th.offsetWidth
    table.removeAttribute('data-grid-fitting')
    els.forEach((el, i) => {
      const was = saved[i]
      if (!was) return
      el.style.width = was.width
      el.style.minWidth = was.minWidth
      el.style.maxWidth = was.maxWidth
      if (was.sized) el.setAttribute('data-col-sized', '')
    })
    return width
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
        data-tooltip="Resize · double-click to fit"
        onPointerDown={(e) => startColumnResize(key, e)}
        onMouseDown={(e) => { if (!pressPans(e.currentTarget)) e.stopPropagation() }}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          const th = e.currentTarget.closest('th')
          const fit = th ? fitWidth(key, th) : null
          if (fit !== null) store().setColumnWidth(part.id, wKey, clampColumnWidth(wKey, fit))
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

  /**
   * Where columns are left out: a small mark on the left edge of the header they come before (`before`: Start,
   * End, an added column's id, or null for the + after the last), as a spreadsheet marks hidden columns. A click
   * draws them again.
   */
  const hiddenMark = (before: string | null) => {
    if (!api.interactive) return null
    const run = hiddenRuns.find((r) => r.before === before)
    if (!run) return null
    const names = run.keys.map((k) => hideableColumnName(part, k)).join(', ')
    const label = `Show ${names}`
    return (
      <button
        type="button"
        className={styles.hiddenMark}
        tabIndex={-1}
        aria-label={label}
        data-tooltip={label}
        data-grid-hidden={run.keys.map((k) => (typeof k === 'string' ? k : k.columnId)).join(' ')}
        data-map-control=""
        onMouseDown={(e) => { if (!pressPans(e.currentTarget)) e.preventDefault() }}
        onPointerDown={(e) => { if (!pressPans(e.currentTarget)) e.stopPropagation() }}
        onClick={(e) => {
          if (pressPans(e.currentTarget)) return
          e.stopPropagation()
          store().setColumnsHidden(part.id, run.keys, false)
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <svg width="10" height="8" viewBox="0 0 10 8" aria-hidden="true"><path d="M0.5 4 3.5 1v6zM9.5 4 6.5 1v6z" fill="currentColor" /></svg>
      </button>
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
      onMouseDown={(e) => { if (!pressPans(e.currentTarget)) e.preventDefault() }}
      onClick={(e) => {
        if (pressPans(e.currentTarget) || suppressHeadClick.current) return
        e.stopPropagation()
        if (e.detail > 1) return
        openColumnMenu(key, e.currentTarget.closest('th') ?? e.currentTarget)
      }}
    >
      <ChevronDownIcon size={10} />
    </button>
  )

  /** The field a column is named in, in its header: Enter, Tab or a click elsewhere keeps the name, Esc drops it. */
  const nameField = (draft: string) => (
    <input
      ref={nameRef}
      className={styles.nameInput}
      value={draft}
      aria-label="Column name"
      maxLength={MAP_COLUMN_NAME_MAX}
      onChange={(e) => { if (naming) setNaming({ ...naming, draft: e.target.value }) }}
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
  )

  /** The header of Item, Start or End: its name (a double-click renames it), menu, and resize handle. */
  const fixedHead = (key: string) => {
    const name = fixedName(key)
    const renaming = naming?.id === key ? naming : null
    const w = effectiveWidth(key)
    return (
      <th
        key={key}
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
        onMouseDown={(e) => { if (!renaming && !pressPans(e.currentTarget)) e.preventDefault() }}
        onClick={(e) => {
          if (renaming || pressPans(e.currentTarget) || suppressHeadClick.current) return
          if (e.detail > 1) return
          openColumnMenu(key, e.currentTarget)
        }}
        onDoubleClick={(e) => {
          if (pressPans(e.currentTarget) || !api.interactive) return
          e.stopPropagation()
          setColMenu(null)
          setNaming({ id: key, draft: name, token: ++namingSerial })
        }}
      >
        <span className={styles.headInner}>
          {renaming ? nameField(renaming.draft) : <span className={styles.headName}>{name}</span>}
          {menuButton(key, name)}
        </span>
        {resizeHandle(key, name)}
        {key !== ITEM && hiddenMark(key)}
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

  /** Menu entries for a multi-cell rectangular range. */
  const rangeEntries = (): MenuEntry[] => {
    if (!multiRange) return []
    const optCol = singleOptionsCol(multiRange)
    const hasOverride = rangeHasOverride(multiRange)
    return [
      ...(optCol
        ? [{
          kind: 'item' as const,
          label: `Set ${optCol.name}`,
          children: (optCol.options ?? []).map((opt) => ({
            kind: 'item' as const,
            label: opt,
            onSelect: () => runBulkOption(multiRange, opt),
          })),
        }]
        : [{ kind: 'item' as const, label: 'Fill cells…', onSelect: () => rangeApi.fill(multiRange) }]),
      { kind: 'item', label: 'Copy', kbd: formatShortcut('Mod-C'), onSelect: () => copyRangeToClipboard(multiRange) },
      ...(hasOverride
        ? [{ kind: 'item' as const, label: 'Restore column formula', onSelect: () => runBulkRestore(multiRange) }]
        : []),
      { kind: 'separator' },
      { kind: 'item', label: 'Clear cells', kbd: 'Del', onSelect: () => runBulkClear(multiRange) },
    ]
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
    const override = !date && !heading ? isFormulaOverride(part, node, col.slice(2)) : null
    const w = effectiveWidth(col)
    const cellName = date ? fixedName(col) : (column?.name ?? 'Cell')
    const dateKey = col === START ? node.start : col === END ? node.end : undefined
    const coord = coordOf(node.id, col)
    const inRange = multiRange !== null && coord !== null && rangeContains(multiRange, coord.rowIndex, coord.colIndex)
    const isAnchor = multiRange !== null && coord !== null && multiRange.anchor.rowIndex === coord.rowIndex && multiRange.anchor.colIndex === coord.colIndex
    const cellStyle: CSSProperties | undefined = tint || w !== undefined
      ? { ...(tint ? { '--cell-tint': tint } : {}), ...(colWidthStyle(w) ?? {}) } as CSSProperties
      : undefined
    const tooltip = locked
      ? 'The task’s dates'
      : typing
        ? typing.error
        : fault ?? (override === 'formula'
          ? 'Custom formula (overrides column formula)'
          : override === 'manual'
            ? 'Manual value (overrides column formula)'
            : undefined)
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
          override && !typing ? styles.override : '',
          inRange ? styles.inRange : '',
          isAnchor ? styles.rangeAnchor : '',
        ].join(' ')}
        style={cellStyle}
        tabIndex={-1}
        aria-readonly={locked || undefined}
        aria-haspopup={column?.options !== undefined ? 'menu' : undefined}
        data-tooltip={tooltip}
        data-grid-fault={fault !== undefined && !typing ? '' : undefined}
        data-grid-override={override && !typing ? override : undefined}
        data-grid-tint={tint ?? undefined}
        data-col-sized={w !== undefined ? '' : undefined}
        data-grid-in-range={inRange ? '' : undefined}
        data-grid-range-anchor={isAnchor ? '' : undefined}
        {...{ [GRID_CELL_ATTR]: col }}
        onPointerDown={(e) => {
          if (e.button !== 0 || pressPans(e.currentTarget) || e.detail >= 2) return
          if (typing) return
          if (editRef.current) return
          const c = coordOf(node.id, col)
          if (!c) return
          if (e.shiftKey && rangeRef.current) {
            e.preventDefault()
            setRange({ anchor: rangeRef.current.anchor, focus: c })
            e.currentTarget.focus({ preventScroll: true })
            return
          }
          setRange({ anchor: c, focus: c })
          draggingRangeRef.current = { pointerId: e.pointerId, anchor: c, moved: false }
        }}
        onFocus={() => {
          const c = coordOf(node.id, col)
          if (!c) return
          // Keep an existing multi-cell range when focus lands on one of its cells.
          if (rangeRef.current && rangeContains(rangeRef.current, c.rowIndex, c.colIndex)) return
          setRange({ anchor: c, focus: c })
        }}
        onContextMenu={(e) => {
          if (!inRange) return
          e.preventDefault()
          e.stopPropagation()
          setRangeMenu({ x: e.clientX, y: e.clientY })
        }}
        onKeyDown={(e) => onCellKey(e, node.id, col)}
        onDoubleClick={(e) => {
          e.stopPropagation()
          const c = coordOf(node.id, col)
          if (c) setRange({ anchor: c, focus: c })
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
            aria-label={`${cellName} of ${node.text || (heading ? 'box' : 'item')}`}
            aria-invalid={typing.error ? true : undefined}
            placeholder={date ? '2w, fri or 1/18' : undefined}
            onChange={(e) => setEdit({
              ...typing,
              draft: e.target.value,
              caret: e.target.selectionStart ?? e.target.value.length,
              activeIdx: 0,
              navigated: false,
              suggestionsHidden: false,
              error: undefined,
            })}
            onSelect={(e) => {
              const pos = e.currentTarget.selectionStart ?? e.currentTarget.value.length
              if (pos !== typing.caret) setEdit({ ...typing, caret: pos })
            }}
            onKeyDown={(e) => onInputKey(e, node.id, col)}
            onBlur={() => {
              const cur = editRef.current
              if (!cur || cur.row !== node.id || cur.col !== col) return
              // A date that doesn't read is put back as the cell is left, and a notice says so.
              if (commit()) return
              useUndoStore.getState().notify(`Couldn’t read “${cur.draft.trim()}” as a date. ${DATE_TEXT_HINT}.`)
              setEdit(null)
            }}
          />
        ) : fault !== undefined ? (
          <span className={styles.fault} role="img" aria-label={`Formula error: ${fault}`}><WarningIcon size={12} /></span>
        ) : (
          <span className={styles.text}>{text}</span>
        )}
        {date && typing && (
          <span className={styles.datePicker} data-grid-date-picker="">
            <FollowupDateButton
              label={`Pick ${cellName} of ${node.text || 'item'}`}
              value={dateKey ? dayOf(dateKey) : undefined}
              onPick={(day) => pickCellDate(node.id, col, day)}
            />
          </span>
        )}
        {date && !typing && !locked && api.interactive && (
          <button
            type="button"
            className={styles.datePick}
            tabIndex={-1}
            aria-label={`Pick ${cellName} of ${node.text || 'item'}`}
            data-tooltip="Pick a date"
            data-grid-date-pick=""
            data-map-control=""
            onPointerDown={(e) => { if (!pressPans(e.currentTarget)) e.stopPropagation() }}
            onMouseDown={(e) => e.preventDefault()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              if (pressPans(e.currentTarget)) return
              e.stopPropagation()
              if (!commit()) return
              const c = coordOf(node.id, col)
              if (c) setRange({ anchor: c, focus: c })
              startEdit(node.id, col, null, true)
            }}
          >
            <StatusIcon icon="calendar" />
          </button>
        )}
      </td>
    )
  }

  // The formula assist floats under the cell being typed in, when it has a preview, suggestions or Restore to show.
  const activeCellEl = edit?.anchor ?? null
  const showCellAssist = edit !== null && edit.col.startsWith('c:') && activeCellEl !== null
    && (cellPreview !== null || (cellCompletion !== null && cellCompletion.items.length > 0) || cellEditOverride !== null)
  // A date that does not read says why under its cell, where the formula's reason is said.
  const dateHint = edit !== null && !edit.col.startsWith('c:') && activeCellEl !== null ? edit.error : undefined
  const assistCell = showCellAssist || dateHint !== undefined ? activeCellEl : null
  const assistRef = useRef<HTMLDivElement>(null)
  // It is drawn over the page, so it is placed from the cell's own box: after every render (what is typed changes
  // its size) and on each canvas frame (`CANVAS_FRAME_EVENT`: a pan, a zoom, a push drawn), as the selection's bar
  // is. Under the cell, above it where there is no room below, inside the window; not shown while the cell is out
  // of the canvas's sight.
  useLayoutEffect(() => {
    const el = assistRef.current
    if (!el || !assistCell) return
    const place = () => {
      const cell = assistCell.getBoundingClientRect()
      const frame = assistCell.closest(`[${CANVAS_ATTR}]`)?.getBoundingClientRect()
      el.hidden = frame !== undefined && (cell.bottom < frame.top || cell.top > frame.bottom || cell.right < frame.left || cell.left > frame.right)
      if (el.hidden) return
      const below = cell.bottom + ASSIST_GAP
      const fitsBelow = below + el.offsetHeight <= window.innerHeight - ASSIST_EDGE
      el.style.left = `${Math.max(ASSIST_EDGE, Math.min(cell.left, window.innerWidth - el.offsetWidth - ASSIST_EDGE))}px`
      el.style.top = `${fitsBelow ? below : Math.max(ASSIST_EDGE, cell.top - ASSIST_GAP - el.offsetHeight)}px`
    }
    place()
    const world = assistCell.closest('[data-canvas-world]')
    world?.addEventListener(CANVAS_FRAME_EVENT, place)
    world?.addEventListener('transitionend', place)
    window.addEventListener('resize', place)
    return () => {
      world?.removeEventListener(CANVAS_FRAME_EVENT, place)
      world?.removeEventListener('transitionend', place)
      window.removeEventListener('resize', place)
    }
  })

  const multiOptCol = multiRange ? singleOptionsCol(multiRange) : null
  const multiDims = multiRange ? rangeDimensions(multiRange) : null
  const multiHasOverride = multiRange ? rangeHasOverride(multiRange) : false

  return (
    <>
      <table
        ref={tableRef}
        className={styles.grid}
        {...{ [GRID_ATTR]: part.id, [STACK_ATTR]: part.id }}
        onCopy={onTableCopy}
        onPaste={onTablePaste}
      >
        <thead>
          <tr className={styles.headRow}>
            {fixedHead(ITEM)}
            {dateCols.map((key) => fixedHead(key))}
            {shown.map((c) => {
              const key = columnKey(c.id)
              const w = effectiveWidth(key)
              return (
                <th
                  key={c.id}
                  className={`${styles.head} ${styles.menuHead} ${styles.addedHead} ${composingFormula ? styles.formulaTarget : ''}`}
                  style={colWidthStyle(w)}
                  scope="col"
                  data-grid-column={c.id}
                  data-col-sized={w !== undefined ? '' : undefined}
                  data-formula-target={composingFormula ? '' : undefined}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    openColumnMenu(key, e.currentTarget)
                  }}
                  // Clicking an added column header while composing a formula inserts its reference and keeps the editor open.
                  onMouseDown={(e) => {
                    if (naming?.id !== c.id && !pressPans(e.currentTarget)) e.preventDefault()
                  }}
                  onClick={(e) => {
                    if (naming?.id === c.id || pressPans(e.currentTarget) || suppressHeadClick.current) return
                    if (composingFormula) {
                      e.stopPropagation()
                      insertHeaderIntoFormula(c)
                      return
                    }
                    if (e.detail > 1) return
                    openColumnMenu(key, e.currentTarget)
                  }}
                  onDoubleClick={(e) => {
                    if (pressPans(e.currentTarget) || composingFormula) return
                    e.stopPropagation()
                    setColMenu(null)
                    setNaming({ id: c.id, draft: c.name, token: ++namingSerial })
                  }}
                >
                  <span className={styles.headInner}>
                    {naming?.id === c.id ? nameField(naming.draft) : (
                      <>
                        <span className={styles.headName}>{c.name}</span>
                        {c.formula !== undefined && <span className={styles.fx} data-grid-fx="" data-tooltip={c.formula}>fx</span>}
                      </>
                    )}
                    {menuButton(key, c.name)}
                  </span>
                  {resizeHandle(key, c.name)}
                  {hiddenMark(c.id)}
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
              {hiddenMark(null)}
            </th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.child.id} className={styles.group} {...{ [CHILD_ATTR]: g.child.id }}>
            {g.rows.map((r) => (r.heading
              ? <HeadingRow key={r.node.id} row={r} span={1 + dateCols.length} maxWidth={headingMaxWidth}>{added.map((col) => cellOf(r.node, col, true))}</HeadingRow>
              : <ItemRow key={r.node.id} row={r} itemWidth={itemW}>{cols.slice(1).map((col) => cellOf(r.node, col, false))}</ItemRow>))}
          </tbody>
        ))}
      </table>
      {api.interactive && multiRange && multiDims && (
        <div
          className={styles.bulkBar}
          role="toolbar"
          aria-label="Selected cells"
          data-grid-bulk-bar=""
          data-map-control=""
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <span className={styles.bulkCount}>{multiDims.cells} cells</span>
          {multiOptCol ? (
            <button
              type="button"
              className={styles.bulkBtn}
              onClick={(e) => setBulkOptionMenu({ column: multiOptCol, point: pointBelow(e.currentTarget), typed: null })}
            >
              Set {multiOptCol.name}…
            </button>
          ) : (
            <button type="button" className={styles.bulkBtn} onClick={() => openBulkFillFor(multiRange)}>
              Fill…
            </button>
          )}
          <button type="button" className={styles.bulkBtn} onClick={() => copyRangeToClipboard(multiRange)}>
            Copy
          </button>
          {multiHasOverride && (
            <button type="button" className={styles.bulkBtn} onClick={() => runBulkRestore(multiRange)}>
              Restore formula
            </button>
          )}
          <button type="button" className={styles.bulkBtn} onClick={() => runBulkClear(multiRange)}>
            Clear
          </button>
        </div>
      )}
      {api.interactive && (
        <button
          type="button"
          className={styles.addRow}
          data-map-control=""
          data-grid-add-row={part.id}
          onPointerDown={(e) => { if (!pressPans(e.currentTarget)) e.stopPropagation() }}
          onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              api.toPage()
            }
          }}
          onClick={(e) => {
            if (pressPans(e.currentTarget)) return
            if (!commit()) return
            api.addItem(part.id)
          }}
        >
          <PlusIcon size={12} />
          <span>Add row</span>
        </button>
      )}
      {assistCell && edit && createPortal(
        <div ref={assistRef} className={`${styles.cellAssist} ${dateHint !== undefined ? styles.cellHint : ''}`} data-grid-cell-assist="">
          {dateHint !== undefined ? <span role="alert">Not a date. {dateHint}.</span> : <MapFormulaAssist
            preview={cellPreview}
            completion={cellCompletion}
            activeIndex={cellCompletion ? Math.min(edit.activeIdx, Math.max(0, cellCompletion.items.length - 1)) : 0}
            onPick={applyCellSuggestion}
            onHover={(i) => setEdit({ ...edit, activeIdx: i, navigated: true })}
            onRestoreFormula={cellEditOverride ? () => {
              const targetRow = edit.row
              const targetCol = edit.col
              setEdit(null)
              store().setCell(targetRow, targetCol.slice(2), '')
              focusGridCell(tableRef.current, targetRow, targetCol)
            } : undefined}
          />}
        </div>,
        document.body,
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
      {rangeMenu && multiRange && (
        <MenuPopover
          point={rangeMenu}
          width={200}
          label="Cells"
          entries={rangeEntries()}
          restoreFocus
          closeOnScroll
          onClose={() => setRangeMenu(null)}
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
        <MapFormulaPopover
          mapId={map.id}
          part={part}
          kids={kids}
          column={popoverColumn}
          columns={columns}
          anchor={popover.anchor}
          onRegisterInsert={registerPopoverInsert}
          onClose={closePopover}
        />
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
      {bulkOptionMenu && multiRange && (
        <CellOptions
          label={`Set ${bulkOptionMenu.column.name} for ${rangeDimensions(multiRange).rows} rows`}
          point={bulkOptionMenu.point}
          entries={(bulkOptionMenu.column.options ?? []).map((opt) => ({
            kind: 'item',
            label: opt,
            onSelect: () => runBulkOption(multiRange, opt),
          }))}
          typed={bulkOptionMenu.typed}
          onClear={() => {
            runBulkClear(multiRange)
            setBulkOptionMenu(null)
          }}
          onClose={() => setBulkOptionMenu(null)}
        />
      )}
      {bulkFill && multiRange && (
        <BulkFillPopover
          anchor={bulkFill.anchor}
          initial={bulkFill.draft}
          cellCount={rangeDimensions(multiRange).cells}
          columns={columns}
          onSubmit={(value) => {
            const plan = validateBulkFill(part, rows, dataCols, multiRange, value, new Date())
            if (!plan.ok) return plan.error
            if (plan.edits.length > 0) {
              store().applyBulkCells(`Filled ${plan.cellCount === 1 ? '1 cell' : `${plan.cellCount} cells`}`, plan.edits)
            }
            closeBulkFill(true)
            return null
          }}
          onClose={closeBulkFill}
        />
      )}
      {removeConfirm && (
        <Dialog
          open
          onClose={() => setRemoveConfirm(null)}
          title={`Remove column “${removeConfirm.column.name}”?`}
          initialFocusRef={cancelRemoveRef}
        >
          <p className={styles.confirmCopy}>
            This column is referenced by {removeConfirm.refs.length === 1 ? '1 formula' : `${removeConfirm.refs.length} formulas`}. Removing it will leave those formulas broken until updated.
          </p>
          <ul className={styles.confirmList} data-remove-column-refs="">
            {removeConfirm.refs.map((ref, idx) => (
              <li key={`${ref.location}:${idx}`} className={styles.confirmItem}>
                <span className={styles.confirmLoc}>{ref.location}</span>
                <code className={styles.confirmFormula}>{ref.formula}</code>
              </li>
            ))}
          </ul>
          <DialogActions>
            <button ref={cancelRemoveRef} type="button" className={dialogStyles.ghost} onClick={() => setRemoveConfirm(null)}>
              Cancel
            </button>
            <button
              type="button"
              className={styles.dangerBtn}
              onClick={() => {
                const colId = removeConfirm.column.id
                setRemoveConfirm(null)
                store().removeColumn(part.id, colId)
              }}
            >
              Remove
            </button>
          </DialogActions>
        </Dialog>
      )}
    </>
  )
}

/** Compact popover to fill every cell in a rectangular selection with one validated value. */
function BulkFillPopover({ anchor, initial, cellCount, columns, onSubmit, onClose }: {
  anchor: HTMLElement
  initial: string
  cellCount: number
  columns: readonly MapGridColumn[]
  onSubmit: (value: string) => string | null
  /** `byKey`: closed from inside it (Esc, Cancel), so the focus is the host's to give back; else by a press elsewhere. */
  onClose: (byKey: boolean) => void
}) {
  const anchorRef = useRef<HTMLElement | null>(anchor)
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState(initial)
  const [error, setError] = useState<string | null>(null)

  useLayoutEffect(() => {
    anchorRef.current = anchor
  }, [anchor])

  useLayoutEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.focus({ preventScroll: true })
    input.setSelectionRange(input.value.length, input.value.length)
  }, [])

  useEffect(() => {
    const onPress = (e: PointerEvent) => {
      const own = panelRef.current?.closest('[data-anchored-picker]')
      if (own && e.target instanceof Node && own.contains(e.target)) return
      onClose(false)
    }
    document.addEventListener('pointerdown', onPress, true)
    return () => document.removeEventListener('pointerdown', onPress, true)
  }, [onClose])

  const submit = () => {
    const err = onSubmit(draft)
    if (err !== null) setError(err)
  }
  // Tab stays in the popover, as in Formula… and Options…: it goes round its own controls, never out to the canvas behind it.
  const onTab = usePopoverFocus({ open: true, panelRef, triggerRef: anchorRef })

  return (
    <AnchoredPicker anchorRef={anchorRef} anchorIsInside={false} onClose={() => onClose(false)} dialogLabel={`Fill ${cellCount} cells`}>
      <div
        ref={panelRef}
        className={styles.fillPopover}
        data-grid-fill-popover=""
        onKeyDown={(e) => {
          onTab(e)
          // Esc on Cancel or Fill closes it as Esc in the field does, and stops there.
          if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
          e.preventDefault()
          e.stopPropagation()
          onClose(true)
        }}
      >
        <div className={styles.fillBody}>
          <label className={styles.fillLabel}>
            Fill {cellCount} cells
            <MapFormulaField
              inputRef={inputRef}
              wrapClassName={`${styles.fillFieldWrap} ${error ? styles.fillFieldInvalid : ''}`}
              className={styles.fillInput}
              columns={columns}
              value={draft}
              maxLength={MAP_CELL_MAX}
              aria-label={`Fill ${cellCount} cells`}
              aria-invalid={error ? true : undefined}
              placeholder="Value or =formula"
              onChange={(e) => {
                setDraft(e.target.value)
                setError(null)
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                // Tab is the popover's (it goes round); every other key is the field's own and stops here.
                if (e.key === 'Tab') return
                e.stopPropagation()
                if (e.key === 'Enter') {
                  e.preventDefault()
                  submit()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  onClose(true)
                }
              }}
            />
          </label>
          {error && <p className={styles.fillError} role="alert">{error}</p>}
          <div className={styles.fillActions}>
            <button type="button" className={styles.fillCancel} onClick={() => onClose(true)}>Cancel</button>
            <button type="button" className={styles.fillApply} onClick={submit}>Fill</button>
          </div>
        </div>
      </div>
    </AnchoredPicker>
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
 * A part inside the grid: its title as a heading row under Item and the date columns drawn (`span`; dropping onto it puts a node
 * at its end), then its cells under the added columns.
 */
function HeadingRow({ row, span, maxWidth, children }: { row: GridRow; span: number; maxWidth: number | undefined; children: ReactNode }) {
  const { kids, editing, lifted, marked, picked } = useCanvas()
  const { node, depth, step, hasChildren } = row
  const cls = [styles.heading, editing?.id === node.id ? canvasStyles.editing : '', marked === node.id ? styles.headingMarked : ''].join(' ')
  return (
    <tr
      className={`${styles.headingRow} ${picked.has(node.id) ? styles.picked : ''} ${lifted.has(node.id) ? canvasStyles.ghosted : ''}`}
      data-grid-heading={node.id}
      {...{ [GRID_ROW_ATTR]: node.id, [PICKED_ATTR]: picked.has(node.id) ? '' : undefined }}
    >
      <td colSpan={span} className={styles.headingCell}>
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
