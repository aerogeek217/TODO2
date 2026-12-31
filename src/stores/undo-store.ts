import { create } from 'zustand'
import { NOTICE_SNACKBAR_MS, UNDO_SNACKBAR_MS } from '../constants'
import { registerModuleReset } from '../utils/module-reset'

/** A snackbar button that does something other than undo. */
export interface UndoSnackbarAction {
  label: string
  run: () => void
}

export interface UndoEntry {
  description: string
  /** A second line for the snackbar when the entry is pushed with it (e.g. how to finish what was done); not part of the entry's name. */
  detail?: string
  /**
   * An offer the snackbar makes beside Undo when the entry is pushed with
   * it (e.g. Complete task, after a checklist's last check): its own step
   * when taken, never run on its own.
   */
  action?: UndoSnackbarAction
  /**
   * Merges a run of pushes into one step: a push whose key matches the
   * newest entry's (with no group open) replaces that entry's redo instead of
   * adding an entry, so its undo still goes back to before
   * the first of them (a name typed letter by letter, a divider stepped by
   * the arrow keys). See `push`.
   */
  mergeKey?: string
  /**
   * The tasks the step completed (a recurring task moved to its next date
   * is not one): the snackbar offers their status beside Undo, and a pick
   * joins the step (`extendStep`).
   */
  completed?: readonly number[]
  undo: () => void | Promise<void>
  redo: () => void | Promise<void>
}

const MAX_STACK_SIZE = 50

/**
 * The handle of one open undo group (`beginGroup`): only its holder ends or
 * aborts it. Opaque — compared by identity.
 */
export interface UndoGroupToken { readonly __undoGroup: true }

/** The groups run through `runGroup`, in order: one at a time (the store has one open group). */
let groupQueue: Promise<unknown> = Promise.resolve()
registerModuleReset(() => { groupQueue = Promise.resolve() })

/**
 * Resolves once no group run through `runGroup` is open or waiting — an
 * undo or redo pressed meanwhile then takes the whole compound step, never
 * a part of it. A group opened with `beginGroup` alone
 * isn't waited for.
 */
async function groupsSettled(isOpen: () => boolean): Promise<void> {
  let queue = groupQueue
  while (isOpen()) {
    await queue
    if (queue === groupQueue) return
    queue = groupQueue
  }
}

/**
 * The undos and redos pressed, in order, until the last is done: each waits
 * for the one before it. A step shows before it is written, so the next
 * press often comes while it still is — it must not be lost.
 */
let pressed: Promise<void> | null = null

/** The steps of edits made while an undo or redo runs, added once it is done (`afterUndo`). */
let madeMeanwhile: (() => void)[] = []

/** What waits for the undo, redo or abort running to be done (`undoDone`). */
let onDone: (() => void)[] = []
registerModuleReset(() => { pressed = null; madeMeanwhile = []; onDone = [] })

/** Runs `press` — at once, or after the undos and redos pressed before it. */
function inTurn(press: () => Promise<void>): Promise<void> {
  const run = pressed ? pressed.then(press) : press()
  pressed = run
  return run.finally(() => { if (pressed === run) pressed = null })
}

/**
 * Thrown by an undo / redo that can't run yet for a reason the user can fix
 * (e.g. a layout that must be open first): the entry stays on its stack, and
 * the snackbar shows the error's message instead of "Couldn't undo: …".
 */
export class UndoRefused extends Error {}

/**
 * Thrown by an undo / redo whose subject is gone for good (its task was
 * deleted with no undo step — a purge of completed tasks): the entry is
 * dropped, never retried, and the snackbar shows the error's message — so
 * the next undo reaches the step before it instead of silently "undoing"
 * nothing.
 */
export class UndoGone extends Error {}

/** What the snackbar says when an undo / redo throws `e`. */
function failureMessage(e: unknown, fallback: string): string {
  return e instanceof UndoRefused ? e.message : fallback
}

/**
 * Runs `step` over `entries` in order; a part whose subject is gone
 * (`UndoGone`) is skipped — only when every part is gone does the whole step
 * throw it.
 */
async function eachPart(entries: readonly UndoEntry[], step: (entry: UndoEntry) => void | Promise<void>): Promise<void> {
  let gone: UndoGone | null = null
  let ran = false
  for (const entry of entries) {
    try {
      await step(entry)
      ran = true
    } catch (e) {
      if (!(e instanceof UndoGone)) throw e
      gone = e
    }
  }
  if (gone && !ran) throw gone
}

/**
 * A notice's options (`notify`): an offer beside it (`action`), and what to
 * do once it is gone without the offer taken (`onEnd`: it timed out, was
 * dismissed, or another snackbar replaced it — never when the store is
 * cleared, a data replace's reset, whose callers drop what it offered).
 */
interface NoticeOptions {
  action?: UndoSnackbarAction
  onEnd?: () => void
}

/** The open notice's `onEnd` and whether its offer was taken (`notify`). */
let noticeEnd: { onEnd: () => void; taken: boolean } | null = null
registerModuleReset(() => { noticeEnd = null })

/**
 * The snackbar is about to show something else or nothing: the open
 * notice's `onEnd` runs, unless its offer was taken.
 */
function endNotice(): void {
  const ending = noticeEnd
  noticeEnd = null
  if (ending && !ending.taken) ending.onEnd()
}

/**
 * One entry made of `grouped`: undo runs theirs newest first, redo oldest
 * first. With `completes` (a completion and what goes with it), it completed
 * what they completed; else it offers no status, as a step that does more
 * than complete tasks.
 */
function compoundOf(description: string, grouped: readonly UndoEntry[], completes = false): UndoEntry {
  const completed = completes ? [...new Set(grouped.flatMap((entry) => entry.completed ?? []))] : []
  return {
    description,
    ...(completed.length > 0 ? { completed } : {}),
    undo: () => eachPart([...grouped].reverse(), (entry) => entry.undo()),
    redo: () => eachPart(grouped, (entry) => entry.redo()),
  }
}

/**
 * The snackbar a step's push shows: its name, its second line, its offer,
 * and the tasks it completed (`completion`, with the step a status pick
 * joins).
 */
function snackbarOf(entry: UndoEntry): Snackbar {
  return {
    description: entry.description,
    ...(entry.detail ? { detail: entry.detail } : {}),
    ...(entry.action ? { action: entry.action } : {}),
    ...(entry.completed?.length ? { completion: { ids: entry.completed, entry } } : {}),
  }
}

/** True while `extendStep` runs: the pushes it joins to the step leave the snackbar showing. */
let extending = false
registerModuleReset(() => { extending = false })

/** `stack` with `entry` at `index` (or last, when the stack got shorter). */
function insertAt(stack: UndoEntry[], index: number, entry: UndoEntry): UndoEntry[] {
  const at = Math.min(index, stack.length)
  return [...stack.slice(0, at), entry, ...stack.slice(at)]
}

/**
 * What the snackbar shows. `notice`: a message with no Undo (`notify`);
 * `detail`: a second line; `action`: an offer beside Undo; `completion`: the
 * tasks the step completed, whose status it offers, and that step.
 */
export interface Snackbar {
  description: string
  notice?: true
  detail?: string
  action?: UndoSnackbarAction
  completion?: { ids: readonly number[]; entry: UndoEntry }
}

interface UndoState {
  undoStack: UndoEntry[]
  redoStack: UndoEntry[]
  isPerformingUndoRedo: boolean
  groupStartIndex: number | null
  /** The open group's handle (`beginGroup`), or null. */
  groupToken: UndoGroupToken | null
  snackbar: Snackbar | null
  snackbarTimerId: ReturnType<typeof setTimeout> | null

  /**
   * Adds `entry` as the newest step (and clears the redo stack). With a
   * `mergeKey` that the newest entry has too, and no group open, it merges
   * instead: the newest entry keeps its undo and its name and takes
   * `entry`'s redo (`mergeTarget` says beforehand whether it would). Returns the entry
   * that is now the newest.
   */
  push: (entry: UndoEntry, showSnackbar?: boolean) => UndoEntry
  /** The newest entry, when a push with `mergeKey` would merge into it; else `null`. */
  mergeTarget: (mergeKey: string) => UndoEntry | null
  /** Drops `entry` when it is the newest entry (a merged run that came back to where it started: nothing left to undo). */
  dropNewest: (entry: UndoEntry) => void
  /**
   * Undoes the newest entry and moves it to the redo stack — after the
   * undos and redos pressed before it, and the compound step in progress, if
   * any, has ended (it is then the newest entry). Never rejects: an entry whose undo throws stays where it was
   * (the next undo tries it again) and the snackbar says it couldn't be
   * undone.
   */
  undo: () => Promise<void>
  /** Redoes the newest undone entry (after a compound step in progress, as `undo`); a failure is handled as in `undo`. */
  redo: () => Promise<void>
  /**
   * Undo or Redo from the keyboard; `held`: the key's own repeat. A press
   * waits its turn, but a repeat that comes while a step is still being
   * written is dropped, so letting go of the key stops at once.
   */
  pressKey: (action: 'undo' | 'redo', held: boolean) => Promise<void>
  /**
   * Adds the step of an edit (`push`) now, or — made while an undo or redo
   * is still being written — as soon as that one is done, before the next
   * one pressed. For edits only a user makes: what an undo or redo itself
   * writes adds no step (`undoable`).
   */
  afterUndo: (push: () => void) => void
  /**
   * Mark the start of a compound operation. All entries pushed until
   * `endGroup(token)` are merged into one; while the group is open, pushes
   * show no snackbar. Returns the group's handle. Callers use `runGroup`,
   * which waits for any group before it — a second `beginGroup` while one is
   * open warns and starts a new group (the first one's entries stay as they
   * were pushed, and its token ends nothing).
   */
  beginGroup: () => UndoGroupToken
  /**
   * Merge all entries pushed since `beginGroup()` into a single undo entry.
   * A token that isn't the open group's does nothing (and warns).
   */
  endGroup: (token: UndoGroupToken, description: string, showSnackbar?: boolean, completes?: boolean) => void
  /**
   * Ends the open group by taking back what it holds, newest first — a
   * compound operation that failed part-way leaves nothing behind and no
   * entry. Resolves `false` when an entry can't be taken back: the entries
   * not taken back then stay, as one entry named `description`, for the
   * user to undo. Shows no snackbar (the caller says what happened). A
   * token that isn't the open group's takes nothing back (and warns).
   */
  abortGroup: (token: UndoGroupToken, description: string) => Promise<boolean>
  /**
   * Runs `fn` as one compound operation: after every group run before it
   * has settled, inside a group of its own (`fn` gets its token). When `fn`
   * settles — resolves or throws — with the group still open, the group
   * ends as one entry named `description` (a function: read then, e.g. a
   * count of what went in) with the undo snackbar; `fn` may close it itself
   * first (`abortGroup` on a failure). Resolves / rejects as `fn` does.
   *
   * Every compound operation (check-in replies) goes
   * through here, so groups never overlap. An unrelated undoable write that
   * lands while a group is open (a user edit in the milliseconds a drop
   * takes) is still merged into it — accepted: groups are short, and
   * nothing but these writes runs between their awaits in practice.
   *
   * `completes`: the group is a completion and what goes with it (a
   * checklist starting over): the entry keeps the tasks completed, and its
   * snackbar offers their status (`compoundOf`).
   */
  runGroup: <T>(description: string | (() => string), fn: (token: UndoGroupToken) => Promise<T>, completes?: boolean) => Promise<T>
  /**
   * Runs `fn` as part of `entry`, after every group run before it: what it
   * pushes joins `entry` as one step, named as `entry`, and the snackbar
   * goes on showing it (a status picked in a completion's snackbar).
   * Resolves `false`, `fn` not run, when `entry` is no longer the newest
   * step.
   */
  extendStep: (entry: UndoEntry, fn: () => Promise<void>) => Promise<boolean>
  /** Stops the snackbar's timer while `held` (a menu open in it); let go, it runs again from the start. */
  holdSnackbar: (held: boolean) => void
  /**
   * Shows `description` in the snackbar without an Undo button — the result
   * of an operation that can't be undone (e.g. one run without a backup).
   * Leaves the undo stack alone. `options`: an offer beside it and what
   * follows its end (`NoticeOptions`).
   */
  notify: (description: string, options?: NoticeOptions) => void
  dismissSnackbar: () => void
  clear: () => void
}

export const useUndoStore = create<UndoState>((set, get) => {
  /**
   * Hides the snackbar after `ms` — only the one shown with this timer: a
   * timer that is no longer the current one (replaced, or the store was put
   * back to its initial state) ends nothing.
   */
  const endSnackbarAfter = (ms: number): ReturnType<typeof setTimeout> => {
    const timerId = setTimeout(() => {
      if (get().snackbarTimerId !== timerId) return
      set({ snackbar: null, snackbarTimerId: null })
      endNotice()
    }, ms)
    return timerId
  }

  /** The undo, redo or abort running is done: `patch` applies, then the steps of edits made meanwhile are added. */
  const done = (patch: Partial<UndoState> = {}) => {
    set({ ...patch, isPerformingUndoRedo: false })
    const pushes = madeMeanwhile
    madeMeanwhile = []
    for (const push of pushes) push()
    const waiting = onDone
    onDone = []
    for (const go of waiting) go()
  }

  /** Resolves once no undo, redo or abort is running. */
  const undoDone = async () => {
    while (get().isPerformingUndoRedo) await new Promise<void>((resolve) => { onDone.push(resolve) })
  }

  /** `undo`, its turn come. */
  const undoNewest = async () => {
    if (get().groupToken != null) await groupsSettled(() => get().groupToken != null)
    if (get().isPerformingUndoRedo) await undoDone()
    const { undoStack } = get()
    const index = undoStack.length - 1
    const entry = undoStack[index]
    if (!entry) return
    set({
      undoStack: undoStack.slice(0, -1),
      isPerformingUndoRedo: true,
    })

    let failed: string | null = null
    try {
      await entry.undo()
    } catch (e) {
      if (e instanceof UndoGone) {
        // Gone for good: dropped, and the next undo reaches the step before it.
        done()
        get().notify(e.message)
        return
      }
      failed = failureMessage(e, `Couldn't undo: ${entry.description}`)
      if (!(e instanceof UndoRefused)) console.error(`Undo failed: ${entry.description}`, e)
    }
    if (failed != null) {
      // It didn't happen: back where it was, to try again.
      done({ undoStack: insertAt(get().undoStack, index, entry) })
      get().notify(failed)
    } else {
      done({ redoStack: [...get().redoStack, entry] })
    }
  }

  /** `redo`, its turn come. */
  const redoNewest = async () => {
    if (get().groupToken != null) await groupsSettled(() => get().groupToken != null)
    if (get().isPerformingUndoRedo) await undoDone()
    const { redoStack } = get()
    const index = redoStack.length - 1
    const entry = redoStack[index]
    if (!entry) return
    set({
      redoStack: redoStack.slice(0, -1),
      isPerformingUndoRedo: true,
    })

    let failed: string | null = null
    try {
      await entry.redo()
    } catch (e) {
      if (e instanceof UndoGone) {
        done()
        get().notify(e.message)
        return
      }
      failed = failureMessage(e, `Couldn't redo: ${entry.description}`)
      if (!(e instanceof UndoRefused)) console.error(`Redo failed: ${entry.description}`, e)
    }
    if (failed != null) {
      done({ redoStack: insertAt(get().redoStack, index, entry) })
      get().notify(failed)
    } else {
      done({ undoStack: [...get().undoStack, entry] })
    }
  }

  return {
    undoStack: [],
    redoStack: [],
    isPerformingUndoRedo: false,
    groupStartIndex: null,
    groupToken: null,
    snackbar: null,
    snackbarTimerId: null,

    push(entry: UndoEntry, showSnackbar = false) {
      const { undoStack, snackbarTimerId, groupStartIndex } = get()
      // Inside a group the stack is not trimmed (that would shift the group's
      // start; `endGroup` trims) and no snackbar shows (`endGroup` decides).
      const inGroup = groupStartIndex != null
      const into = entry.mergeKey === undefined ? null : get().mergeTarget(entry.mergeKey)
      // A merge: the newest step keeps its undo (back to before the run) and
      // its name, and takes this push's redo.
      const top = into ? { ...into, redo: entry.redo } : entry
      const base = into ? undoStack.slice(0, -1) : undoStack
      const trimmed = !inGroup && base.length >= MAX_STACK_SIZE
        ? base.slice(base.length - MAX_STACK_SIZE + 1)
        : base

      if (snackbarTimerId != null) clearTimeout(snackbarTimerId)
      // The snackbar shows this step, or nothing: an open notice has ended.
      endNotice()

      if (showSnackbar && !inGroup) {
        // A second line is more to read: it stays as long as a notice.
        const timerId = endSnackbarAfter(top.detail ? NOTICE_SNACKBAR_MS : UNDO_SNACKBAR_MS)
        set({
          undoStack: [...trimmed, top],
          redoStack: [],
          snackbar: snackbarOf(top),
          snackbarTimerId: timerId,
        })
      } else if (inGroup && extending) {
        set({ undoStack: [...trimmed, top], redoStack: [] })
      } else {
        set({
          undoStack: [...trimmed, top],
          redoStack: [],
          snackbar: null,
          snackbarTimerId: null,
        })
      }
      return top
    },

    mergeTarget(mergeKey: string) {
      const { undoStack, groupStartIndex } = get()
      const top = undoStack.at(-1)
      return groupStartIndex == null && top?.mergeKey === mergeKey ? top : null
    },

    dropNewest(entry: UndoEntry) {
      const { undoStack } = get()
      if (undoStack.at(-1) === entry) set({ undoStack: undoStack.slice(0, -1) })
    },

    undo: () => inTurn(undoNewest),

    redo: () => inTurn(redoNewest),

    async pressKey(action, held) {
      if (held && (pressed != null || get().isPerformingUndoRedo)) return
      await get()[action]()
    },

    afterUndo(push) {
      if (get().isPerformingUndoRedo) madeMeanwhile.push(push)
      else push()
    },

    beginGroup() {
      if (get().groupToken != null) console.warn('[undo] a group was opened while another was open')
      const token: UndoGroupToken = { __undoGroup: true }
      set({ groupStartIndex: get().undoStack.length, groupToken: token })
      return token
    },

    endGroup(token: UndoGroupToken, description: string, showSnackbar = false, completes = false) {
      const { undoStack, groupStartIndex, groupToken, snackbarTimerId } = get()
      if (groupStartIndex == null || groupToken !== token) {
        console.warn(`[undo] endGroup for a group that isn't open: ${description}`)
        return
      }

      const grouped = undoStack.slice(groupStartIndex)
      if (grouped.length === 0) {
        set({ groupStartIndex: null, groupToken: null })
        return
      }

      const compound = compoundOf(description, grouped, completes)

      const base = undoStack.slice(0, groupStartIndex)
      const trimmed = base.length >= MAX_STACK_SIZE
        ? base.slice(base.length - MAX_STACK_SIZE + 1)
        : base

      if (snackbarTimerId != null) clearTimeout(snackbarTimerId)
      endNotice()

      if (showSnackbar) {
        const timerId = endSnackbarAfter(UNDO_SNACKBAR_MS)
        set({
          undoStack: [...trimmed, compound],
          redoStack: [],
          groupStartIndex: null,
          groupToken: null,
          snackbar: snackbarOf(compound),
          snackbarTimerId: timerId,
        })
      } else {
        set({
          undoStack: [...trimmed, compound],
          redoStack: [],
          groupStartIndex: null,
          groupToken: null,
          snackbar: null,
          snackbarTimerId: null,
        })
      }
    },

    async abortGroup(token: UndoGroupToken, description: string) {
      const { undoStack, groupStartIndex, groupToken } = get()
      if (groupStartIndex == null || groupToken !== token) {
        console.warn(`[undo] abortGroup for a group that isn't open: ${description}`)
        return true
      }
      const grouped = undoStack.slice(groupStartIndex)
      // Like an undo: the stores' writes made while taking back push nothing.
      set({ undoStack: undoStack.slice(0, groupStartIndex), groupStartIndex: null, groupToken: null, isPerformingUndoRedo: true })
      try {
        for (let i = grouped.length - 1; i >= 0; i--) {
          const entry = grouped[i]
          if (!entry) continue
          try {
            await entry.undo()
          } catch (e) {
            // Its subject is gone: nothing of it is left to take back.
            if (e instanceof UndoGone) continue
            console.error(`Couldn't take back: ${entry.description}`, e)
            set({ undoStack: [...get().undoStack, compoundOf(description, grouped.slice(0, i + 1))], redoStack: [] })
            return false
          }
        }
        return true
      } finally {
        done()
      }
    },

    runGroup<T>(description: string | (() => string), fn: (token: UndoGroupToken) => Promise<T>, completes = false): Promise<T> {
      const run = groupQueue.then(async () => {
        // What an undo still running writes adds no step: a group's must.
        if (get().isPerformingUndoRedo) await undoDone()
        const token = get().beginGroup()
        try {
          return await fn(token)
        } finally {
          if (get().groupToken === token) {
            get().endGroup(token, typeof description === 'function' ? description() : description, true, completes)
          }
        }
      })
      // A group that failed doesn't stop the ones after it.
      groupQueue = run.catch(() => {})
      return run
    },

    extendStep(entry: UndoEntry, fn: () => Promise<void>): Promise<boolean> {
      const run = groupQueue.then(async () => {
        const { undoStack, groupToken, isPerformingUndoRedo } = get()
        if (undoStack.at(-1) !== entry || groupToken != null || isPerformingUndoRedo) return false
        const token: UndoGroupToken = { __undoGroup: true }
        // A group that starts at `entry`: what `fn` pushes joins it.
        set({ groupStartIndex: undoStack.length - 1, groupToken: token })
        extending = true
        try {
          await fn()
        } finally {
          extending = false
          if (get().groupToken === token) get().endGroup(token, entry.description, true, true)
        }
        return true
      })
      groupQueue = run.catch(() => {})
      return run
    },

    holdSnackbar(held: boolean) {
      const { snackbar, snackbarTimerId } = get()
      if (!snackbar) return
      if (held) {
        if (snackbarTimerId != null) clearTimeout(snackbarTimerId)
        set({ snackbarTimerId: null })
      } else if (snackbarTimerId == null) {
        set({ snackbarTimerId: endSnackbarAfter(snackbar.notice || snackbar.detail ? NOTICE_SNACKBAR_MS : UNDO_SNACKBAR_MS) })
      }
    },

    notify(description: string, options?: NoticeOptions) {
      const { snackbarTimerId } = get()
      if (snackbarTimerId != null) clearTimeout(snackbarTimerId)
      endNotice()
      const timerId = endSnackbarAfter(NOTICE_SNACKBAR_MS)
      const offer = options?.action
      let action: UndoSnackbarAction | undefined
      if (offer || options?.onEnd) {
        const end = { onEnd: options?.onEnd ?? (() => {}), taken: false }
        noticeEnd = end
        // Taken: its end runs nothing.
        if (offer) action = { label: offer.label, run: () => { end.taken = true; offer.run() } }
      }
      set({ snackbar: { description, notice: true, ...(action ? { action } : {}) }, snackbarTimerId: timerId })
    },

    dismissSnackbar() {
      const { snackbarTimerId } = get()
      if (snackbarTimerId != null) clearTimeout(snackbarTimerId)
      set({ snackbar: null, snackbarTimerId: null })
      endNotice()
    },

    clear() {
      const { snackbarTimerId } = get()
      if (snackbarTimerId != null) clearTimeout(snackbarTimerId)
      // A reset: what an open notice offered is dropped by the caller, its end runs nothing.
      noticeEnd = null
      madeMeanwhile = []
      set({ undoStack: [], redoStack: [], groupStartIndex: null, groupToken: null, snackbar: null, snackbarTimerId: null })
    },
  }
})
