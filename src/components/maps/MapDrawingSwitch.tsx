import type { MapView } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { SegmentedControl, type SegmentOption } from '../shared/SegmentedControl'
import styles from './MapDrawingSwitch.module.css'

const DRAWINGS: readonly SegmentOption<MapView>[] = [
  { value: 'canvas', label: 'Canvas' },
  { value: 'outline', label: 'Outline' },
]

/**
 * The open map's drawing: Canvas or Outline. One map, two
 * drawings; the switch is view state (remembered with the map, never an
 * undo step). The app's segmented switch in its toolbar look.
 */
export function MapDrawingSwitch() {
  const view = useMapsStore((s) => s.maps.find((m) => m.id === s.openMapId)?.view)
  if (view === undefined) return null
  return (
    <SegmentedControl
      options={DRAWINGS}
      value={view}
      onChange={(next) => useMapsStore.getState().setView(next)}
      semantics="toggle"
      look="toolbar"
      aria-label="Drawing"
      className={styles.place}
    />
  )
}
