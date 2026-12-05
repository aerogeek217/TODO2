import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, cleanup, fireEvent, screen, within, act } from '@testing-library/react'
import { DndContext } from '@dnd-kit/core'
import { WorkspaceCell } from '../../../components/workspace/WorkspaceCell'
import { createTab, type LayoutBody, type LayoutCell, type PersistedWorkspaceLayout } from '../../../models/workspace-layout'
import { settleLayoutWrites, useWorkspaceStore } from '../../../stores/workspace-store'
import { useUndoStore } from '../../../stores/undo-store'
import { resetEntityStores } from '../../helpers'
import { cell, single, type CellSpec, numberItem, numbersTab } from '../../helpers/layout-builders'

/**
 * A Numbers widget (C3, C4): its Numbers side by side in one widget, no tab
 * strip; the cell's ⋯ is the widget's (Add number, Name and icon…, Move /
 * Copy to layout, Remove widget, Collapse, Edit layout) and each Number has
 * its own ⋯ (Edit number…, Breakdown ›, Move out, Move / Copy to layout,
 * Remove from widget) and ×. Beside another kind it is a tab like any widget.
 */

const AT = new Date(2026, 0, 1)

function open(body: LayoutBody): void {
  const layout: PersistedWorkspaceLayout = { id: 1, sortOrder: 0, name: 'Main', createdAt: AT, modifiedAt: AT, ...body }
  useWorkspaceStore.setState({ layouts: [layout], activeLayoutId: 1, working: layout, saved: layout, writeFailed: false, hydrated: true })
}

const ws = () => useWorkspaceStore.getState()
const placed = (id: string): LayoutCell | undefined => ws().working!.cells.find((c) => c.id === id)

function show(spec: CellSpec) {
  open(single(spec))
  const ui = (id: string) => {
    const c = placed(id)
    return <DndContext>{c ? <WorkspaceCell cell={c} rowTrackIds={['r1']} collapsed={false} /> : null}</DndContext>
  }
  const view = render(ui(spec.id))
  // Rendered again from the store after an edit.
  const refresh = () => view.rerender(ui(spec.id))
  return { refresh }
}

const numbers = () => [...document.querySelectorAll<HTMLElement>('[data-number-item]')]
/** The Numbers cell `id` holds as stored, in order, by widget. */
const widgets = (id: string) => (placed(id)?.tabs ?? []).map((t) => (t.kind === 'numbers' ? t.config.items.map((item) => item.id) : t.kind))
/** A menu's item and label texts, separators as `—`. */
const menuWords = () => [...screen.getByRole('menu').children].map((el) => (el.getAttribute('role') === 'separator' ? '—' : el.textContent?.trim() ?? ''))
const numberMenu = (n: HTMLElement) => fireEvent.click(within(n).getByRole('button', { name: 'Number options' }))
const pick = (name: string | RegExp) => fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name }))

const TWO = () => cell('k', [numbersTab('w', [numberItem('a', 'open', { name: 'Open' }), numberItem('b', 'overdue', { name: 'Late' })])])

beforeEach(() => resetEntityStores())
afterEach(cleanup)

describe('a Numbers widget', () => {
  it('its Numbers side by side in one widget: no tab strip, one cell ⋯ floating, each Number its own ⋯ and ×', () => {
    show(TWO())
    expect(document.querySelector('[data-numbers-widget="w"]')).not.toBeNull()
    expect(numbers().map((n) => n.dataset.numberItem)).toEqual(['a', 'b'])
    expect(document.querySelector('[data-ws-cell-header]')).toBeNull()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Cell options' })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Cell options' }).closest('[data-number-item]')).toBeNull()
    for (const n of numbers()) {
      expect(within(n).getByRole('button', { name: 'Number options' })).toBeInTheDocument()
      expect(within(n).getByRole('button', { name: /^Remove “/ })).toBeInTheDocument()
    }
    // Secondary actions are in the menus: no + button.
    expect(screen.queryByRole('button', { name: 'Add number' })).toBeNull()
  })

  it('beside another kind it is a tab: the strip names it, its Numbers in the body', () => {
    show(cell('k', [numbersTab('w', [numberItem('a'), numberItem('b')]), createTab('notes', 'n')], { activeTabId: 'w' }))
    expect(document.querySelector('[data-ws-cell-header]')).not.toBeNull()
    expect(screen.getByRole('tab', { selected: true }).textContent).toContain('Numbers')
    expect(numbers()).toHaveLength(2)
  })
})

describe('the widget’s ⋯ (the cell’s)', () => {
  it('Add number, Name and icon…, Move / Copy to layout, Remove widget, Collapse row, Edit layout — no Add widget as tab, no Number entries', () => {
    show(TWO())
    fireEvent.click(screen.getByRole('button', { name: 'Cell options' }))
    expect(menuWords()).toEqual([
      'Numbers', 'Add number', 'Name and icon…', '—', 'Move to layout', 'Copy to layout', '—', 'Remove widget', 'Collapse row', '—', 'Edit layout',
    ])
  })

  it('Add number adds a Number last in the same widget, one undo step', () => {
    const { refresh } = show(TWO())
    fireEvent.click(screen.getByRole('button', { name: 'Cell options' }))
    pick('Add number')
    refresh()
    expect(placed('k')!.tabs.map((t) => t.kind)).toEqual(['numbers'])
    expect(widgets('k')[0]).toHaveLength(3)
    expect(numbers()).toHaveLength(3)
    expect(useUndoStore.getState().undoStack.map((e) => e.description)).toEqual(['Added “Number”'])
  })

  it('Name and icon… names the widget of several; a widget of one is named as its Number', () => {
    show(TWO())
    fireEvent.click(screen.getByRole('button', { name: 'Cell options' }))
    pick('Name and icon…')
    const field = within(screen.getByRole('dialog', { name: 'Name and icon' })).getByRole('textbox', { name: 'Name' })
    expect(field).toHaveValue('')
    expect(field).toHaveAttribute('placeholder', 'Numbers')
    fireEvent.change(field, { target: { value: 'Health' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    cleanup()
    expect(placed('k')!.tabs[0]!.name).toBe('Health')

    show(cell('k', [numbersTab('w', [numberItem('a', 'open', { name: 'Open' })])]))
    fireEvent.click(screen.getByRole('button', { name: 'Cell options' }))
    pick('Name and icon…')
    const one = within(screen.getByRole('dialog', { name: 'Name and icon' })).getByRole('textbox', { name: 'Name' })
    expect(one).toHaveValue('Open')
    fireEvent.change(one, { target: { value: 'Waiting' } })
    fireEvent.keyDown(one, { key: 'Enter' })
    cleanup()
    const widget = placed('k')!.tabs[0]!
    expect(widget.kind === 'numbers' && widget.config.items[0]!.name).toBe('Waiting')
    expect(widget).not.toHaveProperty('name')
  })

  it('Remove widget removes every Number; the cell stays, empty', () => {
    show(TWO())
    fireEvent.click(screen.getByRole('button', { name: 'Cell options' }))
    pick('Remove widget')
    expect(placed('k')!.tabs).toEqual([])
  })

  it('a right-click beside the Numbers opens the widget’s menu there', () => {
    show(TWO())
    fireEvent.contextMenu(document.querySelector('[data-numbers-widget="w"]')!)
    expect(screen.getByRole('menu')).toHaveAccessibleName('Cell options')
    expect(menuWords()).toContain('Add number')
  })
})

describe('a Number’s own ⋯', () => {
  it('its own entries only: Edit number…, Breakdown, Copy, Move out, Move / Copy to layout, Remove from widget', () => {
    show(TWO())
    numberMenu(numbers()[1]!)
    const menu = screen.getByRole('menu')
    expect(menu).toHaveAccessibleName('Number options')
    expect(menuWords()).toEqual(['Edit number…', expect.stringMatching(/^Breakdown/), 'Copy', '—', 'Move out', 'Move to layout', 'Copy to layout', '—', 'Remove from widget'])
  })

  it('a widget of one Number is drawn as its Number: one ⋯, the cell’s, with its Number’s entries and the widget’s; no ×', () => {
    show(cell('k', [numbersTab('w', [numberItem('a', 'open', { name: 'Open' })])]))
    expect(screen.queryByRole('button', { name: 'Number options' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Remove “/ })).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Cell options' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Cell options' }))
    expect(menuWords()).toEqual([
      'Numbers', 'Edit number…', expect.stringMatching(/^Breakdown/), 'Copy', 'Add number', 'Name and icon…', '—',
      'Move to layout', 'Copy to layout', '—', 'Remove widget', 'Collapse row', '—', 'Edit layout',
    ])
    // A right-click on it opens the same menu.
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    fireEvent.contextMenu(numbers()[0]!.querySelector('[data-number]')!)
    expect(screen.getByRole('menu')).toHaveAccessibleName('Cell options')
  })

  it('a right-click on a Number, or Shift+F10 in it, opens its own menu, not the cell’s', () => {
    show(TWO())
    fireEvent.contextMenu(numbers()[0]!.querySelector('[data-number]')!)
    expect(screen.getByRole('menu')).toHaveAccessibleName('Number options')
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    cleanup()
    show(TWO())
    fireEvent.keyDown(numbers()[1]!.querySelector('[data-number]')!, { key: 'F10', shiftKey: true })
    expect(screen.getByRole('menu')).toHaveAccessibleName('Number options')
  })

  it('Remove from widget removes that Number alone; the ×, too', () => {
    const { refresh } = show(cell('k', [numbersTab('w', [numberItem('a'), numberItem('b'), numberItem('c')])]))
    numberMenu(numbers()[1]!)
    pick('Remove from widget')
    refresh()
    expect(widgets('k')).toEqual([['a', 'c']])
    fireEvent.click(within(numbers()[0]!).getByRole('button', { name: /^Remove “/ }))
    refresh()
    expect(widgets('k')).toEqual([['c']])
  })

  it('removing the last Number removes the widget; its cell stays, empty', () => {
    const { refresh } = show(cell('k', [numbersTab('w', [numberItem('a'), numberItem('b')])]))
    numberMenu(numbers()[0]!)
    pick('Remove from widget')
    refresh()
    expect(widgets('k')).toEqual([['b']])
    ws().removeWidget('b')
    expect(placed('k')!.tabs).toEqual([])
    expect(ws().working!.cells.map((c) => c.id)).toEqual(['k'])
  })

  it('Move out: the Number in a new cell right of its widget’s, a widget of one; one undo step', async () => {
    show(TWO())
    numberMenu(numbers()[0]!)
    pick('Move out')
    const cells = ws().working!.cells
    expect(cells).toHaveLength(2)
    const [left, right] = [...cells].sort((p, q) => p.area.col - q.area.col)
    expect(left!.id).toBe('k')
    expect(widgets('k')).toEqual([['b']])
    expect(right!.tabs).toHaveLength(1)
    const moved = right!.tabs[0]!
    expect(moved.kind === 'numbers' && moved.config.items.map((i) => i.id)).toEqual(['a'])
    expect(moved.id).not.toBe('w')
    expect(right!.activeTabId).toBe(moved.id)
    expect(right!.area.row).toBe(left!.area.row)
    expect(useUndoStore.getState().undoStack.map((e) => e.description)).toEqual(['Moved “Open” out'])
    await act(async () => { await useUndoStore.getState().undo() })
    expect(ws().working!.cells).toHaveLength(1)
    expect(widgets('k')).toEqual([['a', 'b']])
    await settleLayoutWrites()
  })

  it('a drag inside the widget (moveNumber) reorders its Numbers, one undo step; never into another widget', async () => {
    const refresh = show(TWO()).refresh
    expect(ws().moveNumber('a', 'b')).toBe(true)
    refresh()
    expect(widgets('k')).toEqual([['b', 'a']])
    expect(numbers().map((n) => n.dataset.numberItem)).toEqual(['b', 'a'])
    expect(useUndoStore.getState().undoStack.map((e) => e.description)).toEqual(['Moved “Open”'])
    expect(ws().moveNumber('a', 'zz')).toBe(false)
    await act(async () => { await useUndoStore.getState().undo() })
    expect(widgets('k')).toEqual([['a', 'b']])
    await settleLayoutWrites()
  })
})

describe('in the layout edit mode', () => {
  it('the widget is a card: its ⋯ the card’s, its surface; its Numbers take no menu of their own', () => {
    useWorkspaceStore.setState({ editing: { layoutId: 1, selectedCellId: null, undo: [], redo: [], createdLists: [] } })
    show(TWO())
    const more = screen.getByRole('button', { name: 'Cell layout' })
    expect(more.closest('[data-number-item]')).toBeNull()
    expect(document.querySelector('[data-edit-surface="k"]')).not.toBeNull()
    fireEvent.contextMenu(numbers()[0]!)
    expect(screen.queryByRole('menu', { name: 'Number options' })).toBeNull()
  })
})
