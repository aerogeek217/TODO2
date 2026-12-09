import { useRef } from 'react'
import { MenuPopover, type MenuEntry } from '../shared/MenuPopover'

/** The kind picker, under the kind glyph it was opened from (the checked kind focused). */
export function MapKindPicker({ anchor, entries, onClose }: { anchor: HTMLElement; entries: readonly MenuEntry[]; onClose: () => void }) {
  const anchorRef = useRef<HTMLElement | null>(anchor)
  return <MenuPopover anchorRef={anchorRef} width={200} label="Type" entries={entries} focusChecked onClose={onClose} />
}
