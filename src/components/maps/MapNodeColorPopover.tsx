import { useId, useRef, useState, type RefObject } from 'react'
import { useMapsStore } from '../../stores/maps/maps-store'
import { presetHueOf } from '../../utils/layout-hue'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { ColorPicker } from '../shared/ColorPicker'
import styles from './MapLinkColorPopover.module.css'

/** The color shown picked while the things have none of their own (no preset reads checked; the custom swatch starts from it). */
const NONE_SHOWN = '#8f8a83'

/**
 * The color of a part, a note or a selection of them, in the app's color
 * picker: **Same as type** (none of their own) first, then the preset
 * swatches and a custom color. A swatch is one step; a custom color dragged
 * or typed is one step for as long as the picker stays open.
 */
export function MapNodeColorPopover({ mapId, ids, findAnchor, onClose }: {
  mapId: number
  ids: readonly string[]
  /** What it opens at, found as drawn when it is placed (the bar's Color button, else the thing). */
  findAnchor: () => HTMLElement | null
  onClose: () => void
}) {
  const [anchorRef] = useState<RefObject<HTMLElement | null>>(() => ({
    get current() { return findAnchor() },
  }))
  // Their own color while they share one (null: none of their own); several colors: no choice ('').
  const color = useMapsStore((s) => {
    const nodes = s.maps.find((m) => m.id === mapId)?.nodes.filter((n) => ids.includes(n.id)) ?? []
    const own = new Set(nodes.map((n) => n.color ?? null))
    return own.size === 1 ? ([...own][0] ?? null) : ''
  })
  const name = useId()
  // This picker's own: a custom color dragged in it is one step.
  const session = useId()
  /** The merge key of the custom color being dragged, until a swatch is picked. */
  const custom = useRef(0)
  const set = (hex: string | null) => {
    const preset = hex === null || presetHueOf(hex) !== null
    if (preset) custom.current += 1
    useMapsStore.getState().setNodesColor(ids, hex, preset ? undefined : `maps:nodecolor:${mapId}:${ids.join(',')}:${session}:${custom.current}`)
  }
  const sameAsType = (
    <input
      type="radio"
      name={name}
      className={styles.default}
      checked={color === null}
      onChange={() => set(null)}
      aria-label="Same as type"
      data-tooltip="Same as type"
      data-hue="type"
    />
  )
  return (
    <AnchoredPicker anchorRef={anchorRef} onClose={onClose} closeOnEscape dialogLabel="Color">
      <div className={styles.popover} data-map-node-color="">
        <ColorPicker value={color || NONE_SHOWN} onChange={(hex) => set(hex)} before={sameAsType} />
      </div>
    </AnchoredPicker>
  )
}
