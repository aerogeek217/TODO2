# Maps: a box shown as a table

A box on the Canvas can be **shown as a table**: its items as rows, with columns for their dates and columns the user adds, whose cells hold text, numbers and formulas. A column can have a list of options its cells pick from and colors for its cells, and the table can be sorted by any column. The rest of Maps — the data, the outline, undo, the boundary — is in [maps](maps.md); dates and the timeline in [maps-objects](maps-objects.md); the canvas itself in [maps-canvas](maps-canvas.md).

## The table

A table is a form a box takes on the Canvas (stored as `form: 'grid'`), not a drawing of the whole map and not an object of its own (`utils/maps/map-grid`, `components/maps/CanvasGrid`).

**What is stored** (`models/maps/map-doc`), all optional, no schema step: a box's `form: 'grid'` (absent: its stacked list), its `columnWidths` (persisted widths for the built-in `item`, `start`, and `end` columns, clamped to column bounds), its added `columns` (`{ id, name, width?, formula?, options?, colors? }[]`, in order; ids `c1`, `c2`, … unique in the map; a column has a formula or options, never both) and a node's `cells` (text by column id; a blank cell is not stored): an item's, and those of a box inside a table. A box going back to its list keeps its columns, column widths and cells. A cell travels with its node to another box; where no column has its id it is not drawn. An item made of a box (Make it a note) loses its form, its columns, its column widths and their cells (`map-edits.setNodeRole`).

**The read and the import** (`data/maps/map-rules`): a form that is not `grid` is dropped (`form dropped`), a form or columns on anything but a box (`table of an item dropped`), invalid or out-of-range column widths are dropped (`column width dropped`), a column that does not read or is past `MAP_COLUMN_LIMIT` (`column dropped`), a column id another box already has (`repeated column dropped`), a column's formula that is not text from `=` within `MAP_FORMULA_MAX` (`column formula dropped`; the column stays), a cell that is not text (`cell dropped`) and a cell under a column no box of the map has (`cell without a column dropped`); a blank column name becomes `Column`, a long one or a long cell is cut. A column's options: a list that is none (`column options dropped`), one on a column with a formula (`options of a formula column dropped`), an entry that is blank or no text, or past `MAP_OPTION_LIMIT` (`option dropped`), one a second time in any case (`repeated option dropped`); a long one is cut (`option shortened`). A column's colors: anything that is neither rules nor a scale, rules with none left, a scale without two colors (`column colors dropped`), a rule that does not read or is past `MAP_COLOR_RULE_LIMIT` (`color rule dropped`), a scale's middle that is no color (`color scale’s middle dropped`) or an end that is no number (`color scale’s end dropped`). A timeline has no cells. A formula that cannot be worked out is kept: its cells say why.

**Show as ›** List / Table is in a box's menu on the Canvas after Color, the current form checked, and in the palette for the box that has the caret; one step each (`Showed “…” as a table`, `Showed “…” as a list`). It is offered on a box drawn as a stacked list or shown as a table: not on a question drawn side by side, nor on a box inside a table. The Outline has no Show as.

## What it draws

Inside the box's frame, under its title (the box as wide as the table needs; collapsed, the title alone):

- **A header row**: Item, Start, End, the added columns, then a quiet **+** (tooltip "Add a column") that adds one named `Column` with its name selected, so typing names it; left blank it stays `Column`. A box has at most 50 added columns (`MAP_COLUMN_LIMIT`); past that the + adds none. An added column's header is its menu's target — a click anywhere on it, its small chevron, or a right-click — and a double-click renames it in place. Naming one, Enter, Tab or a click elsewhere keeps the name and Esc drops it, the focus back on the page. A column with a formula has a quiet italic *fx* after its name, the formula its tooltip. Item, Start and End have the same chevron and the same targets, their menu holding the two sorts, **Column width…**, and **Reset width** (when resized).
- **Resizable columns**: every column header has a right-edge resize separator (`role="separator"`) supporting zoom-aware drag preview (Esc cancels), keyboard arrows (`±8` px, Shift `±32` px, `Home` resets), double-click reset, **Column width…** (`MapColumnWidthPopover`), and **Reset width**. Persisted widths survive reorders, renames, List↔Table toggles, reloads, and exports; surrounding canvas objects settle once on commit (`settleCanvas`).
- **A column's menu**: **Rename**, **Formula…**, **Options…**, **Color rules…**, **Create board from this column** (options columns: [maps-chart-board](maps-chart-board.md#the-board)), **Sort ascending / descending**, **Column width…**, **Reset width**, **Duplicate column**, **Copy column settings**, **Paste column settings** / **Add copied column** (`utils/maps/map-duplicate`), **Move left / right**, **Remove** (deletes cells in the same step; asks confirmation in a `Dialog` first when parsed tokens show other formulas reference the column). Formula… and Options… are mutually exclusive.
- **+ Add row**: below every open table (including empty tables), appends a direct child item after the last branch and focuses its Item cell. Untouched blank rows withdraw cleanly (`withdrawLastStep`). Excluded from pictures and print (`data-map-control`).
- **A row per item** in reading order (`gridGroups`), the Item cell showing what the list shows: the step number, the type's icon (a task's square before it, in the dot's place), the words, the details glyph, a collapsed count. Items inside items are rows indented under theirs and collapse as in the list. Words stay on one line, cut with an ellipsis.
- **A heading row** for a box inside the table, its items under it, its own form ignored: its title under Item, Start and End, then a cell under each added column, drawn quieter than an item's and without lines between them. It has no dates here.
- **Start / End** show each of the item's dates in the user's row-date words (`map-dates.rowDay`; unlike the date mark, a range is not written numeric). A task item's are its task's, drawn quieter and read-only (the not-allowed cursor, tooltip `The task’s dates`). A click on a task's Item cell puts the caret in its words, as a plain item's; a double-click opens the task.
- **Added columns** hold text. A cell that shows a number, typed or worked out, is set to the right in figures of one width (`12`, `-3.5`, `1,200`: `map-cells.cellNumber`). A cell its column colors is tinted ([colors](#colors)).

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

**Formula…** opens a popover under the column's header (`MapFormulaPopover`, the app's `AnchoredPicker`): an *fx* and one field holding the formula, `=` alone for a column without one, the caret at its end. The names of the table's columns are tinted as they are typed (`MapFormulaField`, a mirror under the field's text; the same field is a cell's editor). Both the column editor and cell formula editors show `MapFormulaAssist`:

- **Autocomplete**: suggests the table's columns (excluding self-reference) and functions (`sum`, `min`, `max`, `avg`, `count`, `round`) as you type, inserting escaped `[Name]` references when needed. A name of several words is one name: whole, it is not offered again (Enter and Tab are the editor's own); part typed, its completion replaces every word typed of it. While a formula editor is open, clicking any eligible added-column header inserts that column's reference at the caret without closing or committing the editor.
- **Live preview**: evaluates the draft formula without mutating the map — in a cell editor for that row, in the column editor against a labeled sample item row — and shows the preview value or diagnostic reason immediately.
- **Enter** keeps it, **Esc** drops what was typed, a press elsewhere keeps it if it reads and drops it if not. The `=` is added when left out. Tab stays in the popover, as in Options… and Color rules…: each holds the keyboard while it is open (`shared/use-popover-focus`), so Tab goes round its own controls and never out to the canvas behind it.
- **Blank** takes the formula off.
- **One that does not read** — a fault of the language, the column's own name (`Refers to itself`), or longer than 500 characters — keeps the popover open, the field marked and the reason under it, until it reads or Esc.
- One step, with the undo bar: `Set the formula of column “…”`, or `Removed the formula of column “…”` (`map-grid.setColumnFormula`, `useMapsStore.setColumnFormula`).

**Renaming a column** rewrites, in the same step, every formula of its table that names it: the columns' and the cells' (`map-formula.formulaWithColumnRenamed`), in brackets when the new name needs them. A formula the new name would take past its limit is left as it is. Removing a column referenced by formulas asks for confirmation first; after removal, formulas naming it show `No column named “…”`.

### Typing over a result and overrides

A cell opens with its own text: its formula as typed, or, when it shows its column's result, empty. Typing over a column's result stores a value or cell-level formula for that row alone and marks the cell as an override (`data-grid-override="manual"` or `"formula"`). Clearing the cell — Delete, Backspace, emptying its text, or choosing **Restore column formula** (in `MapFormulaAssist`, the item's context menu, or the bulk range menu/bar) — restores the column's inherited formula. Leaving an opened cell empty writes nothing.

## Bulk cell editing

Drag or use Shift+Click / Shift+Arrows on editable added-column or date cells to select a rectangular range (`utils/maps/map-grid-bulk`, `useMapsStore.applyBulkCells`):

- **Fill, option, clear, restore**: a floating bulk bar and menu offer **Fill…**, option picker (single options column), **Clear** (restores inherited column formulas without deleting rows or touching folded descendants), and **Restore column formula** for overrides. Delete / Backspace clears directly.
- **Clipboard**: Copy (`Ctrl+C`) writes TSV (`text/plain`) plus `application/x-todo2-map-cells` so Maps-to-Maps paste preserves explicit formulas across compatible tables. Paste (`Ctrl+V`) accepts spreadsheet TSV (single value across selection, or block from active cell). Date and read-only task-date rules validate upfront with no partial writes, committing as one undo step.

## Options

A column can hold **options**: the list of what its cells say, in an order (`MapGridColumn.options`; at most 50, of 100 characters each; none twice in any case). A cell's text is an option when it is one without regard to case or the spaces round it (`map-grid.optionIndex`); any other text is shown as it is.

**Options…** opens a popover under the column's header (`MapOptionsPopover`, the app's `AnchoredPicker`): a row per option — a handle (`DragHandle`, `useSortableRow`: dragged, or moved with the keyboard from it), its name in a field, and the app's `RemoveButton` — and **Add an option** at the foot, which types a new one at the end (Enter keeps it and goes on to the next; a blank Enter, or Esc, ends).

- **On a column with text and no options** the list starts from the texts found in its cells, each once, in the order the rows are read, formulas left out (`map-grid.foundOptions`). That list is stored with the first change, in that change's step, or as the popover closes by a press elsewhere (`Set the options of column “…”`); Esc closes without storing it.
- **A name is renamed in place**: Enter (the focus going on to the next name) or leaving the field keeps it, Esc puts it back. Renaming rewrites, in the same step, every cell that holds the option and every color rule of the column whose value it is (`map-grid.renameColumnOption`: `Renamed option “…” to “…”`). Another option's name is refused: the field is marked on Enter, and put back when it is left.
- **Removing** an option leaves the cells that hold it as they are. The last one removed leaves a column without options.
- Each change is one step, named for what it did (`useMapsStore.setColumnOptions`: `Added option “…” to column “…”`, `Removed option “…” from column “…”`, `Reordered the options of column “…”`, `Removed the options of column “…”`).

**A cell of a column with options** opens its list in the field's place: the app's menu under the cell (`CanvasGrid`'s `CellOptions`, a `MenuPopover`), an entry per option, the cell's own checked and focused. Enter, F2, a double-click or a typed character opens it; a typed character puts the focus on the first option that starts with it, and the menu's own type-ahead goes on from there. Enter or a click picks: the cell is written as a cell is (`Edited a cell of “…”`) and the focus is back on the cell. Esc or a press elsewhere closes it and writes nothing. Delete or Backspace clears the cell, selected or with its list open. A heading row's cell opens the same list. The arrows, Tab and the rest of [the keys](#keys) are a cell's as ever.

## Colors

A column can color its cells by **rules** or by a **scale** (`MapGridColumn.colors`, `utils/maps/map-colors`). `cellColor(column, values, rowId)` gives the color of a row's cell, a hex or none, from what the cell shows (`gridValues`): its text, or the number it works out to; a blank cell, or a formula with no result, has none. A heading row's cell is colored like an item's when it holds a value.

**A tinted cell** carries its color in `--cell-tint` and is filled with it mixed thinly (22%) into what is under it — nothing, a lit row's fill, a selected row's, a typed-in cell's (`MapGrid.module.css` `.tinted`) — so the words keep the theme's own color in both themes, and the focus ring and the typing edge are drawn as on any cell.

**Color rules…** opens a popover under the column's header (`MapColorRulesPopover`): the app's `SegmentedControl` between **Rules** and **Scale**. Every change is written at once (`useMapsStore.setColumnColors`: `Changed the colors of column “…”`, `Removed the colors of column “…”`); a run of typing in one field, or of dragging in the color input, is one step. Switching sides writes the other kind and keeps what the side left held for as long as the popover is open. A swatch opens the app's `ColorPicker` under its row. Esc or a press elsewhere closes it.

- **Rules** (at most 20): a row each of a test (`is`, `at least`, `over`, `at most`, `under`, picked from a small menu), a value (a field; on a column with options, a pick from them), a color and a remove, then **Add a rule**. A new rule is `is` on a column with options (the first option no rule is on) or of text, `at least` on a column that shows a number, in the first preset color no rule has. **The first rule that fits colors the cell.** `is` compares two numbers as numbers and anything else as text, without regard to case; the other tests compare numbers, and on a column with options two options by their place in the list. A rule with a blank value fits nothing. No rule left is no colors.
- **Scale**: a **Low** and a **High** color, a **Middle** one when added (it starts as the color halfway, and is removed again), and for numbers **From** and **To**: blank, the column's lowest and highest number among the table's item rows (heading rows are colored on that scale, not counted in it); a number past an end takes that end's color; all one number, the low color. A column with options has no From or To: its scale runs along the list, first option low, last high, and text that is no option has no color. The colors are mixed in OKLab (`mixColors`), so the steps between are even to the eye; with a middle, each half is mixed on its own. A strip above the ends shows the scale.

## Sorting

**Sort ascending** and **Sort descending** are in every column's menu. A sort writes the rows' order once — nothing is held, and nothing marks the header — as one step, `Sorted “<table>” by <column>` (`utils/maps/map-sort.sortGrid`, `useMapsStore.sortGrid`); rows already in order make no step.

- **Siblings are sorted among themselves at every level**: the table's own rows, each box's rows, the rows under a row. No row changes its parent, and only `order` is written.
- **Items and boxes keep to their own places**: among siblings the items are sorted into the places items held and the boxes into the places boxes held. Boxes are sorted — by their heading row's cell — only when one of them has a value there; by Item they go by their titles; by Start or End they stay where they are.
- **What goes before what**: in a column with options, the options in the list's order; then numbers, low to high; then text, by the alphabet without regard to case, digits read as numbers (`Intl.Collator`). Descending turns each of those round and keeps them in that order. **Blanks are last both ways** (a blank cell, a formula with no result or a fault). Item sorts by the rows' words; Start and End by day, a task item's being its task's. Rows that compare equal keep their order.

## Keys

- A click selects a cell (the app's focus ring, inside its edge); typing replaces its value; Enter, F2 or a double-click edits it in place (in a column with options each of those opens the cell's list: [options](#options)); arrows move between cells when not editing (typing that replaced a cell commits and moves on an arrow); Tab / Shift+Tab move right / left; Enter commits and moves down; Esc puts the value back (on a selected cell, it gives the focus back to the page); Delete or Backspace clears a selected cell; Shift+F10 opens the row's menu; Ctrl+Z undoes from a selected cell.
- A heading row's cells take the same keys. ← and → keep to the row's own cells; ↑, ↓ and Enter go to the next row that has the column, so from Start or End they pass over heading rows.
- A date cell takes what Dates… takes (`2w`, `fri`, `1/18`, `Jan 18`: `utils/followup.parseFollowupInput`, a day typed without a year read as its next one) under the same rules (`map-dates.normalDates`), as one `Set the dates of “…”` step. One that does not read stays open and marked (tooltip `Try 2w, fri, 1/18 or Jan 18`) until it reads or Esc; left by a click elsewhere, its value is put back.
- A committed text cell is one quiet step (`Edited a cell of “…”`), merged with the next commit to the same cell. Unchanged text writes nothing.
- **The Item cell** is the row's words with the list's keys (Enter makes the next item, a new row; collapse, move, details and remove keep theirs), except Tab, which moves to the row's next cell: an item's Start, a heading row's first added column (Shift+Tab stays: it is the first column).

## On the canvas

- The table is the box's stack for a drag: each child of the box and its rows is one group, so items are dragged in, out and within by their Item cell as in a list, and a node dropped on a heading row goes to the end of that box. A dragged item takes its cells. A drop lands among the box's own children, never between the rows of a box inside it.
- A row is its item, or its box, everywhere: a right-click on any cell opens its menu (on a selected row, the selection's); pointing at it lights its lines; a line made by pointing or dragging lands on it over any cell, its end at the Item cell (`link-anchors` ends the words where the ellipsis cuts them) or at the table's right edge. Reveal from the palette and from a timeline row, Show on map and Dates… find the Item cell.
- Collapse, the drag by the header, the push and the selection are the box's as before.
- Rows are selected together as a box's items are ([maps-selection](maps-selection.md#several-items)): Ctrl- or Shift-click on the Item cell, Shift+↑ / ↓ in its words; a selected row is filled across its cells. A click on another cell selects the cell and lets go of the rows; with rows selected, Tab and Shift+Tab indent and outdent them instead of moving across cells.

## Elsewhere

In the Outline a box shown as a table is its list (no cells), in the order a sort left; Copy as text, the palette's search and the timeline read no cells. Save picture and Print draw the table as the Canvas does, light, its cells tinted and columns at their persisted widths, without its controls: no column chevron, no Add a column, no + Add row, no resize handle, no collapse chevron (`data-map-control`).
