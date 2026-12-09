import { mapKindIconValue, type MapKindLook } from '../../models/maps/map-kind'
import { AppIcon } from '../shared/AppIcon'

/**
 * A map kind's mark: its icon drawn by the app's own icon component
 * (`AppIcon`) — a map glyph or another line icon in the color around it (the
 * kind's), an emoji muted in that color or in its own colors.
 */
export function MapKindMark({ kind, size = 14 }: { kind: MapKindLook; size?: number }) {
  return <AppIcon icon={mapKindIconValue(kind)} size={size} />
}

/** An arrow, in the same line style: an arrow between items (Arrow to…, an arrow's reference and menu). */
export function ArrowGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M3 8h9.5M9 4.5 12.5 8 9 11.5" />
    </svg>
  )
}

/** The map's own glyph (a framed box with lines), as the sidebar's Maps button draws it: on a map's tab. */
export function MapGlyph({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <rect x="4.5" y="5.5" width="3.5" height="5" rx="1" />
      <path d="M10.5 6h1M10.5 8.5h1" />
    </svg>
  )
}
