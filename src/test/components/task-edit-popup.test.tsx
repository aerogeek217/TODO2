import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react'
import { EditorView } from '@codemirror/view'
import { TaskEditPopup } from '../../components/task/TaskEditPopup'
import { TaskEditPopupHost } from '../../components/task/TaskEditPopupHost'
import { db } from '../../data/database'
import { todoRepository } from '../../data'
import { SAVE_DEBOUNCE_MS } from '../../stores/note-store'
import { useUndoStore } from '../../stores/undo-store'
import { useSettingsStore } from '../../stores/settings-store'
import { useTodoStore } from '../../stores/todo-store'
import { useUIStore } from '../../stores/ui-store'
import { useFilterStore } from '../../stores/filter-store'
import { useStatusStore } from '../../stores/status-store'
import { getByTooltip, makePerson, makeTodo, patchScreenFilter, resetDb } from '../helpers'
import type { Person, Tag, PersistedTodoItem } from '../../models'

// Suppress showPicker (not supported in jsdom)
beforeEach(() => {
  HTMLInputElement.prototype.showPicker = vi.fn()
})

const TITLE_PLACEHOLDER = 'New task… (@person #tag !status /command)'

const alice: Person & { id: number } = makePerson({ id: 1, name: 'Alice' })
const bob: Person & { id: number } = makePerson({ id: 2, name: 'Bob' })
const urgentTag: Tag & { id: number } = { id: 1, name: 'urgent', color: '#f00' }
const followupTag: Tag & { id: number } = { id: 2, name: 'followup', color: '#0a0' }

function resetStores() {
  useSettingsStore.setState({ themeMode: 'dark' })
  useTodoStore.setState(useTodoStore.getInitialState(), true)
  useUIStore.setState({ quickAddDraft: null })
  useFilterStore.getState().clearAll()
}

function typeTitle(text: string) {
  const titleInput = screen.getByPlaceholderText(TITLE_PLACEHOLDER)
  fireEvent.change(titleInput, { target: { value: text } })
}

function clickCreate() {
  fireEvent.click(screen.getByText('Create task'))
}

const priorityBtn = (name: 'Focus' | 'Urgent' | 'Important') =>
  document.querySelector<HTMLButtonElement>(`[data-fact="priority"] button[aria-label="${name}"]`)!
const statusMenu = () => document.querySelector<HTMLElement>('[role="menu"][aria-label="Status"]')
const statusOption = (label: string) => statusMenu()!.querySelector<HTMLElement>(`[role="menuitemradio"][data-menu-label="${label}"]`)!
const optionByText = (text: string) =>
  Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((el) => el.textContent?.includes(text))!

function openPeopleDropdown() {
  fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-label="Add person"]')!)
}

function openTagsDropdown() {
  fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-label="Add tag"]')!)
}

/** Opens the Due field's repeat popover (its ↻). */
function openRepeatPopover(): HTMLElement {
  fireEvent.click(document.querySelector<HTMLButtonElement>('[data-fact="due"] button[aria-label^="Repeat"]')!)
  return document.querySelector<HTMLElement>('[role="dialog"][aria-label="Repeat"]')!
}

/** Picks a due date in the Due field's calendar (the browser's picker on its hidden date input). */
function setDueDate(value: string) {
  const input = document.querySelector<HTMLInputElement>('[data-fact="due"] input[type="date"]')
  if (!input) throw new Error('no due date picker')
  fireEvent.change(input, { target: { value } })
}

function renderCreateMode(overrides: Record<string, unknown> = {}) {
  const onCreate = vi.fn().mockResolvedValue(42)
  const onClose = vi.fn()

  const props = {
    mode: 'create' as const,
    assignedPeople: [],
    allPeople: [alice, bob],
    assignedTags: [],
    allTags: [urgentTag, followupTag],
    onClose,
    onCreate,
    onAssignPerson: vi.fn(),
    onUnassignPerson: vi.fn(),
    onAssignTag: vi.fn(),
    onUnassignTag: vi.fn(),
    onCreatePerson: vi.fn().mockResolvedValue(99),
    onCreateTag: vi.fn().mockResolvedValue(77),
    ...overrides,
  }

  const result = render(<TaskEditPopup {...props} />)
  return { ...result, onCreate, onClose, props }
}

function renderEditMode(todo: PersistedTodoItem, overrides: Record<string, unknown> = {}) {
  const onUpdate = vi.fn()
  const onAssignPerson = vi.fn()
  const onUnassignPerson = vi.fn()
  const onAssignTag = vi.fn()
  const onUnassignTag = vi.fn()
  const onCreateTag = vi.fn().mockResolvedValue(77)

  const props = {
    mode: 'edit' as const,
    todo,
    assignedPeople: [alice],
    allPeople: [alice, bob],
    assignedTags: [],
    allTags: [urgentTag, followupTag],
    onClose: vi.fn(),
    onUpdate,
    onToggleComplete: vi.fn(),
    onToggleStar: vi.fn(),
    onDelete: vi.fn(),
    onAssignPerson,
    onUnassignPerson,
    onAssignTag,
    onUnassignTag,
    onCreateTag,
    ...overrides,
  }

  const result = render(<TaskEditPopup {...props} />)
  return { ...result, onUpdate, onAssignPerson, onUnassignPerson, onAssignTag, onUnassignTag, onCreateTag, props }
}

describe('TaskEditPopup', () => {
  beforeEach(() => {
    resetStores()
  })

  afterEach(() => {
    cleanup()
  })

  describe('create mode — pending assignments', () => {
    it('toggling a person includes them in onCreate assignments', async () => {
      const { onCreate } = renderCreateMode()

      openPeopleDropdown()
      fireEvent.click(optionByText('Alice'))

      // Person chip: avatar + name (opens the picker), and its own × button beside the name — not inside it.
      expect(screen.getByRole('button', { name: 'Alice' })).toBeInTheDocument()
      const remove = document.querySelector<HTMLButtonElement>('button[aria-label="Remove Alice"]')!
      expect(remove.parentElement?.closest('button')).toBeNull()

      typeTitle('Test task')
      clickCreate()

      await vi.waitFor(() => {
        expect(onCreate).toHaveBeenCalledOnce()
      })

      const [partial, assignments] = onCreate.mock.calls[0]!
      expect(partial.title).toBe('Test task')
      expect(assignments.personIds).toEqual([1])
    })

    it('toggling a person twice removes them from pending', async () => {
      const { onCreate } = renderCreateMode()

      // Toggle Alice on
      openPeopleDropdown()
      fireEvent.click(screen.getByRole('option', { name: 'Alice' }))
      expect(screen.getByRole('button', { name: 'Remove Alice' })).toBeInTheDocument()

      // Toggle Alice off (dropdown is still open, click Alice again in the list)
      fireEvent.click(screen.getByRole('option', { name: 'Alice' }))
      expect(screen.queryByRole('button', { name: 'Remove Alice' })).not.toBeInTheDocument()

      typeTitle('No person')
      clickCreate()

      await vi.waitFor(() => {
        expect(onCreate).toHaveBeenCalledOnce()
      })

      const [, assignments] = onCreate.mock.calls[0]!
      expect(assignments.personIds).toEqual([])
    })

    it('selecting multiple people includes all in onCreate', async () => {
      const { onCreate } = renderCreateMode()

      // Add Alice and Bob
      openPeopleDropdown()
      fireEvent.click(screen.getByRole('option', { name: 'Alice' }))
      fireEvent.click(screen.getByRole('option', { name: 'Bob' }))

      typeTitle('Multi assign')
      clickCreate()

      await vi.waitFor(() => {
        expect(onCreate).toHaveBeenCalledOnce()
      })

      const [, assignments] = onCreate.mock.calls[0]!
      expect(assignments.personIds).toContain(1)
      expect(assignments.personIds).toContain(2)
    })

    it('creating a new person adds them to pending assignments', async () => {
      const onCreatePerson = vi.fn().mockResolvedValue(50)
      const { onCreate } = renderCreateMode({ onCreatePerson })

      openPeopleDropdown()

      const searchInput = screen.getByPlaceholderText('Search or create people…')
      fireEvent.change(searchInput, { target: { value: 'Charlie' } })
      fireEvent.click(screen.getByRole('option', { name: 'Create "Charlie"' }))

      await vi.waitFor(() => {
        expect(onCreatePerson).toHaveBeenCalledWith('Charlie')
      })

      typeTitle('New person task')
      clickCreate()

      await vi.waitFor(() => {
        expect(onCreate).toHaveBeenCalledOnce()
      })

      const [, assignments] = onCreate.mock.calls[0]!
      expect(assignments.personIds).toContain(50)
    })

    it('the people picker: Esc closes it without closing the editor', () => {
      const { onClose } = renderCreateMode()
      openPeopleDropdown()
      const searchInput = screen.getByPlaceholderText('Search or create people…')
      expect(searchInput).toHaveFocus()
      fireEvent.keyDown(searchInput, { key: 'Escape' })
      expect(screen.queryByPlaceholderText('Search or create people…')).not.toBeInTheDocument()
      expect(onClose).not.toHaveBeenCalled()
    })

    it('an @name in the title that matches nobody offers to create it', () => {
      renderCreateMode()
      typeTitle('Call legal @Marco')
      const row = screen.getByRole('option', { name: 'Create @Marco' })
      expect(row).toBeInTheDocument()
      fireEvent.keyDown(screen.getByPlaceholderText(TITLE_PLACEHOLDER), { key: 'Enter' })
      expect(screen.getByPlaceholderText(TITLE_PLACEHOLDER)).toHaveValue('Call legal @Marco ')
    })

    it('does not call the no-op assignment callbacks in create mode', () => {
      const { props } = renderCreateMode()

      // Toggle a person on and off in the same dropdown session
      openPeopleDropdown()
      fireEvent.click(screen.getByRole('option', { name: 'Alice' }))
      fireEvent.click(screen.getByRole('option', { name: 'Alice' }))
      expect(props.onAssignPerson).not.toHaveBeenCalled()
      expect(props.onUnassignPerson).not.toHaveBeenCalled()
    })

    it('empty assignments are passed when no chips selected', async () => {
      const { onCreate } = renderCreateMode()

      typeTitle('Plain task')
      clickCreate()

      await vi.waitFor(() => {
        expect(onCreate).toHaveBeenCalledOnce()
      })

      const [, assignments] = onCreate.mock.calls[0]!
      expect(assignments.personIds).toEqual([])
    })
  })

  describe('edit mode — completing', () => {
    // The dialog is in a portal; the first checkbox in it is the header's.
    const headerCheckbox = () => document.querySelector('[role="dialog"] input[type="checkbox"]') as HTMLInputElement

    it('completing the task closes the editor', () => {
      const { props } = renderEditMode(makeTodo({ isCompleted: false }))
      fireEvent.click(headerCheckbox())
      expect(props.onToggleComplete).toHaveBeenCalledTimes(1)
      expect(props.onClose).toHaveBeenCalledTimes(1)
    })

    it('reopening a completed task leaves the editor open', () => {
      const { props } = renderEditMode(makeTodo({ isCompleted: true }))
      fireEvent.click(headerCheckbox())
      expect(props.onToggleComplete).toHaveBeenCalledTimes(1)
      expect(props.onClose).not.toHaveBeenCalled()
    })
  })

  describe('edit mode — header and Status menu (cr31 T8, T14, N6)', () => {
    it('the complete box is named by what it does', () => {
      renderEditMode(makeTodo({ isCompleted: false }))
      expect(screen.getByRole('checkbox', { name: 'Mark complete' })).toBeInTheDocument()
      cleanup()
      renderEditMode(makeTodo({ isCompleted: true }))
      expect(screen.getByRole('checkbox', { name: 'Mark incomplete' })).toBeInTheDocument()
    })

    it('Esc with the Status menu open closes the menu only, the focus back on its button', () => {
      useStatusStore.setState({ statuses: [{ id: 1, name: 'Doing', color: '#888', icon: 'circle', sortOrder: 0 }] as never })
      const { props } = renderEditMode(makeTodo({}))
      const button = screen.getByRole('button', { name: /^Status/ })
      fireEvent.click(button)
      // The options are a menu's radio items (cr34 U1; they were plain buttons under a button that said "menu").
      expect(screen.getByRole('menuitemradio', { name: 'No Status' })).toBeInTheDocument()
      fireEvent.keyDown(screen.getByRole('menuitemradio', { name: 'No Status' }), { key: 'Escape' })
      expect(screen.queryByRole('menuitemradio', { name: 'No Status' })).toBeNull()
      expect(props.onClose).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(button)
    })

    describe('the Status menu by keyboard (cr34 U1)', () => {
      const STATUSES = [
        { id: 1, name: 'Doing', color: '#888', icon: 'circle', sortOrder: 0 },
        { id: 2, name: 'Waiting', color: '#888', icon: 'circle', sortOrder: 1 },
      ]
      const option = (name: string) => statusOption(name)

      it('opens with the focus on the current status, in a menu named Status outside the dialog', () => {
        useStatusStore.setState({ statuses: STATUSES as never })
        renderEditMode(makeTodo({ statusId: 2 }))
        const button = document.querySelector<HTMLButtonElement>('button[aria-label="Status: Waiting"]')!
        fireEvent.click(button)
        expect(button).toHaveAttribute('aria-expanded', 'true')
        const menu = screen.getByRole('menu', { name: 'Status' })
        expect(document.querySelector('[role="dialog"][aria-label="Edit task"]')!.contains(menu)).toBe(false)
        expect([...menu.querySelectorAll('[role="menuitemradio"]')].map((o) => o.textContent)).toEqual(['No Status', 'Doing', 'Waiting'])
        expect(option('Waiting')).toHaveAttribute('aria-checked', 'true')
        expect(option('Doing')).toHaveAttribute('aria-checked', 'false')
        expect(document.activeElement).toBe(option('Waiting'))
      })

      it('with no status, the focus starts on No Status', () => {
        useStatusStore.setState({ statuses: STATUSES as never })
        renderEditMode(makeTodo({}))
        fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-label="Status: No status"]')!)
        expect(option('No Status')).toHaveAttribute('aria-checked', 'true')
        expect(document.activeElement).toBe(option('No Status'))
      })

      it('↓ on the button opens it; the arrows move, wrapping; Home and End jump', () => {
        useStatusStore.setState({ statuses: STATUSES as never })
        renderEditMode(makeTodo({ statusId: 1 }))
        const button = document.querySelector<HTMLButtonElement>('button[aria-label="Status: Doing"]')!
        button.focus()
        fireEvent.keyDown(button, { key: 'ArrowDown' })
        expect(document.activeElement).toBe(option('Doing'))
        fireEvent.keyDown(option('Doing'), { key: 'ArrowDown' })
        expect(document.activeElement).toBe(option('Waiting'))
        fireEvent.keyDown(option('Waiting'), { key: 'ArrowDown' })
        expect(document.activeElement).toBe(option('No Status'))
        fireEvent.keyDown(option('No Status'), { key: 'ArrowUp' })
        expect(document.activeElement).toBe(option('Waiting'))
        fireEvent.keyDown(option('Waiting'), { key: 'Home' })
        expect(document.activeElement).toBe(option('No Status'))
        fireEvent.keyDown(option('No Status'), { key: 'End' })
        expect(document.activeElement).toBe(option('Waiting'))
      })

      it('a pick writes the status, closes the menu and hands the focus back to the button', () => {
        useStatusStore.setState({ statuses: STATUSES as never })
        const { onUpdate, props } = renderEditMode(makeTodo({ statusId: 1 }))
        const button = document.querySelector<HTMLButtonElement>('button[aria-label="Status: Doing"]')!
        fireEvent.click(button)
        // Enter on a focused button is its click.
        fireEvent.click(option('Waiting'))
        expect(onUpdate).toHaveBeenCalledWith({ statusId: 2 })
        expect(statusMenu()).toBeNull()
        expect(button).toHaveAttribute('aria-expanded', 'false')
        expect(document.activeElement).toBe(button)
        expect(props.onClose).not.toHaveBeenCalled()

        fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-label^="Status"]')!)
        fireEvent.click(option('No Status'))
        expect(onUpdate).toHaveBeenLastCalledWith({ statusId: undefined })
      })

      it('Tab closes the menu, the focus back on the button to move on from', () => {
        useStatusStore.setState({ statuses: STATUSES as never })
        const { props } = renderEditMode(makeTodo({ statusId: 1 }))
        const button = document.querySelector<HTMLButtonElement>('button[aria-label="Status: Doing"]')!
        fireEvent.click(button)
        fireEvent.keyDown(option('Doing'), { key: 'Tab' })
        expect(statusMenu()).toBeNull()
        expect(document.activeElement).toBe(button)
        expect(props.onClose).not.toHaveBeenCalled()
      })
    })

    it('typing in the title doesn’t reconfigure the notes editor (a stable subtask target)', () => {
      renderEditMode(makeTodo({ notes: 'Some notes' }))
      const view = EditorView.findFromDOM(document.querySelector('.cm-editor') as HTMLElement)!
      const dispatch = vi.spyOn(view, 'dispatch')
      const title = document.querySelector('[role="dialog"] input:not([type="checkbox"])') as HTMLInputElement
      fireEvent.change(title, { target: { value: 'a' } })
      fireEvent.change(title, { target: { value: 'ab' } })
      expect(dispatch).not.toHaveBeenCalled()
    })
  })

  describe('edit mode — callbacks', () => {
    it('toggling a person calls onAssignPerson/onUnassignPerson', () => {
      const todo = makeTodo({ id: 10, title: 'Edit task' })
      const { onAssignPerson, onUnassignPerson } = renderEditMode(todo)

      openPeopleDropdown()

      // Alice is already assigned — toggling should unassign
      fireEvent.click(screen.getByRole('option', { name: 'Alice' }))
      expect(onUnassignPerson).toHaveBeenCalledWith(1)

      // Bob is not assigned — toggling should assign
      fireEvent.click(screen.getByRole('option', { name: 'Bob' }))
      expect(onAssignPerson).toHaveBeenCalledWith(2)
    })
  })

  describe('create mode — pending tag assignments', () => {
    it('toggling a tag includes it in onCreate assignments', async () => {
      const { onCreate } = renderCreateMode()

      openTagsDropdown()
      fireEvent.click(screen.getByText('urgent'))

      // Tag chip appears with # prefix (distinct from dropdown item)
      expect(screen.getByText('#urgent')).toBeInTheDocument()

      typeTitle('Tagged task')
      clickCreate()

      await vi.waitFor(() => {
        expect(onCreate).toHaveBeenCalledOnce()
      })

      const [partial, assignments] = onCreate.mock.calls[0]!
      expect(partial.title).toBe('Tagged task')
      expect(assignments.tagIds).toEqual([1])
    })

    it('toggling a tag twice removes it from pending', async () => {
      const { onCreate } = renderCreateMode()

      openTagsDropdown()
      fireEvent.click(screen.getByText('urgent'))
      expect(screen.getByText('#urgent')).toBeInTheDocument()

      fireEvent.click(screen.getByText('urgent'))
      expect(screen.queryByText('#urgent')).not.toBeInTheDocument()

      typeTitle('No tag')
      clickCreate()

      await vi.waitFor(() => {
        expect(onCreate).toHaveBeenCalledOnce()
      })

      const [, assignments] = onCreate.mock.calls[0]!
      expect(assignments.tagIds).toEqual([])
    })

    it('inline-creating a tag calls onCreateTag and adds it to pending', async () => {
      const onCreateTag = vi.fn().mockResolvedValue(50)
      const { onCreate } = renderCreateMode({ onCreateTag })

      openTagsDropdown()

      const searchInput = screen.getByPlaceholderText('Search tags...')
      fireEvent.change(searchInput, { target: { value: 'blocker' } })
      fireEvent.click(screen.getByRole('option', { name: 'Create "blocker"' }))

      await vi.waitFor(() => {
        expect(onCreateTag).toHaveBeenCalledWith('blocker')
      })

      typeTitle('Blocker task')
      clickCreate()

      await vi.waitFor(() => {
        expect(onCreate).toHaveBeenCalledOnce()
      })

      const [, assignments] = onCreate.mock.calls[0]!
      expect(assignments.tagIds).toContain(50)
    })

    it('does not call the no-op tag assignment callbacks in create mode', () => {
      const { props } = renderCreateMode()

      openTagsDropdown()
      fireEvent.click(screen.getByText('urgent'))
      expect(props.onAssignTag).not.toHaveBeenCalled()
      expect(props.onUnassignTag).not.toHaveBeenCalled()
    })

    it('empty tag assignments are passed when no chips selected', async () => {
      const { onCreate } = renderCreateMode()

      typeTitle('Plain task')
      clickCreate()

      await vi.waitFor(() => {
        expect(onCreate).toHaveBeenCalledOnce()
      })

      const [, assignments] = onCreate.mock.calls[0]!
      expect(assignments.tagIds).toEqual([])
    })
  })

  describe('edit mode — tag callbacks', () => {
    it('toggling an unassigned tag calls onAssignTag', () => {
      const todo = makeTodo({ id: 10, title: 'Edit task' })
      const { onAssignTag } = renderEditMode(todo)

      openTagsDropdown()
      fireEvent.click(screen.getByText('urgent'))

      expect(onAssignTag).toHaveBeenCalledWith(1)
    })

    it('toggling an assigned tag calls onUnassignTag', () => {
      const todo = makeTodo({ id: 10, title: 'Edit task' })
      const { onUnassignTag } = renderEditMode(todo, { assignedTags: [urgentTag] })

      openTagsDropdown()
      fireEvent.click(screen.getByText('urgent'))

      expect(onUnassignTag).toHaveBeenCalledWith(1)
    })

    it('removing a chip via × fires onUnassignTag', () => {
      const todo = makeTodo({ id: 10, title: 'Edit task' })
      const { onUnassignTag } = renderEditMode(todo, { assignedTags: [urgentTag] })

      const removeBtn = screen.getByRole('button', { name: 'Remove #urgent' })
      // A button of its own (reachable by Tab), not a span inside the chip's button.
      expect(removeBtn.parentElement?.closest('button')).toBeNull()
      removeBtn.focus()
      expect(removeBtn).toHaveFocus()
      fireEvent.click(removeBtn)

      expect(onUnassignTag).toHaveBeenCalledWith(1)
      // The name still opens the tag picker.
      fireEvent.click(screen.getByRole('button', { name: '#urgent' }))
      expect(screen.getByPlaceholderText('Search tags...')).toBeInTheDocument()
    })

    it('inline-creating a tag calls onCreateTag then onAssignTag', async () => {
      const onCreateTag = vi.fn().mockResolvedValue(99)
      const todo = makeTodo({ id: 10, title: 'Edit task' })
      const { onAssignTag } = renderEditMode(todo, { onCreateTag })

      openTagsDropdown()

      const searchInput = screen.getByPlaceholderText('Search tags...')
      fireEvent.change(searchInput, { target: { value: 'newtag' } })
      fireEvent.click(screen.getByRole('option', { name: 'Create "newtag"' }))

      await vi.waitFor(() => {
        expect(onCreateTag).toHaveBeenCalledWith('newtag')
      })
      await vi.waitFor(() => {
        expect(onAssignTag).toHaveBeenCalledWith(99)
      })
    })
  })

  describe('Focus toggle', () => {
    beforeEach(async () => {
      await resetDb()
      resetStores()
    })

    it('edit mode: clicking Focus puts the task in focus, and again takes it out', async () => {
      const todo = makeTodo({ id: 42, title: 'Focus target' })
      useTodoStore.setState({ todos: [todo] })
      const { rerender, props } = renderEditMode(todo)

      const toggle = priorityBtn('Focus')
      expect(toggle).toHaveAttribute('aria-pressed', 'false')
      expect(screen.queryByText('Add to Taskboard')).not.toBeInTheDocument()

      await act(async () => { fireEvent.click(toggle) })
      await waitFor(() => expect(useTodoStore.getState().todos[0]!.focus).toBe(true))

      rerender(<TaskEditPopup {...props} todo={useTodoStore.getState().todos[0]!} />)
      expect(priorityBtn('Focus')).toHaveAttribute('aria-pressed', 'true')

      await act(async () => { fireEvent.click(priorityBtn('Focus')) })
      await waitFor(() => expect(useTodoStore.getState().todos[0]!.focus).toBeUndefined())
    })

    it('create mode: the Focus toggle is passed to onCreate', async () => {
      const { onCreate } = renderCreateMode()
      typeTitle('New focused task')
      fireEvent.click(priorityBtn('Focus'))
      await act(async () => { fireEvent.click(screen.getByText('Create task')) })
      expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ title: 'New focused task', focus: true }), expect.anything())
    })

    it('create mode: a Markers screen filter starts those toggles on', () => {
      patchScreenFilter({ markers: [{ values: ['focus'] }, { values: ['important'] }] })
      renderCreateMode()
      expect(priorityBtn('Focus')).toHaveAttribute('aria-pressed', 'true')
      expect(priorityBtn('Important')).toHaveAttribute('aria-pressed', 'true')
      expect(priorityBtn('Urgent')).toHaveAttribute('aria-pressed', 'false')
    })

    it('create mode: a paused screen filter seeds nothing', () => {
      patchScreenFilter({ markers: [{ values: ['focus'] }] })
      useFilterStore.setState({ paused: true })
      renderCreateMode()
      expect(priorityBtn('Focus')).toHaveAttribute('aria-pressed', 'false')
      useFilterStore.setState({ paused: false })
    })
  })

  describe('Urgent and Important toggles', () => {
    // Sat 10 Oct 2026; the default range: due within 3 days is urgent.
    const today = new Date(2026, 9, 10, 9)
    const day = (offset: number) => new Date(2026, 9, 10 + offset)

    beforeEach(async () => {
      vi.useFakeTimers({ now: today, toFake: ['Date'] })
      await resetDb()
      resetStores()
      useSettingsStore.setState({ urgentDueWithinDays: 3 })
      useUIStore.setState({ bulkConfirmation: null })
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('the marker toggles read Focus › Urgent › Important: each its mark alone, named, with its tooltip', async () => {
      const todo = makeTodo({ id: 41, title: 'Order' })
      useTodoStore.setState({ todos: [todo] })
      renderEditMode(todo)
      const cell = document.querySelector('[data-fact="priority"]') as HTMLElement
      const toggles = Array.from(cell.querySelectorAll('button'))
      expect(toggles.map((b) => b.getAttribute('aria-label'))).toEqual(['Focus', 'Urgent', 'Important'])
      // The mark alone: no text, one svg each; Important's star outlined while off.
      for (const b of toggles) {
        expect(b.textContent).toBe('')
        expect(b.querySelectorAll('svg')).toHaveLength(1)
      }
      expect(toggles[2]!.querySelector('path')).toHaveAttribute('fill', 'none')
      for (const [name, tip] of [['Focus', 'Add to Focus'], ['Urgent', 'Mark urgent'], ['Important', 'Mark important']] as const) {
        const b = priorityBtn(name)
        fireEvent.pointerEnter(b)
        await waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(tip), { timeout: 1500 })
        fireEvent.pointerLeave(b)
      }
    })

    it('pressed, each toggle says so and its tooltip offers to undo it; Important’s star fills', async () => {
      const todo = makeTodo({ id: 43, title: 'All three', focus: true, urgent: true, important: true })
      useTodoStore.setState({ todos: [todo] })
      renderEditMode(todo)
      for (const [name, tip] of [['Focus', 'Remove from Focus'], ['Urgent', 'Remove urgent'], ['Important', 'Remove important']] as const) {
        const b = priorityBtn(name)
        expect(b).toHaveAttribute('aria-pressed', 'true')
        fireEvent.pointerEnter(b)
        await waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(tip), { timeout: 1500 })
        fireEvent.pointerLeave(b)
      }
      expect(priorityBtn('Important').querySelector('path')).toHaveAttribute('fill', 'currentColor')
    })

    it('edit mode: Urgent and Important flag the task and clear it again', async () => {
      const todo = makeTodo({ id: 42, title: 'Flag me' })
      useTodoStore.setState({ todos: [todo] })
      const { rerender, props } = renderEditMode(todo)
      const urgent = () => priorityBtn('Urgent')
      const important = () => priorityBtn('Important')
      expect(urgent()).toHaveAttribute('aria-pressed', 'false')
      expect(important()).toHaveAttribute('aria-pressed', 'false')

      await act(async () => { fireEvent.click(urgent()) })
      await act(async () => { fireEvent.click(important()) })
      await waitFor(() => expect(useTodoStore.getState().todos[0]).toMatchObject({ urgent: true, important: true }))
      rerender(<TaskEditPopup {...props} todo={useTodoStore.getState().todos[0]!} />)
      expect(urgent()).toHaveAttribute('aria-pressed', 'true')
      expect(urgent()).toHaveAttribute('data-urgent', 'flag')
      expect(important()).toHaveAttribute('aria-pressed', 'true')

      // Flagged, no due date: the flag just clears (no prompt).
      await act(async () => { fireEvent.click(urgent()) })
      await waitFor(() => expect(useTodoStore.getState().todos[0]!.urgent).toBeUndefined())
      expect(useUIStore.getState().bulkConfirmation).toBeNull()
    })

    it('edit mode: a task urgent only by its due date is unpressed, its mark tinted; a click flags it, another unflags it, no prompt', async () => {
      const todo = makeTodo({ id: 7, title: 'Pick up prescriptions', dueDate: day(3) })
      useTodoStore.setState({ todos: [todo] })
      const { rerender, props } = renderEditMode(todo)
      const urgent = () => priorityBtn('Urgent')
      expect(urgent()).toHaveAttribute('aria-pressed', 'false')
      // `data-urgent="date"` tints the mark in the urgent colour (TaskDetails.module.css); the mark is the same.
      expect(urgent()).toHaveAttribute('data-urgent', 'date')
      expect(urgent().querySelectorAll('svg')).toHaveLength(1)
      fireEvent.pointerEnter(urgent())
      await waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent)
        .toBe('Mark urgentUrgent by due date — due Tue 13. Click to flag it urgent too.'), { timeout: 1500 })
      fireEvent.pointerLeave(urgent())

      await act(async () => { fireEvent.click(urgent()) })
      await waitFor(() => expect(useTodoStore.getState().todos[0]!.urgent).toBe(true))
      expect(useUIStore.getState().bulkConfirmation).toBeNull()
      rerender(<TaskEditPopup {...props} todo={useTodoStore.getState().todos[0]!} />)
      expect(urgent()).toHaveAttribute('aria-pressed', 'true')
      expect(urgent()).toHaveAttribute('data-urgent', 'flag')
      fireEvent.pointerEnter(urgent())
      await waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent)
        .toBe('Remove urgentIts due date keeps it urgent even unflagged — due Tue 13.'))
      fireEvent.pointerLeave(urgent())

      // Unflag: the flag clears, the due date stays, nothing asked.
      await act(async () => { fireEvent.click(urgent()) })
      await waitFor(() => expect(useTodoStore.getState().todos[0]!.urgent).toBeUndefined())
      expect(useTodoStore.getState().todos[0]!.dueDate).toEqual(day(3))
      expect(useUIStore.getState().bulkConfirmation).toBeNull()
    })

    it('create mode: a draft due date tints Urgent, not pressed; the toggle flips the draft flag', async () => {
      const { onCreate } = renderCreateMode()
      typeTitle('Call plumber')
      setDueDate('2026-10-11')
      const urgent = () => priorityBtn('Urgent')
      expect(urgent()).toHaveAttribute('data-urgent', 'date')
      expect(urgent()).toHaveAttribute('aria-pressed', 'false')

      fireEvent.click(urgent())
      expect(useUIStore.getState().bulkConfirmation).toBeNull()
      expect(urgent()).toHaveAttribute('aria-pressed', 'true')
      fireEvent.click(urgent())
      expect(urgent()).toHaveAttribute('aria-pressed', 'false')
      fireEvent.click(urgent())
      fireEvent.click(priorityBtn('Important'))
      await act(async () => { clickCreate() })
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Call plumber', urgent: true, important: true, dueDate: new Date(2026, 9, 11) }),
        expect.anything(),
      )
    })
  })

  describe('edit mode — due date', () => {
    it('labels the date row "Due" and has no scheduled row', () => {
      renderEditMode(makeTodo({ id: 5, title: 'Dated', dueDate: new Date(2026, 3, 20) }))
      expect(screen.getByText('Due')).toBeInTheDocument()
      expect(screen.queryByText('Deadline')).toBeNull()
      expect(screen.queryByText('Scheduled')).toBeNull()
    })

    it('offers repeat only with a due date; clearing the due date drops the rule', () => {
      const todo = makeTodo({
        id: 6, title: 'Water plants', dueDate: new Date(2026, 3, 20), recurrenceRule: { every: { count: 1, unit: 'w' as const } },
      })
      const { onUpdate } = renderEditMode(todo)
      // No standing repeat field in the band: it is in the ↻'s popover.
      expect(document.querySelector('[data-fact="due"] [data-repeat-field]')).toBeNull()
      openRepeatPopover()
      expect(screen.getByRole('textbox', { name: 'Repeat every' })).toHaveValue('1w')
      fireEvent.keyDown(screen.getByRole('textbox', { name: 'Repeat every' }), { key: 'Escape' })

      fireEvent.click(getByTooltip(document.body, 'Clear due date'))
      const updated = onUpdate.mock.calls.at(-1)![0] as PersistedTodoItem
      expect(updated.dueDate).toBeUndefined()
      expect(updated.recurrenceRule).toBeUndefined()
    })

    describe('the Due field', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(new Date(2026, 10, 19, 10)) // Thu 19 Nov 2026
        useSettingsStore.setState({ rowDates: 'numeric' })
      })
      afterEach(() => { vi.useRealTimers() })
      const cell = () => document.querySelector('[data-fact="due"]') as HTMLElement
      const under = () => cell().querySelector('[data-date-under]') as HTMLElement
      const field = () => within(cell()).getByRole('textbox', { name: 'Due date' })
      const words = () => cell().querySelector('[data-fact-date-field] > span[aria-hidden="true"]') as HTMLElement

      it('a field like the follow-ups’: the date’s words at rest, ×, ↻ named by its rule, the calendar; how far it is under it', () => {
        renderEditMode(makeTodo({ id: 21, title: 'Sync', dueDate: new Date(2026, 10, 21), recurrenceRule: { every: { count: 2, unit: 'w' } } }))
        expect(cell().querySelector('[data-fact-date-field]')).toHaveAttribute('data-tooltip', 'Saturday, November 21, 2026')
        expect(words()).toHaveTextContent(/^11\/21$/)
        expect(field()).toHaveValue('Sat 21 Nov')
        expect(within(cell()).getByRole('button', { name: 'Clear due date' })).toBeInTheDocument()
        const repeat = within(cell()).getByRole('button', { name: 'Repeat: Every 2 weeks' })
        expect(repeat).toHaveAttribute('data-tooltip', 'Every 2 weeks')
        expect(repeat).toHaveAttribute('data-on')
        expect(repeat).toHaveAttribute('aria-haspopup', 'dialog')
        expect(within(cell()).getByRole('button', { name: 'Pick due date' })).toBeInTheDocument()
        expect(under()).toHaveTextContent('in 2 days')
        expect(under()).toHaveAttribute('data-tooltip', 'in 2 days')
      })

      it('a late date: its words in the late tone, how late under it; no repeat, the ↻ unlit', () => {
        renderEditMode(makeTodo({ id: 22, title: 'Late', dueDate: new Date(2026, 10, 16) }))
        expect(under()).toHaveTextContent('3 days late')
        expect(words().querySelector('[data-tone="due-past"]')).toHaveTextContent('11/16')
        const repeat = within(cell()).getByRole('button', { name: 'Repeat' })
        expect(repeat).not.toHaveAttribute('data-on')
        expect(repeat).not.toHaveAttribute('data-due-repeat')
      })

      it('without a date: `None`, no × and no ↻; the second line kept empty', () => {
        renderEditMode(makeTodo({ id: 23, title: 'Undated' }))
        expect(words()).toHaveTextContent(/^None$/)
        expect(field()).toHaveValue('')
        expect(under()).toBeEmptyDOMElement()
        expect(within(cell()).queryByRole('button', { name: 'Clear due date' })).toBeNull()
        expect(within(cell()).queryByRole('button', { name: /^Repeat/ })).toBeNull()
      })

      it('typed text says what it means under the field and is written when the field is left; ⏎ leaves it', () => {
        const { onUpdate } = renderEditMode(makeTodo({ id: 24, title: 'Sync', dueDate: new Date(2026, 10, 23) }))
        fireEvent.focus(field())
        fireEvent.change(field(), { target: { value: 'fri' } })
        expect(under()).toHaveTextContent('→ Fri 20 Nov · tomorrow')
        expect(onUpdate).not.toHaveBeenCalled()
        fireEvent.blur(field())
        expect(onUpdate).toHaveBeenCalledTimes(1)
        expect(onUpdate).toHaveBeenLastCalledWith({ dueDate: new Date(2026, 10, 20) })
        fireEvent.focus(field())
        fireEvent.change(field(), { target: { value: '2w' } })
        fireEvent.keyDown(field(), { key: 'Enter' })
        fireEvent.blur(field())
        expect(onUpdate).toHaveBeenCalledTimes(2)
        expect(onUpdate).toHaveBeenLastCalledWith({ dueDate: new Date(2026, 11, 3) })
      })

      it('a text that doesn’t read says so and is never written; Esc puts the stored date back', () => {
        const { onUpdate } = renderEditMode(makeTodo({ id: 25, title: 'Sync', dueDate: new Date(2026, 10, 23) }))
        fireEvent.focus(field())
        fireEvent.change(field(), { target: { value: 'soonish' } })
        expect(field()).toHaveAttribute('aria-invalid', 'true')
        expect(under()).toHaveTextContent('Try 2w, 10d, 1m, fri, 24 Oct or 10/24')
        fireEvent.blur(field())
        expect(onUpdate).not.toHaveBeenCalled()
        fireEvent.focus(field())
        fireEvent.keyDown(field(), { key: 'Escape' })
        expect(field()).toHaveValue('Mon 23 Nov')
        expect(onUpdate).not.toHaveBeenCalled()
        // The editor stays open: the field held the Esc.
        expect(screen.getByRole('dialog', { name: 'Edit task' })).toBeInTheDocument()
      })

      it('the calendar opens the browser’s picker in one click; a pick writes the date', () => {
        const { onUpdate } = renderEditMode(makeTodo({ id: 26, title: 'Sync', dueDate: new Date(2026, 10, 23) }))
        fireEvent.click(within(cell()).getByRole('button', { name: 'Pick due date' }))
        expect(HTMLInputElement.prototype.showPicker).toHaveBeenCalledTimes(1)
        const picker = cell().querySelector<HTMLInputElement>('input[type="date"]')!
        expect(picker).toHaveValue('2026-11-23')
        fireEvent.change(picker, { target: { value: '2026-12-01' } })
        expect(onUpdate).toHaveBeenLastCalledWith({ dueDate: new Date(2026, 11, 1) })
        expect(field()).toHaveValue('Tue 1 Dec')
      })

      it('× clears the date and its repeat', () => {
        const { onUpdate } = renderEditMode(makeTodo({ id: 27, title: 'Sync', dueDate: new Date(2026, 10, 23), recurrenceRule: { every: { count: 1, unit: 'w' } } }))
        fireEvent.click(within(cell()).getByRole('button', { name: 'Clear due date' }))
        expect(onUpdate).toHaveBeenCalledTimes(1)
        expect(onUpdate.mock.calls[0]![0]).toMatchObject({ dueDate: undefined, recurrenceRule: undefined })
        expect(field()).toHaveValue('')
      })
    })

    describe('the repeat popover', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(new Date(2026, 10, 19, 10)) // Thu 19 Nov 2026
      })
      afterEach(() => { vi.useRealTimers() })
      const repeatField = () => document.querySelector<HTMLInputElement>('input[aria-label="Repeat every"]')!
      const readBack = () => document.querySelector('[data-repeat-readback]')
      const popoverOpen = () => document.querySelector('[data-repeat-popover]') != null

      it('opens from the ↻ with the focus in Repeat every; Esc closes it, the focus back on the ↻', () => {
        renderEditMode(makeTodo({ id: 30, title: 'Sync', dueDate: new Date(2026, 10, 23) }))
        const trigger = document.querySelector<HTMLButtonElement>('[data-fact="due"] button[aria-label="Repeat"]')!
        fireEvent.click(trigger)
        expect(trigger).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByRole('dialog', { name: 'Repeat' })).toBeInTheDocument()
        expect(document.activeElement).toBe(repeatField())
        fireEvent.keyDown(repeatField(), { key: 'Escape' })
        expect(popoverOpen()).toBe(false)
        expect(document.activeElement).toBe(trigger)
      })

      it('what was typed is kept however it closes: a press outside writes the repeat', () => {
        const { onUpdate } = renderEditMode(makeTodo({ id: 32, title: 'Sync', dueDate: new Date(2026, 10, 23) }))
        openRepeatPopover()
        fireEvent.change(repeatField(), { target: { value: '3d' } })
        fireEvent.mouseDown(document.body)
        expect(popoverOpen()).toBe(false)
        expect(onUpdate).toHaveBeenCalledTimes(1)
        expect(onUpdate).toHaveBeenLastCalledWith({ recurrenceRule: { every: { count: 3, unit: 'd' } } })
      })

      it('Stop repeating, while it repeats: removes the repeat, closes, and writes nothing typed after', () => {
        const { onUpdate } = renderEditMode(makeTodo({ id: 34, title: 'Sync', dueDate: new Date(2026, 10, 23), recurrenceRule: { every: { count: 1, unit: 'w' } } }))
        openRepeatPopover()
        fireEvent.change(repeatField(), { target: { value: '2w' } })
        fireEvent.click(within(screen.getByRole('dialog', { name: 'Repeat' })).getByRole('button', { name: 'Stop repeating' }))
        expect(popoverOpen()).toBe(false)
        expect(onUpdate).toHaveBeenCalledTimes(1)
        expect(onUpdate).toHaveBeenLastCalledWith({ recurrenceRule: undefined })
        cleanup()
        renderEditMode(makeTodo({ id: 35, title: 'Once', dueDate: new Date(2026, 10, 23) }))
        openRepeatPopover()
        expect(screen.queryByRole('button', { name: 'Stop repeating' })).toBeNull()
      })

      it('reads back the repeat and its next date; empty, No repeat', () => {
        renderEditMode(makeTodo({ id: 7, title: 'Sync', dueDate: new Date(2026, 10, 23), recurrenceRule: { every: { count: 2, unit: 'w' } } }))
        openRepeatPopover()
        expect(repeatField()).toHaveValue('2w')
        expect(readBack()).toHaveTextContent('Every 2 weeks · next Mon, Dec 7')
        cleanup()
        renderEditMode(makeTodo({ id: 8, title: 'Once', dueDate: new Date(2026, 10, 23) }))
        openRepeatPopover()
        expect(repeatField()).toHaveValue('')
        expect(readBack()).toHaveTextContent('No repeat')
      })

      it('⏎ writes a typed interval as one update, its day of the month kept for months, and closes the popover', () => {
        const { onUpdate } = renderEditMode(makeTodo({ id: 9, title: 'Rent', dueDate: new Date(2026, 0, 31) }))
        openRepeatPopover()
        fireEvent.change(repeatField(), { target: { value: '1m' } })
        expect(readBack()).toHaveTextContent('Every month · next')
        fireEvent.keyDown(repeatField(), { key: 'Enter' })
        expect(onUpdate).toHaveBeenCalledTimes(1)
        expect(onUpdate).toHaveBeenLastCalledWith({ recurrenceRule: { every: { count: 1, unit: 'm' }, originalDayOfMonth: 31 } })
        expect(popoverOpen()).toBe(false)
      })

      it('a blur writes it; emptied, the repeat goes; unchanged, nothing is written', () => {
        const { onUpdate } = renderEditMode(makeTodo({ id: 10, title: 'Sync', dueDate: new Date(2026, 10, 23), recurrenceRule: { every: { count: 1, unit: 'w' } } }))
        openRepeatPopover()
        fireEvent.focus(repeatField())
        fireEvent.blur(repeatField())
        expect(onUpdate).not.toHaveBeenCalled()
        fireEvent.change(repeatField(), { target: { value: '' } })
        fireEvent.blur(repeatField())
        expect(onUpdate).toHaveBeenLastCalledWith({ recurrenceRule: undefined })
      })

      it('a text that doesn’t read says how to write one and is never written; Esc puts the stored text back, a second Esc closes', () => {
        const { onUpdate } = renderEditMode(makeTodo({ id: 11, title: 'Sync', dueDate: new Date(2026, 10, 23), recurrenceRule: { every: { count: 1, unit: 'w' } } }))
        openRepeatPopover()
        fireEvent.change(repeatField(), { target: { value: '2x' } })
        expect(screen.getByRole('alert')).toHaveTextContent('Use a number and d, w, m or y: 3d, 2w, 1m, 1y')
        expect(repeatField()).toHaveAttribute('aria-invalid', 'true')
        fireEvent.keyDown(repeatField(), { key: 'Enter' })
        fireEvent.blur(repeatField())
        expect(onUpdate).not.toHaveBeenCalled()
        expect(repeatField()).toHaveValue('2x')
        expect(popoverOpen()).toBe(true)
        fireEvent.keyDown(repeatField(), { key: 'Escape' })
        expect(repeatField()).toHaveValue('1w')
        expect(screen.queryByRole('alert')).toBeNull()
        expect(popoverOpen()).toBe(true)
        fireEvent.keyDown(repeatField(), { key: 'Escape' })
        expect(popoverOpen()).toBe(false)
        expect(onUpdate).not.toHaveBeenCalled()
      })
    })
  })

  describe('slash commands', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 9, 10, 15, 30)) // Sat 10 Oct 2026
      useStatusStore.setState({ statuses: [{ id: 5, name: 'Waiting', color: '#fa0', sortOrder: 0 }] })
    })
    afterEach(() => {
      vi.useRealTimers()
      useStatusStore.setState(useStatusStore.getInitialState(), true)
    })

    it('a Quick Add handoff fills the fields and drops the commands and the people and tags that exist from the title', async () => {
      useUIStore.setState({
        quickAddDraft: { rawTitle: 'Call legal @Alice #urgent /urgent /important /focus /due fri /repeat weekly /followup 2w !waiting' },
      })
      const { onCreate } = renderCreateMode()
      expect(screen.getByPlaceholderText(TITLE_PLACEHOLDER)).toHaveValue('Call legal')
      expect(screen.getByRole('button', { name: /Urgent/ })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('button', { name: /Important/ })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('button', { name: /Focus/ })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByText(/Waiting/)).toBeInTheDocument()
      clickCreate()
      await waitFor(() => expect(onCreate).toHaveBeenCalled())
      const [partial, assignments] = onCreate.mock.calls[0]!
      expect(partial).toMatchObject({
        title: 'Call legal',
        urgent: true,
        important: true,
        focus: true,
        statusId: 5,
        dueDate: new Date(2026, 9, 16),
        nextFollowupAt: new Date(2026, 9, 24),
      })
      expect(partial.recurrenceRule?.every).toEqual({ count: 1, unit: 'w' })
      expect(assignments.personIds).toEqual([1])
      expect(assignments.tagIds).toEqual([1])
    })

    it('a create from Quick Add has no Do day', async () => {
      useUIStore.setState({ quickAddDraft: { rawTitle: 'Plain' } })
      const { onCreate } = renderCreateMode()
      clickCreate()
      await waitFor(() => expect(onCreate).toHaveBeenCalled())
      expect('doDate' in onCreate.mock.calls[0]![0]).toBe(false)
    })

    it('a handoff with /followup none starts with no next follow-up', async () => {
      useUIStore.setState({ quickAddDraft: { rawTitle: 'Vendor /followup none' } })
      const { onCreate } = renderCreateMode()
      clickCreate()
      await waitFor(() => expect(onCreate).toHaveBeenCalled())
      const partial = onCreate.mock.calls[0]![0]
      expect('nextFollowupAt' in partial).toBe(true)
      expect(partial.nextFollowupAt).toBeUndefined()
    })

    it('/ opens the command menu in the create-mode title', () => {
      renderCreateMode()
      typeTitle('Call /')
      expect(screen.getByRole('listbox', { name: 'Commands' })).toBeInTheDocument()
      fireEvent.keyDown(screen.getByPlaceholderText(TITLE_PLACEHOLDER), { key: 'Enter' })
      expect(screen.getByPlaceholderText(TITLE_PLACEHOLDER)).toHaveValue('Call /focus ')
    })

    it('/ is plain text in an existing task’s title', () => {
      renderEditMode(makeTodo({ id: 7, title: 'Existing' }) as PersistedTodoItem)
      fireEvent.change(screen.getByDisplayValue('Existing'), { target: { value: 'Existing /' } })
      expect(screen.queryByRole('listbox', { name: 'Commands' })).not.toBeInTheDocument()
    })

    it('! lists the statuses in the create-mode title; a pick writes the token', () => {
      // The title is parsed on create (`draftFromEditor`, covered in create-task.test).
      renderCreateMode()
      typeTitle('Call !wa')
      expect(screen.getByRole('listbox', { name: 'Statuses' })).toBeInTheDocument()
      fireEvent.keyDown(screen.getByPlaceholderText(TITLE_PLACEHOLDER), { key: 'Enter' })
      expect(screen.getByPlaceholderText(TITLE_PLACEHOLDER)).toHaveValue('Call !Waiting ')
    })

    it('! is plain text in an existing task’s title', () => {
      renderEditMode(makeTodo({ id: 7, title: 'Existing' }) as PersistedTodoItem)
      fireEvent.change(screen.getByDisplayValue('Existing'), { target: { value: 'Existing !' } })
      expect(screen.queryByRole('listbox', { name: 'Statuses' })).not.toBeInTheDocument()
    })

    it('a handoff from a list’s Add task starts on the list’s status, over Settings’ default (as Quick Add showed it)', async () => {
      useStatusStore.setState({ statuses: [{ id: 5, name: 'Waiting', color: '#fa0', sortOrder: 0 }, { id: 6, name: 'Doing', color: '#0af', sortOrder: 1 }] })
      useSettingsStore.setState({ defaultStatusId: 6 })
      useUIStore.setState({ quickAddDraft: { rawTitle: 'Call', defaults: { personIds: [], tagIds: [], statusId: 5 } } })
      const { onCreate } = renderCreateMode()
      clickCreate()
      await waitFor(() => expect(onCreate).toHaveBeenCalled())
      expect(onCreate.mock.calls[0]![0]).toMatchObject({ statusId: 5 })
      useSettingsStore.setState({ defaultStatusId: null })
    })
  })
})

describe('TaskEditPopup — a create that fails', () => {
  beforeEach(resetStores)
  afterEach(cleanup)

  it('stays open with every field as typed; Create task again creates and closes', async () => {
    const onCreate = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(43)
    const { onClose } = renderCreateMode({ onCreate })
    typeTitle('Write report')
    const update = screen.getByRole('textbox', { name: 'New status update' })
    fireEvent.change(update, { target: { value: 'Outline done' } })
    fireEvent.keyDown(update, { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: /Urgent/ }))

    clickCreate()
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByPlaceholderText(TITLE_PLACEHOLDER)).toHaveValue('Write report')
    expect(screen.getByRole('region', { name: /Status updates/ })).toHaveTextContent('Outline done')
    expect(screen.getByRole('button', { name: /Urgent/ })).toHaveAttribute('aria-pressed', 'true')

    clickCreate()
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(onCreate).toHaveBeenCalledTimes(2)
    expect(onCreate.mock.calls[1]![0]).toEqual(onCreate.mock.calls[0]![0])
  })
})

describe('TaskEditPopup — notes are written as one edit session at a time', () => {
  // Only the debounce timer is faked: the database runs on its own scheduler.
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await resetDb()
    resetStores()
    useUndoStore.getState().clear()
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  async function openStored(notes?: string) {
    const todo = makeTodo({ id: 100, title: 'Task', notes })
    await db.todos.add(todo)
    useTodoStore.setState({ todos: [todo] })
    act(() => useUIStore.getState().openEditPopup(100))
    render(<TaskEditPopupHost />)
    await act(async () => { await Promise.resolve() })
  }

  // CodeMirror's contenteditable doesn't take React's input events: type
  // through the editor's own view, one change per keystroke. (An empty
  // task's Notes box is there from the start — board BL.)
  const view = () => {
    const v = EditorView.findFromDOM(document.querySelector('.cm-editor') as HTMLElement)
    if (!v) throw new Error('no editor')
    return v
  }
  const type = (text: string) => {
    for (const ch of text) act(() => view().dispatch({ changes: { from: view().state.doc.length, insert: ch } }))
  }
  const storedNotes = () => useTodoStore.getState().todos[0]?.notes ?? ''
  const undoEntries = () => useUndoStore.getState().undoStack.length
  const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS) })

  it('keystrokes write nothing until typing stops; then one write and one undo entry', async () => {
    await openStored('')
    const writes = vi.spyOn(todoRepository, 'update')
    type('Call Sam')
    expect(writes).not.toHaveBeenCalled()
    await settle()
    expect(writes).toHaveBeenCalledTimes(1)
    expect(writes).toHaveBeenCalledWith(100, { notes: 'Call Sam' }, expect.any(Date))
    await vi.waitFor(() => expect(undoEntries()).toBe(1))
  })

  it('closing before typing stops writes what was typed', async () => {
    await openStored('a')
    type('bc')
    act(() => useUIStore.getState().closeEditPopup())
    expect(screen.queryByRole('dialog', { name: 'Edit task' })).toBeNull()
    expect(storedNotes()).toBe('abc')
    await vi.waitFor(async () => expect((await db.todos.get(100))?.notes).toBe('abc'))
    expect(undoEntries()).toBe(1)
  })

  it('one Undo takes back the whole edit, and the editor shows it', async () => {
    await openStored('start')
    type(' and more')
    await settle()
    await vi.waitFor(() => expect(undoEntries()).toBe(1))
    await act(async () => { await useUndoStore.getState().undo() })
    expect(storedNotes()).toBe('start')
    expect(view().state.doc.toString()).toBe('start')
  })

  it('a change made elsewhere shows while nothing typed waits', async () => {
    await openStored('old')
    await act(async () => { await useTodoStore.getState().update(100, { notes: 'changed elsewhere' }) })
    expect(view().state.doc.toString()).toBe('changed elsewhere')
    type('!')
    await settle()
    expect(storedNotes()).toBe('changed elsewhere!')
  })

  it('another edit writes the notes typed first, each its own undo step', async () => {
    await openStored('n')
    const writes = vi.spyOn(todoRepository, 'update')
    type('otes')
    const title = screen.getByDisplayValue('Task')
    fireEvent.change(title, { target: { value: 'Renamed' } })
    await act(async () => { fireEvent.blur(title) })
    expect(writes.mock.calls.map((c) => c[1])).toEqual([{ notes: 'notes' }, { title: 'Renamed' }])
    await vi.waitFor(() => expect(undoEntries()).toBe(2))
    await act(async () => { await useUndoStore.getState().undo() })
    expect(useTodoStore.getState().todos[0]).toMatchObject({ title: 'Task', notes: 'notes' })
  })

  it('shows the notes of the task it is given, before the store has it', async () => {
    renderEditMode(makeTodo({ id: 5, title: 'Not loaded', notes: 'from the prop' }))
    await act(async () => { await Promise.resolve() })
    expect(view().state.doc.toString()).toBe('from the prop')
  })

  it('create mode: the notes typed go into the new task, nothing is written before', async () => {
    const writes = vi.spyOn(todoRepository, 'update')
    const { onCreate } = renderCreateMode()
    await act(async () => { await Promise.resolve() })
    typeTitle('New one')
    type('draft notes')
    await settle()
    expect(writes).not.toHaveBeenCalled()
    clickCreate()
    await vi.waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1))
    expect(onCreate.mock.calls[0]![0]).toMatchObject({ title: 'New one', notes: 'draft notes' })
  })
})
