import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { MapMakeTask } from '../../components/maps/MapMakeTask'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useMapsStore } from '../../stores/maps/maps-store'
import { db } from '../../data/database'
import type { MapNode } from '../../models/maps/map-doc'
import { tabbables } from '../../utils/focusables'
import { resetDb } from '../helpers'

/**
 * Make a task's dates bar: its switch is the app's segmented one, its fields
 * are reached and left by the keyboard, and a typed date that does not read
 * is marked and holds the task back.
 */

const T0 = new Date('2026-12-01T09:00:00.000Z')

const NODES: MapNode[] = [
  { id: 'p', parentId: null, order: 0, role: 'part', text: 'Shed', at: { x: 0, y: 0 } },
  { id: 'one', parentId: 'p', order: 0, role: 'item', text: 'Oil the hinges', start: '2027-03-09' },
  { id: 'two', parentId: 'p', order: 1, role: 'item', text: 'Paint the door', start: '2027-03-09', end: '2027-03-12' },
]

async function open(nodeId: string) {
  await db.maps.add({ id: 1, name: 'Yard', sortOrder: 0, view: 'canvas', nodes: NODES, links: [], createdAt: T0, modifiedAt: T0 })
  await useMapsStore.getState().load()
  useMapDialogsStore.getState().openMakeTask(1, nodeId)
  render(<MapMakeTask />)
}

const tray = () => screen.getByRole('region', { name: 'Dates from map' })
/** Quick Add's field, as a test of Quick Add finds it. */
const field = () => screen.getByRole('dialog', { name: 'Quick add task' }).querySelector('textarea') as HTMLTextAreaElement
const planned = () => screen.getByRole('textbox', { name: 'Planned date' })
const due = () => screen.getByRole('textbox', { name: 'Due date' })
const tasks = () => db.todos.toArray()
/** A key pressed on what has the focus; false when something took it (`preventDefault`). */
const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init })
const type = (input: HTMLElement, text: string) => {
  input.focus()
  fireEvent.change(input, { target: { value: text } })
}
const nodeOf = (id: string) => useMapsStore.getState().maps[0]?.nodes.find((n) => n.id === id)

describe('Make a task’s dates bar', () => {
  beforeEach(async () => {
    await resetDb()
  })
  afterEach(() => {
    cleanup()
  })

  it('switches a single day between Planned and Due with the app’s segmented switch, the focus back in Quick Add', async () => {
    await open('one')
    const group = screen.getByRole('radiogroup', { name: 'This date is' })
    expect(group.closest('[data-make-task-single-role]')).not.toBeNull()
    const [asPlanned, asDue] = [screen.getByRole('radio', { name: 'Planned' }), screen.getByRole('radio', { name: 'Due' })]
    expect([asPlanned.getAttribute('aria-checked'), asDue.getAttribute('aria-checked')]).toEqual(['true', 'false'])
    expect([planned().getAttribute('value'), due().getAttribute('value')]).not.toEqual(['', ''])
    expect((due() as HTMLInputElement).value).toBe('')

    fireEvent.click(asDue)
    expect([asPlanned.getAttribute('aria-checked'), asDue.getAttribute('aria-checked')]).toEqual(['false', 'true'])
    expect((planned() as HTMLInputElement).value).toBe('')
    expect((due() as HTMLInputElement).value).not.toBe('')
    expect(document.activeElement).toBe(field())
  })

  it('has no switch for an item with two dates', async () => {
    await open('two')
    expect(tray()).toBeTruthy()
    expect(screen.queryByRole('radiogroup')).toBeNull()
  })

  it('is reached with Shift+Tab from Quick Add’s field and left by Tab past either end, by Esc and by a date kept with Enter', async () => {
    await open('one')
    field().focus()

    // Shift+Tab: the bar's first control. Quick Add's own Tab (Details) is not reached: nothing is made.
    expect(press('Tab', { shiftKey: true })).toBe(false)
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Planned' }))
    expect(useMapDialogsStore.getState().makeTask).not.toBeNull()
    expect(await tasks()).toHaveLength(0)

    // The bar's stops in order: the switch, Planned and its buttons, Due and its button.
    const stops = tabbables(tray()).filter((el) => el.tabIndex >= 0)
    expect(stops.map((el) => el.getAttribute('aria-label') ?? el.textContent)).toEqual(['Planned', 'Due', 'Planned date', 'Pick planned date', 'Clear planned date', 'Due date', 'Pick due date'])

    // Shift+Tab before the first goes back to the field, and Tab past the last; between them Tab is the browser's.
    expect(press('Tab', { shiftKey: true })).toBe(false)
    expect(document.activeElement).toBe(field())
    stops.at(-1)?.focus()
    expect(press('Tab')).toBe(false)
    expect(document.activeElement).toBe(field())
    stops.at(2)?.focus()
    expect(press('Tab')).toBe(true)
    expect(press('Tab', { shiftKey: true })).toBe(true)
    expect(document.activeElement).toBe(stops.at(2))

    // Esc on a control of the bar: back to the field, the bar and Quick Add still open.
    screen.getByRole('radio', { name: 'Due' }).focus()
    press('Escape')
    expect(document.activeElement).toBe(field())
    expect(useMapDialogsStore.getState().makeTask).not.toBeNull()

    // A date typed and kept with Enter: the focus is the field's, so the next Enter makes the task with it.
    type(due(), '3/20/2027')
    press('Enter')
    expect(document.activeElement).toBe(field())
    press('Enter')
    await waitFor(async () => expect(await tasks()).toHaveLength(1))
    const [task] = await tasks()
    expect([task?.title, task?.doDate?.getDate(), task?.dueDate?.getMonth(), task?.dueDate?.getDate()]).toEqual(['Oil the hinges', 9, 2, 20])
  })

  it('leaves Shift+Tab to Quick Add where there is no bar', async () => {
    await db.maps.add({ id: 1, name: 'Yard', sortOrder: 0, view: 'canvas', nodes: [...NODES, { id: 'plain', parentId: 'p', order: 2, role: 'item', text: 'Sweep' }], links: [], createdAt: T0, modifiedAt: T0 })
    await useMapsStore.getState().load()
    useMapDialogsStore.getState().openMakeTask(1, 'plain')
    render(<MapMakeTask />)
    expect(screen.queryByRole('region', { name: 'Dates from map' })).toBeNull()
    field().focus()
    press('Tab', { shiftKey: true })
    // Quick Add's own Tab: Details, which makes the task.
    await waitFor(async () => expect(await tasks()).toHaveLength(1))
  })

  it('Esc in a date field puts the stored date back and gives the focus to Quick Add’s field', async () => {
    await open('two')
    const before = (planned() as HTMLInputElement).value
    type(planned(), 'zz')
    expect((planned() as HTMLInputElement).value).toBe('zz')
    press('Escape')
    expect((planned() as HTMLInputElement).value).toBe(before)
    expect(document.activeElement).toBe(field())
    expect(useMapDialogsStore.getState().makeTask).not.toBeNull()
  })

  it('marks a typed date that does not read as it is typed, and holds the task back until it reads', async () => {
    await open('two')
    type(planned(), 'not a day')
    // As typed, before the field is left: marked, its reason under the fields.
    expect(planned().getAttribute('aria-invalid')).toBe('true')
    const help = tray().querySelector('[aria-live]')
    expect(help?.textContent?.trim()).not.toBe('')
    expect(help?.getAttribute('aria-live')).toBe('polite')

    // Enter in the field leaves it for Quick Add; Enter there makes nothing and comes back to the field.
    press('Enter')
    expect(document.activeElement).toBe(field())
    press('Enter')
    await waitFor(() => expect(document.activeElement).toBe(planned()))
    expect(await tasks()).toHaveLength(0)
    expect(nodeOf('two')?.taskId).toBeUndefined()
    expect(useMapDialogsStore.getState().makeTask).not.toBeNull()

    // Details (Tab in the field) is held the same way.
    field().focus()
    press('Tab')
    expect(document.activeElement).toBe(planned())
    expect(await tasks()).toHaveLength(0)

    // Once it reads, Enter makes the task with it.
    type(planned(), '3/10/2027')
    press('Enter')
    expect(document.activeElement).toBe(field())
    press('Enter')
    await waitFor(async () => expect(await tasks()).toHaveLength(1))
    const [task] = await tasks()
    expect([task?.doDate?.getDate(), task?.dueDate?.getDate()]).toEqual([10, 12])
  })
})
