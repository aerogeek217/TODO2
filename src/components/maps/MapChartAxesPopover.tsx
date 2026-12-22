import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { MapChartAxis, MapGridColumn } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { cellNumber } from '../../utils/maps/map-cells'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { usePopoverFocus } from '../shared/use-popover-focus'
import styles from './MapChartAxesPopover.module.css'

interface AxisDraft {
  min: string
  max: string
  reverse: boolean
}

/** A bound as typed: a number as a cell reads one (`1,200`, `$500`, `50%`), or blank for Auto. */
function parseBound(raw: string): { ok: true; value: number | undefined } | { ok: false } {
  if (raw.trim() === '') return { ok: true, value: undefined }
  const n = cellNumber(raw)
  return n === null ? { ok: false } : { ok: true, value: n }
}

function validateAxis(draft: AxisDraft, isOptions: boolean): { ok: true; axis: MapChartAxis | null } | { ok: false; error: string } {
  if (isOptions) {
    return { ok: true, axis: draft.reverse ? { reverse: true } : null }
  }
  const lo = parseBound(draft.min)
  const hi = parseBound(draft.max)
  if (!lo.ok || !hi.ok) return { ok: false, error: 'Enter a number, or leave it blank for Auto.' }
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
 * What `draft` keeps as the popover closes on it: a bound that does not read
 * stays as it was (`now`), and a least above the most changes places with it.
 */
function keptAxis(draft: AxisDraft, now: MapChartAxis | undefined, isOptions: boolean): MapChartAxis | null {
  const lo = parseBound(draft.min)
  const hi = parseBound(draft.max)
  let min = lo.ok ? lo.value : now?.min
  let max = hi.ok ? hi.value : now?.max
  if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min]
  // One number at both ends is no range: the bounds stay as they were.
  if (min !== undefined && min === max) {
    min = now?.min
    max = now?.max
  }
  const out: MapChartAxis = {}
  if (!isOptions && min !== undefined) out.min = min
  if (!isOptions && max !== undefined) out.max = max
  if (draft.reverse) out.reverse = true
  return Object.keys(out).length > 0 ? out : null
}

/**
 * Chart Axes… popover: configures Auto vs fixed min/max bounds (numeric axes)
 * and independent reversal (numeric and option axes) for Across and Up,
 * committing both together in one undo step (`maps-store.setChartAxes`).
 * However it closes what was typed is kept; Enter and Done say first what
 * does not read.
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

  /** Writes both axes, if anything of them changed, and closes. */
  const finish = (byKey: boolean, x: MapChartAxis | null, y: MapChartAxis | null) => {
    if (done.current) return
    done.current = true
    const { openMapId, setChartAxes } = useMapsStore.getState()
    if (openMapId === mapId) {
      setChartAxes(chartId, {
        ...(xColumn ? { xAxis: x } : {}),
        ...(yColumn ? { yAxis: y } : {}),
      })
    }
    onClose(byKey)
  }

  const close = (byKey: boolean) => finish(byKey, keptAxis(xDraft, xAxis, xIsOptions), keptAxis(yDraft, yAxis, yIsOptions))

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
    finish(byKey, xv.axis, yv.axis)
  }

  const resetAll = () => {
    setXDraft({ min: '', max: '', reverse: false })
    setYDraft({ min: '', max: '', reverse: false })
    setError(null)
  }

  const hasAnySetting = xDraft.min.trim() !== '' || xDraft.max.trim() !== '' || xDraft.reverse
    || yDraft.min.trim() !== '' || yDraft.max.trim() !== '' || yDraft.reverse

  // A press anywhere else keeps what was typed and closes. The canvas holds back a press's default, so the
  // `mousedown` the popover's own outside-click listens for may never come: the press itself is heard.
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
              <button type="button" className={`${styles.button} ${styles.primary}`} onClick={() => apply(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      </div>
    </AnchoredPicker>
  )
}
