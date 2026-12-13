import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import { MapOptionsPopover } from '../../components/maps/MapOptionsPopover'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useUndoStore } from '../../stores/undo-store'
import { db } from '../../data/database'
import { MAP_OPTION_LIMIT, type MapGridColumn } from '../../models/maps/map-doc'
import { resetDb } from '../helpers'

/**
 * Options… of a table's column: the list it opens with (the column's own, or
 * the texts found in its cells), adding, renaming in place and removing, what
 * is one undo step, and what closing keeps.
 */

const T0 = new Date('2026-12-01T09:00:00.000Z')

const SHELF: MapGridColumn = { id: 'c1', name: 'Shelf', options: ['Top', 'Middle', 'Floor'] }

async function seed(columns: MapGridColumn[] = [SHELF], cells: Record<string, string>[] = [{ c1: 'top' }, { c1: 'Floor' }, { c1: 'Attic' }]) {
  await db.maps.add({
    id: 1,
    name: 'Store',
    sortOrder: 0,
    view: 'canvas',
    nodes: [
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'Crates', at: { x: 0, y: 0 }, form: 'grid', columns },
      ...cells.map((c, i) => ({ id: `r${i}`, parentId: 'p', order: i, role: 'item' as const, text: `Row ${i}`, cells: c })),
    ],
    links: [],
    createdAt: T0,
    modifiedAt: T0,
  })
  await useMapsStore.getState().load()
}

const columnNow = (id = 'c1') => useMapsStore.getState().maps[0]?.nodes[0]?.columns?.find((c) => c.id === id)
const optionsNow = (id = 'c1') => columnNow(id)?.options
const cellsNow = (id = 'c1') => useMapsStore.getState().maps[0]?.nodes.filter((n) => n.role === 'item').map((n) => n.cells?.[id] ?? '')
const steps = () => useUndoStore.getState().undoStack.map((e) => e.description)

/** The popover over the column as the store has it, as the grid draws it. */
function Host({ id, anchor, onClose }: { id: string; anchor: HTMLElement; onClose: (byKey: boolean) => void }) {
  const column = useMapsStore((s) => s.maps[0]?.nodes[0]?.columns?.find((c) => c.id === id))
  return column ? <MapOptionsPopover mapId={1} partId="p" column={column} anchor={anchor} onClose={onClose} /> : null
}

function open(id = 'c1') {
  const anchor = document.createElement('div')
  document.body.appendChild(anchor)
  const onClose = vi.fn()
  render(<Host id={id} anchor={anchor} onClose={onClose} />)
  return { onClose, anchor }
}

const names = () => screen.queryAllByRole<HTMLInputElement>('textbox', { name: /^Option / }).map((f) => f.value)
const field = (option: string) => screen.getByRole<HTMLInputElement>('textbox', { name: `Option ${option}` })
const addButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Add an option' })
const draft = () => screen.queryByRole<HTMLInputElement>('textbox', { name: 'New option' })
const pressElsewhere = () => act(async () => {
  fireEvent.pointerDown(document.body)
  await Promise.resolve()
})

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
})

describe('Options…', () => {
  it('opens as a named dialog listing the column’s options in order, the focus on Add an option', async () => {
    await seed()
    open()
    expect(screen.getByRole('dialog', { name: 'Options of column Shelf' })).toBeTruthy()
    expect(names()).toEqual(['Top', 'Middle', 'Floor'])
    expect(document.activeElement).toBe(addButton())
    expect(draft()).toBeNull()
    expect(steps()).toEqual([])
  })

  it('a column with nothing in it opens on the first option’s name', async () => {
    await seed([{ id: 'c1', name: 'Shelf' }], [{}, {}])
    open()
    expect(names()).toEqual([])
    expect(document.activeElement).toBe(draft())
  })
})

describe('the texts found in a column without options', () => {
  const PLAIN: MapGridColumn[] = [{ id: 'c1', name: 'Shelf' }]

  it('are the list it starts from, in the order they are first met, and nothing is stored yet', async () => {
    await seed(PLAIN, [{ c1: 'Floor' }, { c1: 'Top' }, { c1: 'floor ' }, {}])
    open()
    expect(names()).toEqual(['Floor', 'Top'])
    expect(optionsNow()).toBeUndefined()
    expect(steps()).toEqual([])
  })

  it('are stored as it closes by a press elsewhere: one step', async () => {
    await seed(PLAIN, [{ c1: 'Floor' }, { c1: 'Top' }])
    const { onClose } = open()
    await pressElsewhere()
    expect(optionsNow()).toEqual(['Floor', 'Top'])
    expect(steps()).toEqual(['Set the options of column “Shelf”'])
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('are not stored when Esc closes it', async () => {
    await seed(PLAIN, [{ c1: 'Floor' }, { c1: 'Top' }])
    const { onClose } = open()
    fireEvent.keyDown(addButton(), { key: 'Escape' })
    expect(optionsNow()).toBeUndefined()
    expect(steps()).toEqual([])
    expect(onClose).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('are stored with the first change, in its one step', async () => {
    await seed(PLAIN, [{ c1: 'Floor' }, { c1: 'Top' }])
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Floor' }))
    expect(optionsNow()).toEqual(['Top'])
    expect(steps()).toHaveLength(1)
    // The cell keeps what it said.
    expect(cellsNow()).toEqual(['Floor', 'Top'])
  })

  it('a name typed and left by a press elsewhere is kept with the list, in one step', async () => {
    await seed(PLAIN, [{ c1: 'floor' }, { c1: 'Top' }])
    const { onClose } = open()
    fireEvent.change(field('floor'), { target: { value: 'Ground' } })
    field('floor').focus()
    await pressElsewhere()
    expect(optionsNow()).toEqual(['Ground', 'Top'])
    expect(cellsNow()).toEqual(['Ground', 'Top'])
    expect(steps()).toEqual(['Renamed option “floor” to “Ground”'])
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('a rename among them stores the list and rewrites the cells in one step', async () => {
    await seed(PLAIN, [{ c1: 'floor' }, { c1: 'Top' }, { c1: 'Floor' }])
    open()
    fireEvent.change(field('floor'), { target: { value: 'Ground' } })
    fireEvent.keyDown(field('floor'), { key: 'Enter' })
    expect(optionsNow()).toEqual(['Ground', 'Top'])
    expect(cellsNow()).toEqual(['Ground', 'Top', 'Ground'])
    expect(steps()).toEqual(['Renamed option “floor” to “Ground”'])
  })
})

describe('adding an option', () => {
  it('Add an option types one at the end; Enter keeps it and goes on to the next, a blank Enter ends', async () => {
    await seed()
    open()
    fireEvent.click(addButton())
    const first = draft()
    expect(document.activeElement).toBe(first)
    if (!first) throw new Error('no field')
    fireEvent.change(first, { target: { value: '  Attic ' } })
    fireEvent.keyDown(first, { key: 'Enter' })
    expect(optionsNow()).toEqual(['Top', 'Middle', 'Floor', 'Attic'])
    expect(steps()).toEqual(['Added option “Attic” to column “Shelf”'])
    const next = draft()
    expect(next?.value).toBe('')
    if (!next) throw new Error('no field')
    fireEvent.keyDown(next, { key: 'Enter' })
    expect(draft()).toBeNull()
    expect(document.activeElement).toBe(addButton())
    expect(steps()).toHaveLength(1)
  })

  it('a name another option has, in any case, is marked and not added', async () => {
    await seed()
    open()
    fireEvent.click(addButton())
    const f = draft()
    if (!f) throw new Error('no field')
    fireEvent.change(f, { target: { value: 'middle' } })
    fireEvent.keyDown(f, { key: 'Enter' })
    expect(draft()?.getAttribute('aria-invalid')).toBe('true')
    expect(optionsNow()).toEqual(['Top', 'Middle', 'Floor'])
    expect(steps()).toEqual([])
    // Typing clears the mark.
    fireEvent.change(f, { target: { value: 'middles' } })
    expect(draft()?.getAttribute('aria-invalid')).toBeNull()
  })

  it('Esc in the new option’s field drops it and leaves the popover open', async () => {
    await seed()
    const { onClose } = open()
    fireEvent.click(addButton())
    const f = draft()
    if (!f) throw new Error('no field')
    fireEvent.change(f, { target: { value: 'Attic' } })
    fireEvent.keyDown(f, { key: 'Escape' })
    expect(draft()).toBeNull()
    expect(optionsNow()).toEqual(['Top', 'Middle', 'Floor'])
    expect(onClose).not.toHaveBeenCalled()
  })

  it('a press elsewhere keeps the option being typed', async () => {
    await seed()
    const { onClose } = open()
    fireEvent.click(addButton())
    const f = draft()
    if (!f) throw new Error('no field')
    fireEvent.change(f, { target: { value: 'Attic' } })
    await pressElsewhere()
    expect(optionsNow()).toEqual(['Top', 'Middle', 'Floor', 'Attic'])
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('is off at the most options a column holds', async () => {
    const many = Array.from({ length: MAP_OPTION_LIMIT }, (_, i) => `Bay ${i + 1}`)
    await seed([{ id: 'c1', name: 'Shelf', options: many }])
    open()
    expect(addButton().disabled).toBe(true)
  })
})

describe('renaming an option in place', () => {
  it('Enter keeps the name and rewrites the cells that held the option, in any case: one step', async () => {
    await seed()
    open()
    fireEvent.change(field('Top'), { target: { value: 'Upper' } })
    fireEvent.keyDown(field('Top'), { key: 'Enter' })
    expect(optionsNow()).toEqual(['Upper', 'Middle', 'Floor'])
    expect(cellsNow()).toEqual(['Upper', 'Floor', 'Attic'])
    expect(steps()).toEqual(['Renamed option “Top” to “Upper”'])
    expect(names()).toEqual(['Upper', 'Middle', 'Floor'])
  })

  it('leaving the field keeps the name too', async () => {
    await seed()
    open()
    fireEvent.change(field('Floor'), { target: { value: 'Ground' } })
    fireEvent.blur(field('Floor'))
    expect(optionsNow()).toEqual(['Top', 'Middle', 'Ground'])
    expect(cellsNow()).toEqual(['top', 'Ground', 'Attic'])
  })

  it('another option’s name is marked on Enter and put back when the field is left', async () => {
    await seed()
    open()
    const f = field('Top')
    fireEvent.change(f, { target: { value: 'floor' } })
    fireEvent.keyDown(f, { key: 'Enter' })
    expect(f.getAttribute('aria-invalid')).toBe('true')
    expect(optionsNow()).toEqual(['Top', 'Middle', 'Floor'])
    fireEvent.blur(f)
    expect(f.value).toBe('Top')
    expect(f.getAttribute('aria-invalid')).toBeNull()
    expect(steps()).toEqual([])
  })

  it('its own name in another case is a rename', async () => {
    await seed()
    open()
    fireEvent.change(field('Top'), { target: { value: 'TOP' } })
    fireEvent.keyDown(field('Top'), { key: 'Enter' })
    expect(optionsNow()).toEqual(['TOP', 'Middle', 'Floor'])
    expect(cellsNow()).toEqual(['TOP', 'Floor', 'Attic'])
  })

  it('a blank name, or the same one, changes nothing', async () => {
    await seed()
    open()
    const f = field('Top')
    fireEvent.change(f, { target: { value: '   ' } })
    fireEvent.keyDown(f, { key: 'Enter' })
    expect(f.value).toBe('Top')
    fireEvent.change(f, { target: { value: ' Top ' } })
    fireEvent.blur(f)
    expect(optionsNow()).toEqual(['Top', 'Middle', 'Floor'])
    expect(steps()).toEqual([])
  })

  it('Esc in a changed field puts the name back and leaves the popover open; a second closes it', async () => {
    await seed()
    const { onClose } = open()
    const f = field('Top')
    fireEvent.change(f, { target: { value: 'Upper' } })
    fireEvent.keyDown(f, { key: 'Escape' })
    expect(f.value).toBe('Top')
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(f, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledExactlyOnceWith(true)
    expect(steps()).toEqual([])
  })

  it('Enter moves on to the next option’s name, and from the last to Add an option', async () => {
    await seed()
    open()
    fireEvent.keyDown(field('Top'), { key: 'Enter' })
    expect(document.activeElement).toBe(field('Middle'))
    fireEvent.keyDown(field('Floor'), { key: 'Enter' })
    expect(document.activeElement).toBe(addButton())
  })
})

describe('removing an option', () => {
  it('takes it off the list and leaves the cells as they are: one step', async () => {
    await seed()
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Floor' }))
    expect(optionsNow()).toEqual(['Top', 'Middle'])
    expect(cellsNow()).toEqual(['top', 'Floor', 'Attic'])
    expect(steps()).toEqual(['Removed option “Floor” from column “Shelf”'])
  })

  it('the last one removed leaves a column without options, and the list empty', async () => {
    await seed([{ id: 'c1', name: 'Shelf', options: ['Top'] }])
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Top' }))
    expect(optionsNow()).toBeUndefined()
    expect(names()).toEqual([])
    expect(steps()).toEqual(['Removed the options of column “Shelf”'])
  })
})
