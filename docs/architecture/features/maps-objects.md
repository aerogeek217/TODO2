# Maps: dates and objects on the map

An item or a box of a map can have dates, and a **timeline** is an object placed on the Canvas that draws them. A **chart** is an object that draws a table's rows as dots, and a **board** one that draws them as cards in lanes. A box shown as a table, whose Start and End columns are these dates, is in [maps-tables](maps-tables.md). The rest of Maps — the data, the outline, undo, the boundary — is in [maps](maps.md); the canvas itself in [maps-canvas](maps-canvas.md).

## Dates

- **What is stored.** A node has an optional `start` and `end` (`models/maps/map-doc.MapNode`), each a calendar day as `YYYY-MM-DD` (`utils/date.dayKey`), so it reads the same in every time zone and goes through the JSON export as it is. One date alone is a start; an end is only stored after its start (`utils/maps/map-dates.normalDates`: an end before its start swaps with it, an end on the start's day is dropped). No schema step: the fields are optional.
- **The read and the import** (`data/maps/map-rules`): a value that is not a real day is dropped (`date dropped`), an end before its start is swapped (`dates swapped`), a task item's own dates are dropped (`dates of a task item dropped`).
- **A task item has no dates of its own.** Its dates are its task's, read as its title is: its planned day (`doDate`) to its due date (`dueDate`); one of them alone is a single day (`map-dates.taskDates`). Making an item a task drops its own dates (`map-edits.setNodeTask`). Its menu has no Dates…: they are set in the task details, which a double-click on its words opens.
- **Dates…** is in the menu of an item (in a box, a note, an Unsorted item) and of a box, after the details entry, with the app's calendar icon, on the Canvas and in the Outline, and in the palette for the current item (`map-item-menu.itemMenuEntries`); on the Canvas also on the selection bar of one box or note and on the item's bar, never for a task item.
- **Several items selected** get one popover (from their bar or menu: [maps-selection](maps-selection.md#several-items)): each field shows the date they share, else nothing, and sets it on those that are not tasks, each keeping its other date (`Set the start of 3 items`, `Cleared the dates of 3 items`).
- **The popover** (`components/maps/MapDatesPopover`) is the details popover's shell, under the line (a box's: under its title). **Start** and **End** are the task details' own date field, imported as it is (`components/task/TypedDateField` with `use-typed-date`: typed `1/18`, `fri`, `2w`, or picked from the calendar; at rest the day's words, how far it is under it). It opens with the caret in Start; Tab goes from Start to End (Shift+Tab back), past each field's ×. A field is written when it is left (⏎ and Tab leave it, Esc puts it back), and however the popover closes, a field typed in and not yet left is written too. **Clear dates** at its foot (off while there are none) clears both and closes. Each change is one undo step: `Set the dates of “…”`, `Cleared the dates of “…”` (`maps-store.setNodeDates`).
- **The date mark** (`components/maps/MapDateMark`): after the words of a dated item, note or box title on the Canvas, in Unsorted and in the Outline, the app's calendar icon and its dates in the user's row-date words (Settings' row dates, `utils/date.formatRowDate` through `map-dates.rowDates`: `Today`, `Thu`, `12/29`; a range numeric at both ends, `12/09 – 12/22`), quiet, never wrapping apart, dropping under the words when there is no room beside them; its tooltip has them in full. A click opens Dates… (it never types, selects or drags). A task item's mark is its task's dates, quieter, colored by its due date as a task row's is (the deadline color inside Settings' due-soon range, bold over the late tint once past; a done task's quiet whatever its due date), and its click opens the task as a double-click on its words does. It is not drawn in a table's or a timeline's rows. It belongs to its thing, so is measured with it (a box grown by it pushes its neighbors), and Save picture and Print draw it. Copy as text writes no dates.

## The timeline

A timeline is a node with the role `timeline` (`MapNodeRole`), one of the map's three objects (`map-doc.isMapObjectRole`; the others are [the chart](#the-chart) and [the board](#the-board)): always at the top level with a place (`at`), holding nothing, with `text` (its name), `folded`, and an optional `shows` (`{ parts, loose }`: the top-level boxes it shows by id, and the notes or not; absent, every box and the notes). Being a node, placing, the drag, the push, Remove, undo, Duplicate map and the exports come from what exists.

**What the read keeps** (`map-rules`): a timeline with a parent goes to the top, one without a place is placed at the origin, a node that sat in one goes to Unsorted (its place dropped), what only items and boxes have (type, color, details, task, numbering, dates, width, form, columns, cells) is dropped, a line touching one is dropped, a `shows` that does not read is reset and a box id that names no top-level box is dropped. A node that is not a timeline has no `shows`.

**Every reader of roles treats it on purpose:**

- `utils/maps/outline.outlineTop` leaves it out, so the Outline, its edits and reading order, Copy as text (`map-text`), the palette's search (`map-search`), `placeAfter` and Group into a box never see it; `objectsOf` lists the objects for the canvas.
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
- **Save picture and Print** from the Canvas draw it as it is, light (`MapExportStage` draws the objects beside the boxes and notes; Expand all leaves a collapsed one so).

## The chart

A chart is a node with the role `chart`: an object as a timeline is. What [The timeline](#the-timeline) says of a timeline as a node holds for it: at the top level with a place, holding nothing; the read moves it to the top, places it, empties it and drops what only items and boxes have and any line touching it; and every reader of roles treats it as it treats a timeline (a line pointed at it says `A line can’t end on a chart.`). It has `text` (its name), `folded`, `reads` (the id of the box whose table it draws) and `chart` (`MapChart`): `x` and `y`, the columns drawn across and up; `colorBy`, the column that colors the dots; `bands` (`{ x, y }`, how many each way); `shadeBy`, the column that shades the bands; `corners`, four names. All are optional, and a chart with nothing picked is a sound one.

**What the read keeps** (`map-rules.repairReaders`, `pickChart`): a `reads` that names no box is dropped (`chart’s table dropped`), and so is a column id that names no column of that box (`chart’s column dropped`), bands that are not two whole numbers from 2 to 12 (`MAP_CHART_BANDS_MIN`, `MAP_CHART_BANDS_MAX`; `chart’s bands dropped`) and a corner that is no name (each is trimmed and cut to 60 characters); `reads` or `chart` on a node that is no chart is dropped (`chart’s settings dropped`).

**It reads a box only while that box is shown as a table** (`utils/maps/map-tables.readTable`). Shown as a list again, or removed, the box leaves the chart waiting with its picks kept, so undo or Show as › Table brings the plot back. Duplicate map keeps ids, so the copy's chart reads the copy's table.

### Making one and its picks

- **New chart here** in the canvas background's menu, the tool palette's **Chart** (C), **New Chart** in the palette. It is named `Chart`, its name selected. On a map with exactly one table it reads that table and its first two columns of numbers, across and up (`map-chart.chartDefaults`); otherwise nothing yet. One step (`maps-store.addChart`), quiet as a new box is. Its name, Collapse and Remove are a timeline's.
- **Its menu** (right-click its header or body, Shift+F10 in its name, the quiet … button on its title bar) and **its selection bar** hold the same six picks, each a list with the choice checked (`components/maps/map-chart-menu`); the menu's row names the choice beside it:
  - **Table ›**: the map's boxes shown as tables, in reading order, by title (`Box` when it has none; `No tables yet`, off). A box inside a table is a row of it, never listed. Picking another table drops the four column picks and takes that table's first two columns of numbers; bands and corner names stay (`chart-edits.setChartTable`).
  - **Across ›** and **Up ›**: the table's columns that have options or show a number in some row (`map-chart.axisColumns`); off until a table is picked.
  - **Color by ›**: **Box**, then the columns that have colors.
  - **Bands ›**: None, 2 by 2, 3 by 3, 4 by 4, 5 by 5, and **Other…**, which opens `MapChartBandsPopover` under the bar's button (else under the title bar): **Across** and **Up**, whole numbers from 2 to 12. Enter, or a press elsewhere, keeps them; Esc drops them; a count that does not read marks its field and keeps the popover open. Other… is checked, with the count beside it, when the bands are none of the four.
  - **Shade by ›**: None, then only the columns that can shade (below); off until there are bands.
  - then **Remove**.
- Each pick is one step, named in the store's words (`Changed the table of “…”`, `Changed what “…” draws across`, `… draws up`, `Changed what colors “…”`, `Changed what shades “…”`, `Set the bands of “…”`, `Removed the bands of “…”`, `Named a corner of “…”`; `maps-store.setChartTable`, `setChartColumn`, `setChartBands`, `setChartCorner` over `utils/maps/chart-edits`). A pick of what is already picked is no step.

### What it draws

`components/maps/CanvasChart` over `map-chart.readChart` (pure) and `placeDots`, inside the canvas's box look; marks are SVG, words HTML. The plot is 420 by 300 canvas units (`CHART_PLOT`): a chart has no width of its own and no width grip.

- **A header** as a timeline's: the chevron, the app's scatter icon, its name, the … button. Collapsed, the header alone.
- **An axis** is a column. One with options has a place per option, in the list's order. Any other is read as numbers (a formula's results included), from its lowest to its highest among the table's item rows with room at each end — half a unit for whole numbers, so 1 to 5 is drawn from 0.5 to 5.5 — and ticked at round numbers (1, 2 or 5 times a power of ten). Each axis is named beside the plot.
- **A dot** for each item row with a value in both columns (a box's heading row is no dot; a row whose option is not on the list has none), its words beside it, cut with an ellipsis (the app's tooltip has them whole; a task item's are its task's title). The words go to the dot's right, or to its left where the right would run out of the plot or cover another dot. Rows on one spot are stacked down it, 14 units apart and centered on it, so their words read as a list.
- **Color by.** A column: each dot the color its row's cell has there (`map-colors.cellColor`). Box: the nearest box around the row that has a color of its own, the table's included. A dot with neither is neutral.
- **Bands** are dashed lines that cut a number axis into equal parts of the axis as drawn (five over 1 to 5 are centered on 1 to 5); an axis of options has a band per option, whatever the count asked for.
- **Shade by** fills each cell of the bands with a color, from a column that has colors and a column formula that names only the two axes' columns. The formula is worked out at the cell's middle — each axis's column reading the value at the middle of its band (on an axis of options, the number its option is) — and the result is colored as a cell of that column would be: the first rule it meets, or its place on the scale; a result meeting no rule leaves the cell clear (`map-chart.shadeColumns`, `map-colors.columnColorer`). Changing an axis so the column no longer qualifies drops the pick in the same step.
- **Corner names.** At 2 by 2, each corner has a name typed in place: a click on it (an unnamed one shows `Name`, quiet, while the chart is pointed at or selected) opens a field there; Enter or leaving keeps it, Esc drops it. Names are kept at other counts and not drawn.
- **A key** under the plot when there is something to tell apart: what colors the dots (a column's rules or scale, or the boxes when the rows are in more than one), then what shades the bands.
- **With no plot**, one quiet line with the pick it waits for in it: `Pick a table…` (or `No table on this map`); `Across: pick a column…` and `Up: pick a column…` (or `No column of numbers or options in …`); `No row has both values` with both picks. Each opens its list under itself.

### Behavior

- **Pointing at a dot or its words** lights its item where it sits (its table row, or the box it is collapsed into) as a timeline's row does (`canvas-context.lightNode`), and rings the dot. **Pointing at a row** of the table rings its dot and lights its words.
- **A click on a dot** reveals its item with the caret in its words (`map-dialogs-store.revealNode`); the press never selects or drags the chart. **A right-click on a dot** opens that item's own menu.
- **On the canvas** it is placed, selected, dragged, pushed and settled as a timeline is, and nothing is dropped into it.
- **Save picture and Print** draw it as it is, light, without the … button or the unnamed corners.

## The board

A board is a node with the role `board`: an object as a chart is, and what [The chart](#the-chart) says of a chart as a node holds for it. It has `text`, `folded`, `reads` (the box whose table it draws, as a chart's) and `board` (`MapBoard`): `lanes`, the column whose options are its lanes, and `rows` (`none`; absent, the boxes), both optional.

**What the read keeps** (`map-rules.repairReaders`, `pickBoard`): a `reads` that names no box and a `lanes` that names no column of that box are dropped (`board’s table dropped`, `board’s column dropped`), a `rows` that does not read is reset (`board’s rows reset`), and `board` on a node that is no board is dropped (`board’s settings dropped`). A column without options is kept: the board waits.

### Making one and its picks

- **New board here** in the canvas background's menu, the tool palette's **Board** (K), **New Board** in the palette. It is made as a chart is (`maps-store.addBoard`), named `Board`: on a map with exactly one table it reads that table and its first column with options (`map-board.boardDefaults`).
- **Its menu** (opened as a chart's) and **its selection bar** hold three picks (`components/maps/map-board-menu`), then **Remove**:
  - **Table ›** as a chart's. Picking another table takes that table's first column with options; Rows from stays (`board-edits.setBoardTable`).
  - **Lanes from ›**: the table's columns that have options (`map-board.laneColumns`; `No column has options`, off); off until a table is picked.
  - **Rows from ›**: **Boxes**, **None**.
- Each pick is one step, as a chart's (`Changed the lanes of “…”`; `maps-store.setBoardTable`, `setBoardLanes`, `setBoardRows`).

### What it draws

`components/maps/CanvasBoard` over `map-board.readBoard` (pure), inside the canvas's box look, its header a chart's with the app's columns icon: a grid of lanes, each 184 canvas units wide (`BOARD_LANE_WIDTH`).

- **A lane** per option of the column, used or not, in the list's order, headed by a dot in the option's color when the column's colors give it one (`map-colors.columnColorer`), its name and how many cards it holds.
- **A card** for each item row of the table whose cell names an option (`map-grid.optionIndex`: case and outer spaces aside), in the table's order, collapsed rows and rows under rows too. A blank cell, or one that names no option, is on no lane. A card is its item's line as a box draws it, its words wrapping: a type's glyph or a bullet; a task's square first (it works), its title and its done look.
- **Rows from Boxes**: the rows outside every box of the table come first, unnamed (drawn when one of them is a card, or the table has no box); then a row per box directly in the table (an empty one too), named at its left, a box inside it counted with it. **None**: one row.
- **With no lanes**, one quiet line: `Pick a table…` (or `No table on this map`), `Lanes from: pick a column…` (or `No column with options in …`), each pick a chart's.

### Behavior

- **Dragging a card** (`BoardLanes`): past 4 px the card fades where it is and a copy follows the pointer; the lane under the pointer, anywhere down the board, is marked unless it is the card's own. Let go there, its row's cell is set to that option as the list spells it, one step (`Moved “…” to …`; `board-edits.moveBoardCard`). On its own lane, off the board or after Esc, nothing changes. The row stays where it is in the table: a card never changes row. A press on a card never takes the board, a selection or a pan.
- **Move to lane ›** in an item's menu, wherever it is opened, lists the lanes with the item's own checked (`map-board-menu.cardMoveEntry`): on a card, that board's; elsewhere, those of the map's first board that reads the item's table and has lanes (`map-board.cardBoard`).
- **A card and its row** light each other, and a click or a right-click on a card does what one on a chart's dot does; a task's card double-clicked (not its square) opens the task details.
- **On the canvas**, and in **Save picture and Print**, it is as a chart is.
