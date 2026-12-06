import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, cleanup, act, fireEvent, screen, waitFor } from '@testing-library/react'
import { db } from '../../../data/database'
import { NotesWidget } from '../../../components/workspace/NotesWidget'
import { useNoteStore } from '../../../stores/note-store'
import { useTodoStore } from '../../../stores/todo-store'
import { useUndoStore } from '../../../stores/undo-store'

beforeEach(async () => {
  await db.delete()
  await db.open()
  useNoteStore.setState({ notes: new Map(), activeId: null, lastSavedAt: null })
  useTodoStore.setState({ todos: [] })
})

afterEach(cleanup)

describe('NotesWidget', () => {
  it('shares the notes store with NotesBody (content from store flows through)', async () => {
    await act(async () => {
      const now = new Date()
      await db.notes.add({ content: 'SLOT SHARED NOTES', createdAt: now, modifiedAt: now })
      await useNoteStore.getState().load()
    })
    render(<NotesWidget />)
    await act(async () => {
      await Promise.resolve()
    })
    const container = document.querySelector('.cm-content')
    expect(container).toBeTruthy()
    expect(container!.textContent).toContain('SLOT SHARED NOTES')
  })

  it('shows its messages as the app’s notice (a copy that fails)', async () => {
    await act(async () => {
      const now = new Date()
      await db.notes.add({ content: '- a line', createdAt: now, modifiedAt: now })
      await useNoteStore.getState().load()
    })
    render(<NotesWidget />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy as rich text' }))
    // jsdom has no clipboard, so the copy fails.
    await waitFor(() => expect(useUndoStore.getState().snackbar).toMatchObject({ description: 'Copy failed', notice: true }))
  })
})
