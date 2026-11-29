/**
 * How each module with state outside a Zustand store (timers, queues,
 * caches, in-flight loads, singletons) gets back to a fresh import's state.
 * A module registers its reset when it loads; the test setup calls
 * `resetModuleState` wherever test files share one module instance, so a
 * new singleton is covered by registering here, not by being listed in the
 * setup. The app itself never resets.
 */
const resets = new Set<() => void>()

/** Registers `reset` (run by `resetModuleState`, in registration order). */
export function registerModuleReset(reset: () => void): void {
  resets.add(reset)
}

/** Runs every registered reset. Tests only. */
export function resetModuleState(): void {
  for (const reset of resets) reset()
}

interface SettleEntry {
  settle: () => Promise<void>
  hasWork?: () => boolean
}

const settles = new Set<SettleEntry>()

/**
 * Registers `settle`, which resolves once the module's async work in flight
 * (a tracked write and what it does after its database write lands) has run
 * — awaited by the test setup after every test, so that work lands in the
 * test that started it, not in the next one after its reset.
 * Optional `hasWork` lets tests skip settling when no async work was started.
 */
export function registerModuleSettle(settle: () => Promise<void>, hasWork?: () => boolean): void {
  settles.add({ settle, hasWork })
}

/** Whether any module has pending or recently started async work to settle. Tests only. */
export function hasModuleWorkToSettle(): boolean {
  for (const entry of settles) {
    if (!entry.hasWork || entry.hasWork()) return true
  }
  return false
}

/** Resolves once every registered settle has. Tests only. */
export async function settleModuleWork(): Promise<void> {
  await Promise.all([...settles].map((entry) => entry.settle()))
}
