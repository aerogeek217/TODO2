import { useRef } from 'react'
import { MenuPopover, type MenuEntry } from '../shared/MenuPopover'

/** The kind picker, or the status picker (`label`), under the glyph it was opened from (the checked one focused). */
export function MapKindPicker({ anchor, entries, label = 'Type', onClose }: { anchor: HTMLElement; label?: string; entries: readonly MenuEntry[]; onClose: () => void }) {
  const anchorRef = useRef<HTMLElement | null>(anchor)
  return <MenuPopover anchorRef={anchorRef} width={200} label={label} entries={entries} focusChecked onClose={onClose} />
}
