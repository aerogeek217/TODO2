import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { MAP_FORMULA_MAX, type MapGridColumn } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { FORMULA_CYCLE, formulaColumns, isFormulaFault, parseFormula, storedFormula } from '../../utils/maps/map-formula'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { usePopoverFocus } from '../shared/use-popover-focus'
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
 * tinted as they are typed. Enter keeps it and Esc drops it; a click
 * elsewhere keeps one that reads. Left blank, the column has no formula. One
 * that does not read keeps the popover open, the field marked and the
 * reason under it. Keeping is one undo step (`maps-store.setColumnFormula`).
 */
export function MapFormulaPopover({ mapId, partId, column, columns, anchor, onClose }: {
  mapId: number
  /** The table's box. */
  partId: string
  column: MapGridColumn
  /** The table's columns: the names the formula can hold. */
  columns: readonly MapGridColumn[]
  /** The column's header. */
  anchor: HTMLElement
  /** `byKey`: closed from the keyboard, so the focus goes back to the page. */
  onClose: (byKey: boolean) => void
}) {
  const anchorRef = useRef<HTMLElement | null>(anchor)
  const [text, setText] = useState(column.formula ?? '=')
  const [fault, setFault] = useState<string | null>(null)
  const fieldRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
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

  /** Writes what was typed, if it reads; whether it did. */
  const keep = (typed: string): boolean => {
    const read = readTyped(typed, column, columns)
    if ('fault' in read) {
      setFault(read.fault)
      return false
    }
    const { openMapId, setColumnFormula } = useMapsStore.getState()
    if (openMapId === mapId) setColumnFormula(partId, column.id, read.formula)
    return true
  }

  const close = (byKey: boolean) => {
    if (done.current) return
    done.current = true
    onClose(byKey)
  }

  // A press anywhere else keeps a formula that reads and closes. The canvas holds back a press's default,
  // so the `mousedown` the popover's own outside-click listens for may never come: the press itself is heard.
  const latest = useRef({ text, keep, close })
  useLayoutEffect(() => { latest.current = { text, keep, close } })
  useEffect(() => {
    const onPress = (e: PointerEvent) => {
      const own = panelRef.current?.closest('[data-anchored-picker]')
      if (own && e.target instanceof Node && own.contains(e.target)) return
      latest.current.keep(latest.current.text)
      latest.current.close(false)
    }
    document.addEventListener('pointerdown', onPress, true)
    return () => document.removeEventListener('pointerdown', onPress, true)
  }, [])

  return (
    <AnchoredPicker anchorRef={anchorRef} anchorIsInside={false} onClose={() => close(false)} dialogLabel={`Formula of column ${column.name}`}>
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
                setFault(null)
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter') {
                  e.preventDefault()
                  e.stopPropagation()
                  if (keep(text)) close(true)
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  close(true)
                }
              }}
            />
          </div>
          {fault && <p id={faultId} className={styles.fault} role="alert">{fault}</p>}
        </div>
      </div>
    </AnchoredPicker>
  )
}
