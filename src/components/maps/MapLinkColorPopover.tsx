import { useId, useRef, useState, type RefObject } from 'react'
import { useMapsStore } from '../../stores/maps/maps-store'
import { presetHueOf } from '../../utils/layout-hue'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { ColorPicker } from '../shared/ColorPicker'
import styles from './MapLinkColorPopover.module.css'

/** The color shown picked while a line has none of its own (the picker's custom swatch starts from it). */
const DEFAULT_SHOWN = '#8f8a83'

/**
 * A line's color, in the app's color picker: Default (the canvas's line
 * color, none of its own) first, then the preset swatches and a custom
 * color. A swatch is one step; a custom color dragged or typed is one step
 * for as long as the picker stays open.
 */
export function MapLinkColorPopover({ mapId, linkId, findAnchor, onClose }: {
  mapId: number
  linkId: string
  /** What it opens at, found as drawn when it is placed (the bar's Color button, a line's label or middle, a reference). */
  findAnchor: () => HTMLElement | null
  onClose: () => void
}) {
  const [anchorRef] = useState<RefObject<HTMLElement | null>>(() => ({
    get current() { return findAnchor() },
  }))
  const color = useMapsStore((s) => s.maps.find((m) => m.id === mapId)?.links.find((l) => l.id === linkId)?.color ?? null)
  const name = useId()
  // This picker's own: a custom color dragged in it is one step.
  const session = useId()
  /** The merge key of the custom color being dragged, until a swatch is picked. */
  const custom = useRef(0)
  const set = (hex: string | null) => {
    const preset = hex === null || presetHueOf(hex) !== null
    if (preset) custom.current += 1
    useMapsStore.getState().setLinkColor(linkId, hex, preset ? undefined : `maps:linkcolor:${mapId}:${linkId}:${session}:${custom.current}`)
  }
  const defaultSwatch = (
    <input
      type="radio"
      name={name}
      className={styles.default}
      checked={color === null}
      onChange={() => set(null)}
      aria-label="Default"
      data-tooltip="Default"
      data-hue="default"
    />
  )
  return (
    <AnchoredPicker anchorRef={anchorRef} onClose={onClose} closeOnEscape dialogLabel="Line color">
      <div className={styles.popover} data-map-link-color="">
        <ColorPicker value={color ?? DEFAULT_SHOWN} onChange={(hex) => set(hex)} before={defaultSwatch} />
      </div>
    </AnchoredPicker>
  )
}
