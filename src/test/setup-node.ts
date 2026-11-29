import 'fake-indexeddb/auto'
import { afterEach, beforeEach, vi } from 'vitest'
import type * as Zustand from 'zustand'
import { installDbDirtyTracker } from './db-dirty'
import { resetStores } from './store-tracking'
import { hasModuleWorkToSettle, resetModuleState, settleModuleWork } from '../utils/module-reset'

installDbDirtyTracker()

vi.mock('zustand', async (importOriginal) =>
  (await import('./store-tracking')).trackStores(await importOriginal<typeof Zustand>()))

beforeEach(() => {
  resetStores()
  resetModuleState()
})

const realSetTimeout = globalThis.setTimeout
const realClearTimeout = globalThis.clearTimeout
const realSetImmediate = globalThis.setImmediate
const SETTLE_MAX_MS = 2_000

afterEach(async () => {
  if (!hasModuleWorkToSettle()) return
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    settleModuleWork(),
    new Promise<void>((resolve) => { timer = realSetTimeout(resolve, SETTLE_MAX_MS) }),
  ])
  realClearTimeout(timer)
  await new Promise<void>((resolve) => { realSetImmediate(resolve) })
})
