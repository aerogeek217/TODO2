import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MAP_FORMULA_MAX, type MapGridColumn, type MapNode } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { previewColumnFormula } from '../../utils/maps/map-cells'
import {
  FORMULA_CYCLE,
  formatColumnRef,
  formulaColumns,
  formulaSuggestions,
  insertFormulaRef,
  isFormulaFault,
  parseFormula,
  storedFormula,
  type FormulaSuggestion,
} from '../../utils/maps/map-formula'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { usePopoverFocus } from '../shared/use-popover-focus'
import { MapFormulaAssist } from './MapFormulaAssist'
import { MapFormulaField } from './MapFormulaField'
import styles from './MapFormulaPopover.module.css'

/** What typed text does to a column's formula: sets it, takes it off (blank), or does not read (`fault` says why). */
type Typed = { formula: string | null } | { fault: string }

/** Reads what was typed as the formula of `column`, one of the table's `columns`. */
function readTyped(text: string, column: MapGridColumn, columns: readonly MapGridColumn[]): Typed {
  if (text.trim().replace(/^=/, '').trim() === '') return { formula: null }
  const formula = storedFormula(text)
  if (formula === null) return { fault: `Longer than ${MAP_FORMULA_MAX} characters` }
  const parsed = parseFormula(formula, columns)
  if (isFormulaFault(parsed)) return { fault: parsed.fault }
  // The column's own name in its formula is every row's own cell: it would lead back to itself.
  if (formulaColumns(parsed).includes(column.id)) return { fault: FORMULA_CYCLE }
  return { formula }
}

/**
 * A column's formula, in a popover under its header (the line label's
 * shell): one field holding the formula, the names of the table's columns
 * tinted as they are typed, live autocomplete for columns and functions,
 * header-click reference insertion, and a live sample-row preview without
 * writing to the map. Enter keeps it and Esc drops it; a click elsewhere
 * keeps one that reads.
 */
export function MapFormulaPopover({ mapId, part, kids, column, columns, anchor, onRegisterInsert, onClose }: {
  mapId: number
  /** The table's box. */
  part: MapNode
  /** Every node's children in order (for live sample-row preview). */
  kids: ReadonlyMap<string | null, readonly MapNode[]>
  column: MapGridColumn
  /** The table's columns: the names the formula can hold. */
  columns: readonly MapGridColumn[]
  /** The column's header. */
  anchor: HTMLElement
  /** Registers a callback so clicking a column header inserts its escaped reference. */
  onRegisterInsert?: (fn: ((col: MapGridColumn) => void) | null) => void
  /** `byKey`: closed from the keyboard, so the focus goes back to the page. */
  onClose: (byKey: boolean) => void
}) {
  const anchorRef = useRef<HTMLElement | null>(anchor)
  const [text, setText] = useState(column.formula ?? '=')
  const [caret, setCaret] = useState((column.formula ?? '=').length)
  const [fault, setFault] = useState<string | null>(null)
  const [activeIdx, setActiveIdx] = useState(0)
  const [navigated, setNavigated] = useState(false)
  const [suggestionsHidden, setSuggestionsHidden] = useState(false)
  const fieldRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const pendingCaret = useRef<number | null>(null)
  const ignoreHeaderClose = useRef(false)
  const faultId = useId()
  const done = useRef(false)
  // Tab and Shift+Tab go round inside it, as in the app's other popovers that hold the keyboard.
  const onTab = usePopoverFocus({ open: true, panelRef, triggerRef: anchorRef })

  useLayoutEffect(() => {
    const field = fieldRef.current
    if (!field) return
    field.focus({ preventScroll: true })
    field.setSelectionRange(field.value.length, field.value.length)
  }, [])

  useLayoutEffect(() => {
    const pos = pendingCaret.current
    const field = fieldRef.current
    if (pos === null || !field) return
    pendingCaret.current = null
    field.focus({ preventScroll: true })
    field.setSelectionRange(pos, pos)
  }, [text])

  const completion = useMemo(
    () => (suggestionsHidden ? null : formulaSuggestions(text, caret, columns, { always: true, excludeColumnId: column.id })),
    [suggestionsHidden, text, caret, columns, column.id],
  )
  const clampedIdx = completion && completion.items.length > 0 ? Math.min(activeIdx, completion.items.length - 1) : 0

  const preview = useMemo(() => {
    const trimmed = text.trim().replace(/^=/, '').trim()
    if (trimmed === '') return null
    if (text.trim().length > MAP_FORMULA_MAX) return { kind: 'fault' as const, reason: `Longer than ${MAP_FORMULA_MAX} characters` }
    return previewColumnFormula(kids, part, column.id, text)
  }, [kids, part, column.id, text])

  const applySuggestion = (item: FormulaSuggestion) => {
    if (!completion) return
    const next = text.slice(0, completion.replaceStart) + item.insert + text.slice(completion.replaceEnd)
    const nextPos = completion.replaceStart + item.insert.length
    pendingCaret.current = nextPos
    setText(next)
    setCaret(nextPos)
    setFault(null)
    setActiveIdx(0)
    setNavigated(false)
    setSuggestionsHidden(false)
  }

  /** Writes what was typed, if it reads; whether it did. */
  const keep = (typed: string): boolean => {
    const read = readTyped(typed, column, columns)
    if ('fault' in read) {
      setFault(read.fault)
      return false
    }
    const { openMapId, setColumnFormula } = useMapsStore.getState()
    if (openMapId === mapId) setColumnFormula(part.id, column.id, read.formula)
    return true
  }

  const close = (byKey: boolean) => {
    if (done.current) return
    done.current = true
    onClose(byKey)
  }

  // Register header-click insertion so clicking a column header inserts its escaped reference.
  const insertHeaderRef = useRef<(col: MapGridColumn) => void>(() => {})
  useLayoutEffect(() => {
    insertHeaderRef.current = (col: MapGridColumn) => {
      const field = fieldRef.current
      const s = field?.selectionStart ?? text.length
      const e = field?.selectionEnd ?? text.length
      const ref = formatColumnRef(col, columns)
      const next = insertFormulaRef(text, s, e, ref)
      pendingCaret.current = next.caret
      setText(next.value)
      setCaret(next.caret)
      setFault(null)
      setSuggestionsHidden(false)
      setNavigated(false)
    }
  })
  useEffect(() => {
    if (!onRegisterInsert) return
    const fn = (col: MapGridColumn) => insertHeaderRef.current(col)
    onRegisterInsert(fn)
    return () => onRegisterInsert(null)
  }, [onRegisterInsert])

  // A press anywhere else keeps a formula that reads and closes — EXCEPT clicking a column header of this table,
  // which inserts that column's reference and keeps the editor open.
  const latest = useRef({ text, keep, close, partId: part.id })
  useLayoutEffect(() => { latest.current = { text, keep, close, partId: part.id } })
  useEffect(() => {
    const onPress = (e: PointerEvent) => {
      const own = panelRef.current?.closest('[data-anchored-picker]')
      if (own && e.target instanceof Node && own.contains(e.target)) return
      if (e.target instanceof Element) {
        const th = e.target.closest('th[data-grid-column]')
        const tbl = th?.closest('table[data-grid]')
        if (th && tbl?.getAttribute('data-grid') === latest.current.partId && !e.target.closest('[data-grid-resize]')) {
          ignoreHeaderClose.current = true
          window.setTimeout(() => { ignoreHeaderClose.current = false }, 0)
          return
        }
      }
      latest.current.keep(latest.current.text)
      latest.current.close(false)
    }
    document.addEventListener('pointerdown', onPress, true)
    return () => document.removeEventListener('pointerdown', onPress, true)
  }, [])

  return (
    <AnchoredPicker anchorRef={anchorRef} anchorIsInside={false} onClose={() => { if (!ignoreHeaderClose.current) close(false) }} dialogLabel={`Formula of column ${column.name}`}>
      <div ref={panelRef} className={styles.popover} data-map-formula="" onKeyDown={onTab}>
        <div className={styles.body}>
          <div className={styles.row}>
            <span className={styles.fx} aria-hidden="true">fx</span>
            <MapFormulaField
              inputRef={fieldRef}
              wrapClassName={`${styles.field} ${fault ? styles.invalid : ''}`}
              className={styles.input}
              columns={columns}
              always
              value={text}
              maxLength={MAP_FORMULA_MAX}
              aria-label="Formula"
              aria-invalid={fault ? true : undefined}
              aria-describedby={fault ? faultId : undefined}
              onChange={(e) => {
                setText(e.target.value)
                setCaret(e.target.selectionStart ?? e.target.value.length)
                setFault(null)
                setActiveIdx(0)
                setNavigated(false)
                setSuggestionsHidden(false)
              }}
              onSelect={(e) => {
                setCaret(e.currentTarget.selectionStart ?? e.currentTarget.value.length)
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                const list = completion?.items ?? []
                if (list.length > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                  e.preventDefault()
                  e.stopPropagation()
                  setNavigated(true)
                  setActiveIdx((i) => (e.key === 'ArrowDown' ? (i + 1) % list.length : (i - 1 + list.length) % list.length))
                  return
                }
                // Tab takes a suggestion as Enter does: not when the name is already whole, unless one was moved to.
                if (completion && list.length > 0 && (!completion.exactColumn || navigated) && e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
                  const chosen = list[clampedIdx]
                  if (chosen) {
                    e.preventDefault()
                    e.stopPropagation()
                    applySuggestion(chosen)
                    return
                  }
                }
                if (e.key === 'Enter') {
                  e.preventDefault()
                  e.stopPropagation()
                  // Accept suggestion on Enter when the token is incomplete or user navigated the list.
                  if (completion && list.length > 0 && (!completion.exactColumn || navigated)) {
                    const chosen = list[clampedIdx]
                    if (chosen) {
                      applySuggestion(chosen)
                      return
                    }
                  }
                  if (keep(text)) close(true)
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  if (completion && list.length > 0 && !completion.exactColumn) {
                    setSuggestionsHidden(true)
                    return
                  }
                  close(true)
                }
              }}
            />
          </div>
          {fault && <p id={faultId} className={styles.fault} role="alert">{fault}</p>}
          {!fault && (
            <div className={styles.assistWrap}>
              <MapFormulaAssist
                preview={preview}
                completion={completion}
                activeIndex={clampedIdx}
                onPick={applySuggestion}
                onHover={(i) => { setActiveIdx(i); setNavigated(true) }}
                showSampleLabel
              />
            </div>
          )}
        </div>
      </div>
    </AnchoredPicker>
  )
}
