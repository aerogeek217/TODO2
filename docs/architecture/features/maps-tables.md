# Maps: a box shown as a table

A box on the Canvas can be **shown as a table**: its items as rows, with columns for their dates and columns the user adds, whose cells hold text, numbers and formulas. A column can have a list of options its cells pick from and colors for its cells ([maps-table-columns](maps-table-columns.md)), and the table can be sorted by any column. The rest of Maps — the data, the outline, undo, the boundary — is in [maps](maps.md); dates and the timeline in [maps-objects](maps-objects.md); the canvas itself in [maps-canvas](maps-canvas.md).

## The table

A table is a form a box takes on the Canvas (stored as `form: 'grid'`), not a drawing of the whole map and not an object of its own (`utils/maps/map-grid`, `components/maps/CanvasGrid`).

**What is stored** (`models/maps/map-doc`), all optional, no schema step: a box's `form: 'grid'` (absent: its stacked list), its `columnWidths` (the widths set for Item, Start and End), its `columnNames` (its own names for those three), its `hiddenColumns` (the date columns it leaves out, `start` and `end`: absent, nothing was chosen yet; empty, both are drawn by choice), its added `columns` (`{ id, name, width?, formula?, options?, colors? }[]`, in order; ids `c1`, `c2`, … unique in the map; a column has a formula or options, never both) and a node's `cells` (text by column id; a blank cell is not stored): an item's, and those of a box inside a table. A box back on its list keeps its columns, widths, names, what it leaves out and its cells. A cell travels with its node to another box; where no column has its id it is not drawn. An item made of a box (Make it a note) loses its form, columns, widths, names, what it leaves out and its cells (`map-edits.setNodeRole`).

**The read and the import** (`data/maps/map-rules`): a form that is not `grid` is dropped (`form dropped`), a form or columns on anything but a box (`table of an item dropped`), invalid or out-of-range column widths are dropped (`column width dropped`), a built-in column's name that is blank, no text or of no such column (`column name dropped`), a left-out column that is neither date column or is there twice (`hidden column dropped`), a column that does not read or is past `MAP_COLUMN_LIMIT` (`column dropped`), a column id another box already has (`repeated column dropped`), a column's formula that is not text from `=` within `MAP_FORMULA_MAX` (`column formula dropped`; the column stays), a cell that is not text (`cell dropped`) and a cell under a column no box of the map has (`cell without a column dropped`); a blank column name becomes `Column`, a long one or a long cell is cut. A column's options: a list that is none (`column options dropped`), one on a column with a formula (`options of a formula column dropped`), an entry that is blank or no text, or past `MAP_OPTION_LIMIT` (`option dropped`), one a second time in any case (`repeated option dropped`); a long one is cut (`option shortened`). A column's colors: anything that is neither rules nor a scale, rules with none left, a scale without two colors (`column colors dropped`), a rule that does not read or is past `MAP_COLOR_RULE_LIMIT` (`color rule dropped`), a scale's middle that is no color (`color scale’s middle dropped`) or an end that is no number (`color scale’s end dropped`). A timeline has no cells. A formula that cannot be worked out is kept: its cells say why.

**Show as ›** List / Table is in a box's menu on the Canvas after Color, the current form checked, and in the palette for the box that has the caret; one step each (`Showed “…” as a table`, `Showed “…” as a list`). It is offered on a box drawn as a stacked list or shown as a table: not on a question drawn side by side, nor on a box inside a table. The Outline has no Show as. A box shown as a table with nothing chosen for its date columns, and nothing in it that has a date or is a task, leaves Start and End out (`map-grid.setPartForm`): a table is no schedule until something in it has a date.

**A new table** (the Table tool, Add table…, New table of a chart or a board: `maps-store.addTable`, one step) is a box named `Table` shown as a table, ready to type in: Item, one added column named `Column`, three blank rows and no date columns. Enter in a table's name goes to its first row when that row is blank, in place of making another.

## What it draws

Inside the box's frame, under its title (the box as wide as the table needs; collapsed, the title alone):

- **A header row**: Item, the date columns drawn (Start, End), the added columns, then a quiet **+** (tooltip "Add a column") that adds one named `Column` with its name selected, so typing names it; left blank it stays `Column`. A box has at most 50 added columns (`MAP_COLUMN_LIMIT`); past that the + adds none. An added column's header is its menu's target (a click on it or its chevron, a right-click) and a double-click renames it in place. Naming one, Enter, Tab or a click elsewhere keeps the name and Esc drops it, the focus back on the page. A column with a formula has a quiet italic *fx* after its name, the formula its tooltip. Item, Start and End have the same chevron and the same double-click to rename, their menu **Rename**, the two sorts, **Column width…** and **Reset width**.
- **Item, Start and End are the table's to name and, the two dates, to leave out.** A name is the table's own (`columnNames`, `map-grid.setFixedColumnName`, a quiet step; blank, or the usual name, takes it off) and is what the header, its menus, the steps and the cells' labels say; a formula still cannot name these columns. **Hide column** ends Start's and End's menu, and Item's ends with **Start column** and **End column**, each checked while drawn, which bring one back (`setDateColumnHidden`: `Hid column “Start” of “…”`, `Showed column “Start” of “…”`). Hiding changes no date: the items keep theirs, and the cells, keys, ranges and pastes go by the columns drawn.
- **Resizable columns**: each header has a grip at its right edge (`role="separator"`): a drag previews the width at the canvas's zoom (Esc cancels), ← → change it by 16 px (Shift: 32; Home resets), a double-click resets it, and **Column width…** (`MapColumnWidthPopover`) types it. Widths stay through reorders, renames, List and Table, reloads and exports; the canvas settles once a width is set (`settleCanvas`).
- **A column's menu**: **Rename**, **Formula…**, **Options…**, **Color rules…**, **Create board from this column** (options columns: [maps-chart-board](maps-chart-board.md#the-board)), **Sort ascending / descending**, **Column width…**, **Reset width**, **Duplicate column**, **Copy column settings**, **Paste column settings** / **Add copied column** (`utils/maps/map-duplicate`: the settings are set as the column's own edits set them, and a formula that does not read in this table, or names the column pasted onto, is refused with a notice saying why), **Move left / right**, **Remove** (its cells go in the same step; a `Dialog` asks first when another formula names the column). A column has a formula or options, not both.
- **+ Add row**: under every open table, an empty one too; it adds an item after the last branch, the caret in its Item cell. A row left blank takes its own step back (`withdrawLastStep`). Not in a picture or a print (`data-map-control`).
- **A row per item** in reading order (`gridGroups`), the Item cell showing what the list shows: the step number, the type's icon (a task's square before it, in the dot's place), the words, the details glyph, a collapsed count. Items inside items are rows indented under theirs and collapse as in the list. Words stay on one line, cut with an ellipsis.
- **A heading row** for a box inside the table, its items under it, its own form ignored: its title under Item and the date columns drawn, then a cell under each added column, drawn quieter than an item's and without lines between them. It has no dates here.
- **Start / End** show each of the item's dates in the user's row-date words (`map-dates.rowDay`; unlike the date mark, a range is not written numeric). A task item's are its task's, drawn quieter and read-only (the not-allowed cursor, tooltip `The task’s dates`). A date cell pointed at or selected shows a calendar button at its right (Alt+↓ from the cell or its field): it opens the cell with the browser's date picker beside the field (the app's `shared/followup/FollowupDateButton`), and a day picked is written as a typed one. A click on a task's Item cell puts the caret in its words, as a plain item's; a double-click opens the task.
- **Added columns** hold text. A cell that shows a number, typed or worked out, is set to the right in figures of one width (`12`, `-3.5`, `1,200`: `map-cells.cellNumber`). A cell its column colors is tinted ([colors](maps-table-columns.md#colors)).

## Formulas

A cell's text that starts with `=` is a formula, and a column can have one for all its rows. `utils/maps/map-formula` reads and works one out, with no `eval`; `utils/maps/map-cells.gridValues` works out a whole table.

**What a cell shows**, first that applies: its own text; what its own formula works out to; in an item's row with a blank cell, what its column's formula works out to there. A heading row takes no column formula. A result in an item's row is drawn semibold.

**The language** (`tokenizeFormula`, `parseFormula`): numbers, `+ - * /`, a minus before a value, brackets, column names and `sum`, `min`, `max`, `avg`, `count`, `round(value, decimals)`.

- **A column name** is matched without regard to case, the longest name first, and only as a whole word. A name with an operator, a bracket, a comma or `=` in it, or starting with a digit, is written `[Name]`. Of two columns with one name the first is meant. Item, Start and End cannot be named.
- **A bare name** is this row's cell in that column, typed or worked out.
- **A function given one bare name** works across rows: in a heading row's cell, the item rows under that box at any depth; anywhere else, every item row of the table, collapsed or not. Given anything else, or several values, it works on those.
- **A blank cell, or one that is no number**, is nothing: arithmetic with it gives nothing (an empty cell, no mark), and a function passes over it (`sum`, `min`, `max` and `avg` of no numbers give nothing; `count` gives 0).
- **Faults**, each a short reason (`FormulaFault`), never a throw: text that does not read (`Ends too soon`, `Missing )`, `Can’t read “…”`), `No column named “…”`, `Divides by zero` (dividing by a blank gives nothing), `Too large to work out`, `Refers to itself` for a cell whose formula leads back to it, and for every cell that names one. A cell reading a faulted cell shows that cell's reason.

**A fault** leaves a quiet warning mark at the cell's right, the reason in the shared tooltip and in the mark's accessible name (`Formula error: …`). The cell still opens with what was typed.

**Decimals** (`gridValues().decimals`, `formatCellNumber`): a worked-out number is written with the decimals it needs, two at most, and every worked-out number of a column with as many as the one that needs most; a formula that is `round(x, n)` as a whole asks for `n`. Typed text is shown as typed.

**Values are worked out as the table is drawn**, each cell once (`gridValues(kids, part)`, lazily, per render of the grid); nothing worked out is stored.

### A column's formula

**Formula…** opens a popover under the column's header (`MapFormulaPopover`, the app's `AnchoredPicker`): an *fx* and one field holding the formula, `=` alone for a column without one, the caret at its end. The names of the table's columns are tinted as they are typed (`MapFormulaField`, a mirror under the field's text; the same field is a cell's editor). Both editors show `MapFormulaAssist` (a cell's floats under the cell, placed again on each canvas frame, so it follows a pan or a zoom):

- **Autocomplete**: suggests the table's columns (excluding self-reference) and functions (`sum`, `min`, `max`, `avg`, `count`, `round`) as you type, inserting escaped `[Name]` references when needed. A name of several words is one name: whole, it is not offered again (Enter and Tab are the editor's own); part typed, its completion replaces every word typed of it. With a formula editor open, a click on an added column's header puts that column's reference at the caret and keeps the editor open.
- **Live preview**: the draft worked out without writing to the map — a cell's for its row, a column's against a sample item row, named — shown as its value or the reason it does not read.
- **Enter** keeps it, **Esc** drops what was typed, a press elsewhere keeps it if it reads and drops it if not. The `=` is added when left out. Tab stays in the popover, as in Options…, Color rules…, Column width… and Fill…: each holds the keyboard while it is open (`shared/use-popover-focus`).
- **Blank** takes the formula off.
- **One that does not read** — a fault of the language, the column's own name (`Refers to itself`), or longer than 500 characters — keeps the popover open, the field marked and the reason under it, until it reads or Esc.
- One step, with the undo bar: `Set the formula of column “…”`, or `Removed the formula of column “…”` (`map-grid.setColumnFormula`, `useMapsStore.setColumnFormula`).

**Renaming a column** rewrites, in the same step, every formula of its table that names it: the columns' and the cells' (`map-formula.formulaWithColumnRenamed`), in brackets when the new name needs them. A formula the new name would take past its limit is left as it is. Removing a column referenced by formulas asks for confirmation first; after removal, formulas naming it show `No column named “…”`.

### Typing over a result and overrides

A cell opens with its own text: its formula as typed, or, when it shows its column's result, empty. Typing over a column's result stores a value or cell-level formula for that row alone and marks the cell as an override (`data-grid-override="manual"` or `"formula"`). Clearing the cell (Delete, Backspace, emptying its text, or **Restore column formula** in `MapFormulaAssist`, the item's menu or a range's) shows the column's formula again. Leaving an opened cell empty writes nothing.

## Bulk cell editing

A drag, Shift+Click or Shift+Arrows over added-column or date cells selects a range (`utils/maps/map-grid-bulk`, `useMapsStore.applyBulkCells`):

- **Fill, option, clear, restore**: a floating bar and the menu offer **Fill…** (closed or filled, the focus is back on the range's cell), an option picker (one options column), **Clear** (a column's formula shows again; no row is deleted, no folded row touched) and **Restore column formula**. Delete / Backspace clears.
- **Clipboard**: Copy writes TSV (`text/plain`) plus `application/x-todo2-map-cells`, so a paste from Maps keeps a cell's own formula. Paste takes spreadsheet TSV (one value across the selection, or a block from the active cell). The Maps payload is used only when all of it reads and its cells are the pasted text's (`matchCopiedCells`); otherwise the plain text is pasted. Dates and a task's read-only dates are checked first: nothing is written in part, and a paste is one undo step.

## Sorting

**Sort ascending** and **Sort descending** are in every column's menu. A sort writes the rows' order once — nothing is held, and nothing marks the header — as one step, `Sorted “<table>” by <column>` (`utils/maps/map-sort.sortGrid`, `useMapsStore.sortGrid`); rows already in order make no step.

- **Siblings are sorted among themselves at every level**: the table's own rows, each box's rows, the rows under a row. No row changes its parent, and only `order` is written.
- **Items and boxes keep to their own places**: among siblings the items are sorted into the places items held and the boxes into the places boxes held. Boxes are sorted — by their heading row's cell — only when one of them has a value there; by Item they go by their titles; by Start or End they stay where they are.
- **What goes before what**: in a column with options, the options in the list's order; then numbers, low to high; then text, by the alphabet without regard to case, digits read as numbers (`Intl.Collator`). Descending turns each of those round and keeps them in that order. **Blanks are last both ways** (a blank cell, a formula with no result or a fault). Item sorts by the rows' words; Start and End by day, a task item's being its task's. Rows that compare equal keep their order.

## Keys

- A click selects a cell (the app's focus ring, inside its edge); typing replaces its value; Enter, F2 or a double-click edits it in place (in a column with options each of those opens the cell's list: [options](maps-table-columns.md#options)); arrows move between cells when not editing (typing that replaced a cell commits and moves on an arrow); Tab / Shift+Tab move right / left; Enter commits and moves down; Esc puts the value back (on a selected cell, the focus goes back to the page); Delete or Backspace clears a selected cell; Shift+F10 opens the row's menu; Ctrl+Z undoes from a selected cell.
- A heading row's cells take the same keys. ← and → keep to the row's own cells; ↑, ↓ and Enter go to the next row that has the column, so from Start or End they pass over heading rows.
- A date cell takes what Dates… takes (`2w`, `fri`, `1/18`, `Jan 18`: `utils/followup.parseFollowupInput`, a day typed without a year read as its next one) under the same rules (`map-dates.normalDates`), as one `Set the dates of “…”` step. One that does not read stays open and marked until it reads or Esc, the reason in a line under the cell (`Not a date. Try 2w, fri, 1/18 or Jan 18.`) and in its tooltip; left by a click elsewhere, its value is put back and a notice says what could not be read.
- A committed text cell is one quiet step (`Edited a cell of “…”`), merged with the next commit to the same cell. Unchanged text writes nothing.
- **The Item cell** is the row's words with the list's keys (Enter makes the next item, a new row; collapse, move, details and remove keep theirs), except Tab, which moves to the row's next cell: the first date column drawn or added column (Shift+Tab stays: it is the first column).

## On the canvas

- The table is the box's stack for a drag: each child of the box and its rows is one group, so items are dragged in, out and within by their Item cell as in a list, and a node dropped on a heading row goes to the end of that box. A dragged item takes its cells. A drop lands among the box's own children, never between the rows of a box inside it.
- A row is its item, or its box, everywhere: a right-click on any cell opens its menu (on a selected row, the selection's); pointing at it lights its lines; a line made by pointing or dragging lands on it over any cell, its end at the Item cell (`link-anchors` ends the words where the ellipsis cuts them) or at the table's right edge. Reveal from the palette and from a timeline row, Show on map and Dates… find the Item cell.
- Collapse, the drag by the header, the push and the selection are the box's as before.
- Rows are selected together as a box's items are ([maps-selection](maps-selection.md#several-items)): Ctrl- or Shift-click on the Item cell, Shift+↑ / ↓ in its words; a selected row is filled across its cells. A click on another cell selects the cell and lets go of the rows; with rows selected, Tab and Shift+Tab indent and outdent them instead of moving across cells.

## Elsewhere

In the Outline a box shown as a table is its list (no cells), in the order a sort left; Copy as text, the palette's search and the timeline read no cells. Save picture and Print draw the table as the Canvas does, light, its cells tinted and columns at their persisted widths, without its controls: no column chevron, no Add a column, no + Add row, no resize handle, no collapse chevron (`data-map-control`).
