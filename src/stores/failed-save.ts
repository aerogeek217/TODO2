/**
 * Saying so when a change couldn't be saved.
 *
 * Most writes are fired and forgotten (`void store.toggleComplete(id)`): one
 * that fails is rolled back and rejects, with nobody there to say it. So the
 * write helpers (`optimistic`, `mutate`, `trackWrite`) keep with the error
 * what couldn't be done, and `reportUnhandledSaves` shows it for every
 * rejection no caller handled — once, however many writes one action ran
 * (what awaits them together rejects once). A caller that handles the
 * rejection says it itself, with its own words or with `reportFailedSave`.
 */

import { useUndoStore } from './undo-store'

/** What to tell the user, by the error a failed write rejected with. */
const messages = new WeakMap<object, string>()

const isObject = (error: unknown): error is object => typeof error === 'object' && error !== null

/** Keeps `message` with the error of a failed write; the first message stays (the write that knows best). */
export function markFailedSave(error: unknown, message: string): void {
  if (isObject(error) && !messages.has(error)) messages.set(error, message)
}

/** Tells the user what `error`'s write couldn't do. False, and nothing shown, when it isn't a failed write's. */
export function reportFailedSave(error: unknown): boolean {
  const message = isObject(error) ? messages.get(error) : undefined
  if (message === undefined) return false
  useUndoStore.getState().notify(message)
  return true
}

/** From now on, a failed write that nobody handled is reported; returns the way to stop. */
export function reportUnhandledSaves(): () => void {
  const onRejection = (e: PromiseRejectionEvent) => {
    // The write helper logged it already.
    if (reportFailedSave(e.reason)) e.preventDefault()
  }
  window.addEventListener('unhandledrejection', onRejection)
  return () => window.removeEventListener('unhandledrejection', onRejection)
}
