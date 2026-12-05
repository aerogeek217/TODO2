import { describe, it, expect } from 'vitest'
import { createTab } from '../../models/workspace-layout'
import { addNumberItem, mergeCells, moveNumberItem, moveNumberOut, removeTabKeepCell, setNumberItemIcon } from '../../utils/workspace-layout-ops'
import { findNumberItem, namedNumber } from '../../utils/workspace-layout-queries'
import { cell, grid, numberItem, numbersTab, picture, single } from '../helpers/layout-builders'

/**
 * A Numbers widget's Numbers as layout ops (C1, C5, C6): Add number, Remove
 * from widget (the widget going with its last Number), a drag's reorder
 * inside the widget, Move out (a new cell to the right, a widget of one), a
 * Number's own icon.
 */

const gen = () => {
  let n = 0
  return () => `g${++n}`
}

const items = (body: Parameters<typeof findNumberItem>[0], cellId: string) =>
  body.cells.find((c) => c.id === cellId)?.tabs.map((t) => (t.kind === 'numbers' ? t.config.items.map((i) => i.id) : t.kind))

describe('a Numbers widget’s Numbers', () => {
  const body = () => grid([[cell('k', [numbersTab('w', [numberItem('a'), numberItem('b'), numberItem('c')])]), cell('x', [createTab('notes', 'n')])]])

  it('Add number: last in its widget; an id the layout uses, or another kind’s tab, changes nothing', () => {
    const before = body()
    expect(items(addNumberItem(before, 'w', numberItem('d')), 'k')).toEqual([['a', 'b', 'c', 'd']])
    expect(addNumberItem(before, 'w', numberItem('n'))).toBe(before)
    expect(addNumberItem(before, 'n', numberItem('d'))).toBe(before)
  })

  it('Remove from widget: that Number alone; the last one takes the widget, and its cell stays', () => {
    let next = removeTabKeepCell(body(), 'b')
    expect(items(next, 'k')).toEqual([['a', 'c']])
    next = removeTabKeepCell(removeTabKeepCell(next, 'a'), 'c')
    expect(items(next, 'k')).toEqual([])
    expect(next.cells.map((c) => c.id)).toEqual(['k', 'x'])
    // Beside another tab, the widget's last Number takes the widget only.
    const mixed = single(cell('m', [numbersTab('w', [numberItem('a')]), createTab('notes', 'n')], { activeTabId: 'w' }))
    expect(items(removeTabKeepCell(mixed, 'a'), 'm')).toEqual(['notes'])
  })

  it('a drag inside the widget: the Number to the other’s place, the rest closing up; another widget’s Number, an unknown id or no move changes nothing', () => {
    expect(items(moveNumberItem(body(), 'a', 'c'), 'k')).toEqual([['b', 'c', 'a']])
    expect(items(moveNumberItem(body(), 'c', 'a'), 'k')).toEqual([['c', 'a', 'b']])
    expect(items(moveNumberItem(body(), 'b', 'c'), 'k')).toEqual([['a', 'c', 'b']])
    const two = grid([[cell('k', [numbersTab('w', [numberItem('a'), numberItem('b')])]), cell('m', [numbersTab('v', [numberItem('x')])])]])
    expect(moveNumberItem(two, 'a', 'x')).toBe(two)
    expect(moveNumberItem(two, 'zz', 'a')).toBe(two)
    expect(moveNumberItem(two, 'a', 'a')).toBe(two)
  })

  it('Move out: a new cell right of its widget’s, a Numbers widget of one under the id given', () => {
    const next = moveNumberOut(single(cell('k', [numbersTab('w', [numberItem('a'), numberItem('b')])])), 'a', 'w2', gen())
    expect(picture(next)).toEqual(['k g2'])
    expect(items(next, 'k')).toEqual([['b']])
    const out = next.cells.find((c) => c.id !== 'k')!
    expect(out.tabs).toEqual([numbersTab('w2', [numberItem('a')])])
    expect(out.activeTabId).toBe('w2')
  })

  it('Move out of a widget’s only Number, of an unknown one, or under a taken id changes nothing', () => {
    const lone = single(cell('k', [numbersTab('w', [numberItem('a')])]))
    expect(moveNumberOut(lone, 'a', 'w2', gen())).toBe(lone)
    const two = body()
    expect(moveNumberOut(two, 'zz', 'w2', gen())).toBe(two)
    expect(moveNumberOut(two, 'a', 'n', gen())).toBe(two)
  })

  it('a Number’s icon is its item’s; null takes it off; the same icon changes nothing', () => {
    const icon = { kind: 'emoji', emoji: '🔥' } as const
    const next = setNumberItemIcon(body(), 'b', icon)
    expect(findNumberItem(next, 'b')?.item.icon).toEqual(icon)
    expect(findNumberItem(next, 'a')?.item).not.toHaveProperty('icon')
    expect(setNumberItemIcon(next, 'b', icon)).toBe(next)
    expect(findNumberItem(setNumberItemIcon(next, 'b', null), 'b')?.item).not.toHaveProperty('icon')
  })

  it('Merge with: two cells of only Numbers widgets make one widget of all their Numbers; with another kind, tabs', () => {
    const two = grid([[cell('p', [numbersTab('w1', [numberItem('a')], { name: 'Left' })]), cell('q', [numbersTab('w2', [numberItem('b'), numberItem('c')])])]])
    const merged = mergeCells(two, 'p', 'q')
    expect(merged.cells).toHaveLength(1)
    expect(merged.cells[0]!.tabs).toEqual([numbersTab('w1', [numberItem('a'), numberItem('b'), numberItem('c')], { name: 'Left' })])
    expect(merged.cells[0]!.activeTabId).toBe('w1')
    const mixed = grid([[cell('p', [numbersTab('w1', [numberItem('a')])]), cell('q', [createTab('notes', 'n')])]])
    expect(items(mergeCells(mixed, 'p', 'q'), 'p')).toEqual([['a'], 'notes'])
  })

  it('namedNumber: a Number by its id, a widget of one as its Number; none for a widget of several or another tab', () => {
    const lone = single(cell('k', [numbersTab('w', [numberItem('a')])]))
    expect(namedNumber(lone, 'w')?.item.id).toBe('a')
    expect(namedNumber(lone, 'a')?.item.id).toBe('a')
    expect(namedNumber(body(), 'w')).toBeUndefined()
    expect(namedNumber(body(), 'n')).toBeUndefined()
  })
})
