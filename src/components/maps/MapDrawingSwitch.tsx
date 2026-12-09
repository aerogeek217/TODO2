import type { MapView } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import styles from './MapDrawingSwitch.module.css'

const DRAWINGS: readonly { view: MapView; label: string }[] = [
  { view: 'canvas', label: 'Canvas' },
  { view: 'outline', label: 'Outline' },
]

/**
 * The open map's drawing: Canvas or Outline. One map, two
 * drawings; the switch is view state (remembered with the map, never an
 * undo step). Drawn as the Calendar's Month · Week control.
 */
export function MapDrawingSwitch() {
  const view = useMapsStore((s) => s.maps.find((m) => m.id === s.openMapId)?.view)
  if (view === undefined) return null
  return (
    <div className={styles.segmented} role="group" aria-label="Drawing">
      {DRAWINGS.map((d) => (
        <button
          key={d.view}
          type="button"
          className={`${styles.segment} ${view === d.view ? styles.segmentOn : ''}`}
          aria-pressed={view === d.view}
          onClick={() => useMapsStore.getState().setView(d.view)}
        >
          {d.label}
        </button>
      ))}
    </div>
  )
}
