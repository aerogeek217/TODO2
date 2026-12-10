# Maps: dates and objects on the map

An item or a box of a map can have dates, a **timeline** is an object placed on the Canvas that draws them, and a box can be **shown as a table**. The rest of Maps — the data, the outline, undo, the boundary — is in [maps](maps.md); the canvas itself in [maps-canvas](maps-canvas.md).

## Dates

- **What is stored.** A node has an optional `start` and `end` (`models/maps/map-doc.MapNode`), each a calendar day as `YYYY-MM-DD` (`utils/date.dayKey`), so it reads the same in every time zone and goes through the JSON export as it is. One date alone is a start; an end is only stored after its start (`utils/maps/map-dates.normalDates`: an end before its start swaps with it, an end on the start's day is dropped). No schema step: the fields are optional.
- **The read and the import** (`data/maps/map-rules`): a value that is not a real day is dropped (`date dropped`), an end before its start is swapped (`dates swapped`), a task item's own dates are dropped (`dates of a task item dropped`).
- **A task item has no dates of its own.** Its dates are its task's, read as its title is: its planned day (`doDate`) to its due date (`dueDate`); one of them alone is a single day (`map-dates.taskDates`). Making an item a task drops its own dates (`map-edits.setNodeTask`). Its menu has no Dates…: they are set in the task details, which a double-click on its words opens.
- **Dates…** is in the menu of an item (in a box, a note, an Unsorted item) and of a box, after the details entry, with the app's calendar icon, on the Canvas and in the Outline, and in the palette for the current item (`map-item-menu.itemMenuEntries`); on the Canvas also on the selection bar of one box or note and on the item's bar, never for a task item.
- **Several items selected** get one popover (from their bar or menu: [maps-selection](maps-selection.md#several-items)): each field shows the date they share, else nothing, and sets it on those that are not tasks, each keeping its other date (`Set the start of 3 items`, `Cleared the dates of 3 items`).
- **The popover** (`components/maps/MapDatesPopover`) is the details popover's shell, under the line (a box's: under its title). **Start** and **End** are the task details' own date field, imported as it is (`components/task/TypedDateField` with `use-typed-date`: typed `1/18`, `fri`, `2w`, or picked from the calendar; at rest the day's words, how far it is under it). It opens with the caret in Start; Tab goes from Start to End (Shift+Tab back), past each field's ×. A field is written when it is left (⏎ and Tab leave it, Esc puts it back), and however the popover closes, a field typed in and not yet left is written too. **Clear dates** at its foot (off while there are none) clears both and closes. Each change is one undo step: `Set the dates of “…”`, `Cleared the dates of “…”` (`maps-store.setNodeDates`).
- **The date mark** (`components/maps/MapDateMark`): after the words of a dated item, note or box title on the Canvas, in Unsorted and in the Outline, the app's calendar icon and its dates in the user's row-date words (Settings' row dates, `utils/date.formatRowDate` through `map-dates.rowDates`: `Today`, `Thu`, `12/29`; a range numeric at both ends, `12/09 – 12/22`), quiet, never wrapping apart, dropping under the words when there is no room beside them; its tooltip has them in full. A click opens Dates… (it never types, selects or drags). A task item's mark is its task's dates, quieter, colored by its due date as a task row's is (the deadline color inside Settings' due-soon range, bold over the late tint once past; a done task's quiet whatever its due date), and its click opens the task as a double-click on its words does. It is not drawn in a table's or a timeline's rows. It belongs to its thing, so is measured with it (a box grown by it pushes its neighbors), and Save picture and Print draw it. Copy as text writes no dates.

## The timeline

A timeline is a node with the role `timeline` (`MapNodeRole`): always at the top level with a place (`at`), holding nothing, with `text` (its name), `folded`, and an optional `shows` (`{ parts, loose }`: the top-level boxes it shows by id, and the notes or not; absent, every box and the notes). Being a node, placing, the drag, the push, Remove, undo, Duplicate map and the exports come from what exists.

**What the read keeps** (`map-rules`): a timeline with a parent goes to the top, one without a place is placed at the origin, a node that sat in one goes to Unsorted (its place dropped), what only items and boxes have (type, color, details, task, numbering, dates, width, form, columns, cells) is dropped, a line touching one is dropped, a `shows` that does not read is reset and a box id that names no top-level box is dropped. A node that is not a timeline has no `shows`.

**Every reader of roles treats it on purpose:**

- `utils/maps/outline.outlineTop` leaves it out, so the Outline, its edits and reading order, Copy as text (`map-text`), the palette's search (`map-search`), `placeAfter` and Group into a box never see it; `timelinesOf` lists the timelines for the canvas.
- `map-links.checkLink` refuses it as a line's end (`timeline`); it carries no `data-map-node`, so it shows no handles, and a line pointed or let go on it (`link-anchors.dropTargetAt` names it) says `A line can’t end on a timeline.`
- `map-edits`: nothing is added or moved into it, it never moves into a box or Unsorted, and it stays a timeline (`setNodeRole`, `setNodeKind`, `setNodesColor`, `setNodeTask`, `setNodeDates` leave it).
- `fold-all`: Collapse all and Expand all leave it alone (it holds nothing, and Expand all does not open a collapsed one).

### Making and removing one

- **New timeline here** in the canvas background's menu, beside New box here and New note here; the tool palette's **Timeline** (T: [maps-canvas](maps-canvas.md#the-tool-palette)); **New Timeline** in the palette from the Canvas (a free spot in the middle of the view, as New Box). It is named `Timeline` with its name selected, so typing renames it; left blank it keeps `Timeline`. One step (`maps-store.addTimeline`), quiet as a new box is.
- Its name is typed in place as a box's title is (a double-click, Enter, or a click on it once selected); Enter, Tab or Esc leaves it, Ctrl+↑ ↓ collapse and expand it, Ctrl+Shift+Backspace removes it.
- **Its menu** (right-click its header or body, or Shift+F10 in its name): **Boxes shown ›**, a check row per top-level box by its title (`Box` when it has none; `No boxes yet`, off, when the map has neither boxes nor notes), then **Notes** when the map has any (each toggle one step, `Changed what “…” shows`; every box on is stored as no list, so a box made later shows too; `map-edits.setTimelineShown`), and **Remove** (the object alone; one step); with Collapse / Expand in the palette. Its selection bar has Boxes shown and Remove. Several timelines on one map are fine.

### What it draws

`components/maps/CanvasTimeline`, inside the canvas's box look (`MapCanvas.module.css`):

- A header as a box's: the chevron, the calendar icon, its name. Collapsed, the header alone.
- **Rows** (`utils/maps/map-timeline.timelineGroups`): for each box it shows, in reading order, the dated items under it in the outline's order, collapsed ones too, grouped under a quiet line naming the box — a sub-box is a group of its own (`Packing › Tents`), and items after it are the box's again; an untitled box's group reads `Box`, an untitled item's row `Item`; then `Notes` (each note and the items under it). Items with no dates are not listed; Unsorted is not shown. A row shows its number in a sequence, the item's type glyph (or a dot; a task's square in the dot's place, its type after it), and its words cut with an ellipsis (the app's tooltip has them whole).
- **The axis** (`timelineAxis`): from the start of the week (`Settings › weekStartsOn`) of the earliest date to the end of the latest's week, rows and the boxes' own dates alike, at least six weeks. A week is 44 px while the axis fits in about 720 px (up to 16 weeks); longer ranges compress, down to 8 px a week, so the box never grows absurdly wide. Months are named where they start, each week is ticked (its day written when the week is at least 26 px), and today is an accent line when it is on the axis.
- **Marks** (`placeOnAxis`): a bar from start to end (the end day included), a diamond for a single day, in the item's color (its own, else its type's, else neutral) — the Canvas's rule for notes and boxes. A box with dates of its own draws them as a thin bracket on its first group line (a single day: a short tick without end grips); a box with dates and no dated items still has its line.
- With nothing dated to show: `No dated items`.
- It updates as dates, words, types, colors, order or the tasks' dates change: the canvas's context carries each node's dates (`CanvasState.dates`).

### Behavior

- **Dragging a mark** (`TimelineBody`): a bar dragged moves both its dates, either end (a 7px target, cursor `ew-resize`) moves that date, never past the other (onto it: one day), a diamond moves as a point; a box's bracket is dragged the same way. Days are whole (`map-timeline.draggedDates`, `daysDragged`). While dragged, the mark alone is drawn moved, ringed (a bracket drawn in the accent); the axis keeps its scale until it is let go. Let go, it is one step (`Set the dates of “…”`); Esc mid-drag puts it back. A press on a mark never takes the timeline, a selection or a pan. A task item's bar is look-only, its tooltip `The task’s dates · …`.
- **Pointing at a row** lights its item where it sits (or the box it is collapsed into), as a lit line's end is drawn (`data-timeline-lit`, styled with `data-link-end`); the row takes the stack's hover and its mark the accent ring.
- **A click on a row's words** reveals the item (`map-dialogs-store.revealNode`: into view and marked); a task's, double-clicked (its words or label, not its square), opens the task details. **A right-click on a row** opens that item's own menu (Dates… at hand).
- **On the canvas** it is placed, dragged by its header, pushed and settled as a box is (`settleCanvas`), measured as a box is. It is selected as a box is (a click, the selection box, Ctrl+A) and moves with the selection; a press on its body takes the timeline, as its header does. A drag never takes it into a box or Unsorted, and nothing is dropped into it: a note dropped on it is moved off it.
- **Save picture and Print** from the Canvas draw it as it is, light (`MapExportStage` draws the timelines beside the boxes and notes; Expand all leaves a collapsed one so).

## A box shown as a table

A table is a form a box takes on the Canvas (stored as `form: 'grid'`), not a drawing of the whole map and not an object of its own (`utils/maps/map-grid`, `components/maps/CanvasGrid`).

**What is stored** (`models/maps/map-doc`), all optional, no schema step: a box's `form: 'grid'` (absent: its stacked list), its added `columns` (`{ id, name }[]`, in order; ids `c1`, `c2`, … unique in the map) and an item's `cells` (text by column id; a blank cell is not stored). A box going back to its list keeps its columns and its items' cells. A cell travels with its item to another box; where no column has its id it is not drawn. An item made of a box (Make it a note) loses its form, its columns and their cells (`map-edits.setNodeRole`).

**The read and the import** (`data/maps/map-rules`): a form that is not `grid` is dropped (`form dropped`), a form or columns on anything but a box (`table of an item dropped`), a column that does not read or is past `MAP_COLUMN_LIMIT` (`column dropped`), a column id another box already has (`repeated column dropped`), a cell that is not text (`cell dropped`) and a cell under a column no box of the map has (`cell without a column dropped`); a blank column name becomes `Column`, a long one or a long cell is cut. A timeline has no cells.

**Show as ›** List / Table is in a box's menu on the Canvas after Color, the current form checked, and in the palette for the box that has the caret; one step each (`Showed “…” as a table`, `Showed “…” as a list`). It is offered on a box drawn as a stacked list or shown as a table: not on a question drawn side by side, nor on a box inside a table. The Outline has no Show as.

### What it draws

Inside the box's frame, under its title (the box as wide as the table needs; collapsed, the title alone):

- **A header row**: Item, Start, End, the added columns, then a quiet **+** (tooltip "Add a column") that adds one named `Column` with its name selected, so typing names it; left blank it stays `Column`. A box has at most 50 added columns (`MAP_COLUMN_LIMIT`); past that the + adds none. An added column's header is its menu's target — a click anywhere on it, its small chevron, or a right-click — and a double-click renames it in place. Naming one, Enter, Tab or a click elsewhere keeps the name and Esc drops it, the focus back on the page. The menu: **Rename**, **Move left**, **Move right** (off at the ends), **Remove** (its cells go in the same step: `Removed column “…” from “…”`). Item, Start and End have no menu. Adding, renaming and moving are quiet steps.
- **A row per item** in reading order (`gridGroups`), the Item cell showing what the list shows: the step number, the type's icon (a task's square before it, in the dot's place), the words, the details glyph, a collapsed count. Items inside items are rows indented under theirs and collapse as in the list. A box inside the table is a heading row across it with its items under it, its own form ignored. Words stay on one line, cut with an ellipsis.
- **Start / End** show each of the item's dates in the user's row-date words (`map-dates.rowDay`; unlike the date mark, a range is not written numeric). A task item's are its task's, drawn quieter and read-only (the not-allowed cursor, tooltip `The task’s dates`). A click on a task's Item cell puts the caret in its words, as a plain item's; a double-click opens the task.
- **Added columns** are plain text cells.

### Keys

- A click selects a cell (the app's focus ring, inside its edge); typing replaces its value; Enter, F2 or a double-click edits it in place; arrows move between cells when not editing (typing that replaced a cell commits and moves on an arrow); Tab / Shift+Tab move right / left; Enter commits and moves down; Esc puts the value back (on a selected cell, it gives the focus back to the page); Delete or Backspace clears a selected cell; Shift+F10 opens the item's menu; Ctrl+Z undoes from a selected cell.
- A date cell takes what Dates… takes (`2w`, `fri`, `1/18`, `Jan 18`: `utils/followup.parseFollowupInput`, a day typed without a year read as its next one) under the same rules (`map-dates.normalDates`), as one `Set the dates of “…”` step. One that does not read stays open and marked (tooltip `Try 2w, fri, 1/18 or Jan 18`) until it reads or Esc; left by a click elsewhere, its value is put back.
- A committed text cell is one quiet step (`Edited a cell of “…”`), merged with the next commit to the same cell. Unchanged text writes nothing.
- **The Item cell** is the item's words with the list's keys (Enter makes the next item, a new row; collapse, move, details and remove keep theirs), except Tab, which moves to Start (Shift+Tab stays: it is the first column; in a heading row Tab does nothing).

### On the canvas

- The table is the box's stack for a drag: each child of the box and its rows is one group, so items are dragged in, out and within by their Item cell as in a list, and a node dropped on a heading row goes to the end of that box. A dragged item takes its cells. A drop lands among the box's own children, never between the rows of a box inside it.
- A row is its item everywhere: a right-click on any cell opens the item's menu (on a selected row, the selection's); pointing at it lights the item's lines; a line made by pointing or dragging lands on the item over any cell, its end at the Item cell (`link-anchors` ends the words where the ellipsis cuts them). Reveal from the palette and from a timeline row, Show on map and Dates… find the Item cell.
- Collapse, the drag by the header, the push and the selection are the box's as before.
- Rows are selected together as a box's items are ([maps-selection](maps-selection.md#several-items)): Ctrl- or Shift-click on the Item cell, Shift+↑ / ↓ in its words; a selected row is filled across its cells. A click on another cell selects the cell and lets go of the rows; with rows selected, Tab and Shift+Tab indent and outdent them instead of moving across cells.

### Elsewhere

In the Outline a box shown as a table is its list (no cells); Copy as text, the palette's search and the timeline read no cells. Save picture and Print draw the table as the Canvas does, light, without its controls: no column chevron, no Add a column, no collapse chevron (`data-map-control`).
