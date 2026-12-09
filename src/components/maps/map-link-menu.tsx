import { MAP_LINK_ENDS, MAP_LINK_STYLES, type MapDoc, type MapLink, type MapLinkEnds, type MapLinkStyle } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { linkLook } from '../../utils/maps/link-look'
import type { MenuEntry } from '../shared/MenuPopover'
import { LinkIcon, PencilIcon, TrashIcon } from '../shared/icons'
import { ArrowGlyph } from './MapKindGlyph'
import { LineColorGlyph, LineEndsGlyph, LineStyleGlyph, ReverseGlyph } from './MapLineGlyphs'
import styles from './MapItemMenu.module.css'

/** Each stroke's name. */
const STYLE_NAMES: Readonly<Record<MapLinkStyle, string>> = { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' }

/** Each choice of heads' name. */
const ENDS_NAMES: Readonly<Record<MapLinkEnds, string>> = { none: 'None', end: 'One end', both: 'Both ends' }

/** What a line's menu opens beside it: its label's field and its color picker. */
export interface LinkMenuActions {
  editLabel: () => void
  openColor: () => void
}

/** A line's strokes as radio entries, its own checked; a pick is one step. */
export function styleEntries(link: MapLink): MenuEntry[] {
  const { style } = linkLook(link)
  return MAP_LINK_STYLES.map((s): MenuEntry => ({
    kind: 'item',
    label: STYLE_NAMES[s],
    icon: <LineStyleGlyph style={s} />,
    radio: true,
    checked: style === s,
    onSelect: () => { useMapsStore.getState().setLinkStyle(link.id, s) },
  }))
}

/** A line's heads as radio entries (None, One end, Both ends), its own checked; a pick is one step. */
export function endsEntries(link: MapLink): MenuEntry[] {
  const { ends } = linkLook(link)
  return MAP_LINK_ENDS.map((e): MenuEntry => ({
    kind: 'item',
    label: ENDS_NAMES[e],
    icon: <LineEndsGlyph ends={e} />,
    radio: true,
    checked: ends === e,
    onSelect: () => { useMapsStore.getState().setLinkEnds(link.id, e) },
  }))
}

/**
 * A line's menu, one for both drawings: right-click a line or its label on
 * the canvas, a reference in the outline (or Shift+F10 on it), or an item's
 * Links on the canvas — the same entries as the bar over a selected line.
 * Each change is one undo step.
 */
export function linkMenuEntries(link: MapLink, actions: LinkMenuActions): MenuEntry[] {
  const store = useMapsStore.getState()
  const look = linkLook(link)
  return [
    { kind: 'item', label: 'Style', icon: <LineStyleGlyph style={look.style} />, children: styleEntries(link), childrenWidth: 170 },
    { kind: 'item', label: 'Ends', icon: <LineEndsGlyph ends={look.ends} />, children: endsEntries(link), childrenWidth: 170 },
    { kind: 'item', label: 'Color…', icon: <LineColorGlyph color={look.color} />, onSelect: actions.openColor },
    { kind: 'item', label: 'Edit label…', icon: <PencilIcon />, onSelect: actions.editLabel },
    { kind: 'item', label: 'Reverse', icon: <ReverseGlyph />, onSelect: () => { store.reverseLink(link.id) } },
    { kind: 'separator' },
    { kind: 'item', label: 'Remove', icon: <TrashIcon />, danger: true, onSelect: () => { store.removeLink(link.id) } },
  ]
}

/** An item's lines as one entry of its menu, each line opening its own menu (none without lines). */
export function linesEntry(doc: Pick<MapDoc, 'nodes' | 'links'>, nodeId: string, actions: (linkId: string) => LinkMenuActions): MenuEntry[] {
  const lines = doc.links.filter((l) => l.from === nodeId || l.to === nodeId)
  if (lines.length === 0) return []
  return [{
    kind: 'item',
    label: 'Links',
    childrenWidth: 280,
    children: lines.map((link): MenuEntry => {
      const otherId = link.from === nodeId ? link.to : link.from
      const otherNode = doc.nodes.find((n) => n.id === otherId)
      const other = otherNode?.text.trim() || (otherNode?.role === 'part' ? 'Untitled part' : 'Untitled item')
      const inward = link.arrow && link.to === nodeId
      return {
        kind: 'item',
        label: link.label ? `${link.label} · ${other}` : other,
        icon: link.arrow ? <span className={inward ? styles.inward : styles.menuGlyph}><ArrowGlyph /></span> : <LinkIcon size={14} />,
        childrenWidth: 200,
        children: linkMenuEntries(link, actions(link.id)),
      }
    }),
  }]
}
