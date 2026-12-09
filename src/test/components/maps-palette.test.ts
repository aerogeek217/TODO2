import { describe, it, expect } from 'vitest'
import { menuToPalette } from '../../components/maps/map-palette'
import type { MenuEntry } from '../../components/shared/MenuPopover'

/** A Maps menu as palette commands: the menu's entries, in the palette's words, and where the focus goes after each. */
describe('menuToPalette', () => {
  const log: string[] = []
  const item = (label: string, extra: Partial<Extract<MenuEntry, { kind: 'item' }>> = {}): MenuEntry => ({ kind: 'item', label, onSelect: () => log.push(label), ...extra })
  const entries: MenuEntry[] = [
    item('Make a task'),
    { kind: 'item', label: 'Type', children: [item('None', { radio: true }), item('Risk', { radio: true, checked: true })] },
    item('Notes…'),
    item('Number as steps', { checkbox: true, checked: true }),
    item('Make a loose item'),
    item('Off', { disabled: true }),
    { kind: 'separator' },
    item('Remove'),
  ]

  it('takes the working entries, in title case, children as steps, checked ones marked; words of their own stay', () => {
    const out = menuToPalette(entries, 'item-a', () => {})
    expect(out.map((e) => e.name)).toEqual(['Make a Task', 'Type', 'Notes…', 'Number as Steps', 'Make a Loose Item', 'Remove'])
    expect(out[1]?.step?.map((e) => [e.name, e.current ?? false])).toEqual([['None', false], ['Risk', true]])
    expect(out[3]?.current).toBe(true)
    expect(new Set(out.map((e) => e.id)).size).toBe(out.length)
  })

  it('runs the entry, then hands the focus back unless the action takes it (a popover, Quick Add, Remove)', () => {
    log.length = 0
    const backs: string[] = []
    const out = menuToPalette(entries, 'item-a', () => backs.push(log.at(-1) ?? ''))
    for (const e of out) {
      e.run?.()
      for (const s of e.step ?? []) s.run?.()
    }
    expect(log).toEqual(['Make a task', 'None', 'Risk', 'Notes…', 'Number as steps', 'Make a loose item', 'Remove'])
    expect(backs).toEqual(['None', 'Risk', 'Number as steps', 'Make a loose item'])
  })
})
