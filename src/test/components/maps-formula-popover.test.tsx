import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { MapFormulaPopover } from '../../components/maps/MapFormulaPopover'
import { MapFormulaField } from '../../components/maps/MapFormulaField'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useUndoStore } from '../../stores/undo-store'
import { db } from '../../data/database'
import type { MapGridColumn } from '../../models/maps/map-doc'
import { kidsByParent } from '../../utils/maps/map-tables'
import { resetDb } from '../helpers'

/**
 * Formula… of a table's column: the popover's field, what Enter, Esc and a
 * press elsewhere do, a formula that does not read, and the tint of the
 * column names in the field.
 */

const T0 = new Date('2026-12-01T09:00:00.000Z')

const COLUMNS: MapGridColumn[] = [{ id: 'c1', name: 'Hours' }, { id: 'c2', name: 'Rate' }, { id: 'c3', name: 'Cost' }]

async function seed(columns: MapGridColumn[] = COLUMNS) {
  await db.maps.add({
    id: 1,
    name: 'Fair',
    sortOrder: 0,
    view: 'canvas',
    nodes: [
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'Stall', at: { x: 0, y: 0 }, form: 'grid', columns },
      { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'Frame', cells: { c1: '3', c2: '20' } },
    ],
    links: [],
    createdAt: T0,
    modifiedAt: T0,
  })
  await useMapsStore.getState().load()
}

const columnsNow = () => useMapsStore.getState().maps[0]?.nodes[0]?.columns ?? []
const formulaNow = (id = 'c3') => columnsNow().find((c) => c.id === id)?.formula
const steps = () => useUndoStore.getState().undoStack.map((e) => e.description)

/** Opens Formula… for column `id` under a stand-in for its header; the field, and what closing was told. */
function open(id = 'c3') {
  const map = useMapsStore.getState().maps[0]
  const part = map?.nodes.find((n) => n.id === 'p')
  if (!map || !part) throw new Error('no such table')
  const columns = part.columns ?? []
  const column = columns.find((c) => c.id === id)
  if (!column) throw new Error('no such column')
  const anchor = document.createElement('div')
  document.body.appendChild(anchor)
  const onClose = vi.fn()
  render(<MapFormulaPopover mapId={1} part={part} kids={kidsByParent(map)} column={column} columns={columns} anchor={anchor} onClose={onClose} />)
  const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Formula' })
  return { field, onClose, anchor }
}

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
})

describe('Formula…', () => {
  it('opens as a named dialog with the caret after the = of a column that has none', async () => {
    await seed()
    const { field } = open()
    expect(screen.getByRole('dialog', { name: 'Formula of column Cost' })).toBeTruthy()
    expect(field.value).toBe('=')
    expect(document.activeElement).toBe(field)
    expect(field.selectionStart).toBe(1)
  })

  it('opens with the column’s formula', async () => {
    await seed([{ id: 'c1', name: 'Hours' }, { id: 'c2', name: 'Rate' }, { id: 'c3', name: 'Cost', formula: '=Hours * Rate' }])
    expect(open().field.value).toBe('=Hours * Rate')
  })

  it('Enter keeps a formula that reads, its = added when left out: one step', async () => {
    await seed()
    const { field, onClose } = open()
    fireEvent.change(field, { target: { value: 'Hours * Rate' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(formulaNow()).toBe('=Hours * Rate')
    expect(steps()).toEqual(['Set the formula of column “Cost”'])
    expect(onClose).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('a column name of two words: whole, Enter keeps the formula as typed; part typed, Enter completes it once', async () => {
    const columns: MapGridColumn[] = [{ id: 'c1', name: 'Hours' }, { id: 'c2', name: 'Unit cost' }, { id: 'c3', name: 'Cost' }]
    await seed(columns)
    const whole = open()
    fireEvent.change(whole.field, { target: { value: '=Hours * Unit cost' } })
    // Nothing is left to complete, so Tab is the popover's own and Enter keeps the formula.
    expect(document.querySelector('[data-formula-suggestions]')).toBeNull()
    fireEvent.keyDown(whole.field, { key: 'Tab' })
    expect(whole.field.value).toBe('=Hours * Unit cost')
    fireEvent.keyDown(whole.field, { key: 'Enter' })
    expect(formulaNow()).toBe('=Hours * Unit cost')
    expect(whole.onClose).toHaveBeenCalledExactlyOnceWith(true)
    cleanup()

    const part = open()
    fireEvent.change(part.field, { target: { value: '=Unit co' } })
    expect([...document.querySelectorAll('[data-formula-suggestion]')].map((el) => el.getAttribute('data-formula-suggestion'))).toEqual(['c2'])
    fireEvent.keyDown(part.field, { key: 'Enter' })
    expect(part.field.value).toBe('=Unit cost')
    expect(part.onClose).not.toHaveBeenCalled()
    // The name is whole now: the next Enter keeps it.
    fireEvent.keyDown(part.field, { key: 'Enter' })
    expect(formulaNow()).toBe('=Unit cost')
    expect(part.onClose).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('Esc drops what was typed', async () => {
    await seed()
    const { field, onClose } = open()
    fireEvent.change(field, { target: { value: '=Hours * Rate' } })
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(formulaNow()).toBeUndefined()
    expect(steps()).toEqual([])
    expect(onClose).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('a press elsewhere keeps one that reads and drops one that does not', async () => {
    await seed()
    const first = open()
    fireEvent.change(first.field, { target: { value: '=Hours * 2' } })
    fireEvent.pointerDown(first.anchor)
    expect(formulaNow()).toBe('=Hours * 2')
    expect(first.onClose).toHaveBeenCalledExactlyOnceWith(false)
    cleanup()

    const second = open()
    fireEvent.change(second.field, { target: { value: '=Hours *' } })
    fireEvent.pointerDown(second.anchor)
    expect(formulaNow()).toBe('=Hours * 2')
    expect(second.onClose).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('a press inside it is not a press elsewhere', async () => {
    await seed()
    const { field, onClose } = open()
    fireEvent.change(field, { target: { value: '=Hours' } })
    fireEvent.pointerDown(field)
    expect(onClose).not.toHaveBeenCalled()
    expect(formulaNow()).toBeUndefined()
  })

  it('one that does not read stays open, marked, with the reason; typing clears the mark', async () => {
    await seed()
    const { field, onClose } = open()
    for (const [typed, reason] of [
      ['=Hours *', 'Ends too soon'],
      ['=Hours * Days', 'No column named “Days”'],
      ['=(Hours', 'Missing )'],
      ['=Cost * 2', 'Refers to itself'],
      ['=sum(Cost)', 'Refers to itself'],
    ] as const) {
      fireEvent.change(field, { target: { value: typed } })
      expect(screen.queryByRole('alert')).toBeNull()
      expect(field.getAttribute('aria-invalid')).toBeNull()
      fireEvent.keyDown(field, { key: 'Enter' })
      expect(screen.getByRole('alert').textContent).toBe(reason)
      expect(field.getAttribute('aria-invalid')).toBe('true')
      expect(field.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id)
    }
    expect(onClose).not.toHaveBeenCalled()
    expect(formulaNow()).toBeUndefined()
    expect(steps()).toEqual([])
  })

  it('blank takes the formula off; on a column with none it writes nothing', async () => {
    await seed([{ id: 'c1', name: 'Hours' }, { id: 'c2', name: 'Rate' }, { id: 'c3', name: 'Cost', formula: '=Hours * Rate' }])
    const first = open()
    fireEvent.change(first.field, { target: { value: ' = ' } })
    fireEvent.keyDown(first.field, { key: 'Enter' })
    expect(columnsNow()).toEqual(COLUMNS)
    expect(steps()).toEqual(['Removed the formula of column “Cost”'])
    expect(first.onClose).toHaveBeenCalledExactlyOnceWith(true)
    cleanup()

    const second = open('c1')
    fireEvent.change(second.field, { target: { value: '' } })
    fireEvent.keyDown(second.field, { key: 'Enter' })
    expect(steps()).toHaveLength(1)
    expect(second.onClose).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('writes nothing once another map is open', async () => {
    await seed()
    const { field } = open()
    useMapsStore.setState({ openMapId: 2 })
    fireEvent.change(field, { target: { value: '=Hours' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(formulaNow()).toBeUndefined()
  })
})

describe('the field a formula is typed in', () => {
  const tinted = (container: HTMLElement) => [...container.querySelectorAll('[aria-hidden="true"] span')].map((s) => s.textContent)

  it('tints the names of the table’s columns in a mirror under the text', () => {
    const { container } = render(<MapFormulaField value="=hours * Rate + Days - [Cost]" columns={COLUMNS} onChange={() => {}} aria-label="Cell" />)
    expect(tinted(container)).toEqual(['hours', 'Rate', '[Cost]'])
    // The mirror holds the same text, character for character.
    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe('=hours * Rate + Days - [Cost]')
  })

  it('leaves text that is no formula alone, unless it always holds one', () => {
    const plain = render(<MapFormulaField value="Hours and Rate" columns={COLUMNS} onChange={() => {}} aria-label="Cell" />)
    expect(plain.container.querySelector('[aria-hidden="true"]')).toBeNull()
    plain.unmount()
    const always = render(<MapFormulaField value="Hours * 2" columns={COLUMNS} always onChange={() => {}} aria-label="Formula" />)
    expect(tinted(always.container)).toEqual(['Hours'])
  })
})
