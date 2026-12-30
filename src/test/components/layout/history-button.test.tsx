import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, act, within, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { TopBar } from '../../../components/layout/TopBar'
import { useTodoStore } from '../../../stores/todo-store'
import { useUIStore } from '../../../stores/ui-store'
import { useUndoStore } from '../../../stores/undo-store'
import { resetDb } from '../../helpers'
import { resetStores } from '../../store-tracking'
import { addTask } from '../../add-task'

/** Lets the clock move on, so the next write has a timestamp of its own (a row is one timestamp). */
const tick = () => new Promise((r) => setTimeout(r, 3))

function renderBar() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <TopBar />
    </MemoryRouter>,
  )
}

beforeEach(async () => {
  await resetDb()
  resetStores()
  useUndoStore.getState().clear()
})

afterEach(cleanup)

async function openHistory(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: 'History' }))
  const popover = await screen.findByRole('dialog', { name: 'History' })
  await within(popover).findAllByText(/./, { selector: '[data-history-row] span' })
  return popover
}

describe('History in the top bar', () => {
  it('sits right after New task, its tooltip History, pressed while open or while the undo bar shows', () => {
    renderBar()
    const button = screen.getByRole('button', { name: 'History' })
    expect(button).toHaveAttribute('data-tooltip', 'History')
    expect(button.previousElementSibling).toBe(screen.getByRole('button', { name: 'New task' }))
    expect(button).toHaveAttribute('aria-expanded', 'false')
    const rest = button.className
    act(() => useUndoStore.getState().notify('Saved'))
    expect(button.className).not.toBe(rest)
    act(() => useUndoStore.getState().dismissSnackbar())
    expect(button.className).toBe(rest)
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(useUIStore.getState().historyOpen).toBe(true)
  })

  it('lists the changes under day labels; Undo on an older row writes its old value back as a new row', async () => {
    const id = await addTask('Approve budget')
    await tick()
    await useTodoStore.getState().bulkSetDeadline([id], new Date(2026, 11, 9))
    await tick()
    await useTodoStore.getState().toggleComplete(id)
    await tick()
    useUndoStore.getState().clear()
    renderBar()
    const popover = await openHistory()
    expect(within(popover).getByText('Today')).toBeInTheDocument()
    const names = () => within(popover).getAllByRole('button').map((b) => b.textContent).filter((t) => t !== 'Undo')
    expect(names()).toEqual(['Completed “Approve budget”', 'Due none → 12/09 · Approve budget', 'Added “Approve budget”'])
    // The created row has no Undo.
    expect(within(popover).getAllByRole('button', { name: /^Undo:/ }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Undo: Completed “Approve budget”',
      'Undo: Due none → 12/09 · Approve budget',
    ])

    fireEvent.click(within(popover).getByRole('button', { name: 'Undo: Due none → 12/09 · Approve budget' }))
    // The undone change leaves the list; nothing is added for the change back.
    await waitFor(() => expect(names()).toEqual(['Completed “Approve budget”', 'Added “Approve budget”']))
    expect(useTodoStore.getState().todos.find((t) => t.id === id)?.dueDate).toBeUndefined()
    expect(useUndoStore.getState().snackbar?.description).toBe('Undid: Due none → 12/09 · Approve budget')
    expect(useUIStore.getState().historyOpen).toBe(true)
  })

  it('a click on a row’s text opens its task and closes History', async () => {
    const id = await addTask('Open me')
    useUndoStore.getState().clear()
    renderBar()
    const popover = await openHistory()
    fireEvent.click(within(popover).getByText('Added “Open me”'))
    expect(useUIStore.getState().historyOpen).toBe(false)
    expect(useUIStore.getState().editPopupMode).toBe('edit')
    expect(useUIStore.getState().selectedTodoId).toBe(id)
  })
})
