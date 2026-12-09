# Maps: items that are tasks

How an item of a map is a task: what it reads from the task side, the sync that keeps the two true, Make a task, Add tasks, and the task menu’s Show on map. The rest of Maps — the data, the drawings, undo, the boundary — is in [maps](maps.md) and [maps-canvas](maps-canvas.md).

## A task item

An item with `taskId` is that task, drawn by both drawings with the task's title and its open or done square, nothing more (`components/maps/map-task`).

- **What is read from the task side.** `useTaskIndex` reads `todo-store`'s `todos` and `loaded`; the title and done state are the task's, read as they are drawn. Until the tasks are read, an item draws its own words with its square unchecked and still. A done task stays on the map checked and struck through.
- **The square** is the app's `RowCheckbox` (`MapTaskSquare`) calling `toggleComplete(id)` for that task alone, so the workspace's selection never widens it. **A click on the words** opens the task details popup (`ui-store.openEditPopup`); its words are not typed in place. On a task line Space ticks it, F2 or Ctrl+Enter opens it, Enter adds a line below and Backspace joins nothing.
- **Its notes** are the task's own: its notes glyph, Notes… and Shift+Enter open the app's own notes popover (`components/task/TaskNotePopover`, imported as it is: the task's Status line and its Markdown notes), on the Canvas and in the Outline. A plain item's notes stay in Maps' own popover.
- **The page loads what the popup needs** (`hooks/maps/use-map-tasks.useMapTaskSync`): every task (`ensureAllLoaded`), status updates, checklists and the people and tag joins, as the workspace page does. `MapsPage` mounts its own `TaskEditPopupHost`; the workspace's stays where it is.
- **The sync** (`maps-store.syncTasks`, once both are read and whenever either changes): a task item's words are made a copy of its title, so they outlive the task; a task that is gone (deleted, purged, replaced by an import) is let go and its item stays a plain item with the same words — taken back by the same item if the task returns while the page runs (its delete undone); a task held twice keeps its first place (`oneTaskPlace`). These are writes of no step.
- **Its guards.** It does nothing before the maps are read, while a data replace holds writes, or from the start of a replace until the maps are read again: the tasks may be the new data's while the maps are still the old. A replace that fails before writing never reaches Maps' reload; the sync comes back on when the note store's hold on the replace is released (`note-store.replaceHolds`), which spans the whole replace.
- **One place.** A task sits in one place on one map: making an item that task, or adding it elsewhere, lets every other item holding it go, on any map, in the same step.
- **Make a task** (an item's menu): `MapMakeTask` opens the app's `QuickAddBar` on the item's words. Enter makes the task (`services/maps/map-tasks.makeTaskFromItem`: `services/task-draft.draftFromResolved` with the people, statuses, tags and default status, then `services/create-task.createTaskFromDraft`), its notes the item's, and the item becomes it. Both are one undo group (`runGroup`); the map changed meanwhile aborts the group and the task goes again. The screen filter gives no defaults here. Tab (Details) makes it and opens it.
- **Add tasks…** (a part's menu, a tab's menu, the canvas menu's Add tasks here…, the palette): `MapAddTasks`, a centered dialog with the top bar's filter field (`useExpressionField`, its `@ # ! /` popup placed by `useNlpPopupAnchor`) listing what the filter matches (`services/task-dialog.resolveTaskDialog`, a `predicate` source). Rows select as list rows do; Enter adds them, as one step, where the dialog was opened from (Unsorted, a part, a spot on the canvas). A row already on a map names it; adding moves it.
- **Remove** takes an item off the map; its task stays in Tasks. There is no "not a task" action.
- **Imports.** A replace keeps every id, so the links come back. An append import gives its tasks new ids and brings no maps, so no item ends up on another task.

## Show on map

`components/maps/MapsTaskMenu` (mounted round the shell by `App.tsx`, off on a phone) supplies the task menu's surface entries (`TaskMenuExtrasContext`). For a task on a map it adds **Show on map**, noting the map's name. Those entries take the place of the menu's own Plan for day ›, so the provider gives Plan for day › back first (`task/plan-menu.planForDayEntries`, the same call with today).

- Which tasks sit on a map: the store's maps once read; before that, a copy `mapRepository.getAll` reads at each route change, so the Tasks side never loads the Maps store.
- Choosing it navigates to `/maps` with the item in the navigation's state. Arriving opens the map, and the drawing unfolds the item's parents, brings it into view, takes the focus there and marks it until the next press or key (`map-dialogs-store.revealNode`). A navigation cancelled at an editor's question never arrives.
- A Planner row's menu has no Show on map: the Planner's provider is nearer and supplies its own entries.
