import { describe, it, expect } from 'vitest'
import { createTab, type LayoutTab } from '../../models/workspace-layout'
import {
  carriedTabs,
  incomingListIds,
  incomingPlaced,
  transferListPlan,
  withFreshTabIds,
  type IncomingTransfer,
} from '../../utils/layout-transfer'
import { cell, emptyBody, grid, single, freshNumberTab, numberItem, numbersTab } from '../helpers/layout-builders'

const list = (id: string, listDefinitionId: number): LayoutTab => createTab('lens', id, { listDefinitionId })
/** A Numbers widget of one Number (`id`) following list `listDefinitionId`. */
const follower = (id: string, listDefinitionId: number): LayoutTab => {
  const tab = freshNumberTab(id)
  return { ...tab, config: { items: [{ ...tab.config.items[0]!, show: 'list', list: { listDefinitionId } }] } }
}
const gen = () => {
  let n = 0
  return () => `new-${++n}`
}

function incoming(tabs: LayoutTab[], over: Partial<IncomingTransfer> = {}): IncomingTransfer {
  return { copy: false, sourceLayoutId: 1, sourceName: 'A', sourceTabIds: tabs.map((t) => t.id), tabs, name: 'X', ...over }
}

describe('carriedTabs', () => {
  const source = grid([[cell('c1', [createTab('notes', 'a'), createTab('notes', 'b')], { activeTabId: 'b' }), cell('c2', [createTab('notes', 'z')])]])

  it('a Numbers widget lands with its Numbers’ ids new to the target where they are taken there (C2), one id renamed the same everywhere', () => {
    const widget = numbersTab('w', [numberItem('n1'), numberItem('n2')])
    const from = single(cell('c', [widget]))
    const target = single(cell('t', [createTab('notes', 'n1')]))
    const r = carriedTabs(from, { kind: 'tab', tabId: 'w' }, target, gen())
    expect(r?.tabs).toEqual([numbersTab('w', [numberItem('new-1'), numberItem('n2')])])
  })

  it('one Number of a widget lands as a Numbers widget of one, its widget’s id new to the target; the source loses only that Number', () => {
    const widget = numbersTab('w', [numberItem('n1'), numberItem('n2')], { name: 'Health' })
    const from = single(cell('c', [widget]))
    const r = carriedTabs(from, { kind: 'number', itemId: 'n2' }, single(cell('t', [createTab('notes', 'x')])), gen())
    expect(r).toEqual({ sourceTabIds: ['n2'], tabs: [numbersTab('new-1', [numberItem('n2')])] })
    // Its id taken in the target: renamed, the widget's id still its own.
    const taken = carriedTabs(from, { kind: 'number', itemId: 'n2' }, single(cell('t', [createTab('notes', 'n2')])), gen())
    expect(taken?.tabs).toEqual([numbersTab('new-1', [numberItem('new-2')])])
    expect(carriedTabs(from, { kind: 'number', itemId: 'gone' }, emptyBody(), gen())).toBeNull()
  })

  it('carries one tab', () => {
    const r = carriedTabs(source, { kind: 'tab', tabId: 'z' }, emptyBody(), gen())
    expect(r?.sourceTabIds).toEqual(['z'])
    expect(r?.tabs.map((t) => t.id)).toEqual(['z'])
    expect(r?.activeTabId).toBeUndefined()
  })

  it('carries a cell with its tabs in order and its active tab', () => {
    const r = carriedTabs(source, { kind: 'cell', cellId: 'c1' }, emptyBody(), gen())
    expect(r?.tabs.map((t) => t.id)).toEqual(['a', 'b'])
    expect(r?.activeTabId).toBe('b')
  })

  it('gives a tab whose id the target uses a new id, and maps the active tab', () => {
    const target = single(cell('t', [createTab('notes', 'b')]))
    const r = carriedTabs(source, { kind: 'cell', cellId: 'c1' }, target, gen())
    expect(r?.sourceTabIds).toEqual(['a', 'b'])
    expect(r?.tabs.map((t) => t.id)).toEqual(['a', 'new-1'])
    expect(r?.activeTabId).toBe('new-1')
  })

  it('a tab id equal to a cell id of the target counts as taken', () => {
    const r = carriedTabs(source, { kind: 'tab', tabId: 'z' }, single(cell('z')), gen())
    expect(r?.tabs.map((t) => t.id)).toEqual(['new-1'])
  })

  it('is null for a missing tab, a missing cell or a cell with no tabs', () => {
    expect(carriedTabs(source, { kind: 'tab', tabId: 'nope' }, emptyBody(), gen())).toBeNull()
    expect(carriedTabs(source, { kind: 'cell', cellId: 'nope' }, emptyBody(), gen())).toBeNull()
    expect(carriedTabs(single(cell('e')), { kind: 'cell', cellId: 'e' }, emptyBody(), gen())).toBeNull()
  })

  it('a copy gives every tab and Number a new id, though the target uses none of them; a move keeps them', () => {
    const r = carriedTabs(source, { kind: 'cell', cellId: 'c1' }, emptyBody(), gen(), true)
    expect(r?.sourceTabIds).toEqual(['a', 'b'])
    expect(r?.tabs.map((t) => t.id)).toEqual(['new-1', 'new-2'])
    expect(r?.activeTabId).toBe('new-2')
    const from = single(cell('c', [numbersTab('w', [numberItem('n1')])]))
    expect(carriedTabs(from, { kind: 'tab', tabId: 'w' }, emptyBody(), gen(), true)?.tabs).toEqual([numbersTab('new-1', [numberItem('new-2')])])
    expect(carriedTabs(from, { kind: 'number', itemId: 'n1' }, emptyBody(), gen(), true)?.tabs).toEqual([numbersTab('new-1', [numberItem('new-2')])])
    expect(carriedTabs(from, { kind: 'tab', tabId: 'w' }, emptyBody(), gen())?.tabs).toEqual([numbersTab('w', [numberItem('n1')])])
  })
})

describe('withFreshTabIds', () => {
  it('gives every tab and Number a new id; each cell’s active tab follows; tracks and cells keep theirs', () => {
    const body = grid([[cell('c1', [createTab('notes', 'a'), numbersTab('w', [numberItem('n1'), numberItem('n2')])], { activeTabId: 'w' }), cell('c2', [createTab('notes', 'z')])]], { colIds: ['A', 'B'], rowIds: ['R'] })
    const fresh = withFreshTabIds(body, gen())
    expect(fresh.grid).toBe(body.grid)
    expect(fresh.cells.map((c) => c.id)).toEqual(['c1', 'c2'])
    expect(fresh.cells[0]?.tabs).toEqual([createTab('notes', 'new-1'), numbersTab('new-2', [numberItem('new-3'), numberItem('new-4')])])
    expect(fresh.cells[0]?.activeTabId).toBe('new-2')
    expect(fresh.cells[1]?.tabs.map((t) => t.id)).toEqual(['new-5'])
    expect(fresh.cells[1]?.activeTabId).toBeUndefined()
  })
})

describe('incomingPlaced', () => {
  const inc = incoming([createTab('notes', 'a'), createTab('notes', 'b')])

  it('is true only when every carried tab is in the draft', () => {
    expect(incomingPlaced(single(cell('k', [createTab('notes', 'a'), createTab('notes', 'b')])), inc)).toBe(true)
    expect(incomingPlaced(single(cell('k', [createTab('notes', 'a')])), inc)).toBe(false)
  })

  it('is false without a draft or without incoming', () => {
    expect(incomingPlaced(null, inc)).toBe(false)
    expect(incomingPlaced(emptyBody(), null)).toBe(false)
    expect(incomingPlaced(emptyBody(), undefined)).toBe(false)
  })
})

describe('incomingListIds', () => {
  it('names the lists of list tabs and of Numbers following one', () => {
    const ids = [...incomingListIds(incoming([list('l', 5), createTab('notes', 'x'), follower('n', 7)]))]
    expect(ids.sort()).toEqual([5, 7])
  })

  it('is empty without incoming', () => {
    expect(incomingListIds(null).size).toBe(0)
  })
})

describe('transferListPlan', () => {
  const inc = (copy: boolean) => incoming([list('l', 5)], { copy })
  const draft = single(cell('k', [list('l', 5)]))

  it('a copy copies every carried list the draft shows', () => {
    expect(transferListPlan(inc(true), draft, null)).toEqual({ reown: [], copy: [5] })
    expect(transferListPlan(inc(true), draft, emptyBody())).toEqual({ reown: [], copy: [5] })
  })

  it('a move hands the list over when the source no longer names it', () => {
    expect(transferListPlan(inc(false), draft, single(cell('s')))).toEqual({ reown: [5], copy: [] })
  })

  it('a move copies when the source keeps another tab on the list', () => {
    expect(transferListPlan(inc(false), draft, single(cell('s', [list('other', 5)])))).toEqual({ reown: [], copy: [5] })
  })

  it('a move copies when a Number in the source follows the list', () => {
    expect(transferListPlan(inc(false), draft, single(cell('s', [follower('n', 5)])))).toEqual({ reown: [], copy: [5] })
  })

  it('skips lists the draft no longer shows', () => {
    expect(transferListPlan(inc(false), single(cell('k')), single(cell('s')))).toEqual({ reown: [], copy: [] })
    expect(transferListPlan(inc(true), single(cell('k')), null)).toEqual({ reown: [], copy: [] })
  })
})
