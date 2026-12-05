import { describe, it, expect, beforeEach } from 'vitest'
import { db } from '../../data/database'
import { layoutRepository } from '../../data/layout-repository'
import { rowFixes, validateRow } from '../../data/import-validation'
import { settleLayoutWrites, useWorkspaceStore } from '../../stores/workspace-store'
import { TAB_NAME_MAX, createTab, tabNameMax, kindTabTitle, tabStripIcon, tabTopLineIcon, type LayoutTab, type PersistedWorkspaceLayout, type WorkspaceLayout } from '../../models/workspace-layout'
import { CHART_NAME_MAX } from '../../models/chart-widgets'
import { NUMBER_NAME_MAX } from '../../models/glance-widgets'
import { useListDefinitionStore } from '../../stores/list-definition-store'
import { useUndoStore } from '../../stores/undo-store'
import { findNumberItem, getTab } from '../../utils/workspace-layout-queries'
import { resetDb } from '../helpers'
import { cell, grid, freshNumberTab, numberItem, numbersTab, numberWidgetId } from '../helpers/layout-builders'

const T0 = new Date('2026-09-01T09:00:00.000Z')

function layoutOf(tabs: LayoutTab[]): Omit<WorkspaceLayout, 'id'> {
  return { sortOrder: 0, name: 'Daily', createdAt: T0, modifiedAt: T0, ...grid([[cell('k', tabs, { activeTabId: tabs[0]?.id })]], { colIds: ['A'], rowIds: ['R'] }) }
}

async function open(tabs: LayoutTab[]): Promise<number> {
  const id = await layoutRepository.insert(layoutOf(tabs))
  await layoutRepository.setActiveId(id)
  await useWorkspaceStore.getState().init()
  return id
}

async function stored(id: number): Promise<PersistedWorkspaceLayout> {
  await settleLayoutWrites()
  const row = (await db.layouts.get(id)) as PersistedWorkspaceLayout | undefined
  if (!row) throw new Error(`no layout ${id}`)
  return row
}

const ws = () => useWorkspaceStore.getState()
/** Tab `id` — a Number's id: the Numbers widget holding it. */
const tab = (id: string) => { const w = ws().working; return w ? getTab(w, id) ?? findNumberItem(w, id)?.tab : undefined }
/** Number `id` as stored. */
const number = (id: string) => { const w = ws().working; return w ? findNumberItem(w, id)?.item : undefined }
const undoNames = () => useUndoStore.getState().undoStack.map((e) => e.description)
const undo = () => useUndoStore.getState().undo()
const redo = () => useUndoStore.getState().redo()

beforeEach(async () => {
  await resetDb()
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true)
})

describe('a tab’s name (items 11, 14)', () => {
  it('a kind without a name of its own takes the tab’s name: stored, one undo step, Undo / Redo', async () => {
    const id = await open([createTab('calendar', 'c1'), createTab('notes', 'n1')])
    expect(await ws().renameTab('c1', '  Deadlines ')).toBe(true)
    expect(tab('c1')?.name).toBe('Deadlines')
    expect(kindTabTitle(tab('c1')!)).toBe('Deadlines')
    expect((await stored(id)).cells[0]!.tabs[0]!.name).toBe('Deadlines')
    expect(undoNames()).toEqual(['Renamed tab to “Deadlines”'])
    await undo()
    expect(tab('c1')?.name).toBeUndefined()
    expect(kindTabTitle(tab('c1')!)).toBe('Calendar')
    await redo()
    expect(tab('c1')?.name).toBe('Deadlines')
  })

  it('a blank name goes back to the kind’s label (the key goes)', async () => {
    await open([{ ...createTab('notes', 'n1'), name: 'Scratch' }])
    expect(await ws().renameTab('n1', '   ')).toBe(true)
    expect(tab('n1')).not.toHaveProperty('name')
    expect(undoNames()).toEqual(['Renamed tab to “Notes”'])
  })

  it('the same name again writes nothing', async () => {
    await open([{ ...createTab('notes', 'n1'), name: 'Scratch' }])
    expect(await ws().renameTab('n1', 'Scratch')).toBe(false)
    expect(undoNames()).toEqual([])
  })

  it('a Number’s name is its own (its item’s)', async () => {
    await open([freshNumberTab('u1')])
    await ws().renameTab('u1', 'Late')
    const t = tab('u1')
    expect(t?.kind === 'numbers' && t.config.items[0]?.name).toBe('Late')
    expect(t).not.toHaveProperty('name')
    expect(undoNames()).toEqual(['Renamed tab to “Late”'])
  })

  it('a Numbers widget of one Number is named as its Number: its name is that Number’s', async () => {
    await open([freshNumberTab('u1')])
    await ws().renameTab(numberWidgetId('u1'), 'Late')
    expect(number('u1')?.name).toBe('Late')
    expect(tab('u1')).not.toHaveProperty('name')
    expect(kindTabTitle(tab('u1')!)).toBe('Late')
    // Its name field's limit is the Number's.
    await ws().renameTab(numberWidgetId('u1'), 'N'.repeat(NUMBER_NAME_MAX + 5))
    expect(number('u1')?.name).toHaveLength(NUMBER_NAME_MAX)
  })

  it('a Numbers widget of several Numbers takes a name of its own; a blank one reads Numbers', async () => {
    await open([numbersTab('w', [numberItem('a', 'open', { name: 'Open' }), numberItem('b', 'overdue', { name: 'Late' })])])
    expect(kindTabTitle(tab('w')!)).toBe('Numbers')
    await ws().renameTab('w', 'Health')
    expect(tab('w')?.name).toBe('Health')
    expect(kindTabTitle(tab('w')!)).toBe('Health')
    expect([number('a')?.name, number('b')?.name]).toEqual(['Open', 'Late'])
    await ws().renameTab('w', ' ')
    expect(tab('w')).not.toHaveProperty('name')
  })

  it('Created vs completed’s name is its config.name; a blank one is none', async () => {
    await open([createTab('trend', 't1')])
    await ws().renameTab('t1', 'Throughput')
    expect(kindTabTitle(tab('t1')!)).toBe('Throughput')
    await ws().renameTab('t1', '')
    const t = tab('t1')
    expect(t?.kind === 'trend' && t.config.name).toBeUndefined()
    expect(kindTabTitle(t!)).toBe('Created vs completed')
  })

  it('a list tab’s name is its list’s, written as Edit list writes it; a blank one keeps it', async () => {
    const layoutId = await layoutRepository.insert(layoutOf([createTab('notes', 'n1')]))
    const listId = await useListDefinitionStore.getState().add({ name: 'Inbox', owner: { layoutId } })
    await db.layouts.update(layoutId, layoutOf([createTab('lens', 'l1', { listDefinitionId: listId })]))
    await layoutRepository.setActiveId(layoutId)
    await ws().init()
    expect(await ws().renameTab('l1', 'This week')).toBe(true)
    expect(useListDefinitionStore.getState().listDefinitions.find((d) => d.id === listId)?.name).toBe('This week')
    expect(tab('l1')).not.toHaveProperty('name')
    expect(undoNames().at(-1)).toBe('Renamed tab to “This week”')
    expect(await ws().renameTab('l1', ' ')).toBe(false)
    await undo()
    expect(useListDefinitionStore.getState().listDefinitions.find((d) => d.id === listId)?.name).toBe('Inbox')
  })
})

describe('a Number’s icon', () => {
  it('a Number’s icon is its own: stored on its item, one undo step; its widget keeps its own', async () => {
    await open([numbersTab('w', [numberItem('a', 'open', { name: 'Open' }), numberItem('b')], { icon: { kind: 'line', key: 'number' } })])
    expect(ws().setTabIcon('a', { kind: 'emoji', emoji: '🔥' })).toBe(true)
    expect(number('a')?.icon).toEqual({ kind: 'emoji', emoji: '🔥' })
    expect(number('b')).not.toHaveProperty('icon')
    expect(tab('w')?.icon).toEqual({ kind: 'line', key: 'number' })
    expect(undoNames()).toEqual(['Changed icon of “Open”'])
    await undo()
    expect(number('a')).not.toHaveProperty('icon')
  })

  it('a Numbers widget of one Number shows its Number’s icon, and its icon pick is that Number’s', async () => {
    await open([numbersTab('w', [numberItem('a', 'open', { name: 'Open', icon: { kind: 'emoji', emoji: '📈' } })], { icon: { kind: 'line', key: 'number' } })])
    expect(tabStripIcon(tab('w')!)).toEqual({ kind: 'emoji', emoji: '📈' })
    ws().setTabIcon('w', { kind: 'emoji', emoji: '🔥' })
    expect(number('a')?.icon).toEqual({ kind: 'emoji', emoji: '🔥' })
    expect(tab('w')?.icon).toEqual({ kind: 'line', key: 'number' })
    // A Number without an icon: the widget's own shows.
    ws().setTabIcon('w', null)
    expect(tabStripIcon(tab('w')!)).toEqual({ kind: 'line', key: 'number' })
  })

  it('a Numbers widget of several shows and takes its own icon', async () => {
    await open([numbersTab('w', [numberItem('a', 'open', { icon: { kind: 'emoji', emoji: '📈' } }), numberItem('b')])])
    expect(tabStripIcon(tab('w')!)).toEqual({ kind: 'none' })
    ws().setTabIcon('w', { kind: 'emoji', emoji: '🔥' })
    expect(tab('w')?.icon).toEqual({ kind: 'emoji', emoji: '🔥' })
    expect(number('a')?.icon).toEqual({ kind: 'emoji', emoji: '📈' })
  })
})

describe('a tab’s icon (items 11, 14)', () => {
  it('a new tab is given its kind’s glyph; a tab with none stored shows none, in the strip and the top line', async () => {
    await open([createTab('calendar', 'c1'), { id: 'c2', kind: 'calendar', config: { dateTypes: { due: true, followup: true, plan: true } } }])
    expect(tab('c1')?.icon).toEqual({ kind: 'line', key: 'calendar' })
    expect(tabStripIcon(tab('c1')!)).toEqual({ kind: 'line', key: 'calendar' })
    expect(tabTopLineIcon(tab('c1')!)).toEqual({ kind: 'line', key: 'calendar' })
    expect(tabStripIcon(tab('c2')!)).toEqual({ kind: 'none' })
    expect(tabTopLineIcon(tab('c2')!)).toBeUndefined()
  })

  it('a pick is stored and is one undo step; No icon is stored explicitly', async () => {
    const id = await open([{ ...createTab('calendar', 'c1'), name: 'Deadlines' }])
    expect(ws().setTabIcon('c1', { kind: 'emoji', emoji: '🔥' })).toBe(true)
    expect(tab('c1')?.icon).toEqual({ kind: 'emoji', emoji: '🔥' })
    expect(tabTopLineIcon(tab('c1')!)).toEqual({ kind: 'emoji', emoji: '🔥' })
    expect((await stored(id)).cells[0]!.tabs[0]!.icon).toEqual({ kind: 'emoji', emoji: '🔥' })
    ws().setTabIcon('c1', { kind: 'emoji', emoji: '🔥', show: 'color' })
    ws().setTabIcon('c1', { kind: 'none' })
    expect(tabStripIcon(tab('c1')!)).toEqual({ kind: 'none' })
    expect(tabTopLineIcon(tab('c1')!)).toBeUndefined()
    expect(undoNames()).toEqual(['Changed icon of “Deadlines”', 'Changed icon of “Deadlines”', 'Changed icon of “Deadlines”'])
    await undo()
    expect(tab('c1')?.icon).toEqual({ kind: 'emoji', emoji: '🔥', show: 'color' })
    await undo()
    await undo()
    expect(tab('c1')?.icon).toEqual({ kind: 'line', key: 'calendar' })
    await redo()
    expect(tab('c1')?.icon).toEqual({ kind: 'emoji', emoji: '🔥' })
  })

  it('the same icon again writes nothing', async () => {
    await open([{ ...createTab('notes', 'n1'), icon: { kind: 'line', key: 'flag' } }])
    expect(ws().setTabIcon('n1', { kind: 'line', key: 'flag' })).toBe(false)
    expect(undoNames()).toEqual([])
  })

  it('Change widget keeps the icon, and the tab name where the new kind takes one', async () => {
    await open([{ ...createTab('calendar', 'c1'), name: 'Deadlines', icon: { kind: 'emoji', emoji: '📅' } }])
    ws().changeTabKind('c1', 'notes')
    expect(tab('c1')).toMatchObject({ kind: 'notes', name: 'Deadlines', icon: { kind: 'emoji', emoji: '📅' } })
    // The Numbers take a name of their own too (the widget's), kept.
    ws().changeTabKind('c1', 'numbers')
    expect(getTab(ws().working!, 'c1')).toMatchObject({ kind: 'numbers', name: 'Deadlines', icon: { kind: 'emoji', emoji: '📅' } })
  })

  it('Change widget: the old kind’s glyph becomes the new kind’s; a tab with no icon stays without one', async () => {
    await open([createTab('calendar', 'c1'), { id: 'c2', kind: 'calendar', config: { dateTypes: { due: true, followup: true, plan: true } } }, { ...createTab('calendar', 'c3'), icon: { kind: 'none' } }])
    ws().changeTabKind('c1', 'notes')
    expect(tab('c1')?.icon).toEqual({ kind: 'line', key: 'notes' })
    ws().changeTabKind('c2', 'notes')
    expect(tab('c2')).not.toHaveProperty('icon')
    ws().changeTabKind('c3', 'notes')
    expect(tab('c3')).not.toHaveProperty('icon')
    // A line icon of its own that is another kind's glyph is still its own: kept.
    ws().setTabIcon('c1', { kind: 'line', key: 'review' })
    ws().changeTabKind('c1', 'planner')
    expect(tab('c1')?.icon).toEqual({ kind: 'line', key: 'review' })
  })

  it('names the tab in other undo steps (Removed “…”)', async () => {
    await open([{ ...createTab('calendar', 'c1'), name: 'Deadlines' }, createTab('notes', 'n1')])
    ws().closeTab('c1')
    expect(undoNames()).toEqual(['Removed “Deadlines”'])
  })
})

describe('a tab’s name is never longer than its stored shape allows (cr34 H2 / D1)', () => {
  /** The stored row passes the import check, with nothing it would repair. */
  async function expectImportable(id: number): Promise<void> {
    const row = await stored(id)
    expect(validateRow('layouts', row)).toBe(true)
    expect(rowFixes('layouts', row)).toEqual([])
  }

  it('the limit is the kind’s own: a chart’s is shorter than a tab’s; a Numbers widget’s is a tab’s', () => {
    expect(tabNameMax('numbers')).toBe(TAB_NAME_MAX)
    expect(tabNameMax('breakdown')).toBe(CHART_NAME_MAX)
    expect(tabNameMax('trend')).toBe(CHART_NAME_MAX)
    expect(tabNameMax('notes')).toBe(TAB_NAME_MAX)
    expect(tabNameMax('calendar')).toBe(TAB_NAME_MAX)
    expect(tabNameMax('lens')).toBe(TAB_NAME_MAX)
  })

  it.each(['numbers', 'breakdown', 'trend'] as const)('a %s renamed past its limit is cut to it: the stored layout still imports', async (kind) => {
    const id = await open([createTab('notes', 'n1')])
    const tabId = ws().addWidget(kind, { kind: 'cell', cellId: 'k' })!
    // A new Number is named as itself (its item's name, `NUMBER_NAME_MAX`).
    const max = kind === 'numbers' ? NUMBER_NAME_MAX : tabNameMax(kind)
    // The longest name the field took before (a tab's 200), and one longer than any field.
    for (const [letter, length] of [['x', TAB_NAME_MAX], ['y', 500]] as const) {
      expect(await ws().renameTab(tabId, letter.repeat(length))).toBe(true)
      const t = tab(tabId)!
      expect(kindTabTitle(t)).toBe(letter.repeat(max))
      expect(t).not.toHaveProperty('name')
      await expectImportable(id)
    }
    // The undo step names what was written.
    expect(undoNames().at(-1)).toBe(`Renamed tab to “${'y'.repeat(max)}”`)
  })

  it('a name at the limit is kept whole; a cut that ends in a space is trimmed', async () => {
    const id = await open([freshNumberTab('u1')])
    await ws().renameTab('u1', 'n'.repeat(NUMBER_NAME_MAX))
    expect(kindTabTitle(tab('u1')!)).toBe('n'.repeat(NUMBER_NAME_MAX))
    await ws().renameTab('u1', `${'a'.repeat(NUMBER_NAME_MAX - 1)} tail`)
    expect(kindTabTitle(tab('u1')!)).toBe('a'.repeat(NUMBER_NAME_MAX - 1))
    await expectImportable(id)
  })

  it('a kind with the tab’s own name keeps up to a tab’s limit, and no more', async () => {
    const id = await open([createTab('notes', 'n1')])
    await ws().renameTab('n1', 'z'.repeat(TAB_NAME_MAX + 50))
    expect(tab('n1')?.name).toBe('z'.repeat(TAB_NAME_MAX))
    await expectImportable(id)
  })
})
