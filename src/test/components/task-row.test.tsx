import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { TaskRow } from '../../components/task/TaskRow'
import { FollowupPopoverHost } from '../../components/overlays/FollowupPopoverHost'
import { RowPopoverHost } from '../../components/overlays/RowPopoverHost'
import { useStatusStore } from '../../stores/status-store'
import { useUIStore } from '../../stores/ui-store'
import { useSettingsStore } from '../../stores/settings-store'
import { useTodoStore } from '../../stores/todo-store'
import { useTagStore } from '../../stores/tag-store'
import { useStatusUpdateStore } from '../../stores/status-update-store'
import { useOftenDelayedStore } from '../../stores/often-delayed-store'
import { TaskRowColumnsContext } from '../../components/task/task-row-grid-context'
import { createValueStore } from '../../utils/value-store'
import { taskRowColumns } from '../../utils/task-row-columns'
import { makeTodo, makePerson, resetEntityStores } from '../helpers'

/** Gives task 1 one status update (the store's state, as loaded). */
function withUpdate(text: string, date = new Date(2026, 3, 14)) {
  useStatusUpdateStore.setState({ byTodo: new Map([[1, [{ id: 1, todoId: 1, date, text, createdAt: date }]]]) })
}

let spies: {
  toggleComplete: ReturnType<typeof vi.spyOn>
  update: ReturnType<typeof vi.spyOn>
  bulkSetFocus: ReturnType<typeof vi.spyOn>
  bulkSetUrgent: ReturnType<typeof vi.spyOn>
  bulkSetImportant: ReturnType<typeof vi.spyOn>
  markFollowedUp: ReturnType<typeof vi.spyOn>
  assignTag: ReturnType<typeof vi.spyOn>
}

function getRow(): HTMLElement {
  return document.querySelector('[data-todo-id]') as HTMLElement
}

const rowBtn = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!
const qRowBtn = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)
const tipEl = () => document.querySelector<HTMLElement>('[role="tooltip"]')
const mItem = (name: string, parent: ParentNode = document) =>
  parent.querySelector<HTMLElement>(`[role^="menuitem"][data-menu-label="${name}"]`)!

function resetStores() {
  // Tags too: several tests seed tag assignments for todo 1.
  resetEntityStores({ todos: false })
  useUIStore.setState({ hoveredTodoId: null, selectedTodoIds: new Set() })
  useTodoStore.setState({ todos: [] })
  spies = {
    toggleComplete: vi.spyOn(useTodoStore.getState(), 'toggleComplete').mockResolvedValue(),
    update: vi.spyOn(useTodoStore.getState(), 'update').mockResolvedValue(true),
    bulkSetFocus: vi.spyOn(useTodoStore.getState(), 'bulkSetFocus').mockResolvedValue(),
    bulkSetUrgent: vi.spyOn(useTodoStore.getState(), 'bulkSetUrgent').mockResolvedValue(),
    bulkSetImportant: vi.spyOn(useTodoStore.getState(), 'bulkSetImportant').mockResolvedValue(),
    markFollowedUp: vi.spyOn(useTodoStore.getState(), 'markFollowedUp').mockResolvedValue(),
    assignTag: vi.spyOn(useTagStore.getState(), 'assignTag').mockResolvedValue(),
  }
}

// April 16, 2026 (Thursday) — matches `vi.setSystemTime` below.
const TODAY = new Date(2026, 3, 16)

describe('TaskRow', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(TODAY)
    resetStores()
    // jsdom does not implement showPicker; stub for deadline-inline tests
    HTMLInputElement.prototype.showPicker = vi.fn()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  describe('priority removal', () => {
    it('renders no priority dot in the row', () => {
      const { container } = render(<TaskRow todo={makeTodo({ id: 1 })} />)
      expect(container.querySelector('[class*="priorityDot"]')).toBeNull()
      expect(container.querySelector('[class*="priority"]')).toBeNull()
    })
  })

  describe('due column', () => {
    it('shows the due date in words (D25 D1), named with the full day; Settings’ MM/DD shows 04/20', () => {
      const { unmount } = render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 20) })} />)
      expect(screen.getByRole('button', { name: 'Due Mon 20 Apr' })).toHaveTextContent(/^Mon$/)
      unmount()
      useSettingsStore.setState({ rowDates: 'numeric' })
      render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 20) })} />)
      expect(screen.getByRole('button', { name: 'Due Mon 20 Apr' })).toHaveTextContent(/^04\/20$/)
    })

    it('relative words: Today, the next six days’ weekday, then MM/DD; overdue keeps its MM/DD; another year MM/DD too', () => {
      const cases: Array<[Date, string, string]> = [
        [new Date(2026, 3, 16), 'Due Thu 16 Apr', 'Today'],
        [new Date(2026, 3, 17), 'Due Fri 17 Apr', 'Fri'],
        [new Date(2026, 3, 22), 'Due Wed 22 Apr', 'Wed'],
        [new Date(2026, 3, 23), 'Due Thu 23 Apr', '04/23'],
        [new Date(2026, 3, 10), 'Due 04/10', '04/10'],
        [new Date(2027, 0, 15), 'Due Fri 15 Jan 2027', '01/15'],
      ]
      for (const [dueDate, name, text] of cases) {
        const { unmount } = render(<TaskRow todo={makeTodo({ id: 1, dueDate })} />)
        expect(rowBtn(name).textContent, name).toBe(text)
        unmount()
      }
    })

    it('rolls over at midnight without new props: Today in the due-soon tint becomes the late MM/DD; the follow-up today becomes late (cr33 M10)', () => {
      vi.setSystemTime(new Date(2026, 3, 16, 23, 59))
      const todo = makeTodo({ id: 1, dueDate: new Date(2026, 3, 16), nextFollowupAt: new Date(2026, 3, 16) })
      for (const stacked of [false, true]) {
        const { unmount } = render(<TaskRow todo={todo} stacked={stacked} />)
        const due = rowBtn('Due Thu 16 Apr')
        const followup = document.querySelector('[data-row-cell="followup"]')
        expect(due).toHaveTextContent(/^Today$/)
        expect(due).toHaveAttribute('data-due-soon', 'true')
        expect(due).not.toHaveAttribute('data-due-past')
        expect(followup).toHaveAttribute('data-followup', 'today')
        act(() => { vi.advanceTimersByTime(10 * 60_000) })
        expect(due).toHaveTextContent(/^04\/16$/)
        expect(due).toHaveAttribute('data-due-past', 'true')
        expect(followup).toHaveAttribute('data-followup', 'late')
        unmount()
        vi.setSystemTime(new Date(2026, 3, 16, 23, 59))
      }
    })

    it('another year’s date is MM/DD with the repeat glyph, its name keeping the year', () => {
      render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2027, 0, 15), recurrenceRule: { every: { count: 1, unit: 'y' as const } } })} />)
      const due = rowBtn('Due Fri 15 Jan 2027')
      expect(due.textContent).toBe('01/15')
      expect(due.querySelectorAll('svg')).toHaveLength(1)
    })

    it('a set date is its text alone (no clock); a repeating task keeps the repeat glyph before it', () => {
      const { unmount } = render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 20) })} />)
      const once = rowBtn('Due Mon 20 Apr')
      expect(once).toHaveTextContent('Mon')
      expect(once.querySelectorAll('svg')).toHaveLength(0)
      unmount()
      render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 20), recurrenceRule: { every: { count: 1, unit: 'w' as const } } })} />)
      const repeating = rowBtn('Due Mon 20 Apr')
      expect(repeating).toHaveTextContent('Mon')
      expect(repeating.querySelectorAll('svg')).toHaveLength(1)
      expect(repeating.querySelector('circle')).toBeNull()
    })

    it('a set date carries the calendar bar, its level the shared ladder (Rows and Stacked)', () => {
      // Today is Thu 16 Apr; the due-soon range 3 days.
      const level = (cell: string) => document.querySelector(`[data-row-cell="${cell}"] [data-date-bar]`)?.getAttribute('data-level')
      for (const stacked of [false, true]) {
        const cases: [Parameters<typeof makeTodo>[0], string, string][] = [
          [{ dueDate: new Date(2026, 3, 10) }, 'due', 'late'],
          [{ dueDate: new Date(2026, 3, 18) }, 'due', 'soon'],
          [{ dueDate: new Date(2026, 3, 25) }, 'due', 'later'],
          [{ nextFollowupAt: new Date(2026, 3, 10) }, 'followup', 'late'],
          [{ nextFollowupAt: new Date(2026, 3, 16) }, 'followup', 'soon'],
          [{ nextFollowupAt: new Date(2026, 3, 18) }, 'followup', 'later'],
        ]
        for (const [fields, cell, expected] of cases) {
          const { unmount } = render(<TaskRow todo={makeTodo({ id: 1, ...fields })} stacked={stacked} />)
          expect(level(cell)).toBe(expected)
          expect(document.querySelector(`[data-row-cell="${cell}"]`)?.getAttribute('data-date-level')).toBe(expected)
          unmount()
        }
      }
    })

    it('marks an overdue date (text colour + bold, no fill), not a future one', () => {
      const { unmount } = render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 10) })} />)
      expect(screen.getByRole('button', { name: /^Due / })).toHaveAttribute('data-due-past', 'true')
      unmount()
      render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 25) })} />)
      expect(screen.getByRole('button', { name: /^Due / })).not.toHaveAttribute('data-due-past')
    })

    it('one tint step: a date inside the Settings due-soon range is marked due soon (overdue too), a later one or Off is not', () => {
      // The default range: 3 days. Today is Thu 16 Apr.
      const due = () => document.querySelector<HTMLButtonElement>('button[aria-label^="Due "]')!
      const { unmount } = render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 19) })} />)
      expect(due()).toHaveAttribute('data-due-soon', 'true')
      unmount()
      const far = render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 20) })} />)
      expect(due()).not.toHaveAttribute('data-due-soon')
      far.unmount()
      const past = render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 10) })} />)
      expect(due()).toHaveAttribute('data-due-soon', 'true')
      past.unmount()
      // A completed task's date is never "soon".
      const done = render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 16), isCompleted: true })} />)
      expect(due()).not.toHaveAttribute('data-due-soon')
      done.unmount()
      useSettingsStore.setState({ urgentDueWithinDays: null })
      render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 16) })} />)
      expect(due()).not.toHaveAttribute('data-due-soon')
    })

    it('an empty due cell is the Set due date button with a hidden placeholder', () => {
      render(<TaskRow todo={makeTodo({ id: 1 })} />)
      const empty = rowBtn('Set due date')
      expect(empty.querySelector('[aria-hidden="true"]')).not.toBeNull()
      expect(empty.textContent).toBe('')
    })

    it('the tooltip gives the full date, the distance and the repeat rule', () => {
      render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 20), recurrenceRule: { every: { count: 1, unit: 'w' as const } } })} />)
      fireEvent.pointerEnter(rowBtn('Due Mon 20 Apr'))
      act(() => { vi.advanceTimersByTime(400) })
      expect(tipEl()).toHaveTextContent('Monday, April 20, 2026In 4 daysEvery Mon')
    })
  })

  describe('stale fade', () => {
    const day = (d: number) => new Date(2026, 3, d)
    it('an open task untouched for the Settings threshold (30 days) is marked stale; a fresh, completed or opted-out one not', () => {
      const { container, unmount } = render(<TaskRow todo={makeTodo({ id: 1, modifiedAt: new Date(2026, 2, 17) })} />)
      expect(container.querySelector('[data-todo-id]')).toHaveAttribute('data-stale', 'true')
      unmount()
      const fresh = render(<TaskRow todo={makeTodo({ id: 1, modifiedAt: new Date(2026, 2, 18) })} />)
      expect(fresh.container.querySelector('[data-todo-id]')).not.toHaveAttribute('data-stale')
      fresh.unmount()
      const done = render(<TaskRow todo={makeTodo({ id: 1, modifiedAt: day(1), isCompleted: true })} />)
      expect(done.container.querySelector('[data-todo-id]')).not.toHaveAttribute('data-stale')
      done.unmount()
      useSettingsStore.setState({ staleAfterDays: 0 })
      const off = render(<TaskRow todo={makeTodo({ id: 1, modifiedAt: new Date(2025, 0, 1) })} />)
      expect(off.container.querySelector('[data-todo-id]')).not.toHaveAttribute('data-stale')
      off.unmount()
      useSettingsStore.setState({ staleAfterDays: 7 })
      const week = render(<TaskRow todo={makeTodo({ id: 1, modifiedAt: day(9) })} />)
      expect(week.container.querySelector('[data-todo-id]')).toHaveAttribute('data-stale', 'true')
    })

    it('a stale row is faded (data-faded) while Fade stale tasks is on; off, it stays stale but unfaded', () => {
      const row = render(<TaskRow todo={makeTodo({ id: 1, modifiedAt: new Date(2026, 2, 1) })} />)
      expect(row.container.querySelector('[data-todo-id]')).toHaveAttribute('data-faded', 'true')
      row.unmount()
      useSettingsStore.setState({ staleFade: false })
      const off = render(<TaskRow todo={makeTodo({ id: 1, modifiedAt: new Date(2026, 2, 1) })} />)
      const el = off.container.querySelector('[data-todo-id]')
      expect(el).toHaveAttribute('data-stale', 'true')
      expect(el).not.toHaveAttribute('data-faded')
    })

    it('a stale row’s checkbox has a cobweb; a fresh or completed one, or with Cobwebs off, none', () => {
      const web = (c: HTMLElement) => c.querySelector('[data-row-cell="checkbox"]')?.parentElement?.querySelector('[data-cobweb]') ?? null
      const stale = render(<TaskRow todo={makeTodo({ id: 1, modifiedAt: new Date(2026, 2, 1) })} />)
      expect(web(stale.container)).not.toBeNull()
      stale.unmount()
      const fresh = render(<TaskRow todo={makeTodo({ id: 1, modifiedAt: day(19) })} />)
      expect(web(fresh.container)).toBeNull()
      fresh.unmount()
      const done = render(<TaskRow todo={makeTodo({ id: 1, modifiedAt: new Date(2026, 2, 1), isCompleted: true })} />)
      expect(web(done.container)).toBeNull()
      done.unmount()
      useSettingsStore.setState({ staleCobwebs: false })
      const off = render(<TaskRow todo={makeTodo({ id: 1, modifiedAt: new Date(2026, 2, 1) })} />)
      expect(off.container.querySelector('[data-todo-id]')).toHaveAttribute('data-stale', 'true')
      expect(web(off.container)).toBeNull()
    })

    it('a stale row\u2019s title tooltip opens even when the title fits, with the last-edited line', () => {
      render(<TaskRow todo={makeTodo({ id: 1, title: 'Short', modifiedAt: new Date(2026, 2, 5, 14) })} />)
      fireEvent.pointerEnter(screen.getByText('Short'))
      act(() => { vi.advanceTimersByTime(400) })
      expect(screen.getByRole('tooltip')).toHaveTextContent('ShortLast edited 42 days ago \u00b7 Mar 5, 2026')
    })

    it('a fresh row\u2019s title tooltip stays closed while the title fits', () => {
      render(<TaskRow todo={makeTodo({ id: 1, title: 'Short' })} />)
      fireEvent.pointerEnter(screen.getByText('Short'))
      act(() => { vi.advanceTimersByTime(400) })
      expect(screen.queryByRole('tooltip')).toBeNull()
    })
  })

  describe('often delayed', () => {
    const delayed = (count = 4) => useOftenDelayedStore.getState().publish(new Map([[1, { count, since: new Date(2026, 3, 3) }]]))
    const wrap = (c: HTMLElement) => c.querySelector('[data-row-cell="checkbox"]')?.parentElement ?? null

    it('a plain box folds its corner (DogEar), its checkbox says how often; a row not often delayed, none', () => {
      const plain = render(<TaskRow todo={makeTodo({ id: 1 })} />)
      expect(wrap(plain.container)?.querySelector('[data-dog-ear]')).toBeNull()
      expect(screen.getByRole('checkbox')).not.toHaveAttribute('aria-description')
      plain.unmount()
      delayed()
      const { container } = render(<TaskRow todo={makeTodo({ id: 1 })} />)
      const ear = wrap(container)?.querySelector('[data-dog-ear]')
      expect(ear?.tagName.toLowerCase()).toBe('svg')
      expect(ear).not.toHaveAttribute('data-priority-ring')
      expect(screen.getByRole('checkbox')).toHaveAttribute('aria-description', 'Delayed 4 times since Apr 3')
    })

    it('a priority ring folds its own corner: no second outline', () => {
      delayed()
      const { container } = render(<TaskRow todo={makeTodo({ id: 1, urgent: true })} />)
      const ears = wrap(container)?.querySelectorAll('[data-dog-ear]') ?? []
      expect(ears).toHaveLength(1)
      expect(ears[0]).toHaveAttribute('data-priority-ring', 'urgent')
    })

    it('a completed task, or with Dog-ears off, has none; with them off the words stay', () => {
      delayed()
      const done = render(<TaskRow todo={makeTodo({ id: 1, isCompleted: true })} />)
      expect(wrap(done.container)?.querySelector('[data-dog-ear]')).toBeNull()
      expect(screen.getByRole('checkbox')).not.toHaveAttribute('aria-description')
      done.unmount()
      useSettingsStore.setState({ oftenDelayedDogEars: false })
      const off = render(<TaskRow todo={makeTodo({ id: 1 })} />)
      expect(wrap(off.container)?.querySelector('[data-dog-ear]')).toBeNull()
      expect(screen.getByRole('checkbox')).toHaveAttribute('aria-description', 'Delayed 4 times since Apr 3')
    })

    it('beside a stale task’s cobweb', () => {
      delayed()
      const { container } = render(<TaskRow todo={makeTodo({ id: 1, modifiedAt: new Date(2026, 2, 1) })} />)
      expect(wrap(container)?.querySelector('[data-cobweb]')).not.toBeNull()
      expect(wrap(container)?.querySelector('[data-dog-ear]')).not.toBeNull()
    })

    it('the title tooltip opens even when the title fits, with the stale line, then the delayed one', () => {
      delayed(1)
      render(<TaskRow todo={makeTodo({ id: 1, title: 'Short', modifiedAt: new Date(2026, 2, 5, 14) })} />)
      fireEvent.pointerEnter(screen.getByText('Short'))
      act(() => { vi.advanceTimersByTime(400) })
      expect(screen.getByRole('tooltip')).toHaveTextContent('ShortLast edited 42 days ago · Mar 5, 2026Delayed once since Apr 3')
    })
  })

  describe('every column always there', () => {
    it('renders one cell per column in order, filled or empty', () => {
      const { container } = render(<TaskRow todo={makeTodo({ id: 1 })} />)
      const cells = Array.from(container.querySelectorAll('[data-row-cell]')).map((el) => el.getAttribute('data-row-cell'))
      expect(cells).toEqual(['markers', 'checkbox', 'subtasks', 'notes', 'people', 'tags', 'dates', 'due', 'followup', 'status'])
      for (const name of ['Add subtasks', 'Add status or notes', 'Assign people', 'Add tag', 'Set due date', 'Set follow-up', 'Set status']) {
        expect(screen.getByRole('button', { name })).toBeInTheDocument()
      }
    })

    it('no status update on the row (it stays in the notes cell) and no drag grip', () => {
      withUpdate('50%')
      const { container } = render(<TaskRow todo={makeTodo({ id: 1 })} />)
      expect(screen.queryByText('50%')).toBeNull()
      expect(container.querySelector('[class*="dragHandle"]')).toBeNull()
    })

    it('squeezed details remove the tags column once the dates are icons, then people; their pickers then open at the row', () => {
      const tags = [{ id: 1, name: 'alpha', color: '#111' }]
      useTagStore.setState({ tags, assignedTagsMap: new Map([[1, tags]]) })
      // The dates as icons: F = 149 − 74 − 20 = 55, just under the split.
      render(
        <TaskRowColumnsContext.Provider value={createValueStore(taskRowColumns(528, 149))}>
          <TaskRow todo={makeTodo({ id: 1 })} />
        </TaskRowColumnsContext.Provider>,
      )
      expect(screen.queryByRole('button', { name: 'Tags: alpha' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Assign people' })).toBeInTheDocument()
      fireEvent.contextMenu(getRow())
      fireEvent.click(screen.getByRole('menuitem', { name: 'Add tag…' }))
      expect(screen.getByPlaceholderText('Search tags...')).toBeInTheDocument()
    })
  })

  describe('dates cell', () => {
    const dated = () => makeTodo({ id: 1, dueDate: new Date(2026, 3, 20), nextFollowupAt: new Date(2026, 3, 24) })
    const inList = (width: number) => (
      <TaskRowColumnsContext.Provider value={createValueStore(taskRowColumns(width))}>
        <TaskRow todo={dated()} />
      </TaskRowColumnsContext.Provider>
    )

    it('shows both dates beside their icons, each part its own button', () => {
      render(inList(528))
      expect(rowBtn('Due Mon 20 Apr')).toHaveTextContent('Mon')
      expect(rowBtn('Follow-up: Fri 24')).toHaveTextContent('04/24')
      expect(document.querySelector('[data-row-cell="dates"]')).toHaveAttribute('data-dates-tier', 'both')
    })

    it('a narrower list drops the follow-up date first, then the due date (the icons and names stay)', () => {
      const { unmount } = render(inList(420))
      expect(rowBtn('Due Mon 20 Apr')).toHaveTextContent('Mon')
      expect(rowBtn('Follow-up: Fri 24').textContent).toBe('')
      expect(qRowBtn('Clear follow-up')).toBeNull()
      unmount()
      render(inList(300))
      const due = rowBtn('Due Mon 20 Apr')
      expect(due.textContent).toBe('')
      expect(due.querySelector('svg')).not.toBeNull()
      expect(rowBtn('Follow-up: Fri 24').textContent).toBe('')
      expect(qRowBtn('Clear due date')).toBeNull()
    })

    it('an icons-only part still gives its date in the tooltip', () => {
      render(inList(300))
      fireEvent.pointerEnter(rowBtn('Follow-up: Fri 24'))
      act(() => { vi.advanceTimersByTime(400) })
      expect(tipEl()).toHaveTextContent('Next follow-up · Fri 24')
    })

    it('each part has its own clear ×', () => {
      render(inList(528))
      fireEvent.click(rowBtn('Clear follow-up'))
      expect(spies.update).toHaveBeenCalledWith(1, { nextFollowupAt: undefined })
      expect(spies.update).toHaveBeenCalledTimes(1)
      fireEvent.click(rowBtn('Clear due date'))
      expect(spies.update).toHaveBeenCalledWith(1, { dueDate: undefined })
    })

    it('a task without dates: the clock and flag placeholders, Set due date / Set follow-up', () => {
      render(<TaskRow todo={makeTodo({ id: 1 })} />)
      for (const name of ['Set due date', 'Set follow-up']) {
        const part = rowBtn(name)
        expect(part.querySelector('[class*="ph"] svg')).not.toBeNull()
        expect(part.textContent).toBe('')
      }
      expect(document.querySelector('button[aria-label^="Clear"]')).toBeNull()
    })
  })

  describe('task menu', () => {
    beforeEach(() => {
      useSettingsStore.setState({ urgentDueWithinDays: 3 })
    })

    it('right-click opens the task menu (markers under Priority, no project items)', () => {
      render(<TaskRow todo={makeTodo({ id: 1 })} onOpenDetail={vi.fn()} />)
      fireEvent.contextMenu(getRow())
      const menu = screen.getByRole('menu', { name: 'Task actions' })
      expect(within(menu).getByText('Priority')).toBeInTheDocument()
      expect(screen.queryByText(/project/i)).not.toBeInTheDocument()
      for (const name of ['Open', 'Mark complete', 'Set due date…', 'Mark followed up', 'Assign people…', 'Add tag…', 'Delete']) {
        expect(mItem(name, menu)).toBeInTheDocument()
      }
      expect(mItem('Follow-up', menu)).toHaveAttribute('aria-haspopup', 'menu')
      for (const name of ['Urgent', 'Important', 'Focus']) {
        expect(mItem(name, menu)).toHaveAttribute('aria-checked', 'false')
      }
    })

    it('has no ⋯ button: the context-menu key on a focused cell opens the menu; Esc returns focus to the cell', () => {
      render(<TaskRow todo={makeTodo({ id: 1 })} />)
      expect(qRowBtn('Task actions')).toBeNull()
      expect(getRow().querySelector('[data-row-cell="more"]')).toBeNull()
      const status = rowBtn('Set status')
      act(() => { status.focus() })
      fireEvent.contextMenu(status)
      expect(document.activeElement).toBe(mItem('Mark complete'))
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
      expect(document.activeElement).toBe(mItem('Copy'))
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
      expect(document.activeElement).toBe(mItem('Plan for day'))
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
      expect(document.querySelector('[role="menu"]')).toBeNull()
      expect(document.activeElement).toBe(status)
    })

    it('Markers are checkbox items that set the marker on the row task (or its selection)', () => {
      render(<TaskRow todo={makeTodo({ id: 3, focus: true })} />)
      fireEvent.contextMenu(getRow())
      expect(mItem('Focus')).toHaveAttribute('aria-checked', 'true')
      fireEvent.click(mItem('Focus'))
      expect(spies.bulkSetFocus).toHaveBeenCalledWith([3], false)
      fireEvent.contextMenu(getRow())
      fireEvent.click(mItem('Urgent'))
      expect(spies.bulkSetUrgent).toHaveBeenCalledWith([3], true)
      fireEvent.contextMenu(getRow())
      fireEvent.click(mItem('Important'))
      expect(spies.bulkSetImportant).toHaveBeenCalledWith([3], true)
    })

    it('a task urgent only by its due date shows Urgent unchecked, by due date; clicking flags it', () => {
      render(<TaskRow todo={makeTodo({ id: 4, dueDate: new Date(2026, 3, 18) })} />)
      fireEvent.contextMenu(getRow())
      const urgent = screen.getByRole('menuitemcheckbox', { name: /^Urgent/ })
      expect(urgent).toHaveAttribute('aria-checked', 'false')
      expect(urgent).toHaveTextContent('By due date')
      fireEvent.click(urgent)
      expect(spies.bulkSetUrgent).toHaveBeenCalledWith([4], true)
    })

    it('with several rows selected: a count label, Delete N tasks, mixed markers', () => {
      useUIStore.setState({ selectedTodoIds: new Set([1, 2]) })
      useTodoStore.setState({ todos: [makeTodo({ id: 1, important: true }), makeTodo({ id: 2 })] })
      render(<TaskRow todo={makeTodo({ id: 1, important: true })} onOpenDetail={vi.fn()} />)
      fireEvent.contextMenu(getRow())
      expect(screen.getByRole('menu', { name: '2 tasks' })).toBeInTheDocument()
      expect(screen.queryByRole('menuitem', { name: 'Open' })).toBeNull()
      expect(screen.getByRole('menuitem', { name: 'Delete 2 tasks' })).toBeInTheDocument()
      const important = screen.getByRole('menuitemcheckbox', { name: /Important/ })
      expect(important).toHaveAttribute('aria-checked', 'mixed')
      expect(important).toHaveTextContent('1 of 2')
      fireEvent.click(important)
      expect(spies.bulkSetImportant).toHaveBeenCalledWith([1, 2], true)
    })

    it('Follow-up › opens with → (focus moves in), ← closes it, and an interval sets the follow-up', async () => {
      render(<TaskRow todo={makeTodo({ id: 5, nextFollowupAt: new Date(2026, 3, 20) })} />)
      fireEvent.contextMenu(getRow())
      const followup = screen.getByRole('menuitem', { name: /^Follow-up/ })
      expect(followup).toHaveTextContent('Mon 20')
      act(() => { followup.focus() })
      fireEvent.keyDown(followup, { key: 'ArrowRight' })
      // The submenu's first item gets focus on the next microtask.
      await act(async () => { await Promise.resolve() })
      expect(followup).toHaveAttribute('aria-expanded', 'true')
      expect(screen.getByRole('menu', { name: 'Follow-up' })).toHaveTextContent('Clear follow-up')
      expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: /^1 day/ }))
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' })
      expect(screen.queryByRole('menu', { name: 'Follow-up' })).toBeNull()
      expect(document.activeElement).toBe(followup)
      // Esc with the submenu open closes only the submenu.
      fireEvent.click(followup)
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(screen.queryByRole('menu', { name: 'Follow-up' })).toBeNull()
      expect(screen.getByRole('menu', { name: 'Task actions' })).toBeInTheDocument()
      fireEvent.click(followup)
      fireEvent.click(screen.getByRole('menuitem', { name: /^1 week/ }))
      expect(spies.update).toHaveBeenCalledWith(5, { nextFollowupAt: new Date(2026, 3, 23) })
      expect(screen.queryByRole('menu')).toBeNull()
    })

    it('Mark followed up, Set due date…, Assign people… and Add tag… reach their row actions', async () => {
      render(<TaskRow todo={makeTodo({ id: 6 })} />)
      fireEvent.contextMenu(getRow())
      fireEvent.click(screen.getByRole('menuitem', { name: 'Mark followed up' }))
      await vi.waitFor(() => expect(spies.markFollowedUp).toHaveBeenCalledWith([6], {}))

      fireEvent.contextMenu(getRow())
      fireEvent.click(screen.getByRole('menuitem', { name: 'Set due date…' }))
      act(() => { vi.runOnlyPendingTimers() })
      expect(HTMLInputElement.prototype.showPicker).toHaveBeenCalled()

      fireEvent.contextMenu(getRow())
      fireEvent.click(screen.getByRole('menuitem', { name: 'Assign people…' }))
      expect(screen.getByPlaceholderText('Search or create people…')).toBeInTheDocument()

      fireEvent.contextMenu(getRow())
      fireEvent.click(screen.getByRole('menuitem', { name: 'Add tag…' }))
      expect(screen.getByPlaceholderText('Search tags...')).toBeInTheDocument()
    })

    it('Pick a date or interval… opens the follow-up popover', () => {
      useTodoStore.setState({ todos: [makeTodo({ id: 6 })] })
      render(<><TaskRow todo={makeTodo({ id: 6 })} /><FollowupPopoverHost /></>)
      fireEvent.contextMenu(getRow())
      fireEvent.click(screen.getByRole('menuitem', { name: /^Follow-up/ }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Pick a date or interval…' }))
      expect(screen.getByRole('dialog', { name: 'Follow-up' })).toBeInTheDocument()
    })
  })

  describe('marker gutter', () => {
    beforeEach(() => {
      useSettingsStore.setState({ urgentDueWithinDays: 3 })
    })

    it('one button named by the markers before the checkbox: a flag (shown on hover), the ring on the checkbox, Focus under another ring its halo', () => {
      render(<TaskRow todo={makeTodo({ id: 1, title: 'All three', urgent: true, important: true, focus: true })} />)
      const gutter = screen.getByRole('button', { name: 'Priority: Focus, Urgent, Important' })
      expect(gutter.querySelector('[data-gutter-flag]')).not.toBeNull()
      expect(gutter.compareDocumentPosition(screen.getByRole('checkbox')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      // The ring is drawn over the checkbox, decorative (the gutter names it).
      const ring = screen.getByRole('checkbox').parentElement!.querySelector('[data-priority-ring]')
      expect(ring).toHaveAttribute('data-priority-ring', 'split')
      expect(ring).toHaveAttribute('aria-hidden', 'true')
      // Focus: the glow around the box, beside the ring.
      expect(screen.getByRole('checkbox').parentElement!.querySelector('[data-focus-glow]')).not.toBeNull()
    })

    it('Focus alone: the glow, no ring (the box keeps its border); no priority: neither, an empty gutter', () => {
      const { unmount } = render(<TaskRow todo={makeTodo({ id: 1, focus: true })} />)
      expect(document.querySelector('[data-priority-ring]')).toBeNull()
      expect(document.querySelector('[data-focus-glow]')).not.toBeNull()
      unmount()
      render(<TaskRow todo={makeTodo({ id: 1 })} />)
      expect(document.querySelector('[data-priority-ring]')).toBeNull()
      expect(document.querySelector('[data-focus-glow]')).toBeNull()
    })

    it('urgent only by its due date is the dashed ring, named and explained in the tooltip', () => {
      render(<TaskRow todo={makeTodo({ id: 1, title: 'Soon', dueDate: new Date(2026, 3, 18) })} />)
      const gutter = screen.getByRole('button', { name: 'Priority: Urgent (due soon)' })
      expect(document.querySelector('[data-ring-part="urgent"]')).toHaveAttribute('data-dashed')
      fireEvent.pointerEnter(gutter)
      act(() => { vi.advanceTimersByTime(400) })
      expect(screen.getByRole('tooltip')).toHaveTextContent('Priority: Urgent (due soon)Due Sat 18, within 3 days.')
    })

    it('no marker: No markers (range off, a far date, a completed task)', () => {
      useSettingsStore.setState({ urgentDueWithinDays: null })
      const { unmount } = render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 15) })} />)
      expect(screen.getByRole('button', { name: 'No priority' })).toBeInTheDocument()
      unmount()
      useSettingsStore.setState({ urgentDueWithinDays: 3 })
      const second = render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 30) })} />)
      expect(screen.getByRole('button', { name: 'No priority' })).toBeInTheDocument()
      second.unmount()
      render(<TaskRow todo={makeTodo({ id: 1, isCompleted: true, dueDate: new Date(2026, 3, 15) })} />)
      expect(screen.getByRole('button', { name: 'No priority' })).toBeInTheDocument()
    })

    it('a click opens the markers menu; its items flip the flags (urgent by date: unchecked, a click flags it)', () => {
      render(<TaskRow todo={makeTodo({ id: 4, focus: true, dueDate: new Date(2026, 3, 18) })} onOpenDetail={vi.fn()} />)
      fireEvent.click(rowBtn('Priority: Focus, Urgent (due soon)'))
      const menu = screen.getByRole('menu', { name: 'Priority' })
      expect(mItem('Focus', menu)).toHaveAttribute('aria-checked', 'true')
      expect(mItem('Important', menu)).toHaveAttribute('aria-checked', 'false')
      expect(mItem('Urgent', menu)).toHaveAttribute('aria-checked', 'false')
      fireEvent.click(mItem('Urgent', menu))
      expect(spies.bulkSetUrgent).toHaveBeenCalledWith([4], true)
      fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-label^="Priority:"]')!)
      fireEvent.click(mItem('Important'))
      expect(spies.bulkSetImportant).toHaveBeenCalledWith([4], true)
    })
  })

  describe('cells open their pickers', () => {
    it('the empty due cell and a filled one open the native date picker (not the editor)', () => {
      const onOpenDetail = vi.fn()
      const { unmount } = render(<TaskRow todo={makeTodo({ id: 1 })} onOpenDetail={onOpenDetail} />)
      fireEvent.click(rowBtn('Set due date'))
      act(() => { vi.runAllTimers() }) // openDeadlinePicker uses setTimeout(…, 0)
      expect(HTMLInputElement.prototype.showPicker).toHaveBeenCalledTimes(1)
      unmount()
      render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 20) })} onOpenDetail={onOpenDetail} />)
      fireEvent.click(rowBtn('Due Mon 20 Apr'))
      act(() => { vi.runAllTimers() })
      expect(HTMLInputElement.prototype.showPicker).toHaveBeenCalledTimes(2)
      expect(onOpenDetail).not.toHaveBeenCalled()
    })

    it('the due cell’s × clears the due date', () => {
      render(<TaskRow todo={makeTodo({ id: 1, dueDate: new Date(2026, 3, 20) })} />)
      fireEvent.click(rowBtn('Clear due date'))
      expect(spies.update).toHaveBeenCalledWith(1, { dueDate: undefined })
    })

    it('a double-click on a cell opens its picker once and not the editor; on the title it opens the editor', () => {
      const onOpenDetail = vi.fn()
      render(<TaskRow todo={makeTodo({ id: 1, title: 'Foo' })} onOpenDetail={onOpenDetail} />)
      const status = rowBtn('Set status')
      fireEvent.click(status, { detail: 1 })
      fireEvent.click(status, { detail: 2 })
      fireEvent.doubleClick(status)
      expect(mItem('No Status')).toBeInTheDocument()
      expect(status).toHaveAttribute('aria-expanded', 'true')
      expect(onOpenDetail).not.toHaveBeenCalled()
      fireEvent.doubleClick(screen.getByText('Foo'))
      expect(onOpenDetail).toHaveBeenCalledWith(1)
    })

    it('the status cell opens the status menu; the follow-up cell names the day and opens the popover', async () => {
      useStatusStore.setState({ statuses: [{ id: 10, name: 'Done', icon: 'check', color: '#00ff00', sortOrder: 0 }] })
      const withFollowup = makeTodo({ id: 1, statusId: 10, nextFollowupAt: new Date(2026, 3, 20) })
      useTodoStore.setState({ todos: [withFollowup] })
      render(<><TaskRow todo={withFollowup} /><FollowupPopoverHost /></>)
      fireEvent.click(rowBtn('Status: Done'))
      expect(document.querySelector('[role="menu"][aria-label="Status"]')).toBeInTheDocument()
      fireEvent.click(mItem('No Status'))
      expect(spies.update).toHaveBeenCalledWith(1, { statusId: undefined })
      expect(document.querySelector('[role="menu"][aria-label="Status"]')).toBeNull()
      const followup = rowBtn('Follow-up: Mon 20')
      expect(followup).toHaveAttribute('data-followup', 'upcoming')
      expect(followup.textContent).toBe('Mon')
      fireEvent.click(followup)
      const popover = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Follow-up"]')!
      expect(popover).toBeInTheDocument()
      // Its Mark followed up hands the row's action the field's date (here: cleared → none).
      fireEvent.click(popover.querySelector<HTMLButtonElement>('button[aria-label="Clear next follow-up"]')!)
      fireEvent.click(Array.from(popover.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === 'Mark followed up')!)
      await vi.waitFor(() => expect(spies.markFollowedUp).toHaveBeenCalledWith([1], { next: null }))
    })

    describe('a date set in a row’s follow-up popover closes it', () => {
      const dialog = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Follow-up"]')
      function openFromCell() {
        const todo = makeTodo({ id: 1, nextFollowupAt: new Date(2026, 3, 20) })
        useTodoStore.setState({ todos: [todo] })
        render(<><TaskRow todo={todo} /><FollowupPopoverHost /></>)
        // A click focuses the cell in a browser; jsdom's doesn't.
        act(() => { rowBtn('Follow-up: Mon 20').focus() })
        fireEvent.click(rowBtn('Follow-up: Mon 20'))
        return dialog()!
      }

      it('a quick button sets it once and closes the popover, focus back on the cell', () => {
        const popover = openFromCell()
        fireEvent.click(within(popover).getByRole('button', { name: 'Follow up in 1 week' }))
        expect(dialog()).toBeNull()
        expect(spies.update).toHaveBeenCalledTimes(1)
        expect(spies.update).toHaveBeenCalledWith(1, { nextFollowupAt: new Date(2026, 3, 23) })
        expect(spies.markFollowedUp).not.toHaveBeenCalled()
        expect(rowBtn('Follow-up: Mon 20')).toHaveFocus()
      })

      it('a typed date and ⏎ sets it once and closes; a picked day closes too', () => {
        const popover = openFromCell()
        const field = within(popover).getByRole('textbox', { name: 'Next follow-up' })
        fireEvent.change(field, { target: { value: '2w' } })
        fireEvent.keyDown(field, { key: 'Enter' })
        expect(dialog()).toBeNull()
        expect(spies.update).toHaveBeenCalledTimes(1)
        expect(spies.update).toHaveBeenCalledWith(1, { nextFollowupAt: new Date(2026, 3, 30) })
        cleanup()
        spies.update.mockClear()
        const again = openFromCell()
        const picker = within(again).getByRole('button', { name: 'Pick next follow-up date' }).nextElementSibling as HTMLInputElement
        fireEvent.change(picker, { target: { value: '2026-05-04' } })
        expect(dialog()).toBeNull()
        expect(spies.update).toHaveBeenCalledTimes(1)
        expect(spies.update).toHaveBeenCalledWith(1, { nextFollowupAt: new Date(2026, 4, 4) })
      })

      it('with a status update typed, a date leaves it open for Mark followed up', () => {
        const popover = openFromCell()
        fireEvent.change(within(popover).getByRole('textbox', { name: 'Status update' }), { target: { value: 'Pinged them' } })
        fireEvent.click(within(popover).getByRole('button', { name: 'Follow up in 1 week' }))
        expect(dialog()).not.toBeNull()
        expect(spies.update).toHaveBeenCalledWith(1, { nextFollowupAt: new Date(2026, 3, 23) })
      })

      it('opened from the menu’s Pick a date or interval… too: a typed date and ⏎ sets it once and closes', () => {
        const todo = makeTodo({ id: 1, nextFollowupAt: new Date(2026, 3, 20) })
        useTodoStore.setState({ todos: [todo] })
        render(<><TaskRow todo={todo} /><FollowupPopoverHost /></>)
        fireEvent.contextMenu(getRow())
        fireEvent.click(screen.getByRole('menuitem', { name: /^Follow-up/ }))
        fireEvent.click(screen.getByRole('menuitem', { name: 'Pick a date or interval…' }))
        const field = within(dialog()!).getByRole('textbox', { name: 'Next follow-up' })
        fireEvent.change(field, { target: { value: '2w' } })
        fireEvent.keyDown(field, { key: 'Enter' })
        expect(dialog()).toBeNull()
        expect(spies.update).toHaveBeenCalledTimes(1)
        expect(spies.update).toHaveBeenCalledWith(1, { nextFollowupAt: new Date(2026, 3, 30) })
      })
    })

    it('the status menu is the app’s menu: the focus on the current status, the arrows move, Esc hands the focus back to the cell (cr34 M9)', () => {
      useStatusStore.setState({ statuses: [
        { id: 10, name: 'Doing', icon: 'circle', color: '#00ff00', sortOrder: 0 },
        { id: 11, name: 'Waiting', icon: 'circle', color: '#ffaa00', sortOrder: 1 },
      ] })
      render(<TaskRow todo={makeTodo({ id: 1, statusId: 10 })} />)
      const cell = rowBtn('Status: Doing')
      act(() => { cell.focus() })
      fireEvent.click(cell)
      const doing = mItem('Doing')
      expect(doing).toHaveAttribute('aria-checked', 'true')
      expect(document.activeElement).toBe(doing)
      fireEvent.keyDown(doing, { key: 'ArrowDown' })
      expect(document.activeElement).toBe(mItem('Waiting'))
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
      expect(document.querySelector('[role="menu"][aria-label="Status"]')).toBeNull()
      expect(document.activeElement).toBe(cell)
      expect(spies.update).not.toHaveBeenCalled()
    })

    it('a late follow-up is the filled, late flag; today’s is filled', () => {
      const { unmount } = render(<TaskRow todo={makeTodo({ id: 1, nextFollowupAt: new Date(2026, 3, 10) })} />)
      expect(document.querySelector('button[aria-label$=", late"]')).toHaveAttribute('data-followup', 'late')
      unmount()
      render(<TaskRow todo={makeTodo({ id: 1, nextFollowupAt: new Date(2026, 3, 16) })} />)
      expect(rowBtn('Follow-up: Today')).toHaveAttribute('data-followup', 'today')
    })

    it('the notes cell: Add status or notes when empty; Edit status and notes with an update, notes or both', () => {
      const { unmount } = render(<TaskRow todo={makeTodo({ id: 1 })} />)
      const empty = rowBtn('Add status or notes')
      // Empty: the placeholder glyph only (hidden until hover / focus).
      expect(empty.querySelector('[class*="ph"]')).not.toBeNull()
      unmount()
      for (const [notes, update] of [['Some notes', null], [undefined, '50%'], ['n', 'p']] as const) {
        useStatusUpdateStore.setState({ byTodo: new Map() })
        if (update) withUpdate(update)
        const { unmount: u } = render(<TaskRow todo={makeTodo({ id: 1, notes })} />)
        const cell = rowBtn('Edit status and notes')
        // Filled: the glyph itself, not a placeholder.
        expect(cell.querySelector('svg')).not.toBeNull()
        expect(cell.querySelector('[class*="ph"]')).toBeNull()
        u()
      }
    })

    it('hovering the notes cell previews the newest status update (MM/DD text) and the notes', () => {
      withUpdate('50% done')
      render(<TaskRow todo={makeTodo({ id: 1, notes: '## Call\n- ask about **budget**' })} />)
      fireEvent.pointerEnter(rowBtn('Edit status and notes'))
      act(() => { vi.advanceTimersByTime(400) })
      const tip = tipEl()!
      expect(tip).toHaveTextContent('04/14 50% done')
      expect(tip).toHaveTextContent('Notes')
      expect(tip).toHaveTextContent('Call')
      expect(tip).toHaveTextContent('• ask about budget')
      expect(tip.textContent).not.toContain('**')
    })

    it('an empty notes cell shows no preview', () => {
      render(<TaskRow todo={makeTodo({ id: 1 })} />)
      fireEvent.pointerEnter(rowBtn('Add status or notes'))
      act(() => { vi.advanceTimersByTime(400) })
      expect(tipEl()).toBeNull()
    })

    it('a click opens the status and notes popover; no preview while it is open', () => {
      withUpdate('50%')
      useTodoStore.setState({ todos: [makeTodo({ id: 1 })] })
      render(<><TaskRow todo={makeTodo({ id: 1 })} /><RowPopoverHost /></>)
      const cell = rowBtn('Edit status and notes')
      fireEvent.click(cell)
      expect(document.querySelector('[role="dialog"][aria-label="Status and notes"]')).toBeInTheDocument()
      expect(cell).toHaveAttribute('aria-expanded', 'true')
      fireEvent.pointerEnter(cell)
      act(() => { vi.advanceTimersByTime(400) })
      expect(tipEl()).toBeNull()
    })
  })

  describe('people column', () => {
    it('renders overlapping avatars for assigned people, named in the cell', () => {
      const people = [
        makePerson({ id: 1, name: 'Alice', initials: 'AL' }),
        makePerson({ id: 2, name: 'Bob', initials: 'BO' }),
      ]
      render(<TaskRow todo={makeTodo({ id: 1 })} assignedPeople={people} />)
      expect(screen.getByRole('button', { name: 'People: Alice, Bob' })).toBeInTheDocument()
      expect(screen.getByText('AL')).toBeInTheDocument()
      expect(screen.getByText('BO')).toBeInTheDocument()
    })

    it('as many avatars as fit the column, then +N', () => {
      const people = [1, 2, 3, 4].map((id) => makePerson({ id, name: `P${id}`, initials: `P${id}` }))
      render(<TaskRow todo={makeTodo({ id: 1 })} assignedPeople={people} />)
      // The default people column (34px, unmeasured) fits one avatar, "+3" its badge.
      expect(screen.getByText('P1')).toBeInTheDocument()
      expect(screen.queryByText('P2')).toBeNull()
      expect(screen.getByText('+3')).toBeInTheDocument()
    })

    it('right-click on an avatar: the person menu — Review · the check-ins · Show tasks · Edit… · Delete…', () => {
      const people = [makePerson({ id: 1, name: 'Alice', initials: 'AL' }), makePerson({ id: 2, name: 'Bob', initials: 'BO' })]
      render(<TaskRow todo={makeTodo({ id: 1 })} assignedPeople={people} />)
      fireEvent.contextMenu(screen.getByText('AL'))
      const menu = screen.getByRole('menu', { name: '@Alice' })
      expect(screen.queryByRole('menu', { name: 'Task actions' })).toBeNull()
      expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Review with Alice', 'Show tasks', 'Edit…', 'Delete…'])
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Show tasks' }))
      expect(useUIStore.getState().taskDialog).toMatchObject({ personId: 1, title: 'Alice' })

      fireEvent.contextMenu(screen.getByText('AL'))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Edit…' }))
      expect(useUIStore.getState().entityAction).toEqual({ kind: 'person', id: 1, action: 'edit' })
      fireEvent.contextMenu(screen.getByText('AL'))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete…' }))
      expect(useUIStore.getState().entityAction).toEqual({ kind: 'person', id: 1, action: 'delete' })
    })

    it('a context menu on the cell itself (the keyboard’s) lists each person with their actions', () => {
      const people = [makePerson({ id: 1, name: 'Alice', initials: 'AL' }), makePerson({ id: 2, name: 'Bob', initials: 'BO' })]
      render(<TaskRow todo={makeTodo({ id: 1 })} assignedPeople={people} />)
      fireEvent.contextMenu(screen.getByRole('button', { name: 'People: Alice, Bob' }))
      const menu = screen.getByRole('menu', { name: 'People' })
      expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['@Alice', '@Bob'])
      expect(within(menu).getByRole('menuitem', { name: '@Bob' })).toHaveAttribute('aria-haspopup', 'menu')
    })

    it('an empty people cell keeps the task menu', () => {
      render(<TaskRow todo={makeTodo({ id: 1 })} assignedPeople={[]} />)
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Assign people' }))
      expect(screen.getByRole('menu', { name: 'Task actions' })).toBeInTheDocument()
    })
  })

  describe('tags column', () => {
    it('muted #name text (no inline colour), whole tags while they fit, then +N; the cell names them all', () => {
      const tags = [
        { id: 1, name: 'alpha', color: '#ff0000' },
        { id: 2, name: 'beta-release-notes', color: '#222' },
      ]
      useTagStore.setState({ tags, assignedTagsMap: new Map([[1, tags]]) })
      render(<TaskRow todo={makeTodo({ id: 1, title: 'Prepare deck' })} />)
      const cell = screen.getByRole('button', { name: 'Tags: alpha, beta-release-notes' })
      expect(within(cell).getByText('#alpha').getAttribute('style')).toBeNull()
      expect(within(cell).queryByText('#beta-release-notes')).toBeNull()
      expect(within(cell).getByText('+1')).toBeInTheDocument()
    })

    it('right-click on a tag: Show tasks opens the tag’s task dialog; Edit… / Delete… act on it', () => {
      const tags = [{ id: 1, name: 'alpha', color: '#ff0000' }]
      useTagStore.setState({ tags, assignedTagsMap: new Map([[1, tags]]) })
      render(<TaskRow todo={makeTodo({ id: 1 })} />)
      fireEvent.contextMenu(screen.getByText('#alpha'))
      const menu = screen.getByRole('menu', { name: '#alpha' })
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Show tasks' }))
      expect(useUIStore.getState().taskDialog).toMatchObject({
        title: '#alpha',
        source: { kind: 'predicate', predicate: expect.objectContaining({ tags: [1] }) },
      })
      fireEvent.contextMenu(screen.getByText('#alpha'))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Edit…' }))
      expect(useUIStore.getState().entityAction).toEqual({ kind: 'tag', id: 1, action: 'edit' })
    })

    it('an empty tags cell is Add tag', () => {
      useTagStore.setState({ tags: [{ id: 1, name: 'alpha', color: '#111' }], assignedTagsMap: new Map() })
      render(<TaskRow todo={makeTodo({ id: 1 })} />)
      expect(screen.getByRole('button', { name: 'Add tag' })).toBeInTheDocument()
    })

    it('clicking the tags cell opens the lookup-or-create picker; picking a tag assigns it', () => {
      useTagStore.setState({
        tags: [{ id: 1, name: 'alpha', color: '#111' }, { id: 2, name: 'beta', color: '#222' }],
        assignedTagsMap: new Map([[1, [{ id: 1, name: 'alpha', color: '#111' }]]]),
      })
      render(<TaskRow todo={makeTodo({ id: 1 })} />)
      fireEvent.click(screen.getByRole('button', { name: 'Tags: alpha' }))
      expect(screen.getByPlaceholderText('Search tags...')).toBeInTheDocument()
      fireEvent.click(screen.getByText('beta'))
      expect(spies.assignTag).toHaveBeenCalledWith(1, 2)
    })

    it('a ghost row has no cells', () => {
      useTagStore.setState({ tags: [], assignedTagsMap: new Map() })
      render(<TaskRow todo={makeTodo({ id: 1 })} ghost />)
      expect(screen.queryByLabelText('Add tag')).not.toBeInTheDocument()
      expect(screen.queryByLabelText('Set due date')).not.toBeInTheDocument()
    })
  })

  describe('ghost mode', () => {
    // Ghost rows used to be inert: right-click was suppressed entirely and the
    // dim styling had regressed. Now the row carries data-ghosted (CSS dims it)
    // and the same right-click menu opens as on non-ghost rows. The hook stops
    // gating handlers, so menu actions actually run.
    it('marks the row with data-ghosted', () => {
      render(<TaskRow todo={makeTodo({ id: 1 })} ghost />)
      expect(getRow().getAttribute('data-ghosted')).toBe('')
    })

    it('does not mark a non-ghost row with data-ghosted', () => {
      render(<TaskRow todo={makeTodo({ id: 1 })} />)
      expect(getRow().getAttribute('data-ghosted')).toBeNull()
    })

    it('opens the same context menu on right-click as a non-ghost row', () => {
      render(<TaskRow todo={makeTodo({ id: 1, title: 'Foo' })} ghost onOpenDetail={vi.fn()} />)
      act(() => {
        fireEvent.contextMenu(getRow(), { clientX: 50, clientY: 50 })
      })
      expect(screen.getByRole('menuitem', { name: 'Open' })).toBeInTheDocument()
      expect(screen.getByRole('menuitem', { name: 'Mark complete' })).toBeInTheDocument()
      expect(screen.getByRole('menuitemcheckbox', { name: 'Focus' })).toBeInTheDocument()
      expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument()
      // A ghost row renders no pickers, so the menu leaves their items out.
      expect(screen.queryByRole('menuitem', { name: 'Assign people…' })).toBeNull()
      expect(screen.queryByRole('menuitem', { name: 'Set due date…' })).toBeNull()
    })

    it('Mark complete on a ghost row routes through bulk.toggleComplete', () => {
      render(<TaskRow todo={makeTodo({ id: 7, title: 'Foo' })} ghost />)
      act(() => {
        fireEvent.contextMenu(getRow(), { clientX: 50, clientY: 50 })
      })
      fireEvent.click(screen.getByRole('menuitem', { name: 'Mark complete' }))
      expect(spies.toggleComplete).toHaveBeenCalledWith(7)
    })
  })

  describe('hover-sync', () => {
    it('toggles data-hovered-synced when another surface sets hoveredTodoId', () => {
      render(<TaskRow todo={makeTodo({ id: 7 })} />)
      const row = getRow()
      expect(row.getAttribute('data-hovered-synced')).toBeNull()
      act(() => { useUIStore.getState().setHoveredTodoId(7) })
      expect(row.getAttribute('data-hovered-synced')).toBe('true')
      act(() => { useUIStore.getState().setHoveredTodoId(null) })
      expect(row.getAttribute('data-hovered-synced')).toBeNull()
    })

    it('writes hoveredTodoId on mouseenter and clears it on mouseleave', () => {
      render(<TaskRow todo={makeTodo({ id: 7 })} />)
      fireEvent.mouseEnter(getRow())
      expect(useUIStore.getState().hoveredTodoId).toBe(7)
      fireEvent.mouseLeave(getRow())
      expect(useUIStore.getState().hoveredTodoId).toBeNull()
    })
  })
})

describe('TaskRow — the fields its list has no column for (flair P8)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TODAY)
    resetStores()
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  const all = { notes: true, people: true, tags: true, due: true, followup: true, status: true }
  const inList = (used: typeof all, todo = makeTodo({ id: 1 })) => (
    <TaskRowColumnsContext.Provider value={createValueStore(taskRowColumns(528, undefined, used))}>
      <TaskRow todo={todo} />
    </TaskRowColumnsContext.Provider>
  )
  const cluster = () => document.querySelector('[data-row-cluster]')

  it('every field used: every cell in its column, no cluster', () => {
    render(inList(all))
    expect(cluster()).toBeNull()
    for (const name of ['Add status or notes', 'Assign people', 'Add tag', 'Set due date', 'Set follow-up', 'Set status']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
  })

  it('unused fields leave their columns for the cluster, each its empty cell; the used ones stay in their columns', () => {
    render(inList({ ...all, notes: false, tags: false, followup: false, status: false }))
    const box = cluster()!
    expect(box).not.toBeNull()
    expect(within(box as HTMLElement).getAllByRole('button').map((b) => b.getAttribute('aria-label')))
      .toEqual(['Add status or notes', 'Add tag', 'Set follow-up', 'Set status'])
    for (const name of ['Assign people', 'Set due date']) {
      const cell = screen.getByRole('button', { name })
      expect(box.contains(cell)).toBe(false)
    }
  })

  it('the cluster sits at the title’s end, left of the remaining details', () => {
    const used = { ...all, notes: false, status: false }
    render(inList(used))
    const { laidOut } = taskRowColumns(528, undefined, used)
    expect((cluster() as HTMLElement).style.right).toBe(`${8 + laidOut + 5}px`)
  })

  it('a cluster cell opens its picker: the status menu from Set status', () => {
    useStatusStore.setState({ statuses: [{ id: 2, name: 'Waiting', color: '#888', sortOrder: 1 }] as never })
    render(inList({ ...all, status: false }))
    fireEvent.click(within(cluster() as HTMLElement).getByRole('button', { name: 'Set status' }))
    expect(screen.getByText('Waiting')).toBeInTheDocument()
  })
})
