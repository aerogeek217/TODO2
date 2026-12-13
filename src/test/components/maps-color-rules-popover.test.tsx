import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { MapColorRulesPopover } from '../../components/maps/MapColorRulesPopover'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useUndoStore } from '../../stores/undo-store'
import { db } from '../../data/database'
import { MAP_COLOR_RULE_LIMIT, type MapColorRule, type MapColumnColors, type MapGridColumn } from '../../models/maps/map-doc'
import { resetDb } from '../helpers'

/**
 * Color rules… of a table's column: Rules and Scale, what a new rule starts
 * as, a rule's test, value and color, the scale's colors and ends, what is
 * one undo step, and closing.
 */

const T0 = new Date('2026-12-01T09:00:00.000Z')

const GREEN = '#4fb286'
const BLUE = '#5b8def'
const AMBER = '#e9a23b'
const ROSE = '#e07a9a'

const rules = (...list: MapColorRule[]): MapColumnColors => ({ kind: 'rules', rules: list })

async function seed(columns: MapGridColumn[]) {
  await db.maps.add({
    id: 1,
    name: 'Store',
    sortOrder: 0,
    view: 'canvas',
    nodes: [
      { id: 'p', parentId: null, order: 0, role: 'part', text: 'Crates', at: { x: 0, y: 0 }, form: 'grid', columns },
      { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'Plums', cells: { c1: 'Top', c2: '20' } },
    ],
    links: [],
    createdAt: T0,
    modifiedAt: T0,
  })
  await useMapsStore.getState().load()
}

const SHELF: MapGridColumn = { id: 'c1', name: 'Shelf', options: ['Top', 'Middle', 'Floor'] }
const WEIGHT: MapGridColumn = { id: 'c2', name: 'Weight' }

const colorsNow = (id: string) => useMapsStore.getState().maps[0]?.nodes[0]?.columns?.find((c) => c.id === id)?.colors
const steps = () => useUndoStore.getState().undoStack.map((e) => e.description)

/** The popover over the column as the store has it, as the grid draws it. */
function Host({ id, numbers, anchor, onClose }: { id: string; numbers: boolean; anchor: HTMLElement; onClose: (byKey: boolean) => void }) {
  const column = useMapsStore((s) => s.maps[0]?.nodes[0]?.columns?.find((c) => c.id === id))
  return column ? <MapColorRulesPopover mapId={1} partId="p" column={column} numbers={numbers} anchor={anchor} onClose={onClose} /> : null
}

function open(id: string, numbers = id === 'c2') {
  const anchor = document.createElement('div')
  document.body.appendChild(anchor)
  const onClose = vi.fn()
  render(<Host id={id} numbers={numbers} anchor={anchor} onClose={onClose} />)
  return { onClose }
}

const tab = (name: 'Rules' | 'Scale') => screen.getByRole('tab', { name })
const addRule = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Add a rule' })
const button = (name: string) => screen.getByRole('button', { name })
const pick = (name: string) => fireEvent.click(screen.getByRole('menuitemradio', { name }))

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
})

describe('Color rules…', () => {
  it('opens as a named dialog on Rules, with no rule and nothing written', async () => {
    await seed([SHELF, WEIGHT])
    open('c2')
    expect(screen.getByRole('dialog', { name: 'Color rules of column Weight' })).toBeTruthy()
    expect(tab('Rules').getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(tab('Rules'))
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
    expect(colorsNow('c2')).toBeUndefined()
    expect(steps()).toEqual([])
  })

  it('opens on Scale for a column colored by one', async () => {
    await seed([SHELF, { ...WEIGHT, colors: { kind: 'scale', low: BLUE, high: AMBER } }])
    open('c2')
    expect(tab('Scale').getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(tab('Scale'))
  })

  it('Esc closes it from the keyboard; a press elsewhere closes it, one in a menu opened from it does not', async () => {
    await seed([SHELF, { ...WEIGHT, colors: rules({ test: 'atLeast', value: '5', color: GREEN }) }])
    const first = open('c2')
    fireEvent.click(button('Test of rule 1'))
    fireEvent.pointerDown(screen.getByRole('menuitemradio', { name: 'over' }))
    expect(first.onClose).not.toHaveBeenCalled()
    fireEvent.pointerDown(document.body)
    expect(first.onClose).toHaveBeenCalledExactlyOnceWith(false)
    cleanup()
    const second = open('c2')
    fireEvent.keyDown(tab('Rules'), { key: 'Escape' })
    expect(second.onClose).toHaveBeenCalledExactlyOnceWith(true)
  })
})

describe('rules', () => {
  it('a new rule on a column of numbers is “at least” nothing yet, in the first preset color; each is one step', async () => {
    await seed([SHELF, WEIGHT])
    open('c2')
    fireEvent.click(addRule())
    expect(colorsNow('c2')).toEqual(rules({ test: 'atLeast', value: '', color: GREEN }))
    fireEvent.click(addRule())
    expect(colorsNow('c2')).toEqual(rules({ test: 'atLeast', value: '', color: GREEN }, { test: 'atLeast', value: '', color: BLUE }))
    expect(steps()).toEqual(['Changed the colors of column “Weight”', 'Changed the colors of column “Weight”'])
  })

  it('a new rule on a column of text is “is”', async () => {
    await seed([SHELF, WEIGHT])
    open('c2', false)
    fireEvent.click(addRule())
    expect(colorsNow('c2')).toEqual(rules({ test: 'is', value: '', color: GREEN }))
  })

  it('on a column with options a new rule is “is” the first option no rule is on yet', async () => {
    await seed([SHELF, WEIGHT])
    open('c1')
    fireEvent.click(addRule())
    fireEvent.click(addRule())
    expect(colorsNow('c1')).toEqual(rules({ test: 'is', value: 'Top', color: GREEN }, { test: 'is', value: 'Middle', color: BLUE }))
  })

  it('the test is picked from a small menu, the cell’s own checked', async () => {
    await seed([SHELF, { ...WEIGHT, colors: rules({ test: 'atLeast', value: '5', color: GREEN }) }])
    open('c2')
    expect(button('Test of rule 1').textContent).toBe('at least')
    fireEvent.click(button('Test of rule 1'))
    expect(screen.getAllByRole('menuitemradio').map((m) => m.textContent)).toEqual(['is', 'at least', 'over', 'at most', 'under'])
    expect(screen.getByRole('menuitemradio', { name: 'at least' }).getAttribute('aria-checked')).toBe('true')
    pick('under')
    expect(colorsNow('c2')).toEqual(rules({ test: 'under', value: '5', color: GREEN }))
    expect(button('Test of rule 1').textContent).toBe('under')
  })

  it('a value is typed in a field, and a run of typing is one step', async () => {
    await seed([SHELF, { ...WEIGHT, colors: rules({ test: 'atLeast', value: '', color: GREEN }, { test: 'under', value: '', color: ROSE }) }])
    open('c2')
    const first = screen.getByRole<HTMLInputElement>('textbox', { name: 'Value of rule 1' })
    fireEvent.change(first, { target: { value: '1' } })
    fireEvent.change(first, { target: { value: '12' } })
    expect(colorsNow('c2')).toEqual(rules({ test: 'atLeast', value: '12', color: GREEN }, { test: 'under', value: '', color: ROSE }))
    expect(steps()).toHaveLength(1)
    // Another rule's value is another step.
    fireEvent.change(screen.getByRole<HTMLInputElement>('textbox', { name: 'Value of rule 2' }), { target: { value: '3' } })
    expect(steps()).toHaveLength(2)
  })

  it('on a column with options the value is picked from the options', async () => {
    await seed([{ ...SHELF, colors: rules({ test: 'is', value: 'Top', color: GREEN }) }, WEIGHT])
    open('c1')
    expect(screen.queryByRole('textbox', { name: 'Value of rule 1' })).toBeNull()
    fireEvent.click(button('Value of rule 1'))
    expect(screen.getAllByRole('menuitemradio').map((m) => m.textContent)).toEqual(['Top', 'Middle', 'Floor'])
    pick('Floor')
    expect(colorsNow('c1')).toEqual(rules({ test: 'is', value: 'Floor', color: GREEN }))
  })

  it('a swatch opens the app’s color picker under its row; a preset picked is the rule’s color', async () => {
    await seed([SHELF, { ...WEIGHT, colors: rules({ test: 'atLeast', value: '5', color: GREEN }, { test: 'under', value: '2', color: ROSE }) }])
    open('c2')
    expect(screen.queryByRole('radiogroup', { name: 'Preset colors' })).toBeNull()
    fireEvent.click(button('Color of rule 2'))
    expect(button('Color of rule 2').getAttribute('aria-expanded')).toBe('true')
    const presets = screen.getByRole('radiogroup', { name: 'Preset colors' })
    expect(within(presets).getByRole<HTMLInputElement>('radio', { name: 'Rose' }).checked).toBe(true)
    fireEvent.click(within(presets).getByRole('radio', { name: 'Amber' }))
    expect(colorsNow('c2')).toEqual(rules({ test: 'atLeast', value: '5', color: GREEN }, { test: 'under', value: '2', color: AMBER }))
    // The swatch again puts the picker away.
    fireEvent.click(button('Color of rule 2'))
    expect(screen.queryByRole('radiogroup', { name: 'Preset colors' })).toBeNull()
  })

  it('a rule removed is one step; the last one removed leaves the column without colors', async () => {
    await seed([SHELF, { ...WEIGHT, colors: rules({ test: 'atLeast', value: '5', color: GREEN }, { test: 'under', value: '2', color: ROSE }) }])
    open('c2')
    fireEvent.click(button('Remove rule 1'))
    expect(colorsNow('c2')).toEqual(rules({ test: 'under', value: '2', color: ROSE }))
    fireEvent.click(button('Remove rule 1'))
    expect(colorsNow('c2')).toBeUndefined()
    expect(steps()).toEqual(['Changed the colors of column “Weight”', 'Removed the colors of column “Weight”'])
  })

  it('Add a rule is off at the most rules a column holds', async () => {
    const many = Array.from({ length: MAP_COLOR_RULE_LIMIT }, (_, i): MapColorRule => ({ test: 'is', value: String(i), color: GREEN }))
    await seed([SHELF, { ...WEIGHT, colors: rules(...many) }])
    open('c2')
    expect(addRule().disabled).toBe(true)
  })
})

describe('a scale', () => {
  it('Scale colors the column low to high at once; Rules brings the rules back, and Scale the scale', async () => {
    const own = rules({ test: 'atLeast', value: '5', color: GREEN })
    await seed([SHELF, { ...WEIGHT, colors: own }])
    open('c2')
    fireEvent.click(tab('Scale'))
    expect(colorsNow('c2')).toEqual({ kind: 'scale', low: BLUE, high: AMBER })
    fireEvent.click(button('Add a middle color'))
    const withMiddle = colorsNow('c2')
    expect(withMiddle).toMatchObject({ kind: 'scale', low: BLUE, high: AMBER, mid: expect.stringMatching(/^#[0-9a-f]{6}$/) as unknown })
    fireEvent.click(tab('Rules'))
    expect(colorsNow('c2')).toEqual(own)
    fireEvent.click(tab('Scale'))
    expect(colorsNow('c2')).toEqual(withMiddle)
  })

  it('Rules from a scale, with no rules kept, leaves the column without colors', async () => {
    await seed([SHELF, { ...WEIGHT, colors: { kind: 'scale', low: BLUE, high: AMBER } }])
    open('c2')
    fireEvent.click(tab('Rules'))
    expect(colorsNow('c2')).toBeUndefined()
    expect(tab('Rules').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('button', { name: 'Add a rule' })).toBeTruthy()
  })

  it('the low and high colors are picked as a rule’s is; the middle one is added and removed', async () => {
    await seed([SHELF, { ...WEIGHT, colors: { kind: 'scale', low: BLUE, high: AMBER } }])
    open('c2')
    fireEvent.click(button('Low color'))
    fireEvent.click(screen.getByRole('radio', { name: 'Green' }))
    fireEvent.click(button('High color'))
    fireEvent.click(screen.getByRole('radio', { name: 'Rose' }))
    expect(colorsNow('c2')).toEqual({ kind: 'scale', low: GREEN, high: ROSE })
    fireEvent.click(button('Add a middle color'))
    fireEvent.click(button('Middle color'))
    fireEvent.click(screen.getByRole('radio', { name: 'Amber' }))
    expect(colorsNow('c2')).toEqual({ kind: 'scale', low: GREEN, high: ROSE, mid: AMBER })
    fireEvent.click(button('Remove the middle color'))
    expect(colorsNow('c2')).toEqual({ kind: 'scale', low: GREEN, high: ROSE })
    expect(screen.getByRole('button', { name: 'Add a middle color' })).toBeTruthy()
  })

  it('From and To are typed as numbers: blank is the column’s own end, text that is no number is marked and not kept', async () => {
    await seed([SHELF, { ...WEIGHT, colors: { kind: 'scale', low: BLUE, high: AMBER } }])
    open('c2')
    const from = screen.getByRole<HTMLInputElement>('textbox', { name: 'From' })
    const to = screen.getByRole<HTMLInputElement>('textbox', { name: 'To' })
    expect(from.placeholder).toBe('Lowest')
    expect(to.placeholder).toBe('Highest')
    fireEvent.change(from, { target: { value: '5' } })
    fireEvent.change(to, { target: { value: '1,250.5' } })
    expect(colorsNow('c2')).toEqual({ kind: 'scale', low: BLUE, high: AMBER, from: 5, to: 1250.5 })
    fireEvent.change(to, { target: { value: 'lots' } })
    expect(to.getAttribute('aria-invalid')).toBe('true')
    expect(colorsNow('c2')).toMatchObject({ to: 1250.5 })
    fireEvent.blur(to)
    expect(to.value).toBe('1250.5')
    expect(to.getAttribute('aria-invalid')).toBeNull()
    fireEvent.change(from, { target: { value: '' } })
    expect(colorsNow('c2')).toEqual({ kind: 'scale', low: BLUE, high: AMBER, to: 1250.5 })
  })

  it('a column with options runs along its list: no From or To', async () => {
    await seed([{ ...SHELF, colors: { kind: 'scale', low: BLUE, high: AMBER } }, WEIGHT])
    open('c1')
    expect(screen.getByRole('button', { name: 'Low color' })).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'From' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'To' })).toBeNull()
  })
})
