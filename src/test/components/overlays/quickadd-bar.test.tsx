import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QuickAddBar, type QuickAddDraft } from '../../../components/task/QuickAddBar'
import { usePersonStore } from '../../../stores/person-store'
import { useUIStore } from '../../../stores/ui-store'
import { useStatusStore } from '../../../stores/status-store'
import { useTagStore } from '../../../stores/tag-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { db } from '../../../data/database'
import { personRepository } from '../../../data/person-repository'
import type { PersistedPerson, PersistedStatus } from '../../../models'

const anna: PersistedPerson = { id: 1, name: 'Anna', initials: 'AN' }
const bob: PersistedPerson = { id: 2, name: 'Bob', initials: 'BO' }
const doingStatus: PersistedStatus = { id: 100, name: 'Doing', color: '#0af', sortOrder: 0 }

function seedStores() {
  usePersonStore.setState({
    people: [anna, bob],
    assignedPeopleMap: new Map(),
  })
  useStatusStore.setState({ statuses: [doingStatus] })
  useTagStore.setState({ tags: [], assignedTagsMap: new Map() })
}

function noop() {}

function getInput() {
  return screen.getByPlaceholderText('New task…') as HTMLTextAreaElement
}

/** Texts of the chips row (what the task will get), without the chips' ×. */
function chipTexts() {
  const group = screen.queryByRole('group', { name: 'What the task gets' })
  return group
    ? Array.from(group.children, (el) => {
      const copy = el.cloneNode(true) as HTMLElement
      copy.querySelectorAll('button').forEach((b) => b.remove())
      return (copy.textContent ?? '').trim()
    })
    : []
}

/**
 * Lets the `select` events jsdom queued for the helpers' setSelectionRange
 * calls land (each from its own setTimeout(0); timers of one delay run in
 * order). One landing after a key that closed the popup reopens it.
 */
async function flushSelectEvents() {
  await act(() => new Promise<void>((resolve) => { setTimeout(resolve, 0) }))
}

function changeInput(value: string) {
  const input = getInput()
  fireEvent.change(input, { target: { value } })
  return input
}

describe('QuickAddBar', () => {
  beforeEach(() => {
    seedStores()
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('mounts when open=true and unmounts when open=false', () => {
    const { rerender } = render(
      <QuickAddBar open onClose={noop} onSubmit={noop} />,
    )
    expect(screen.getByPlaceholderText('New task…')).toBeInTheDocument()

    rerender(<QuickAddBar open={false} onClose={noop} onSubmit={noop} />)
    expect(screen.queryByPlaceholderText('New task…')).not.toBeInTheDocument()
  })

  it('Esc invokes onClose', () => {
    const onClose = vi.fn()
    render(<QuickAddBar open onClose={onClose} onSubmit={noop} />)
    fireEvent.keyDown(getInput(), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a click on the backdrop closes the bar; a press inside the bar or a drag that ends on the backdrop does not', () => {
    const onClose = vi.fn()
    render(<QuickAddBar open onClose={onClose} onSubmit={noop} />)
    const backdrop = screen.getByTestId('quickadd-backdrop')
    // A text drag from the input that is let go over the backdrop.
    fireEvent.mouseDown(getInput())
    fireEvent.click(backdrop)
    fireEvent.mouseDown(getInput())
    fireEvent.click(getInput())
    expect(onClose).not.toHaveBeenCalled()

    const press = fireEvent.mouseDown(backdrop)
    expect(press).toBe(false) // the focus stays in the input
    fireEvent.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a press elsewhere on top of the page (outside the backdrop) still closes the bar', () => {
    const onClose = vi.fn()
    render(<QuickAddBar open onClose={onClose} onSubmit={noop} />)
    fireEvent.mouseDown(document.body)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('renders chips for "@anna #x /due tomorrow /urgent" in task-row order', () => {
    // Mid-month, so tomorrow is in the same month (a date in another month names it: `Tue 1 Dec`).
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 10, 10, 9))
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    changeInput('Fix the build @anna #x /due tomorrow /urgent')

    const chips = chipTexts()
    // markers › tags › people › due › follow-up (the default)
    expect(chips[0]).toBe('Urgent')
    expect(chips[1]).toBe('#x')
    expect(chips[2]).toBe('AN@Anna')
    expect(chips[3]).toBe('Wed 11')
    expect(chips[4]).toMatch(/· default$/)
  })

  it('marker chips read Focus › Urgent › Important', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    changeInput('Fix the build /important /urgent /focus')
    expect(chipTexts().slice(0, 3)).toEqual(['Focus', 'Urgent', 'Important'])
  })

  it('a plain date word is title text: no due chip', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    changeInput('Call mom tomorrow ')
    expect(chipTexts()).toHaveLength(1) // only the default follow-up
    expect(chipTexts()[0]).toMatch(/default$/)
  })

  it('/followup replaces the default chip; none shows No follow-up', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    changeInput('Vendor /followup none ')
    expect(chipTexts()).toEqual(['No follow-up'])
    changeInput('Vendor /followup 2w ')
    expect(chipTexts()[0]).not.toMatch(/default/)
  })

  it('/repeat shows with a due date, and is reported as ignored without one', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    changeInput('Standup /due today /repeat daily ')
    expect(chipTexts()).toContain('Every day')
    changeInput('Standup /due today /repeat every 6 months ')
    expect(chipTexts()).toContain('Every 6 months')
    changeInput('Standup /repeat weekly ')
    expect(chipTexts().some((t) => t.startsWith('Every'))).toBe(false)
    expect(screen.getByText('Ignored:')).toBeInTheDocument()
    expect(screen.getByText('— repeating needs a /due date')).toBeInTheDocument()
  })

  it('lists problems: unknown command, unreadable date', () => {
    const onSubmit = vi.fn()
    render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
    changeInput('Call plumber /urgnt /due frday ')
    expect(screen.getByText('Unknown command:')).toBeInTheDocument()
    expect(screen.getByText("Can't read date:")).toBeInTheDocument()
    expect(screen.getByText('— try fri, tomorrow, 5/4, 10/30, 2w')).toBeInTheDocument()
    // Adding still works: both stay in the title.
    fireEvent.keyDown(getInput(), { key: 'Enter' })
    expect((onSubmit.mock.calls[0]![0] as QuickAddDraft).title).toBe('Call plumber /urgnt /due frday')
  })

  it('tints tokens in the mirror behind the input', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    changeInput('Call @anna /due fri /urgent /urgnt ')
    const tints = Array.from(screen.getByTestId('quickadd-mirror').querySelectorAll('[data-tint]'))
      .map((el) => `${el.textContent}:${el.getAttribute('data-tint')}`)
    expect(tints).toEqual(['@anna:chip', '/due fri:due', '/urgent:urgent'])
  })

  it('Tab calls onOpenFullEditor with the live draft', () => {
    const onOpenFullEditor = vi.fn()
    const onClose = vi.fn()
    render(
      <QuickAddBar
        open
        onClose={onClose}
        onSubmit={noop}
        onOpenFullEditor={onOpenFullEditor}
      />,
    )

    // Trailing space dismisses the autocomplete popup so Tab routes through
    // the bar's outer onKey handler instead of being consumed by the popup.
    changeInput('Need full fields @anna ')
    fireEvent.keyDown(getInput(), { key: 'Tab' })

    expect(onOpenFullEditor).toHaveBeenCalledTimes(1)
    const draft = onOpenFullEditor.mock.calls[0]![0] as QuickAddDraft
    expect(draft.rawTitle).toBe('Need full fields @anna ')
    expect(draft.people.map((p) => p.id)).toEqual([1])
    // Parent owns the close-vs-handoff sequencing — the bar deliberately
    // does NOT call onClose here.
    expect(onClose).not.toHaveBeenCalled()
  })

  it('submit (Enter) calls onSubmit with parsed metadata then unmounts on close', () => {
    const submitted: QuickAddDraft[] = []
    const onSubmit = vi.fn((d: QuickAddDraft) => {
      submitted.push(d)
    })
    const onClose = vi.fn()
    render(<QuickAddBar open onClose={onClose} onSubmit={onSubmit} />)

    // Trailing space detaches the cursor from the `@anna` token so the
    // autocomplete popup dismisses; otherwise the input's keydown handler
    // would intercept Enter for the popup.
    changeInput('Fix the build @anna ')
    fireEvent.keyDown(getInput(), { key: 'Enter' })

    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
    const draft = submitted[0]!
    expect(draft.title).toBe('Fix the build')
    expect(draft.rawTitle).toBe('Fix the build @anna ')
    expect(draft.people.map((p) => p.id)).toEqual([1])
    expect(draft.resolved.personIds).toEqual([1])
  })

  it('keeps an unknown `/word` in the title — no chip, no popup', () => {
    const onSubmit = vi.fn()
    render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
    // Cursor sits right after the `/` token (as with the `@` popup test), so
    // a `/` trigger would open the autocomplete here.
    const input = changeInput('Fix the build /')
    input.setSelectionRange(input.value.length, input.value.length)
    fireEvent.change(input, { target: { value: 'Fix the build /triage' } })

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.getByText('Unknown command:')).toBeInTheDocument()

    fireEvent.keyDown(getInput(), { key: 'Enter' })
    expect(onSubmit).toHaveBeenCalledTimes(1)
    const draft = onSubmit.mock.calls[0]![0] as QuickAddDraft
    expect(draft.title).toBe('Fix the build /triage')
    expect(draft.resolved.title).toBe('Fix the build /triage')
  })

  it('the title wraps in a field of its own; ⏎ adds, ⇧⏎ breaks no line, a pasted line break is a space', () => {
    const onSubmit = vi.fn()
    render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
    const field = getInput()
    expect(field.tagName).toBe('TEXTAREA')
    expect(field).toHaveAttribute('rows', '1')
    // ⇧⏎: the default (a line break) is prevented, and nothing is added.
    changeInput('Draft the plan ')
    const shiftEnter = fireEvent.keyDown(field, { key: 'Enter', shiftKey: true })
    expect(shiftEnter).toBe(false)
    expect(onSubmit).not.toHaveBeenCalled()
    // A pasted break becomes a space, one character for one.
    fireEvent.change(field, { target: { value: 'Draft the plan\nand the budget\n\n' } })
    expect(field.value).toBe('Draft the plan and the budget  ')
    expect(screen.getByTestId('quickadd-mirror')).toHaveTextContent('Draft the plan and the budget')
    const enter = fireEvent.keyDown(field, { key: 'Enter' })
    expect(enter).toBe(false)
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect((onSubmit.mock.calls[0]![0] as QuickAddDraft).title).toBe('Draft the plan and the budget')
  })

  it('blank submit is a no-op (Enter on empty input does not fire onSubmit/onClose)', () => {
    const onSubmit = vi.fn()
    const onClose = vi.fn()
    render(<QuickAddBar open onClose={onClose} onSubmit={onSubmit} />)

    fireEvent.keyDown(getInput(), { key: 'Enter' })
    expect(onSubmit).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Details button calls onOpenFullEditor with the live draft', () => {
    const onOpenFullEditor = vi.fn()
    const onClose = vi.fn()
    render(
      <QuickAddBar
        open
        onClose={onClose}
        onSubmit={noop}
        onOpenFullEditor={onOpenFullEditor}
      />,
    )

    changeInput('Need full fields @anna ')
    fireEvent.click(screen.getByRole('button', { name: /details/i }))

    expect(onOpenFullEditor).toHaveBeenCalledTimes(1)
    const draft = onOpenFullEditor.mock.calls[0]![0] as QuickAddDraft
    expect(draft.rawTitle).toBe('Need full fields @anna ')
    expect(draft.people.map((p) => p.id)).toEqual([1])
    // Parent owns close-vs-handoff sequencing — bar does not call onClose.
    expect(onClose).not.toHaveBeenCalled()
  })

  it('seeds rawTitle from initialDraft on the closed→open transition', () => {
    const { rerender } = render(
      <QuickAddBar
        open={false}
        onClose={noop}
        onSubmit={noop}
        initialDraft={{ rawTitle: 'Pre-seeded' }}
      />,
    )
    expect(screen.queryByPlaceholderText('New task…')).not.toBeInTheDocument()

    rerender(
      <QuickAddBar
        open
        onClose={noop}
        onSubmit={noop}
        initialDraft={{ rawTitle: 'Pre-seeded' }}
      />,
    )
    expect(getInput().value).toBe('Pre-seeded')
  })

  it('input carries data-shortcut-scope="none"', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    expect(getInput()).toHaveAttribute('data-shortcut-scope', 'none')
  })

  it('global keyboard shortcuts are skipped when focus is inside the bar', () => {
    // The contract from use-keyboard-shortcuts.ts:34-44 is a pure DOM check
    // (`el.closest('[data-shortcut-scope="none"]')`). Replay that closure here
    // so the test fails if the attribute moves off the inputs.
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    const input = getInput()
    expect(input.closest('[data-shortcut-scope="none"]')).toBe(input)
  })

  it('renders the autocomplete popup when "@" is typed and ranks people candidates', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    const input = changeInput('@')
    // The hook keys off selectionStart; jsdom doesn't auto-update it on
    // fireEvent.change, so set it explicitly before the second change.
    input.setSelectionRange(1, 1)
    fireEvent.change(input, { target: { value: '@a' } })

    const popup = screen.getByRole('listbox')
    expect(popup).toBeInTheDocument()
    // Anna matches "a" prefix; Bob does not. Scope the assertion to the
    // popup body — the chip row above also renders an `@Anna` text node.
    const popupItems = popup.querySelectorAll('[role="option"]')
    const popupTexts = Array.from(popupItems, (el) => el.textContent ?? '')
    expect(popupTexts.some((t) => t.includes('Anna'))).toBe(true)
    expect(popupTexts.some((t) => t.includes('Bob'))).toBe(false)
  })

  describe('the highlighted row is what you get', () => {
    /** Types `value` with the caret at its end (jsdom doesn't move the caret on a change). */
    function typeTo(value: string) {
      const input = getInput()
      input.setSelectionRange(value.length, value.length)
      fireEvent.change(input, { target: { value } })
      return input
    }
    const option = (name: RegExp) => screen.getByRole('option', { name })

    it('a space typed after the token completes it to the highlighted person', () => {
      render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
      typeTo('Call @an')
      expect(option(/Anna/)).toHaveAttribute('aria-selected', 'true')
      typeTo('Call @an ')
      expect(getInput().value).toBe('Call @Anna ')
    })

    it('the close prompt’s Create task reads the text as ⏎ does: the open token completed to the highlighted row (cr31 N7)', async () => {
      usePersonStore.setState({ people: [anna, bob, { id: 3, name: 'Annette', initials: 'AE' }] })
      const onSubmit = vi.fn()
      const ask = vi.spyOn(useUIStore.getState(), 'askChoice').mockResolvedValue('confirm')
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeTo('Call @an')
      fireEvent.mouseMove(option(/Annette/), { clientX: 40, clientY: 60 })
      expect(option(/Annette/)).toHaveAttribute('aria-selected', 'true')
      // A click on the backdrop with the popup still open: asks, then Create task.
      const backdrop = screen.getByTestId('quickadd-backdrop')
      fireEvent.mouseDown(backdrop)
      fireEvent.click(backdrop)
      expect(ask).toHaveBeenCalledTimes(1)
      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
      const draft = onSubmit.mock.calls[0]![0] as QuickAddDraft
      expect(draft.resolved.personIds).toEqual([3])
    })

    it('moving the pointer over a row highlights it; Enter then submits with that one', () => {
      usePersonStore.setState({ people: [anna, bob, { id: 3, name: 'Annette', initials: 'AE' }] })
      const onSubmit = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeTo('Call @an')
      expect(option(/Anna$/)).toHaveAttribute('aria-selected', 'true')
      fireEvent.mouseMove(option(/Annette/), { clientX: 40, clientY: 60 })
      expect(option(/Annette/)).toHaveAttribute('aria-selected', 'true')
      expect(option(/Anna$/)).toHaveAttribute('aria-selected', 'false')
      fireEvent.keyDown(getInput(), { key: 'Enter' })
      expect(onSubmit).toHaveBeenCalledTimes(1)
      expect((onSubmit.mock.calls[0]![0] as QuickAddDraft).resolved.personIds).toEqual([3])
    })

    it('two people of one name: a click on the second gives the task the second; so does Enter on the second highlighted (cr34 F10)', () => {
      const alexes: PersistedPerson[] = [{ id: 3, name: 'Alex', initials: 'AX' }, { id: 4, name: 'Alex', initials: 'AX' }]
      usePersonStore.setState({ people: alexes })
      const onSubmit = vi.fn()
      const { unmount } = render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeTo('Call @Al')
      const rows = screen.getAllByRole('option', { name: /Alex/ })
      expect(rows).toHaveLength(2)
      fireEvent.mouseDown(rows[1] as HTMLElement, { button: 0 })
      expect(getInput().value).toBe('Call @Alex ')
      fireEvent.keyDown(getInput(), { key: 'Enter' })
      expect((onSubmit.mock.calls[0]![0] as QuickAddDraft).resolved.personIds).toEqual([4])
      unmount()

      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeTo('Call @Al')
      const second = screen.getAllByRole('option', { name: /Alex/ })[1] as HTMLElement
      fireEvent.mouseMove(second, { clientX: 40, clientY: 60 })
      expect(second).toHaveAttribute('aria-selected', 'true')
      fireEvent.keyDown(getInput(), { key: 'Enter' })
      expect((onSubmit.mock.calls[1]![0] as QuickAddDraft).resolved.personIds).toEqual([4])
    })

    it('a row matched only inside the name is listed but needs a pick: Enter adds the typed name as new', () => {
      usePersonStore.setState({ people: [anna, bob, { id: 3, name: 'Hannah', initials: 'HA' }] })
      const onSubmit = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeTo('Call @nah')
      expect(option(/Hannah/)).toHaveAttribute('aria-selected', 'true')
      expect(option(/Hannah/).querySelector('mark')?.textContent).toBe('nah') // where it matched
      fireEvent.keyDown(getInput(), { key: 'Enter' })
      expect(onSubmit).toHaveBeenCalledTimes(1)
      expect((onSubmit.mock.calls[0]![0] as QuickAddDraft).resolved).toMatchObject({ personIds: [], unmatchedPersons: ['nah'] })
    })

    it('↓ to a row matched only inside the name, then Enter, picks it', () => {
      usePersonStore.setState({ people: [anna, bob, { id: 3, name: 'Hannah', initials: 'HA' }] })
      const onSubmit = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeTo('Call @ann')
      fireEvent.keyDown(getInput(), { key: 'ArrowDown' })
      expect(option(/Hannah/)).toHaveAttribute('aria-selected', 'true')
      fireEvent.keyDown(getInput(), { key: 'Enter' })
      expect(getInput().value).toBe('Call @Hannah ')
      expect(onSubmit).not.toHaveBeenCalled()
    })

    it('a Create row below the matches: picking it makes the person at once, and Enter adds the task with them', async () => {
      await db.people.clear()
      await db.people.bulkAdd([anna, bob]) // the store's people, stored (new ids come after theirs)
      const onSubmit = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeTo('Call @an') // Anna (substring), then Create "an"
      expect(option(/Anna/)).toHaveAttribute('aria-selected', 'true')
      fireEvent.keyDown(getInput(), { key: 'ArrowDown' })
      expect(option(/Create @an/)).toHaveAttribute('aria-selected', 'true')
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'Tab' }) })
      expect(getInput().value).toBe('Call @an ')
      await waitFor(() => expect(usePersonStore.getState().people.map((p) => p.name)).toContain('an'))
      const created = usePersonStore.getState().people.find((p) => p.name === 'an')!
      fireEvent.keyDown(getInput(), { key: 'Enter' })
      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
      expect((onSubmit.mock.calls[0]![0] as QuickAddDraft).resolved.personIds).toEqual([created.id])
    })

    it('typing on never creates: a space with the Create row highlighted leaves the text as typed', async () => {
      await db.people.clear()
      const getOrCreate = vi.spyOn(personRepository, 'getOrCreate')
      render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
      typeTo('Call @an')
      fireEvent.keyDown(getInput(), { key: 'ArrowDown' })
      typeTo('Call @an ')
      expect(getInput().value).toBe('Call @an ')
      // A pick creates at once (the store's write starts in the same call);
      // let the queued events land, then nothing may have started one.
      await flushSelectEvents()
      expect(getOrCreate).not.toHaveBeenCalled()
      expect(usePersonStore.getState().people.map((p) => p.name)).toEqual(['Anna', 'Bob'])
      expect(await db.people.count()).toBe(0)
      getOrCreate.mockRestore()
    })

    it('narrowing keeps the highlighted person, not the index', () => {
      usePersonStore.setState({ people: [anna, bob, { id: 3, name: 'Hannah', initials: 'HA' }] })
      render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
      typeTo('@an') // Anna, Hannah
      fireEvent.keyDown(getInput(), { key: 'ArrowDown' })
      expect(option(/Hannah/)).toHaveAttribute('aria-selected', 'true')
      typeTo('@ann') // Anna, Hannah — Hannah stays highlighted
      expect(option(/Hannah/)).toHaveAttribute('aria-selected', 'true')
    })
  })

  it('!status renders the status chip; :status is plain text', () => {
    const onSubmit = vi.fn()
    render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
    changeInput('!doing fix it :blocked')
    expect(chipTexts()).toContain('Doing')
    fireEvent.keyDown(getInput(), { key: 'Enter' })
    const draft = onSubmit.mock.calls[0]![0] as QuickAddDraft
    expect(draft.title).toBe('fix it :blocked')
    expect(draft.resolved.statusId).toBe(100)
  })

  it('shows the new-person hint when a name does not resolve', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    changeInput('check it @ghost')
    expect(screen.getByText('New person:').parentElement).toHaveTextContent(/^New person:\s*@ghost\s*— created when you add the task$/)
    expect(chipTexts()).toContain('G@ghost')
    expect(screen.queryByText(/Unknown:/)).not.toBeInTheDocument()
  })

  it('names several new people, and keeps an unknown status on its own line', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    changeInput('check it @ghost @"Marco Rossi" !nope ')
    expect(screen.getByText('New people:')).toBeInTheDocument()
    expect(screen.getByText('@ghost @Marco Rossi')).toBeInTheDocument()
    expect(screen.getByText('Unknown status:').parentElement).toHaveTextContent(/^Unknown status:\s*!nope\s*— stays in the title$/)
  })

  it('a second !status is a repeat: its own line, left in the title', () => {
    const onSubmit = vi.fn()
    render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
    changeInput('fix it !doing !blocked ')
    expect(chipTexts()).toContain('Doing')
    expect(screen.getByText('Repeated:').parentElement).toHaveTextContent(/^Repeated:\s*!blocked\s*— stays in the title; the first !status counts$/)
    fireEvent.keyDown(getInput(), { key: 'Enter' })
    expect((onSubmit.mock.calls[0]![0] as QuickAddDraft).title).toBe('fix it !blocked')
  })

  it('/status is an unknown command now', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    changeInput('fix it /status doing ')
    expect(chipTexts()).not.toContain('Doing')
    expect(screen.getByText('Unknown command:').parentElement).toHaveTextContent(/^Unknown command:\s*\/status\s*— stays in the title$/)
  })

  it('the footer names the ! trigger', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    expect(screen.getByText('!').parentElement).toHaveTextContent(/^! status$/)
  })

  describe('! statuses', () => {
    function typeTo(value: string) {
      const input = getInput()
      input.setSelectionRange(value.length, value.length)
      fireEvent.change(input, { target: { value } })
      return input
    }

    beforeEach(() => {
      useStatusStore.setState({ statuses: [
        doingStatus,
        { id: 101, name: 'Waiting', color: '#fa0', sortOrder: 1, icon: 'clock' },
        { id: 102, name: 'On Hold', color: '#888', sortOrder: 2 },
      ] })
    })

    it('! lists the statuses in Settings order with their glyphs; no Create row', () => {
      render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
      typeTo('Call legal !')
      const listbox = screen.getByRole('listbox', { name: 'Statuses' })
      const options = Array.from(listbox.querySelectorAll('[role="option"]'), (o) => o.textContent)
      expect(options).toEqual(['Doing', 'Waiting', 'On Hold'])
      expect(listbox.querySelectorAll('svg')).toHaveLength(3)
      typeTo('Call legal !zz')
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    })

    it('!wa ⏎ adds the task with the status', async () => {
      const onSubmit = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeTo('Call legal !wa')
      expect(screen.getByRole('option', { name: 'Waiting' })).toHaveAttribute('aria-selected', 'true')
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'Enter' }) })
      const draft = onSubmit.mock.calls[0]![0] as QuickAddDraft
      expect(draft.rawTitle).toBe('Call legal !Waiting ')
      expect(draft.title).toBe('Call legal')
      expect(draft.resolved.statusId).toBe(101)
    })

    it('Tab picks a status with a space in its name, quoted', async () => {
      render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
      typeTo('Call legal !on')
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'Tab' }) })
      expect(getInput().value).toBe('Call legal !"On Hold" ')
      expect(chipTexts()).toContain('On Hold')
    })
  })

  describe('slash menu', () => {
    function typeAtCaret(value: string) {
      const input = getInput()
      input.setSelectionRange(0, 0)
      fireEvent.change(input, { target: { value } })
      input.setSelectionRange(value.length, value.length)
      fireEvent.change(input, { target: { value } })
      return input
    }
    const options = () => screen.getAllByRole('option').map((o) => o.textContent ?? '')

    it('/ lists the commands; typing filters', () => {
      render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
      typeAtCaret('Call legal /')
      expect(screen.getByRole('listbox', { name: 'Commands' })).toBeInTheDocument()
      expect(options().map((t) => t.split(/[A-Z]/)[0])).toEqual([
        '/plan', '/due', '/followup', '/repeat', '/important', '/urgent', '/focus',
      ])
      typeAtCaret('Call legal /fo')
      expect(options()).toEqual(['/followupNext follow-up…', '/focusAdd to Focus'])
    })

    it('after ↑ / ↓, ⏎ picks a command (no submit)', async () => {
      const onSubmit = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeAtCaret('Call legal /fo')
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'ArrowDown' }) })
      expect(screen.getByRole('option', { name: /focus/ })).toHaveAttribute('aria-selected', 'true')
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'ArrowUp' }) })
      expect(screen.getByRole('option', { name: /followup/ })).toHaveAttribute('aria-selected', 'true')
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'Enter' }) })
      expect(onSubmit).not.toHaveBeenCalled()
      expect(getInput().value).toBe('Call legal /followup ')
      // An argument command goes on to its argument.
      expect(screen.getByRole('listbox', { name: 'Next follow-up' })).toBeInTheDocument()
    })

    it('a date argument shows the live parse, or the error', () => {
      render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
      typeAtCaret('Renew /due tomorrow')
      expect(screen.getByRole('listbox', { name: 'Due date' })).toBeInTheDocument()
      expect(screen.getAllByRole('option')).toHaveLength(1)
      typeAtCaret('Renew /due frday')
      expect(screen.getByRole('alert')).toHaveTextContent('Can\'t read "frday"')
    })

    it('⏎ on an unreadable argument adds the task with the argument left in the title', async () => {
      const onSubmit = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeAtCaret('Renew /due frday')
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'Enter' }) })
      expect(onSubmit).toHaveBeenCalledTimes(1)
      const draft = onSubmit.mock.calls[0]![0] as QuickAddDraft
      expect(draft.title).toBe('Renew /due frday')
      expect(draft.resolved.dueDate).toBeUndefined()
    })

    it('⏎ while the popup is open adds the task, a half-typed token resolved to its best match', async () => {
      const onSubmit = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeAtCaret('Call legal /ur')
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'Enter' }) })
      expect(onSubmit).toHaveBeenCalledTimes(1)
      const draft = onSubmit.mock.calls[0]![0] as QuickAddDraft
      expect(draft.title).toBe('Call legal')
      expect(draft.rawTitle).toBe('Call legal /urgent ')
      expect(draft.resolved.urgent).toBe(true)
    })

    it('⏎ on a half-typed date argument adds the task with the suggested date', async () => {
      const onSubmit = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeAtCaret('Renew /due tom')
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'Enter' }) })
      const draft = onSubmit.mock.calls[0]![0] as QuickAddDraft
      expect(draft.title).toBe('Renew')
      expect(draft.resolved.dueDate).toBeInstanceOf(Date)
    })

    it('⏎ on a date still being typed (no suggestion) adds the task with it left in the title', async () => {
      const onSubmit = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeAtCaret('Renew /due 24')
      expect(screen.getByRole('listbox', { name: 'Due date' })).toBeInTheDocument()
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'Enter' }) })
      expect(onSubmit).toHaveBeenCalledTimes(1)
      expect((onSubmit.mock.calls[0]![0] as QuickAddDraft).title).toBe('Renew /due 24')
    })

    it('Tab picks the active row while the popup is open (no Details, no submit)', async () => {
      const onSubmit = vi.fn()
      const onOpenFullEditor = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} onOpenFullEditor={onOpenFullEditor} />)
      typeAtCaret('Call legal /ur')
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'Tab' }) })
      expect(getInput().value).toBe('Call legal /urgent ')
      expect(onSubmit).not.toHaveBeenCalled()
      expect(onOpenFullEditor).not.toHaveBeenCalled()
    })

    it('a title of tokens only: ⏎ adds nothing and says the task needs a title', async () => {
      const onSubmit = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      changeInput('@anna /urgent ')
      expect(screen.queryByText('No title:')).not.toBeInTheDocument()
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'Enter' }) })
      expect(onSubmit).not.toHaveBeenCalled()
      expect(screen.getByText('No title:')).toBeInTheDocument()
      // Typing again takes the line away.
      changeInput('Call @anna /urgent ')
      expect(screen.queryByText('No title:')).not.toBeInTheDocument()
    })

    it('Esc closes only the popup and leaves the text', async () => {
      const onClose = vi.fn()
      render(<QuickAddBar open onClose={onClose} onSubmit={noop} />)
      typeAtCaret('Call /ur')
      await flushSelectEvents()
      expect(screen.getByRole('listbox')).toBeInTheDocument()
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'Escape' }) })
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
      expect(onClose).not.toHaveBeenCalled()
      expect(getInput().value).toBe('Call /ur')
    })

    it('Tab hands the parsed commands to the editor draft', () => {
      const onOpenFullEditor = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={noop} onOpenFullEditor={onOpenFullEditor} />)
      changeInput('Call legal /urgent /focus /due fri /followup none ')
      fireEvent.keyDown(getInput(), { key: 'Tab' })
      const draft = onOpenFullEditor.mock.calls[0]![0] as QuickAddDraft
      expect(draft.rawTitle).toBe('Call legal /urgent /focus /due fri /followup none ')
      expect(draft.resolved).toMatchObject({ urgent: true, focus: true, followupNone: true, title: 'Call legal' })
      expect(draft.resolved.dueDate).toBeInstanceOf(Date)
    })
  })

  describe('@ create row', () => {
    function typeAtCaret(value: string) {
      const input = getInput()
      input.setSelectionRange(0, 0)
      fireEvent.change(input, { target: { value } })
      input.setSelectionRange(value.length, value.length)
      fireEvent.change(input, { target: { value } })
      return input
    }

    it('offers "Create @Name" when nobody matches; Tab inserts the token', async () => {
      await db.people.clear()
      const onSubmit = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeAtCaret('Call legal @Marco')
      await flushSelectEvents()
      const listbox = screen.getByRole('listbox', { name: 'People' })
      const option = screen.getByRole('option', { name: 'Create @Marco' })
      expect(listbox).toContainElement(option)
      expect(option).toHaveAttribute('aria-selected', 'true')

      await act(async () => { fireEvent.keyDown(getInput(), { key: 'Tab' }) })
      expect(getInput().value).toBe('Call legal @Marco ')
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
      expect(onSubmit).not.toHaveBeenCalled()
      expect(screen.getByText('New person:')).toBeInTheDocument()
      // The pick made Marco: the test ends once he is stored, not with the
      // write in flight (the stores' seeded people aren't stored, so the
      // database gives him an id the store already shows for another).
      await vi.waitFor(async () => expect((await db.people.toArray()).map((p) => p.name)).toContain('Marco'))
    })

    it('⏎ on the create row adds the task with the new person', async () => {
      const onSubmit = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeAtCaret('Call legal @Marco')
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'Enter' }) })
      const draft = onSubmit.mock.calls[0]![0] as QuickAddDraft
      expect(draft.title).toBe('Call legal')
      expect(draft.resolved.unmatchedPersons).toEqual(['Marco'])
    })

    it('⏎ on a half-typed name adds the task with the best match', async () => {
      const onSubmit = vi.fn()
      render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
      typeAtCaret('Review @ann')
      await act(async () => { fireEvent.keyDown(getInput(), { key: 'Enter' }) })
      const draft = onSubmit.mock.calls[0]![0] as QuickAddDraft
      expect(draft.title).toBe('Review')
      expect(draft.resolved.personIds).toEqual([1])
      expect(draft.resolved.unmatchedPersons).toEqual([])
    })

    it('a partial match lists matches only — no create row', () => {
      render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
      typeAtCaret('Review @ann')
      expect(screen.getByRole('option', { name: 'Anna' })).toBeInTheDocument()
      expect(screen.queryByRole('option', { name: /create/ })).not.toBeInTheDocument()
    })

    it('an exact initials match lists that person instead of offering create', () => {
      usePersonStore.setState({ people: [anna, bob, { id: 3, name: 'Alice Chen', initials: 'AC' }] })
      render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
      // "ac" is no substring of "alice chen", but the resolver matches the initials.
      typeAtCaret('Review @ac')
      expect(screen.getByRole('option', { name: 'Alice Chen' })).toBeInTheDocument()
      expect(screen.queryByRole('option', { name: /create/ })).not.toBeInTheDocument()
    })

    it('no create row while a quoted name is being typed', () => {
      render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
      typeAtCaret('Call @"Marco')
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    })
  })

  it('the footer names @ person, # tag and / command — no dates, no status prefix', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    const text = screen.getByRole('dialog').textContent ?? ''
    expect(text).toContain('@ person')
    expect(text).toContain('# tag')
    expect(text).toContain('/ command')
    expect(text).toContain('Details Tab')
    expect(text).toContain('⏎ add')
    expect(text).toContain('Esc close')
    expect(text).not.toContain(': status')
    expect(text.toLowerCase()).not.toContain('tomorrow')
    expect(text.toLowerCase()).not.toContain('project')
  })
})

describe('QuickAddBar — parse override', () => {
  beforeEach(() => {
    seedStores()
  })
  afterEach(() => cleanup())

  it('uses the supplied parse function for chip rendering', () => {
    const parse = vi.fn((input: string) => ({
      title: input.replace(/\s*FIXED$/, ''),
      people: [anna],
      tags: ['debug'],
      unmatchedPersons: [],
      unmatchedStatuses: [],
    }))
    render(<QuickAddBar open onClose={noop} onSubmit={noop} parse={parse} />)
    changeInput('something FIXED')
    expect(parse).toHaveBeenCalled()
    expect(screen.getByText('@Anna')).toBeInTheDocument()
    expect(screen.getByText('#debug')).toBeInTheDocument()
  })
})

describe('QuickAddBar — render guarantees', () => {
  beforeEach(() => {
    seedStores()
  })
  afterEach(() => cleanup())

  it('does not render console errors or warnings on mount', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    act(() => {
      render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    })

    expect(errSpy).not.toHaveBeenCalled()
    expect(warnSpy).not.toHaveBeenCalled()

    errSpy.mockRestore()
    warnSpy.mockRestore()
  })
})

describe('QuickAddBar — preset (e.g. a list’s "+ Add task")', () => {
  beforeEach(() => seedStores())
  afterEach(() => cleanup())

  it('shows the preset markers before anything is typed', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} preset={{ urgent: true, important: true }} />)
    const texts = chipTexts()
    expect(texts.slice(0, 2)).toEqual(['Urgent', 'Important'])
  })

  it('a typed /urgent adds to the preset (one chip each)', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} preset={{ important: true }} />)
    changeInput('Book caterer /urgent')
    expect(chipTexts().filter((t) => t === 'Urgent' || t === 'Important')).toEqual(['Urgent', 'Important'])
  })

  it('no preset: no chips row until something is typed', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    expect(chipTexts()).toEqual([])
  })

  it('a No preset marker (a list that wants it off) shows no chip; alone it is no preset', () => {
    const { rerender } = render(<QuickAddBar open onClose={noop} onSubmit={noop} preset={{ urgent: false, important: true }} />)
    const texts = chipTexts()
    expect(texts[0]).toBe('Important')
    expect(texts).not.toContain('Urgent')
    rerender(<QuickAddBar open onClose={noop} onSubmit={noop} preset={{ urgent: false }} />)
    expect(chipTexts()).toEqual([])
  })
})

describe('QuickAddBar — a preset’s people, tags and status (a list’s "+ Add task")', () => {
  const work = { id: 7, name: 'work', color: '#0a0' }
  const home = { id: 8, name: 'home', color: '#00a' }
  const waiting: PersistedStatus = { id: 101, name: 'Waiting', color: '#fa0', sortOrder: 1 }
  const preset = { urgent: true, personIds: [anna.id], tagIds: [work.id], statusId: waiting.id }

  beforeEach(() => {
    seedStores()
    useTagStore.setState({ tags: [work, home] })
    useStatusStore.setState({ statuses: [doingStatus, waiting] })
  })
  afterEach(() => { cleanup() })

  /** The chips row's texts without the default follow-up's. */
  function shownChips() {
    return chipTexts().filter((t) => !t.includes('default'))
  }
  function pressRemove(name: string) {
    const button = screen.getByRole('button', { name })
    fireEvent.mouseDown(button)
    fireEvent.click(button)
  }

  it('each seeded value shows as the chip typing it would show, before anything is typed', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} preset={preset} />)
    expect(getInput()).toHaveValue('')
    expect(shownChips()).toEqual(['Urgent', '#work', 'AN@Anna', 'Waiting'])
    const group = screen.getByRole('group', { name: 'What the task gets' })
    expect(Array.from(group.querySelectorAll('button'), (b) => b.getAttribute('aria-label'))).toEqual(
      expect.arrayContaining(['Remove Urgent', 'Remove #work', 'Remove @Anna', 'Remove status']),
    )
  })

  it('looks as typed: the same chips as `/urgent #work @Anna !Waiting`', () => {
    const { unmount } = render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    changeInput('/urgent #work @Anna !Waiting')
    const typed = shownChips()
    unmount()
    render(<QuickAddBar open onClose={noop} onSubmit={noop} preset={preset} />)
    expect(shownChips()).toEqual(typed)
  })

  it('a ×: the chip goes, the text is untouched, and the submit names what was removed', () => {
    const onSubmit = vi.fn()
    render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} preset={preset} />)
    changeInput('Call vendor')
    pressRemove('Remove @Anna')
    pressRemove('Remove #work')
    pressRemove('Remove status')
    expect(getInput()).toHaveValue('Call vendor')
    expect(shownChips()).toEqual(['Urgent'])
    fireEvent.keyDown(getInput(), { key: 'Enter' })
    expect((onSubmit.mock.calls[0]?.[0] as QuickAddDraft).removedPreset).toEqual({ personIds: [anna.id], tagIds: [work.id], status: true })
  })

  it('a typed !status replaces the preset’s chip; cutting it brings the preset’s back', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} preset={preset} />)
    changeInput('Call !Doing')
    expect(shownChips()).toContain('Doing')
    expect(shownChips()).not.toContain('Waiting')
    pressRemove('Remove status')
    expect(getInput()).toHaveValue('Call')
    expect(shownChips()).toContain('Waiting')
  })

  it('a typed person or tag beside the preset’s adds a chip; one typed too shows once, and its × removes both', () => {
    const onSubmit = vi.fn()
    render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} preset={preset} />)
    changeInput('Call @Bob #home')
    expect(shownChips()).toEqual(['Urgent', '#work', '#home', 'AN@Anna', 'BO@Bob', 'Waiting'])
    changeInput('Call @Anna #work')
    expect(shownChips()).toEqual(['Urgent', '#work', 'AN@Anna', 'Waiting'])
    pressRemove('Remove @Anna')
    pressRemove('Remove #work')
    expect(getInput()).toHaveValue('Call')
    expect(shownChips()).toEqual(['Urgent', 'Waiting'])
    fireEvent.keyDown(getInput(), { key: 'Enter' })
    expect((onSubmit.mock.calls[0]?.[0] as QuickAddDraft).removedPreset).toEqual({ personIds: [anna.id], tagIds: [work.id] })
  })

  it('Details hands on what was removed', () => {
    const onOpenFullEditor = vi.fn()
    render(<QuickAddBar open onClose={noop} onSubmit={noop} onOpenFullEditor={onOpenFullEditor} preset={preset} />)
    pressRemove('Remove #work')
    fireEvent.keyDown(getInput(), { key: 'Tab' })
    expect((onOpenFullEditor.mock.calls[0]?.[0] as QuickAddDraft).removedPreset).toEqual({ tagIds: [work.id] })
  })

  it('a removed chip comes back the next time the bar opens; a person, tag or status that no longer exists shows none', () => {
    const { rerender } = render(<QuickAddBar open onClose={noop} onSubmit={noop} preset={preset} />)
    pressRemove('Remove @Anna')
    rerender(<QuickAddBar open={false} onClose={noop} onSubmit={noop} preset={preset} />)
    rerender(<QuickAddBar open onClose={noop} onSubmit={noop} preset={preset} />)
    expect(shownChips()).toContain('AN@Anna')
    rerender(<QuickAddBar open onClose={noop} onSubmit={noop} preset={{ personIds: [999], tagIds: [999], statusId: 999 }} />)
    expect(chipTexts()).toEqual([])
  })
})

describe('QuickAddBar — submit', () => {
  beforeEach(seedStores)
  afterEach(() => { cleanup() })

  it('a task that could not be stored keeps the bar open with the text as typed; the next Enter tries again', async () => {
    const onClose = vi.fn()
    const onSubmit = vi.fn<(d: QuickAddDraft) => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    render(<QuickAddBar open onClose={onClose} onSubmit={onSubmit} />)
    changeInput('Call plumber @Anna /urgent ')
    await act(async () => { fireEvent.keyDown(getInput(), { key: 'Enter' }) })
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    expect(getInput()).toHaveValue('Call plumber @Anna /urgent ')

    await act(async () => { fireEvent.keyDown(getInput(), { key: 'Enter' }) })
    expect(onSubmit).toHaveBeenCalledTimes(2)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Esc while a submit runs asks nothing and leaves the bar to close by itself', async () => {
    let finish!: (ok: boolean) => void
    const onSubmit = vi.fn(() => new Promise<boolean>((r) => { finish = r }))
    const onClose = vi.fn()
    render(<QuickAddBar open onClose={onClose} onSubmit={onSubmit} />)
    changeInput('Once')
    fireEvent.keyDown(getInput(), { key: 'Enter' })
    fireEvent.keyDown(getInput(), { key: 'Escape' })
    expect(useUIStore.getState().confirmPrompts).toEqual([])
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => { finish(true) })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a second Enter while the first submit runs does nothing', async () => {
    let finish!: (ok: boolean) => void
    const onSubmit = vi.fn(() => new Promise<boolean>((r) => { finish = r }))
    const onClose = vi.fn()
    render(<QuickAddBar open onClose={onClose} onSubmit={onSubmit} />)
    changeInput('Once')
    fireEvent.keyDown(getInput(), { key: 'Enter' })
    fireEvent.keyDown(getInput(), { key: 'Enter' })
    expect(onSubmit).toHaveBeenCalledTimes(1)
    await act(async () => { finish(true) })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a submit that rejects keeps the bar open, and the next Enter tries again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const onClose = vi.fn()
    const onSubmit = vi.fn<(d: QuickAddDraft) => Promise<boolean>>().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(true)
    render(<QuickAddBar open onClose={onClose} onSubmit={onSubmit} />)
    changeInput('Retry me')
    await act(async () => { fireEvent.keyDown(getInput(), { key: 'Enter' }) })
    expect(onClose).not.toHaveBeenCalled()
    expect(getInput()).toHaveValue('Retry me')
    await act(async () => { fireEvent.keyDown(getInput(), { key: 'Enter' }) })
    expect(onSubmit).toHaveBeenCalledTimes(2)
    expect(onClose).toHaveBeenCalledTimes(1)
    vi.restoreAllMocks()
  })

  it('a submit that finishes after the bar was closed and opened again does not close the new one', async () => {
    let finish!: (ok: boolean) => void
    const onSubmit = vi.fn(() => new Promise<boolean>((r) => { finish = r }))
    const onClose = vi.fn()
    const { rerender } = render(<QuickAddBar open onClose={onClose} onSubmit={onSubmit} />)
    changeInput('Slow')
    fireEvent.keyDown(getInput(), { key: 'Enter' })
    rerender(<QuickAddBar open={false} onClose={onClose} onSubmit={onSubmit} />)
    rerender(<QuickAddBar open onClose={onClose} onSubmit={onSubmit} />)
    await act(async () => { finish(true) })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('a plain (void) submit closes the bar at once', () => {
    const onClose = vi.fn()
    render(<QuickAddBar open onClose={onClose} onSubmit={noop} />)
    changeInput('Plain')
    fireEvent.keyDown(getInput(), { key: 'Enter' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('QuickAddBar — chip ×', () => {
  beforeEach(seedStores)
  afterEach(() => { cleanup() })

  /** Types `text` with the caret at `caret` (the end by default). */
  function typeAt(text: string, caret = text.length) {
    const input = changeInput(text)
    input.focus()
    input.setSelectionRange(caret, caret)
    return input
  }

  /** Presses and clicks a chip's × as a mouse does; returns whether the press kept the focus. */
  function pressRemove(name: string): boolean {
    const button = screen.getByRole('button', { name })
    const kept = !fireEvent.mouseDown(button)
    fireEvent.click(button)
    return kept
  }

  it('every chip has a × that is not a Tab stop; the caption has none', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} preset={{ focus: true, caption: 'With 2 subtasks' }} />)
    typeAt('Fix @Anna @Zed #x /due tomorrow /repeat daily !Doing /urgent')
    const group = screen.getByRole('group', { name: 'What the task gets' })
    const buttons = Array.from(group.querySelectorAll('button'))
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Remove Focus', 'Remove Urgent', 'Remove #x', 'Remove @Anna', 'Remove @Zed',
      'Remove due date', 'No follow-up', 'Remove repeat', 'Remove status',
    ])
    for (const b of buttons) expect(b.tabIndex).toBe(-1)
    expect(screen.getByText('With 2 subtasks').querySelector('button')).toBeNull()
  })

  it('a tag chip: × cuts the tag from the text; the focus and the caret stay in the field', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    const input = typeAt('Fix #work the build')
    expect(pressRemove('Remove #work')).toBe(true)
    expect(input).toHaveValue('Fix the build')
    expect(chipTexts()).not.toContain('#work')
    expect(document.activeElement).toBe(input)
    expect(input.selectionStart).toBe('Fix the build'.length)
  })

  it('a caret before the cut stays put', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    const input = typeAt('Fix #work the build', 2)
    pressRemove('Remove #work')
    expect(input.selectionStart).toBe(2)
  })

  it('person and new-person chips', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    const input = typeAt('Call @Anna and @Zed')
    pressRemove('Remove @Anna')
    expect(input).toHaveValue('Call and @Zed')
    pressRemove('Remove @Zed')
    expect(input).toHaveValue('Call and')
    expect(screen.queryByText('New person:')).not.toBeInTheDocument()
  })

  it('a name typed twice shows one new-person chip, and its × cuts both', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    const input = typeAt('Ask @Zed and @zed')
    expect(screen.getAllByRole('button', { name: /^Remove @Zed$/i })).toHaveLength(1)
    pressRemove('Remove @Zed')
    expect(input).toHaveValue('Ask and')
  })

  it('marker, due, repeat and status chips', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    const input = typeAt('Standup /urgent /due today /repeat daily !Doing')
    pressRemove('Remove Urgent')
    expect(input).toHaveValue('Standup /due today /repeat daily !Doing')
    pressRemove('Remove repeat')
    expect(input).toHaveValue('Standup /due today !Doing')
    pressRemove('Remove status')
    expect(input).toHaveValue('Standup /due today')
    pressRemove('Remove due date')
    expect(input).toHaveValue('Standup')
    expect(chipTexts()).toHaveLength(1) // the default follow-up
  })

  it('/plan: a chip with the hollow bar after the due date’s; its × cuts the command; an unreadable date says so', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    const input = typeAt('Deck /due today /plan tomorrow')
    const chip = document.querySelector('[data-chip="plan"]') as HTMLElement
    expect(chip).not.toBeNull()
    expect(chip.querySelector('svg rect')).not.toBeNull()
    expect(chip.previousElementSibling).toHaveAttribute('data-tint', 'due')
    pressRemove('Remove planned day')
    expect(input).toHaveValue('Deck /due today')
    expect(document.querySelector('[data-chip="plan"]')).toBeNull()
    changeInput('Deck /plan soon ')
    expect(screen.getByText("Can't read date:")).toBeInTheDocument()
  })

  it('removing the due date leaves /repeat to the Ignored line', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    const input = typeAt('Standup /due today /repeat daily')
    pressRemove('Remove due date')
    expect(input).toHaveValue('Standup /repeat daily')
    expect(screen.getByText('Ignored:')).toBeInTheDocument()
  })

  it('the follow-up: default → No follow-up → default', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    const input = typeAt('Vendor call')
    expect(chipTexts()[0]).toMatch(/· default$/)
    pressRemove('No follow-up')
    expect(input).toHaveValue('Vendor call /followup none')
    expect(chipTexts()).toEqual(['No follow-up'])
    expect(input.selectionStart).toBe('Vendor call'.length)
    pressRemove('Use the default follow-up')
    expect(input).toHaveValue('Vendor call')
    expect(chipTexts()[0]).toMatch(/· default$/)
  })

  it('new tasks without a follow-up (Settings): no default chip; a typed one shows, its × removes it', () => {
    useSettingsStore.setState({ autoFollowup: false })
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    const input = typeAt('Vendor call')
    expect(chipTexts()).toEqual([])
    changeInput('Vendor /followup 2w call')
    expect(chipTexts()).toHaveLength(1)
    pressRemove('Remove follow-up')
    expect(input).toHaveValue('Vendor call')
    expect(chipTexts()).toEqual([])
  })

  it('a set follow-up: × goes back to the default', () => {
    render(<QuickAddBar open onClose={noop} onSubmit={noop} />)
    const input = typeAt('Vendor /followup 2w call')
    pressRemove('Use the default follow-up')
    expect(input).toHaveValue('Vendor call')
    expect(chipTexts()[0]).toMatch(/· default$/)
  })

  it('Enter after a × adds the task without what was removed', () => {
    const onSubmit = vi.fn()
    render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} />)
    const input = typeAt('Fix the build #work @Anna')
    pressRemove('Remove #work')
    fireEvent.keyDown(input, { key: 'Enter' })
    const draft = onSubmit.mock.calls[0]?.[0] as QuickAddDraft
    expect(draft.title).toBe('Fix the build')
    expect(draft.resolved.tags).toEqual([])
    expect(draft.resolved.personIds).toEqual([anna.id])
    expect(draft.removedPreset).toBeUndefined()
  })

  it('a preset marker: × drops it from the preset, and the submit says so', () => {
    const onSubmit = vi.fn()
    render(<QuickAddBar open onClose={noop} onSubmit={onSubmit} preset={{ urgent: true, important: true }} />)
    pressRemove('Remove Urgent')
    expect(chipTexts()[0]).toBe('Important')
    expect(chipTexts()).not.toContain('Urgent')
    const input = typeAt('Book caterer')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect((onSubmit.mock.calls[0]?.[0] as QuickAddDraft).removedPreset).toEqual({ markers: ['urgent'] })
  })

  it('a marker both typed and preset: × removes both', () => {
    const onOpenFullEditor = vi.fn()
    render(<QuickAddBar open onClose={noop} onSubmit={noop} onOpenFullEditor={onOpenFullEditor} preset={{ important: true }} />)
    const input = typeAt('Book /important caterer')
    pressRemove('Remove Important')
    expect(input).toHaveValue('Book caterer')
    expect(chipTexts()).not.toContain('Important')
    fireEvent.keyDown(input, { key: 'Tab' })
    expect((onOpenFullEditor.mock.calls[0]?.[0] as QuickAddDraft).removedPreset).toEqual({ markers: ['important'] })
  })

  it('a removed preset marker comes back the next time the bar opens', () => {
    const preset = { urgent: true }
    const { rerender } = render(<QuickAddBar open onClose={noop} onSubmit={noop} preset={preset} />)
    pressRemove('Remove Urgent')
    expect(chipTexts()).toEqual([])
    rerender(<QuickAddBar open={false} onClose={noop} onSubmit={noop} preset={preset} />)
    rerender(<QuickAddBar open onClose={noop} onSubmit={noop} preset={preset} />)
    expect(chipTexts()[0]).toBe('Urgent')
  })

  it('a × does not close the bar', () => {
    const onClose = vi.fn()
    render(<QuickAddBar open onClose={onClose} onSubmit={noop} />)
    typeAt('Fix #work')
    pressRemove('Remove #work')
    expect(onClose).not.toHaveBeenCalled()
  })
})
