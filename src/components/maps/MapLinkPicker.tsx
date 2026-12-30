import { useMemo, useRef, useState } from 'react'
import type { MapDoc } from '../../models/maps/map-doc'
import { linkTargets } from '../../utils/maps/map-links'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { ChipSelector } from '../shared/ChipSelector'

/** Nothing is ticked: a pick is one choice, not a toggle. */
const NONE = new Set<number>()

/**
 * Connect to… / Arrow to… by name: the map's items in the app's search picker,
 * under the line it was opened from (the outline, or the canvas by keyboard).
 * Only the items, notes and parts a line may go to are listed (not the node
 * itself, a timeline, a part it is in or a node in it, or one already joined
 * to it). A pick makes the line; Esc or a click off makes none.
 */
export function MapLinkPicker({ map, from, arrow, anchor, onPick, onClose }: {
  map: Pick<MapDoc, 'nodes' | 'links'>
  from: string
  arrow: boolean
  anchor: HTMLElement
  onPick: (to: string) => void
  onClose: () => void
}) {
  const anchorRef = useRef<HTMLElement | null>(anchor)
  // Fixed on open: the list doesn't shift under the pointer as the map changes.
  const [targets] = useState(() => linkTargets(map, from))
  const items = useMemo(() => targets.map((n, i) => ({ id: i, name: n.text.trim() || (n.role === 'part' ? 'Untitled box' : 'Untitled item') })), [targets])
  return (
    <AnchoredPicker anchorRef={anchorRef} onClose={onClose}>
      <div data-map-link-picker="">
        <ChipSelector
          items={items}
          selectedIds={NONE}
          placeholder={arrow ? 'Arrow to…' : 'Connect to…'}
          onToggle={(i) => {
            const to = targets[i]
            if (to) onPick(to.id)
          }}
          onClose={onClose}
        />
      </div>
    </AnchoredPicker>
  )
}
