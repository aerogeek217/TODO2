import type { ReactNode } from 'react'
import type { MapLinkEnds, MapLinkStyle } from '../../models/maps/map-doc'

/**
 * The glyphs a line's look is picked by, in the app's line-icon style
 * (16×16, stroke 1.6, round): a line drawn solid, dashed or dotted; its
 * heads; Reverse; and a line's color as a dot.
 */

function Glyph({ size = 14, children }: { size?: number; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  )
}

/** A short line drawn in `style`: dashed is three square-ended dashes with clear gaps, so it reads at 14px. */
export function LineStyleGlyph({ style, size }: { style: MapLinkStyle; size?: number }) {
  if (style === 'dashed') return <Glyph size={size}><path d="M1.5 8h13" strokeDasharray="3 2" strokeLinecap="butt" /></Glyph>
  return <Glyph size={size}><path d="M2.5 8h11" strokeDasharray={style === 'dotted' ? '0.1 2.8' : undefined} /></Glyph>
}

/** A short line with `ends`' heads. */
export function LineEndsGlyph({ ends, size }: { ends: MapLinkEnds; size?: number }) {
  return (
    <Glyph size={size}>
      <path d={ends === 'none' ? 'M2.5 8h11' : ends === 'end' ? 'M2.5 8h10.5' : 'M3 8h10'} />
      {ends !== 'none' && <path d="M10.5 5 13.5 8l-3 3" />}
      {ends === 'both' && <path d="M5.5 5 2.5 8l3 3" />}
    </Glyph>
  )
}

/** Two arrows passing each other: a line's ends swapped. */
export function ReverseGlyph({ size }: { size?: number }) {
  return <Glyph size={size}><path d="M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13" /></Glyph>
}

/** A line's color: a dot of it, or (none of its own) a ring in the line's own color. */
export function LineColorGlyph({ color, size = 14 }: { color: string | null; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {color
        ? <circle cx="8" cy="8" r="5.5" fill={color} stroke="var(--color-border-strong)" strokeWidth="1" />
        : <circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" />}
    </svg>
  )
}
