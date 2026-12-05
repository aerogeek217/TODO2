// The status chip in a completion's snackbar: the completed tasks' status,
// a click opening the status menu (the snackbar's timer held meanwhile), a
// pick joining the completion's undo step.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { UndoSnackbar } from '../../../components/overlays/UndoSnackbar'
import { db } from '../../../data/database'
import { todoRepository } from '../../../data'
import { useTodoStore } from '../../../stores/todo-store'
import { useStatusStore } from '../../../stores/status-store'
import { useUndoStore } from '../../../stores/undo-store'
import { startOfToday } from '../../../utils/date'
import { resetDb } from '../../helpers'
import { resetStores } from '../../store-tracking'

async function addTodo(title: string, extra: Record<string, unknown> = {}): Promise<number> {
  const now = new Date()
  return db.todos.add({ uid: `uid-${title}`, title, isCompleted: false, createdAt: now, modifiedAt: now, sortOrder: 1, ...extra })
}

const chip = () => document.querySelector<HTMLButtonElement>('[data-snackbar-status]')
const stored = async (id: number) => (await todoRepository.getById(id))!

beforeEach(async () => {
  await resetDb()
  resetStores()
  useUndoStore.getState().clear()
})

afterEach(cleanup)

async function setUp(...titles: string[]): Promise<{ ids: number[]; waiting: number; parked: number }> {
  const ids: number[] = []
  for (const title of titles) ids.push(await addTodo(title))
  const waiting = await useStatusStore.getState().add('Waiting')
  const parked = await useStatusStore.getState().add('Parked')
  await useTodoStore.getState().loadAll()
  render(<UndoSnackbar />)
  return { ids, waiting, parked }
}

describe('the status chip in a completion’s snackbar', () => {
  it('shows "Status" for a task with none; a pick sets it as part of the completion, and Undo takes back both', async () => {
    const { ids: [id], waiting } = await setUp('Draft OKRs')
    await act(async () => { await useTodoStore.getState().toggleComplete(id!) })
    expect(screen.getByRole('status').textContent).toContain('Complete "Draft OKRs"')
    expect(chip()).toHaveTextContent('Status')
    expect(chip()).toHaveAttribute('aria-label', 'Set status')

    fireEvent.click(chip()!)
    const menu = screen.getByRole('menu', { name: 'Status' })
    expect(menu).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('menuitemradio', { name: 'Waiting' })) })

    expect((await stored(id!)).statusId).toBe(waiting)
    expect(screen.queryByRole('menu', { name: 'Status' })).toBeNull()
    // Still the completion's snackbar, the chip now naming the status.
    expect(screen.getByRole('status').textContent).toContain('Complete "Draft OKRs"')
    expect(chip()).toHaveTextContent('Waiting')
    const undo = useUndoStore.getState()
    expect(undo.undoStack).toHaveLength(1)
    expect(undo.undoStack[0]?.description).toBe('Complete "Draft OKRs"')

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo' })) })
    // The undo isn't awaited by the button: wait for it to land.
    await waitFor(async () => { expect((await stored(id!)).isCompleted).toBe(false) })
    expect((await stored(id!)).statusId).toBeUndefined()
    // A redo puts back both.
    await act(async () => { await useUndoStore.getState().redo() })
    const again = await stored(id!)
    expect(again.isCompleted).toBe(true)
    expect(again.statusId).toBe(waiting)
  })

  it('names the task’s status, checked in the menu, and No Status clears it', async () => {
    const { ids: [id], parked } = await setUp('Vendor call')
    await act(async () => { await useTodoStore.getState().bulkSetStatus([id!], parked) })
    await act(async () => { await useTodoStore.getState().toggleComplete(id!) })
    expect(chip()).toHaveTextContent('Parked')
    expect(chip()).toHaveAttribute('aria-label', 'Status: Parked')
    fireEvent.click(chip()!)
    expect(screen.getByRole('menuitemradio', { name: 'Parked' })).toHaveAttribute('aria-checked', 'true')
    await act(async () => { fireEvent.click(screen.getByRole('menuitemradio', { name: 'No Status' })) })
    expect((await stored(id!)).statusId).toBeUndefined()
    expect(chip()).toHaveTextContent('Status')
  })

  it('sets the status on every task completed at once, as one step', async () => {
    const { ids, waiting } = await setUp('One', 'Two')
    await act(async () => { await useTodoStore.getState().bulkSetCompleted(ids, true) })
    fireEvent.click(chip()!)
    await act(async () => { fireEvent.click(screen.getByRole('menuitemradio', { name: 'Waiting' })) })
    for (const id of ids) expect((await stored(id)).statusId).toBe(waiting)
    expect(useUndoStore.getState().undoStack).toHaveLength(1)
    await act(async () => { await useUndoStore.getState().undo() })
    for (const id of ids) {
      const t = await stored(id)
      expect(t.isCompleted).toBe(false)
      expect(t.statusId).toBeUndefined()
    }
  })

  it('holds the snackbar’s timer while the menu is open', async () => {
    const { ids: [id] } = await setUp('Timer')
    await act(async () => { await useTodoStore.getState().toggleComplete(id!) })
    expect(useUndoStore.getState().snackbarTimerId).not.toBeNull()
    fireEvent.click(chip()!)
    expect(useUndoStore.getState().snackbarTimerId).toBeNull()
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Status' }), { key: 'Escape' })
    expect(screen.queryByRole('menu', { name: 'Status' })).toBeNull()
    expect(useUndoStore.getState().snackbarTimerId).not.toBeNull()
    expect(chip()).toBeInTheDocument()
  })

  it('is not offered for a recurring task moved to its next date, nor when no status exists', async () => {
    const recurring = await addTodo('Weekly report', { dueDate: startOfToday(), recurrenceRule: { every: { count: 1, unit: 'w' } } })
    await useStatusStore.getState().add('Waiting')
    await useTodoStore.getState().loadAll()
    render(<UndoSnackbar />)
    await act(async () => { await useTodoStore.getState().toggleComplete(recurring) })
    expect(screen.getByRole('status').textContent).toContain('Advance recurring')
    expect(chip()).toBeNull()

    await act(async () => { await useStatusStore.getState().remove(useStatusStore.getState().statuses[0]!.id!) })
    const plain = await addTodo('Plain')
    await useTodoStore.getState().loadAll()
    await act(async () => { await useTodoStore.getState().toggleComplete(plain) })
    expect(screen.getByRole('status').textContent).toContain('Complete "Plain"')
    expect(chip()).toBeNull()
  })

  it('is not offered by a step that does more than complete tasks (a group not marked as a completion)', async () => {
    const { ids: [id] } = await setUp('Reply task')
    await act(async () => {
      await useUndoStore.getState().runGroup('Applied 2 changes', async () => {
        await useTodoStore.getState().bulkSetCompleted([id!], true)
      })
    })
    expect(useUndoStore.getState().snackbar?.description).toBe('Applied 2 changes')
    expect(chip()).toBeNull()
  })
})
