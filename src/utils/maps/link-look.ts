import type { MapLink, MapLinkEnds, MapLinkStyle } from '../../models/maps/map-doc'

/**
 * A line's look, read off its stored fields and written back in their one
 * stored form. A line stores only what differs from what its heads imply
 * (`MapLink`): a cross-link is dashed with no head, an arrow solid with one
 * head at `to`, so a line stored before lines had a look draws as it did.
 * Pure.
 */

/** A line's look, every part of it decided. */
export interface LinkLook {
  style: MapLinkStyle
  ends: MapLinkEnds
  /** Its own color (a hex), or null for the canvas's line color. */
  color: string | null
}

/** The stroke a line with heads `ends` has unless it says otherwise: dashed with none, solid with any. */
export function defaultStyle(ends: MapLinkEnds): MapLinkStyle {
  return ends === 'none' ? 'dashed' : 'solid'
}

/** Line `link`'s heads. */
export function linkEnds(link: Pick<MapLink, 'arrow' | 'ends'>): MapLinkEnds {
  return link.ends === 'both' ? 'both' : link.arrow ? 'end' : 'none'
}

/** Line `link`'s look. */
export function linkLook(link: Pick<MapLink, 'arrow' | 'ends' | 'style' | 'color'>): LinkLook {
  const ends = linkEnds(link)
  return { style: link.style ?? defaultStyle(ends), ends, color: link.color ?? null }
}

/**
 * `link` with look `look`, in its one stored form: a head at `to` is `arrow`,
 * heads at both ends `ends: 'both'`, the stroke only when it is not the
 * heads' own, the color only when it has one.
 */
export function withLook(link: MapLink, look: LinkLook): MapLink {
  const { arrow: _a, ends: _e, style: _s, color: _c, ...rest } = link
  void _a
  void _e
  void _s
  void _c
  return {
    ...rest,
    ...(look.ends === 'end' ? { arrow: true as const } : {}),
    ...(look.ends === 'both' ? { ends: 'both' as const } : {}),
    ...(look.style !== defaultStyle(look.ends) ? { style: look.style } : {}),
    ...(look.color !== null ? { color: look.color } : {}),
  }
}

/** Whether two looks are the same. */
export function sameLook(a: LinkLook, b: LinkLook): boolean {
  return a.style === b.style && a.ends === b.ends && a.color === b.color
}
