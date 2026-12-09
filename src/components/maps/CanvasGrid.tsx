import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { DEFAULT_COLUMN_NAME, MAP_COLUMN_NAME_MAX, type MapNode } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { parseFollowupInput } from '../../utils/followup'
import { registerModuleReset } from '../../utils/module-reset'
import { keyOf, rowDay } from '../../utils/maps/map-dates'
import { useSettingsStore } from '../../stores/settings-store'
import { startOfDay } from '../../utils/date'
import { columnsOf, gridGroups, type GridRow } from '../../utils/maps/map-grid'
import { MenuPopover, type MenuEntry } from '../shared/MenuPopover'
import { ChevronDownIcon, PlusIcon, TrashIcon } from '../shared/icons'
import { Chevron, KindButton, Lead, NotesButton, Words } from './CanvasNodes'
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

/** What a date cell's typing says when it does not read. */
const BAD_DATE = 'Try 2w, fri, 1/18 or Jan 18'

/** Numbers each request to name a column (a fresh `token` selects its name again). */
let namingSerial = 0
registerModuleReset(() => { namingSerial = 0 })

const plain = (e: ReactKeyboardEvent) => !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey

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
 * (its own form ignored). The Item cell is the item's line as the list
 * draws it; Start and End show its dates (a task item's are its task's,
 * read-only here); an added column's cells are text.
 *
 * Keys, as a spreadsheet's: a click selects a cell (its focus ring), typing
 * replaces it, Enter, F2 or a double-click edits it in place; arrows, Tab
 * and Shift+Tab move; Enter commits and moves down, Esc puts the value
 * back; Delete or Backspace clears a selected cell. Each committed cell is
 * one undo step.
 *
 * The table is the part's stack for a drag (each child of the part and its
 * rows one `CHILD_ATTR` group), so items are dragged in, out and within as
 * in a list.
 */
export function CanvasGrid({ part }: { part: MapNode }) {
  const { map, kids, api, dates } = useCanvas()
  const groups = useMemo(() => gridGroups(kids, part), [kids, part])
  const columns = columnsOf(part)
  const cols = useMemo(() => [ITEM, START, END, ...columns.map((c) => columnKey(c.id))], [columns])
  /** The rows a cell moves between: the items (a heading row has no cells). */
  const itemRows = useMemo(() => groups.flatMap((g) => g.rows).filter((r) => !r.heading).map((r) => r.node.id), [groups])
  const [edit, setEditState] = useState<CellEdit | null>(null)
  const editRef = useRef<CellEdit | null>(null)
  const setEdit = (next: CellEdit | null) => {
    editRef.current = next
    setEditState(next)
  }
  /** A column being named in its header (`token` changes with each request, so its name is selected again). */
  const [naming, setNaming] = useState<{ id: string; draft: string; token: number } | null>(null)
  const [colMenu, setColMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const tableRef = useRef<HTMLTableElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)

  const store = useMapsStore.getState
  const datesOf = (id: string) => dates.get(id)
  /** Dates are written in the user's row-date words (Settings' row dates), as a task row writes them. */
  const rowMode = useSettingsStore((s) => s.rowDates)
  const today = startOfDay(new Date())
  const nodeNow = (id: string) => store().maps.find((m) => m.id === map.id)?.nodes.find((n) => n.id === id)

  // A cell opened for typing takes the caret at its end.
  const editKey = edit ? `${edit.row}|${edit.col}` : null
  useLayoutEffect(() => {
    const input = inputRef.current
    if (!editKey || !input) return
    input.focus({ preventScroll: true })
    input.setSelectionRange(input.value.length, input.value.length)
  }, [editKey])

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

  /** From the cell at `row` / `col`, `dr` rows down and `dc` columns right, if there is a cell there; whether it moved. */
  const move = (row: string, col: string, dr: number, dc: number): boolean => {
    const ri = itemRows.indexOf(row) + dr
    const ci = cols.indexOf(col) + dc
    const toRow = ri < 0 ? undefined : itemRows[ri]
    const toCol = ci < 0 ? undefined : cols[ci]
    if (toRow === undefined || toCol === undefined) return false
    select(toRow, toCol)
    return true
  }

  /** A task item's dates are its task's: read-only here. */
  const readOnly = (row: string, col: string) => (col === START || col === END) && nodeNow(row)?.taskId !== undefined

  /** The text cell `col` of `row` shows (a date: in the user's row-date words). */
  const shown = (node: MapNode, col: string, dates: { start: string; end?: string } | undefined): string => {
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

  const startEdit = (row: string, col: string, typed: string | null) => {
    if (readOnly(row, col)) return
    const node = nodeNow(row)
    if (!node) return
    const initial = shown(node, col, datesOf(row))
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
        if (itemRows.indexOf(row) < itemRows.length - 1) move(row, col, 1, 0)
        else focusGridCell(tableRef.current, row, col)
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

  const columnEntries = (id: string): MenuEntry[] => {
    const i = columns.findIndex((c) => c.id === id)
    const name = columns[i]?.name ?? ''
    return [
      { kind: 'item', label: 'Rename', onSelect: () => setNaming({ id, draft: name, token: ++namingSerial }) },
      { kind: 'item', label: 'Move left', disabled: i <= 0, onSelect: () => { store().moveColumn(part.id, id, -1) } },
      { kind: 'item', label: 'Move right', disabled: i < 0 || i >= columns.length - 1, onSelect: () => { store().moveColumn(part.id, id, 1) } },
      { kind: 'separator' },
      { kind: 'item', label: 'Remove', icon: <TrashIcon />, danger: true, onSelect: () => { store().removeColumn(part.id, id) } },
    ]
  }

  const openColumnMenu = (id: string, el: Element) => {
    const r = el.getBoundingClientRect()
    setColMenu({ id, x: r.left, y: r.bottom + 4 })
  }

  const span = cols.length

  return (
    <>
      <table
        ref={tableRef}
        className={styles.grid}
        {...{ [GRID_ATTR]: part.id, [STACK_ATTR]: part.id }}
      >
        <thead>
          <tr className={styles.headRow}>
            <th className={styles.head} scope="col">Item</th>
            <th className={`${styles.head} ${styles.dateHead}`} scope="col">Start</th>
            <th className={`${styles.head} ${styles.dateHead}`} scope="col">End</th>
            {columns.map((c) => (
              <th
                key={c.id}
                className={`${styles.head} ${styles.addedHead}`}
                scope="col"
                data-grid-column={c.id}
                onContextMenu={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  openColumnMenu(c.id, e.currentTarget)
                }}
                // A click anywhere on the header opens its menu; a double-click renames it (the second click opens nothing).
                onMouseDown={(e) => { if (naming?.id !== c.id) e.preventDefault() }}
                onClick={(e) => {
                  if (naming?.id === c.id || e.detail > 1) return
                  openColumnMenu(c.id, e.currentTarget)
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  setColMenu(null)
                  setNaming({ id: c.id, draft: c.name, token: ++namingSerial })
                }}
              >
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
                  <span className={styles.headName}>{c.name}</span>
                )}
                <button
                  type="button"
                  className={styles.headMenu}
                  tabIndex={-1}
                  aria-label={`Column ${c.name}`}
                  aria-haspopup="menu"
                  data-map-control=""
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (e.detail > 1) return
                    openColumnMenu(c.id, e.currentTarget.closest('th') ?? e.currentTarget)
                  }}
                >
                  <ChevronDownIcon size={10} />
                </button>
              </th>
            ))}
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
              ? <HeadingRow key={r.node.id} row={r} span={span} />
              : (
                <ItemRow key={r.node.id} row={r}>
                  {cols.slice(1).map((col) => {
                    const node = r.node
                    const typing = edit?.row === node.id && edit.col === col ? edit : null
                    const locked = (col === START || col === END) && node.taskId !== undefined
                    const text = shown(node, col, datesOf(node.id))
                    return (
                      <td
                        key={col}
                        className={[
                          styles.cell,
                          col === START || col === END ? styles.dateCell : styles.textCell,
                          locked ? styles.locked : '',
                          typing ? styles.typing : '',
                          typing?.error ? styles.invalid : '',
                        ].join(' ')}
                        tabIndex={-1}
                        aria-readonly={locked || undefined}
                        data-tooltip={locked ? 'The task’s dates' : typing?.error}
                        {...{ [GRID_CELL_ATTR]: col }}
                        onKeyDown={(e) => onCellKey(e, node.id, col)}
                        onDoubleClick={(e) => {
                          e.stopPropagation()
                          startEdit(node.id, col, null)
                        }}
                      >
                        {typing ? (
                          <input
                            ref={inputRef}
                            className={styles.input}
                            value={typing.draft}
                            aria-label={`${col === START ? 'Start' : col === END ? 'End' : (columns.find((c) => columnKey(c.id) === col)?.name ?? 'Cell')} of ${node.text || 'item'}`}
                            aria-invalid={typing.error ? true : undefined}
                            placeholder={col === START || col === END ? '2w, fri or 1/18' : undefined}
                            onChange={(e) => setEdit({ ...typing, draft: e.target.value, error: undefined })}
                            onKeyDown={(e) => onInputKey(e, node.id, col)}
                            onBlur={() => {
                              const cur = editRef.current
                              if (!cur || cur.row !== node.id || cur.col !== col) return
                              // A date that doesn't read is put back as the cell is left.
                              if (!commit()) setEdit(null)
                            }}
                          />
                        ) : (
                          <span className={styles.text}>{text}</span>
                        )}
                      </td>
                    )
                  })}
                </ItemRow>
              )))}
          </tbody>
        ))}
      </table>
      {colMenu && columns.some((c) => c.id === colMenu.id) && (
        <MenuPopover
          point={{ x: colMenu.x, y: colMenu.y }}
          width={180}
          label="Column"
          entries={columnEntries(colMenu.id)}
          restoreFocus
          closeOnScroll
          onClose={() => setColMenu(null)}
        />
      )}
    </>
  )
}

/** An item's row: its Item cell (the list's line, indented by depth) and its cells. */
function ItemRow({ row, children }: { row: GridRow; children: ReactNode }) {
  const { kids, editing, lifted, tasks, marked, picked } = useCanvas()
  const { node, depth, step, hasChildren } = row
  const cls = [canvasStyles.item, styles.item, editing?.id === node.id ? canvasStyles.editing : '', marked === node.id ? canvasStyles.marked : ''].join(' ')
  return (
    <tr
      className={`${styles.row} ${picked.has(node.id) ? styles.picked : ''} ${lifted.has(node.id) ? canvasStyles.ghosted : ''}`}
      {...{ [GRID_ROW_ATTR]: node.id, [PICKED_ATTR]: picked.has(node.id) ? '' : undefined }}
    >
      <td className={styles.itemCell}>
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

/** A part inside the grid: its title as a heading row across the grid (dropping onto it puts a node at its end). */
function HeadingRow({ row, span }: { row: GridRow; span: number }) {
  const { kids, editing, lifted, marked, picked } = useCanvas()
  const { node, depth, step, hasChildren } = row
  const cls = [styles.heading, editing?.id === node.id ? canvasStyles.editing : '', marked === node.id ? styles.headingMarked : ''].join(' ')
  return (
    <tr
      className={`${styles.headingRow} ${picked.has(node.id) ? styles.picked : ''} ${lifted.has(node.id) ? canvasStyles.ghosted : ''}`}
      data-grid-heading={node.id}
      {...{ [PICKED_ATTR]: picked.has(node.id) ? '' : undefined }}
    >
      <td colSpan={span} className={styles.headingCell}>
        <div className={cls} style={{ paddingLeft: 4 + depth * 18 }} {...{ [GRAB_ATTR]: node.id, [NODE_ATTR]: node.id, [BOX_ATTR]: node.id }}>
          <Chevron node={node} has={hasChildren} />
          {step !== undefined && <span className={canvasStyles.step}>{step}</span>}
          <KindButton node={node} dot={false} />
          <Words node={node} placeholder="Box" label="Box" />
          {node.folded && hasChildren && <span className={canvasStyles.count} data-canvas-count="">{countUnder(kids, node.id)}</span>}
          <NotesButton node={node} />
        </div>
      </td>
    </tr>
  )
}
