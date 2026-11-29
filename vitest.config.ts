import { readFileSync, readdirSync } from 'node:fs'
import { configDefaults, defineConfig } from 'vitest/config'

const ALL_TESTS = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.test\.tsx?$/.test(f))
  .map((f) => `src/${f.replaceAll('\\', '/')}`)

// Test files that replace modules with vi.mock / vi.doMock. A mocked module is
// cached by the worker, so sharing it would leak the fake (e.g. a pinned
// CURRENT_DB_VERSION) into later files — these keep a fresh worker per file.
const MOCKING = ALL_TESTS.filter((f) => /\bvi\.(mock|doMock)\(/.test(readFileSync(f, 'utf8')))
// Files whose database open is refused below the floor: the floor's upgrade
// throws, which leaves Dexie's in-memory schema of the shared `db` at the
// floor's tables, so every database it created later in the worker would
// lack the tables added since (v72's `statusUpdates`).
const REFUSED_OPEN = ['src/test/data/database-too-old.test.tsx']
const ISOLATED = new Set([...MOCKING, ...REFUSED_OPEN])

// `.test.ts` files outside React/UI folders whose source or tests touch DOM globals
// (`window`, `document`, `localStorage`, `navigator`, `HTMLElement`, theme matchMedia).
const DOM_NEEDS = new Set([
  'src/test/build/offline-file.test.ts',
  'src/test/data/backup-scheduler.test.ts',
  'src/test/infra/isolated-setup.test.ts',
  'src/test/infra/shared-setup.test.ts',
  'src/test/services/app-startup.test.ts',
  'src/test/services/backup-folder.test.ts',
  'src/test/services/checkin-email/build.test.ts',
  'src/test/services/checkin-email/person-checkin.test.ts',
  'src/test/services/checkin-reply/apply.test.ts',
  'src/test/services/checkin-reply/diff.test.ts',
  'src/test/services/checkin-reply/fixtures.test.ts',
  'src/test/services/checkin-reply/parse.test.ts',
  'src/test/services/command-registry-steps.test.ts',
  'src/test/services/command-registry.test.ts',
  'src/test/services/copy-selected-tasks.test.ts',
  'src/test/services/create-task.test.ts',
  'src/test/services/module-state-resets.test.ts',
  'src/test/services/notes-export.test.ts',
  'src/test/services/refresh-all.test.ts',
  'src/test/services/replace-data.test.ts',
  'src/test/services/review-jump.test.ts',
  'src/test/services/rich-clipboard.test.ts',
  'src/test/services/save-file.test.ts',
  'src/test/services/task-copy.test.ts',
  'src/test/stores/list-draft-store.test.ts',
  'src/test/stores/note-save-vs-replace.test.ts',
  'src/test/stores/note-store.test.ts',
  'src/test/stores/screen-filter.test.ts',
  'src/test/stores/settings-store.test.ts',
  'src/test/stores/settings-table.test.ts',
  'src/test/stores/store-load-race.test.ts',
  'src/test/stores/trend-events-store.test.ts',
  'src/test/stores/workspace-store.test.ts',
  'src/test/utils/backup-freshness.test.ts',
  'src/test/utils/dom-contract.test.ts',
  'src/test/utils/hot-attr.test.ts',
  'src/test/utils/motion.test.ts',
  'src/test/utils/platform.test.ts',
  'src/test/utils/scroll-edges.test.ts',
  'src/test/utils/shortcut-bindings.test.ts',
  'src/test/utils/shortcut-chord.test.ts',
  'src/test/utils/task-dnd/collision.test.ts',
])

const NODE_ELIGIBLE_PREFIX = /^src\/test\/(architecture|build|data|infra|models|services|stores|styles|utils)\//

function isNodeSafe(file: string): boolean {
  return file.endsWith('.test.ts') && NODE_ELIGIBLE_PREFIX.test(file) && !DOM_NEEDS.has(file)
}

const ISOLATED_NODE = ALL_TESTS.filter((f) => ISOLATED.has(f) && isNodeSafe(f))
const ISOLATED_DOM = ALL_TESTS.filter((f) => ISOLATED.has(f) && !isNodeSafe(f))
const SHARED_NODE = ALL_TESTS.filter((f) => !ISOLATED.has(f) && isNodeSafe(f))
const SHARED_DOM = ALL_TESTS.filter((f) => !ISOLATED.has(f) && !isNodeSafe(f))

// `.claude/` is gitignored tooling (agent worktrees hold whole checkouts): never test files here.
export default defineConfig({
  test: {
    // Well above any test's own time (the slowest take ~1 s alone): a
    // loaded machine (the full suite beside a browser run) can make a heavy
    // test take several times as long, and a hang still fails.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // What `vi.useFakeTimers()` fakes when a test names nothing: vitest's own
    // default (every timer but nextTick / queueMicrotask) less setImmediate,
    // which fake-indexeddb runs every database step on. Faked, a database
    // open started under fake timers was dropped by useRealTimers and every
    // later database op in the file hung (cr31 tests 2.4). A test naming
    // its own `toFake` replaces this list.
    fakeTimers: {
      toFake: [
        'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date',
        'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback',
        'performance', 'hrtime', 'Intl', 'Temporal',
      ],
    },
    exclude: [...configDefaults.exclude, 'e2e/**', '.claude/**'],
    coverage: {
      provider: 'v8',
      exclude: ['src/test/**'],
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'isolated-node',
          environment: 'node',
          setupFiles: ['./src/test/setup-node.ts'],
          include: ISOLATED_NODE,
          isolate: true,
        },
      },
      {
        extends: true,
        test: {
          name: 'isolated-dom',
          environment: 'jsdom',
          setupFiles: ['./src/test/setup.ts'],
          include: ISOLATED_DOM,
          isolate: true,
        },
      },
      {
        extends: true,
        test: {
          name: 'shared-node',
          environment: 'node',
          setupFiles: ['./src/test/setup-node.ts', './src/test/setup-shared-node.ts'],
          include: SHARED_NODE,
          isolate: false,
        },
      },
      {
        extends: true,
        test: {
          name: 'shared-dom',
          environment: 'jsdom',
          setupFiles: ['./src/test/setup.ts', './src/test/setup-shared.ts'],
          include: SHARED_DOM,
          isolate: false,
        },
      },
    ],
  },
})
