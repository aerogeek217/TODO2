import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, cleanup, screen, fireEvent, act, within } from '@testing-library/react'
import { EditListHost } from '../../../components/workspace/list/EditList'
import { ConfirmPromptHost } from '../../../components/overlays/ConfirmPromptHost'
import { openEditList } from '../../../components/workspace/widget-hooks'
import { listDefinitionRepository } from '../../../data/list-definition-repository'
import { beginReplaceHold } from '../../../stores/replace-hold'
import { editorsHoldChanges, leaveOpenEditors } from '../../../stores/editor-leave'
import { useListDefinitionStore } from '../../../stores/list-definition-store'
import { useListDraftStore } from '../../../stores/list-draft-store'
import { useUIStore } from '../../../stores/ui-store'
import { useUndoStore } from '../../../stores/undo-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import type { PersistedWorkspaceLayout } from '../../../models/workspace-layout'
import { emptyPredicate } from '../../../models'
import type { PersistedListDefinition } from '../../../models/list-definition'
import { emptyBody, single } from '../../helpers/layout-builders'

const saved: PersistedListDefinition = {
  id: 7, name: 'Waiting on', sortOrder: 0,
  membership: { kind: 'custom', predicate: emptyPredicate() },
  sort: 'deadline', grouping: 'people',
}

/** A list tab's cell, as the workspace renders it (the popover sits beside it). */
function Cell() {
  return (
    <section data-ws-cell="c1">
      <div data-ws-cell-header="c1"><button type="button" data-ws-tab="t1">Waiting on</button></div>
      <div data-list-host="t1"><button type="button">A row</button></div>
    </section>
  )
}

function open() {
  render(<><Cell /><EditListHost /><ConfirmPromptHost /></>)
  act(() => useUIStore.getState().openListEditor(7, 't1'))
  return screen.getByRole('dialog', { name: 'Edit list Waiting on' })
}

const QUESTION = 'Save changes to list “Waiting on”?'
const question = () => Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).find((d) => d.textContent?.includes(QUESTION))!
const btnLabel = (b: HTMLElement) => {
  const aria = b.getAttribute('aria-label')
  if (aria) return aria
  const by = b.getAttribute('aria-labelledby')
  if (by) return by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim()
  return b.textContent?.trim() ?? ''
}
const dBtn = (dialog: ParentNode, label: string) =>
  Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find((b) => btnLabel(b).startsWith(label))!
const menuRadio = (label: string) => document.querySelector<HTMLElement>(`[role="menuitemradio"][data-menu-label="${label}"]`)!
/** Answers the close question; its follow-up (a write, the close) lands after. */
async function answer(label: 'Save' | 'Discard' | 'Keep editing') {
  await act(async () => { fireEvent.click(dBtn(question(), label)) })
}
const editorOpen = () => document.querySelector('[role="dialog"][aria-label^="Edit list"]') != null

const draft = () => useListDraftStore.getState().drafts[7]

const layout: PersistedWorkspaceLayout = {
  id: 1, sortOrder: 0, name: 'Default', createdAt: new Date(), modifiedAt: new Date(),
  ...single({ id: 'c1', tabs: [{ id: 't1', kind: 'lens', config: { listDefinitionId: 7 } }] }),
}

beforeEach(() => {
  useWorkspaceStore.setState({ working: layout, layouts: [layout] })
  useListDefinitionStore.setState({ listDefinitions: [saved] })
  useListDraftStore.setState({ drafts: {} })
})

afterEach(() => cleanup())

describe('Edit list', () => {
  it('opens on the list as saved: focus in Name, Save disabled, nothing marked changed', () => {
    const dialog = open()
    expect(dialog).not.toHaveAttribute('aria-modal')
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Waiting on')
    expect(document.activeElement).toBe(within(dialog).getByLabelText('Name'))
    expect(within(dialog).getByRole('button', { name: 'Discard' })).toBeEnabled()
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(dialog.querySelectorAll('[data-changed]')).toHaveLength(0)
    expect(within(dialog).getByRole('button', { name: /^Group by/ })).toHaveTextContent('People')
    expect(within(dialog).getByRole('button', { name: /^Sort by/ })).toHaveTextContent('Due date')
    expect(within(dialog).getByRole('button', { name: /^Prompt for/ })).toHaveTextContent('Nothing')
    expect(dialog).toHaveTextContent('In 1 widget')
    // No Max tasks any more.
    expect(dialog).not.toHaveTextContent('Max tasks:')
  })

  it('every control edits the draft at once (the list’s widgets draw it), nothing is written, and the changed rows are marked', () => {
    const dialog = open()
    fireEvent.click(dBtn(dialog, 'Group by'))
    fireEvent.click(menuRadio('Status'))
    expect(draft()).toMatchObject({ grouping: 'status', sort: 'deadline' })

    fireEvent.click(dBtn(dialog, 'Sort by'))
    // Priority carries its rule as a note (no "new feature" tag); Manual explains itself —
    // each note the item's tooltip and accessible description, not a line under its name.
    const priority = menuRadio('Priority')
    expect(priority).not.toHaveTextContent('NEW')
    expect(priority).toHaveAccessibleDescription('Focus first, then Urgent + Important, Urgent, Important, the rest · ties by due date')
    expect(priority).not.toHaveTextContent('ties by due date')
    expect(menuRadio('Manual')).toHaveAccessibleDescription('Your drag order (per list)')
    fireEvent.click(priority)
    expect(draft()).toMatchObject({ grouping: 'status', sort: 'priority' })

    fireEvent.click(within(dialog).getByLabelText('Show completed tasks'))
    expect(draft()!.membership.predicate.showCompleted).toBe(true)

    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Waiting' } })
    expect(draft()!.name).toBe('Waiting')

    const marked = Array.from(dialog.querySelectorAll('[data-changed]')).map((el) => el.textContent)
    expect(marked).toEqual(['Name', 'Filters', 'Group by', 'Sort by'])
    expect(dBtn(dialog, 'Save')).toBeEnabled()
    expect(useListDefinitionStore.getState().listDefinitions[0]).toBe(saved)
    expect(localStorage.getItem('todo2-unsaved-lists')).toBeNull()
  })

  it('typing in the form measures the list’s panel no more; a resize measures it again', () => {
    const dialog = open()
    const cell = document.querySelector('[data-ws-cell="c1"]')!
    let measured = 0
    const real = cell.getBoundingClientRect.bind(cell)
    cell.getBoundingClientRect = () => { measured++; return real() }
    const name = within(dialog).getByLabelText('Name')
    for (const value of ['W', 'Wa', 'Wai', 'Wait']) fireEvent.change(name, { target: { value } })
    expect(draft()!.name).toBe('Wait')
    expect(measured).toBe(0)
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(measured).toBeGreaterThan(0)
    expect(document.querySelector('[role="dialog"][aria-label="Edit list Wait"]')).toBeInTheDocument()
  })

  it('an edit back to the saved value drops the draft (and the marks)', () => {
    const dialog = open()
    fireEvent.click(dBtn(dialog, 'Group by'))
    fireEvent.click(menuRadio('Status'))
    fireEvent.click(dBtn(dialog, 'Group by'))
    fireEvent.click(menuRadio('People'))
    expect(draft()).toBeUndefined()
    expect(dialog.querySelectorAll('[data-changed]')).toHaveLength(0)
  })

  it('Save writes the draft for good as one undo step, and closes it', async () => {
    const dialog = open()
    fireEvent.click(dBtn(dialog, 'Sort by'))
    fireEvent.click(menuRadio('Name'))
    await act(async () => { fireEvent.click(dBtn(dialog, 'Save')) })
    expect(useListDefinitionStore.getState().listDefinitions[0]!.sort).toBe('name')
    // It closes, dropping its draft, once the write has landed.
    await vi.waitFor(() => expect(editorOpen()).toBe(false))
    expect(draft()).toBeUndefined()
    expect(useUIStore.getState().listEditor).toBeNull()
    await vi.waitFor(() => expect(useUndoStore.getState().undoStack.map((e) => e.description)).toEqual(['Edited list “Waiting on”']))
    await act(() => useUndoStore.getState().undo())
    expect(useListDefinitionStore.getState().listDefinitions[0]!.sort).toBe('deadline')
  })

  describe('a Save whose write doesn’t land (cr34 D6)', () => {
    const editGroup = (dialog: HTMLElement) => {
      fireEvent.click(dBtn(dialog, 'Group by'))
      fireEvent.click(menuRadio('Status'))
    }
    const save = async () => {
      await act(async () => { fireEvent.click(dBtn(document.querySelector('[role="dialog"][aria-label^="Edit list"]')!, 'Save')) })
    }
    const failWrites = () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      return vi.spyOn(listDefinitionRepository, 'update').mockRejectedValue(new DOMException('full', 'QuotaExceededError'))
    }

    const COULD_NOT_SAVE = "Couldn't save list “Waiting on”."

    afterEach(() => { vi.restoreAllMocks() })

    it('a failed write says so and leaves Edit list open with its edits; Save again writes them', async () => {
      const update = failWrites()
      editGroup(open())
      await save()
      await vi.waitFor(() => expect(useUndoStore.getState().snackbar).toMatchObject({ description: COULD_NOT_SAVE }))
      expect(editorOpen()).toBe(true)
      expect(draft()).toMatchObject({ grouping: 'status' })
      expect(useListDefinitionStore.getState().listDefinitions[0]!.grouping).toBe('people')
      expect(useUndoStore.getState().undoStack).toHaveLength(0)
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
      // The storage works again: the same Save writes the same edits.
      update.mockRestore()
      await save()
      await vi.waitFor(() => expect(editorOpen()).toBe(false))
      expect(useListDefinitionStore.getState().listDefinitions[0]!.grouping).toBe('status')
      expect(draft()).toBeUndefined()
      expect(useUndoStore.getState().undoStack.map((e) => e.description)).toEqual(['Edited list “Waiting on”'])
    })

    it('the question’s Save that fails keeps it open too; Discard then drops the edits', async () => {
      failWrites()
      const dialog = open()
      editGroup(dialog)
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close Edit list' }))
      await answer('Save')
      await vi.waitFor(() => expect(useUndoStore.getState().snackbar).toMatchObject({ description: COULD_NOT_SAVE }))
      expect(editorOpen()).toBe(true)
      expect(draft()).toMatchObject({ grouping: 'status' })
      fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
      expect(editorOpen()).toBe(false)
      expect(draft()).toBeUndefined()
      expect(useListDefinitionStore.getState().listDefinitions[0]!.grouping).toBe('people')
    })

    it('Save answered in a leave question from outside (Settings) that fails cancels the leave: Edit list stays with its draft', async () => {
      const update = failWrites()
      editGroup(open())
      act(() => useUIStore.getState().openSettings('completed'))
      await answer('Save')
      await vi.waitFor(() => expect(useUndoStore.getState().snackbar).toMatchObject({ description: COULD_NOT_SAVE }))
      // The write failed: Settings didn't open over it, nothing was dropped and nothing says it was.
      expect(useUIStore.getState().settingsOpen).toBe(false)
      expect(editorOpen()).toBe(true)
      expect(useUIStore.getState().listEditor).toEqual({ listDefinitionId: 7, tabId: 't1' })
      expect(draft()).toMatchObject({ grouping: 'status' })
      expect(useListDefinitionStore.getState().listDefinitions[0]!.grouping).toBe('people')
      // Its changes still count: leaving again asks again; with the storage back, Save writes and Settings opens.
      update.mockRestore()
      act(() => useUIStore.getState().openSettings('completed'))
      await answer('Save')
      await vi.waitFor(() => expect(useUIStore.getState().settingsOpen).toBe(true))
      expect(useListDefinitionStore.getState().listDefinitions[0]!.grouping).toBe('status')
      expect(editorOpen()).toBe(false)
      expect(draft()).toBeUndefined()
      expect(useUndoStore.getState().undoStack.map((e) => e.description)).toEqual(['Edited list “Waiting on”'])
    })

    it('the same from the leave rule itself (a layout switch, another editor): it resolves false, then true once the write lands', async () => {
      const update = failWrites()
      editGroup(open())
      let left: Promise<boolean> | undefined
      act(() => { left = leaveOpenEditors() })
      await answer('Save')
      expect(await left).toBe(false)
      expect(editorOpen()).toBe(true)
      expect(draft()).toMatchObject({ grouping: 'status' })
      expect(editorsHoldChanges()).toBe(true)
      update.mockRestore()
      act(() => { left = leaveOpenEditors() })
      await answer('Save')
      await act(async () => { expect(await left).toBe(true) })
      expect(useListDefinitionStore.getState().listDefinitions[0]!.grouping).toBe('status')
      expect(editorOpen()).toBe(false)
    })

    it('a data replace holding list writes: Save says so and keeps the edits', async () => {
      const release = beginReplaceHold()
      try {
        editGroup(open())
        await save()
        expect(useUndoStore.getState().snackbar).toMatchObject({ description: 'Your data is being replaced — try again in a moment.' })
        expect(editorOpen()).toBe(true)
        expect(draft()).toMatchObject({ grouping: 'status' })
      } finally {
        release()
      }
    })

    it('a second Save while the first is being written writes once', async () => {
      const update = vi.spyOn(listDefinitionRepository, 'update')
      editGroup(open())
      const button = screen.getByRole('button', { name: 'Save' })
      await act(async () => {
        fireEvent.click(button)
        fireEvent.click(button)
      })
      await vi.waitFor(() => expect(editorOpen()).toBe(false))
      expect(update).toHaveBeenCalledTimes(1)
      expect(useUndoStore.getState().undoStack).toHaveLength(1)
    })
  })

  it('Save writes only what the draft changed: another part written meanwhile stays', async () => {
    const dialog = open()
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Waiting' } })
    const stored = useListDefinitionStore.getState().listDefinitions[0]!
    await act(() => useListDefinitionStore.getState().update({ ...stored, showFilterLine: false }))
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })) })
    expect(useListDefinitionStore.getState().listDefinitions[0]).toMatchObject({ name: 'Waiting', showFilterLine: false, sort: 'deadline' })
  })

  it('Discard drops the draft and closes it, writing nothing', () => {
    const dialog = open()
    fireEvent.click(within(dialog).getByRole('button', { name: /^Sort by/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Name' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }))
    expect(draft()).toBeUndefined()
    expect(editorOpen()).toBe(false)
    expect(useListDefinitionStore.getState().listDefinitions[0]).toBe(saved)
    expect(useUndoStore.getState().undoStack).toHaveLength(0)
  })

  it('an empty name can’t be saved', () => {
    const dialog = open()
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: ' ' } })
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true')
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Save' })).toHaveAttribute('data-tooltip', 'Name the list to save it')
    // The reason reaches a screen reader too (the tooltip shows only on hover).
    expect(within(dialog).getByRole('button', { name: 'Save' })).toHaveAttribute('aria-description', 'Name the list to save it')
  })

  it('Esc closes a list with no changes at once; an Esc that closes a menu inside only closes the menu', () => {
    const dialog = open()
    fireEvent.click(within(dialog).getByRole('button', { name: /^Sort by/ }))
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Sort by' }), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(useUIStore.getState().listEditor).not.toBeNull()

    fireEvent.keyDown(within(dialog).getByLabelText('Name'), { key: 'Escape' })
    expect(useUIStore.getState().listEditor).toBeNull()
    expect(editorOpen()).toBe(false)
    expect(useUIStore.getState().confirmPrompts).toHaveLength(0)
  })

  it.each([
    ['Esc', (dialog: HTMLElement) => fireEvent.keyDown(within(dialog).getByLabelText('Name'), { key: 'Escape' })],
    ['×', (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Close Edit list' }))],
  ])('%s with changes asks Save / Discard / Keep editing: Keep editing keeps them, Discard drops them', async (_key, close) => {
    const dialog = open()
    fireEvent.click(within(dialog).getByRole('button', { name: /^Group by/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Status' }))
    close(dialog)
    await answer('Keep editing')
    expect(editorOpen()).toBe(true)
    expect(draft()).toMatchObject({ grouping: 'status' })
    close(screen.getByRole('dialog', { name: 'Edit list Waiting on' }))
    await answer('Discard')
    expect(editorOpen()).toBe(false)
    expect(draft()).toBeUndefined()
    expect(useListDefinitionStore.getState().listDefinitions[0]!.grouping).toBe('people')
  })

  it('the question’s Save writes the edits and closes', async () => {
    const dialog = open()
    fireEvent.click(within(dialog).getByRole('button', { name: /^Group by/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Status' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close Edit list' }))
    await answer('Save')
    expect(useListDefinitionStore.getState().listDefinitions[0]!.grouping).toBe('status')
    await vi.waitFor(() => expect(editorOpen()).toBe(false))
  })

  it('× on a list with no changes closes it at once', () => {
    const dialog = open()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close Edit list' }))
    expect(useUIStore.getState().listEditor).toBeNull()
    expect(editorOpen()).toBe(false)
  })

  it('a press in the previewed list closes a list with no changes, and the press reaches the list', () => {
    open()
    const row = screen.getByRole('button', { name: 'A row' })
    expect(fireEvent.pointerDown(row)).toBe(true)
    expect(useUIStore.getState().listEditor).toBeNull()
  })

  it('a press elsewhere with changes asks, and goes no further', async () => {
    const dialog = open()
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Waiting' } })
    const row = screen.getByRole('button', { name: 'A row' })
    let clicked = 0
    row.addEventListener('click', () => { clicked++ })
    fireEvent.pointerDown(row)
    fireEvent.mouseDown(row)
    fireEvent.click(row)
    expect(clicked).toBe(0)
    expect(question()).toBeInTheDocument()
    expect(editorOpen()).toBe(true)
    await answer('Keep editing')
    expect(draft()).toMatchObject({ name: 'Waiting' })
  })

  describe('a press on a strip’s tab that the question held', () => {
    let switched = 0
    let closed = 0
    /** Edit list open with a change, beside a strip tab (with its ×) as `CellTabStrip` draws one. */
    function openBesideTab() {
      switched = 0
      closed = 0
      render(
        <>
          <Cell />
          <div role="tab" data-ws-tab="t2" onClick={() => { switched++ }}>
            Notes
            <button type="button" aria-label="Remove Notes" onClick={(e) => { e.stopPropagation(); closed++ }}>×</button>
          </div>
          <EditListHost />
          <ConfirmPromptHost />
        </>,
      )
      act(() => useUIStore.getState().openListEditor(7, 't1'))
      fireEvent.change(within(screen.getByRole('dialog', { name: 'Edit list Waiting on' })).getByLabelText('Name'), { target: { value: 'Waiting' } })
    }
    const press = (el: Element) => {
      fireEvent.pointerDown(el)
      fireEvent.mouseDown(el)
      fireEvent.click(el)
    }

    it('asks once and goes no further; Keep editing leaves the tab alone', async () => {
      openBesideTab()
      press(screen.getByRole('tab'))
      expect(useUIStore.getState().confirmPrompts).toHaveLength(1)
      expect(switched).toBe(0)
      await answer('Keep editing')
      expect(switched).toBe(0)
      expect(editorOpen()).toBe(true)
      expect(useUIStore.getState().confirmPrompts).toHaveLength(0)
    })

    it.each(['Save', 'Discard'] as const)('%s: the tab’s click is then made, once, with no second question', async (label) => {
      openBesideTab()
      press(screen.getByRole('tab'))
      await answer(label)
      await vi.waitFor(() => expect(switched).toBe(1))
      expect(editorOpen()).toBe(false)
      expect(useUIStore.getState().confirmPrompts).toHaveLength(0)
      expect(useListDefinitionStore.getState().listDefinitions[0]!.name).toBe(label === 'Save' ? 'Waiting' : 'Waiting on')
    })

    it('a Save whose write fails makes no click: Edit list is still open', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.spyOn(listDefinitionRepository, 'update').mockRejectedValue(new DOMException('full', 'QuotaExceededError'))
      openBesideTab()
      press(screen.getByRole('tab'))
      await answer('Save')
      await vi.waitFor(() => expect(useUndoStore.getState().snackbar).toMatchObject({ description: "Couldn't save list “Waiting on”." }))
      expect(switched).toBe(0)
      expect(editorOpen()).toBe(true)
      vi.restoreAllMocks()
    })

    it('the tab’s × is pressed again by the user: its press is not made for them', async () => {
      openBesideTab()
      press(screen.getByRole('button', { name: 'Remove Notes' }))
      expect(useUIStore.getState().confirmPrompts).toHaveLength(1)
      await answer('Discard')
      await act(async () => {})
      expect(closed).toBe(0)
      expect(switched).toBe(0)
    })
  })

  it('a press on a control acting on its own list (the line’s words or summary) is not a press elsewhere', () => {
    render(<><Cell /><button type="button" data-edit-list-keep="7">Words</button><button type="button" data-edit-list-keep="8">Other list</button><EditListHost /></>)
    act(() => useUIStore.getState().openListEditor(7, 't1'))
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Words' }))
    expect(useUIStore.getState().listEditor).not.toBeNull()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Other list' }))
    expect(useUIStore.getState().listEditor).toBeNull()
  })

  it('Edit list asked for another list while this one has changes asks first; Save or Discard, then the other opens', async () => {
    const other: PersistedListDefinition = { ...saved, id: 9, name: 'Other', sortOrder: 1 }
    useListDefinitionStore.setState({ listDefinitions: [saved, other] })
    const dialog = open()
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Waiting' } })
    act(() => openEditList('t2', 9))
    expect(question()).toBeInTheDocument()
    expect(useUIStore.getState().listEditor).toEqual({ listDefinitionId: 7, tabId: 't1' })
    // Keep editing: everything as it was.
    await answer('Keep editing')
    expect(useUIStore.getState().listEditor).toEqual({ listDefinitionId: 7, tabId: 't1' })
    expect(draft()).toMatchObject({ name: 'Waiting' })
    // Save: written, then the other list's Edit list opens.
    act(() => openEditList('t2', 9))
    await answer('Save')
    // The other opens once the write has landed (not in the answer's tick: a failed write would keep this one).
    await vi.waitFor(() => expect(useUIStore.getState().listEditor).toEqual({ listDefinitionId: 9, tabId: 't2' }))
    expect(useListDefinitionStore.getState().listDefinitions.find((d) => d.id === 7)?.name).toBe('Waiting')
    // Unchanged, it gives way at once; the same target again changes nothing.
    act(() => openEditList('t1', 7))
    expect(useUIStore.getState().confirmPrompts).toHaveLength(0)
    expect(useUIStore.getState().listEditor).toEqual({ listDefinitionId: 7, tabId: 't1' })
    act(() => openEditList('t1', 7))
    expect(useUIStore.getState().listEditor).toEqual({ listDefinitionId: 7, tabId: 't1' })
  })

  it('opening Settings with changes asks: Keep editing stays; Discard drops the draft, then Settings opens', async () => {
    const dialog = open()
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Waiting' } })
    act(() => useUIStore.getState().openSettings('completed'))
    expect(question()).toBeInTheDocument()
    expect(useUIStore.getState().settingsOpen).toBe(false)
    await answer('Keep editing')
    expect(useUIStore.getState().settingsOpen).toBe(false)
    expect(editorOpen()).toBe(true)
    act(() => useUIStore.getState().openSettings('completed'))
    await answer('Discard')
    expect(useUIStore.getState().settingsOpen).toBe(true)
    expect(useUIStore.getState().listEditor).toBeNull()
    expect(draft()).toBeUndefined()
    expect(useListDefinitionStore.getState().listDefinitions[0]).toBe(saved)
  })

  it('opening Settings with no changes closes it at once', () => {
    open()
    act(() => useUIStore.getState().openSettings())
    expect(useUIStore.getState().settingsOpen).toBe(true)
    expect(editorOpen()).toBe(false)
    expect(useUIStore.getState().confirmPrompts).toHaveLength(0)
  })

  it('a layout switch with changes asks first; Save writes the list, then the layout opens', async () => {
    const loadSpy = vi.spyOn(useWorkspaceStore.getState(), 'load')
    const dialog = open()
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Waiting' } })
    let switched: Promise<void> | undefined
    act(() => { switched = useWorkspaceStore.getState().load(2) })
    expect(question()).toBeInTheDocument()
    await answer('Save')
    await act(async () => { await switched })
    expect(loadSpy).toHaveBeenCalled()
    await vi.waitFor(() => expect(useListDefinitionStore.getState().listDefinitions[0]?.name).toBe('Waiting'))
    expect(editorOpen()).toBe(false)
  })

  it('closed from outside with changes (a data replace, its list gone) says its changes weren’t saved', () => {
    const dialog = open()
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Waiting' } })
    act(() => {
      useUIStore.getState().closeListEditor()
      useListDraftStore.setState({ drafts: {} })
    })
    expect(editorOpen()).toBe(false)
    expect(useUndoStore.getState().snackbar).toMatchObject({ description: 'Edit list closed: its changes to “Waiting on” weren’t saved.' })
  })

  it('closes when its tab shows another list now (an undo, a kind change): the list left the screen', () => {
    open()
    const switched: PersistedWorkspaceLayout = {
      ...layout,
      ...single({ id: 'c1', tabs: [{ id: 't1', kind: 'lens', config: { listDefinitionId: 9 } }] }),
    }
    act(() => useWorkspaceStore.setState({ working: switched }))
    expect(useUIStore.getState().listEditor).toBeNull()
  })

  it('closes when its list is deleted', () => {
    open()
    act(() => useListDefinitionStore.setState({ listDefinitions: [] }))
    expect(useUIStore.getState().listEditor).toBeNull()
  })

  it('a tab or cell id that isn’t selector-safe (an imported layout’s) is looked up as an id, not as selector text (cr34 S5)', () => {
    // Ids the stored shape allows: a quote, a bracket, a selector of their own.
    const tabId = 't"] , [data-ws-tab="other'
    const cellId = 'c"1] *'
    const odd: PersistedWorkspaceLayout = {
      ...layout,
      ...single({ id: cellId, tabs: [{ id: tabId, kind: 'lens', config: { listDefinitionId: 7 } }] }),
    }
    useWorkspaceStore.setState({ working: odd, layouts: [odd] })
    render(
      <>
        <section data-ws-cell="other-cell">
          <button type="button" data-ws-tab="other">Another tab</button>
          <div data-list-host="other" />
        </section>
        <section data-ws-cell={cellId}>
          <div data-ws-cell-header={cellId}><button type="button" data-ws-tab={tabId}>Waiting on</button></div>
          <div data-list-host={tabId}><button type="button">A row</button></div>
        </section>
        <EditListHost />
      </>,
    )
    const tab = screen.getByRole('button', { name: 'Waiting on' })
    tab.focus()
    act(() => useUIStore.getState().openListEditor(7, tabId))
    // It opens beside its own cell (found by the tab's id) and stays open.
    const dialog = screen.getByRole('dialog', { name: 'Edit list Waiting on' })
    expect(dialog).toBeVisible()
    expect(useUIStore.getState().listEditor).toEqual({ listDefinitionId: 7, tabId })
    // Focus goes back to its own tab on close.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close Edit list' }))
    expect(editorOpen()).toBe(false)
    expect(document.activeElement).toBe(tab)
  })
})

describe('Edit list › Copy from…', () => {
  const other: PersistedWorkspaceLayout = { ...layout, id: 2, sortOrder: 1, name: 'Second', ...emptyBody() }
  const calls: PersistedListDefinition = {
    id: 8, name: 'Calls', sortOrder: 1, owner: { layoutId: 2 },
    membership: { kind: 'custom', predicate: { ...emptyPredicate(), searchText: 'call' } },
    sort: 'created', sortDirection: 'desc', grouping: 'status', runtimeFilter: { field: 'tag' }, showFilterLine: false,
  }
  const sibling: PersistedListDefinition = { ...saved, id: 9, name: 'Sibling', sortOrder: 2, owner: { layoutId: 1 }, sort: 'manual', grouping: 'none' }

  beforeEach(() => {
    useWorkspaceStore.setState({ working: layout, saved: layout, layouts: [layout, other] })
    useListDefinitionStore.setState({ listDefinitions: [{ ...saved, owner: { layoutId: 1 } }, calls, sibling] })
  })

  /** The open menu's headings and items, in order. */
  const outline = (menu: HTMLElement) => Array.from(menu.children).flatMap((c) =>
    c.getAttribute('role') === 'presentation' ? [`# ${c.textContent}`] : c.getAttribute('data-menu-label') != null ? [c.getAttribute('data-menu-label')] : [])

  it('offers every list but this one, by layout — this layout first —, each with its filters in words', () => {
    const dialog = open()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy from…' }))
    const menu = screen.getByRole('menu', { name: 'Copy from' })
    expect(outline(menu)).toEqual(['# Default · this layout', 'Sibling', '# Second', 'Calls'])
    expect(within(menu).getByRole('menuitem', { name: /^Calls/ })).toHaveTextContent('Text: “call”')
    expect(within(menu).getByRole('menuitem', { name: /^Sibling/ })).toHaveTextContent('All tasks')
  })

  it('a pick copies the source’s parts into the draft — the name kept — as an unsaved edit; Discard drops it', () => {
    const dialog = open()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy from…' }))
    fireEvent.click(within(screen.getByRole('menu', { name: 'Copy from' })).getByRole('menuitem', { name: /^Calls/ }))
    expect(draft()).toEqual({
      ...saved, owner: { layoutId: 1 },
      membership: { kind: 'custom', predicate: { ...emptyPredicate(), searchText: 'call' } },
      sort: 'created', sortDirection: 'desc', grouping: 'status', runtimeFilter: { field: 'tag' }, showFilterLine: false,
    })
    expect(within(dialog).getByRole('status')).toHaveTextContent('Copied from “Calls” · unsaved')
    expect(Array.from(dialog.querySelectorAll('[data-changed]')).map((el) => el.textContent)).toEqual(['Filters', 'Group by', 'Sort by', 'Prompt for', 'Filter line'])
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Waiting on')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }))
    expect(draft()).toBeUndefined()
  })

  it('a press in the chooser isn’t a press elsewhere: an unsaved list stays open', () => {
    const dialog = open()
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Waiting' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy from…' }))
    const item = within(screen.getByRole('menu', { name: 'Copy from' })).getByRole('menuitem', { name: /^Sibling/ })
    fireEvent.pointerDown(item)
    fireEvent.mouseDown(item)
    fireEvent.click(item)
    expect(useUIStore.getState().listEditor).not.toBeNull()
    // The edited name stays; Sibling's parts came in.
    expect(draft()).toMatchObject({ name: 'Waiting', sort: 'manual', grouping: 'none' })
  })
})
