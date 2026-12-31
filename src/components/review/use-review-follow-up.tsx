import { useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react'
import type { PersistedTodoItem } from '../../models'
import { useFollowupInput } from '../../hooks/use-followup-input'
import { useLatestRef } from '../../hooks/use-latest-ref'
import { useToday } from '../../hooks/use-today'
import { markFollowedUpWithUpdate } from '../../services/mark-followed-up'
import { reportFailedSave } from '../../stores/failed-save'
import { useTodoStore } from '../../stores/todo-store'
import { isFollowedUpToday } from '../../utils/followup'
import { statusUpdateText } from '../../utils/status-updates'
import { followedUpWords, sameDay, useNextFollowupField } from '../shared/followup/use-next-followup-field'
import { useTooltip } from '../shared/use-tooltip'
import { useReviewSession, useReviewSessionApi } from './review-session-context'

/**
 * A review card's follow-up (the Review widget's card and its
 * faces): the update line's text (the session's draft for the task), the
 * Next follow-up field — starting on what Mark followed up would leave (the
 * follow-up popover's rule), a date typed and not set kept for the task —
 * and Mark followed up: the notes first (`flushNotes`), then the follow-up
 * with the update line's text as one undo step (`markFollowedUpWithUpdate`),
 * the next card opening at once. ⏎ on a typed update (`addUpdate`) writes
 * the same and stays on the card.
 */
export function useReviewFollowUp(todo: PersistedTodoItem, flushNotes: () => Promise<unknown>, updateRef: RefObject<HTMLInputElement | null>) {
  const todoId = todo.id
  const session = useReviewSessionApi()
  const today = useToday()
  const draft = useReviewSession((s) => s.drafts[todoId] ?? '')
  const isLast = useReviewSession((s) => s.index >= s.order.length - 1)

  /** `run` after the notes typed so far (each edit its own undo step, in order). */
  const afterNotes = (run: () => unknown) => { void flushNotes().finally(run) }

  const current = todo.nextFollowupAt ?? null
  const field = useNextFollowupField(current, today)
  const { input, untouched, fieldDate } = field
  // A date typed and not set yet is kept for the task (Back brings it back).
  const typeNext = (text: string) => {
    input.change(text)
    session.getState().setNextDraft(todoId, text.trim() === '' ? null : text)
  }
  const settleNext = (date: Date | null) => {
    if (date) input.settle(date)
    else input.change('')
    session.getState().setNextDraft(todoId, null)
  }
  // Coming back to the card: the date typed before, as typed.
  const inputLatest = useLatestRef(input)
  useLayoutEffect(() => {
    const typed = session.getState().nextDrafts[todoId]
    if (typed != null) inputLatest.current.change(typed)
  }, [todoId, inputLatest, session])
  const hasUpdate = statusUpdateText(draft) !== ''
  const doneToday = isFollowedUpToday(todo, today)

  const setNext = (date: Date | null) => afterNotes(() => useTodoStore.getState().update(todoId, { nextFollowupAt: date ?? undefined }))
  /** A date for the next follow-up (⏎ in the field, a quick button): set now, the field showing it; then on to the update line. */
  const apply = (date: Date | null) => {
    setNext(date)
    settleNext(date)
    updateRef.current?.focus()
  }
  /** The field's ×: no next follow-up, at once; the field stays empty (Mark followed up then leaves none). */
  const clearNext = () => {
    settleNext(null)
    if (current !== null) setNext(null)
  }
  const onNextKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    e.preventDefault()
    if (e.repeat || fieldDate === 'invalid') return
    if (field.differs) apply(fieldDate)
    else updateRef.current?.focus()
  }

  /**
   * The follow-up's write: the notes first, then the follow-up (with the
   * update line's text: one undo step). Once the follow-up is written the
   * task is marked and its typed text cleared — a write that fails leaves
   * both, the text there to try again. With `stay` the card stays, showing
   * what it wrote; else the next card opens at once (the last card stays).
   */
  const record = (stay: boolean) => {
    if (fieldDate === 'invalid') return
    const options = field.followUpNext === undefined ? {} : { next: field.followUpNext }
    const text = draft
    const nextText = session.getState().nextDrafts[todoId]
    const before = useTodoStore.getState().todos.find((t) => t.id === todoId)?.lastFollowupAt?.getTime()
    afterNotes(async () => {
      try {
        await markFollowedUpWithUpdate([todoId], options, text)
      } catch (err: unknown) {
        console.error('[review] the follow-up could not be recorded', err)
        reportFailedSave(err)
        return
      }
      // Written: the task's last follow-up moved (a failed write leaves it, and says so itself).
      const after = useTodoStore.getState().todos.find((t) => t.id === todoId)?.lastFollowupAt?.getTime()
      if (after == null || after === before) return
      const state = session.getState()
      state.mark(todoId, 'done')
      // Only the text that was sent: what was typed since stays.
      if ((state.drafts[todoId] ?? '') === text) state.setDraft(todoId, '')
      if (state.nextDrafts[todoId] === nextText) state.setNextDraft(todoId, null)
    })
    if (isLast || stay) {
      // The card stays: it shows what it wrote.
      if (!untouched && fieldDate) input.settle(fieldDate)
      updateRef.current?.focus()
    }
    if (!stay) session.getState().next()
  }
  /** Mark followed up (the button; ⏎ in an empty update line): the write, then the next card. */
  const followUp = () => record(false)
  /** ⏎ on a typed update: the same write, the card staying — more can be added, or its dates set. */
  const addUpdate = () => record(true)

  // ── Last follow-up: a field, the editor's rules (a date, never in the future; ⏎ / Tab / blur
  // commit, Esc reverts) — written after the notes, its own undo step.
  const storedLast = todo.lastFollowupAt
  const lastInput = useFollowupInput(storedLast, 'last', today)
  // ⏎ commits and moves on: the blur that follows has nothing more to write.
  const lastCommitted = useRef(false)
  const setLast = (date: Date | null) => afterNotes(() => useTodoStore.getState().update(todoId, { lastFollowupAt: date ?? undefined }))
  const commitLast = () => {
    const ls = lastInput.state
    if (ls.kind === 'empty') {
      if (storedLast) setLast(null)
      lastInput.settle(null)
    } else if (ls.kind === 'valid') {
      if (!sameDay(ls.date, storedLast ?? null)) setLast(ls.date)
      lastInput.settle(ls.date)
    }
  }
  const last = {
    input: lastInput,
    stored: storedLast,
    onFocus: () => { lastCommitted.current = false },
    onBlur: () => {
      if (lastCommitted.current) {
        lastCommitted.current = false
        return
      }
      commitLast()
    },
    onKeyDown: (e: ReactKeyboardEvent<HTMLInputElement>) => {
      if (e.nativeEvent.isComposing) return
      if (e.key === 'Enter') {
        e.preventDefault()
        if (e.repeat || lastInput.state.kind === 'invalid') return
        commitLast()
        lastCommitted.current = true
        updateRef.current?.focus()
      } else if (e.key === 'Escape' && lastInput.dirty) {
        // Back to the stored date; the field keeps the focus (a second Esc is the host's).
        e.preventDefault()
        e.stopPropagation()
        lastInput.reset()
      }
    },
    /** The calendar's pick: set at once. */
    pick: (date: Date | null) => {
      if (!sameDay(date, storedLast ?? null)) setLast(date)
      lastInput.settle(date)
    },
  }

  // What Mark followed up will do, as the follow-up popover's tooltip says it (the Next field it reads is right above it).
  const followUpWords = followedUpWords({ ...field, current, today, nameDate: true })
  const { triggerProps: followUpTipProps, tooltip: followUpTip } = useTooltip(
    followUpWords + (hasUpdate && fieldDate !== 'invalid' ? ', and add the status update' : ''),
  )

  // The main button's words: `Mark reviewed` while it would leave no next follow-up (Next empty, nothing
  // proposed, or cleared); the same write either way.
  const markLabel = fieldDate === null ? 'Mark reviewed' : 'Mark followed up'

  return {
    todo,
    today,
    markLabel,
    draft,
    setDraft: (text: string) => session.getState().setDraft(todoId, text),
    input,
    untouched,
    current,
    fieldDate,
    hasUpdate,
    doneToday,
    typeNext,
    apply,
    clearNext,
    onNextKeyDown,
    followUp,
    addUpdate,
    afterNotes,
    last,
    followUpTipProps,
    followUpTip: followUpTip as ReactNode,
  }
}

export type ReviewFollowUp = ReturnType<typeof useReviewFollowUp>
