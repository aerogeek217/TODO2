import { useEffect } from 'react'
import type { pointBelow } from '../shared/filters/popover-point'
import { MenuPopover, type MenuEntry } from '../shared/MenuPopover'

/**
 * The list of a cell in a column with options: the app's menu under the
 * cell, the cell's own option checked and focused. Opened by typing, the
 * first option that starts with the key has the focus instead (the menu's
 * own type-ahead goes on from there). Delete or Backspace clears the cell.
 * The focus goes back to the cell however it closes.
 */
export function MapCellOptions({ label, point, entries, typed, onClear, onClose }: {
  label: string
  point: ReturnType<typeof pointBelow>
  entries: readonly MenuEntry[]
  typed: string | null
  onClear: () => void
  onClose: () => void
}) {
  // After the menu's own first focus (a child's effect runs before this one).
  useEffect(() => {
    if (!typed) return
    const menu = Array.from(document.querySelectorAll('[role="menu"]')).find((m) => m.getAttribute('aria-label') === label)
    const hit = Array.from(menu?.querySelectorAll<HTMLElement>('button[data-menu-label]') ?? [])
      .find((b) => (b.dataset.menuLabel ?? '').toLowerCase().startsWith(typed.toLowerCase()))
    hit?.focus()
  }, [typed, label])
  return (
    // The menu is drawn on the page's top layer; its keys still come up through here.
    <span
      hidden
      onKeyDown={(e) => {
        if ((e.key !== 'Delete' && e.key !== 'Backspace') || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
        e.preventDefault()
        e.stopPropagation()
        onClear()
      }}
    >
      <MenuPopover point={point} label={label} entries={entries} focusChecked restoreFocus closeOnScroll onClose={onClose} />
    </span>
  )
}
