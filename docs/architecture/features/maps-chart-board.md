# Maps: the chart, the board and the comparison

A **chart**, a **board** and a **comparison** are objects placed on the Canvas that read a table: the chart draws its rows as dots by two of its columns, the board as cards in lanes made from one column's options, the comparison as options side by side. The table is in [maps-tables](maps-tables.md); the other object, the timeline, and what an object is as a node in [maps-objects](maps-objects.md#the-timeline); the canvas itself in [maps-canvas](maps-canvas.md); the rest of Maps in [maps](maps.md).

## The chart

A chart is a node with the role `chart`: an object as a timeline is. What [the timeline](maps-objects.md#the-timeline) says of a timeline as a node holds for it: at the top level with a place, holding nothing; the read moves it to the top, places it, empties it and drops what only items and boxes have and any line touching it; and every reader of roles treats it as it treats a timeline (a line pointed at it says `A line can’t end on a chart.`). It has `text` (its name), `folded`, `reads` (the id of the box whose table it draws) and `chart` (`MapChart`): `x` and `y`, the columns drawn across and up; `xAxis` and `yAxis` (`MapChartAxis`: an optional `min`, `max` and `reverse`); `colorBy`, the column that colors the dots; `bands` (`{ x, y }`, how many each way); `shadeBy`, the column that shades the bands; `corners`, four names. All are optional, and a chart with nothing picked is a sound one.

**What the read keeps** (`map-rules.repairReaders`, `pickChart`): a `reads` that names no box is dropped (`chart’s table dropped`), and so is a column id that names no column of that box (`chart’s column dropped`), an axis whose bounds are not finite numbers with `min` under `max`, or whose `reverse` is no boolean (`chart’s axis dropped`), bands that are not two whole numbers from 2 to 12 (`MAP_CHART_BANDS_MIN`, `MAP_CHART_BANDS_MAX`; `chart’s bands dropped`) and a corner that is no name (each is trimmed and cut to 60 characters); `reads` or `chart` on a node that is no chart is dropped (`chart’s settings dropped`).

**It reads a box only while that box is shown as a table** (`utils/maps/map-tables.readTable`). Shown as a list again, or removed, the box leaves the chart waiting with its picks kept, so undo or Show as › Table brings the plot back. Duplicate map keeps ids, so the copy's chart reads the copy's table.

### Making one and its picks

- **New › Chart** in the canvas background's menu, the tool palette's **Chart** (C), **New Chart** in the palette, and **Create chart** in a table's menu, which reads that table whatever others the map has, is placed beside it with its name selected, and says so in a notice when the table has no two columns to plot. It is named `Chart`, its name selected. Made any other way, on a map with exactly one table it reads that table and its first two columns of numbers, across and up (`map-chart.chartDefaults`); otherwise nothing yet. One step (`maps-store.addChart`), quiet as a new box is. Its name, Collapse and Remove are a timeline's.
- **Its menu** (right-click its header or body, Shift+F10 in its name, the quiet … button on its title bar) and **its selection bar** hold the same six picks and **Axes…**, each pick a list with the choice checked (`components/maps/map-chart-menu`); the menu's row names the choice beside it:
  - **Table ›**: the map's boxes shown as tables, in reading order, by title (`Box` when it has none; `No tables yet`, off), then **New table**: a table named `Table` placed beside the chart, read by it, its name selected (`maps-store.addTable`, one step). A box inside a table is a row of it, never listed. Picking another table drops the four column picks and the axes' settings and takes that table's first two columns of numbers; bands and corner names stay (`chart-edits.setChartTable`).
  - **Across ›** and **Up ›**: the table's columns that have options or show a number in some row (`map-chart.axisColumns`); off until a table is picked.
  - **Axes…** (after Up; the menu's row says Auto, Fixed, Reversed or Custom) opens `MapChartAxesPopover`: for Across and for Up, **Min** and **Max** (blank is Auto) and **Reverse**, which turns an axis of numbers or of options round without reordering the column's list. Bounds must be finite, the least under the most. Tab stays in it and Esc closes it, as in Bands › Other…. Off until an axis is picked.
  - **Color by ›**: **Box**, then the columns that have colors.
  - **Bands ›**: None, 2 by 2, 3 by 3, 4 by 4, 5 by 5, and **Other…**, which opens `MapChartBandsPopover` under the bar's button (else under the title bar): **Across** and **Up**, whole numbers from 2 to 12. Enter, or a press elsewhere, keeps them; Esc drops them; a count that does not read marks its field and keeps the popover open; Tab goes round its two fields. Other… is checked, with the count beside it, when the bands are none of the four.
  - **Shade by ›**: None, then only the columns that can shade (below); off until there are bands.
  - at 2 by 2, **Corner names ›** (below); then Duplicate, Copy as picture, Save as picture ([maps-selection](maps-selection.md)) and **Remove**.
- Each pick is one step, named in the store's words (`Changed the table of “…”`, `Changed what “…” draws across`, `… draws up`, `Changed the axes of “…”`, `Changed what colors “…”`, `Changed what shades “…”`, `Set the bands of “…”`, `Removed the bands of “…”`, `Named a corner of “…”`; `maps-store.setChartTable`, `setChartColumn`, `setChartAxis`, `setChartBands`, `setChartCorner` over `utils/maps/chart-edits`). A pick of what is already picked is no step.

### What it draws

`components/maps/CanvasChart` over `map-chart.readChart` (pure) and `placeDots`, inside the canvas's box look; marks are SVG, words HTML. The plot is 420 by 300 canvas units (`CHART_PLOT`): a chart has no width of its own and no width grip.

- **A header** as a timeline's: the chevron, the app's scatter icon, its name, the … button. Collapsed, the header alone.
- **An axis** is a column. One with options has a place per option, in the list's order. Any other is read as numbers (a formula's results included), from its lowest to its highest among the table's item rows, or over its fixed `min` to `max`, with room at each end — half a unit for whole numbers, so 1 to 5 is drawn from 0.5 to 5.5, and five bands over a fixed 1 to 5 stay centered on 1 to 5 when the rows span only 2 to 4 — and ticked at round numbers (1, 2 or 5 times a power of ten). A reversed axis runs the other way, its ticks, dots, bands and shades with it. Each axis is named beside the plot.
- **A dot** for each item row with a value in both columns (a box's heading row is no dot; a row whose option is not on the list, or whose number is outside fixed bounds, has none), its words beside it, cut with an ellipsis (the app's tooltip has them whole; a task item's are its task's title). The words go to the dot's right, or to its left where the right has no room for them and the left has far more; either way they are cut short of the plot's edge, of the next dot on their line and of words already placed there (`map-chart.placeDots`, each mark's `room`). Rows on one spot are stacked down it, 14 units apart and centered on it, so their words read as a list.
- **Coverage.** With a table and both axes picked, a chart that leaves rows out says **`N of M items shown`** under the plot (`[data-chart-coverage]`; with no dot at all, in its quiet line), counting each item row once, collapsed rows included and heading rows not. A click on it lists the rows left out, each with why (no value, an option not on the list, words that are no number, a formula that does not work out, outside the axis's range); a click on one reveals that item in its table (`revealNode`). The count is a Tab stop; its list holds the keyboard while it is open (`shared/use-popover-focus`: the focus on its first row, Tab round its rows), and Esc or a press elsewhere closes it, the focus back on the count. A picture and a print draw the count as words.
- **Color by.** A column: each dot the color its row's cell has there (`map-colors.cellColor`). Box: the nearest box around the row that has a color of its own, the table's included. A dot with neither is neutral.
- **Bands** are dashed lines that cut a number axis into equal parts of the axis as drawn (five over 1 to 5 are centered on 1 to 5); an axis of options has a band per option, whatever the count asked for.
- **Shade by** fills each cell of the bands with a color, from a column that has colors and a column formula that names only the two axes' columns. The formula is worked out at the cell's middle — each axis's column reading the value at the middle of its band (on an axis of options, the number its option is) — and the result is colored as a cell of that column would be: the first rule it meets, or its place on the scale; a result meeting no rule leaves the cell clear (`map-chart.shadeColumns`, `map-colors.columnColorer`). Changing an axis so the column no longer qualifies drops the pick in the same step.
- **Corner names.** At 2 by 2, each corner has a name typed in place: a click on it (an unnamed one shows `Name`, quiet, while the chart is pointed at or selected) opens a field there; Enter or leaving keeps it, Esc drops it, and Tab keeps it and goes on to the next corner (Shift+Tab: the one before). By the keyboard, the chart's menu has **Corner names ›** at 2 by 2 — a row per corner saying its name, which puts the caret in that corner (`CanvasState.corner`); off while no plot is drawn. Names are kept at other counts and not drawn. A name belongs to its quarter of the data: `corners` keeps the four as the chart draws them with neither axis reversed, and a reversed axis turns them with the dots, bands and shades (`map-chart.cornerSlot`), on the canvas, in a picture and in a print.
- **A key** under the plot when there is something to tell apart: what colors the dots (a column's rules or scale, or the boxes when the rows are in more than one), then what shades the bands.
- **With no plot**, one quiet line with the pick it waits for in it: `Pick a table…` (or `No table on this map` with a **New table** button, the Table menu's); `Across: pick a column…` and `Up: pick a column…` (or `No column of numbers or options in …`); `No row has both values` with both picks. Each opens its list under itself.

### Behavior

- **Pointing at a dot or its words** lights its item where it sits (its table row, or the box it is collapsed into) as a timeline's row does (`canvas-context.lightNode`), and rings the dot. **Pointing at a row** of the table rings its dot and lights its words.
- **A click on a dot** reveals its item with the caret in its words (`map-dialogs-store.revealNode`); the press never selects or drags the chart, and with the Hand tool or Space held it pans. **A right-click on a dot** opens that item's own menu.
- **On the canvas** it is placed, selected, dragged, pushed and settled as a timeline is, and nothing is dropped into it.
- **Save picture and Print** draw it as it is, light, without the … button or the unnamed corners.

## The board

A board is a node with the role `board`: an object as a chart is, and what [The chart](#the-chart) says of a chart as a node holds for it. It has `text`, `folded`, `reads` (the box whose table it draws, as a chart's) and `board` (`MapBoard`): `lanes`, the column whose options are its lanes, `rows` (`none`; absent, the boxes), `unassigned` (`true`: the Unassigned lane is shown) and `total` (`{ columnId, fn }`, `fn` being `sum` or `avg`: what each lane adds up), all optional.

**What the read keeps** (`map-rules.repairReaders`, `pickBoard`): a `reads` that names no box and a `lanes` or a `total.columnId` that names no column of that box are dropped (`board’s table dropped`, `board’s column dropped`, `board’s total dropped`), a `rows` that does not read is reset (`board’s rows reset`), an `unassigned` or a `total` that does not read is dropped, and `board` on a node that is no board is dropped (`board’s settings dropped`). A column without options is kept: the board waits.

### Making one and its picks

- **New › Board** in the canvas background's menu, the tool palette's **Board** (K), **New Board** in the palette, **Create board** in a table's menu and **Create board from this column** in the menu of a column with options; the last two read that table (and that column), are placed beside it with the name selected, and say so in a notice when the table has no column with options. It is made as a chart is (`maps-store.addBoard`), named `Board`: made any other way, on a map with exactly one table it reads that table and its first column with options (`map-board.boardDefaults`).
- **Its menu** (opened as a chart's) and **its selection bar** hold its picks (`components/maps/map-board-menu`), then Duplicate, the two picture exports and **Remove**:
  - **Table ›** as a chart's. Picking another table takes that table's first column with options and drops the lane total; Rows from and Unassigned stay (`board-edits.setBoardTable`).
  - **Lanes from ›**: the table's columns that have options (`map-board.laneColumns`; `No column has options`, off); off until a table is picked.
  - **Rows from ›**: **Boxes**, **None**.
  - **Lane total ›**: **None**, or **Sum of** / **Average of** a column that shows numbers (`map-board.totalColumns`).
  - **Show Unassigned lane**, checked while it is shown.
- Each pick is one step, as a chart's (`Changed the lanes of “…”`, `Changed the lane total of “…”`, `Showed the Unassigned lane on “…”`; `maps-store.setBoardTable`, `setBoardLanes`, `setBoardRows`, `setBoardUnassigned`, `setBoardTotal`).

### What it draws

`components/maps/CanvasBoard` over `map-board.readBoard` (pure), inside the canvas's box look, its header a chart's with the app's columns icon: a grid of lanes, each 184 canvas units wide (`BOARD_LANE_WIDTH`).

- **A lane** per option of the column, used or not, in the list's order, headed by a dot in the option's color when the column's colors give it one (`map-colors.columnColorer`), its name and how many cards it holds. With a **Lane total**, the sum or the average of that column over the lane's cards follows the count: worked-out values (a typed-over result included), a blank cell, words and a formula that does not work out left out, a zero counted, `—` when no card has a number, each card counted once whatever row of the board it is in.
- **Unassigned.** The item rows whose cell is blank or names no option are counted at the board's foot (`N unassigned`: a button, a Tab stop, that shows the lane). With **Show Unassigned lane** on, a last lane, **Unassigned**, holds their cards; a card whose cell holds words that name no option shows them in a quiet pill, and the cell keeps them until the card is dragged to a lane.
- **A card** for each item row of the table whose cell names an option (`map-grid.optionIndex`: case and outer spaces aside), in the table's order, collapsed rows and rows under rows too. A blank cell, or one that names no option, is on no lane but Unassigned. A card is its item's line as a box draws it, its words wrapping: a type's glyph or a bullet; a task's square first (it works), its title and its done look.
- **Rows from Boxes**: the rows outside every box of the table come first, unnamed (drawn when one of them is a card, or the table has no box); then a row per box directly in the table (an empty one too), named at its left, a box inside it counted with it. **None**: one row.
- **With no lanes**, one quiet line: `Pick a table…` (or `No table on this map` with **New table**), `Lanes from: pick a column…` (or `No column with options in …`), each pick a chart's.

### Behavior

- **Dragging a card** (`BoardLanes`): past 4 px the card fades where it is and a copy follows the pointer; the lane under the pointer, anywhere down the board, is marked unless it is the card's own. Let go there, its row's cell is set to that option as the list spells it, one step (`Moved “…” to …`; `board-edits.moveBoardCard`). On its own lane, off the board or after Esc, nothing changes. The row stays where it is in the table: a card never changes row. A press on a card never takes the board or a selection; with the Hand tool or Space held it pans.
- **Move to lane ›** in an item's menu, wherever it is opened, lists the lanes with the item's own checked (`map-board-menu.cardMoveEntry`): on a card, that board's; elsewhere, those of the map's first board that reads the item's table and has lanes (`map-board.cardBoard`).
- **A card and its row** light each other, and a click or a right-click on a card does what one on a chart's dot does; a task's card double-clicked (not its square) opens the task details.
- **On the canvas**, and in **Save picture and Print**, it is as a chart is.

## The comparison

A comparison is a node with the role `comparison`: an object as a chart is, and what [The chart](#the-chart) says of a chart as a node holds for it. It has `text`, `folded`, `reads` (the box whose table it draws, as a chart's) and `compare` (`MapCompare`): `rows`, the ids of the rows it compares (absent: every row, those added later too), and `omit`, the ids of the added columns it leaves out; both optional. It copies nothing: an option, its value and its points are the table's, so a row renamed, a cell typed, a row added, removed or sorted there is drawn here at once.

**What the read keeps** (`map-rules.repairReaders`, `pickCompare`): a `reads` that names no box is dropped (`comparison’s table dropped`), a row id that names no item and a column id that names no column of that box are dropped, one fix each (`comparison’s row dropped`, `comparison’s column dropped`), a `rows` or an `omit` that is no list is reset (`comparison’s rows reset`, `… columns reset`) and one holding what is no id, or an id twice, is repaired (`… rows repaired`), and `compare` on a node that is no comparison is dropped (`comparison’s settings dropped`).

### Making one and its picks

- **Create comparison** in a table's menu compares every row of it; **Compare rows** in the menu of two or more picked rows of one table (each under no other row) compares those. Both read that table, are placed beside it and are named `<table> comparison`, the name selected.
- **Compare options…** (New › Comparison…, the palette's Compare Options…) on a map with a table offers **New options** or **Rows of a table** under its question (the shared segmented switch). Rows of a table lists the map's tables when it has more than one, then the table's rows, each ticked; two or more ticked make a comparison named by the question, placed where it was asked for, comparing the rows left ticked (every row, when none is left out). Compare options… on a box keeps to typed options.
- One step (`maps-store.addComparison`, `Added comparison`), quiet as a new box is. Its name, Collapse and Remove are a chart's.
- **Its menu** (opened as a chart's) and **its selection bar** hold its picks (`components/maps/map-compare-menu`), the menu's row naming the choice (`All`, or `N of M`), then Duplicate, the two picture exports and **Remove**:
  - **Table ›** as a chart's, **New table** included. Picking another table compares every row and every column of it (`compare-edits.setCompareTable`).
  - **Rows ›**: **All rows**, then a check per row it can compare: the table's item rows under no other row, in its order, a box inside it walked into (`map-compare.optionRows`). A check keeps the menu open for the next. Every row ticked is stored as none picked, so rows added later join it (`setCompareRows`).
  - **Columns ›**: a check per added column the table draws, kept open as Rows' (`setCompareColumn`).
- Each pick is one step (`Changed the table of “…”`, `Changed the rows of “…”`, `Changed the columns of “…”`; `maps-store.setCompareTable`, `setCompareRows`, `setCompareColumn` over `utils/maps/compare-edits`). A pick of what is already picked is no step.

### What it draws

`components/maps/CanvasCompare` over `map-compare.readCompare` (pure), inside the canvas's box look, its header a chart's with the compare glyph: the options side by side, each 184 canvas units wide (`COMPARE_OPTION_WIDTH`), in the table's order.

- **A head** per option: its line as a box draws it (a type's glyph or a bullet; a task's square first, which works, its title and its done look).
- **A line per column** it draws: the column's name at the left, then each option's value as its cell shows it (`gridValues`: a formula's result), tinted as the cell is (`map-colors.cellColor`); a blank is `—`.
- **The points**: each option's rows under it, as lines, then a button per reason type (For, Against, a risk, a question: the starter types' meanings, those the map has), shown while the comparison is pointed at or holds the focus, that adds a row of that type under the option in the table, the caret in it.
- **With no option**, one quiet line: `Pick a table…` (or `No table on this map` with **New table**), `No row picked: pick rows…` (opens Rows ›) or `No rows in …`.

### Behavior

- **An option or a point** and its row light each other, as a chart's dot does. A click on one puts the caret in its words in the table (`revealNode`); a right-click opens that item's own menu; a task's double-clicked (not its square) opens the task details. A press never selects or drags the comparison; with the Hand tool or Space held it pans.
- **On the canvas**, and in **Save picture and Print**, it is as a chart is.
