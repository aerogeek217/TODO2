# Command palette

`Ctrl+K` opens one palette, `components/overlays/CommandPalette`, in both spaces (desktop only; lazy-loaded). `App.tsx`'s `PaletteHost` gives it its commands and its search by space:

- **Off `/maps`** (`AppCommandPalette`): the registry's commands (`services/command-registry.createCommands`), then **Go to Maps**, and its task search (`searchDynamicCommands`). It is mounted only while it shows, so the shell subscribes to no task, person or selection; the list is rebuilt as the selection, tasks, people, assignments, statuses, layouts, the theme and the shortcut overrides change, and a command reads the stores when it runs.
- **On `/maps`** (`MapsCommandPalette`): Maps' commands, then **Go to Tasks** and **Open Settings**, and its search over the maps' items and the tasks on no map ([On the Maps side](#on-the-maps-side)). Its field says items too (the `placeholder` prop); elsewhere it reads `Find tasks, commands… (> for commands only)`.

## The frame and its keys

It is drawn on the shared `DialogFrame`: the overlay tier, anchored 10vh from the top, Esc from anywhere in it, a backdrop press, Tab kept inside, the focus given back where it was. Rows are grouped by category under headings; a row shows its matched letters highlighted (every word's), a `hint` on the right, and its shortcut. Pointing at a row makes it active; ↑ ↓ move (stopping at the ends), Enter runs the active row, Esc closes. `No matching results` shows when nothing matches. The footer reads `↑↓ Navigate`, `Enter Select`, `Esc Close` and `> Commands only`.

Running a command first puts the focus back on what had it before the palette, so a dialog it opens at once (a task result selects the task and opens the editor) gives the focus back there when it closes.

## Steps

A command with a `step` (`Go to Layout ›`: a `›` at its row's end, `aria-haspopup`) opens its leaves in the same palette:

- A breadcrumb before the field (`Go to Layout ›`, `data-testid="command-palette-crumb"`, the field's `aria-describedby`); the field emptied, its placeholder `Type to filter…`, filtering the step's leaves by name (Fuse); a step's `group`s as headings (Add Widget ›'s Tasks / Insights); the leaf in use marked `Current`.
- Backspace in the empty field and Esc each go back one step, with the query and the step row as they were, the step row active; Esc at the top closes. The footer's last two give way to `Backspace or Esc Back`.
- The field keeps the focus while stepping (a row's press doesn't take it); the focus goes back to its owner only when a leaf runs or the palette closes.

## What a query finds

- **Commands** are matched loosely with Fuse over their names and categories (inside a step, names only): the typed letters need only appear in order, near enough. A one-word query is matched as typed; with several words each word must match on its own, in any order, and a command ranks by the sum of its one-word scores.
- **Leaves inside steps.** At rest the top level lists the step commands, not their leaves. A query reaches into the steps: each leaf is listed by its path (`Go to Layout › Planning`), found when each word matches its own name or its step's (each counting where it matches better) and at least one its own, so `layout` finds the step, not every leaf; scored and highlighted on the path.
- **Search results** come from the space's search, unless the query starts with `>` (commands only) or a step is open. They hold what was typed, case-insensitive. At most 20 are listed.

## The order

With a query typed at the top level (not after `>`, not inside a step) the rows are ordered by how their shown name holds the query (`components/overlays/palette-order`):

1. The query starts a word in the name (`tent` in `Tents`, `Pack the tents`, `Go to Layout › Tent Plans`). A word starts at the name's start or after any character that is not a letter or digit.
2. The query is in the name, but only inside a word (`tent` in `Contents`).
3. The name matches only loosely (`tent` in `Copy Map as Text`).

The query is compared as one phrase, ignoring case, runs of spaces as one: `copy map` is in `Copy Map as Text`, `clear filters` is not in `Clear All Filters` (that one is found loosely).

- **Inside a group** the rows go by that order; rows that tie keep the search's order.
- **The groups** keep their headings and go by their best row; groups that tie keep the usual order: Maps, Navigation, Layouts, Tasks, Bulk Actions, Filters, Search Results. So `tent` puts the item Tents above Copy Map as Text, and a task titled with the word typed goes above a command that matches the word loosely; a command typed by its name (`copy map`, `keyboard shortcuts`) stays on top, ahead of a result that holds the same words, since its group comes first in the usual order.
- **Only the order changes**: which rows show, and the cap of 20 results (the first 20 the search finds), are the search's.
- **Unchanged**: an empty query (the commands as listed), the `>` mode (commands in their usual order) and an open step (its rows in its own order).

The top row is active when the palette opens and whenever the query changes, so Enter runs it. The search runs in the same render as the commands, so results never arrive after them. A row picked with an arrow key stays active when the rows change under the same query (a task or item read again as the stores change); a new query starts again at the top.

## On the Maps side

On `/maps` the commands are `services/maps/maps-commands.createMapsCommands` (through `hooks/maps/use-maps-commands`):

- First the open drawing's own (`map-dialogs-store.paletteSource`, registered by `hooks/maps/use-map-palette`): on the Canvas a selected line's menu, else the current item's menu, then **New Box** and **New Note** (on the canvas, clear of everything mid-view; in the outline, after the last placed node; the new one's words taking the caret), **New Timeline** (canvas only) and **New Unsorted Item** (the caret in Unsorted's New item line, the strip opened).
- **The current item** had the caret when the palette opened (`map-dialogs-store.current`, kept while the focus is in the palette's field). On the canvas the selection stands in: one node is current, several offer the selection's menu, as do several items selected in one box, note or Unsorted. Its commands are its menu's own entries (`components/maps/map-palette.menuToPalette`, in title case), plus Collapse / Expand for a node with children; after each the focus goes back to the item (on the canvas, to the page for a selection or a line) unless the action took it (a popover, a picker, Quick Add, Group into a box, Remove).
- Go to Map › (the open one marked), New Map…, and for the open map Map Name, Icon and Color…, Duplicate Map…, Remove Map…, Drawing › (Canvas, Outline), Zoom to Fit and Zoom to 100% (on the canvas), Collapse All / Expand All (each while it changes something), Copy Map as Text, Save Map Picture, Print Map…, Add Tasks…; Map Types… (Settings › Maps). Copy and Save are offered for an empty map too, which copies nothing.
- They sit under the **Maps** heading (`CommandCategory` `maps`, first in the usual order); Go to Tasks and Open Settings under Navigation, as Go to Maps is on the Tasks side.

**Finding items and tasks.** The field reads `Find items, tasks, commands… (> for commands only)`. Typing (not after `>`, not inside a step) lists, under Search Results, what `utils/maps/map-search.searchMaps` finds, through the hook's search (`services/maps/maps-commands.searchMapsCommands`):

- **The items and named canvas objects of every map** (charts, boards, timelines alongside boxes, notes, and items) whose words hold what is typed, case-insensitive (collapsed ones too; a task item by its task's title; none with no words): the open map's first, then the others' in the tabs' order, each naming its map (and for objects, kind and source context) on the right (`hint`).
- **Then the tasks on no map**, by title, `Task` on the right. A task on a map is listed once, as its item.
- **Picking an item or object** opens its map if another is open (switching from Outline to Canvas and clearing incompatible Focus for canvas objects), then reveals it as Show on map does ([maps-tasks](maps-tasks.md#show-on-map), `map-dialogs-store.revealNode(…, true)`): its parents unfold, it comes into view, the focus goes there (the line's caret in the outline, the page on the canvas) and it is marked until the next press or key. A box or canvas object takes the selection/highlight ring.
- **Picking a task** opens the task details popup over the map (`ui-store.openEditPopup`).
