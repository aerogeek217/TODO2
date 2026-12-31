import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Maps can be changed or removed without editing the task side. Maps files
 * are the `maps` folder in each layer plus `views/MapsPage`; every relative
 * import (`IMPORT`: static, type-only, `export … from`, dynamic, CSS
 * `@import`, `composes … from` and `url(…)`, an asset's `?inline`) between
 * them and the rest of `src/` is checked:
 *
 * - **Inbound.** A file outside Maps that imports a Maps file is a seam,
 *   named in `INBOUND_SEAMS` with why.
 * - **Outbound.** A Maps file imports freely from `models/`, `utils/`,
 *   `styles/`, `components/shared/` and `routes`. Anything else it imports
 *   (a store, a service, the database, a hook, another component area) is
 *   named in `OUTBOUND_ALLOWED` with why.
 * - An entry with no import behind it fails, so the lists shrink when a
 *   crossing goes.
 * - A `maps` folder, or a `views/Maps…` page, that is not listed below
 *   fails: Maps code there would be taken for the rest of the app.
 *
 * Entries are modules: their path under `src/` without the extension.
 */

/** Modules outside Maps that import Maps: module → why. */
const INBOUND_SEAMS: Readonly<Record<string, string>> = {
  App: 'the lazy `/maps` route renders `views/MapsPage`; it starts the Maps reload after a data replace (`services/maps/maps-reload`); it mounts Show on map’s task menu entries (`components/maps/MapsTaskMenu`); the palette on `/maps` lists Maps’ commands and searches the maps’ items and the tasks with that hook’s search and field words (`hooks/maps/use-maps-commands`)',
  'components/layout/TopBar': 'on `/maps` the top bar is Maps’ own (`components/maps/MapsTopBar`)',
  'data/database': 'declares the `maps` and `mapKinds` tables, typed by the Maps models',
  'data/tables': 'the table registry names the two Maps tables and their row types, so export, restore, backups and the audit carry them',
  'data/import-validation': 'the import rules of the two Maps tables live with Maps (`data/maps/map-rules`)',
  'components/settings/sections/settings-sections': 'the Settings section list’s Maps section: the kinds editor and its icon (`components/maps/MapKindsSettings`)',
}

/** Modules outside the free zones that Maps imports: module → why. */
const OUTBOUND_ALLOWED: Readonly<Record<string, string>> = {
  'components/ambience/AmbienceSky': 'the Maps top row has the Tasks top bar’s sky',
  'data/database': 'the Maps repository reads and writes its own two tables (`db.maps`, `db.mapKinds`) only',
  'stores/undoable': 'a map edit is one undo step, as a layout edit is',
  'stores/undo-store': 'an undo refused (another map open) or gone (its map removed), the notice of a failed write, and Ctrl+Z / Ctrl+Y on the Maps page; whether the undo bar shows (`snackbar`), so the tool palette lifts clear of it, and `dismissSnackbar` so a notice does not stay over the Settings modal; the app’s notice (`notify`) for what Maps did or refused without a step: cells, a column’s settings, a map’s text or a picture copied, a picture saved or its copy refused (with Save as picture offered), a paste or a fill that does not fit, copied column settings refused, a chart, board or timeline that has nothing to read, a line that cannot end where it was pointed; Make a task is one undo group, taken back when the item is gone (`runGroup`, `abortGroup`); a push or a blank new node’s withdrawal finds the newest step’s entry (`mergeTarget`, `dropNewest`)',
  'stores/settings-store': 'Undo and Redo on the Maps page answer to their live keys, the user’s own bindings included (`shortcutOverrides`); Make a task gives the task Settings’ default status (`defaultStatusId`); a date mark, a grid’s Start / End and Dates… write dates in the user’s row-date words (`rowDates`); a timeline’s weeks start on `weekStartsOn`; a task item’s date mark is colored by its due date as a task row’s is, inside the “due soon” range (`urgentDueWithinDays`); Make tasks… shows a draft’s default follow-up and priority as a task row would (`autoNextFollowup`, `urgentDueWithinDays`)',
  'stores/replace-hold': 'map writes put whole rows: held during a data replace and settled before it, as layout writes are',
  'stores/note-store': '`replaceHolds`: its hold spans a whole data replace, so a replace that failed before writing ends there and the task sync comes back on',
  'services/replace-data': 'the Maps store reads again after a data replace (`onDataReplaced`)',
  'stores/todo-store': 'task items draw their task’s title and done state from `todos` (`loaded` guards the sync); `ensureAllLoaded` on the Maps page; `toggleComplete` for the square; `update(id, { title })` when a task item’s words are typed in place (the map never writes the title itself: the sync copies it back); Add tasks lists the tasks its filter matches, and Copy as text writes a task item’s live title and state; the palette’s search finds a task item by its live title and lists the tasks on no map; Paste makes a cut task item a task again while its task is there',
  'stores/ui-store': '`openEditPopup` when a task item’s words are clicked or the palette’s search picks a task;`openSettings` on Settings › Maps for the palette’s Map Types… and the Edit types… row at the foot of every Type list; `askChoice` when Make tasks… is closed over changes',
  'stores/person-store': 'Make a task: Quick Add’s people, read for its draft (`draftFromResolved`); Make tasks… shows and edits its drafts’ people (`getOrCreate` in the editor)',
  'stores/status-store': 'the statuses, read only: an item’s status is one of the app’s own (its mark, its Status list, a board’s lanes); Make a task reads them for its draft',
  'stores/tag-store': 'Make a task: the tags, read for its draft; Make tasks… likewise (`add` in the editor)',
  'stores/status-update-store': '`ensureLoaded` on the Maps page: the task details popup it hosts reads the status updates (the workspace page loads them for its own host)',
  'stores/subtask-store': '`ensureLoaded` on the Maps page: the task details popup it hosts reads the checklists (as above)',
  'hooks/use-entity-assignments-for-todos': '`useEntityAssignmentsForLoadedTodos` on the Maps page: the people and tag joins its task details popup and the Add tasks filter read (as the workspace page loads them)',
  'services/create-task': 'Make a task stores the item’s draft with `createTaskFromDraft`, which returns the id (as Notes does)',
  'services/task-draft': 'Make a task: `draftFromResolved` turns Quick Add’s text into the draft, so the item’s notes can go in with it (`createQuickAddTask` takes no notes); Make tasks… reads each item’s words into its draft (`draftFromText`), shows it as the row it would make (`draftToTodo`) and takes it back from the editor (`draftFromEditor`)',
  'services/task-dialog': 'Add tasks lists what its filter matches with `resolveTaskDialog` (a `predicate` source) over `currentTaskDialogEnv`',
  'hooks/use-expression-field': 'Add tasks’ filter field: the top bar’s expression field (text, tints, the `@ # ! /` popup)',
  'hooks/use-nlp-popup-anchor': 'Add tasks’ filter field places its `@ # ! /` popup as the top bar’s field does',
  'components/task/QuickAddBar': 'Make a task opens Quick Add on the item’s words',
  'services/note-tasks': 'Make tasks… on several items creates their tasks together (`createTasksFromDrafts`), as a note’s lines are',
  'components/task/TaskEditPopup': 'Make tasks…: a draft’s details are edited in the app’s own task editor, in its draft mode (`onSaveDraft`), as a note’s draft is',
  'components/task/TaskRowGrid': 'Make tasks… lists its drafts on a task list’s columns, imported as it is',
  'components/task/task-row-grid-context': 'as above: a row lays itself out on those columns (`useTaskRowTracks`, `useTaskRowColumn`)',
  'components/task/TaskRow': 'as above: the row’s styles (`TaskRow.module.css` only)',
  'components/task/notes/NotesConvert': 'Make tasks… looks as the notes’ convert preview does: its styles (`NotesConvert.module.css` only; the preview itself speaks of lines and the note)',
  'hooks/use-inline-edit': 'Make tasks…: a draft’s title is renamed in place as a task row’s is',
  'components/task/row-cells': 'a task item’s square is the app’s own (`RowCheckbox`); the drafts of Make tasks… show their details in a task row’s cells',
  'components/task/notes/NotesEditor': 'an item’s details are Markdown shown and edited as a task’s notes are: the app’s notes editor, imported as it is (no `@ # ! /` popup, no Convert)',
  'components/task/notes/NotesToolbar': 'as above: its toolbar (bullets, boxes, indent, Copy as rich text)',
  'services/notes-export': 'an item’s details are copied as rich text as a task’s notes are (`copyNotesRich`)',
  'components/task/TaskNotePopover': 'a task item’s notes are its task’s: its notes glyph and Notes… open the app’s own notes popover (the Status line, the Markdown notes), imported as it is',
  'components/task/TaskEditPopupHost': 'the Maps page hosts its own task details popup (the workspace page’s stays where it is)',
  'components/task/task-menu-extras': 'Show on map reaches a task’s menu through `TaskMenuExtrasContext`',
  constants: 'the kinds editor starts a new kind in the status and tag editors’ default color (`DEFAULT_ENTITY_COLOR`) and starts a row’s drag, as the map tabs and a table column’s options do, at the app’s distance (`DRAG_ACTIVATION_DISTANCE_PX`); Save picture lets go of its download’s URL when the app’s downloads do (`OBJECT_URL_REVOKE_MS`); a person or tag still to create is drawn in the app’s neutral color (`NEUTRAL_PERSON_COLOR`)',
  'fonts/PlusJakartaSans-latin.woff2?inline': 'Save picture draws the map as an SVG image, which loads nothing: the app’s font file comes into its chunk as a `data:` URL (the font file only, read by Vite, no module)',
  'fonts/PlusJakartaSans-latin-ext.woff2?inline': 'as above, the font’s latin-ext file',
  'services/command-registry': 'the `Command` type only: the Maps palette’s commands and search results are the palette’s own shape, under its `maps` and `search-results` categories (the registry’s commands and search are not used)',
  'hooks/use-sortable-row': 'the kinds editor and a table column’s options reorder their rows as the status editor does (`useSortableRow`, `useSortableReorderHandler`)',
  'hooks/use-recent-emoji': 'a type’s icon is picked with the app’s one icon picker, as a status’s is: its Emoji tab’s Recent lists the emoji the app’s data already uses (after the types’ own)',
  'components/task/TypedDateField': 'Dates… on an item or a part, and Make a task’s dates bar (Planned and Due carried from the item): each date is the task details’ own date field (typed `1/18`, `fri`, `2w`, or picked from the calendar), imported as it is',
  'components/task/use-typed-date': 'as above, in both: the date field’s entry (what typing means, written when the field is left, Esc putting it back); Make a task also reads whether a field holds text that is no date, and holds the task back',
  'hooks/use-followup-input': 'as above, in both: the date field’s placeholder (`NEXT_FOLLOWUP_PLACEHOLDER`), the words the task details’ Due field shows',
  'components/task/plan-menu':'`planForDayEntries`: the menu’s own Plan for day ›, given back beside Show on map (a surface’s entries take its place in `TaskMenu`)',
}

const MAPS_FOLDERS = ['models', 'utils', 'data', 'stores', 'services', 'hooks', 'components'].map((layer) => `${layer}/maps/`)
const MAPS_FILES = ['views/MapsPage']
/** What a Maps file imports without an entry. */
const FREE_FOLDERS = ['models/', 'utils/', 'styles/', 'components/shared/']
const FREE_MODULES = ['routes']

const SRC = path.resolve(__dirname, '../..')

/** The files scanned: TypeScript, JavaScript and CSS. */
const SOURCE_FILE = /\.(m?[jt]sx?|css)$/

/** A file's module: its path under `src/`, `/`-separated, without the extension (a CSS module's `.module.css` too). */
function moduleOf(file: string): string {
  return path.relative(SRC, file).split(path.sep).join('/').replace(/(\.module)?\.(m?[jt]sx?|css)$/, '')
}

function isMaps(mod: string): boolean {
  return MAPS_FOLDERS.some((folder) => mod.startsWith(folder)) || MAPS_FILES.includes(mod)
}

function isFree(mod: string): boolean {
  return FREE_FOLDERS.some((folder) => mod.startsWith(folder)) || FREE_MODULES.includes(mod)
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (p !== path.join(SRC, 'test')) sourceFiles(p, out)
    } else if (SOURCE_FILE.test(entry.name)) {
      out.push(p)
    }
  }
  return out
}

/** Every folder under `src/` (`src/test` left out), as a module path ending in `/`. */
function sourceFolders(dir: string = SRC, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (!entry.isDirectory() || p === path.join(SRC, 'test')) continue
    out.push(`${path.relative(SRC, p).split(path.sep).join('/')}/`)
    sourceFolders(p, out)
  }
  return out
}

/** The file an import names: as written, or with an extension, or a folder's index. */
function resolveImport(from: string, spec: string): string {
  const base = path.resolve(path.dirname(from), spec)
  const tries = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]
  return tries.find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) ?? base
}

/**
 * A relative import: `import … from` and `export … from` (type-only too), a
 * side-effect `import '…'` and CSS `@import '…'`, a dynamic `import('…')`
 * (a template literal without `${…}` too), CSS `composes: … from '…'` and a
 * CSS `url(…)`. An asset's query (`?inline`) stays on the module.
 */
const IMPORT = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)['"`](\.{1,2}\/[^'"`]+)['"`]|\burl\(\s*['"]?(\.{1,2}\/[^'")\s]+)/g

interface Crossing {
  from: string
  to: string
  at: string
}

function crossings(): { inbound: Crossing[]; outbound: Crossing[]; mapsModules: Set<string> } {
  const inbound: Crossing[] = []
  const outbound: Crossing[] = []
  const mapsModules = new Set<string>()
  for (const file of sourceFiles(SRC)) {
    const from = moduleOf(file)
    const fromMaps = isMaps(from)
    if (fromMaps) mapsModules.add(from)
    const text = fs.readFileSync(file, 'utf8')
    for (const m of text.matchAll(IMPORT)) {
      const spec = m[1] ?? m[2]
      if (!spec) continue
      const to = moduleOf(resolveImport(file, spec))
      const toMaps = isMaps(to)
      const at = `${path.relative(SRC, file).split(path.sep).join('/')} → ${spec}`
      if (!fromMaps && toMaps) inbound.push({ from, to, at })
      if (fromMaps && !toMaps && !isFree(to)) outbound.push({ from, to, at })
    }
  }
  return { inbound, outbound, mapsModules }
}

describe('the Maps boundary', () => {
  const { inbound, outbound, mapsModules } = crossings()

  it('nothing outside Maps imports Maps but the listed seams', () => {
    expect(inbound.filter((c) => !(c.from in INBOUND_SEAMS)).map((c) => c.at)).toEqual([])
  })

  it('Maps imports nothing outside the free zones but the listed modules', () => {
    expect(outbound.filter((c) => !(c.to in OUTBOUND_ALLOWED)).map((c) => c.at)).toEqual([])
  })

  it('every seam still imports Maps (remove the entry once it does not)', () => {
    expect(Object.keys(INBOUND_SEAMS).filter((mod) => !inbound.some((c) => c.from === mod))).toEqual([])
  })

  it('every allowed module is still imported by Maps (remove the entry once it is not)', () => {
    expect(Object.keys(OUTBOUND_ALLOWED).filter((mod) => !outbound.some((c) => c.to === mod))).toEqual([])
  })

  it('gives each entry a reason', () => {
    const blank = [...Object.entries(INBOUND_SEAMS), ...Object.entries(OUTBOUND_ALLOWED)].filter(([, why]) => why.trim() === '')
    expect(blank.map(([mod]) => mod)).toEqual([])
  })

  it('reads every kind of import Maps code uses', () => {
    const sample = [
      `import { a } from '../a'`,
      `import type { B } from "../b"`,
      `export { c } from './c'`,
      `export * from './d'`,
      `import './e.css'`,
      `const f = lazy(() => import('../f'))`,
      'const g = import(`../g`)',
      `import font from '../../fonts/h.woff2?inline'`,
      `  composes: menu from '../shared/i.module.css';`,
      `@import './j.css';`,
      `  src: url('../k.woff2') format('woff2');`,
      '  background: url(../l.png);',
      `import { m } from 'react'`,
    ].join('\n')
    expect([...sample.matchAll(IMPORT)].map((m) => m[1] ?? m[2])).toEqual([
      '../a', '../b', './c', './d', './e.css', '../f', '../g', '../../fonts/h.woff2?inline', '../shared/i.module.css', './j.css', '../k.woff2', '../l.png',
    ])
  })

  it('knows every Maps folder and page: a `maps` folder or a `Maps…` view elsewhere is not left unscanned', () => {
    const strayFolders = sourceFolders().filter((dir) => /(^|\/)maps\/$/.test(dir) && !MAPS_FOLDERS.includes(dir))
    const strayViews = sourceFiles(path.join(SRC, 'views')).map(moduleOf).filter((mod) => /^views\/Maps/.test(mod) && !MAPS_FILES.includes(mod))
    expect([...strayFolders, ...strayViews]).toEqual([])
  })

  it('sees the Maps files (the scan is not empty)', () => {
    expect(mapsModules.has('views/MapsPage')).toBe(true)
    expect([...mapsModules].some((mod) => mod.startsWith('components/maps/'))).toBe(true)
  })
})
