import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { DndContext } from '@dnd-kit/core'
import { PlannerWidget } from '../../../components/workspace/planner/PlannerWidget'
import { WidgetFaceContext } from '../../../hooks/use-widget-face'
import type { PersistedTodoItem } from '../../../models'
import type { PlannerTab, PlannerTabViewState } from '../../../models/workspace-layout'
import { usePlannerStore } from '../../../stores/planner-store'
import { useTodoStore } from '../../../stores/todo-store'
import { useUIStore } from '../../../stores/ui-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { PLANNER_ALSO_TODAY_KEY } from '../../../utils/planner'
import { clearFilterStore, makeTodo, resetEntityStores } from '../../helpers'

/**
 * Today's two parts — Planned, then Also today: their headings and counts,
 * the fold, Review N late —, and rows selected with Ctrl / ⌘ or Shift, with
 * the bar that acts on them.
 */

// Fri 20 Nov 2026.
const TODAY = new Date(2026, 10, 20, 10)
const TODAY_KEY = '2026-11-20'
const day = (offset: number) => new Date(2026, 10, 20 + offset)

const TODOS = (): PersistedTodoItem[] => [
  makeTodo({ id: 1, uid: 'late', title: 'Late invoice', dueDate: day(-3), sortOrder: 1 }),
  makeTodo({ id: 2, uid: 'chase', title: 'Chase legal', nextFollowupAt: day(0), sortOrder: 2 }),
  makeTodo({ id: 3, uid: 'late-plan', title: 'Late but planned', doDate: day(0), dueDate: day(-2), sortOrder: 3 }),
  makeTodo({ id: 4, uid: 'late-call', title: 'Late call', nextFollowupAt: day(-1), sortOrder: 4 }),
  makeTodo({ id: 5, uid: 'mon', title: 'Monday plan', doDate: day(3), sortOrder: 5 }),
]

function show(viewState?: PlannerTabViewState) {
  const tab: PlannerTab = { id: 'plan', kind: 'planner', config: {}, ...(viewState ? { viewState } : {}) }
  return render(
    <DndContext>
      <WidgetFaceContext.Provider value={{}}>
        <PlannerWidget tab={tab} />
      </WidgetFaceContext.Provider>
    </DndContext>,
  )
}

const root = () => document.querySelector<HTMLElement>('[data-planner="plan"]')!
const today = () => root().querySelector<HTMLElement>('[data-planner-group-kind="today"]')!
const part = (name: 'planned' | 'also') => today().querySelector<HTMLElement>(`[data-planner-part="${name}"]`)
const heading = (name: 'planned' | 'also') => today().querySelector<HTMLElement>(`[data-planner-part-heading="${name}"]`)
const titlesIn = (el: Element | null) => [...(el?.querySelectorAll('[data-task-title]') ?? [])].map((r) => r.getAttribute('data-task-title'))
const title = (text: string) => root().querySelector<HTMLElement>(`[data-task-title="${text}"]`)!
const selected = () => [...root().querySelectorAll('[data-selected] [data-task-title]')].map((r) => r.getAttribute('data-task-title'))
const bar = () => screen.queryByTestId('planner-bulk-bar')
const setTodos = (todos: PersistedTodoItem[]) => useTodoStore.setState({ todos })

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 1100)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => 700)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(TODAY)
  resetEntityStores()
  clearFilterStore()
  setTodos(TODOS())
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Today in two parts', () => {
  it('shows what is planned for today, then what its own dates put there, each with its count', () => {
    show()
    expect(within(today()).getByTestId('planner-group-count')).toHaveTextContent('4')
    expect(titlesIn(part('planned'))).toEqual(['Late but planned'])
    expect(heading('planned')).toHaveTextContent('Planned1')
    expect(titlesIn(part('also'))).toEqual(['Late invoice', 'Late call', 'Chase legal'])
    expect(heading('also')).toHaveTextContent('Also today3')
  })

  it('with nothing planned, Planned is a quiet heading with no count', () => {
    setTodos(TODOS().filter((t) => t.id !== 3))
    show()
    expect(heading('planned')).toHaveTextContent(/^Planned$/)
    expect(titlesIn(part('also'))).toHaveLength(3)
    expect(today()).not.toHaveTextContent('Nothing for today')
  })

  it('with every row planned, or none at all, Today has no parts', () => {
    setTodos(TODOS().filter((t) => t.id === 3))
    show()
    expect(heading('planned')).toBeNull()
    expect(part('also')).toBeNull()
    expect(titlesIn(today())).toEqual(['Late but planned'])
    act(() => setTodos([]))
    expect(today()).toHaveTextContent('Nothing for today')
  })

  it('Also today’s heading folds it, saved with the tab; its count and its Review button stay', () => {
    const patch = vi.spyOn(useWorkspaceStore.getState(), 'patchTabViewState').mockResolvedValue(undefined as never)
    useWorkspaceStore.setState({ patchTabViewState: patch })
    const { unmount } = show()
    const toggle = within(heading('also')!).getByRole('button', { name: /Also today/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(toggle)
    expect(patch).toHaveBeenLastCalledWith('plan', 'planner', { alsoTodayFolded: true })
    unmount()
    show({ alsoTodayFolded: true })
    expect(titlesIn(today())).toEqual(['Late but planned'])
    expect(heading('also')).toHaveTextContent('Also today3')
    expect(screen.getByTestId('planner-review-late')).toBeInTheDocument()
    fireEvent.click(within(heading('also')!).getByRole('button', { name: /Also today/ }))
    expect(patch).toHaveBeenLastCalledWith('plan', 'planner', { alsoTodayFolded: undefined })
  })

  it('counts the late tasks that aren’t planned; with none, no Review button', () => {
    show()
    expect(screen.getByTestId('planner-review-late')).toHaveTextContent('Review 2 late')
    act(() => setTodos(TODOS().filter((t) => t.id === 2 || t.id === 3)))
    expect(screen.queryByTestId('planner-review-late')).toBeNull()
  })

  it('shows the drop slot in the part hovered only', () => {
    show()
    act(() => usePlannerStore.getState().setDrag({ tabId: 'plan', over: 'group', key: TODAY_KEY, group: PLANNER_ALSO_TODAY_KEY, drop: { kind: 'own', day: day(0) }, index: 1 }))
    expect(part('also')!.querySelectorAll('[data-drop-slot]')).toHaveLength(1)
    expect(part('planned')!.querySelector('[data-drop-slot]')).toBeNull()
    expect(today()).toHaveAttribute('data-planner-drop')
    act(() => usePlannerStore.getState().setDrag({ tabId: 'plan', over: 'group', key: TODAY_KEY, group: TODAY_KEY, drop: { kind: 'plan', day: day(0) }, index: 0 }))
    expect(part('planned')!.querySelectorAll('[data-drop-slot]')).toHaveLength(1)
    expect(part('also')!.querySelector('[data-drop-slot]')).toBeNull()
  })
})

describe('selecting several rows', () => {
  it('a plain click opens the task and selects nothing', () => {
    show()
    fireEvent.click(title('Late invoice'))
    expect(useUIStore.getState().selectedTodoId).toBe(1)
    expect(selected()).toEqual([])
    expect(bar()).toBeNull()
  })

  it('Ctrl- or ⌘-click adds and takes off a row, Shift-click selects up to it; the bar counts them', () => {
    show()
    fireEvent.click(title('Late invoice'), { metaKey: true })
    expect(useUIStore.getState().selectedTodoId).toBeNull()
    expect(bar()).toHaveTextContent('1 selected')
    fireEvent.click(title('Monday plan'), { ctrlKey: true })
    expect(selected()).toEqual(['Late invoice', 'Monday plan'])
    fireEvent.click(title('Monday plan'), { metaKey: true })
    expect(selected()).toEqual(['Late invoice'])
    fireEvent.click(title('Late invoice'), { metaKey: true })
    expect(bar()).toBeNull()
    fireEvent.click(title('Late invoice'), { metaKey: true })
    fireEvent.click(title('Chase legal'), { shiftKey: true })
    expect(selected()).toEqual(['Late invoice', 'Late call', 'Chase legal'])
    expect(bar()).toHaveTextContent('3 selected')
  })

  it('a plain click on a selected row’s title still opens it, and keeps the selection', () => {
    show()
    fireEvent.click(title('Late invoice'), { metaKey: true })
    fireEvent.click(title('Late invoice'))
    expect(useUIStore.getState().selectedTodoId).toBe(1)
    expect(selected()).toEqual(['Late invoice'])
  })

  it('Plan for… lists the days; a pick plans every selected task and clears the selection', () => {
    const setPlan = vi.spyOn(useTodoStore.getState(), 'setPlan').mockResolvedValue(true)
    useTodoStore.setState({ setPlan })
    show()
    fireEvent.click(title('Late invoice'), { metaKey: true })
    fireEvent.click(title('Late call'), { metaKey: true })
    fireEvent.click(within(bar()!).getByRole('button', { name: 'Plan for…' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Mon, Nov 23/ }))
    expect(setPlan).toHaveBeenCalledWith([1, 4], { day: day(3) }, 'Planned 2 tasks for Mon, Nov 23', true)
    expect(bar()).toBeNull()
  })

  it('Snooze, Complete and Clear selection act on the selected tasks', () => {
    const setPlans = vi.spyOn(useTodoStore.getState(), 'setPlans').mockResolvedValue(true)
    useTodoStore.setState({ setPlans })
    show()
    fireEvent.click(title('Late invoice'), { metaKey: true })
    fireEvent.click(title('Monday plan'), { metaKey: true })
    fireEvent.click(within(bar()!).getByRole('button', { name: 'Complete' }))
    expect(useUIStore.getState().bulkConfirmation).toMatchObject({ action: 'complete', ids: [1, 5] })
    fireEvent.click(within(bar()!).getByRole('button', { name: 'Snooze' }))
    expect(setPlans).toHaveBeenCalledWith([{ id: 1, plan: { day: day(1) } }, { id: 5, plan: { day: day(4) } }], 'Snoozed 2 tasks', true)
    expect(bar()).toBeNull()
    fireEvent.click(title('Late invoice'), { metaKey: true })
    fireEvent.click(within(bar()!).getByRole('button', { name: 'Clear selection' }))
    expect(selected()).toEqual([])
  })

  it('a task that leaves the Planner leaves the selection', () => {
    show()
    fireEvent.click(title('Late invoice'), { metaKey: true })
    fireEvent.click(title('Late call'), { metaKey: true })
    act(() => setTodos(TODOS().filter((t) => t.id !== 1)))
    expect(bar()).toHaveTextContent('1 selected')
    expect([...useUIStore.getState().selectedTodoIds]).toEqual([4])
    act(() => setTodos(TODOS().filter((t) => t.id !== 1 && t.id !== 4)))
    expect(bar()).toBeNull()
    expect(useUIStore.getState().selectionScope).toBeNull()
  })
})

describe('on the phone', () => {
  it('has the parts, no quiet Planned heading, and no selection', () => {
    const original = window.matchMedia
    vi.stubGlobal('matchMedia', (query: string) => ({ ...original(query), matches: query.includes('max-width: 640px') }))
    setTodos(TODOS().filter((t) => t.id !== 3))
    show()
    expect(heading('planned')).toBeNull()
    expect(heading('also')).toHaveTextContent('Also today3')
    expect(root()).not.toHaveAttribute('data-selection-scope')
  })
})
