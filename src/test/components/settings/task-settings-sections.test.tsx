import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react'
import { NewTasksSection } from '../../../components/settings/sections/NewTasksSection'
import { RulesSection } from '../../../components/settings/sections/RulesSection'
import { NewListsSection } from '../../../components/settings/sections/NewListsSection'
import { useSettingsStore } from '../../../stores/settings-store'
import { useStatusStore } from '../../../stores/status-store'
import { useTodoStore } from '../../../stores/todo-store'
import { db } from '../../../data/database'
import { resetDb } from '../../helpers'

beforeEach(async () => {
  await resetDb()
  useSettingsStore.setState(useSettingsStore.getInitialState(), true)
  useStatusStore.setState(useStatusStore.getInitialState(), true)
  useTodoStore.setState(useTodoStore.getInitialState(), true)
})

afterEach(cleanup)

describe('Tasks › New tasks, Rules and New lists', () => {
  const rowNames = (root: HTMLElement) => Array.from(root.querySelectorAll('[aria-label]'))
    .map((el) => el.getAttribute('aria-label'))
    .filter((name): name is string => name != null && !name.startsWith('About '))

  it('New tasks holds what a new task gets; Rules what things mean; New lists how a new list starts', () => {
    const { container: newTasks, unmount } = render(<NewTasksSection />)
    expect(rowNames(newTasks)).toEqual([
      'Default status for new tasks', 'Status on completion', 'Auto next follow-up', 'Follow-up interval', 'Quick follow-up intervals', 'Remove converted lines',
    ])
    unmount()
    const { container: rules, unmount: unmountRules } = render(<RulesSection />)
    expect(rowNames(rules)).toEqual(['Due date makes a task urgent', 'Stale after (days)', 'Often delayed after (times)', 'Tab badges: due', 'Tab badges: follow-up', 'Week starts on'])
    unmountRules()
    const { container: lists } = render(<NewListsSection />)
    const names = rowNames(lists)
    for (const name of ['New lists sort by', 'New lists group by']) {
      expect(names).toContain(name)
    }
    for (const name of ['Default status for new tasks', 'Auto next follow-up', 'Follow-up interval', 'Remove converted lines']) {
      expect(names).not.toContain(name)
    }
  })
})

describe('NewTasksSection — follow-up', () => {
  it('Auto next follow-up, above the interval: on by default, its help says both uses; off is stored, on removes the row', async () => {
    render(<NewTasksSection />)
    const sw = screen.getByRole('switch', { name: 'Auto next follow-up' })
    expect(sw).toHaveAttribute('aria-checked', 'true')
    const interval = screen.getByRole('textbox', { name: 'Follow-up interval' })
    expect(sw.compareDocumentPosition(interval) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('New tasks and Mark followed up set it to today + the interval. Off: new tasks get none, and Mark followed up clears it. Either way, Mark followed up keeps a next follow-up that’s after today.')).toBeInTheDocument()
    expect(screen.getByText(/^How far ahead new tasks and “Mark followed up” set the next follow-up\./)).toBeInTheDocument()
    fireEvent.click(sw)
    await waitFor(() => expect(useSettingsStore.getState().autoFollowup).toBe(false))
    expect((await db.settings.get('newTaskFollowup'))!.value).toBe('false')
    expect(sw).toHaveAttribute('aria-checked', 'false')
    // Off, the interval waits for the switch.
    expect(screen.getByText(/^Used while Auto next follow-up is on\./)).toBeInTheDocument()
    expect(screen.queryByText(/^How far ahead/)).toBeNull()
    fireEvent.click(sw)
    await waitFor(() => expect(useSettingsStore.getState().autoFollowup).toBe(true))
    await waitFor(async () => expect(await db.settings.get('newTaskFollowup')).toBeUndefined())
  })
})

describe('NewTasksSection — Remove converted lines', () => {
  it('is off by default; the switch saves it, stored only while on', async () => {
    render(<NewTasksSection />)
    const sw = screen.getByRole('switch', { name: 'Remove converted lines' })
    expect(sw).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(sw)
    await waitFor(async () => expect((await db.settings.get('removeConvertedLines'))?.value).toBe('true'))
    expect(useSettingsStore.getState().removeConvertedLines).toBe(true)
    expect(sw).toHaveAttribute('aria-checked', 'true')
    useSettingsStore.setState({ removeConvertedLines: false })
    await useSettingsStore.getState().load()
    expect(useSettingsStore.getState().removeConvertedLines).toBe(true)
    fireEvent.click(sw)
    await waitFor(async () => expect(await db.settings.get('removeConvertedLines')).toBeUndefined())
    expect(useSettingsStore.getState().removeConvertedLines).toBe(false)
  })
})

describe('RulesSection — Due date makes a task urgent', () => {
  it('shows the range (default Within 3 days) with its help line and offers Off · Today · 1 · 2 · 3 days · 1 · 2 weeks', () => {
    render(<RulesSection />)
    const select = screen.getByRole('combobox', { name: 'Due date makes a task urgent' }) as HTMLSelectElement
    expect(select.selectedOptions[0]!.textContent).toBe('Within 3 days')
    expect([...select.options].map((o) => o.textContent)).toEqual([
      'Off', 'Today', 'Within 1 day', 'Within 2 days', 'Within 3 days', 'Within 1 week', 'Within 2 weeks',
    ])
    expect(screen.getByText('Overdue tasks count too. A task urgent by its due date gets a dashed ring.')).toBeInTheDocument()
  })

  it('picking a choice saves the setting', async () => {
    render(<RulesSection />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Due date makes a task urgent' }), { target: { value: 'off' } })
    await waitFor(() => expect(useSettingsStore.getState().urgentDueWithinDays).toBeNull())
    expect((await db.settings.get('urgentDueWithinDays'))!.value).toBe('off')
  })

  it('a range outside the choices (e.g. imported) still shows', () => {
    useSettingsStore.setState({ urgentDueWithinDays: 5 })
    render(<RulesSection />)
    const select = screen.getByRole('combobox', { name: 'Due date makes a task urgent' }) as HTMLSelectElement
    expect(select.selectedOptions[0]!.textContent).toBe('Within 5 days')
  })
})

describe('RulesSection — stale after', () => {
  it('shows the threshold (default 30 days); a whole number 0–365 commits on blur, 0 reads as never, anything else reverts', async () => {
    render(<RulesSection />)
    const input = screen.getByRole('spinbutton', { name: 'Stale after (days)' }) as HTMLInputElement
    expect(input.value).toBe('30')
    expect(screen.getByText('days')).toBeInTheDocument()
    fireEvent.change(input, { target: { value: '45' } })
    fireEvent.blur(input)
    await waitFor(() => expect(useSettingsStore.getState().staleAfterDays).toBe(45))
    expect((await db.settings.get('staleAfterDays'))!.value).toBe('45')
    fireEvent.change(input, { target: { value: '0' } })
    expect(screen.getByText('days (never)')).toBeInTheDocument()
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.blur(input)
    await waitFor(() => expect(useSettingsStore.getState().staleAfterDays).toBe(0))
    fireEvent.change(input, { target: { value: '400' } })
    expect(input).toHaveAttribute('aria-invalid', 'true')
    fireEvent.blur(input)
    expect(input.value).toBe('0')
    expect(useSettingsStore.getState().staleAfterDays).toBe(0)
  })
})

describe('RulesSection — often delayed after', () => {
  it('right after Stale after (default 3 times); a whole number 0–20 commits on blur, 0 reads as never, anything else reverts', async () => {
    render(<RulesSection />)
    const stale = screen.getByRole('spinbutton', { name: 'Stale after (days)' })
    const input = screen.getByRole('spinbutton', { name: 'Often delayed after (times)' }) as HTMLInputElement
    expect(stale.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(input.value).toBe('3')
    expect(input).toHaveAttribute('max', '20')
    expect(screen.getByText('times')).toBeInTheDocument()
    fireEvent.change(input, { target: { value: '5' } })
    fireEvent.blur(input)
    await waitFor(() => expect(useSettingsStore.getState().oftenDelayedAfter).toBe(5))
    expect((await db.settings.get('oftenDelayedAfter'))!.value).toBe('5')
    fireEvent.change(input, { target: { value: '1' } })
    expect(screen.getByText('time')).toBeInTheDocument()
    fireEvent.change(input, { target: { value: '0' } })
    expect(screen.getByText('times (never)')).toBeInTheDocument()
    fireEvent.blur(input)
    await waitFor(() => expect(useSettingsStore.getState().oftenDelayedAfter).toBe(0))
    fireEvent.change(input, { target: { value: '21' } })
    expect(input).toHaveAttribute('aria-invalid', 'true')
    fireEvent.blur(input)
    expect(input.value).toBe('0')
    expect(useSettingsStore.getState().oftenDelayedAfter).toBe(0)
  })
})

describe('NewListsSection', () => {
  it('New lists sort by: Manual by default with no order choice; a sort with a direction offers its order in words', async () => {
    render(<NewListsSection />)
    const sort = screen.getByRole('combobox', { name: 'New lists sort by' })
    expect(sort).toHaveValue('manual')
    expect(within(sort).getAllByRole('option').map((o) => o.textContent)).toEqual(['Manual', 'Priority', 'Due date', 'Planned date', 'Next follow-up', 'Last followed up', 'Completed', 'Name', 'People', 'Status', 'Created', 'Modified'])
    expect(screen.queryByRole('combobox', { name: 'New lists sort order' })).toBeNull()

    fireEvent.change(sort, { target: { value: 'deadline' } })
    await waitFor(() => expect(useSettingsStore.getState().newListSort).toBe('deadline'))
    const order = screen.getByRole('combobox', { name: 'New lists sort order' })
    expect(within(order).getAllByRole('option').map((o) => o.textContent)).toEqual(['Soonest first', 'Latest first'])
    fireEvent.change(order, { target: { value: 'desc' } })
    await waitFor(() => expect(useSettingsStore.getState().newListSortDirection).toBe('desc'))
    await waitFor(async () => expect((await db.settings.get('newListSortDirection'))?.value).toBe('desc'))
    // The direction carries over to another sort with one, and goes with Manual.
    fireEvent.change(sort, { target: { value: 'created' } })
    await waitFor(() => expect(useSettingsStore.getState()).toMatchObject({ newListSort: 'created', newListSortDirection: 'desc' }))
    expect(screen.getByRole('combobox', { name: 'New lists sort order' })).toHaveValue('desc')
    expect(screen.getByRole('option', { name: 'Newest first' })).toBeInTheDocument()
    fireEvent.change(sort, { target: { value: 'manual' } })
    await waitFor(() => expect(useSettingsStore.getState()).toMatchObject({ newListSort: 'manual', newListSortDirection: 'asc' }))
    expect(screen.queryByRole('combobox', { name: 'New lists sort order' })).toBeNull()
  })

  it('Completed starts newest first and Last followed up oldest first, whatever the order before', async () => {
    render(<NewListsSection />)
    const sort = screen.getByRole('combobox', { name: 'New lists sort by' })
    fireEvent.change(sort, { target: { value: 'completed' } })
    await waitFor(() => expect(useSettingsStore.getState()).toMatchObject({ newListSort: 'completed', newListSortDirection: 'desc' }))
    expect(screen.getByRole('combobox', { name: 'New lists sort order' })).toHaveValue('desc')
    expect(screen.getByRole('option', { name: 'Newest first' })).toBeInTheDocument()
    fireEvent.change(sort, { target: { value: 'lastFollowup' } })
    await waitFor(() => expect(useSettingsStore.getState()).toMatchObject({ newListSort: 'lastFollowup', newListSortDirection: 'asc' }))
    expect(within(screen.getByRole('combobox', { name: 'New lists sort order' })).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['Oldest first', 'Most recent first'])
  })

  it('New lists group by: No grouping by default; a pick is saved', async () => {
    render(<NewListsSection />)
    const group = screen.getByRole('combobox', { name: 'New lists group by' })
    expect(group).toHaveValue('none')
    expect(within(group).getAllByRole('option').map((o) => o.textContent)).toEqual(['No grouping', 'Priority', 'Due date', 'Planned date', 'Next follow-up date', 'People', 'Status', 'Tag'])
    fireEvent.change(group, { target: { value: 'tag' } })
    await waitFor(() => expect(useSettingsStore.getState().newListGroup).toBe('tag'))
    await waitFor(async () => expect((await db.settings.get('newListGroup'))?.value).toBe('tag'))
  })

  it('a stored sort the menu no longer offers still shows', () => {
    useSettingsStore.setState({ newListSort: 'people' })
    render(<NewListsSection />)
    expect(screen.getByRole('combobox', { name: 'New lists sort by' })).toHaveValue('people')
  })
})
