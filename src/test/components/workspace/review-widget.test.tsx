import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { DndContext } from '@dnd-kit/core'
import { WidgetBody } from '../../../components/workspace/WidgetBody'
import { CellControlsContext, type CellControlsValue } from '../../../components/workspace/cell-controls'
import { db } from '../../../data/database'
import { WidgetFaceContext } from '../../../hooks/use-widget-face'
import type { FilterExpr, Person, Status, Tag } from '../../../models'
import type { ReviewTab } from '../../../models/workspace-layout'
import { givenTasksReviewFilter, REVIEW_SWEEPS } from '../../../services/review'
import { useListWidgetStore } from '../../../stores/list-widget-store'
import { useOftenDelayedStore } from '../../../stores/often-delayed-store'
import { usePersonStore } from '../../../stores/person-store'
import { clearReviewSessions, reviewWidgetSession } from '../../../stores/review-session'
import { useSettingsStore } from '../../../stores/settings-store'
import { useStatusStore } from '../../../stores/status-store'
import { useStatusUpdateStore } from '../../../stores/status-update-store'
import { useTagStore } from '../../../stores/tag-store'
import { useTodoStore } from '../../../stores/todo-store'
import { useUIStore } from '../../../stores/ui-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { expressionsEqual, parseExpression, printExpression } from '../../../utils/filter-expression'
import type { WidgetFace } from '../../../utils/widget-face'
import {
  REVIEW_MEDIUM_MAX_HEIGHT_PX,
  REVIEW_MEDIUM_MAX_WIDTH_PX,
  REVIEW_QUEUE_FOLD_PX,
  reviewFaceFor,
  reviewQueueFolds,
} from '../../../utils/widget-face'
import { clearFilterStore, makeTodo, resetEntityStores } from '../../helpers'

/**
 * The Review widget as far as JSDOM shows it (item 12; widget feedback 2A,
 * board Review-field): no kind — one field that takes a filter expression,
 * temporary (the list widgets' store, never the layout); a click lists
 * people, tags and statuses with their open tasks, bare letters match all
 * three, picks join by `or` / `and`; a filter that doesn't read keeps the
 * last one that did; the check-in buttons while the filter names only
 * people; the live queue, its default Priority sort and a row's
 * double-click; the progress on the top line or the row's end; the faces.
 * Layout, focus and the popup's placement are the real browser's
 * (`e2e/review-widget.spec.ts`).
 */

const aisha: Person = { id: 1, name: 'Aisha', initials: 'A' }
const ben: Person = { id: 2, name: 'Ben', initials: 'B' }
const legal: Tag = { id: 1, name: 'legal', color: '#7ec4bc' }
const q4: Tag = { id: 2, name: 'q4', color: '#c8743a' }
const waiting: Status = { id: 1, name: 'Waiting', color: '#4caf50', sortOrder: 1 }
const blocked: Status = { id: 2, name: 'Blocked', color: '#e06c75', sortOrder: 2 }

function reviewTab(over: Partial<ReviewTab> = {}): ReviewTab {
  return { id: 'rv', kind: 'review', config: {}, ...over }
}

const CONTROLS: CellControlsValue = {
  cellId: 'c', tabs: [], tabId: 'rv', title: 'Review', touch: false, setMoreButton: () => undefined, menuOpen: false,
  onMore: () => {}, collapsed: false, onExpand: () => {}, claim: () => () => {},
}

let patchConfig: ReturnType<typeof vi.fn>
let patchView: ReturnType<typeof vi.fn>

const person = (id: number): FilterExpr => ({ kind: 'person', id })
const stored = () => useListWidgetStore.getState().reviewFilters.rv
const setFilter = (expression: FilterExpr | null) => act(() => {
  useListWidgetStore.getState().setReviewFilter('rv', expression ? { expression, showCompleted: false } : null)
})

beforeEach(() => {
  resetEntityStores()
  clearFilterStore()
  useTodoStore.setState({
    todos: [
      makeTodo({ id: 1, title: 'Vendor contract renewal', sortOrder: 1, statusId: 1 }),
      makeTodo({ id: 2, title: 'Q4 headcount plan', sortOrder: 2, lastFollowupAt: new Date(), statusId: 2 }),
      makeTodo({ id: 3, title: 'Onboarding checklist', sortOrder: 3 }),
      makeTodo({ id: 4, title: 'Ben’s own', sortOrder: 4, statusId: 1 }),
      makeTodo({ id: 5, title: 'Done already', sortOrder: 5, isCompleted: true }),
      makeTodo({ id: 6, title: 'Nobody’s', sortOrder: 6 }),
    ],
  })
  usePersonStore.setState({
    people: [aisha, ben],
    assignedPeopleMap: new Map([[1, [aisha]], [2, [aisha]], [3, [aisha, ben]], [4, [ben]], [5, [aisha]]]),
  })
  useTagStore.setState({ tags: [legal, q4], assignedTagsMap: new Map([[1, [legal]], [2, [q4]], [4, [legal, q4]]]) })
  useStatusStore.setState({ statuses: [waiting, blocked] })
  patchConfig = vi.fn()
  patchView = vi.fn(() => Promise.resolve())
  useWorkspaceStore.setState({ patchTabConfig: patchConfig as never, patchTabViewState: patchView as never })
})

afterEach(() => {
  cleanup()
})

/** The widget in a cell of several widgets (no top line of its own), at `face`. */
function renderAt(face: WidgetFace, tab: ReviewTab = reviewTab()) {
  return render(
    <WidgetFaceContext.Provider value={{ forced: face }}>
      <WidgetBody tab={tab} />
    </WidgetFaceContext.Provider>,
  )
}

/** The widget alone in its cell (the cell lends its controls: the widget has its own top line), at `face`. */
function renderAlone(face: WidgetFace, tab: ReviewTab = reviewTab()) {
  return render(
    <DndContext>
      <CellControlsContext.Provider value={CONTROLS}>
        <WidgetFaceContext.Provider value={{ forced: face }}>
          <WidgetBody tab={tab} />
        </WidgetFaceContext.Provider>
      </CellControlsContext.Provider>
    </DndContext>,
  )
}

const field = () => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Review filter"]')!
const options = () => [...document.querySelectorAll('[role="listbox"] [role="option"]')].map((o) => o.textContent)
const optionMatching = (re: RegExp) => [...document.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')].find((o) => re.test(o.textContent ?? ''))!
const clearBtn = () => document.querySelector<HTMLButtonElement>('button[aria-label="Clear the review filter"]')!
const btnStarting = (prefix: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '').startsWith(prefix))!
const skipBtn = () => btnStarting('Skip')
const rowIds = () => [...document.querySelectorAll('[data-review-row]')].map((r) => r.getAttribute('data-review-row'))
const type = (text: string) => fireEvent.change(field(), { target: { value: text, selectionStart: text.length } })

describe('the Review widget: nothing to review', () => {
  it('the empty state in the board’s words; Pick focuses the field and lists who or what', () => {
    renderAt('medium')
    const empty = screen.getByTestId('review-empty')
    expect(empty).toHaveTextContent('Pick who or what to review')
    expect(empty).toHaveTextContent('Type @person, #tag, !status or any filter.')
    expect(field()).toHaveAttribute('placeholder', 'Who or what to review…')
    expect(screen.queryByTestId('review-widget-progress')).toBeNull()
    fireEvent.click(within(empty).getByRole('button', { name: 'Pick' }))
    expect(field()).toHaveFocus()
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })

  it('no kind to choose: no Review by menu', () => {
    renderAt('medium')
    expect(screen.queryByTestId('review-by')).toBeNull()
    expect(screen.queryByRole('button', { name: /Review by/ })).toBeNull()
  })

  it('a tab an earlier build stored with a kind or a pick opens without error, nothing to review', () => {
    renderAt('medium', reviewTab({ config: { by: 'status', pick: { kind: 'tag', id: 1 } } as never }))
    expect(screen.getByTestId('review-empty')).toHaveTextContent('Pick who or what to review')
    expect(stored()).toBeUndefined()
  })
})

describe('the Review widget: its field', () => {
  it('a click lists the sweeps with tasks, then people, tags and statuses under their headings, each with its open tasks, the most counted first', () => {
    renderAt('medium')
    fireEvent.click(field())
    const list = screen.getByRole('listbox')
    expect(list).toHaveTextContent(/^Sweeps.*People.*Tags.*Status/)
    expect(options()).toEqual([
      'No person1',
      'AAisha3', 'BBen2', 'legal2', 'q42', 'Waiting2', 'Blocked1',
    ])
  })

  it('a click on a row adds it; picks combine as chips do: a second person joins with or, a tag narrows both', () => {
    renderAt('large')
    fireEvent.click(field())
    fireEvent.mouseDown(optionMatching(/Aisha/))
    expect(field()).toHaveValue('@Aisha ')
    expect(stored()).toEqual({ expression: person(1), showCompleted: false })
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    fireEvent.click(field())
    fireEvent.mouseDown(optionMatching(/Ben/))
    expect(field()).toHaveValue('@Aisha or @Ben ')
    expect(stored()?.expression).toEqual({ kind: 'or', items: [person(1), person(2)] })
    expect(rowIds().sort()).toEqual(['1', '2', '3', '4'])
    // The third pick, a tag: (Aisha or Ben) and legal — not Aisha, or Ben's legal tasks (F1).
    fireEvent.click(field())
    fireEvent.mouseDown(optionMatching(/legal/))
    expect(field()).toHaveValue('(@Aisha or @Ben) and #legal ')
    expect(stored()?.expression).toEqual({ kind: 'and', items: [{ kind: 'or', items: [person(1), person(2)] }, { kind: 'tag', id: 1 }] })
    expect(rowIds().sort()).toEqual(['1', '4'])
    // A second tag joins the first: (Aisha or Ben) and (legal or q4).
    fireEvent.click(field())
    fireEvent.mouseDown(optionMatching(/q4/))
    expect(field()).toHaveValue('(@Aisha or @Ben) and (#legal or #q4) ')
    expect(rowIds().sort()).toEqual(['1', '2', '4'])
  })

  it('two people of one name: a click on the second reviews the second (cr34 F10)', () => {
    const alex1: Person = { id: 7, name: 'Alex', initials: 'A' }
    const alex2: Person = { id: 8, name: 'Alex', initials: 'A' }
    usePersonStore.setState({ people: [alex1, alex2], assignedPeopleMap: new Map([[1, [alex1]], [3, [alex2]], [4, [alex2]]]) })
    renderAt('large')
    fireEvent.click(field())
    const alexes = screen.getAllByRole('option', { name: /Alex/ })
    expect(alexes).toHaveLength(2)
    // The most counted first: the second Alex (two open tasks) leads.
    expect(alexes.map((o) => o.textContent)).toEqual(['AAlex2', 'AAlex1'])
    fireEvent.mouseDown(alexes[0] as HTMLElement)
    expect(field()).toHaveValue('@Alex ')
    expect(stored()?.expression).toEqual(person(8))
    expect(rowIds().sort()).toEqual(['3', '4'])
    // The text emptied (which writes nothing), then the other Alex picked: the filter switches to that one.
    type('')
    fireEvent.click(field())
    fireEvent.mouseDown(screen.getAllByRole('option', { name: /Alex/ })[1] as HTMLElement)
    expect(stored()?.expression).toEqual(person(7))
    expect(rowIds()).toEqual(['1'])
  })

  it('a review takes open tasks only: `done` and a Completed date are refused, saying so, and change nothing (F6)', () => {
    renderAt('large')
    setFilter(person(2))
    type('done')
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(screen.getByTestId('review-field-error')).toHaveTextContent('done has no say here')
    expect(stored()?.expression).toEqual(person(2))
    type('@Ben and completed this week')
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(screen.getByTestId('review-field-error')).toHaveTextContent('Leave completed out')
    expect(stored()?.expression).toEqual(person(2))
    expect(rowIds().sort()).toEqual(['3', '4'])
  })

  it('a filter that narrows by nothing (a jump from such a list): the field says Every open task, with its × (F12)', () => {
    renderAt('large')
    setFilter({ kind: 'and', items: [] })
    expect(field()).toHaveValue('')
    expect(screen.getByTestId('review-field-pills')).toHaveTextContent(/^Every open task$/)
    expect(field()).toHaveAccessibleDescription('Every open task')
    expect(rowIds().sort()).toEqual(['1', '2', '3', '4', '6'])
    // A focus and a blur keep it (the empty text is that filter's own).
    fireEvent.focus(field())
    expect(screen.queryByTestId('review-field-pills')).toBeNull()
    expect(field()).toHaveAttribute('placeholder', 'Who or what to review…')
    fireEvent.blur(field())
    expect(stored()?.expression).toEqual({ kind: 'and', items: [] })
    fireEvent.click(clearBtn())
    expect(stored()).toBeUndefined()
    expect(screen.getByTestId('review-empty')).toHaveTextContent('Pick who or what to review')
    expect(clearBtn()).toBeDisabled()
  })

  it('a review of given tasks (the task dialog’s Review): those still open, the field naming where they were listed', () => {
    renderAt('large')
    act(() => useListWidgetStore.getState().setReviewFilter('rv', givenTasksReviewFilter([3, 5, 1], 'Late · Tue')))
    expect(rowIds().sort()).toEqual(['1', '3'])
    expect(screen.getByTestId('review-field-pills')).toHaveTextContent(/^Tasks from “Late · Tue”$/)
    expect(field()).toHaveAccessibleDescription('Tasks from “Late · Tue”')
    // A focus and a blur keep it; a typed filter replaces it.
    fireEvent.focus(field())
    fireEvent.blur(field())
    expect(stored()?.tasks).toEqual({ ids: [3, 5, 1], name: 'Late · Tue' })
    fireEvent.focus(field())
    type('@Ben ')
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(stored()).toEqual({ expression: person(2), showCompleted: false })
  })

  it('bare letters match people, tags and statuses at once; ⏎ takes the first', () => {
    renderAt('medium')
    fireEvent.focus(field())
    type('b')
    expect(options()).toEqual(['BBen2', 'Blocked1'])
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(field()).toHaveValue('@Ben ')
    expect(stored()).toEqual({ expression: person(2), showCompleted: false })
    expect(screen.getByTestId('review-card-title')).toHaveValue('Onboarding checklist')
  })

  it('a typed expression is written on ⏎; the queue follows it', () => {
    renderAt('large')
    fireEvent.focus(field())
    type('#legal or !Blocked')
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(stored()?.expression).toEqual({ kind: 'or', items: [{ kind: 'tag', id: 1 }, { kind: 'status', id: 2 }] })
    expect(rowIds().sort()).toEqual(['1', '2', '4'])
  })

  it('a filter that doesn’t read: its error under the field, the queue keeps the last that read, Esc puts its text back', () => {
    renderAt('large')
    setFilter(person(2))
    expect(field()).toHaveValue('@Ben')
    type('@Ben and')
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(screen.getByTestId('review-field-error')).toBeInTheDocument()
    expect(field()).toHaveAttribute('aria-invalid', 'true')
    expect(stored()?.expression).toEqual(person(2))
    expect(rowIds().sort()).toEqual(['3', '4'])
    fireEvent.keyDown(field(), { key: 'Escape' })
    expect(field()).toHaveValue('@Ben')
    expect(screen.queryByTestId('review-field-error')).toBeNull()
  })

  it('× clears the field and the filter', () => {
    renderAt('medium')
    setFilter(person(1))
    fireEvent.click(clearBtn())
    expect(field()).toHaveValue('')
    expect(stored()).toBeUndefined()
    expect(screen.getByTestId('review-empty')).toHaveTextContent('Pick who or what to review')
  })

  it('the filter changing from elsewhere (a Review button’s jump) shows in the field', () => {
    renderAt('medium')
    setFilter({ kind: 'and', items: [person(1), { kind: 'status', id: 1 }] })
    expect(field()).toHaveValue('@Aisha and !Waiting')
  })

  it('the filter is temporary: nothing is written to the layout — no config, no view state', () => {
    renderAt('medium')
    fireEvent.click(field())
    fireEvent.mouseDown(optionMatching(/Aisha/))
    fireEvent.click(skipBtn())
    fireEvent.click(clearBtn())
    expect(patchConfig).not.toHaveBeenCalled()
    expect(patchView).not.toHaveBeenCalled()
  })

  it('reads no table: mounting, typing and picking stay in the stores', () => {
    const tables = [db.people, db.statuses, db.tags, db.todos, db.listDefinitions, db.layouts] as const
    const methods = ['toArray', 'where', 'get', 'count', 'each', 'bulkGet', 'orderBy'] as const
    const spies = tables.flatMap((t) => methods.map((m) => vi.spyOn(t as unknown as Record<string, () => unknown>, m)))
    renderAt('small')
    cleanup()
    renderAt('medium')
    fireEvent.focus(field())
    type('ai')
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(stored()?.expression).toEqual(person(1))
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })
})

describe('the Review widget: the check-in buttons', () => {
  it('only while the filter names only people', () => {
    renderAt('large')
    expect(screen.queryByRole('button', { name: 'Check-in' })).toBeNull()
    setFilter(person(1))
    expect(screen.getByRole('button', { name: 'Check-in' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Paste reply' })).toBeInTheDocument()
    setFilter({ kind: 'or', items: [person(1), person(2)] })
    expect(screen.getByRole('button', { name: 'Check-in' })).toBeInTheDocument()
    setFilter({ kind: 'and', items: [person(1), { kind: 'tag', id: 1 }] })
    expect(screen.queryByRole('button', { name: 'Check-in' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Paste reply' })).toBeNull()
  })

  it('one person: Paste reply opens the reply import for them', () => {
    const openCheckinImport = vi.fn()
    useUIStore.setState({ openCheckinImport })
    renderAt('large')
    setFilter(person(2))
    fireEvent.click(screen.getByRole('button', { name: 'Paste reply' }))
    expect(openCheckinImport).toHaveBeenCalledWith({ personId: 2 })
  })

  it('one person: Check-in opens the check-in dialog for them; nothing is copied or sent', () => {
    const openCheckinDialog = vi.fn()
    useUIStore.setState({ openCheckinDialog })
    renderAt('large')
    setFilter(person(2))
    const button = screen.getByRole('button', { name: 'Check-in' })
    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
    fireEvent.click(button)
    expect(openCheckinDialog).toHaveBeenCalledWith([2])
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('several: Check-in opens the dialog for all of them (no menu), the first selected there; Paste reply opens the import (the reply names its person)', () => {
    const openCheckinDialog = vi.fn()
    const openCheckinImport = vi.fn()
    useUIStore.setState({ openCheckinDialog, openCheckinImport })
    renderAt('large')
    setFilter({ kind: 'or', items: [person(1), person(2)] })
    fireEvent.click(screen.getByRole('button', { name: 'Check-in' }))
    expect(openCheckinDialog).toHaveBeenCalledWith([1, 2])
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Paste reply' }))
    expect(openCheckinImport).toHaveBeenCalledWith(undefined)
  })
})

describe('the Review widget: the progress and its faces', () => {
  it('no place in the queue (`k of N`) at any face; once every task has a mark the large face says all reviewed', () => {
    const { unmount } = renderAt('medium')
    setFilter(person(1))
    expect(document.querySelector('[data-review-widget]')).not.toHaveTextContent(/\d+ of \d+/)
    unmount()
    renderAlone('large')
    expect(document.querySelector('[data-review-widget]')).not.toHaveTextContent(/\d+ of \d+/)
    for (let i = 0; i < 3; i++) fireEvent.click(skipBtn())
    expect(screen.getByTestId('review-widget-progress')).toHaveTextContent(/^All 3 reviewed · 1 followed up$/)
  })

  it('alone in its cell: a top line — Review, the progress, then the field’s row under it', () => {
    renderAlone('large')
    const top = document.querySelector<HTMLElement>('[data-widget-top-line]')!
    expect(within(top).getByTestId('top-line-name')).toHaveTextContent('Review')
    expect(screen.queryByTestId('review-widget-progress')).toBeNull()
    setFilter(person(1))
    expect(within(top).getByTestId('review-widget-progress')).toHaveTextContent(/^2 left · 1 followed up$/)
    const row = document.querySelector<HTMLElement>('[data-prompt-row]')!
    expect(within(row).queryByTestId('review-widget-progress')).toBeNull()
    expect(top.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('in a cell of several widgets: no top line — the field’s row is first and ends with the progress', () => {
    renderAt('large')
    setFilter(person(1))
    expect(document.querySelector('[data-widget-top-line]')).toBeNull()
    const host = document.querySelector<HTMLElement>('[data-review-widget]')!
    const row = document.querySelector<HTMLElement>('[data-prompt-row]')!
    expect(host.firstElementChild).toBe(row)
    expect(within(row).getByTestId('review-widget-progress')).toHaveTextContent(/^2 left · 1 followed up$/)
  })

  it('medium face: the first open task, how many are left and followed up and the update line', () => {
    renderAt('medium')
    setFilter(person(1))
    expect(screen.getByTestId('review-widget-progress')).toHaveTextContent(/^2 left · 1 followed up$/)
    expect(screen.getByTestId('review-card-title')).toBeInTheDocument()
    expect(screen.getByLabelText('Status update · today')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Open card/ })).toBeInTheDocument()
    expect(document.querySelectorAll('[data-review-row]')).toHaveLength(0)
  })

  it('small face: `Review · Pick who or what` with no filter — no field; then the filter, how many are left and followed up', () => {
    renderAt('small')
    expect(screen.getByTestId('review-small-face')).toHaveTextContent('Review · Pick who or what')
    expect(screen.queryByTestId('review-small-caption')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    setFilter(person(1))
    expect(screen.getByTestId('review-small-face')).toHaveTextContent('Review · @Aisha')
    expect(screen.getByTestId('review-small-caption')).toHaveTextContent('2 left · 1 followed up')
    setFilter({ kind: 'or', items: [person(1), person(2)] })
    expect(screen.getByTestId('review-small-face')).toHaveTextContent('Review · @Aisha or @Ben')
    expect(screen.getByTestId('review-small-caption')).toHaveTextContent('3 left · 1 followed up')
  })

  it('large face: the rail, sorted by Priority unless the tab stores a sort, ✓ on a task followed up today', () => {
    renderAt('large')
    setFilter(person(1))
    const rail = screen.getByRole('navigation', { name: 'Review queue: @Aisha' })
    expect(rail.querySelectorAll('[data-review-row]')).toHaveLength(3)
    expect(rail.querySelector('[data-review-row="2"]')).toHaveAttribute('data-mark', 'done')
    expect(screen.getByTestId('review-sort')).toHaveTextContent('Sort: Priority')
    expect(patchView).not.toHaveBeenCalled()
  })

  it('a double-click on a rail row opens the task in its editor; a single click shows its card', () => {
    const openEditPopup = vi.fn()
    useUIStore.setState({ openEditPopup })
    renderAt('large')
    setFilter(person(1))
    const row = document.querySelector<HTMLElement>('[data-review-row="3"]')!
    fireEvent.click(row)
    expect(screen.getByTestId('review-card-title')).toHaveValue('Onboarding checklist')
    expect(openEditPopup).not.toHaveBeenCalled()
    fireEvent.doubleClick(row)
    expect(openEditPopup).toHaveBeenCalledWith(3)
  })

  it('a right-click on a rail row opens the task menu for that task, without picking the row', () => {
    const openEditPopup = vi.fn()
    useUIStore.setState({ openEditPopup })
    const toggleComplete = vi.fn(async () => {})
    useTodoStore.setState({ toggleComplete })
    renderAt('large')
    setFilter(person(1))
    const title = (screen.getByTestId('review-card-title') as HTMLInputElement).value
    fireEvent.contextMenu(document.querySelector<HTMLElement>('[data-review-row="3"]')!, { button: 2, clientX: 40, clientY: 60 })
    const menu = screen.getByRole('menu', { name: 'Task actions' })
    expect(screen.getByTestId('review-card-title')).toHaveValue(title)
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Open' }))
    expect(openEditPopup).toHaveBeenCalledWith(3)
    expect(screen.queryByRole('menu', { name: 'Task actions' })).toBeNull()
    // One task only, never the selection.
    useUIStore.setState({ selectedTodoIds: new Set([1, 2, 3]) })
    fireEvent.contextMenu(document.querySelector<HTMLElement>('[data-review-row="3"]')!, { button: 2 })
    fireEvent.click(within(screen.getByRole('menu', { name: 'Task actions' })).getByRole('menuitem', { name: 'Mark complete' }))
    expect(toggleComplete).toHaveBeenCalledWith(3)
  })

  it('a right-click on the card’s title row opens the task menu; in the title field the browser keeps its own', () => {
    renderAt('large')
    setFilter(person(1))
    const titleField = screen.getByTestId('review-card-title')
    const id = Number(titleField.closest('[data-review-card]')?.getAttribute('data-review-card'))
    expect(fireEvent.contextMenu(titleField, { button: 2 })).toBe(true)
    expect(screen.queryByRole('menu', { name: 'Task actions' })).toBeNull()
    fireEvent.contextMenu(document.querySelector<HTMLElement>(`[data-review-card="${id}"] [data-task-meta]`)!, { button: 2 })
    expect(screen.getByRole('menu', { name: 'Task actions' })).toBeInTheDocument()
  })

  it('medium face: a right-click on the title row opens the task menu', () => {
    renderAt('medium')
    setFilter(person(1))
    const card = document.querySelector<HTMLElement>('[data-review-face="medium"]')!
    fireEvent.contextMenu(card.querySelector<HTMLElement>('input[type="checkbox"]')!, { button: 2 })
    expect(screen.getByRole('menu', { name: 'Task actions' })).toBeInTheDocument()
  })

  it('at rest each term of the filter is a pill with its own ×, which takes that term out', () => {
    renderAt('large')
    setFilter({ kind: 'and', items: [{ kind: 'or', items: [person(1), person(2)] }, { kind: 'not', item: { kind: 'priority', value: 'urgent' } }] })
    const pills = () => [...document.querySelectorAll('[data-review-pill]')].map((el) => el.getAttribute('data-review-pill'))
    expect(pills()).toEqual(['@Aisha', '@Ben', '/urgent'])
    expect(screen.getByTestId('review-field-pills').textContent).toBe('(@Aisha or @Ben) and not /urgent')
    expect(document.querySelector('[data-review-pill="/urgent"]')).toHaveAttribute('data-tint', 'urgent')
    // The `not` goes with its term; a group left with one term loses its parentheses.
    fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-label="Remove /urgent"]')!)
    expect(useListWidgetStore.getState().reviewFilters.rv?.expression).toEqual({ kind: 'or', items: [person(1), person(2)] })
    fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-label="Remove @Aisha"]')!)
    expect(useListWidgetStore.getState().reviewFilters.rv?.expression).toEqual(person(2))
    expect(pills()).toEqual(['@Ben'])
    // Focused, the field is its text: no pills.
    fireEvent.focus(field())
    expect(pills()).toEqual([])
    fireEvent.blur(field())
    fireEvent.click(document.querySelector<HTMLButtonElement>('button[aria-label="Remove @Ben"]')!)
    expect(useListWidgetStore.getState().reviewFilters.rv).toBeUndefined()
  })

  it('a rail row’s box is a checkbox beside the row: it completes the task and doesn’t pick the row', () => {
    const toggleComplete = vi.fn(async () => {})
    useTodoStore.setState({ toggleComplete })
    renderAt('large')
    setFilter(person(1))
    const title = (screen.getByTestId('review-card-title') as HTMLInputElement).value
    const box = screen.getByRole('checkbox', { name: 'Mark “Onboarding checklist” complete' })
    // Not inside the row's button (a button can't hold a checkbox).
    expect(box.closest('[data-review-row]')).toBeNull()
    expect(box.closest('li')?.querySelector('[data-review-row="3"]')).not.toBeNull()
    fireEvent.click(box)
    expect(toggleComplete).toHaveBeenCalledWith(3)
    expect(screen.getByTestId('review-card-title')).toHaveValue(title ?? '')
  })
})

describe('the Review widget: the queue and where it stands', () => {
  it('the live queue: a task leaving the filter leaves it; the current one stays until the review moves on', () => {
    renderAt('medium', reviewTab({ viewState: { sort: 'queue' } }))
    setFilter(person(1))
    const session = reviewWidgetSession('rv')
    fireEvent.click(skipBtn())
    expect(screen.getByTestId('review-card-title')).toHaveValue('Q4 headcount plan')
    act(() => {
      usePersonStore.setState({ assignedPeopleMap: new Map([[1, [aisha]], [2, [ben]], [3, [ben]], [4, [ben]]]) })
    })
    expect(screen.getByTestId('review-card-title')).toHaveValue('Q4 headcount plan')
    expect(session.getState().order).toEqual([1, 2])
    expect(session.getState().index).toBe(1)
    fireEvent.click(btnStarting('Back'))
    expect(screen.getByTestId('review-card-title')).toHaveValue('Vendor contract renewal')
    expect(session.getState().order).toEqual([1])
  })

  it('the place and the – marks last as long as the filter: cleared, the next review starts over', () => {
    renderAt('large', reviewTab({ viewState: { sort: 'queue' } }))
    setFilter(person(1))
    fireEvent.click(skipBtn())
    expect(reviewWidgetSession('rv').getState().marks).toEqual({ 1: 'skipped' })
    setFilter(null)
    expect(reviewWidgetSession('rv').getState().marks).toEqual({})
    expect(reviewWidgetSession('rv').getState().order).toEqual([])
    setFilter(person(1))
    expect(screen.getByTestId('review-card-title')).toHaveValue('Vendor contract renewal')
    expect(document.querySelector('[data-review-row="1"]')).not.toHaveAttribute('data-mark')
    expect(patchView).not.toHaveBeenCalled()
  })

  it('a different filter (a jump onto a review in progress) starts over: the first card, no – marks (F2)', () => {
    renderAt('large', reviewTab({ viewState: { sort: 'queue' } }))
    setFilter(person(1))
    fireEvent.click(skipBtn())
    fireEvent.click(skipBtn())
    expect(screen.getByTestId('review-card-title')).toHaveValue('Onboarding checklist')
    // Review #legal tasks: tasks 1 and 4 — task 1 was skipped under the old filter, task 3 was its card.
    setFilter({ kind: 'tag', id: 1 })
    const session = reviewWidgetSession('rv').getState()
    expect(session).toMatchObject({ order: [1, 4], index: 0, marks: {} })
    expect(screen.getByTestId('review-card-title')).toHaveValue('Vendor contract renewal')
    expect(document.querySelector('[data-review-row="1"]')).not.toHaveAttribute('data-mark')
    // Ben's tasks share task 3 with the first review: still from the top.
    fireEvent.click(skipBtn())
    setFilter(person(2))
    expect(reviewWidgetSession('rv').getState()).toMatchObject({ order: [3, 4], index: 0, marks: {} })
  })

  it('the same filter sent again resumes where it stood, with its – marks; text typed for a task stays (F2)', () => {
    renderAt('large', reviewTab({ viewState: { sort: 'queue' } }))
    setFilter(person(1))
    fireEvent.click(skipBtn())
    act(() => reviewWidgetSession('rv').getState().setDraft(2, 'Waiting on legal'))
    // Review with Aisha, again: a new filter object, the same filter.
    setFilter(person(1))
    expect(reviewWidgetSession('rv').getState()).toMatchObject({ order: [1, 2, 3], index: 1, marks: { 1: 'skipped' }, drafts: { 2: 'Waiting on legal' } })
    expect(screen.getByTestId('review-card-title')).toHaveValue('Q4 headcount plan')
    expect(document.querySelector('[data-review-row="1"]')).toHaveAttribute('data-mark', 'skipped')
  })

  it('a review closed and opened again (the popup review) resumes under the same filter and starts over under another (F2)', () => {
    const first = renderAt('medium', reviewTab({ viewState: { sort: 'queue' } }))
    setFilter(person(1))
    fireEvent.click(skipBtn())
    first.unmount()
    renderAt('medium', reviewTab({ viewState: { sort: 'queue' } }))
    expect(screen.getByTestId('review-card-title')).toHaveValue('Q4 headcount plan')
    expect(reviewWidgetSession('rv').getState().marks).toEqual({ 1: 'skipped' })
    cleanup()
    // Another Review button while it is closed: the next opening is a new review.
    setFilter({ kind: 'tag', id: 1 })
    renderAt('medium', reviewTab({ viewState: { sort: 'queue' } }))
    expect(screen.getByTestId('review-card-title')).toHaveValue('Vendor contract renewal')
    expect(reviewWidgetSession('rv').getState()).toMatchObject({ order: [1, 4], index: 0, marks: {} })
  })

  it('the rail keeps its order when a task leaves: only a picked sort re-sorts (F3)', () => {
    useTodoStore.setState({
      todos: [
        makeTodo({ id: 1, title: 'Vendor contract renewal', sortOrder: 1, dueDate: new Date(2030, 0, 1) }),
        makeTodo({ id: 2, title: 'Q4 headcount plan', sortOrder: 2, dueDate: new Date(2030, 0, 2) }),
        makeTodo({ id: 3, title: 'Onboarding checklist', sortOrder: 3, dueDate: new Date(2030, 0, 3) }),
        makeTodo({ id: 7, title: 'Budget review', sortOrder: 7, dueDate: new Date(2030, 0, 4) }),
      ],
    })
    usePersonStore.setState({ assignedPeopleMap: new Map([[1, [aisha]], [2, [aisha]], [3, [aisha]], [7, [aisha]]]) })
    renderAt('large', reviewTab({ viewState: { sort: 'due' } }))
    setFilter(person(1))
    expect(rowIds()).toEqual(['1', '2', '3', '7'])
    // The current card's due date moved after every other task's: the rail stays as it is.
    const later = (id: number, dueDate: Date) => act(() => {
      useTodoStore.setState({ todos: useTodoStore.getState().todos.map((t) => (t.id === id ? { ...t, dueDate } : t)) })
    })
    later(1, new Date(2030, 0, 9))
    expect(rowIds()).toEqual(['1', '2', '3', '7'])
    // A task leaves the queue (completed from its checkbox): the others keep their places, the card its place.
    act(() => {
      useTodoStore.setState({ todos: useTodoStore.getState().todos.map((t) => (t.id === 7 ? { ...t, isCompleted: true } : t)) })
    })
    expect(rowIds()).toEqual(['1', '2', '3'])
    expect(screen.getByTestId('review-card-title')).toHaveValue('Vendor contract renewal')
    fireEvent.click(screen.getByRole('button', { name: /^Skip/ }))
    expect(screen.getByTestId('review-card-title')).toHaveValue('Q4 headcount plan')
    // A task that joins takes its sorted place among them (after task 3, by its due date).
    act(() => {
      useTodoStore.setState({ todos: [...useTodoStore.getState().todos, makeTodo({ id: 8, title: 'New one', sortOrder: 8, dueDate: new Date(2030, 0, 5) })] })
      usePersonStore.setState({ assignedPeopleMap: new Map([[1, [aisha]], [2, [aisha]], [3, [aisha]], [8, [aisha]]]) })
    })
    expect(rowIds()).toEqual(['1', '2', '3', '8'])
    // Picking a sort takes the order again from the tasks as they are.
    fireEvent.click(screen.getByTestId('review-sort'))
    fireEvent.click(within(screen.getByRole('menu', { name: 'Sort the queue' })).getByRole('menuitemradio', { name: 'Title' }))
    fireEvent.click(screen.getByTestId('review-sort'))
    fireEvent.click(within(screen.getByRole('menu', { name: 'Sort the queue' })).getByRole('menuitemradio', { name: 'Due' }))
    expect(rowIds()).toEqual(['2', '3', '8', '1'])
  })

  it('`N followed up` counts a task followed up here after it left the queue, and an undo takes it back (U8)', () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    renderAlone('large', reviewTab({ viewState: { sort: 'queue' } }))
    // Follow-ups due: the next follow-up today or earlier. Tasks 1 and 3 are; a follow-up moves the date on.
    const due = new Date(2020, 0, 1)
    act(() => {
      useTodoStore.setState({ todos: useTodoStore.getState().todos.map((t) => (t.id === 1 || t.id === 3 ? { ...t, nextFollowupAt: due } : t)) })
    })
    setFilter({ kind: 'date', field: 'followup', match: { match: 'range', start: null, end: { kind: 'offset', days: 0 } } })
    expect(rowIds()).toEqual(['1', '3'])
    expect(screen.getByTestId('review-widget-progress')).toHaveTextContent(/^2 left · 0 followed up$/)
    const followUp = (id: number) => act(() => {
      reviewWidgetSession('rv').getState().mark(id, 'done')
      reviewWidgetSession('rv').getState().next()
      useTodoStore.setState({ todos: useTodoStore.getState().todos.map((t) => (t.id === id ? { ...t, lastFollowupAt: new Date(), nextFollowupAt: tomorrow } : t)) })
    })
    followUp(1)
    expect(rowIds()).toEqual(['3'])
    expect(screen.getByTestId('review-widget-progress')).toHaveTextContent(/^1 left · 1 followed up$/)
    // The last one too: nothing left in the queue, the count still there.
    followUp(3)
    act(() => reviewWidgetSession('rv').getState().go(0))
    expect(screen.getByTestId('review-widget-progress')).toHaveTextContent(/2 followed up$/)
    // Undone: task 1 is due again, back in the queue and not counted.
    act(() => {
      useTodoStore.setState({ todos: useTodoStore.getState().todos.map((t) => (t.id === 1 ? { ...t, lastFollowupAt: undefined, nextFollowupAt: due } : t)) })
    })
    expect(screen.getByTestId('review-widget-progress')).toHaveTextContent(/1 followed up$/)
    // Skipped after the undo, it shows its – (F8 / U7).
    const row = document.querySelector<HTMLElement>('[data-review-row="1"]')!
    fireEvent.click(row)
    fireEvent.click(screen.getByRole('button', { name: /^Skip/ }))
    expect(document.querySelector('[data-review-row="1"]')).toHaveAttribute('data-mark', 'skipped')
  })

  it('completing a task from its rail checkbox moves the focus to the checkbox of the row in its place (U9)', () => {
    renderAt('large', reviewTab({ viewState: { sort: 'queue' } }))
    setFilter(person(1))
    const box = (id: number) => document.querySelector<HTMLInputElement>(`[data-review-row-check="${id}"]`)!
    const complete = (id: number) => act(() => {
      box(id).focus()
      fireEvent.click(box(id))
      useTodoStore.setState({ todos: useTodoStore.getState().todos.map((t) => (t.id === id ? { ...t, isCompleted: true } : t)) })
    })
    useTodoStore.setState({ toggleComplete: vi.fn(async () => {}) })
    // Task 2 (not the current card) leaves the queue: the focus goes to task 3's checkbox, now in its place.
    complete(2)
    expect(rowIds()).toEqual(['1', '3'])
    expect(box(3)).toHaveFocus()
    // The last row: the focus goes to the row now last.
    complete(3)
    expect(rowIds()).toEqual(['1'])
    expect(box(1)).toHaveFocus()
    // The current card stays, checked, until the review moves on: the focus stays on its row.
    complete(1)
    expect(rowIds()).toEqual(['1'])
    expect(box(1)).toBeChecked()
    expect(box(1).closest('li')).toContainElement(document.activeElement as HTMLElement)
  })

  it('a data replace: nothing left to review, and text typed for a task doesn’t show on the task that has its id now (M5)', async () => {
    renderAt('large', reviewTab({ viewState: { sort: 'queue' } }))
    setFilter(person(1))
    fireEvent.click(screen.getByRole('button', { name: /^Skip/ }))
    const update = () => screen.getByLabelText<HTMLInputElement>('Status update · today')
    fireEvent.change(update(), { target: { value: 'typed for the old task 2' } })
    expect(reviewWidgetSession('rv').getState().drafts).toEqual({ 2: 'typed for the old task 2' })
    // What a data replace resets (`refresh-all`), then the stores hold the new data: task 2 is another task.
    act(() => {
      useListWidgetStore.getState().resetForReplacedData()
      clearReviewSessions()
      useTodoStore.setState({ todos: [makeTodo({ id: 2, title: 'Another task with id 2', sortOrder: 1 })] })
      usePersonStore.setState({ assignedPeopleMap: new Map([[2, [aisha]]]) })
    })
    expect(stored()).toBeUndefined()
    expect(screen.getByTestId('review-empty')).toHaveTextContent('Pick who or what to review')
    expect(field()).toHaveValue('')
    setFilter(person(1))
    expect(screen.getByTestId('review-card-title')).toHaveValue('Another task with id 2')
    expect(update()).toHaveValue('')
    expect(reviewWidgetSession('rv').getState()).toMatchObject({ order: [2], index: 0, marks: {}, drafts: {}, nextDrafts: {} })
  })

  it('only the rail’s sort is view state, saved at once', () => {
    renderAt('large')
    setFilter(person(1))
    fireEvent.click(screen.getByTestId('review-sort'))
    fireEvent.click(within(screen.getByRole('menu', { name: 'Sort the queue' })).getByRole('menuitemradio', { name: 'Title' }))
    expect(patchView).toHaveBeenCalledTimes(1)
    expect(patchView).toHaveBeenCalledWith('rv', 'review', { sort: 'title' })
  })

  it('opens with the stored sort; a place an earlier build saved is ignored', () => {
    renderAt('large', reviewTab({ viewState: { sort: 'title', currentId: 3, skipped: { day: '2000-01-01', ids: [1] } } as never }))
    setFilter(person(1))
    expect(screen.getByTestId('review-sort')).toHaveTextContent('Sort: Title')
    expect(screen.getByTestId('review-card-title')).toHaveValue('Onboarding checklist')
    expect(document.querySelector('[data-review-row="1"]')).not.toHaveAttribute('data-mark')
    expect(patchView).not.toHaveBeenCalled()
  })

  it('a filter with no open tasks here says so', () => {
    usePersonStore.setState({ assignedPeopleMap: new Map() })
    renderAt('medium')
    setFilter({ kind: 'or', items: [person(1), person(2)] })
    expect(screen.getByTestId('review-empty')).toHaveTextContent('Nothing to review: no open tasks match this filter here.')
  })
})

describe('the Review widget: sweeps and the footer', () => {
  const daysFromNow = (n: number) => {
    const d = new Date()
    d.setDate(d.getDate() + n)
    return d
  }
  /** Tasks in each sweep: 1 Forgotten, 2, 3 and 4 needing attention, 6 often delayed, 3 and 6 with no person. */
  const seedSweeps = () => act(() => {
    useSettingsStore.setState({ staleAfterDays: 30, urgentDueWithinDays: 3 })
    useTodoStore.setState({
      todos: [
        makeTodo({ id: 1, title: 'Untouched, undated', modifiedAt: daysFromNow(-60) }),
        makeTodo({ id: 2, title: 'Due soon, untouched', dueDate: daysFromNow(1), modifiedAt: daysFromNow(-60) }),
        makeTodo({ id: 3, title: 'Follow-up late, touched', nextFollowupAt: daysFromNow(-1) }),
        makeTodo({ id: 4, title: 'Due soon, touched', dueDate: daysFromNow(2) }),
        makeTodo({ id: 5, title: 'Done, untouched', modifiedAt: daysFromNow(-60), isCompleted: true }),
        makeTodo({ id: 6, title: 'Due later', dueDate: daysFromNow(20) }),
      ],
    })
    usePersonStore.setState({ assignedPeopleMap: new Map([[1, [aisha]], [2, [aisha]], [4, [ben]], [5, [ben]]]) })
    useOftenDelayedStore.getState().publish(new Map([[6, { count: 3, since: daysFromNow(-20) }]]))
  })
  const sweepCounts = () => Object.fromEntries([...document.querySelectorAll('[data-sweep]')].map((o) => [o.getAttribute('data-sweep'), o.textContent]))

  it('the sweeps lead the empty field’s list, each counted as its queue would be, Settings read live', () => {
    seedSweeps()
    renderAt('medium')
    fireEvent.click(field())
    expect(sweepCounts()).toEqual({ forgotten: 'Forgotten1', attention: 'Needs attention3', oftenDelayed: 'Often delayed1', unassigned: 'No person2' })
    // Stale after off: nothing is stale, so nothing is Forgotten, and a sweep with no tasks isn't listed.
    act(() => useSettingsStore.setState({ staleAfterDays: 0 }))
    expect(sweepCounts()).toEqual({ attention: 'Needs attention3', oftenDelayed: 'Often delayed1', unassigned: 'No person2' })
    // No task often delayed any more.
    act(() => useOftenDelayedStore.getState().publish(new Map()))
    expect(sweepCounts()).toEqual({ attention: 'Needs attention3', unassigned: 'No person2' })
    // A narrower due-soon range: task 4 (due in 2 days) is no longer soon.
    act(() => useSettingsStore.setState({ urgentDueWithinDays: 1 }))
    expect(sweepCounts()).toMatchObject({ attention: 'Needs attention2' })
  })

  it('a sweep picked puts its whole filter in the field, and the queue is what it counted', () => {
    seedSweeps()
    renderAt('large', reviewTab({ viewState: { sort: 'queue' } }))
    fireEvent.click(field())
    fireEvent.mouseDown(optionMatching(/Often delayed/))
    expect(field()).toHaveValue('often delayed ')
    expect(stored()).toEqual(REVIEW_SWEEPS.find((s) => s.id === 'oftenDelayed')?.filter)
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    expect(rowIds()).toEqual(['6'])
    // The Neglect map's Forgotten, as its Review sends it; Needs attention and No person in the field's words.
    for (const [name, text] of [
      [/Forgotten/, 'no due and no followup and planned none and stale '],
      [/Needs attention/, 'due soon or followup <= today '],
      [/No person/, 'no person '],
    ] as const) {
      act(() => useListWidgetStore.getState().setReviewFilter('rv', null))
      type('')
      fireEvent.click(field())
      fireEvent.mouseDown(optionMatching(name))
      expect(field()).toHaveValue(text)
    }
    expect(rowIds()).toEqual(['3', '6'])
  })

  it('each sweep reads back as its own filter (the field shows what it means)', () => {
    for (const sweep of REVIEW_SWEEPS) {
      const text = printExpression(sweep.filter.expression, false, { person: () => undefined, tag: () => undefined, status: () => undefined })
      const read = parseExpression(text, { today: new Date(), names: { person: () => undefined, tag: () => undefined, status: () => undefined } })
      expect(read.ok && read.expression != null && expressionsEqual(read.expression, sweep.filter.expression)).toBe(true)
    }
  })

  it('no sweeps once the field holds a filter: they replace it whole', () => {
    renderAt('medium')
    setFilter(person(1))
    fireEvent.focus(field())
    fireEvent.click(field())
    expect(document.querySelector('[data-sweep]')).toBeNull()
    expect(screen.getAllByRole('option').length).toBeGreaterThan(0)
  })

  it('the field’s ▾ opens the same list, the field focused; a second press closes it', () => {
    renderAt('medium')
    const browse = screen.getByRole('button', { name: 'Browse' })
    expect(browse).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(browse)
    expect(field()).toHaveFocus()
    expect(screen.getByRole('listbox')).toHaveTextContent(/^Sweeps.*People.*Tags.*Status/)
    expect(browse).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(browse)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('the main button reads Mark reviewed while Next is empty, else Mark followed up', () => {
    act(() => useSettingsStore.setState({ autoFollowup: false }))
    renderAt('large', reviewTab({ viewState: { sort: 'queue' } }))
    setFilter(person(2))
    // Task 3 first: no next follow-up, none proposed.
    expect(screen.getByRole('button', { name: /^Mark reviewed/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Mark followed up/ })).toBeNull()
    // A date typed in Next: it will set one.
    fireEvent.change(screen.getByLabelText('Next follow-up'), { target: { value: '1w' } })
    expect(screen.getByRole('button', { name: /^Mark followed up/ })).toBeInTheDocument()
  })

  it('⏎ on a typed update follows up with it and the card stays; ⏎ in the empty line is Mark followed up, and the next card opens', async () => {
    const markFollowedUp = vi.fn(() => Promise.resolve())
    const addToMany = vi.fn(() => Promise.resolve([1]))
    useTodoStore.setState({ markFollowedUp } as never)
    useStatusUpdateStore.setState({ addToMany } as never)
    renderAt('large', reviewTab({ viewState: { sort: 'queue' } }))
    setFilter(person(1))
    const title = () => screen.getByTestId('review-card-title')
    const update = () => screen.getByLabelText<HTMLInputElement>('Status update · today')
    const mark = () => screen.getByRole('button', { name: /^Mark / })
    expect(title()).toHaveValue('Vendor contract renewal')
    // The button's ⏎ shows while the line is empty: there ⏎ is the button.
    expect(mark()).toHaveTextContent('⏎')
    fireEvent.change(update(), { target: { value: 'Legal signed off' } })
    expect(mark()).not.toHaveTextContent('⏎')
    fireEvent.keyDown(update(), { key: 'Enter' })
    await waitFor(() => expect(markFollowedUp).toHaveBeenCalledTimes(1))
    expect(addToMany).toHaveBeenCalledWith([1], expect.objectContaining({ text: 'Legal signed off', followedUp: true }), expect.any(String))
    expect(title()).toHaveValue('Vendor contract renewal')
    // The line emptied (a follow-up written empties it), ⏎ moves on.
    fireEvent.change(update(), { target: { value: '' } })
    fireEvent.keyDown(update(), { key: 'Enter' })
    expect(title()).toHaveValue('Q4 headcount plan')
    await waitFor(() => expect(markFollowedUp).toHaveBeenCalledTimes(2))
    expect(addToMany).toHaveBeenCalledTimes(1)
  })

  it('with a next follow-up proposed (Settings’ automatic one) it reads Mark followed up; cleared, Mark reviewed', () => {
    act(() => useSettingsStore.setState({ autoFollowup: true }))
    renderAt('medium')
    setFilter(person(2))
    expect(screen.getByRole('button', { name: /^Mark followed up/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Clear next follow-up' }))
    expect(screen.getByRole('button', { name: /^Mark reviewed/ })).toBeInTheDocument()
  })

  it('Plan ▾ before the main button opens Plan for day’s days and Pick a date…; none for a completed task', () => {
    renderAt('large', reviewTab({ viewState: { sort: 'queue' } }))
    setFilter(person(1))
    const footer = document.querySelector<HTMLElement>('[data-review-footer]')!
    const plan = within(footer).getByRole('button', { name: /^Plan/ })
    const mark = within(footer).getByRole('button', { name: /^Mark/ })
    expect(plan.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(plan)
    const menu = screen.getByRole('menu', { name: 'Plan for day' })
    expect(within(menu).getAllByRole('menuitemradio')[0]).toHaveTextContent(/^Today/)
    expect(within(menu).getByRole('menuitem', { name: 'Pick a date…' })).toBeInTheDocument()
    fireEvent.click(plan)
    expect(screen.queryByRole('menu', { name: 'Plan for day' })).toBeNull()
    act(() => {
      useTodoStore.setState({ todos: useTodoStore.getState().todos.map((t) => (t.id === 1 ? { ...t, isCompleted: true } : t)) })
    })
    expect(within(footer).queryByRole('button', { name: /^Plan/ })).toBeNull()
  })

  it('the medium face’s Plan ▾ sits beside Open card', () => {
    renderAt('medium')
    setFilter(person(1))
    const footer = document.querySelector<HTMLElement>('[data-review-footer]')!
    const open = within(footer).getByRole('button', { name: /Open card/ })
    expect(open.nextElementSibling).toBe(within(footer).getByRole('button', { name: /^Plan/ }))
  })
})

describe('reviewFaceFor', () => {
  it('small as every widget’s; medium while too narrow for the card’s two columns or too short for a scrolling card; else large', () => {
    expect(reviewFaceFor({ width: 0, height: 0 })).toBe('large')
    expect(reviewFaceFor({ width: 240, height: 72 })).toBe('small')
    expect(reviewFaceFor({ width: 480, height: 260 })).toBe('medium')
    expect(reviewFaceFor({ width: 1000, height: 300 })).toBe('medium')
    expect(reviewFaceFor({ width: 600, height: 800 })).toBe('medium')
    // A short cell keeps the large face: its queue and its card scroll.
    expect(reviewFaceFor({ width: 1000, height: 340 })).toBe('large')
    expect(reviewFaceFor({ width: 1000, height: 500 })).toBe('large')
    expect(reviewFaceFor({ width: 1000, height: REVIEW_MEDIUM_MAX_HEIGHT_PX })).toBe('medium')
    expect(reviewFaceFor({ width: 1000, height: REVIEW_MEDIUM_MAX_HEIGHT_PX + 1 })).toBe('large')
    expect(reviewFaceFor({ width: REVIEW_MEDIUM_MAX_WIDTH_PX, height: 800 })).toBe('medium')
    expect(reviewFaceFor({ width: REVIEW_MEDIUM_MAX_WIDTH_PX + 1, height: 800 })).toBe('large')
    expect([REVIEW_MEDIUM_MAX_HEIGHT_PX, REVIEW_MEDIUM_MAX_WIDTH_PX]).toEqual([320, 640])
  })
})

describe('reviewQueueFolds', () => {
  it('under 820px (the queue’s 220px beside the card’s 600px) the queue folds; unmeasured never', () => {
    expect(REVIEW_QUEUE_FOLD_PX).toBe(820)
    expect(reviewQueueFolds(0)).toBe(false)
    expect(reviewQueueFolds(700)).toBe(true)
    expect(reviewQueueFolds(819)).toBe(true)
    expect(reviewQueueFolds(820)).toBe(false)
    expect(reviewQueueFolds(1400)).toBe(false)
  })
})
