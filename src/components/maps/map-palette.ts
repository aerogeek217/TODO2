import type { MapPaletteEntry } from '../../stores/maps/map-dialogs-store'
import type { MenuEntry } from '../shared/MenuPopover'

/**
 * A menu of Maps' as palette commands: the item's menu (and the canvas
 * selection's) is the one set of rules for both, so the palette offers
 * exactly what the menu would, and each command calls what its entry calls.
 */

/** The menus' words in the palette's title case; anything else (a type's name, an item's words, a color) stays as it is. */
const PALETTE_NAMES: Readonly<Record<string, string>> = {
  'Make a task': 'Make a Task',
  'Make tasks…': 'Make Tasks…',
  'Add tasks…': 'Add Tasks…',
  'Add details…': 'Add Details…',
  'Number the items': 'Number the Items',
  'Make it a box': 'Make it a Box',
  'Make it a note': 'Make it a Note',
  'Group into a box': 'Group into a Box',
  'Create chart': 'Create Chart',
  'Create comparison': 'Create Comparison',
  'Create board': 'Create Board',
  'Create timeline': 'Create Timeline',
  'Copy link': 'Copy Link',
  'Move to…': 'Move To…',
  'Focus on box': 'Focus on Box',
  'Edit label…': 'Edit Label…',
  'One end': 'One End',
  'Both ends': 'Both Ends',
  'Same as type': 'Same as Type',
  'Show as': 'Show As',
  'Edit types…': 'Edit Types…',
  'Custom color…': 'Custom Color…',
}

/**
 * Whether an entry's action takes the focus somewhere of its own — a popover
 * or a picker (`…`), Quick Add, the new box's title — or removes the item
 * (Remove at the top): the palette then leaves the focus to it.
 */
function ownFocus(label: string, top: boolean): boolean {
  return label.endsWith('…') || label === 'Make a task' || label === 'Group into a box' || label === 'Focus on box' || (top && label === 'Remove')
}

/** Submenus that only make a menu shorter: the palette, where a name is typed, offers their rows as commands of their own. */
const GROUPS: ReadonlySet<string> = new Set(['Connect', 'New view', 'Picture'])

const slug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/**
 * `entries` as palette entries: each item that works (not disabled), its
 * `children` as a step; separators, labels and notes left out. A leaf runs
 * its `onSelect`, then the focus goes `back` to the item unless the action
 * took it elsewhere. A checked entry is marked current.
 */
export function menuToPalette(entries: readonly MenuEntry[], idPrefix: string, back: () => void, top = true): MapPaletteEntry[] {
  const out: MapPaletteEntry[] = []
  entries.forEach((e, i) => {
    if (e.kind !== 'item' || e.disabled) return
    const id = `${idPrefix}-${slug(e.label) || 'entry'}-${i}`
    const word = !top || e.ariaLabel === undefined ? e.label : e.ariaLabel
    const name = PALETTE_NAMES[word] ?? word
    if (e.children) {
      if (top && GROUPS.has(e.label)) {
        out.push(...menuToPalette(e.children, id, back))
        return
      }
      const step = menuToPalette(e.children, id, back, false)
      if (step.length > 0) out.push({ id, name, step })
      return
    }
    const select = e.onSelect
    if (!select) return
    const leavesFocus = ownFocus(e.label, top)
    out.push({
      id,
      name,
      ...(e.checked === true ? { current: true } : {}),
      run: () => {
        select()
        if (!leavesFocus) back()
      },
    })
  })
  return out
}
