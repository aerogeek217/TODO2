import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { MAP_CELL_MAX, type MapGridColumn, type MapNode } from '../../models/maps/map-doc'
import { useSettingsStore } from '../../stores/settings-store'
import { useUndoStore } from '../../stores/undo-store'
import { startOfDay } from '../../utils/date'
import { isFormulaOverride, previewCellFormula, type GridValues } from '../../utils/maps/map-cells'
import { cellColor } from '../../utils/maps/map-colors'
import type { CompareColumn } from '../../utils/maps/map-compare'
import { DATE_TEXT_HINT, dateCellText, dayOf } from '../../utils/maps/map-dates'
import { formulaSuggestions, type FormulaSuggestion } from '../../utils/maps/map-formula'
import { columnsOf, type HideableColumnKey } from '../../utils/maps/map-grid'
import { pointBelow } from '../shared/filters/popover-point'
import { FollowupDateButton } from '../shared/followup/FollowupDateButton'
import { WarningIcon } from '../shared/icons'
import { StatusIcon } from '../shared/StatusIcon'
import { COMPARE_OPTION_ATTR, COMPARE_VALUE_ATTR, pressPans, useCanvas, mainPress } from './canvas-context'
import { MapCellOptions } from './MapCellOptions'
import { MapFormulaAssist } from './MapFormulaAssist'
import { MapFormulaField } from './MapFormulaField'
import { cellLocked, cellOptionEntries, cellOwnText, nodeNow, openDatePicker, writeCell, writeCellDate } from './map-cell-write'
import { useCellFloat } from './use-cell-float'
import styles from './MapCompare.module.css'
import gridStyles from './MapGrid.module.css'

/** Where an arrow moves: lines (columns) down, options right. */
const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
}

const NO_COLUMNS: readonly MapGridColumn[] = []

const plain = (e: ReactKeyboardEvent) => !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey

/** The cell being typed in: its text, the text it opened with, and whether typing opened it (an arrow then commits and moves). */
interface ValueEdit {
  draft: string
  initial: string
  replace: boolean
  /** The cell itself, under which the formula assist and a date's hint float. */
  anchor: HTMLElement | null
  caret: number
  activeIdx: number
  navigated: boolean
  suggestionsHidden: boolean
  error?: string
}

/**
 * An option's value in one line of a comparison: the table's own cell, seen
 * and worked as it is there. A click selects it; typing, Enter, F2 or a
 * double-click edits it in place (the column's list where it has options, a
 * calendar for a date, the formula assist for a formula), and what is typed
 * is written to the table's cell, one step. Enter goes down a line, Tab
 * along to the next option, the arrows any way; Delete clears it, Esc drops
 * what was typed, then goes back to the canvas. A task's dates are its
 * task's: read-only.
 */
export function CompareValue({ table, option, column, values, style, first, lit, best, onPoint, onMove }: {
  table: MapNode
  option: MapNode
  column: CompareColumn
  /** The table's added columns' cells, worked out. */
  values: GridValues
  /** Where it sits in the comparison's frame. */
  style: CSSProperties
  first: boolean
  lit: boolean
  /** The best value of its line (`Lowest`: why): a star beside it; null when it is not. */
  best: string | null
  /** Pointed at (or left): its row lights where it sits in the table. */
  onPoint: (el: Element, on: boolean) => void
  /** Selects the value `lines` down and `options` along from this one; whether there is one. */
  onMove: (lines: number, options: number) => boolean
}) {
  const { kids, dates, api } = useCanvas()
  const rowMode = useSettingsStore((s) => s.rowDates)
  const today = startOfDay(new Date())
  const key: HideableColumnKey = column.kind === 'date' ? column.key : { columnId: column.key }
  const date = column.kind === 'date' ? column.key : null
  const added = column.kind === 'added' ? column.column : null
  const locked = cellLocked(option, key)
  const [edit, setEditState] = useState<ValueEdit | null>(null)
  const editRef = useRef<ValueEdit | null>(null)
  const setEdit = (next: ValueEdit | null) => {
    editRef.current = next
    setEditState(next)
  }
  const [options, setOptions] = useState<{ point: ReturnType<typeof pointBelow>; typed: string | null } | null>(null)
  const cellRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingCaret = useRef<number | null>(null)
  const pickOnOpen = useRef(false)

  // Opened for typing, the field takes the caret at its end; opened by the calendar button, the browser's date
  // picker opens with it (the click is still the user's own, which the browser asks for).
  const open = edit !== null
  useLayoutEffect(() => {
    const input = inputRef.current
    if (!open || !input) return
    input.focus({ preventScroll: true })
    input.setSelectionRange(input.value.length, input.value.length)
    if (pickOnOpen.current) openDatePicker(cellRef.current)
    pickOnOpen.current = false
  }, [open])
  // A suggestion taken: the caret goes after it.
  useLayoutEffect(() => {
    const at = pendingCaret.current
    if (at === null) return
    pendingCaret.current = null
    inputRef.current?.focus({ preventScroll: true })
    inputRef.current?.setSelectionRange(at, at)
  }, [edit?.draft])

  const select = () => cellRef.current?.focus({ preventScroll: true })

  const startEdit = (typed: string | null, pick = false) => {
    const node = nodeNow(option.id)
    if (!api.interactive || !node || cellLocked(node, key)) return
    if (added?.options !== undefined) {
      const cell = cellRef.current
      if (!cell) return
      select()
      setOptions({ point: pointBelow(cell), typed })
      return
    }
    const initial = cellOwnText(node, key, dates.get(option.id), today, rowMode)
    const draft = typed ?? initial
    pickOnOpen.current = pick
    setEdit({ draft, initial, replace: typed !== null, anchor: cellRef.current, caret: draft.length, activeIdx: 0, navigated: false, suggestionsHidden: false })
  }

  /** Commits what is typed (unchanged text writes nothing); false when it stays open (a date that does not read). */
  const commit = (): boolean => {
    const cur = editRef.current
    if (!cur) return true
    if (cur.draft !== cur.initial && !writeCell(option.id, key, cur.draft)) {
      setEdit({ ...cur, error: DATE_TEXT_HINT })
      return false
    }
    setEdit(null)
    return true
  }
  /** Commits, then selects the value that way; this one where there is none. */
  const commitAndMove = (lines: number, along: number) => {
    if (commit() && !onMove(lines, along)) select()
  }

  const completion = useMemo(
    () => (edit && added && !edit.suggestionsHidden ? formulaSuggestions(edit.draft, edit.caret, columnsOf(table), { excludeColumnId: added.id }) : null),
    [edit, added, table],
  )
  const preview = useMemo(
    () => (edit && added ? previewCellFormula(kids, table, option.id, added.id, edit.draft) : null),
    [edit, added, kids, table, option.id],
  )
  const override = added ? isFormulaOverride(table, option, added.id) : null
  const suggestions = completion?.items ?? []
  const take = (item: FormulaSuggestion) => {
    const cur = editRef.current
    if (!cur || !completion) return
    const caret = completion.replaceStart + item.insert.length
    pendingCaret.current = caret
    setEdit({ ...cur, draft: cur.draft.slice(0, completion.replaceStart) + item.insert + cur.draft.slice(completion.replaceEnd), caret, activeIdx: 0, navigated: false, suggestionsHidden: false })
  }

  const go = (e: ReactKeyboardEvent, fn: () => void) => {
    e.preventDefault()
    e.stopPropagation()
    fn()
  }

  const onCellKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || e.target !== e.currentTarget) return
    const k = e.key
    const arrow = plain(e) ? ARROWS[k] : undefined
    if (arrow) return go(e, () => { onMove(arrow[0], arrow[1]) })
    if (k === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) return go(e, () => { onMove(0, e.shiftKey ? -1 : 1) })
    if (k === 'ArrowDown' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && date) return go(e, () => startEdit(null, true))
    if ((k === 'Enter' || k === 'F2') && plain(e)) return go(e, () => startEdit(null))
    if ((k === 'Delete' || k === 'Backspace') && plain(e)) return go(e, () => { if (!locked) writeCell(option.id, key, '') })
    if (k === 'Escape' && plain(e)) return go(e, () => api.toPage())
    if (k === 'ContextMenu' || (k === 'F10' && e.shiftKey)) {
      const r = e.currentTarget.getBoundingClientRect()
      return go(e, () => api.openItemMenu(option.id, r.left, r.bottom + 4, added && override !== null ? added.id : undefined))
    }
    if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) return go(e, () => startEdit(k))
  }

  const onFieldKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    const cur = editRef.current
    if (e.nativeEvent.isComposing || !cur) return
    if (e.key === 'ArrowDown' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && date) return go(e, () => openDatePicker(cellRef.current))
    if (suggestions.length > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const by = e.key === 'ArrowDown' ? 1 : suggestions.length - 1
      return go(e, () => setEdit({ ...cur, activeIdx: (cur.activeIdx + by) % suggestions.length, navigated: true }))
    }
    // A name half typed: Enter and Tab take the suggestion first.
    const chosen = completion && (!completion.exactColumn || cur.navigated) ? suggestions[Math.min(cur.activeIdx, suggestions.length - 1)] : undefined
    const tab = e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey
    if (chosen && (tab || (e.key === 'Enter' && plain(e)))) return go(e, () => take(chosen))
    // Typing that replaced the value: an arrow commits it and moves, as in the table.
    const arrow = cur.replace && plain(e) ? ARROWS[e.key] : undefined
    if (arrow) return go(e, () => commitAndMove(arrow[0], arrow[1]))
    if (e.key === 'Enter' && plain(e)) return go(e, () => commitAndMove(1, 0))
    if (tab) return go(e, () => commitAndMove(0, e.shiftKey ? -1 : 1))
    if (e.key === 'Escape') {
      if (suggestions.length > 0 && !completion?.exactColumn) return go(e, () => setEdit({ ...cur, suggestionsHidden: true }))
      return go(e, () => {
        setEdit(null)
        select()
      })
    }
    // Everything else is the field's own (the map's keys stay out).
    e.stopPropagation()
  }

  // The formula assist, or why a date does not read, floats under the value being typed in. Only the open field has it.
  const assistRef = useRef<HTMLDivElement>(null)
  const hint = edit?.error
  const assisted = added !== null && (preview !== null || suggestions.length > 0 || override !== null)
  const floating = edit !== null && (assisted || hint !== undefined) ? edit.anchor : null
  useCellFloat(assistRef, floating)

  const cell = added ? values.cell(option.id, added.id) : null
  const fault = cell?.kind === 'fault' ? cell.reason : undefined
  const text = date ? dateCellText(dates.get(option.id), date, today, rowMode) : values.shown(option.id, column.key)
  const tint = added ? cellColor(added, values, option.id) : null
  const what = `${column.name} of ${option.text || 'item'}`
  return (
    <div
      ref={cellRef}
      className={[
        styles.value,
        tint ? styles.tinted : '',
        best !== null ? styles.best : '',
        date ? `${styles.dated} ${gridStyles.dateCell}` : '',
        locked ? styles.locked : '',
        edit ? styles.typing : '',
        hint !== undefined ? styles.invalid : '',
      ].join(' ')}
      style={{ ...style, ...(tint ? { '--cell-tint': tint } : {}) } as CSSProperties}
      tabIndex={api.interactive ? -1 : undefined}
      aria-label={api.interactive ? `${what}: ${fault ?? (text || 'blank')}${best !== null ? `, the ${best.toLowerCase()}` : ''}` : undefined}
      role="group"
      data-first={first ? '' : undefined}
      {...{ [COMPARE_OPTION_ATTR]: option.id, [COMPARE_VALUE_ATTR]: column.key }}
      data-compare-lit={lit ? '' : undefined}
      data-compare-best={best !== null ? '' : undefined}
      data-tooltip={edit ? hint : locked ? 'The task’s dates' : fault ?? (text === '' ? undefined : text)}
      onPointerEnter={(e) => onPoint(e.currentTarget, true)}
      onPointerLeave={(e) => onPoint(e.currentTarget, false)}
      onPointerDown={(e: ReactPointerEvent<HTMLDivElement>) => {
        if (!mainPress(e) || !api.interactive || pressPans(e.currentTarget)) return
        // Its own press: it neither selects nor drags the comparison (in the field, the caret goes where it was pressed).
        e.stopPropagation()
        if (!edit) e.preventDefault()
      }}
      onClick={(e) => { if (api.interactive && !edit && !pressPans(e.currentTarget)) select() }}
      onDoubleClick={(e) => {
        if (!api.interactive || pressPans(e.currentTarget)) return
        e.stopPropagation()
        if (!edit) startEdit(null)
      }}
      onKeyDown={onCellKey}
    >
      {edit ? (
        <MapFormulaField
          inputRef={inputRef}
          wrapClassName={styles.fieldWrap}
          className={styles.field}
          columns={date ? NO_COLUMNS : columnsOf(table)}
          value={edit.draft}
          maxLength={date ? undefined : MAP_CELL_MAX}
          aria-label={what}
          aria-invalid={hint !== undefined ? true : undefined}
          placeholder={date ? '2w, fri or 1/18' : undefined}
          onChange={(e) => setEdit({ ...edit, draft: e.target.value, caret: e.target.selectionStart ?? e.target.value.length, activeIdx: 0, navigated: false, suggestionsHidden: false, error: undefined })}
          onKeyDown={onFieldKey}
          onBlur={() => {
            const cur = editRef.current
            if (!cur || commit()) return
            // A date that doesn't read is put back as the field is left, and a notice says so.
            useUndoStore.getState().notify(`Couldn’t read “${cur.draft.trim()}” as a date. ${DATE_TEXT_HINT}.`)
            setEdit(null)
          }}
        />
      ) : fault !== undefined ? (
        <span className={styles.fault} role="img" aria-label={`Formula error: ${fault}`}><WarningIcon size={12} /></span>
      ) : text === '' ? (
        <span className={styles.blank} aria-label="Blank">—</span>
      ) : (
        <>
          <span>{text}</span>
          {best !== null && <span className={styles.star} role="img" aria-label={`The ${best.toLowerCase()} ${column.name}`} data-tooltip={`The ${best.toLowerCase()} ${column.name}`}><StatusIcon icon="star" filled /></span>}
        </>
      )}
      {date && edit && (
        <span className={styles.datePicker}>
          <FollowupDateButton
            label={`Pick ${what}`}
            value={option[date] ? dayOf(option[date]) : undefined}
            onPick={(day) => {
              setEdit(null)
              writeCellDate(option.id, date, day)
              select()
            }}
          />
        </span>
      )}
      {date && !edit && !locked && api.interactive && (
        <button
          type="button"
          className={gridStyles.datePick}
          tabIndex={-1}
          aria-label={`Pick ${what}`}
          data-tooltip="Pick a date"
          data-map-control=""
          onPointerDown={(e) => { if (!pressPans(e.currentTarget)) e.stopPropagation() }}
          onMouseDown={(e) => e.preventDefault()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            if (pressPans(e.currentTarget)) return
            e.stopPropagation()
            startEdit(null, true)
          }}
        >
          <StatusIcon icon="calendar" />
        </button>
      )}
      {floating && createPortal(
        <div ref={assistRef} className={`${gridStyles.cellAssist} ${hint !== undefined ? gridStyles.cellHint : ''}`} data-compare-assist="">
          {hint !== undefined ? <span role="alert">Not a date. {hint}.</span> : (
            <MapFormulaAssist
              preview={preview}
              completion={completion}
              activeIndex={Math.min(edit?.activeIdx ?? 0, Math.max(0, suggestions.length - 1))}
              onPick={take}
              onHover={(i) => { if (editRef.current) setEdit({ ...editRef.current, activeIdx: i, navigated: true }) }}
              onRestoreFormula={override !== null ? () => {
                setEdit(null)
                writeCell(option.id, key, '')
                select()
              } : undefined}
            />
          )}
        </div>,
        document.body,
      )}
      {options && added && (
        <MapCellOptions
          label={what}
          point={options.point}
          entries={cellOptionEntries(added, option.cells?.[added.id] ?? '', (picked) => { writeCell(option.id, key, picked) })}
          typed={options.typed}
          onClear={() => {
            writeCell(option.id, key, '')
            setOptions(null)
          }}
          onClose={() => setOptions(null)}
        />
      )}
    </div>
  )
}
