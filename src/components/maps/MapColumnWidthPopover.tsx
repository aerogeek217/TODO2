import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MAP_GRID_COL_WIDTH_MAX } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { columnWidthMin, type GridColumnWidthKey } from '../../utils/maps/map-grid'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { usePopoverFocus } from '../shared/use-popover-focus'
import styles from './MapColumnWidthPopover.module.css'

/** Parses a typed column width within `[min, max]`, else null. */
function parseWidth(text: string, min: number): number | null {
  const t = text.trim()
  if (!/^\d+$/.test(t)) return null
  const n = Number(t)
  return n >= min && n <= MAP_GRID_COL_WIDTH_MAX ? n : null
}

/**
 * Keyboard-accessible width editor for a table column (built-in or added):
 * exact width in canvas units within usable bounds plus a Reset action to
 * return to automatic sizing. Enter applies, Esc cancels, outside click
 * applies when valid.
 */
export function MapColumnWidthPopover({ mapId, partId, colKey, label, currentWidth, storedWidth, anchor, onClose }: {
  mapId: number
  partId: string
  colKey: GridColumnWidthKey
  label: string
  /** Rendered width in canvas units (shown initially when auto-sized). */
  currentWidth: number
  /** Persisted width, or undefined when currently auto-sized. */
  storedWidth: number | undefined
  anchor: HTMLElement
  onClose: (byKey: boolean) => void
}) {
  const min = columnWidthMin(colKey)
  const anchorRef = useRef<HTMLElement | null>(anchor)
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState(String(Math.round(storedWidth ?? currentWidth)))
  const [tried, setTried] = useState(false)
  const done = useRef(false)

  useLayoutEffect(() => {
    anchorRef.current = anchor
  }, [anchor])

  useLayoutEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
    inputRef.current?.select()
  }, [])

  const apply = (): boolean => {
    const parsed = parseWidth(draft, min)
    if (parsed === null) {
      setTried(true)
      return false
    }
    const { openMapId, setColumnWidth } = useMapsStore.getState()
    if (openMapId === mapId) setColumnWidth(partId, colKey, parsed)
    return true
  }

  const reset = () => {
    const { openMapId, setColumnWidth } = useMapsStore.getState()
    if (openMapId === mapId) setColumnWidth(partId, colKey, null)
    close(true)
  }

  const close = (byKey: boolean) => {
    if (done.current) return
    done.current = true
    onClose(byKey)
  }

  const latest = useRef({ apply, close })
  useLayoutEffect(() => { latest.current = { apply, close } })
  useEffect(() => {
    const onPress = (e: PointerEvent) => {
      const own = panelRef.current?.closest('[data-anchored-picker]')
      if (own && e.target instanceof Node && own.contains(e.target)) return
      latest.current.apply()
      latest.current.close(false)
    }
    document.addEventListener('pointerdown', onPress, true)
    return () => document.removeEventListener('pointerdown', onPress, true)
  }, [])

  const bad = tried && parseWidth(draft, min) === null
  // Tab stays in the popover, as in Formula… and Options…: it goes round its own controls, never out to the canvas behind it.
  const onTab = usePopoverFocus({ open: true, panelRef, triggerRef: anchorRef })

  return (
    <AnchoredPicker anchorRef={anchorRef} anchorIsInside={false} onClose={() => close(false)} dialogLabel={`Width of ${label}`}>
      <div
        ref={panelRef}
        className={styles.popover}
        data-map-column-width=""
        onKeyDown={(e) => {
          onTab(e)
          // Esc on Reset or Apply closes it as Esc in the field does, and stops there.
          if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
          e.preventDefault()
          e.stopPropagation()
          close(true)
        }}
      >
        <div className={styles.body}>
          <label className={styles.row}>
            <span className={styles.label}>Width (px)</span>
            <input
              ref={inputRef}
              className={`${styles.field} ${bad ? styles.invalid : ''}`}
              value={draft}
              inputMode="numeric"
              maxLength={4}
              aria-label={`Width of ${label}`}
              aria-invalid={bad || undefined}
              data-tooltip={bad ? `A whole number from ${min} to ${MAP_GRID_COL_WIDTH_MAX}` : undefined}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                // Tab is the popover's (it goes round); every other key is the field's own and stops here.
                if (e.key === 'Tab') return
                e.stopPropagation()
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (apply()) close(true)
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  close(true)
                }
              }}
            />
          </label>
          {bad && <span className={styles.hint}>{min}–{MAP_GRID_COL_WIDTH_MAX} px</span>}
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.reset}
              disabled={storedWidth === undefined}
              onClick={reset}
            >
              Reset
            </button>
            <button
              type="button"
              className={styles.apply}
              onClick={() => { if (apply()) close(true) }}
            >
              Apply
            </button>
          </div>
        </div>
      </div>
    </AnchoredPicker>
  )
}
