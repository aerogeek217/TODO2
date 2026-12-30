import { useRef, useState } from 'react'
import { MenuPopover, type MenuEntry } from '../shared/MenuPopover'
import { ChevronDownIcon } from '../shared/icons'

/**
 * A button that opens the app's menu under it: the Find in map panel's
 * filters (the button shows the choice made) and the focus bar's Connected
 * list. `label` names the button and its menu; `text` is what the button
 * shows.
 */
export function MapPickMenu({ label, text, entries, className }: {
  label: string
  text: string
  entries: readonly MenuEntry[]
  className?: string
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        <span>{text}</span>
        <ChevronDownIcon />
      </button>
      {open && <MenuPopover anchorRef={button} label={label} entries={entries} onClose={() => setOpen(false)} />}
    </>
  )
}
