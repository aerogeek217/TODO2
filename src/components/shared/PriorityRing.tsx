import { useId, type CSSProperties } from 'react'
import { MARKER_COLOR, priorityRing, type MarkerSummary } from '../../utils/markers'
import type { MarkerKey } from '../../models'
import styles from './PriorityRing.module.css'

/** The ring's stroke, px (the plain box's border weight): drawn half of it in from the box's edge, so its outer edge is the box's. */
const STROKE = 1.5
/** The box's corner, px: a row's checkbox (`--radius-checkbox`), and a Lines box's. */
const BOX_CORNER = 5
const LINES_CORNER = 4
/** Focus's thin solid ring just outside the box, px, under its glow's light. */
const FOCUS_RING = 1
/** Urgent only by its due date: a fine dash, px (finer than `border: dashed` can draw). */
const DASH = 2
const GAP = 1.5
/**
 * Focus's glow around the box, as shares of its side: the blur (4px at a
 * row's 18px box, 2.5px at a Lines box's 11px) and the spread (1px / 0.5px)
 * — tight, so it reads as the box's own light, not a haze over its row.
 */
const GLOW_BLUR = 0.22
const GLOW_SPREAD = 0.05
const half = (n: number) => Math.round(n * 2) / 2
/** How far up each side, from the far corner, a dog-ear's fold runs, px (as `task/DogEar`'s). */
const FOLD = 6.5
/** A dog-ear's flap: its colour, faintly. */
const FLAP_OPACITY = 0.32
/** The plain checkbox's border, px (`task/DogEar` draws its folded outline at this weight). */
const BOX_BORDER = 1.5

/**
 * A dog-eared box's outer edge, `size` px square with corners of `r`: the
 * box's own rounded square, its bottom-right corner cut along the fold's
 * outer edge — the line x + y = 2e − FOLD (e: the outline's far edge, `half`
 * a stroke in) moved half a stroke out. Focus's glow is drawn round it.
 */
function foldedEdge(size: number, r: number, half: number): string {
  const c = 2 * (size - half) - FOLD + half * Math.SQRT2
  const n = (v: number) => Math.round(v * 1000) / 1000
  const arc = `A${r} ${r} 0 0 1`
  return `M${r} 0H${size - r}${arc} ${size} ${r}V${n(c - size)}L${n(c - size)} ${size}H${r}${arc} 0 ${size - r}V${r}${arc} ${r} 0Z`
}

/**
 * The tints inside an Urgent / Important ring (about 14% / 12% of its colour). A split ring's fades from Urgent's, top
 * right, to Important's, bottom left.
 */
const FILL: Partial<Record<MarkerKey, string>> = {
  urgent: 'var(--color-marker-urgent-fill)',
  important: 'var(--color-marker-important-fill)',
}

/** A dashed part's `pathLength`: a whole number of dash periods, so the dashes meet evenly where the path closes. */
function dashedLength(length: number): number {
  return Math.max(1, Math.round(length / (DASH + GAP))) * (DASH + GAP)
}

/**
 * A task's priority drawn on its checkbox, the same at every zoom:
 * Urgent and Important as an SVG ring over the box, `size` px square — one
 * thin ring in the marker's colour with a tint inside, or Urgent + Important
 * as a split ring (top-right urgent, bottom-left important) over a tint
 * that fades from the one into the other; urgent only by its due date
 * finely dashed, with no tint of its own —, and Focus as a thin solid ring
 * just outside the box under a tight glow, both in the Focus colour
 * (`[data-focus-glow]`): with a priority's ring, or around the box's own
 * plain border. Nothing for no priority or a
 * completed task (the checked box as it is) — only, with a `label`, an
 * empty element that carries the name. Decorative unless `label` names it —
 * the desktop row's marker gutter carries the name.
 */
export function PriorityRing({ summary, completed, size, corner, label, dogEar = false, focusRing = true }: {
  summary: Pick<MarkerSummary, 'focus' | 'urgent' | 'important'>
  completed: boolean
  /** The box's side, px. */
  size: number
  /** The box's corner radius, px, where it isn't a checkbox's or a Lines box's (a List board square's 2px). */
  corner?: number
  /** The ring's accessible name (the phone row's: it has no gutter); absent = hidden from assistive tech. */
  label?: string
  /**
   * An often delayed task's dog-ear: the ring's bottom-right corner folded
   * in, `FOLD` px up each side, with the flap over the box in the ring's
   * colour (a split ring's urgent). Only where a ring draws: a plain box
   * draws `task/DogEar`. Focus's glow follows the fold either way: drawn
   * round the folded edge in SVG (blurred, the box's inside masked out, as
   * a box-shadow leaves it) instead of the rounded span.
   */
  dogEar?: boolean
  /**
   * `false`: Focus is its glow alone, without the thin ring — the List board's squares, packed too close for a ring
   * outside each.
   */
  focusRing?: boolean
}) {
  const ring = priorityRing(summary, completed)
  const ids = useId().replace(/[^\w-]/g, '')
  const named = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const }
  // Nothing to draw (no priority, a completed task): a named ring still says it — `No priority`, or a completed task's own.
  if (ring.kind === 'none' && !ring.focusGlow) return label ? <span className={styles.name} {...named} data-priority-name="" /> : null
  const boxCorner = corner ?? (size >= 16 ? BOX_CORNER : LINES_CORNER)
  const blur = half(size * GLOW_BLUR)
  const spread = half(size * GLOW_SPREAD)
  // Named here when there is no ring to carry the name.
  const glowNamed = ring.kind === 'none' ? named : { 'aria-hidden': true as const }
  let glow = null
  if (ring.focusGlow && dogEar) {
    // Folded: the box-shadow's look drawn round the folded edge — the edge grown by the spread, blurred (a box-shadow's
    // blur is twice its Gaussian's deviation), and nothing inside the box, so the cut corner is lit like the rest.
    const edge = foldedEdge(size, boxCorner, ring.kind === 'none' ? BOX_BORDER / 2 : STROKE / 2)
    glow = (
      <svg className={styles.glow} width={size} height={size} viewBox={`0 0 ${size} ${size}`} overflow="visible" data-focus-glow="" data-folded="" focusable="false" {...glowNamed}>
        <defs>
          <filter id={`${ids}-blur`} x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation={blur / 2} />
          </filter>
          <mask id={`${ids}-out`} maskUnits="userSpaceOnUse" x={-size} y={-size} width={3 * size} height={3 * size}>
            <rect x={-size} y={-size} width={3 * size} height={3 * size} fill="white" />
            <path d={edge} fill="black" />
          </mask>
        </defs>
        <g mask={`url(#${ids}-out)`}>
          <path
            d={edge}
            filter={`url(#${ids}-blur)`}
            style={{ fill: 'var(--color-marker-focus-glow)', stroke: 'var(--color-marker-focus-glow)', strokeWidth: 2 * spread, strokeLinejoin: 'miter' }}
          />
          {/* The thin ring: the edge stroked, its inner half under the mask. */}
          {focusRing && <path d={edge} style={{ fill: 'none', stroke: MARKER_COLOR.focus, strokeWidth: 2 * FOCUS_RING, strokeLinejoin: 'miter' }} data-focus-ring="" />}
        </g>
      </svg>
    )
  } else if (ring.focusGlow) {
    const light = `0 0 ${blur}px ${spread}px var(--color-marker-focus-glow)`
    glow = (
      <span
        className={styles.glow}
        style={{ borderRadius: boxCorner, boxShadow: focusRing ? `0 0 0 ${FOCUS_RING}px ${MARKER_COLOR.focus}, ${light}` : light }}
        data-focus-glow=""
        {...glowNamed}
      />
    )
  }
  if (ring.kind === 'none') return glow
  const lo = STROKE / 2
  const hi = size - STROKE / 2
  const side = hi - lo
  // The ring's centre line follows the box's corner, half the stroke in.
  const r = Math.max(0, boxCorner - STROKE / 2)
  const perimeter = 4 * (side - 2 * r) + 2 * Math.PI * r
  // A dog-ear cuts the bottom-right corner at `f` up each side: its two straight runs past the fold and its
  // quarter arc go, the fold's diagonal comes.
  const f = hi - FOLD
  const cut = 2 * (hi - r - f) + (Math.PI * r) / 2
  const fold = FOLD * Math.SQRT2
  const part = (marker: MarkerKey, fill: boolean, dashed: boolean, length: number): {
    style: CSSProperties
    pathLength?: number
    strokeDasharray?: string
    'data-ring-part': MarkerKey
    'data-dashed'?: ''
  } => ({
    style: { stroke: MARKER_COLOR[marker], fill: fill ? (FILL[marker] ?? 'none') : 'none' },
    ...(dashed ? { pathLength: dashedLength(length), strokeDasharray: `${DASH} ${GAP}`, 'data-dashed': '' as const } : {}),
    'data-ring-part': marker,
  })

  const arc = `A${r} ${r} 0 0 1`
  /** The whole outline, its bottom-right corner cut by the fold. */
  const foldedOutline = `M${lo + r} ${lo} H${hi - r} ${arc} ${hi} ${lo + r} V${f} L${f} ${hi} H${lo + r} ${arc} ${lo} ${hi - r} V${lo + r} ${arc} ${lo + r} ${lo} Z`

  let body
  let flapMarker: MarkerKey
  let flapDashed: boolean
  if (ring.kind === 'split') {
    // Split where a CSS border would: through the top-left and bottom-right corners' 45° points.
    const k = r * (1 - Math.SQRT1_2)
    // Folded, urgent runs on through the fold to the bottom side, and important starts there.
    const urgent = dogEar
      ? `M${lo + k} ${lo + k} ${arc} ${lo + r} ${lo} H${hi - r} ${arc} ${hi} ${lo + r} V${f} L${f} ${hi}`
      : `M${lo + k} ${lo + k} ${arc} ${lo + r} ${lo} H${hi - r} ${arc} ${hi} ${lo + r} V${hi - r} ${arc} ${hi - k} ${hi - k}`
    const important = dogEar
      ? `M${f} ${hi} H${lo + r} ${arc} ${lo} ${hi - r} V${lo + r} ${arc} ${lo + k} ${lo + k}`
      : `M${hi - k} ${hi - k} ${arc} ${hi - r} ${hi} H${lo + r} ${arc} ${lo} ${hi - r} V${lo + r} ${arc} ${lo + k} ${lo + k}`
    // Each half's length: folded, urgent loses the corner's run down the right side and its arc's half and gains
    // the diagonal; important loses its run along the bottom past the fold and the arc's other half.
    const urgentLength = dogEar ? perimeter / 2 - cut / 2 + fold : perimeter / 2
    const importantLength = dogEar ? perimeter / 2 - cut / 2 : perimeter / 2
    // The tint under both halves: Urgent's colour from the top right fading into Important's at the bottom left; urgent
    // only by its due date brings none, so Important's fades in from nothing.
    const fade = `${ids}-fade`
    body = (
      <>
        <defs>
          <linearGradient id={fade} gradientUnits="userSpaceOnUse" x1={hi} y1={lo} x2={lo} y2={hi}>
            <stop offset="0.15" style={ring.urgentDashed ? { stopColor: FILL.important, stopOpacity: 0 } : { stopColor: FILL.urgent }} />
            <stop offset="0.85" style={{ stopColor: FILL.important }} />
          </linearGradient>
        </defs>
        {dogEar
          ? <path d={foldedOutline} style={{ fill: `url(#${fade})`, stroke: 'none' }} data-ring-tint="" />
          : <rect x={lo} y={lo} width={side} height={side} rx={r} style={{ fill: `url(#${fade})`, stroke: 'none' }} data-ring-tint="" />}
        <path d={urgent} {...part('urgent', false, ring.urgentDashed, urgentLength)} />
        <path d={important} {...part('important', false, false, importantLength)} />
      </>
    )
    flapMarker = 'urgent'
    flapDashed = ring.urgentDashed
  } else {
    const marker: MarkerKey = ring.kind
    const dashed = marker === 'urgent' && ring.urgentDashed
    if (dogEar) {
      body = <path d={foldedOutline} {...part(marker, !dashed, dashed, perimeter - cut + fold)} />
    } else {
      body = <rect x={lo} y={lo} width={side} height={side} rx={r} {...part(marker, !dashed, dashed, perimeter)} />
    }
    flapMarker = marker
    flapDashed = dashed
  }
  // The flap: a faint fill under the fold, and its two edges across the box, solid (the diagonal is the outline's).
  const flap = dogEar && (
    <>
      <path
        d={`M${hi} ${f} L${f} ${f} L${f} ${hi} Z`}
        style={{ fill: MARKER_COLOR[flapMarker], fillOpacity: FLAP_OPACITY, stroke: 'none' }}
        data-dog-ear-flap=""
      />
      <path d={`M${hi} ${f} L${f} ${f} L${f} ${hi}`} style={{ stroke: MARKER_COLOR[flapMarker], fill: 'none' }} data-dog-ear-flap="" />
      {/* A dashed ring's fold is drawn whole: dashes across the small flap read as noise. Round caps stay inside the ring's line. */}
      {flapDashed && (
        <path d={`M${hi} ${f} L${f} ${hi}`} strokeLinecap="round" style={{ stroke: MARKER_COLOR[flapMarker], fill: 'none' }} data-dog-ear-flap="" />
      )}
    </>
  )

  return (
    <>
      {glow}
      <svg
        className={styles.ring}
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        strokeWidth={STROKE}
        data-priority-ring={ring.kind}
        data-dog-ear={dogEar ? '' : undefined}
        {...named}
        focusable="false"
      >
        {body}
        {flap}
      </svg>
    </>
  )
}
