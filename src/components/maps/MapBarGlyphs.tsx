import type { ReactNode } from 'react'

/**
 * The selection bar's glyphs the app's icon family has no word for, in its
 * line style (16×16, stroke 1.6, round): a type (a tag), notes grouped into
 * a part (two notes in a titled box), what a timeline shows (rows of
 * bars), a chart's two axes and its bands, and a board's rows.
 */

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg width={14} height={14} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  )
}

/** A tag: a thing's type, while it has none. */
export function TypeGlyph() {
  return <Glyph><path d="M2.5 3.5v4.1c0 .4.2.8.5 1.1l5 5c.6.6 1.5.6 2.1 0l3.4-3.4c.6-.6.6-1.5 0-2.1l-5-5c-.3-.3-.7-.5-1.1-.5H4c-.8 0-1.5.7-1.5 1.5z" /><circle cx="5.5" cy="6" r=".9" /></Glyph>
}

/** Two notes in a titled box: Group into a box. */
export function GroupGlyph() {
  return <Glyph><rect x="2" y="2.5" width="12" height="11" rx="2" /><path d="M2 5.75h12" /><rect x="4.25" y="8" width="3" height="3.25" rx=".6" /><rect x="8.75" y="8" width="3" height="3.25" rx=".6" /></Glyph>
}

/** Rows of bars on an axis: what a timeline shows. */
export function ShowsGlyph() {
  return <Glyph><path d="M3 2.5v11M5.5 5h5M7.5 8h5.5M5.5 11h3.5" /></Glyph>
}

/** An arrow along the bottom: the column a chart draws across. */
export function AcrossGlyph() {
  return <Glyph><path d="M2.5 3v9.5h11" opacity=".45" /><path d="M5.5 8.5h7M10 6l2.5 2.5L10 11" /></Glyph>
}

/** An arrow up the side: the column a chart draws up. */
export function UpGlyph() {
  return <Glyph><path d="M2.5 3v9.5h11" opacity=".45" /><path d="M7.5 10V3.5M5 6l2.5-2.5L10 6" /></Glyph>
}

/** A plot cut in four: a chart's bands. */
export function BandsGlyph() {
  return <Glyph><rect x="2.5" y="2.5" width="11" height="11" rx="2" /><path d="M8 2.5v11M2.5 8h11" strokeDasharray="1.6 2" /></Glyph>
}

/** A box cut across in three: a board's rows. */
export function RowsGlyph() {
  return <Glyph><rect x="2" y="2.5" width="12" height="11" rx="2" /><path d="M2 6.25h12M2 9.75h12" /></Glyph>
}

/** A ruler: how much time a timeline shows. */
export function ScaleGlyph() {
  return <Glyph><rect x="1.5" y="5" width="13" height="6" rx="1.5" /><path d="M4.5 5v2.25M8 5v3M11.5 5v2.25" /></Glyph>
}

export function CompareGlyph() {
  return <Glyph><rect x="1.5" y="2.5" width="13" height="11" rx="2" /><path d="M8 3v10M4 6h1.5m5 0H12M4 9h1.5m5 0H12" /></Glyph>
}

export function FocusGlyph() {
  return <Glyph><path d="M2 6V3a1 1 0 0 1 1-1h3m4 0h3a1 1 0 0 1 1 1v3m0 4v3a1 1 0 0 1-1 1h-3m-4 0H3a1 1 0 0 1-1-1v-3" /><circle cx="8" cy="8" r="2" /></Glyph>
}

/** Sigma mark: a board's lane total metric. */
export function TotalGlyph() {
  return <Glyph><path d="M12.5 3.5H4.5l4 4.5-4 4.5h8" /></Glyph>
}

/** Axis bounds and direction: a chart's Axes… dialog. */
export function AxesGlyph() {
  return <Glyph><path d="M3 2.5v11h10.5M5.5 11.5v2M9.5 11.5v2M1.5 6h2M1.5 9.5h2M6.5 6.5l3-3m0 0H7m2.5 0V6" /></Glyph>
}
