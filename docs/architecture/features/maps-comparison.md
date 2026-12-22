# Maps: the comparison

A **comparison** is an object placed on the Canvas that reads a table and draws its rows side by side, as options: each one's line, its value in each column, and its points. The table is in [maps-tables](maps-tables.md); the two other objects that read one, the chart and the board, in [maps-chart-board](maps-chart-board.md); the canvas itself in [maps-canvas](maps-canvas.md); the rest of Maps in [maps](maps.md).

## As a node

A comparison is a node with the role `comparison`: an object as a chart is, and what [the chart](maps-chart-board.md#the-chart) says of a chart as a node holds for it. It has `text`, `folded`, `reads` (the box whose table it draws, as a chart's) and `compare` (`MapCompare`): `rows`, the ids of the rows it compares (absent: every row, those added later too), `omit`, the ids of the added columns it leaves out, `omitDates`, Start and End left out by key (`start`, `end`), and `best` and `bestDates`, which value of a column is its best (`high` or `low`), by column id and by key; all optional. It copies nothing: an option, its value and its points are the table's, so a row renamed, a cell typed, a row added, removed or sorted there is drawn here at once.

**What the read keeps** (`map-rules.repairReaders`, `pickCompare`): a `reads` that names no box is dropped (`comparison’s table dropped`), a row id that names no item and a column id that names no column of that box are dropped, one fix each (`comparison’s row dropped`, `comparison’s column dropped`), a `rows`, an `omit` or an `omitDates` that is no list is reset (`comparison’s rows reset`, `… columns reset`) and one holding what is no id, or an id twice, is repaired (`… rows repaired`), a best value that does not read or names no column goes (`comparison’s best values repaired`), and `compare` on a node that is no comparison is dropped (`comparison’s settings dropped`).

## Making one and its picks

- **Create comparison** in a table's menu compares every row of it; **Compare rows** in the menu of two or more picked rows of one table (each under no other row) compares those. Both read that table, are placed beside it and are named `<table> comparison`, the name selected.
- **Compare options…** (New › Comparison…, the palette's Compare Options…) on a map with a table offers **New options** or **Rows of a table** under its question (the shared segmented switch). Rows of a table lists the map's tables when it has more than one, then the table's rows, each ticked; two or more ticked make a comparison named by the question, placed where it was asked for, comparing the rows left ticked (every row, when none is left out). Compare options… on a box keeps to typed options.
- One step (`maps-store.addComparison`, `Added comparison`), quiet as a new box is. Its name, Collapse and Remove are a chart's.
- **Its menu** (opened as a chart's) and **its selection bar** hold its picks (`components/maps/map-compare-menu`), the menu's row naming the choice (`All`, or `N of M`), then Duplicate, the two picture exports and **Remove**:
  - **Table ›** as a chart's, **New table** included. Picking another table compares every row and every column of it (`compare-edits.setCompareTable`).
  - **Rows ›**: **All rows**, then a check per row it can compare: the table's item rows under no other row, in its order, a box inside it walked into (`map-compare.optionRows`). A check keeps the menu open for the next. Every row ticked is stored as none picked, so rows added later join it (`setCompareRows`).
  - **Columns ›**: a check per column the table draws but Item, in its order, Start and End under the table's own names for them (`map-compare.offeredColumns`), kept open as Rows' (`setCompareColumn`).
  - **Best value ›**: per column drawn that has numbers or dates (`map-compare.bestColumns`: Start, End, an added column with a number in it or among its options, or a formula), **None**, **Highest** or **Lowest** (a date: **Latest** or **Earliest**). A click on the column's name in the comparison opens the same three (`setCompareBest`). None until picked.
- Each pick is one step (`Changed the table of “…”`, `Changed the rows of “…”`, `Changed the columns of “…”`, `Changed the best values of “…”`; `maps-store.setCompareTable`, `setCompareRows`, `setCompareColumn`, `setCompareBest` over `utils/maps/compare-edits`). A pick of what is already picked is no step.

## What it draws

`components/maps/CanvasCompare` over `map-compare.readCompare` (pure), inside the canvas's box look, its header a chart's with the compare glyph: the options side by side, each 184 canvas units wide (`COMPARE_OPTION_WIDTH`), in the table's order.

- **A head** per option: its line as a box draws it (a type's glyph or a bullet; a task's square first, which works, its title and its done look).
- **A line per column** it draws: the column's name at the left, then each option's value as its cell shows it (`gridValues`: a formula's result; a date in the user's row-date words, a task item's its task's, `map-dates.dateCellText`), tinted as the cell is (`map-colors.cellColor`); a blank is `—`. A column the table leaves out is left out here.
- **The best value** of a line that marks one (`map-compare.bestOptions`): heavier, with a star, and the line's name says which end it is (`lowest`). Numbers are compared as the cells show them, dates by their day; every option that ties for it is marked, and none when all are the same or fewer than two have a value.
- **The points**: each option's rows under it, as lines, then a button per reason type (For, Against, a risk, a question: the starter types' meanings, those the map has), shown while the comparison is pointed at or holds the focus, that adds a row of that type under the option in the table, the caret in it.
- **With no option**, one quiet line: `Pick a table…` (or `No table on this map` with **New table**), `No row picked: pick rows…` (opens Rows ›) or `No rows in …`.

## Behavior

- **A value is the table's cell**, worked as it is there (`components/maps/CompareValue`; the reading, the write, the options' list and the floating assist are the table's own: `map-cell-write`, `MapCellOptions`, `use-cell-float`). A click selects it. Typing replaces it; Enter, F2 or a double-click edits what is there; a column with options opens its list; a date takes what Dates… takes, has the calendar (Alt+↓), and stays open with why when it does not read; a formula has the table's suggestions, preview and **Restore column formula**. Enter writes it and goes down a line, Tab along to the next option, the arrows any way; Delete clears it; Esc drops what was typed, then goes back to the canvas. A write is the table's one step (`setCell`, `setNodeDates`). A task's dates are read-only.
- **An option or a point** and its row light each other, as a chart's dot does; a value lights its row too. A click on an option's head or a point puts the caret in its words in the table (`revealNode`); a right-click opens that item's own menu; a task's double-clicked (not its square) opens the task details. A press never selects or drags the comparison; with the Hand tool or Space held it pans.
- **On the canvas**, and in **Save picture and Print**, it is as a chart is. **Duplicate** with its table compares the copy's rows and columns (the table's structure alone copied: every row); alone, it goes on reading the same table.
