// Setup for the `shared` vitest project (isolate: false — see vitest.config.ts).
// Files in a worker share one module cache, jsdom document and fake IndexedDB,
// so this puts back, at every file boundary, what a fresh worker used to give
// each file for free. (Stores and module state are reset before every test,
// in both projects, by setup.ts.)
import { afterAll, beforeAll, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { resetTouchedDbs } from './db-dirty'

// The worker's real timers, taken by its first file before any test fakes
// them. A spy restored after `vi.useRealTimers()` puts a fake back for good
// (Testing Library's `waitFor` then never polls again), so each boundary
// checks them, puts them back and fails the file that left one.
const TIMER_NAMES = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'Date'] as const
type TimerName = (typeof TIMER_NAMES)[number]
const timerSlot = globalThis as typeof globalThis & { __todo2RealTimers?: Record<TimerName, unknown> }
const realTimers = (timerSlot.__todo2RealTimers ??= Object.fromEntries(
  TIMER_NAMES.map((name) => [name, globalThis[name]]),
) as Record<TimerName, unknown>)

beforeAll(async () => {
  await resetTouchedDbs()
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})

afterAll(() => {
  // No `globals: true`, so Testing Library's own afterEach(cleanup) never registers.
  cleanup()
  document.body.innerHTML = ''
  // A range a file left selected would make a later file's `addRange` a no-op.
  window.getSelection()?.removeAllRanges()
  const html = document.documentElement
  for (const name of html.getAttributeNames()) html.removeAttribute(name)
  // Spies before timers: a spy on a faked timer restores the fake.
  vi.restoreAllMocks()
  vi.useRealTimers()
  // Clipboard stubs a file defined straight on `navigator` / `globalThis`
  // (jsdom has neither): a later file would find a working clipboard.
  Reflect.deleteProperty(navigator, 'clipboard')
  Reflect.deleteProperty(globalThis, 'ClipboardItem')
  // Likewise `HTMLInputElement.prototype.showPicker = vi.fn()` (jsdom has no
  // date picker): a later file would find one that silently succeeds.
  if (vi.isMockFunction(HTMLInputElement.prototype.showPicker)) {
    Reflect.deleteProperty(HTMLInputElement.prototype, 'showPicker')
  }
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  const leaked = TIMER_NAMES.filter((name) => globalThis[name] !== realTimers[name])
  for (const name of leaked) Reflect.set(globalThis, name, realTimers[name])
  if (leaked.length > 0) {
    throw new Error(`This file left fake ${leaked.join(', ')} on globalThis (restore spies before vi.useRealTimers()).`)
  }
})
