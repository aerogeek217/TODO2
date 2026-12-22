/**
 * A map item's kind (question, option, for, against, …): a glyph and a
 * color, edited in Settings the way statuses and tags are. One row of the
 * `mapKinds` table each; the eight starters are written when there are no
 * kinds and no maps (with a map there, no kinds is the user's choice).
 *
 * Its icon is stored as a status's is: `icon`, one of the eight map glyphs,
 * is always there; an app line icon (`lineIcon`) or an emoji (`emoji`,
 * `emojiShow`) picked instead is drawn over it, and `icon` stays underneath,
 * so a build that knows neither still draws a glyph. What a kind means to
 * Maps (a question, an option, for, against, a risk) is its own `meaning`, apart
 * from its icon: a new icon never changes what a kind does.
 */

import { isEmoji, type DrawnIcon, type LineIconKey } from '../icon'

/** The kinds' glyphs, in the order the icon picker offers them first; each is drawn as an app line icon (`MAP_KIND_LINE_ICON`). */
export const MAP_KIND_ICONS = ['question', 'option', 'for', 'against', 'risk', 'decision', 'idea', 'action'] as const

type MapKindIcon = (typeof MAP_KIND_ICONS)[number]

/** What each glyph is called (the glyph picker's cells and tooltips). */
export const MAP_KIND_ICON_LABELS: Readonly<Record<MapKindIcon, string>> = {
  question: 'Question',
  option: 'Option',
  for: 'For',
  against: 'Against',
  risk: 'Risk',
  decision: 'Decision',
  idea: 'Idea',
  action: 'Action',
}

export function isMapKindIcon(v: unknown): v is MapKindIcon {
  return typeof v === 'string' && (MAP_KIND_ICONS as readonly string[]).includes(v)
}

/**
 * What a kind means to Maps, apart from how it is drawn: For and Against are
 * written `+` / `–` by Copy as text (and read back from a paste); a Question
 * box, or a box holding only Options, draws its items side by side; a
 * Question and a Risk are what Unresolved collects until marked resolved.
 */
const MAP_KIND_MEANINGS = ['question', 'option', 'for', 'against', 'risk'] as const

type MapKindMeaning = (typeof MAP_KIND_MEANINGS)[number]

export function isMapKindMeaning(v: unknown): v is MapKindMeaning {
  return typeof v === 'string' && (MAP_KIND_MEANINGS as readonly string[]).includes(v)
}

/**
 * The meaning a kind stored without one has: what its glyph meant before a
 * kind had a meaning of its own (the glyphs of the same names), else
 * none. Read once, as the kind is read; from then on it is the kind's.
 */
export function meaningOfGlyph(icon: unknown): MapKindMeaning | null {
  return isMapKindMeaning(icon) ? icon : null
}

/** What kind `kind` means: its own meaning; one stored before kinds had one, its glyph's (as the read gives it). */
export function mapKindMeaning(kind: Pick<MapKind, 'icon' | 'meaning'> | undefined): MapKindMeaning | null {
  if (!kind) return null
  return kind.meaning === undefined ? meaningOfGlyph(kind.icon) : kind.meaning
}

/** The glyph a kind whose stored one this build doesn't draw gets. */
export const DEFAULT_MAP_KIND_ICON: MapKindIcon = 'idea'

/** The app line icon each glyph is drawn as (for, against and risk are the app's plus, minus and warning). */
export const MAP_KIND_LINE_ICON: Readonly<Record<MapKindIcon, LineIconKey>> = {
  question: 'question',
  option: 'option',
  for: 'plus',
  against: 'minus',
  risk: 'warning',
  decision: 'decision',
  idea: 'idea',
  action: 'action',
}

export interface MapKind {
  id?: number
  name: string
  /** Its map glyph: drawn when it has no line icon or emoji, kept underneath them. */
  icon: MapKindIcon
  /**
   * What it means to Maps (`MAP_KIND_MEANINGS`); null: nothing (every kind
   * the user adds). Absent on a kind stored before kinds had one: it is read
   * from the glyph then (`meaningOfGlyph`), and kept from the next write.
   */
  meaning?: MapKindMeaning | null
  /** An app line icon drawn instead of the glyph (never one of the map glyphs' own: those go in `icon`). */
  lineIcon?: LineIconKey
  /** An emoji drawn instead of the glyph and any line icon: muted (one color, the kind's) unless `emojiShow` is `'color'`. */
  emoji?: string
  /** `'color'`: the emoji in its own colors. Absent: muted. Only with `emoji`. */
  emojiShow?: 'color'
  /** A hex color (`#rgb` / `#rrggbb`), the same in both themes, as a status's or tag's. */
  color: string
  sortOrder: number
}

export type PersistedMapKind = MapKind & { id: number }

/** A kind's longest name. */
export const MAP_KIND_NAME_MAX = 100

/** The color a kind whose stored one doesn't read gets: a neutral gray. */
export const NEUTRAL_MAP_KIND_COLOR = '#9a9a9a'

/**
 * The kinds written on Maps' first use, in order: what a new thought most
 * often is first, what weighs a choice last. What is to be done is a task,
 * so no kind is for it. The colors are the preset hues' (`HUE_PRESET_HEX`)
 * and a neutral gray for the two that carry no judgement.
 */
export const MAP_STARTER_KINDS: readonly Omit<MapKind, 'id' | 'sortOrder'>[] = [
  { name: 'Idea', icon: 'idea', meaning: null, color: '#7ec4bc' },
  { name: 'Goal', icon: 'action', lineIcon: 'flag', meaning: null, color: NEUTRAL_MAP_KIND_COLOR },
  { name: 'Question', icon: 'question', meaning: 'question', color: '#5b8def' },
  { name: 'Decision', icon: 'decision', meaning: null, color: '#a78bfa' },
  { name: 'Risk', icon: 'risk', meaning: 'risk', color: '#e9a23b' },
  { name: 'Option', icon: 'option', meaning: 'option', color: NEUTRAL_MAP_KIND_COLOR },
  { name: 'For', icon: 'for', meaning: 'for', color: '#4fb286' },
  { name: 'Against', icon: 'against', meaning: 'against', color: '#e07a9a' },
]

/** What a kind is drawn with. */
export type MapKindLook = Pick<MapKind, 'icon' | 'lineIcon' | 'emoji' | 'emojiShow'>

/** The map glyph an app line icon is, if it is one of theirs. */
function glyphOfLineIcon(key: LineIconKey): MapKindIcon | undefined {
  return MAP_KIND_ICONS.find((g) => MAP_KIND_LINE_ICON[g] === key)
}

/** What a kind is drawn with, as an icon: its emoji, else its line icon, else its glyph. */
export function mapKindIconValue(look: MapKindLook): Exclude<DrawnIcon, { kind: 'none' | 'status' }> {
  if (look.emoji != null && isEmoji(look.emoji)) {
    return look.emojiShow === 'color' ? { kind: 'emoji', emoji: look.emoji, show: 'color' } : { kind: 'emoji', emoji: look.emoji }
  }
  return { kind: 'line', key: look.lineIcon ?? MAP_KIND_LINE_ICON[look.icon] }
}

/**
 * A kind's look after the icon picker's pick: a map glyph replaces the
 * glyph (line icon and emoji gone); another line icon is drawn over the
 * glyph (emoji gone); an emoji is drawn over both, the glyph kept
 * underneath. `null` for No icon, which a kind never takes.
 */
export function mapKindLookAfterPick(look: MapKindLook, icon: DrawnIcon): MapKindLook | null {
  if (icon.kind === 'line') {
    const glyph = glyphOfLineIcon(icon.key)
    return glyph ? { icon: glyph } : { icon: look.icon, lineIcon: icon.key }
  }
  if (icon.kind === 'emoji') return { icon: look.icon, emoji: icon.emoji, ...(icon.show === 'color' ? { emojiShow: 'color' as const } : {}) }
  return null
}

/** `kind` with its look replaced by `look` (no stale line icon or emoji left behind). */
export function withMapKindLook<K extends MapKind>(kind: K, look: MapKindLook): K {
  const next: K = { ...kind }
  delete next.lineIcon
  delete next.emoji
  delete next.emojiShow
  return { ...next, ...look }
}
