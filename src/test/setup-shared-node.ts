// Setup for the `shared-node` vitest project (isolate: false, environment: 'node').
import { afterAll, beforeAll, vi } from 'vitest'
import { resetTouchedDbs } from './db-dirty'

beforeAll(async () => {
  await resetTouchedDbs()
})

afterAll(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})
