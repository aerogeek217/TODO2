# Maps

Maps is a second space beside Tasks for laying out a problem: boxes that hold items, items that hold items, notes, and lines between them. A map is drawn on a free canvas (Canvas) or as an outline whose lines collapse. Any item can be a task. Maps is desktop only.

Maps is kept apart from the task side so it can be changed or removed without editing it: its code is a `maps` folder in each layer, a test holds every import across that line ([The boundary](#the-boundary)), and [Removing Maps](#removing-maps) lists what goes. The canvas is in [maps-canvas](maps-canvas.md), its lines in [maps-lines](maps-lines.md); dates and the timeline object in [maps-objects](maps-objects.md); items that are tasks, and Show on map, in [maps-tasks](maps-tasks.md).

## The two spaces

`components/layout/Sidebar` is a 44px icon rail on the window's left edge (desktop only; the phone keeps its bottom tab bar).

- **Tasks** and **Maps** at its top pick the space: a route change (`/` and `/maps`, `routes.ROUTE_MAPS`), so an editor holding changes asks first (`WorkspacePage`'s blocker). The current one has `aria-current="page"`.
- **The storage status** (`StoragePill placement="rail"`: the dot or the warning's icon alone, its words in the tooltip, its popover opening to the right, `right-start`) and **the Settings gear** sit at its foot. Settings is still a modal over either space.
- `App.tsx` renders `/maps` through `MapsRoute`: a lazy `views/MapsPage` inside an `ErrorBoundary` scoped "Maps". A phone there is sent to `/`.
- `TopBar` renders Maps' own top row on `/maps` (`components/maps/MapsTopBar`): the Tasks bar's glass and sky (`AmbienceSky`), the map tabs, the drawing switch (**Canvas · Outline**, `MapDrawingSwitch`, drawn as the Calendar's Month · Week) and **Collapse all**. No screen filter, no History, no New task: a task is made with the Quick Add shortcut.
- **The screen filter is kept between the two spaces.** `App.tsx` clears it on a route change except between `/` and `/maps` (`SPACE_ROUTES`). Entering `/maps` closes the filtered-tasks panel and History, which hang from the Tasks bar.

## A map

A map is one row of the `maps` table holding its nodes and lines (`models/maps/map-doc.MapDoc`), as a layout is one row holding its cells: `name`, `sortOrder` (the tabs' order), `view` (`canvas` or `outline`; a new map, or a stored one whose `view` does not read, opens on `canvas`), `nodes`, `links`, `createdAt`, `modifiedAt`.

- **A node** (`MapNode`) has an `id` unique in its map, a `parentId` (null at the top level), an `order` among its siblings, a `role` (`part`, a box: a titled frame, called a part in the data; `item`, a line of words, a note when placed; `timeline`, an object on the canvas), `text`, and optional `kindId` (its type), `color` (its own hex; absent, its type's), `notes` (its details), `taskId`, `at` (a place on the canvas), `folded`, `steps`, `start` and `end` (its dates), `width` (a placed box's or note's, set by its width handle: [maps-canvas](maps-canvas.md#selection)) and, for a timeline, `shows`. A top-level node with `at` sits on the canvas; one without `at` is in **Unsorted**. Dates and timelines are in [maps-objects](maps-objects.md).
- **A line** (`MapLink`) joins two items, notes or boxes (never a timeline): `from`, `to`, an optional `label`, `arrow` for an arrow from `from` to `to`, and an optional look and sides ([maps-lines](maps-lines.md#lines)). Two nodes are joined by one line at most (`utils/maps/map-links.checkLink`).
- **Types** (kinds in the code) are rows of `mapKinds` (`models/maps/map-kind.MapKind`): a name, one of eight glyphs (`icon`: question, option, for, against, risk, decision, idea, action), a hex color and an order.
- **A type's icon is stored as a status's is**: an app line icon (`lineIcon`) or an emoji (`emoji`, `emojiShow`) is drawn over the glyph, which stays underneath. The glyphs are app line icons (`MAP_KIND_LINE_ICON`). A glyph pick drops the rest, a line icon drops the emoji (`mapKindLookAfterPick`). Every type mark, pictures and print too, is `MapKindMark` (`AppIcon` in the type's color).
- **What a type means** is read from its glyph alone: Copy as text's and a paste's `+` / `–` (for, against), and a box drawn side by side (a question, or all options). An icon drawn over the glyph changes none of it.
- The eight starters (`MAP_STARTER_KINDS`) are written when there are no types and no maps (`mapRepository.getKinds`, in one transaction); with a map there, no types is the user's choice and stays.
- The task reference is `taskId`, optional, never `todoId`: the table registry treats a row type with a required `todoId` as a task's own rows, which a task's delete takes with it.
- Limits: 2,000 nodes and 2,000 lines a map, words 2,000 characters, details 100,000, a label 200, a name 200.

`data/maps/map-repository.mapRepository` reads and writes the two tables only: every map read through the repair (`readMap`), kinds through `pickMapKind` (an absent line icon or emoji stays absent), a map written whole (`putAll`), kinds added, changed, removed (with the maps that held them, in one transaction) and reordered.

## Writes and undo

`stores/maps/maps-store.useMapsStore` holds the maps, the kinds, the open map (`openMapId`) and `loaded`.

- **Every edit is a pure function over the open map's document** (`utils/maps/map-edits`, `outline-edits`, `canvas-edits`, `fold-all`), returning the same document when nothing changes. `edit(description, fn, { mergeKey?, quiet? })` applies it, writes the result at once and records it with `undoable` as one step holding the documents before and after. `quiet` shows no undo bar.
- An undo or redo writes those documents back. It is refused while another map is open (`Open map “…” to undo: …`) and dropped once its map is gone (`UndoGone`).
- **Map edits are not History rows**: History reads the task log. Ctrl+Z and the undo bar undo them.
- **View state is never a step**: the drawing (`setView`), a node's collapse (`setNodeFolded`), Collapse all, and places written by the canvas's push when no step is waiting for them.
- New and Duplicate map are not steps. Rename, Remove and the tabs' order are; Remove asks first though its undo puts the map back. A duplicate's items are plain items (a task sits in one place).
- Writes run one at a time in the order made (a write queue), and a load waits for them, reading again while writes keep landing. A failed write says `Couldn’t save the map. It is shown as last saved.` and reloads the maps.
- **A data replace.** Map writes put whole rows, so they are held as layout writes are (`stores/replace-hold`: an edit is refused and says so, an undo throws `UndoRefused`) and the queue is settled before the replace writes (`registerReplaceSettle`). Afterwards `services/maps/maps-reload.reloadMapsOnReplace` (an `onDataReplaced` listener `App.tsx` starts once) has the store read again, if it had read. The replace's own reload roster is the task side's; Maps keeps out of it.
- Typing is merged a line at a time (`mergeKey` per node), so one Ctrl+Z takes back a line's typing.

## The outline

`components/maps/MapOutline` draws a map as an indented list edited like a document. The placed boxes and notes come first in the order read off the canvas — left to right, top to bottom, nodes starting within 48 canvas units of a row's top read as one row (`utils/maps/outline.outlineRows`) — then Unsorted. Every line is a text field.

- **Enter** adds a line below, splitting the words at the caret (at a line's start, a blank line above). At the end of a node whose children show, the new line is its first child.
- **Tab** moves a line in under the line above (holding nothing, it becomes an item); **Shift+Tab** out. Out to the top level beside a placed box it becomes a box placed after it; an Unsorted item comes out onto the canvas as a box.
- **↑ ↓** move between lines; **Alt+Shift+↑ ↓** move a line among its siblings (two placed nodes swap places on the canvas).
- **Ctrl+↑ ↓** collapse and expand; the chevron does too.
- **Backspace** at a line's start removes a blank line or joins it to the line above. **Ctrl+Shift+Backspace** removes the branch, with the undo bar.
- **Custom color…** opens the app's `ColorPicker` (`MapNodeColorPopover`: **Same as type** first, the swatches, a custom hex) under the line (on the canvas, under the selection bar's Color, else at the thing); a custom color dragged or typed while it stays open is one step. Items inside a box take no color.
- **Shift+Enter** opens the item's details (`MapNotesPopover`, with the app's × after its field; written however it closes, one quiet step; a task item's open the app's own `TaskNotePopover`, [maps-tasks](maps-tasks.md)). The dot before the words opens the type picker.
- **Right-click or Shift+F10** opens the line's menu (`map-item-menu.itemMenuEntries`, shared with the canvas; past the lines, the nearest line's): Make a task or Add tasks…, Type › (the types, then **Edit types…**, which opens Settings on Maps), Color › (a box or a note: Same as type, the preset hues, then **Custom color…**, checked with its swatch while the color is no preset; each one step), Details…, Dates… (not for a task item), Connect to… / Arrow to…, Number the items (its children numbered), Make it a box / Make it a note, Remove.
- **Paste.** Indented text or a bullet list of two lines or more becomes a branch (`outline-paste.parseOutlinePaste`, `outline-edits.pasteBranches`): any indent, list marks and task boxes taken off. What Copy as text writes comes back with it: kinds named before the words (`Risk: …`) or by `+` / `–`, numbered lines as steps, `see also:` / `then:` lines as lines and arrows.
- The placed section shows a blank `New part` line while it holds nothing, and Unsorted always ends with a blank `New item` line; typing into one makes a node, and a blank line left stores nothing.
- **References** follow an item's words: each line it has, the other item's words (an arrow only on the item it starts from). → past the words reaches them; Enter on one goes to the other end; right-click opens the line's menu.
- Typing is one step a line; the other keys are quiet steps; the menu's changes, Remove and a paste show the undo bar.

## Keys on the Maps side

`MapsPage`'s root and `MapsTopBar` carry `shortcutScope('none')`, and `hooks/maps/use-keep-focus-inside` keeps the focus inside the page: it takes it on mount, back whenever it falls to the body (a popover, a menu or a bar closing under it), and on a key pressed while it is nowhere; Tab past the page's last control goes round to its first. A popover closed puts the focus back where it was opened from (Dates… from a bar by the keys: that button; from the item's bar: the item's words), else on the page. So the app's shortcuts see a text field there, and only those allowed in one reach Maps (Quick Add, the palette, Close). Maps handles its own keys.

- **Undo and Redo** run on the shared undo store from the page, its lines and the top row's tabs, by their live keys, the user's own bindings included (`hooks/maps/map-undo-keys`, `settings-store.shortcutOverrides`). The details field keeps the browser's own text undo.
- **A printable key with nothing focused** — on the page or a map tab — in the Outline starts an Unsorted item holding it, one quiet step (`use-start-unsorted`), as typing into Unsorted's New item line does. Space on a tab is its press. On the Canvas a tool's letter arms the tool and no other character does anything ([maps-canvas](maps-canvas.md#the-canvass-keys)). A notice (a line refused) is dismissed when Settings opens.
- `hooks/maps/map-key-target.isMapsKeyTarget` decides where these apply: never in a field being typed, a menu or dialog, nor while a modal is open.

## Map tabs

`components/maps/MapTabs` draws the maps as tabs in the top row, then `+` (New map), handled as layout tabs are: a click or Enter / Space opens a map, ← → Home End move the focus, a drag sideways reorders.

- Right-click or Shift+F10 opens the tab's menu (a right-click on the row past the tabs, the open map's): Add tasks… (into its Unsorted); Copy as text, Save picture (both off for an empty map), Print / Save as PDF…; Rename map…, Duplicate map…, Move left / right; Remove map….
- `MapDialogs` asks for a name (prefilled and selected) and confirms Remove. New map opens the new map on the canvas with a first box in the middle, its title taking the caret (left blank, it is taken back; `map-dialogs-store.focusFirstLine`); a click on a tab leaves the focus on the tab.
- With no map, the page shows `No maps yet` with New map.

## Settings › Maps

`components/maps/MapKindsSettings` is the Maps section (`settings-sections`, after People, statuses & tags; desktop only), edited as statuses are: a row per type (drag handle, color, icon, name) that a click turns into its edit row, `+ Add Type`, a drag to reorder. The icon button opens the app's own icon picker (`shared/IconPicker`, no **No icon**), as the status editor's does: its Icons tab the eight glyphs under the types' names, then the app's other line icons (`map-kind-icon-choices`); its Emoji tab with Show as and Recent (the types' emoji first, then the app's from `useRecentEmoji`). Every Type list on the map side ends with **Edit types…**, which opens it (`ui-store.openSettings('maps')`). Adding, changing and reordering are written at once, no step. **Remove** asks first, naming how many items have the type, and is one undo step: the type leaves every item, and its undo gives both back (`maps-store.removeKind`). Its rows and icon button are the status editor's (`EntityRows`, `EntityIconButton`).

## The palette

`App.tsx`'s `PaletteHost` picks the palette's commands by space. On `/` they are the registry's (`createCommands`) and **Go to Maps**. On `/maps` they are `services/maps/maps-commands.createMapsCommands` (through `hooks/maps/use-maps-commands`), then **Go to Tasks** and **Open Settings**:

- First the open drawing's own (`map-dialogs-store.paletteSource`, registered by `hooks/maps/use-map-palette`): the current item's menu, then **New Box**, **New Note** (on the canvas, clear of everything in the middle of the view; in the outline, after the last placed node; each one step, its words taking the caret), **New Timeline** (on the canvas only) and **New Unsorted Item** (the caret into Unsorted's New item line).
- **The current item** is the one that had the caret when the palette opened: `map-dialogs-store.current`, set as the focus moves inside the page and kept while it is outside (the palette's field). On the canvas the selection stands in: one node is current, several offer the selection's menu (Group into a Box, Type ›, Color ›, Remove). Its commands are its menu's own entries (`components/maps/map-palette.menuToPalette`, in title case), plus Collapse / Expand for a node with children; after each the focus goes back to the item unless the action took it (a popover, a picker, Quick Add, Remove).
- Go to Map › (the open one marked), New Map…, and for the open map Rename / Duplicate / Remove Map…, Drawing › (Canvas, Outline), Zoom to Fit and Zoom to 100% (on the canvas), Collapse All / Expand All (each while it changes something), Copy Map as Text, Save Map Picture, Print Map…, Add Tasks…; Map Types… (Settings › Maps).
- They sit under the **Maps** heading (`CommandCategory` `maps`, first in the palette's order); Go to Tasks and Open Settings under Navigation, as Go to Maps is on `/`.

**Finding items and tasks.** The field reads `Find items, tasks, commands… (> for commands only)`. Typing (not after `>`, not inside a step) lists, under Search Results, what `utils/maps/map-search.searchMaps` finds, through the hook's search (`services/maps/maps-commands.searchMapsCommands`):

- **The items of every map** whose words hold what is typed, case-insensitive, as the Tasks palette finds a title: boxes, items in boxes (collapsed ones too), notes, Unsorted items. A task item is found by its task's title as drawn. Items with no words are left out. The open map's come first, then the other maps' in the tabs' order, each map in the outline's order. Each names its map on the right (`hint`).
- **Then the tasks on no map**, by title, `Task` on the right. A task on a map is listed once, as its item.
- The palette's cap of 20 results holds.
- **Picking an item** opens its map if another is open, then reveals it as Show on map does (`map-dialogs-store.revealNode(…, true)`): its parents unfold, it comes into view, the focus goes there (the line's caret in the outline, the page on the canvas) and it is marked until the next press or key. A box on the canvas takes the selection's ring.
- **Picking a task** opens the task details popup over the map (`ui-store.openEditPopup`).

## Presenting and exporting

- **Collapse all** (top row, `MapFoldAll`) collapses every top-level node that holds others and leaves inner ones as they were; once all is collapsed it reads **Expand all**, which opens every node (`utils/maps/fold-all`). One quiet write, view state, in both drawings. A timeline is left as it is.
- **Copy as text** (`services/maps/map-export.copyMapAsText`, `utils/maps/map-text.mapAsText`): the map's top level in canvas order with a blank line between, Unsorted last under its own heading, two spaces a level; a box a line of its own, an item `- ` (a sequence's `1. `); a kind as `Name: `, For and Against as `+` / `–`; a task `[ ]` / `[x]`; a line a `see also:` line under each item, an arrow a `then:` line under its start, each with the other item's words and its label in brackets. Folds and details are left out; the map's name is not written. The bar says `Copied “name” as text`.
- **Save picture** (`MapExportHost`, mounted by `MapsPage`): the map is drawn light, unfolded and off screen (`MapExportStage`), cloned into an SVG `foreignObject` with the page's stylesheets and the app's font as `data:` URLs (`map-picture`: the font files come in with `?inline`), loaded as a `data:` image, drawn on a canvas at twice its size and downloaded as `<name>.png`. Nothing is fetched and nothing is parsed from a string, so neither build's policy changed ([build-and-csp](build-and-csp.md)).
- **Print / Save as PDF…** (the tab menu, the palette, or the browser's own Print while a map is open): on `beforeprint` a print-only light copy is mounted (`html[data-map-printing]`, the print stylesheet in `MapExport.module.css` hiding the rest) with 12 mm margins. From the canvas it is the whole map on one page, turned landscape when wider than tall; from the outline, the outline as a document (`MapPrintOutline`). Saving a PDF is the print dialog's.

## What is remembered where

- In the data: the maps (with their drawing, collapses and colors) and the types. They are in every export, backup, restore and audit through the table registry.
- In this browser (`localStorage`): the open map (`todo2-maps-open-map`) and each map's pan and zoom (`todo2-maps-view-<mapId>`, written after a 250 ms pause). Never exported.
- In memory: the dialogs, Make a task's and Add tasks' requests, a reveal, the marked item, a zoom asked by the palette, an export request, the current item and the drawing's palette commands (`stores/maps/map-dialogs-store`).

## The boundary

`src/test/architecture/maps-boundary.test.ts` scans every relative import in `src/` outside `src/test/`: static, type-only, side-effect, `export … from`, dynamic (a plain template literal too), CSS `@import`, `composes … from` and `url(…)`, and `?inline` assets. Maps files are `models/maps/`, `utils/maps/`, `data/maps/`, `stores/maps/`, `services/maps/`, `hooks/maps/`, `components/maps/` and `views/MapsPage`.

- **Inbound.** A file outside Maps that imports a Maps file must be listed in `INBOUND_SEAMS` with why. The seams: `App` (the route, the reload, Show on map's provider, the Maps palette and its search), `components/layout/TopBar` (`MapsTopBar`), `data/database` (the two tables), `data/tables` (the registry), `data/import-validation` (the rules) and `components/settings/sections/settings-sections` (the section).
- **Outbound.** A Maps file imports freely from `models/`, `utils/`, `styles/`, `components/shared/` and `routes`. The type icons use the shared icon set as it is (`models/icon`, `shared/icons`, `IconPicker`, `AppIcon`); the eight map glyphs are the last in it. Controls the task side draws too are shared, never copied. Anything else must be listed in `OUTBOUND_ALLOWED` with why: the database (its own tables), the undo store and `undoable`, the replace hold and `replace-data`, the note store's hold, the settings store (undo keys, row dates, the week's start), the task, person, status, tag, status-update and subtask stores, `ui-store`, the task-creation and task-dialog services, the `Command` type, the hooks Add tasks and the kinds editor share, `QuickAddBar`, `RowCheckbox`, the task details' date field (`TypedDateField`, `use-typed-date`, `use-followup-input`'s placeholder) for Dates…, `use-recent-emoji` for the icon picker's Recent, `TaskEditPopupHost`, `task-menu-extras`, `plan-menu`, `AmbienceSky`, `constants` and the two font files.
- An entry with no import behind it fails, so both lists shrink when a crossing goes. A `maps` folder or a `views/Maps…` page the test does not list fails too.
- `components/layout/Sidebar` is the shell, not Maps: it names the Maps route and draws its own map icon, and imports nothing of Maps.
- Other existing files that know Maps without importing it: `routes.ts` (`ROUTE_MAPS`), `stores/ui-store` (`'maps'` among the Settings sections), `components/layout/StoragePill` (its `rail` placement), `scripts/dev-seed.ts` (one sample map), `e2e/fixtures/workspace.ts` (a seeded database declares the two stores), and the tests that pin the schema.

## Removing Maps

No file of the task core changes: none was changed to add Maps, and the task menu's own Plan for day › returns once Maps' provider goes. Done as below, the build and `npm test` pass.

The shared controls Maps uses (`EntityRows`, `EntityIconButton`, `SegmentedControl`) stay: the task side draws them.

The shared icon set keeps the map glyphs (`question`, `option`, `plus`, `minus`, `warning`, `decision`, `idea`, `action`, last in `LINE_ICON_KEYS`, drawn in `shared/icons`): a layout or a tab may have picked one, so they stay, and nothing else needs them gone.

1. **Delete** `src/{models,utils,data,stores,services,hooks,components}/maps/`, `src/views/MapsPage.*`, `src/test/architecture/maps-boundary.test.ts`, the Maps tests (`src/test/{data,stores,utils}/maps/`, `src/test/**/maps-*.test.*`, `src/test/services/map-export.test.ts`) and `e2e/maps-*.spec.ts`. The Neglect map's `task-maps` tests are not Maps'.
2. **`App.tsx`**: the three Maps imports; the lazy `MapsPage`; `MapsCommandPalette`, and `PaletteHost` back to the one `AppCommandPalette` (its `extra` prop, Go to Maps and Go to Tasks go, and the `Command`, `shortcutLabel` and `useNavigate` imports with them); `MapsRoute` and its `<Route>`; `SPACE_ROUTES` and the closing of the panel and History on entering `/maps`, so the screen filter is cleared on every route change again; the `reloadMapsOnReplace` effect; the `<MapsTaskMenu>` wrapper. The `maps` category (`command-registry.CommandCategory`, `CommandPalette`'s order and label) and the palette's `placeholder` prop can stay unused or go.
3. **`routes.ts`**: `ROUTE_MAPS`. **`TopBar.tsx`**: the `MapsTopBar` import and its branch.
4. **`stores/ui-store.ts`**: `'maps'` in `SettingsSectionId` and `SETTINGS_SECTION_IDS`. **`settings-sections.ts`**: its import and entry.
5. **The sidebar**, one of:
   - **Keep it as the shell**, Tasks alone: drop `MapIcon`, the Maps entry and `ROUTE_MAPS` from `Sidebar.tsx`, and Maps from its CSS comment and its test. Nothing else changes.
   - **Or remove it**: delete `Sidebar.*` and its test, take it out of `App.tsx`, put the storage pill and the gear back in `TopBar`'s right zone (the `StoragePill` placement prop may go), and have the tests that find them in the rail find them in the top bar (`history-button`, `top-bar-shell`, `filtered-tasks-panel`, `e2e/storage-pill`, `e2e/purge-notice-top-bar`, `e2e/filter-task-dialog`; the comments in `TallyMarks`, `e2e/top-bar-centre` and `e2e/tally`). The top bar's fold, centring and tally then want a real-browser check.
6. **The data.** `data/database.ts`: the two table fields and their model imports go; v93 stays, and a new step `this.version(94).stores({ maps: null, mapKinds: null })` drops the tables, `CURRENT_DB_VERSION = 94`. `data/tables.ts` and `data/import-validation.ts`: their entries and imports. No `SCHEMA_UPGRADES` entry: an import ignores a v93 file's `maps` and `mapKinds`, which are keys outside the registry.
7. **What pins the schema**: `database-floor-layout` (v94, `940`; add a v93 database opening with the two tables dropped), `database-schema-parity`, `export-data`, `export-roundtrip`, `restore`, `dev-seed` and `settings-modal` drop the Maps parts; `older-reader-refuses-newer` adds a v93 reader refusing v94; `top-bar-shell` loses its `/maps` case. `scripts/dev-seed.ts` loses the map and its kinds (`DEV_SEED_SCHEMA_VERSION = 94`; the file name follows it), `scripts/generate-dev-seed.ts` the map in its summary, and `e2e/fixtures/workspace.ts` the two stores above the floor.
8. **The docs**: this file, [maps-canvas](maps-canvas.md), [maps-lines](maps-lines.md), [maps-objects](maps-objects.md) and [maps-tasks](maps-tasks.md), their Features rows and the Maps parts of `docs/ARCHITECTURE.md`, the Maps rows of the layer tables, the Maps lines in the feature files that name it, and `CHANGELOG.md`. The gate's branch list in `.github/workflows/deploy.yml` names the Maps branch; it goes in a change of its own.