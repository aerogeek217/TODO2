# Maps: charts and boards

A **chart** is a canvas object that draws a table's rows as dots, and a **board** draws them as cards in lanes. Dates, timelines, and canvas-object shared node rules live in [maps-objects](maps-objects.md); tables in [maps-tables](maps-tables.md); the canvas in [maps-canvas](maps-canvas.md); the rest of Maps in [maps](maps.md).

## The chart

A chart is a node with the role `chart`: an object as a timeline is. What [The timeline](maps-objects.md#the-timeline) says of a timeline as a node holds for it: at the top level with a place, holding nothing; the read moves it to the top, places it, empties it and drops what only items and boxes have and any line touching it; and every reader of roles treats it as it treats a timeline (a line pointed at it says `A line can’t end on a chart.`). It has `text` (its name), `folded`, `reads` (the id of the box whose table it draws) and `chart` (`MapChart`): `x` and `y`, the columns drawn across and up; `xAxis` and `yAxis` (`MapChartAxis`: optional finite `min`, `max`, and `reverse`); `colorBy`, the column that colors the dots; `bands` (`{ x, y }`, how many each way); `shadeBy`, the column that shades the bands; `corners`, four names. All are optional, and a chart with nothing picked is a sound one.

**What the read keeps** (`map-rules.repairReaders`, `pickChart`): a `reads` that names no box is dropped (`chart’s table dropped`), and so is a column id that names no column of that box (`chart’s column dropped`), invalid axis bounds (`min >= max` or non-finite numbers) or non-boolean `reverse` are dropped (`chart’s axis dropped`), bands that are not two whole numbers from 2 to 12 (`MAP_CHART_BANDS_MIN`, `MAP_CHART_BANDS_MAX`; `chart’s bands dropped`) and a corner that is no name (each is trimmed and cut to 60 characters); `reads` or `chart` on a node that is no chart is dropped (`chart’s settings dropped`).

**It reads a box only while that box is shown as a table** (`utils/maps/map-tables.readTable`). Shown as a list again, or removed, the box leaves the chart waiting with its picks kept, so undo or Show as › Table brings the plot back. Duplicate map keeps ids, so the copy's chart reads the copy's table.

### Making one and its picks

- **New chart here** in the canvas background's menu, the tool palette's **Chart** (C), **New Chart** in the palette, and **Create chart** in a table's menu (binds directly to that table even when several tables exist, places beside it, selects and focuses its name, and explains via notice if the table lacks two plottable columns). It is named `Chart`, its name selected. On a map with exactly one table, generic creation reads that table and its first two columns of numbers, across and up (`map-chart.chartDefaults`); otherwise nothing yet. One step (`maps-store.addChart`), quiet as a new box is. Its name, Collapse and Remove are a timeline's.
- **Its menu** (right-click its header or body, Shift+F10 in its name, the quiet … button on its title bar) and **its selection bar** hold the same picks, each a list with the choice checked (`components/maps/map-chart-menu`); the menu's row names the choice beside it:
  - **Table ›**: the map's boxes shown as tables, in reading order, by title (`Box` when it has none; `No tables yet`, off). A box inside a table is a row of it, never listed. Picking another table drops the four column picks and axis settings and takes that table's first two columns of numbers; bands and corner names stay (`chart-edits.setChartTable`).
  - **Across ›** and **Up ›**: the table's columns that have options or show a number in some row (`map-chart.axisColumns`); off until a table is picked.
  - **Axes…**: opens `MapChartAxesPopover` to configure fixed numeric `Min` / `Max` bounds (or leave blank for Auto) and independent **Reverse** toggles for Across and Up (works on both numeric and option axes without reordering the source option list). Fixed bounds validate finite increasing values (`min < max`).
  - **Color by ›**: **Box**, then the columns that have colors.
  - **Bands ›**: None, 2 by 2, 3 by 3, 4 by 4, 5 by 5, and **Other…**, which opens `MapChartBandsPopover` under the bar's button (else under the title bar): **Across** and **Up**, whole numbers from 2 to 12. Enter, or a press elsewhere, keeps them; Esc drops them; a count that does not read marks its field and keeps the popover open. Other… is checked, with the count beside it, when the bands are none of the four.
  - **Shade by ›**: None, then only the columns that can shade (below); off until there are bands.
  - then **Remove**.
- Each pick is one step, named in the store's words (`Changed the table of “…”`, `Changed what “…” draws across`, `… draws up`, `Changed the axes of “…”`, `Changed what colors “…”`, `Changed what shades “…”`, `Set the bands of “…”`, `Removed the bands of “…”`, `Named a corner of “…”`; `maps-store.setChartTable`, `setChartColumn`, `setChartAxis`, `setChartBands`, `setChartCorner` over `utils/maps/chart-edits`). A pick of what is already picked is no step.

### What it draws

`components/maps/CanvasChart` over `map-chart.readChart` (pure) and `placeDots`, inside the canvas's box look; marks are SVG, words HTML. The plot is 420 by 300 canvas units (`CHART_PLOT`): a chart has no width of its own and no width grip.

- **A header** as a timeline's: the chevron, the app's scatter icon, its name, the … button. Collapsed, the header alone.
- **An axis** is a column. One with options has a place per option, in the list's order (or reversed when `reverse` is set). Any other is read as numbers (a formula's results included), from its lowest to its highest among the table's item rows — or its configured fixed `min`–`max` range — with room at each end (half a unit for whole numbers, so 1 to 5 is drawn from 0.5 to 5.5 and 5 bands stay centered on 1–5 even when rows only span 2–4), ticked at round numbers (1, 2 or 5 times a power of ten). Reversing an axis keeps ticks, dots, band shading, and labels aligned. Each axis is named beside the plot.
- **A dot** for each item row with a valid in-range value in both columns (a box's heading row is no dot; a row whose option is not on the list or whose number falls outside fixed bounds has none), its words beside it, cut with an ellipsis (the app's tooltip has them whole; a task item's are its task's title). The words go to the dot's right, or to its left where the right would run out of the plot or cover another dot. Rows on one spot are stacked down it, 14 units apart and centered on it, so their words read as a list.
- **Coverage and omitted items**: whenever a chart has a table and both axes picked (both when dots are plotted and when none qualify), it shows **`N of M items shown`** (`[data-chart-coverage]`, counting every item row once, collapsed descendants included, headings excluded). When `N < M`, clicking it opens a popover listing each omitted item with why it was excluded (missing value, option not in list, non-numeric text, formula error, or out of axis range); clicking an omitted row reveals that item in its table (`revealNode`).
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

A board is a node with the role `board`: an object as a chart is, and what [The chart](#the-chart) says of a chart as a node holds for it. It has `text`, `folded`, `reads` (the box whose table it draws, as a chart's) and `board` (`MapBoard`): `lanes`, the column whose options are its lanes, `rows` (`none`; absent, the boxes), `unassigned` (`true` to show the Unassigned lane), and `total` (`{ columnId, fn: 'sum' | 'avg' }` for lane totals), all optional.

**What the read keeps** (`map-rules.repairReaders`, `pickBoard`): a `reads` that names no box, a `lanes` or `total.columnId` that names no column of that box are dropped (`board’s table dropped`, `board’s column dropped`, `board’s total dropped`), a `rows` that does not read is reset (`board’s rows reset`), a bad `unassigned` or `total` is dropped, and `board` on a node that is no board is dropped (`board’s settings dropped`). A column without options is kept: the board waits.

### Making one and its picks

- **New board here** in the canvas background's menu, the tool palette's **Board** (K), **New Board** in the palette, **Create board** in a table's menu, and **Create board from this column** in an options column's header menu (both bind directly to that table/column, place beside the table, select and focus for rename, and explain via notice if no options column exists). Generic creation is made as a chart is (`maps-store.addBoard`), named `Board`: on a map with exactly one table it reads that table and its first column with options (`map-board.boardDefaults`).
- **Its menu** (opened as a chart's) and **its selection bar** hold its picks (`components/maps/map-board-menu`), then **Remove**:
  - **Table ›** as a chart's. Picking another table takes that table's first column with options and clears any lane total; Rows from and Unassigned stay (`board-edits.setBoardTable`).
  - **Lanes from ›**: the table's columns that have options (`map-board.laneColumns`; `No column has options`, off); off until a table is picked.
  - **Rows from ›**: **Boxes**, **None**.
  - **Lane total ›**: **None**, or **Sum of `<column>`** / **Average of `<column>`** for eligible numeric/formula columns (`map-board.totalColumns`).
  - **Show Unassigned lane**: toggles the optional Unassigned lane on or off.
- Each pick is one step, as a chart's (`Changed the lanes of “…”`, `Changed the lane total of “…”`, `Showed the Unassigned lane on “…”`; `maps-store.setBoardTable`, `setBoardLanes`, `setBoardRows`, `setBoardUnassigned`, `setBoardTotal`).

### What it draws

`components/maps/CanvasBoard` over `map-board.readBoard` (pure), inside the canvas's box look, its header a chart's with the app's columns icon: a grid of lanes, each 184 canvas units wide (`BOARD_LANE_WIDTH`).

- **A lane** per option of the column, used or not, in the list's order, headed by a dot in the option's color when the column's colors give it one (`map-colors.columnColorer`), its name, how many cards it holds, and — when **Lane total** is set — the lane's evaluated Sum or Average (using evaluated cell values including overrides, ignoring blanks/non-numeric/faulted cells, including `0`, showing `—` when a lane has no numeric values, and counting each card once across box groups).
- **Unassigned lane and count**: item rows whose lanes cell is blank or holds text that matches no option are counted in the board footer (`N unassigned`, clickable to toggle the lane). When **Show Unassigned lane** is on, an **Unassigned** lane displays those cards; cards with unmatched source text keep that text intact (shown in a quiet pill on the card) until dragged onto a valid option lane.
- **A card** for each item row of the table whose cell names an option (`map-grid.optionIndex`: case and outer spaces aside) — or sits in Unassigned when enabled — in the table's order, collapsed rows and rows under rows too. A card is its item's line as a box draws it, its words wrapping: a type's glyph or a bullet; a task's square first (it works), its title and its done look.
- **Rows from Boxes**: the rows outside every box of the table come first, unnamed (drawn when one of them is a card, or the table has no box); then a row per box directly in the table (an empty one too), named at its left, a box inside it counted with it. **None**: one row.
- **With no lanes**, one quiet line: `Pick a table…` (or `No table on this map`), `Lanes from: pick a column…` (or `No column with options in …`), each pick a chart's.

### Behavior

- **Dragging a card** (`BoardLanes`): past 4 px the card fades where it is and a copy follows the pointer; the lane under the pointer, anywhere down the board, is marked unless it is the card's own. Let go there, its row's cell is set to that option as the list spells it, one step (`Moved “…” to …`; `board-edits.moveBoardCard`). On its own lane, off the board or after Esc, nothing changes. The row stays where it is in the table: a card never changes row. A press on a card never takes the board, a selection or a pan.
- **Move to lane ›** in an item's menu, wherever it is opened, lists the lanes with the item's own checked (`map-board-menu.cardMoveEntry`): on a card, that board's; elsewhere, those of the map's first board that reads the item's table and has lanes (`map-board.cardBoard`).
- **A card and its row** light each other, and a click or a right-click on a card does what one on a chart's dot does; a task's card double-clicked (not its square) opens the task details.
- **On the canvas**, and in **Save picture and Print**, it is as a chart is.
