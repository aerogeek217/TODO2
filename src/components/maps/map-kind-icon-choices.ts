import { MAP_KIND_ICON_LABELS, MAP_KIND_ICONS, MAP_KIND_LINE_ICON } from '../../models/maps/map-kind'
import { LINE_ICON_CHOICES, type IconChoice } from '../shared/icon-picker-choices'

/** The line icons that are the map glyphs: offered once, first, under the glyphs' own names. */
const GLYPH_KEYS = new Set<string>(Object.values(MAP_KIND_LINE_ICON))

/**
 * The kinds editor's Icons tab: the eight map glyphs first (Question …
 * Action, as the types call them), then the app's other line icons in their
 * own order.
 */
export const MAP_KIND_ICON_CHOICES: readonly IconChoice[] = [
  ...MAP_KIND_ICONS.map((g): IconChoice => ({ value: { kind: 'line', key: MAP_KIND_LINE_ICON[g] }, label: MAP_KIND_ICON_LABELS[g] })),
  ...LINE_ICON_CHOICES.filter((c) => !(c.value.kind === 'line' && GLYPH_KEYS.has(c.value.key))),
]
