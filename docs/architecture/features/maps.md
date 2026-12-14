# Maps

Maps is a second space beside Tasks for laying out a problem: boxes that hold items, items that hold items, notes, and lines between them. A map is drawn on a free canvas (Canvas) or as an outline whose lines collapse (Outline). Any item can be a task. Maps is desktop only.

Maps is kept apart from the task side so it can be changed or removed without editing it: its code is a `maps` folder in each layer, a test holds every import across that line ([The boundary](#the-boundary)), and [Removing Maps](#removing-maps) lists what goes. The other Maps files:

- [maps-outline](maps-outline.md): the Outline, its keys, paste and references.
- [maps-canvas](maps-canvas.md): the Canvas, placing and the push, alignment guides, the tool palette, keys, pan and zoom.
- [maps-selection](maps-selection.md): selecting boxes, notes and items, the width grip, the selection's and the item's bars.
- [maps-lines](maps-lines.md): lines and handles.
- [maps-objects](maps-objects.md): dates, the timeline, and object-name search.
- [maps-views](maps-views.md): charts and boards.
- [maps-tables](maps-tables.md): a box shown as a table, its columns, cells and formulas.
- [maps-tasks](maps-tasks.md): items that are tasks, and Show on map.

## The two spaces

`components/layout/Sidebar` is a 44px icon rail on the window's left edge (desktop only; the phone keeps its bottom tab bar).

- **Tasks** and **Maps** at its top pick the space: a route change (`/` and `/maps`, `routes.ROUTE_MAPS`), so an editor holding changes asks first (`WorkspacePage`'s blocker). The current one has `aria-current="page"`.
- **The storage status** (`StoragePill placement="rail"`: the dot or warning icon alone, its words in the tooltip, its popover to the right) and **the Settings gear** sit at its foot. Settings is still a modal over either space.
- `App.tsx` renders `/maps` through `MapsRoute`: a lazy `views/MapsPage` inside an `ErrorBoundary` scoped "Maps". A phone there is sent to `/`.
- `TopBar` renders Maps' own top row on `/maps` (`components/maps/MapsTopBar`): the Tasks bar's glass and sky (`AmbienceSky`), the map tabs, the drawing switch (**Canvas · Outline**, `MapDrawingSwitch`, drawn as the Calendar's Month · Week) and **Collapse all**. No screen filter, no History, no New task: a task is made with the Quick Add shortcut.
- **The screen filter is kept between the two spaces.** `App.tsx` clears it on a route change except between `/` and `/maps` (`SPACE_ROUTES`). Entering `/maps` closes the filtered-tasks panel and History, which hang from the Tasks bar.

## A map

A map is one row of the `maps` table holding its nodes and lines (`models/maps/map-doc.MapDoc`), as a layout is one row holding its cells: `name`, optional `icon` and `hue` (its own icon and color, as a layout's: an `IconValue`, a preset hue's name or a hex; absent, the map glyph and the accent), `sortOrder` (the tabs' order), `view` (`canvas` or `outline`; one that does not read opens on `canvas`), `nodes`, `links`, `createdAt`, `modifiedAt`.

- **A node** (`MapNode`) has an `id` unique in its map, a `parentId` (null at the top level), an `order` among its siblings, a `role` (`part`: a box; `item`: a line of words, a note when placed; `timeline`, `chart` and `board`: objects on the canvas), `text`, and optional `kindId` (its type), `color` (its own hex; absent, its type's), `notes` (its details), `taskId`, `at` (a place on the canvas), `folded`, `steps` (Number the items), `start` and `end` (its dates), `width` (a placed box's or note's, set by its width grip: [maps-selection](maps-selection.md#boxes-notes-and-timelines)), `form` (`grid`: a box shown as a table), `columnWidths` (persisted widths for Item/Start/End), `columns` (a box's added columns, each with optional `width`, `formula`, `options`, `colors`), `cells` (a table row's cells) and, for a timeline, `shows`; for a chart, `reads` and `chart` (axes, bands, shading, corners); for a board, `reads` and `board` (lanes, rows, unassigned, lane total). A top-level node with `at` sits on the canvas; one without `at` is in **Unsorted**. Dates, timelines, charts and boards are in [maps-objects](maps-objects.md), tables in [maps-tables](maps-tables.md).
- **A line** (`MapLink`) joins two items, notes or boxes (never a timeline, a chart or a board, nor a box and what is inside it): `from`, `to`, an optional `label`, `arrow` for an arrow from `from` to `to`, and an optional look and sides ([maps-lines](maps-lines.md#lines)). Two nodes are joined by one line at most when a line is made or moved (`utils/maps/map-links.checkLink`).
- **Types** (kinds in the code) are rows of `mapKinds` (`models/maps/map-kind.MapKind`): a name, one of eight glyphs (`icon`: question, option, for, against, risk, decision, idea, action), a hex color, an order and a `meaning`.
- **A type's icon is stored as a status's is**: an app line icon (`lineIcon`) or an emoji (`emoji`, `emojiShow`) is drawn over the glyph, which stays underneath. The glyphs are app line icons (`MAP_KIND_LINE_ICON`). A glyph pick drops the line icon and the emoji; a line icon drops the emoji and an emoji the line icon, the glyph staying underneath (`mapKindLookAfterPick`, `withMapKindLook`). Every type mark, pictures and print too, is `MapKindMark` (an `AppIcon`; its caller sets the type's color).
- **What a type means** is its own `meaning` (`for`, `against`, `question`, `option`, or null), apart from its icon: Copy as text's and a paste's `+` / `–`, and a box drawn side by side (a question, or all options). The four starters of those names carry it; a type the user adds has none; one stored without it reads its glyph's (`meaningOfGlyph`), kept from its next write. No icon change alters it; a starter removed and added again by hand has none.
- The eight starters (`MAP_STARTER_KINDS`) are written when there are no types and no maps (`mapRepository.getKinds`, in one transaction); with a map there, no types is the user's choice and stays.
- The task reference is `taskId`, optional, never `todoId`: the table registry treats a row type with a required `todoId` as a task's own rows, which a task's delete takes with it.
- **Limits**: 2,000 nodes and 2,000 lines a map; words 2,000 characters, details 100,000, a line's label 200, a map's name 200, a type's name 100; 50 columns a box, a column's name 100, its formula 500, a cell 2,000.

`data/maps/map-repository.mapRepository` reads and writes the two tables only: every map read through the repair (`readMap`), kinds through `pickMapKind` (an absent line icon or emoji stays absent), a map written whole (`putAll`), kinds added, changed, removed (with the maps that held them, in one transaction) and reordered. A map's icon or color that does not read is dropped on read (`icon dropped`, `color dropped`).

## Writes and undo

`stores/maps/maps-store.useMapsStore` holds the maps, the types, the open map (`openMapId`) and `loaded`.

- **Every edit is a pure function over the open map's document** (`utils/maps/map-edits`, `outline-edits`, `canvas-edits`, `item-selection`, `map-grid`, `fold-all`), returning the same document when nothing changes. `edit(description, fn, { mergeKey?, quiet? })` applies it, writes the result at once and records it with `undoable` as one step holding the documents before and after. `quiet` shows no undo bar.
- An undo or redo writes those documents back. It is refused while another map is open (`Open map “…” to undo: …`) and dropped once its map is gone (`UndoGone`).
- **Map edits are not History rows**: History reads the task log. Ctrl+Z and the undo bar undo them.
- **View state is never a step**: the drawing (`setView`), a node's collapse (`setNodeFolded`), Collapse all, and places written by the canvas's push when no step is waiting for them.
- New and Duplicate map are not steps. Rename, Remove and the tabs' order are; Remove asks first though its undo puts the map back. A duplicate's items are plain items (a task sits in one place).
- Writes run one at a time in the order made (a write queue), and a load waits for them, reading again while writes keep landing. A failed write says `Couldn’t save the map. It is shown as last saved.` and reloads the maps.
- **A data replace.** Map writes put whole rows, so they are held as layout writes are (`stores/replace-hold`: an edit is refused, an undo throws `UndoRefused`) and the queue is settled first (`registerReplaceSettle`). Then `services/maps/maps-reload.reloadMapsOnReplace` (an `onDataReplaced` listener) reads again, if the store had read; Maps keeps out of the replace's own reload roster.
- Typing is merged a line at a time (`mergeKey` per node), so one Ctrl+Z takes back a line's typing.

## An item's menu

`components/maps/map-item-menu.itemMenuEntries` is one menu for both drawings: right-click, Shift+F10 or the menu key on a line of the Outline, or on an item, a box's title or a note on the Canvas. Its entries, each where it applies:

- **Make a task** (a plain item), **Open** (F2, a task item) or **Add tasks…** (a box) ([maps-tasks](maps-tasks.md)).
- **Type ›**: None, the types, then **Edit types…**, which opens Settings on Maps. The type button before an item's words opens the same list (`MapKindPicker`).
- **Color ›** (a box at any depth, or a placed note): **Same as type**, the six preset hues, then **Custom color…**, checked with its swatch while the color is no preset; each one step. Custom color… opens the app's `ColorPicker` (`MapNodeColorPopover`: Same as type first, the swatches, a custom hex) under the line in the Outline, under the selection bar's Color on the Canvas, else at the thing; a custom color dragged or typed while it stays open is one step. Unsorted items and items under a box, an item or a note take no color.
- **Show as ›** List / Table (a box on the Canvas: [maps-tables](maps-tables.md#the-table)).
- **Details…** (Shift+Enter; **Add details…** while it has none): `MapNotesPopover`, with the app's × after its field, written however it closes, one quiet step. A task item's open the app's own `TaskNotePopover`.
- **Dates…** (not for a task item: [maps-objects](maps-objects.md#dates)).
- **Connect to…** and **Arrow to…** (not on a timeline), and on the Canvas the item's **Lines ›** ([maps-lines](maps-lines.md#making-a-line)).
- **Number the items** (a box, or a node with children): its children numbered as a sequence.
- **Resolved** (an item or box Unresolved lists, or one resolved already; not a task item): a check row ([maps-outline](maps-outline.md#unresolved-and-find-in-map)).
- **Make it a box** / **Make it a note** (a placed node that is not a task).
- **Remove** (Ctrl+Shift+Backspace; Del for a box or note on the Canvas): the item and what is under it, with the undo bar; a task stays in Tasks.

## Keys on the Maps side

`MapsPage`'s root and `MapsTopBar` carry `shortcutScope('none')`, and `hooks/maps/use-keep-focus-inside` keeps the focus inside the page: it takes it on mount, back whenever it falls to the body, and on a key pressed while it is nowhere; Tab past the page's last control goes round to its first. A popover closed puts the focus back where it was opened from (Dates… from a bar by the keys: that button; from the item's bar: the item's words), else on the page. So the app's shortcuts see a text field there, and only those allowed in one reach Maps (Quick Add, the palette, Close). Maps handles its own keys.

- **Undo and Redo** run on the shared undo store from the page, its lines and fields, a selected table cell and the top row's controls that take no typing (the tabs, `+`, the drawing switch, Collapse all), by their live keys, the user's own bindings included (`hooks/maps/map-undo-keys`, `settings-store.shortcutOverrides`). The details field keeps the browser's own text undo.
- **A printable key with nothing focused** — on the page or a control of the top row that takes no typing — starts an Unsorted item holding it, one quiet step, as typing into Unsorted's New item line does (`use-start-unsorted` in the Outline; on the Canvas with nothing selected, a tool's letter arming its tool first: [maps-canvas](maps-canvas.md#capturing-items)). **Alt+I** puts the caret in Unsorted's New item line in either drawing. Space on a control of the top row is its press. A notice (a line refused) is dismissed when Settings opens.
- `hooks/maps/map-key-target.isMapsKeyTarget` decides where these apply: never in a field being typed, a menu or dialog, nor while a modal is open.

## Map tabs

`components/maps/MapTabs` draws the maps as tabs in the top row, then `+` (New map), handled as layout tabs are: a click or Enter / Space opens a map, ← → (round at the ends) Home End move the focus, a drag sideways reorders.

- Right-click, Shift+F10 or the menu key opens the tab's menu (a right-click on the row past the tabs, the open map's; with no map open, **New map…** alone): Add tasks… (into its Unsorted); Copy as text, Save picture (both off for an empty map), Print / Save as PDF…; Name, icon and color…, Duplicate map…, Move left / right (off at the ends); Remove map….
- A tab draws its map's icon (the map glyph until one is picked; none for No icon); the open tab glows in its color, its icon in it, as a layout's tab (`--map-hue`).
- `MapDialogs` mirrors the layout's Name, icon and hue…: **New map** (Create map), **Name, icon and color** (Apply) and **Duplicate map** (Duplicate, the name prefilled `<name> copy`) each have the name (New map's blank, the others' prefilled and selected; the button off while it is blank), the app's `IconPicker` (Maps draws its button with `IconPickerButton`'s styles, so it can show the map glyph; its summary reads `The map icon` until one is picked) and Color (None, then `ColorPicker`; a preset stored by its name, any other color as a hex). Duplicate starts from the map's values. A change is one step (`maps-store.renameMap`).
- **Remove map…** asks `Remove map “name”?` (the map and its items go, the tasks stay), the focus on Cancel.
- New map opens the new map on the canvas with a first box in the middle, its title taking the caret (left blank, it is taken back; `map-dialogs-store.focusFirstLine`); a click on a tab leaves the focus on the tab.
- With no map, the page shows `No maps yet` with New map; a right-click there offers New map….

## Settings › Maps

`components/maps/MapKindsSettings` is the Maps section (`settings-sections`, after People, statuses & tags; desktop only), headed **Types** and edited as statuses are: a row per type (drag handle, color, icon, name) that a click turns into its edit row (Save / Cancel; Enter saves, Esc cancels), `+ Add Type`, a drag to reorder; `No types yet` while there are none. A name another type has, ignoring case, is refused (`A type named "…" already exists`). The icon button opens the app's own icon picker (`shared/IconPicker`, no **No icon**), as the status editor's does: its Icons tab the eight glyphs under the types' names, then the app's other line icons (`map-kind-icon-choices`); its Emoji tab with Show as and Recent (the types' emoji first, then the app's from `useRecentEmoji`). Every Type list on the map side ends with **Edit types…**, which opens it (`ui-store.openSettings('maps')`). Adding, changing and reordering are written at once, no step. **Remove** asks first (**Remove type**, naming how many items have it) and is one undo step: the type leaves every item, and its undo gives both back (`maps-store.removeKind`). Its rows and icon button are the status editor's (`shared/EntityRows.module.css`, `EntityIconButton`).

## The palette

On `/maps` the command palette holds Maps' commands and finds the items of every map and the tasks on no map ([command-palette](command-palette.md#on-the-maps-side)).

## Presenting and exporting

- **Collapse all** (top row, `MapFoldAll`) collapses every top-level node that holds others and leaves inner ones as they were; once all is collapsed it reads **Expand all**, which opens every node (`utils/maps/fold-all`). It is off while it would change nothing. One quiet write, view state, in both drawings. A timeline is left as it is.
- **Copy as text** (`services/maps/map-export.copyMapAsText`, `utils/maps/map-text.mapAsText`): the map's top level in canvas order with a blank line between, Unsorted last under its own heading, two spaces a level; a box a line of its own, an item `- ` (a sequence's `1. `), a node with no words `Box` / `Item`; a type as `Name: `, a For or Against meaning as `+` / `–`; a task `[ ]` / `[x]` with its live title; a line with no head or two heads a `see also:` line under each end, an arrow a `then:` line under its start, each with the other end's words and its label in parentheses. Folds, details, dates and table cells are left out; the map's name is not written. The bar says `Copied “name” as text`, or `Couldn’t copy: the browser didn’t allow access to the clipboard.`; an empty map copies nothing. A paste reads it back ([maps-outline](maps-outline.md#paste)).
- **Save picture & Copy as picture** (`MapExportHost`): renders the whole map or selected top-level items light and off screen (`MapExportStage`, using full-map context so linked views show complete data), clones into an SVG `foreignObject` with inline stylesheets and fonts (`map-picture`), rasterizes at 2× (capped at 16,000 px / 40M px), and saves `<name>.png` or writes PNG to the clipboard (with a **Save as picture** notice fallback on denial). Nothing is fetched or parsed from a string ([build-and-csp](build-and-csp.md)).
- **Print / Save as PDF…** (the tab menu, the palette, or the browser's own Print while a map is open): on `beforeprint` a print-only light copy is mounted (`html[data-map-printing]`, the print stylesheet in `MapExport.module.css` hiding the rest) with 12 mm margins (a `@page` rule added while printing). From the canvas it is the whole map on one page, turned landscape when wider than tall and enlarged up to 1.5× when small; from the outline, the outline as a document (`MapPrintOutline`). Saving a PDF is the print dialog's.

## What is remembered where

- In the data: the maps (with their drawing, collapses, colors, widths, dates and tables) and the types. They are in every export, backup, restore and audit through the table registry.
- In this browser (`localStorage`), never exported: the open map (`todo2-maps-open-map`), each map's pan and zoom (`todo2-maps-view-<mapId>`, written after a 250 ms pause and when the map closes) and whether its Unsorted strip is collapsed (`todo2-maps-unsorted-folded-<mapId>`).
- In memory: the dialogs, requests (Make a task, Add tasks, a reveal, a zoom, an export), the marked and current items and the drawing's palette commands (`stores/maps/map-dialogs-store`); the canvas's selection.

## The boundary

`src/test/architecture/maps-boundary.test.ts` scans every relative import in `src/` outside `src/test/` (static, type-only, side-effect, re-exports, dynamic, CSS `@import`, `composes`, `url(…)`, `?inline` assets). Maps files are `models/maps/`, `utils/maps/`, `data/maps/`, `stores/maps/`, `services/maps/`, `hooks/maps/`, `components/maps/` and `views/MapsPage`.

- **Inbound.** A file outside Maps that imports a Maps file must be listed in `INBOUND_SEAMS` with why. The six seams: `App` (the `/maps` route, the reload after a data replace, Show on map's task menu entries, the Maps palette and its search), `components/layout/TopBar` (`MapsTopBar` on `/maps`), `data/database` (the two tables), `data/tables` (the registry), `data/import-validation` (the import rules) and `components/settings/sections/settings-sections` (the Maps section).
- **Outbound.** A Maps file imports freely from `models/`, `utils/`, `styles/`, `components/shared/` and `routes`. The type icons use the shared icon set as it is (`models/icon`, `shared/icons`, `IconPicker`, `AppIcon`). Controls the task side draws too are shared, never copied. Anything else must be listed in `OUTBOUND_ALLOWED` with why:
  - the data: `data/database` (its own two tables only);
  - stores: `undoable` and the undo store, the replace hold and `services/replace-data` (`onDataReplaced`), the note store (its replace hold), the settings store (undo keys, the default status, row dates, the week's start, the due-soon range), the task store, the person, status and tag stores (Make a task's draft), the status-update and subtask stores (the task details popup), `ui-store`;
  - services: `create-task` and `task-draft` (Make a task), `task-dialog` (Add tasks), `command-registry` (the `Command` type only);
  - hooks: `use-entity-assignments-for-todos` (the people and tag joins), `use-expression-field` and `use-nlp-popup-anchor` (Add tasks' filter field), `use-sortable-row` (the types' order), `use-recent-emoji` (the icon picker's Recent), `use-followup-input` (the date field's placeholder);
  - task components: `QuickAddBar`, `row-cells` (`RowCheckbox`), `TaskNotePopover`, `TaskEditPopupHost`, `task-menu-extras`, `plan-menu`, `TypedDateField` and `use-typed-date` (Dates…);
  - `components/ambience/AmbienceSky`, `constants`, and the two font files (`?inline`).
- An entry with no import behind it fails, as does a `maps` folder or `views/Maps…` page the test does not list.
- `components/layout/Sidebar` is the shell, not Maps: it names the Maps route and draws its own map icon, and imports nothing of Maps.
- Other existing files that know Maps without importing it: `routes.ts` (`ROUTE_MAPS`), `stores/ui-store` (`'maps'` among the Settings sections), `components/layout/StoragePill` (its `rail` placement), `services/command-registry` (`'maps'` in `CommandCategory`), `components/overlays/CommandPalette` (the `maps` category first in its order, labeled Maps), `components/layout/Sidebar.module.css` (a comment), `scripts/dev-seed.ts` (one sample map), `e2e/fixtures/workspace.ts` (a seeded database declares the two stores), `src/test/architecture/test-seams.ts` (an entry for `utils/maps/item-selection`), the tests that pin the schema, and tests of the shell that name Maps (`sidebar`, `top-bar-shell`, `settings-modal`, and `command-palette` and `palette-order`, which use the `maps` category).

## Removing Maps

No file of the task core changes: none was changed to add Maps, and the task menu's own Plan for day › returns once Maps' provider goes. Done as below, the build and tests pass.

What Maps brought that the app keeps, since the task side uses it too:

- The shared controls: the entity rows' styles (`shared/EntityRows.module.css`, the status, tag and people editors' rows), `EntityIconButton` and `SegmentedControl`.
- The eight line icons appended to the shared icon set (`question`, `option`, `plus`, `minus`, `warning`, `decision`, `idea`, `action`, last in `LINE_ICON_KEYS`, drawn in `shared/icons`): a layout or a tab may have picked one.
- The palette's ordering rule (`components/overlays/palette-order`), which orders the Tasks side's rows too.
- The color field's fixes (`shared/ColorInput`: six digits without `#`, what is typed never cut short) and the color picker's wording.

1. **Delete** `src/{models,utils,data,stores,services,hooks,components}/maps/`, `src/views/MapsPage.*`, `src/test/architecture/maps-boundary.test.ts`, the Maps tests (`src/test/{data,stores,utils}/maps/`, `src/test/**/maps-*.test.*`, `src/test/services/map-export.test.ts`) and `e2e/maps-*.spec.ts`; take `utils/maps/item-selection` out of `src/test/architecture/test-seams.ts`. The Neglect map's `task-maps` tests are not Maps'.
2. **`App.tsx`**: the three Maps imports; the lazy `MapsPage`; `MapsCommandPalette`, and `PaletteHost` back to the one `AppCommandPalette` (its `extra` prop, Go to Maps and Go to Tasks go, and the `Command`, `shortcutLabel` and `useNavigate` imports with them); `MapsRoute` and its `<Route>`; `SPACE_ROUTES` and the closing of the panel and History on entering `/maps`, so the screen filter is cleared on every route change again; the `reloadMapsOnReplace` effect; the `<MapsTaskMenu>` wrapper. The `maps` category (`command-registry.CommandCategory`, `CommandPalette`'s order and label) and the palette's `placeholder` prop can stay unused or go; if the category goes, so do its cases in `command-palette.test.tsx` and `palette-order.test.ts`.
3. **`routes.ts`**: `ROUTE_MAPS`. **`TopBar.tsx`**: the `MapsTopBar` import and its branch.
4. **`stores/ui-store.ts`**: `'maps'` in `SettingsSectionId` and `SETTINGS_SECTION_IDS`. **`settings-sections.ts`**: its import and entry.
5. **The sidebar**: kept as the shell, Tasks alone (drop `MapIcon`, the Maps entry and `ROUTE_MAPS` from `Sidebar.tsx`, its CSS comment and its test); or removed (delete `Sidebar.*` and its test, take it out of `App.tsx`, put the storage pill and the gear back in `TopBar`, point the tests that find them in the rail at the top bar — `history-button`, `top-bar-shell`, `filtered-tasks-panel`, `e2e/storage-pill`, `e2e/purge-notice-top-bar`, `e2e/filter-task-dialog` — and check the top bar's fold, centering and tally in a real browser).
6. **The data.** `data/database.ts`: the two table fields and their model imports go; v93 stays, and a new step `this.version(94).stores({ maps: null, mapKinds: null })` drops the tables, `CURRENT_DB_VERSION = 94`. `data/tables.ts` and `data/import-validation.ts`: their entries and imports. No `SCHEMA_UPGRADES` entry: an import ignores a v93 file's `maps` and `mapKinds`, which are keys outside the registry.
7. **What pins the schema**: `database-floor-layout` (v94, `940`; add a v93 database opening with the two tables dropped), `database-schema-parity`, `export-data`, `export-roundtrip`, `restore`, `dev-seed` and `settings-modal` drop the Maps parts; `older-reader-refuses-newer` adds a v93 reader refusing v94; `top-bar-shell` loses its `/maps` case. `scripts/dev-seed.ts` loses the map and its types (`DEV_SEED_SCHEMA_VERSION = 94`; the file name follows it), `scripts/generate-dev-seed.ts` the map in its summary, and `e2e/fixtures/workspace.ts` the two stores above the floor.
8. **The docs**: the nine Maps feature files, their Features rows and the Maps parts of `docs/ARCHITECTURE.md`, `command-palette.md` and the layer tables, the Maps lines in other feature files, and `CHANGELOG.md`. The gate's branch list (`.github/workflows/deploy.yml`) names the Maps branch: a change of its own.
