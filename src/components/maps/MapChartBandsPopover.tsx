import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { MAP_CHART_BANDS_MAX, MAP_CHART_BANDS_MIN, type MapChartBands } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { usePopoverFocus } from '../shared/use-popover-focus'
import styles from './MapChartBandsPopover.module.css'

/** The count typed in a field: a whole number of bands a chart can have, else null. */
function countOf(text: string): number | null {
  const t = text.trim()
  if (!/^\d+$/.test(t)) return null
  const n = Number(t)
  return n >= MAP_CHART_BANDS_MIN && n <= MAP_CHART_BANDS_MAX ? n : null
}

/**
 * A chart's bands counted one way and the other (Bands › Other…), in a
 * popover under the chart's title (the formula popover's shell): **Across**
 * and **Up**, each a whole number from 2 to 12. Enter keeps them and Esc
 * drops them; a click elsewhere keeps them when both read. A count that
 * does not read marks its field and keeps the popover open. Keeping is one
 * undo step (`maps-store.setChartBands`).
 */
export function MapChartBandsPopover({ mapId, chartId, bands, findAnchor, onClose }: {
  mapId: number
  chartId: string
  /** The chart's bands as they are (none: 2 by 2 to start from). */
  bands: MapChartBands | undefined
  /** What it opens under, found as drawn when it is placed (the bar's Bands button, else the chart's title). */
  findAnchor: () => HTMLElement | null
  /** `byKey`: closed from the keyboard, so the focus goes back to the page. */
  onClose: (byKey: boolean) => void
}) {
  const [anchorRef] = useState<RefObject<HTMLElement | null>>(() => ({
    get current() { return findAnchor() },
  }))
  const [x, setX] = useState(String(bands?.x ?? MAP_CHART_BANDS_MIN))
  const [y, setY] = useState(String(bands?.y ?? MAP_CHART_BANDS_MIN))
  const [tried, setTried] = useState(false)
  const firstRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const done = useRef(false)
  // Tab and Shift+Tab go round inside it, as in the app's other popovers that hold the keyboard.
  const onTab = usePopoverFocus({ open: true, panelRef, triggerRef: anchorRef })

  useLayoutEffect(() => {
    firstRef.current?.focus({ preventScroll: true })
    firstRef.current?.select()
  }, [])

  /** Writes the counts typed, if both read; whether they did. */
  const keep = (): boolean => {
    const across = countOf(x)
    const up = countOf(y)
    if (across === null || up === null) {
      setTried(true)
      return false
    }
    const { openMapId, setChartBands } = useMapsStore.getState()
    if (openMapId === mapId) setChartBands(chartId, { x: across, y: up })
    return true
  }

  const close = (byKey: boolean) => {
    if (done.current) return
    done.current = true
    onClose(byKey)
  }

  // A press anywhere else keeps counts that read and closes. The canvas holds back a press's default, so the
  // `mousedown` the popover's own outside-click listens for may never come: the press itself is heard.
  const latest = useRef({ keep, close })
  useLayoutEffect(() => { latest.current = { keep, close } })
  useEffect(() => {
    const onPress = (e: PointerEvent) => {
      const own = panelRef.current?.closest('[data-anchored-picker]')
      if (own && e.target instanceof Node && own.contains(e.target)) return
      latest.current.keep()
      latest.current.close(false)
    }
    document.addEventListener('pointerdown', onPress, true)
    return () => document.removeEventListener('pointerdown', onPress, true)
  }, [])

  const field = (label: string, value: string, set: (text: string) => void, first: boolean) => {
    const bad = tried && countOf(value) === null
    return (
      <label className={styles.count}>
        <span className={styles.countLabel}>{label}</span>
        <input
          ref={first ? firstRef : undefined}
          className={`${styles.field} ${bad ? styles.invalid : ''}`}
          value={value}
          inputMode="numeric"
          maxLength={2}
          aria-invalid={bad || undefined}
          data-tooltip={bad ? `A whole number from ${MAP_CHART_BANDS_MIN} to ${MAP_CHART_BANDS_MAX}` : undefined}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              if (keep()) close(true)
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              close(true)
            }
          }}
        />
      </label>
    )
  }

  return (
    <AnchoredPicker anchorRef={anchorRef} anchorIsInside={false} onClose={() => close(false)} dialogLabel="Bands">
      <div ref={panelRef} className={styles.popover} data-map-chart-bands="" onKeyDown={onTab}>
        <div className={styles.body}>
          {field('Across', x, setX, true)}
          {field('Up', y, setY, false)}
        </div>
      </div>
    </AnchoredPicker>
  )
}
