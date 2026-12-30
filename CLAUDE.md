# TODO2

A todo web app with two spaces and local-first storage: **Tasks**, a workspace of widgets (lists, calendars, notes) in saved layouts, and **Maps**, a canvas of boxes, notes and lines (with the same content as an outline) for laying out a problem, where an item can be a task.

## Architecture
@docs/ARCHITECTURE.md

- That file is the map. **Before changing a feature, read its file under `docs/architecture/features/`** (the map's Features table lists them). For a module, read its row in the layer tables under `docs/architecture/`.
- The docs have word budgets, held by `src/test/architecture/doc-budgets.test.ts`. How a feature behaves goes in its feature file; a new module gets one row in its layer table; the map changes only when a folder, a layer or a feature file does. Describe the app as it is: no plan names, dates or notes about what was removed.

## Build & Test Commands
- Node: ≥ 22.13 (`engines` in package.json — the floor jsdom and Vite set on Node 22). The gate (`.github/workflows/deploy.yml`) runs on every push to `main`, `feature/canvas-replacement` or `feature/maps`, on Node 22 / ubuntu-latest (UTC), as two jobs side by side, so one push reports every failure. `unit`: `npm ci` → `npm run test:shuffle` (the full Vitest suite in shuffled order once). `build`: `npm ci` → `npx tsc --noEmit -p tsconfig.e2e.json` (type-checks the specs) → `npm run build` → cached Playwright Chromium + deps → `PW_PREVIEW=1 PW_TIMEOUT=60000 npm run test:e2e:ci` (Tier 1 `@smoke` gate against `vite preview` on desktop + mobile viewports; a test that passes only on retry fails it, and a failed gate uploads its traces as the `playwright-traces` artifact). Only a push to `main` deploys to GitHub Pages, and only when both jobs pass.
- Install: `npm install`
- Dev: `npm run dev` → http://localhost:5180
- Build (both): `npm run build` → runs `npm run lint` first (hard gate — any lint error or warning fails the build, incl. the GitHub Pages deploy), then `dist/index.html` (online, CDN fonts) + `dist/todo2.html` (offline, single file). Verify with this, not `tsc --noEmit`.
- Build online only: `npm run build:online` (also lint-gated)
- Build offline only: `npm run build:offline` (also lint-gated)
- Test: `npm test` (vitest + JSDOM). Two projects: `isolated` (files calling `vi.mock`/`vi.doMock` plus `database-too-old.test.tsx`, detected automatically — fresh worker per file) and `shared` (all remaining test files, `isolate: false`; `src/test/setup-shared.ts` resets db via lazy `src/test/db-dirty.ts` tracking, DOM, storage, timers, stubs, and spies at each file boundary). In both, `src/test/setup.ts` resets every store and all registered module state before each test — a module with state outside its store calls `registerModuleReset` (`utils/module-reset`) — and after each test returns at once when `hasModuleWorkToSettle()` reports no tracked write (no macrotask yield either), else awaits the writes and one macrotask. Locally Vitest runs at most 4 workers; Testing Library's async timeout is 5 s.
- Test in random order: `npm run test:shuffle` (`--sequence.shuffle`; prints its seed — reproduce a failure with `npx vitest run --sequence.shuffle --sequence.seed=<seed>`). Catches a test that depends on another's leftovers; runs in the gate on every push and should be run before committing test-infra or store/module-state changes
- Test affected only: `npx vitest related <changed src files> --run` — use while iterating; run the full `npm test` once before committing
- Test watch: `npm run test:watch`
- E2E: `npm run test:e2e` (Playwright, `fullyParallel`; starts its own dev server on port 5173 — separate from the 5180 dev server, or `4173` via `vite preview` when `PW_PREVIEW=1`; `PW_PORT=<port>` picks another, so two checkouts can run their suites at once; `PW_TIMEOUT=<ms>` raises the 30 s per-test limit). Tier 1 CI gate: `npm run test:e2e:ci` (`--grep @smoke`, covering desktop + mobile `chromium-mobile` journeys). A full local run: `npm run test:e2e:local` (`--workers=4 --timeout=300000`). A reused dev server must be freshly started: after a source edit under a running server the specs fail at once with "restart it". Single spec: `npx playwright test e2e/<name>.spec.ts`. Opt-in screenshot/perf harnesses live in `scripts/e2e-tools/`.
- Lint: `npm run lint` (`eslint . --max-warnings 0`). No per-file ignores — don't add any to dodge fixes.
- Dev seed: `npm run seed:dev` → `dev-data/seed-v94.json` (gitignored; realistic export in the current schema for manual testing via Settings → Import / Export → Import JSON — replaces that browser's data; dates relative to today, re-run when stale). Needs Node ≥ 22.6.

## Tech Stack
- React 19 + TypeScript + Vite
- Zustand (state management)
- Dexie.js (IndexedDB, local-first persistence)
- dnd-kit (drag-and-drop)
- React Router v7 (data router: `createHashRouter` + `RouterProvider`)

## Working Principles
- **Verify before acting.** Never assume how code works — read the actual implementation before making changes. Trace the real call chain, check actual types, confirm actual behavior. If you're not sure, read the code; don't guess.
- If a fix touches logic you haven't read, read it first. Wrong assumptions produce slop.
- **No shortcuts dressed as architecture.** When a task feels hard, don't rationalize skipping it as "too brittle" or "architecturally complex" unless you have actually tried it and hit a concrete wall. Spike for ~15 minutes before deferring. If you're skipping for time, say so explicitly ("~N more minutes for the full version") — don't rebrand it as an architectural constraint. Plan-doc hedges ("this is brittle") are prompts to try, not licenses to skip.

## Code Conventions
- Components in `src/components/`, route pages in `src/views/`
- Data layer: repository pattern in `src/data/`, Zustand stores in `src/stores/` — except `services/backup-folder-store`, the React adapter over the `backupFolderService` singleton (the service imports `useBackupStatusStore`, so an adapter in `stores/` would make a folder cycle)
- Layers, lowest first: `models` / `utils` → `data` → `stores` → `services` → `hooks` → `components` → `views`. A module imports only from its own layer or lower — services orchestrate stores, never the reverse. `src/test/architecture/folder-cycles.test.ts` fails on any folder cycle
- Models as TypeScript interfaces in `src/models/`
- CSS custom properties for design tokens in `src/styles/tokens.css`
- No class components — functional components with hooks only
- **Maps keeps to itself.** Maps code lives in a `maps/` folder in each layer plus `views/MapsPage`. Every import between Maps and the rest of the app is listed with its reason in `src/test/architecture/maps-boundary.test.ts`, which fails on any other crossing: prefer none, import a shared piece as it is, and never change task internals to make Maps work
- **Reuse before building.** A new surface uses the app's existing controls and tokens (`components/shared`: the color and icon pickers, menus, popovers, the segmented switch, the entity rows) instead of look-alikes, and follows what comparable apps do. A task shown anywhere is drawn as a task row is: the checkbox first, the row's done look, details hidden or not. Primary actions are reachable without a right-click
- **American English** in everything a user reads or a screen reader says (`color`, `gray`)
- **TypeScript strictness**: `noUncheckedIndexedAccess` is on for production code. Prefer `array.at(idx)` or explicit `?? fallback` over `!`. Index access on tuples / known-shape Records is type-safe; runtime arrays return `T | undefined`.
- **ESLint**: typed parsing on (`parserOptions.project: ['./tsconfig.app.json', './tsconfig.node.json', './tsconfig.test.json', './tsconfig.e2e.json']` — `tsconfig.test.json` covers `src/test/**` and is referenced by `tsc -b`, so the build type-checks the tests; `tsconfig.e2e.json` covers `e2e/**` + `playwright.config.ts` and is lint-only, not referenced by `tsc -b`); `@typescript-eslint/no-explicit-any: 'error'` outside `src/test/**`. Hand-edit casts route through typed helpers (e.g. `utils/file-picker.ts`).

## Constraints
- Local-first, offline — all data in IndexedDB, no backend
- The offline file makes no network request: the build's egress check and `e2e/built-csp.spec.ts` enforce it (and ESLint bans the network APIs and navigating away in `src/`)
- Minimal dependencies — prefer built-in browser APIs
- Dark theme as primary (design tokens in tokens.css)
- The repository is public. Sample content in seeds, fixtures, tests, specs, docs and commit messages is invented and neutral: never copy a real-world scenario or a design example into a tracked file

## Tools — Chrome DevTools MCP
- A Chrome DevTools MCP server is wired up — tools appear as `mcp__chrome-devtools__*` (deferred; load schemas via `ToolSearch select:<name>` before first call). It drives a real Chromium instance: page nav, click/fill/drag, `take_snapshot`, `take_screenshot`, `evaluate_script`, `list_console_messages`, `list_network_requests`, performance + lighthouse + memory.
- **Reach for it when JSDOM is not authoritative**: focus handoffs, drag-and-drop hit-testing (workspace tab drags, list widget rows, calendar day drops), popover anchor placement and viewport flips, ResizeObserver-driven layout, async-store-driven re-render timing, and any visual check vs. a design handoff.
- **Workflow**: prototype the interaction in MCP against `npm run dev` (port 5180) to see what actually happens, then codify the regression in vitest (logic) or Playwright (real-browser flows — specs in `e2e/`, fixtures in `e2e/fixtures/` — seeding + trusted-mouse `drag` in `workspace.ts`, stored rows in `db.ts`, geometry in `geometry.ts`). MCP is a diagnosis + spike tool, not the regression layer.
- **Don't use it for**: pure logic / model / store / Dexie work — read the source. Don't substitute MCP for unit tests.

## Git Workflow
- Default branch: `main` — the stable, deployed version (pushes to `main` deploy to GitHub Pages). No PR flow.
- **Active effort: `feature/canvas-replacement`** (canvas replacement + enhancements + bug fixes). All work for it commits here, not to `main`. Baseline tag: `pre-canvas-replacement-2026-10-10`.
- Maps is on `feature/maps` (cut from `feature/canvas-replacement`) until the owner merges it. That branch's schema is ahead: serve it only with the `dev-maps` preview (port 5189), never on 5180
- Only urgent hotfixes go to `main`; merge `main` into the feature branch afterwards. The effort lands on `main` via `git merge --no-ff` when done.
- Push the feature branch regularly — `origin` is the only off-machine backup, and every push runs the gate there.
- **Green on the branch first.** Merge into `main` only a commit whose gate run on the feature branch passed; a red run there costs nothing, a red run on `main` is a failed deployment.
- **Harness and gate changes go alone.** A change to the test harness (`vitest.config.ts`, `src/test/setup*.ts`), to `playwright.config.ts` or to the workflow is pushed on its own, apart from feature work, and a new gate step runs green on the feature branch before it reaches `main`.
- Commit messages: imperative mood, under 72 chars
- One logical change per commit
- **Changelog:** every deployment (a push to `main`) updates `CHANGELOG.md`. Work merged into the feature branch is listed under `Unreleased` as it lands; the deploy renames that section to its date (and names the data version when the schema changes) and starts a new empty `Unreleased`. Categories are Keep a Changelog's — Added, Changed, Deprecated, Removed, Fixed, Security — written for a user of the app, not as commit subjects.

## Planning
- Work is tracked in **Project Hub** (project TODO2, items `TO-n`), a small project there: one coordinator writes in it. See [AGENTS.md](AGENTS.md). Hub holds the plan, what is in work, open questions and decisions; keep no second to-do list in this folder
- Look in Hub before starting work, and write there what was done and what is left when it stops. A plan for a larger piece goes in its ticket
- An item's branch is named from its key (`to-12-short-slug`) and cut from the branch its code belongs on
- Run `/closeout` at end of session to verify and update docs
- `docs/plans/`, `docs/reviews/`, and `.claude/` are local-only by design (gitignored) — git holds only the application. Never `git add -f` them. What is in the first two is history, not the plan.
