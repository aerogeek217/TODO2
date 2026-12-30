/**
 * Work to run when the page is hidden (`visibilitychange` to hidden) or
 * unloaded (`pagehide`): the notes' pending saves, so closing the tab right
 * after typing keeps what was typed. A callback must start its write
 * synchronously — nothing after the handler is guaranteed to run.
 *
 * What the saves read may itself have to be finished first (a field written
 * as it is left): `beforePageClose` runs ahead of them. Both go through one
 * listener, because on `pagehide` a browser calls the window's listeners in
 * the order they were added, a capturing one no sooner.
 */

const callbacks = new Set<() => void>()
const closing = new Set<() => void>()
let installed = false

function runAll(runs: ReadonlySet<() => void>): void {
  for (const run of [...runs]) {
    try {
      run()
    } catch (e) {
      console.error('Failed to save before the page was hidden:', e)
    }
  }
}

function install(): void {
  if (installed || typeof document === 'undefined') return
  installed = true
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') runAll(callbacks)
  })
  window.addEventListener('pagehide', () => {
    runAll(closing)
    runAll(callbacks)
  })
}

/** Runs `run` whenever the page is hidden or unloaded, until the returned function is called. */
export function onPageHide(run: () => void): () => void {
  install()
  callbacks.add(run)
  return () => { callbacks.delete(run) }
}

/** Runs `run` as the page is unloaded (not when it is only hidden), before every `onPageHide`, until the returned function is called. */
export function beforePageClose(run: () => void): () => void {
  install()
  closing.add(run)
  return () => { closing.delete(run) }
}
