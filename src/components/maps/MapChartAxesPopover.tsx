import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { MapChartAxis, MapGridColumn } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { usePopoverFocus } from '../shared/use-popover-focus'
import styles from './MapChartAxesPopover.module.css'

interface AxisDraft {
  min: string
  max: string
  reverse: boolean
}

function parseBound(raw: string): { ok: true; value: number | undefined } | { ok: false } {
  const t = raw.trim()
  if (t === '') return { ok: true, value: undefined }
  const n = Number(t.replace(/^−/, '-'))
  if (!Number.isFinite(n)) return { ok: false }
  return { ok: true, value: n }
}

function validateAxis(draft: AxisDraft, isOptions: boolean): { ok: true; axis: MapChartAxis | null } | { ok: false; error: string } {
  if (isOptions) {
    return { ok: true, axis: draft.reverse ? { reverse: true } : null }
  }
  const lo = parseBound(draft.min)
  const hi = parseBound(draft.max)
  if (!lo.ok || !hi.ok) return { ok: false, error: 'Enter finite numbers or leave blank for Auto.' }
  if (lo.value !== undefined && hi.value !== undefined && !(lo.value < hi.value)) {
    return { ok: false, error: 'Minimum must be less than maximum.' }
  }
  const out: MapChartAxis = {}
  if (lo.value !== undefined) out.min = lo.value
  if (hi.value !== undefined) out.max = hi.value
  if (draft.reverse) out.reverse = true
  return { ok: true, axis: Object.keys(out).length > 0 ? out : null }
}

/**
 * Chart Axes… popover: configures Auto vs fixed min/max bounds (numeric axes)
 * and independent reversal (numeric and option axes) for Across and Up,
 * committing both together in one undo step (`maps-store.setChartAxes`).
 */
export function MapChartAxesPopover({ mapId, chartId, xColumn, yColumn, xAxis, yAxis, findAnchor, onClose }: {
  mapId: number
  chartId: string
  xColumn: MapGridColumn | null
  yColumn: MapGridColumn | null
  xAxis: MapChartAxis | undefined
  yAxis: MapChartAxis | undefined
  findAnchor: () => HTMLElement | null
  onClose: (byKey: boolean) => void
}) {
  const [anchorRef] = useState<RefObject<HTMLElement | null>>(() => ({
    get current() { return findAnchor() },
  }))
  const [xDraft, setXDraft] = useState<AxisDraft>({
    min: xAxis?.min !== undefined ? String(xAxis.min) : '',
    max: xAxis?.max !== undefined ? String(xAxis.max) : '',
    reverse: xAxis?.reverse === true,
  })
  const [yDraft, setYDraft] = useState<AxisDraft>({
    min: yAxis?.min !== undefined ? String(yAxis.min) : '',
    max: yAxis?.max !== undefined ? String(yAxis.max) : '',
    reverse: yAxis?.reverse === true,
  })
  const [error, setError] = useState<string | null>(null)
  const firstRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const done = useRef(false)

  const xIsOptions = (xColumn?.options?.length ?? 0) > 0
  const yIsOptions = (yColumn?.options?.length ?? 0) > 0

  useLayoutEffect(() => {
    firstRef.current?.focus({ preventScroll: true })
  }, [])

  const close = (byKey: boolean) => {
    if (done.current) return
    done.current = true
    onClose(byKey)
  }

  const apply = (byKey: boolean) => {
    const xv = xColumn ? validateAxis(xDraft, xIsOptions) : { ok: true as const, axis: null }
    if (!xv.ok) {
      setError(`Across: ${xv.error}`)
      return
    }
    const yv = yColumn ? validateAxis(yDraft, yIsOptions) : { ok: true as const, axis: null }
    if (!yv.ok) {
      setError(`Up: ${yv.error}`)
      return
    }
    const { openMapId, setChartAxes } = useMapsStore.getState()
    if (openMapId === mapId) {
      setChartAxes(chartId, {
        ...(xColumn ? { xAxis: xv.axis } : {}),
        ...(yColumn ? { yAxis: yv.axis } : {}),
      })
    }
    close(byKey)
  }

  const resetAll = () => {
    setXDraft({ min: '', max: '', reverse: false })
    setYDraft({ min: '', max: '', reverse: false })
    setError(null)
  }

  const hasAnySetting = xDraft.min.trim() !== '' || xDraft.max.trim() !== '' || xDraft.reverse
    || yDraft.min.trim() !== '' || yDraft.max.trim() !== '' || yDraft.reverse

  // Outside pointer press closes without mutating the document.
  const latest = useRef({ close })
  useLayoutEffect(() => { latest.current = { close } })
  useEffect(() => {
    const onPress = (e: PointerEvent) => {
      const own = panelRef.current?.closest('[data-anchored-picker]')
      if (own && e.target instanceof Node && own.contains(e.target)) return
      latest.current.close(false)
    }
    document.addEventListener('pointerdown', onPress, true)
    return () => document.removeEventListener('pointerdown', onPress, true)
  }, [])

  // Tab stays in the popover, as in Bands › Other…: it goes round its own controls, never out to the canvas behind it.
  const onTab = usePopoverFocus({ open: true, panelRef, triggerRef: anchorRef })

  const onFieldKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      apply(true)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close(true)
    }
  }

  const renderAxis = (
    axisName: 'Across' | 'Up',
    column: MapGridColumn | null,
    isOptions: boolean,
    draft: AxisDraft,
    setDraft: (next: AxisDraft) => void,
    firstFocus: boolean,
  ) => {
    if (!column) return null
    const badMin = error !== null && !isOptions && (!parseBound(draft.min).ok || (parseBound(draft.min).ok && parseBound(draft.max).ok && (() => {
      const a = parseBound(draft.min)
      const b = parseBound(draft.max)
      return a.ok && b.ok && a.value !== undefined && b.value !== undefined && !(a.value < b.value)
    })()))
    const badMax = error !== null && !isOptions && (!parseBound(draft.max).ok || badMin)
    return (
      <div className={styles.section} data-chart-axis-form={axisName.toLowerCase()}>
        <div className={styles.sectionHead}>
          <span className={styles.axisTitle}>
            {axisName} <span className={styles.axisSub}>· {column.name}</span>
          </span>
          <label className={styles.reverseLabel}>
            <input
              ref={firstFocus && isOptions ? firstRef : undefined}
              type="checkbox"
              checked={draft.reverse}
              aria-label={`Reverse ${axisName}`}
              onChange={(e) => {
                setError(null)
                setDraft({ ...draft, reverse: e.target.checked })
              }}
              onKeyDown={onFieldKey}
            />
            Reverse
          </label>
        </div>
        {isOptions ? (
          <p className={styles.optionsNote}>Options order (source column order kept)</p>
        ) : (
          <div className={styles.bounds}>
            <label className={styles.bound}>
              <span className={styles.boundLabel}>Min</span>
              <input
                ref={firstFocus ? firstRef : undefined}
                className={`${styles.field} ${badMin ? styles.invalid : ''}`}
                value={draft.min}
                placeholder="Auto"
                inputMode="decimal"
                aria-label={`${axisName} minimum`}
                aria-invalid={badMin || undefined}
                onChange={(e) => {
                  setError(null)
                  setDraft({ ...draft, min: e.target.value })
                }}
                onKeyDown={onFieldKey}
              />
            </label>
            <label className={styles.bound}>
              <span className={styles.boundLabel}>Max</span>
              <input
                className={`${styles.field} ${badMax ? styles.invalid : ''}`}
                value={draft.max}
                placeholder="Auto"
                inputMode="decimal"
                aria-label={`${axisName} maximum`}
                aria-invalid={badMax || undefined}
                onChange={(e) => {
                  setError(null)
                  setDraft({ ...draft, max: e.target.value })
                }}
                onKeyDown={onFieldKey}
              />
            </label>
          </div>
        )}
      </div>
    )
  }

  return (
    <AnchoredPicker anchorRef={anchorRef} anchorIsInside={false} onClose={() => close(false)} dialogLabel="Chart axes">
      <div
        ref={panelRef}
        className={styles.popover}
        data-map-chart-axes=""
        onKeyDown={(e) => {
          onTab(e)
          // Esc on a button of it closes it too (a field's own Esc is taken there), and stops there.
          if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
          e.preventDefault()
          e.stopPropagation()
          close(true)
        }}
      >
        <div className={styles.body}>
          {renderAxis('Across', xColumn, xIsOptions, xDraft, setXDraft, true)}
          {renderAxis('Up', yColumn, yIsOptions, yDraft, setYDraft, xColumn === null)}
          {error && <p className={styles.error} role="alert">{error}</p>}
          <div className={styles.actions}>
            <button type="button" className={styles.button} disabled={!hasAnySetting} onClick={resetAll}>
              Reset
            </button>
            <div className={styles.rightActions}>
              <button type="button" className={styles.button} onClick={() => close(false)}>
                Cancel
              </button>
              <button type="button" className={`${styles.button} ${styles.primary}`} onClick={() => apply(false)}>
                Apply
              </button>
            </div>
          </div>
        </div>
      </div>
    </AnchoredPicker>
  )
}
