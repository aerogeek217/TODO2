# Changelog

What changed in TODO2, newest first. One entry per deployment (a push to `main`, which publishes the online app and
the offline file).

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). TODO2 has no version numbers, so an
entry is headed by its deployment date. Each entry groups its changes as:

- **Added**: new features
- **Changed**: changes to how existing features work
- **Deprecated**: features that still work but are on their way out
- **Removed**: features taken out
- **Fixed**: bug fixes
- **Security**: fixes for vulnerabilities

An entry names the **data version** when the deployment changes how data is stored. A browser's data is upgraded on
first use; an older copy of the app can no longer open it afterwards, nor a backup the newer copy made.

History before 2026-11-19 is in the git log.

## Unreleased

## 2026-12-31

### Added

- **A backup before an update.** When a new version of TODO2 changes how your data is stored, it backs up the data
  first, as it was. Settings › Backups lists it as **before update**. If the browser can't store it, TODO2 asks before
  anything changes: save your data to a file, continue without, or try again.
- **Maps: turn several items into tasks at once.** Select items or notes on a map and choose **Make tasks…** from their
  menu. You see the tasks first, so you can rename them, fill in details or leave some out. One Undo takes them all back.

### Fixed

- **You're told when a change couldn't be saved.** Ticking off, deleting or duplicating a task, or changing its status,
  priority, people or tags, used to jump back without a word if the browser couldn't save it. Now a message says so.
  An import, a restore or a cleanup that fails says so too, and that nothing changed.
- **A quick second Undo counts in Tasks too.** Pressing Ctrl+Z twice in a row takes back two changes, even when the
  first is still being saved. The same goes for Redo. A change to a layout right after an Undo can now be undone as well.

## 2026-12-30

Data version 94. A browser's data is upgraded on first use; an older copy of the app can't open it afterwards, nor a
backup the newer copy made.

### Added

- **Maps**, a second space beside Tasks for laying out a large problem and turning it into pieces you can act on
  (desktop only). Two buttons at the start of the top bar pick between Tasks and Maps. A map holds boxes (titled
  frames), the items inside them and items inside items, notes, lines between them, and an Unsorted list for
  thoughts not yet placed, which always ends with a New item line to type into. Maps are tabs in Maps' own top
  bar, each with a name, an icon and a color of its own as a layout has (Name, icon and color… in its tab's menu,
  and in New map… and Duplicate map…); the open map's tab glows in its color.
  - Type on the Canvas to add to the selected box or note or, with nothing selected, to Unsorted (Alt+I goes there from
    anywhere). Paste a list to keep its
    indentation. Select items across boxes and Unsorted. Group them with Ctrl+G or Move to… a recent, existing or
    new box. Move to… also works in Outline. Drag a row sideways to nest it or back out, or drop a box in the center
    of another list box to nest the whole branch.
  - An empty map says how to start: double-click for a note, just type to capture an item, B for a box, or paste the
    notes you have.
  - The menu of a box, a table, a note or an item shows ten entries at most; the rest are under **More**.
  - **Status** on an idea: give an item, a box or a note one of your statuses from its menu. Its icon shows after the
    words; a task on a map shows its task's.
  - **Status and Type as columns of a table**: show them from a column header's menu, and pick a row's in its cell. Find in
    map narrows by status too.
  - **A board of any box**: New view › Board in a box's menu lays its items out in lanes by status. Lanes from › switches
    to type or to a table's column. Drag a card to a lane to give it that status or type.
  - **Show as ›** in the menu of a box or a note turns it into a box, a note, a table or a comparison. As a comparison,
    it becomes a table with its rows side by side, as options, beside it; point at an option for buttons that add a
    For, Against, Risk or Question item under it. New › Comparison… makes the same from options you type. A box
    already drawn side by side stays so until you pick Comparison beside it.
  - **Focus on box** (a box's menu) enlarges a box and lists what it connects to; leaving focus puts the view back.
  - **Unresolved** counts open questions, risks and comparisons. Find and Unresolved dim unrelated items and
    lines and show hidden matches on collapsed boxes. Mark one resolved in the panel or
    with Resolved in the item's menu; a resolved item shows a check after its words. **Find in map** (Ctrl+F)
    searches words, details, connections and table cells, with type and color filters.
  - Switching between Canvas and Outline continues at the same item. **Outline’s own order** (the map tab's
    menu) lets Alt+Shift+↑ or ↓ reorder the Outline without moving the boxes on the Canvas.
  - **Canvas and Outline**, two drawings of the same map. On the Canvas you place boxes and notes anywhere, and a
    box that grows moves its neighbors out of the way; those an expanded box moved go back when you collapse it. The Outline is an indented list you type like a document
    (Enter, Tab, Shift+Tab), whose lines collapse and expand; paste a bulleted or indented list to add it as a branch.
    The Outline is the drawing for the keyboard and screen readers: the first Tab into the Canvas offers it.
    A new map opens on the Canvas with a first box ready to type into.
  - **On the Canvas** a tool palette makes boxes, notes, tables, timelines, charts, boards and lines: click a tool, then
    the canvas, or drag it out (keys V, H, B, N, G, T, C, K, L). The Line tool says over the palette what to click next. A tool places its thing in free room beside the click rather
    than moving what is there, and a box shows a + to add an item. Drag on the empty canvas to select, Space-drag or
    Hand to pan; a click selects, a double-click, Enter or F2 edits, and Esc after typing keeps the thing selected
    (Esc again lets go). Delete removes, the arrows nudge, Ctrl+A selects all, Shift+1 fits the map and Shift+0 shows
    it at 100%. A right-click anywhere opens the menu of what is under the pointer; Unsorted collapses to a pill.
  - **Paste your notes.** Markdown headings come in as boxes, with the bullets under them kept as they were nested. A
    link comes in as its words, with its address in the details; **Copy link** in the item's menu copies the address.
  - **Move to…** can move boxes, notes and items to another map or into a box on it, in one step; tasks stay tasks. Ctrl+X (Cmd+X) cuts, to
    paste on this map or another. The notice says how many lines to what stays were removed.
  - **All maps** (the arrow after +) lists every map and finds one by name. A map you are done with can be **archived**:
    its tab goes, and it stays in the list, in search and in your backups until you restore it.
  - **Dates** (an item's or a box's menu, a table's Start and End). A day typed without its year is the one nearest to
    the date it replaces, so past dates can be put right as easily as coming ones.
    An End with no Start stays an End, as a one-day date, and a day of another year is written with its year.
  - **Copy and paste.** Ctrl+C on selected boxes, notes, tables or items and Ctrl+V paste them whole, on the same map or
    another; in another app they paste as an outline.
  - **Alignment.** A box, note or timeline you drag snaps to the edges, centers and even spacing of the things around
    it, with thin guide lines; hold Alt to place it freely. Two or more selected things can be lined up or spaced
    evenly from their menu (Align, Distribute). Drag the handle on the right edge of a selected box or note to set
    its width (it snaps too); double-click the handle for the automatic width.
  - **Bars.** Select several items to replace the bottom tools with Group, Move to…, Type and More… where
    applicable. Insert reveals Timeline, Chart and Board. The bar over a single box or note offers Type, Color,
    Dates…, Connect to… and More… (Make a task too for a note). While you type in an item, a
    slim bar offers Type, Dates…, Connect to…, Make a task and More…. Tab (Alt+F10 from an item's words) reaches a
    bar, the arrows move inside it, Esc goes back.
  - **Several items.** Ctrl-click (⌘-click on Mac) collects items across boxes, notes, tables and Unsorted.
    Shift-click or Shift+Up / Down selects a range within one list. Drag them together to another box,
    Unsorted or the canvas. Delete, Tab, Shift+Tab and Alt+Shift+Up / Down act on the selection.
    Set their type on the bar or choose Dates… in More….
  - **Types, colors and details.** Give an item a type (idea, goal, question, decision, risk, option,
    for, against), details behind it (Markdown, in the editor a task's notes have), and number a box's items (Number the items). A box or a note takes its type's color,
    or any color of its own from the app's color picker (Color in its bar or menu). Settings › Maps edits the types
    (name, icon, color, order) the way statuses are edited; a type's icon comes from the same icon picker as a
    status's: one of the types' own glyphs, any of the app's icons, or an emoji. What For, Against, Question and
    Option mean (+ and – in Copy as text, options side by side) stays with the type whatever icon it has. Every
    Type list ends with Edit types…, which opens Settings › Maps.
  - **Lines.** Connect items, notes and boxes with a line or an arrow by dragging from a handle on any side (Shift
    for an arrow; let go on a handle to land on that side), or with Connect › in a menu. Pointing at
    an item lights its lines. Click a line to select it: its bar sets its style (solid, dashed, dotted), its
    arrowheads (none, one, both), its color and its label, and has Reverse and Remove, as its right-click menu does.
    Double-click a line to label it, press Delete to remove it, and drag a selected line's end onto another side or
    another item. A label on a line without an arrowhead reads both ways, so its field offers to make the line an
    arrow, in either direction.
  - **Dates and the timeline.** Dates… in a menu gives an item or a box a Start and an End, typed as in the task
    details (`1/18`, `fri`, `2w`) or picked from the calendar; one date alone is a single day. A dated thing shows a
    small calendar and its dates after its words, written as your task rows write dates; a click opens Dates…. A
    timeline on the canvas draws the dated items of the boxes chosen under Boxes shown ›: a bar from start to end, a
    diamond for a single day, grouped by box, with a line for today. Pointing at a row lights its item, a click on its
    words takes you there, and dragging a bar, one of its ends, a diamond or a box's bracket changes the dates.
    **Scale** on a timeline's bar or menu shows Weeks, Months or Quarters instead of fitting every date: drag the
    date header to move through time, Today brings today back, and an arrow at the edge of a row brings dates
    outside the window into view.
  - **Show as › Table** draws a box as a table: a row per item with its Start and End and columns of your own (the +
    at the end of the header row), typed into like a spreadsheet (click a cell and type, Enter or F2 to edit, the
    arrows and Tab to move), plus **+ Add row** below open tables and **resizable columns** (drag, keyboard,
    double-click to fit the widest entry, or Column width…). Back to a list, the columns and widths are kept.
  - **Tables that start plain.** A new table (the Table tool, G) opens ready to type in: Item, a column of your own
    and three blank rows, which Enter fills in turn. Any column but Item can be hidden, as in a spreadsheet: Hide
    column in its menu. A small mark where it was, **N hidden** under the table, or Show in any header's menu brings
    it back, one column at a time or all; a box with no dates shown as a table starts without Start and End. Item,
    Start and End can be renamed like any column (double-click the header). A date cell has a calendar button (or
    Alt+↓) for the date picker, and a date that can't be read says why under the cell.
  - **Tables that compute.** Type `=` in a cell for a formula over the row's other columns, by name (`=Hours * Rate`),
    or give a whole column one with Formula… in its menu; the column then shows an fx, and a value typed over a
    result holds for that row. A box inside a table is a heading row, where `=sum(Hours)` adds up the rows under
    it. Numbers line up on the right, and a formula that can't be worked out leaves a small mark that says why.
  - **Options, colors and sorting** in a column's menu. Options… gives a column a list to pick from in each cell
    (add, rename, reorder, remove; renaming rewrites the cells). Color rules… tints the cells by rules (is, at least,
    under…, the first that fits) or along a scale from the lowest value to the highest. Sort ascending and Sort
    descending reorder the rows, on Item, Start and End too, each box's rows among themselves.
  - **Formulas and bulk table editing.** Formula editing offers column and function autocomplete, header-click column
    reference insertion, live result previews and diagnostics, override indicators with **Restore column formula**, and
    a confirmation dialog before removing a column referenced by formulas. Drag or use Shift+Click / Shift+Arrows across
    cells to fill values, set options, clear ranges, or copy and paste tab-separated values from spreadsheets (or copy
    explicit formulas between Maps tables) in one undo step. Rows pasted past the last one, or into the Item
    column, are added to the table. A formula's suggestions stay under their cell while the
    canvas pans or zooms.
  - **A chart** (the Chart tool, C) draws a table's rows as dots, one column across and one up, colored by box or by a
    column's colors. Bands cut it into a grid (2 by 2 up to 12 by 12) that a column's rules can shade; at 2 by 2 each
    corner takes a name. Pointing at a dot lights its row and a click takes you to it.
  - **A board** (the Board tool, K) lays a table's rows out as cards in lanes, a lane for each option of a column, in
    rows by box. Dragging a card to another lane sets that row's cell, as Move to lane › in its menu does; a task's
    card has its checkbox.
  - **A comparison of a table's rows** sets rows side by side as options, with each one's values, dates and the rows
    under it as its points. Make one with **New view › Comparison** in a table's menu, **Compare rows** on rows picked in a
    table, or **Rows of a table** in New › Comparison…. It stays linked to the table: a row renamed, a cell typed or
    a row added there shows at once, and a value typed in the comparison is typed in the table, with the same keys,
    option lists and calendar. A click on an option takes you to its row, and its reason buttons add a For, Against,
    Risk or Question row under it in the table. Click a column's name to star its best value: the highest or lowest
    number, or the latest or earliest date. Its menu picks the table, the rows, the columns and the best values.
  - **Charts, boards and timelines from your data.** **New view ›** in the menu of a table or a box makes a chart, a comparison,
    a board or a timeline of it (and **Create board from this column** on options columns), binding directly to the chosen
    source and placing beside it. Named charts, boards, comparisons and timelines are searchable in **Find in map** and
    the command palette. A chart or a board on a map with no table offers **New table**, which makes one beside it; the
    same entry ends its Table menu.
  - **Board totals, Unassigned lane and chart axes.** Boards can show an optional **Unassigned** lane (keeping
    unmatched cell text until moved to a valid lane) and **Lane total** (Sum or Average of a numeric column). Charts
    report coverage (`N of M items shown`) with a clickable list of omitted items and reasons, and **Axes…** configures
    Auto or fixed min/max bounds and independent axis reversal; a reversed axis takes the corner names with it. Axes…,
    Column width…, Fill… and the list of omitted items keep Tab inside while open and give the focus back when closed;
    the board's count of unassigned rows is reached with Tab.
  - **Items that are tasks.** Make a task opens Quick Add on an item's words — carrying the item's map dates into Planned
    and Due (with a single-day Planned/Due switch and editing or clearing before creating, while `/plan` and `/due` in
    Quick Add take precedence) — and Add tasks… brings existing tasks onto the map, found by a filter typed as in the
    top bar. A task item is drawn as a task row: its checkbox where a plain item has its dot, a done task struck
    through, its due date colored as in Tasks. Checking it off checks off the task, typing over its words renames the
    task, and a double-click (or Open, F2) opens it; its details are the task's notes. A task is on one map at most, and
    a task's menu in Tasks has Show on map, which opens the map at the item. A task deleted in Tasks leaves the item on
    the map with the same words.
  - **The command palette on Maps** has Maps' own commands under a Maps heading (new boxes, notes, timelines, charts,
    boards and Unsorted items, everything the menu of the item with the caret offers, the map's name, icon and color,
    the drawing, zoom, the exports, Add tasks…, Map Types…) and Go to Tasks; the Tasks side has Go to Maps. Typing
    finds items and named charts, boards and timelines on every map (the open map's first, each naming its map) and
    tasks on no map; picking an item or object opens its map at it, picking a task opens its details.
  - **Duplicating, presenting and exporting.** **Duplicate** (`Ctrl+D`) clones selected boxes, notes, tables, charts,
    boards and timelines in one undo step (remapping internal links and linked views copied together with their source),
    **Duplicate structure** clones a table without its rows, and columns support **Duplicate column** (its values
    too), **Copy column settings**, **Paste column settings** and **Add copied column**. Collapse all for walking through a map on a shared
    screen; Copy as text, Save picture (a light PNG) and Print / Save as PDF from a map's tab or the palette, plus
    **Copy as picture** and **Save as picture** for individual or multi-selected objects on the canvas.
- The icon picker for layouts and tabs offers eight more icons at the end of its list: question, diamond, diamond
  with a tick, plus, minus, warning, light bulb and arrow.
- Planner: select several tasks with Ctrl-click (⌘-click on a Mac) or Shift-click. A bar at the foot of the Planner
  then plans them for a day, snoozes them, sets their due date or follow-up, or completes them, all at once.
- Planner: Today has a Review button that goes through your late tasks one by one. Late tasks you have planned for
  today are left out.

### Changed

- A calmer top bar. The layout tabs no longer glow: the open one is bright with a line under it in its color, and
  the tabs, the buttons and the filter all sit on one line. The filter field is narrower, and New task (now a soft
  blue +) and History sit right after it in the middle.
- The Settings gear ends every top row, in the same place while you edit a layout and on Maps.
- The storage status moved onto the gear. While all is well the gear is plain and a click opens Settings; how your
  data is stored and backed up is in Settings › Database. A backup error (red), a backup warning or a backup due
  (amber) or old completed tasks to review (gray) puts a small mark on the gear and its words in the tooltip. A
  click then opens the status under the gear, with its actions and a Settings… row. `G` then `S` and the command
  palette still open Settings directly.
- The screen filter stays on when you go to Maps and come back.
- When an export (or a map's picture) goes to the browser as a download, the message now says "Downloading …"
  rather than "Downloaded …": the browser may still ask before it saves the file.
- The command palette (Ctrl+K) lists first the results whose name contains exactly what you typed, so Enter opens
  that task or map item instead of a command that only loosely matches the letters.
- Planner: Today shows the tasks you planned for today first, then a separate Also today part, which you can fold, for
  tasks that are there because they are due, need a follow-up or are late. Drag a task to Planned to plan it for today,
  or back to Also today to clear its plan.
- Task editor and review card: Due and Planned are joined in one block of dates at the right, and the follow-up dates
  below them are grouped the same way. Each date has the color bar it has in a list.
- Quick Add: the / menu starts with /plan, then the other dates and /repeat, and ends with the priorities.
- The Planner's Unplanned holds Important tasks to begin with, where it held Focus tasks.

### Removed

- The Focus priority: the priorities are now Urgent and Important. Every task that was in Focus is marked Important.
  Lists, charts, numbers and other filters that asked for Focus ask for Important instead, and /focus is gone from
  Quick Add, notes and filters. A list you named Focus keeps its name.

### Fixed

- A widget opened larger from the keyboard gives the focus back to its own button when it closes, also right after it
  was opened and closed once before.
- A map copied as text and pasted back keeps numbers in box titles ("1. Discovery"), words before a colon
  ("Decision: paint it"), brackets in a line's label, and the right end of a line where several items share the same
  words.
- In a map, Shift+Tab on a task takes it out as a note, never as a box.
- A duplicated map keeps the order you gave its Outline.
- In a map's tables: two columns can no longer share a name (the second becomes "Cost 2"), a column whose name has
  brackets works in formulas, and $500 and 50% count as numbers in formulas, sorting, boards and charts (50% as 0.5).
- A map never gives a new column, item or line the name inside the file that a removed one had, so a chart or a board
  can't quietly start reading a new column in its place.
- A card on a map's board can be dragged, or moved from its menu, back to Unassigned.
- In a map, Edit… and Delete… in a person's or a tag's menu open right there, over the task you have open. They did
  nothing before. Show tasks and Review, which belong to Tasks, are left out of that menu in Maps.
- A map's chart: Axes… keeps what you typed however it closes, and takes 1,200, $500 and 50%.
- On a map's Canvas, scrolling or zooming in the middle of a drag keeps the item under the pointer, and a selection box
  keeps the corner it began from.
- On a map's Canvas, a pinch on a trackpad zooms as far as the fingers spread, in Safari too.
- On a Mac, Ctrl-click on a map's Canvas opens the menu and no longer changes the selection; ⌘-click still adds and
  takes out.
- Joining items with Backspace keeps details, dates, types and connections. When a join would lose information, both
  items stay in place.
- On a map's Canvas, a new item made by Enter and left without typing (Esc, or a click elsewhere) is removed, as a
  blank box or note is, instead of staying as an empty "Item".
- In Safari, a timeline on a map's Canvas is now as wide as its dates, instead of drawing them past its box and over
  its neighbors.
- In Safari, a table's Item column on a map's Canvas is now as wide as its items' names, instead of cutting them short
  ("Row…" for "Row A"), on the canvas and in a saved picture; a box's longest line no longer wraps its last word.
- On a map's Canvas, an item or a box's title typed past the width of its box wraps onto more lines as it is
  typed, as it is drawn afterward, instead of staying one line high with its start scrolled out of sight.
- On a map's Canvas, the bar over a selected box (a board, a table, a note) no longer covers the Unsorted strip when
  the box sits under it: the bar moves left of the strip, so what was just added to Unsorted stays in sight.
- Typing six hex digits without # in a color field (a status's, a tag's, a person's or a layout's color) now gives
  that color instead of cutting it short after three.
- American spelling: the color picker's names for screen readers (Preset colors, Custom color), and "canceled" in
  the messages after a canceled import, restore, phone download or subtask drag.

## 2026-12-19

### Added

- Lists: a list with no tasks to show has an Add task button in the middle, beside Edit filters, filled in with the
  people, tags, status and priority its filter names. A list whose filter names none of these opens a plain new task.

### Fixed

- Menus: moving the pointer diagonally from an item such as Add tab › to its submenu no longer closes the submenu on
  the way, when the pointer crosses the menu's other rows.

### Security

- **The tools that build the app are updated for two reported vulnerabilities.** One let another computer on the
  network run code through the development server used while working on the app; the other let a crafted version
  number stall a library the code checks use. Neither is part of the online app or the offline file, which work as
  before.

## 2026-12-12

### Changed

- Planner: Delayed and Unplanned are now the left column and the days the right one, and the two columns show from
  480px of width instead of 720px.
- Review: Enter on a typed status update records it with the follow-up and stays on the task, so more can be added or
  its dates set. Enter in the empty line, and Mark followed up, move on to the next task as before.
- Task rows: the priority ring on a checkbox no longer has a tint inside.

### Fixed

- Notes: typing at the start of a bullet or checkbox line could put the text in front of its dash — in a note opened
  on a list line, after deleting the line above one, or after a click in a nested item's indent. The cursor now always
  rests after the symbol. Left arrow from the start of an item goes to the end of the line above.

## 2026-12-07

### Changed

- History: Undo on a row now takes the row out of the list, as Ctrl+Z does, instead of adding a row for the change
  back.

## 2026-12-06, third deployment

Data version 92. A browser's data is upgraded on first use; an older copy of the app can't open it afterwards, nor a
backup the newer copy made.

### Added

- Neglect map: after a box is dragged over dots, the count in the bar under the map (`4 selected`) opens those tasks
  as a list, with Review in its footer.
- Settings › Tasks › New tasks: Status on completion gives a task a status when you complete it, or clears its
  status (No change by default). Undo takes back the status with the completion.
- History: a button in the top bar, before the gear, lists the changes made to tasks by day, newest first:
  completions, new tasks, due and follow-up dates, plans, status, priority, people and tags, back to when the app
  began keeping them. Undo on a row takes back that change on its own, as a new change that Ctrl+Z can take back; a
  row whose field has changed again since has no Undo. A click on a row opens its task.

### Changed

- Task rows: the priority ring on a checkbox is thinner, with a light tint of its color inside. Urgent and Important
  together fade into each other across the box, and Focus is a thin ring just outside the box under its glow.
- Settings › Backups: backups kept from the old file sync now appear as manual backups.
- The undo bar and the New notice now open under the History button in the top bar, the New notice on top when both
  show, instead of at the bottom and the top of the window. A completion's status menu opens below its chip. The
  phone keeps them where they were.

### Removed

- Task rows: a priority no longer tints its row with a glow from the left edge, and Settings › Appearance › Task rows
  › Priority cues no longer has the three glow switches. The semibold switches stay as they were.

## 2026-12-06, second deployment

Data version 91. A browser's data is upgraded on first use; an older copy of the app can't open it afterwards, nor a
backup the newer copy made.

### Changed

- Week load: the usual week is now the number of dates you usually keep in a week (the median over the last 8 full
  weeks), the same unit as the load beside it. It was the number of tasks completed, which counted tasks with no date
  and missed every follow-up kept.

### Fixed

- Week load and Often delayed: a planned day, a due date or a completion taken back with Undo no longer counts as a
  slip. An undo made before this update still counts until it is 8 weeks old.
- A layout duplicated before this update no longer shares its selection, collapsed groups and review with the layout
  it was copied from.

## 2026-12-06

### Fixed

- A note's link whose text ends in a backslash exports to Markdown as a working link; the backslash no longer
  escapes the bracket that closes the link's text.
- Editing a task in the editor changes only that task when it isn't one of the rows you have selected. When it is,
  the change to the other selected tasks and the editor's own are one undo step.
- After Quick Add → Details, the people and tags you named show only as chips, so unchecking one keeps it off the
  task, and the person you picked from two with the same name is the one assigned.
- The workspace's Notes widget shows its messages again, such as a copy that failed or lines that changed while
  converting.
- When the browser's database can't be opened, the app shows "Failed to start TODO2" with the error instead of an
  empty workspace, and no longer suggests clearing site data, which would delete your tasks and in-browser backups.
- A folder backup that fails its self-check waits your "Back up every" interval before trying again, instead of
  writing a new full file every 15 minutes, and only the newest such file is kept.
- Folder backup cleanup always keeps your five newest backups, however old, so coming back after a long break no
  longer leaves just one.
- Back up now waits for you to answer the browser's folder permission prompt, however long you take, instead of
  treating a slow answer as a refusal.
- Data integrity's Clean Up checks the data again before deleting anything. An import, restore or append clears an
  old audit report, and if the data changed since the audit, nothing is cleaned and the new report is shown.
- Duplicating a layout, or copying a widget to another layout, gives the copy its own collapsed groups, prompt
  picks and Review filter instead of sharing them with the original. Layouts duplicated earlier still share them.
- When Move / Copy to layout can't save, a list widget you removed while placing comes back with Undo, its list
  still there.
- A tab's menu offers Copy tasks and Collapse / Expand all groups only for the tab on screen, so it never copies a
  list as it looked earlier.
- A divider drag that the browser interrupts puts the cells back to the sizes they had before the drag.
- The top bar's filter searches for ordinary text that starts with a filter word, such as "no reply from bob",
  "planned outage" or "due diligence", instead of showing an error.
- The usual week in the Planner's week load no longer counts a task that was checked off and then unchecked, so it
  agrees with Created vs completed.
- A Share Number and a count Number on screen together share one history calculation instead of redoing each
  other's.
- A filter chip with a fixed date in another year shows the year, such as "on or before Oct 31, 2027".
- A check-in reply whose Status starts with its own date, such as "(3/4) modules done", keeps that date; only the
  date the email printed is removed.

## 2026-12-05 (second deployment)

### Added

- **The Numbers widget.** Numbers side by side in a cell are now one widget, as the List board is, with two menus.
  The widget's ⋯ menu has **Add number**, **Name and icon…**, Move / Copy to layout (the whole widget), **Remove
  widget** (every Number), Collapse and Edit layout. Each Number has its own ⋯ menu, shown as you point at it (or a
  right-click, or Shift+F10): **Edit number…**, Breakdown, Copy, Open larger, **Move out**, Move / Copy to layout and
  **Remove from widget**.
- **Drag a Number to reorder it** inside its widget. Undo puts it back. A Number dragged outside its widget goes back
  where it was.
- **Move out** puts a Number in a new cell to the right of its widget, as a Numbers widget of its own.
- **Move to layout** and **Copy to layout** for one Number: it lands in the other layout as a Numbers widget of its own,
  with the list it follows.

### Changed

- A Number leaves its widget only through its menu (Move out, Move / Copy to layout, Remove from widget); it no longer
  drags out of a row of Numbers, and no widget drags into one.
- A Numbers widget of one Number looks and works as a lone Number did: its menu holds the Number's entries and the
  widget's, and it takes its name and icon from its Number.
- **Number** in the add menus and the layout editor's tray adds a Numbers widget of one Number; add more from its ⋯
  menu.
- In the layout editor a Numbers widget is a card like any other: it drags whole, its Numbers take no clicks, and its
  card names how many Numbers it holds (`Numbers · 4`). **Merge with** two cells of Numbers makes one widget of all
  their Numbers, and so does **Remove row** or **Remove column** when a cell of Numbers moves into another.

## 2026-12-05

### Added

- Every popup task list (a Number's tasks, a chart's row, a week load day, a cluster, a person's or a tag's tasks)
  has **Review these N tasks** in its footer. It opens the review popup in its place, on exactly the open tasks
  listed; the Review field shows where they came from (`Tasks from “Often delayed”`).
- **Set a status as you complete a task.** The snackbar after a completion shows the task's status (or
  **Status**) beside Undo. Click it to pick a status from the menu; the snackbar waits while the menu is open, and
  Undo takes back the completion and the status together. Tasks completed together all get the status picked.

### Changed

- In the week load popover, the often delayed line opens those tasks in a popup task list; its separate Review
  button is gone (Review is in the list).
- A person's popup task list has its Review in the footer, as every popup list does, instead of under the title.
- The Neglect map and the Breakdown have no Review buttons of their own any more. A zone's word, a Breakdown row
  or one of its counts opens its tasks as a popup list, and that list's Review reviews them with the same filter
  as before (for example `(due soon or followup soon) and stale`, or `@Aisha`).
- The Neglect map's list ends with **Show all N**, which opens the whole zone as a popup list. It replaces
  `N more`, which only appeared past nine tasks.
- A task row's follow-up popup (opened from its follow-up date, its empty flag or the task menu's **Pick a date or
  interval…**) closes as soon as a new date is set: a picked day, a quick interval or a typed date and Enter. It
  stays open if a status update is typed in it. The bulk bar's still stays open for Mark followed up.
- On a phone the undo snackbar puts its buttons on a second line, at touch size, so a long message no longer pushes
  it off the screen.

## 2026-11-30, second deployment

### Added

- **Often delayed tasks get a folded corner on their checkbox.** A task whose dates keep slipping (its due date,
  follow-up or planned day passed or moved on the day, 3 times since you last did it or followed up on time, over the
  last 8 weeks) shows a dog-ear, and its tooltip says how often, for example "Delayed 4 times since Nov 3". Set the
  count in Settings › Tasks › Rules › **Often delayed after** (0 turns it off), and hide the corner with
  **Dog-ears on often delayed tasks** in Settings › Appearance › Task rows.
- The filter word `often delayed` keeps those tasks, in any filter and in the top bar.
- The week load popover counts the often delayed tasks ("5 tasks often delayed · last 8 weeks"), with a **Review**
  button that reviews them.
- The Planner's ⋯ menu has **Review › Today** and **Delayed**, each with its count, to review that group's tasks.

### Changed

- The Review field's sweeps are **Forgotten**, **Needs attention**, **Often delayed** and **No person**. Slipping
  stays on the Neglect map, and a sweep with no tasks is hidden.

### Fixed

- The week load no longer counts a follow-up you undid as done, and no longer shows that undo as a moved follow-up
  date.

## 2026-11-30

### Changed

- The storage indicator's folder backup heading reads as its mode and interval (for example "Folder backup ·
  Automatic · every 1 day") instead of naming the folder.
- The storage indicator no longer lists the browser's own automatic snapshots, only the backups you make: the
  folder's or the exported JSON. The snapshots still run and are in Settings → Backups.
- Shorter labels and less explanatory text across the app. Buttons and settings read more briefly (for example
  "Choose folder…", "Customize…", "Auto next follow-up", "Today's tally"), notes that repeated what the buttons
  already say are gone, and a few explanations moved behind an ⓘ or a tooltip. The storage warnings are one line
  each.

## 2026-11-29, third deployment

Nothing changes in the app. The project's tests now also run on GitHub for every push to the working branch, so a
problem shows there before a deployment instead of failing one.

## 2026-11-29, second deployment

### Added

- **Back up every** (Settings › Database › Backup folder; on a phone, Import / Export): how often a backup is due, in
  hours or days, 1 day to start. With **Back up automatically** on, the backup folder writes a new backup once the last
  one is that old and you've changed something since; otherwise the top bar shows **Backup due** at that point, in
  place of the fixed two weeks. **Remind me later** waits one interval.

### Changed

- **Folder backups never write over a file.** Each backup is a new file named with its date and time, like a manual
  export (`todo2-backup-2026-11-29_21-05-03-123.json`, UTC), and nothing is written when nothing changed.
- **Keep the newest** is now **Keep the last N days**: every backup from those days stays in the folder, older ones
  are deleted (14 days to start).
- The backup folder settings are rows like the rest of Settings, their explanations behind ⓘ, and **Back up
  automatically** shows before a folder is chosen.
- The top bar's storage dot is green while all is well.
- A **Delayed** row in the Planner offers **Today** on hover, in place of Snooze, beside **Unplan**.

### Fixed

- In a narrow, short Calendar, clicking a day opens its tasks in a popover; the list under the month had no room to
  show them.

### Removed

- The one-time **Sync replaced** notice. What the old file sync left in the browser is cleared without it.

## 2026-11-29

### Added

- **Backup folder** (Settings › Database › Backup folder, Chrome and Edge on a computer): pick a folder, such as one in
  OneDrive, iCloud Drive or Dropbox, and TODO2 writes a JSON backup there while it is open: one file a day
  (`todo2-backup-YYYY-MM-DD.json`), written again within the hour after you change something, the newest 14
  kept. It never reads from the folder: to go back to one of them, import it. Turn off **Back up automatically** to
  write only when you click **Back up now**, and set how many files **Keep the newest** keeps. After a browser restart the folder may need your OK again; the top bar says **Folder access
  needed**, and **Back up now** asks for it.
- **Backup reminders.** The storage dot in the top bar (the status button on a phone) shows when you last exported
  or backed up to the folder, the newest backup kept in this browser, and whether the browser promises to keep your
  data. **Backup due** appears when you have changes with no copy outside the browser: a day after the first one if
  you have never exported, or once your last export is 14 days old. **Export JSON backup** or **Back up now** clears
  it; **Remind me later** hides it for a week. On a phone, a backup that was downloaded counts once you say you kept
  the file.
- **A browser with no tasks offers to import a backup:** a banner over the workspace, desktop and phone, with
  **Import JSON backup…**. Dismiss it to start fresh.
- **Import JSON shows what it will import** (tasks, layouts, lists, people, tags) and asks before it replaces this
  browser's data. A file that can't be imported says why, and the message stays until you close it.
- **Backups on a phone:** Settings › Database › Backups lists, makes and restores this browser's backups there too.

### Changed

- An import, or a backup restore, that holds the same person or tag twice on one task keeps one and says so, instead
  of refusing the whole file.

### Fixed

- On an iPhone, holding a task opens its menu, as it does on Android.

### Removed

- **Sync to a file** (Settings › Database › File storage). TODO2 no longer reads or writes your sync file; it keeps
  what was last saved to it. Using that file to move your tasks between computers no longer works: export a JSON
  backup on one and import it on the other. If you connected a file, the top bar says **Sync replaced** once: if you
  changed tasks on another computer since, import that file first (Import / Export › Import JSON backup), which
  replaces this browser's data. Backups the sync made ("sync file" in Settings › Database › Backups) are kept and
  can still be restored.

## 2026-11-26

### Added

- Three filter words take their days from Settings: `stale` (not changed for Settings' **Stale after**),
  `due soon` and `followup soon` (late, or within the due-soon range). A filter using them follows Settings as you
  change them.
- **The Neglect map lists Forgotten tasks too.** A `Slipping | Forgotten` switch over its list picks which; it shows
  Forgotten when nothing is slipping.
- **Review a Neglect map zone.** Slipping, Drifting and Forgotten each have a Review button, beside the zone's word
  and over the list. It opens the review in a popup, its filter the zone written out (`(due soon or followup soon)
  and stale`), so it counts what the map counts.
- **Hide statuses ›** in the Neglect map's menu: tasks with a ticked status leave the map, its counts and its
  Review.
- **Sweeps in the Review widget.** Clicking its empty filter field now lists four ready-made reviews first, each
  with how many tasks it holds: **Forgotten** and **Slipping** (as the Neglect map counts them), **Needs attention**
  (due soon or a follow-up due) and **No person**. Picking one puts its filter in the field, where you can read
  and change it.
- A **▾** at the end of the Review widget's filter field opens the same list of sweeps, people, tags and statuses.
- **Plan ▾** in the Review widget's footer plans the task for a day of this week, or a date you pick, without
  opening the card's ⋯ menu.

### Changed

- **The Neglect map places a task by its due date or its next follow-up, whichever comes first**, so a task you
  have to chase slips too. A task with only a planned day is left off the map: the Planner holds it.
- The Neglect map's untouched line is Settings' **Stale after**, the same days that fade a stale row. Its own
  **Untouched after** is gone. With Stale after off, nothing on the map slips, drifts or is forgotten.
- On the Neglect map, the bottom-left corner is now **Later** (it read Planned, like the Planner), and the strip
  under the plot is **No dates**.
- The light theme's teal is a little deeper, so white text on its buttons and chips is easier to read.
- The tally in the top bar, the Planner's fold chevron and the Neglect map's dots are easier to click: each
  takes a press at least 24px across, drawn as before.
- The Review widget's main button reads **Mark reviewed** when the task will have no next follow-up. It does
  the same as Mark followed up: it records today's review.
- The Review widget's progress says how many tasks are left too: `12 left · 2 followed up`.
- The online app loads a little less at start: the command palette loads the first time you open it, so that
  first `Ctrl+K` can take a moment longer. The offline file is unchanged.

### Fixed

- A link in a task's notes whose address holds a `*` or a backtick copies as one whole link, instead of breaking
  where italics began.
- Double-clicking a Planner row no longer opens its task and closes it again at once.
- Leaving a layout during **Move to layout** before the widgets are placed, and choosing **Save**, no longer saves
  the layout without them or leaves behind a layout made for them: the move is called off, both layouts stay as
  they were, and a notice says nothing moved.
- In Edit layout, **More** in the widget tray is never cut off in a narrow window, and a short row's header hides
  its `fit` / `folded` mark instead of cutting it mid-word.
- The Neglect map's axis labels no longer run into each other in a small map: the due-soon mark (`+3d`) and the
  `30d` mark step aside where there is no room for them.

### Security

- **The online version no longer loads its font from Google.** It uses the copy built into the app, as the offline
  file does, and its security policy now lets the page load nothing from another site. It no longer tells a site
  you follow a link to where you came from, as the offline file already didn't.
- Notes copied or pasted no longer keep a link to another computer that names no scheme (`//host`,
  `\\server\share`, or an address with a backslash): the link's text stays, its address is dropped. Brackets in a
  pasted link's text no longer split it into another link.
- Very long notes and Review filters can no longer freeze the app for seconds: the Markdown export and the Review
  box's suggestions read them in one pass.

## 2026-11-25, second deployment

### Changed

- **The Priority sort is a ladder:** Urgent first, then Important, then Focus, each one splitting the one before.
  Urgent + Important + Focus comes first, then Urgent + Important, Urgent + Focus, Urgent, Important + Focus,
  Important, Focus, then no priority. Focus used to come first, whatever else a task was. Reviews sorted by priority
  follow the same order.
- Every list sort breaks a tie with the list's hand order, and the Planner's Unplanned tray with its own hand order.
- **More tags show on a row** when the list's tasks have no dates, notes, status or people: the tags take that
  room instead of the title. The Planner's Unplanned tray, which often has no dates, gains the most.

## 2026-11-25

### Changed

- **A larger clear at the start of the Review box** and of a list's "Pick a person" field: the top bar's funnel,
  red while the field holds something; a click clears it. It replaces the small × at the field's end. The × on each
  name in these fields, and in the top bar's, is a little larger.
- The top bar's tally of today's finished tasks sits at the right, just before the sync dot, instead of just after
  the filter bar.
- The Planner's Unplanned tray can be sorted as a list is: the sort button at the end of its filter line offers a
  list's sorts and their direction. Dragging a row within a sorted Unplanned switches it to Manual, keeping the order
  you dropped.
- List board tiles are only as wide as the longest list name, so more fit on a line. When hiding the lists' icons would
  fit the tiles on fewer lines, the icons are hidden.

## 2026-11-24, second deployment

### Added

- **Right-click a task in a review** for the task menu: a row of the queue, or the card's title row. It acts on
  that one task.
- **See the tasks behind the week load chart.** Click the filled or empty part of a day's box to list its tasks:
  the dates that were kept, or those that slipped (late, moved or removed) or are still ahead.

### Changed

- **A widget's icon is the one it has, everywhere.** A tab with no icon now shows none in its tab strip and popup, as
  the List board already did, instead of a stand-in. New widgets are given their kind's icon, which you can change or
  set to No icon in Name and icon…; the List board now shows a list's icon even when it is the plain list icon.
- **The week load meter is in every Planner.** Where the Planner's top line has no room for it (a cell of tabs, the
  widget popup, the phone, a narrow widget), it is a slim bar across the top of the Planner.
- **Narrower List board tiles.** A tile no longer shows its task count (it is in its tooltip and its squares), and
  its due and follow-up counts sit as a badge on its top corner, so a tile is only as wide as its name needs.

## 2026-11-24

Data version 90. A browser's data and a sync file are upgraded on first use; an older copy of the app can't open
them afterwards.

### Added

- **Week load in the Planner.** A small meter in the Planner's top line shows this week's dates against your usual
  week. Click it for the week day by day: a box per kind of date (due, follow-up, planned), filled as far as those
  dates were done, with your usual load marked for each day. Step back up to 8 weeks to see what slipped, or ahead
  6 weeks to see what is already set. Where the Planner has no top line, open it from the widget's ⋯ menu
  (**Week load…**).

### Changed

- **Planned days are recorded in a task's history**, so past weeks can show how plans went. Weeks before this
  update show due dates and follow-ups only.
- **Expand row and Expand column look alike.** Both are now a bordered button with the same unfold icon — up and down
  for a collapsed row, left and right for a collapsed column. The cell menu's Expand row and Expand column show the
  same icon.
- **List board tiles fit their names and wrap.** Every tile is the same width — as wide as the longest name needs —
  and tiles fill each line, wrapping onto more lines instead of hiding the extras behind a "+N" card. A List board's
  row always stays tall enough to show every card.
- **Slimmer List board tiles.** A tile shows its task count only when it has no colored capsule (the count is in its
  tooltip), drops the list icon every list shares (an icon or emoji you picked still shows), and has tighter padding.
- **A task's title looks like a field while you edit it.** In task details and on the review card, the title shows a
  box when you point at it and an outlined box while you type in it.
- **The Planner's "N done" opens the tasks done today.** Clicking the count under Today lists them in a dialog, as
  clicking the top bar's tally marks does.

### Removed

- **Pivot widget.** Pivot widgets are removed from every layout; a cell that held only a Pivot closes, and its
  neighbor takes its space. Breakdown and Created vs completed stay.

### Fixed

- **Clicking one cell, then another, in Edit layout no longer combines them.** A click now only selects a cell. To
  move, swap or join cells by clicking, press **Move** on the selected cell's toolbar first (or Space); dragging works
  as before.
- **A Number drags to either end of its strip.** Dragging a Number to the first or last place in a wide row of Numbers
  works again.
- **A List board's row shrinks to its cards.** A row holding a List board can be made as short as one line of its
  cards, without empty space under them.

## 2026-11-23, second deployment

Data version 89. A browser's data and a sync file are upgraded on first use; an older copy of the app can't open
them afterwards.

### Added

- **Today's tally opens a list.** Click the tally marks in the top bar to see the tasks you completed today.
- **Show widget names** (Settings › Appearance › Theme). Off by default: a widget alone in its cell (Notes, the
  Neglect map, Work clusters, the Planner, the List board) no longer spends a line on its name. Turn it on to bring
  the names back.
- **Collapse a column.** Hover the line between two columns and press ◂ or ▸ on the small pill that appears: that
  column folds to a thin strip naming its widgets, and the other columns take its room. Click a name to open that
  widget larger; click ›‹ at the strip's top to bring the column back. Collapse column is also in a widget's ⋯ menu
  and in the column's menu while editing the layout. A collapsed column is saved with the layout, so it syncs.
- **The same pill collapses rows.** Hover the line between two rows for ▴ ▾: collapse the row above or below.

### Changed

- **The List board replaces Shortcuts and the List wall.** One widget (Add widget › Tasks › List board) shows a tile
  per list: the lists you pick from any layout, or every list in this layout — choose with Which lists in its ⋯ menu.
  A tile shows the list's icon, badge and count, a colored square per open task (overdue, due soon, follow-up late,
  on track, stale; click one to open the task), then its first task titles as room allows. Click a tile to open the
  list; a list of this layout also offers Show in its cell. Tiles are narrower, so more fit on a row, and the color
  legend ends each tile's tooltip. Your Shortcuts widgets become List boards of the lists you picked, and each List
  wall becomes a List board showing this layout's lists.
- **Calmer layout editing.** Edit layout gives the cards room: a margin around the layout and wider gaps between
  cells (the cards shrink a little while you edit). Column letters and row numbers sit in that margin, outside the
  cards, and light up for the card you select. The plus signs are gone: select a card and labeled tabs beside it add
  a Row above, Row below, Column left or Column right, showing the new row or column while you point at them. The
  selected card carries its own toolbar (Split, Merge, Remove and its menu), and each neighbor it can merge with shows
  a button such as "Merge as tabs with Tasks" that shows the result before you click.
- **The funnel clears the filter again.** One click on the top bar's funnel clears every filter, and the snackbar's
  Undo brings it back. Pausing moved to a small ⏸ button at the right end of the filter field, which shows while a
  filter is on; ▶ resumes it.
- **Due and Planned are date fields, like Follow-up's.** In the task editor and the review card, type a date
  (`fri`, `11/30`, `2w`) or click the calendar once to pick one. Repeat is the ↻ button in the Due field, lit while
  the task repeats: click it to set Repeat every or Stop repeating. Planned takes today or later, and its × clears the
  plan.
- **The Planner's plan is a day, or none.** Tasks are no longer put in Unplanned by hand: Unplanned shows the tasks
  with no day that its filter brings in (Focus tasks, to begin with). Unplan, and dropping a planned task on
  Unplanned, clear its plan, so it goes back to its own date's day; one with no date in the week leaves the Planner,
  and the snackbar says so with Undo. Delayed's button is now Clear plans. Plan for day no longer offers Unplanned,
  and filters lose "held in Unplanned" (`unplanned`). Tasks you had set aside in Unplanned go back to their own day.

### Fixed

- In Edit layout, the selected card's toolbar no longer runs off the right edge of the window or covers the card
  above it, and a collapsed card shows its name once.
- The Planner's done tasks open again: click a title on Today's "done" line to open that task.

## 2026-11-23

Data version 87, unchanged — and now the oldest this version reads (see Removed).

### Added

- **Shortcuts.** A new widget (Add widget › Tasks › Shortcuts) keeps lists from any layout in reach: a tile per list
  shows its icon, its due and follow-up badge, how many tasks it has, its first few tasks and its layout. Click a tile
  to open the list over the layout you are on. Add lists with Add a list, remove one from its right-click menu and
  drag the tiles into the order you like. In a smaller cell the tiles drop their task titles first, then sit in one
  line, then become rows.

### Changed

- **A wider task editor.** The task editor is 1040px wide and the facts row gives Status room for its full name; Due
  and Planned are a little wider too. A review card keeps the six facts on one line from about 770px.
- **A full calendar day shows ticks, not `+6 more`.** When a month day or week row can't show every task, its last
  line draws a tick for each task left out, as the Planner's strip does: solid for a due date or follow-up, hollow for
  a plan. A click still opens the whole day.
- **Unplanned filter.** The Planner's ⋯ entry and the words under Unplanned are named **Unplanned filter**.
- **Reset plan names what leaves.** When a reset would take tasks out of the Planner — held in Unplanned, or on a day
  only because they were planned — the question lists them before you confirm.
- **Plan for day** no longer opens with a "Plans it for that day" line.

### Removed

- Backups, exports and sync files saved before the 2026-11-22 version (data version below 87) no longer load, and
  neither does a browser's data from before it: open them in the 2026-11-22 version first.

## 2026-11-22

Data version 87. Older copies of the app will refuse the data once it is upgraded: update them, the offline file on
another computer included.

### Added

- **The planned date, shown and set like due and follow-up.** The day you plan to work on a task (the Planner's plan)
  now appears wherever dates do:
  - **On the Calendar**, with a new **Plans** toggle beside Due and Follow-up. A plan is a line with a hollow bar;
    drag it to another day to plan the task for that day (its due date and follow-up stay put). A plan whose day has
    passed shows faded. When you drop a list row on a calendar day showing more than one kind of date, the menu
    offers **Plan** beside Due date and Follow-up (`P`).
  - **In filters.** The date filter has **Planned**, with Any, None and **Only tasks held in Unplanned**. Filter
    expressions take `planned` like any date word (`planned fri`, `planned < today`, `planned none`) and the shortcut
    `unplanned`; the Syntax sheet lists them.
  - **In lists**: sort by Planned (earliest first), or group by it: Delayed · Today · This Week · Later · Unplanned ·
    Not planned.
  - **In task details and the review card**, as **Planned** beside Due: click it to plan the task for a day, hold it in
    Unplanned or clear the plan. It says when the plan falls after the task's due date or follow-up, and offers the
    Planner's fixes. The Review widget's medium card shows it too.
  - **In Quick Add**: `/plan fri` plans the new task for that day.
  - **Pick a date…** in every **Plan for day ›** menu plans any day, not only this week's.
  - Setting a plan never changes a task's Modified date, wherever you set it.
- **Choose what joins the Planner's Unplanned tray.** Unplanned used to take Focus tasks with no date; now it takes
  whatever its filter says (Focus to begin with), such as `/focus or #errands`, or nothing at all, so only what you
  unplan by hand is there. Click the filter's words under Unplanned, or **What counts as unplanned…** in the widget's
  ⋯ menu.

### Changed

- **The date filter picks its date from a menu.** One button names the date being edited, with how many dates are
  filtering; its menu lists every date, the filtering ones lit with what they filter.
- **A more compact facts row** in the task editor and review cards. Priority shows as three icons (Urgent tinted when its due
  date makes the task urgent), Due and Planned put their words under the date, and a task's repeat is set by clicking its due
  date. All six facts stay on one row, with the editor back at its usual width.
- **Picking a day plans that day**, even the task's own due or follow-up day: in Plan for day ›, Snooze and an
  Unplanned row's Today button. Only dragging a task in the Planner onto its own date's day clears its plan.
- **A plan on a task's due day stays a plan.** It is placed and flagged in the Planner like any other plan, and goes to
  Delayed once the day has passed.
- **Small calendars mark their days with ticks**, as the Planner's day strip does: a solid tick per due date and
  follow-up, a hollow tick per plan. This applies to the Calendar's small and medium faces and its compact month; the
  full month keeps its heat map.
- **The Planner's day strip hides when there's no room** for its tiles' ticks. The week's range and arrows then move up
  to the top line, or to a slim row in a cell of tabs.
- **The calendar's toggles show only their icons below 690px** of widget width (was 620px), so the Plans toggle fits.
- **A list's Add task shows what the new task will get.** Quick Add now opens with the list's people, tags and status
  already shown as chips, as if you had typed them (its priority flags already showed). Remove a chip with its × and
  the task goes without it; a status you type replaces the list's; people you type are added beside the list's.
  Details takes the same values into the task editor, the list's status included.

## 2026-11-21, fifth deployment

Nothing changes in the app. This deployment reorganizes more of the project's developer documentation.

## 2026-11-21, fourth deployment

Nothing changes in the app. This deployment reorganizes the project's developer documentation.

## 2026-11-21, third deployment

### Added

- **The Planner in a tall, narrow cell.** When the Planner sits in a narrow column that is much taller than it is
  wide, Delayed and Unplanned are docked under the days instead of after them, so they stay in view and you can
  always drop a task on Unplanned. Drag the dock's top edge to share the height between the days and the trays
  (double-click it to reset), or fold the dock to a single bar, which still takes a drop to Unplanned. In this
  layout the day tiles keep their date marks, the week arrows move up beside the range, and a line under the tiles
  shows which days are in view as you scroll.

### Fixed

- **The cobweb on a stale task fills its corner.** Its threads now fan evenly across the whole corner of the
  checkbox, and its arcs reach both sides of the box.

## 2026-11-21, second deployment

### Security

- **Imports check the ids that link rows together.** A file whose task, person, tag or list links aren't whole
  numbers is refused with a message, instead of storing links that point nowhere.
- **Stricter guards against leaving the app.** The build and the code checks now also refuse any code that would
  navigate the page to another address, so the offline file stays offline as the app changes.

## 2026-11-21

### Added

- **Plan any task from anywhere.** Every task's right-click menu, and the ⋯ menu in the task editor and the review
  card, has **Plan for day ›**: today, the next six days, or **Unplanned**. A task with no date or Focus can now be
  held in Unplanned, by the menu or by dropping it there, and joins the Planner with its corner flag. **Clear plan**
  takes the plan back off; it reads **Remove from Planner** when that takes the task out of the Planner.
- **Remove and Clear on the Planner's Unplanned rows.** A row held there shows **Remove** beside Today, or **Clear**
  when its date or Focus keeps it in the Planner anyway. A row's menu in the Planner also has Clear plan.

### Changed

- **A task in the Planner's Unplanned tray offers Today instead of Snooze.** Nothing there is planned, so there was
  nothing to put off: Snooze only planned it for tomorrow. Its hover button is now **Today**, which plans it for
  today. Its menu has no Snooze; Plan for day › still offers every day.
- **The Planner's Move to day › is now Plan for day ›**, in a row's menu.
- **Reset plan asks before it clears anything.** It says how many plans it clears, and how many of those tasks then
  leave the Planner.

### Removed

- **The Planner's Today no longer ends with an Add task row.** Add tasks from Quick Add or a list.

### Fixed

- **Calendar entries have a right-click menu.** Right-clicking a task in the calendar, or in a day's "+N more"
  popover, opened the browser's menu. It now opens the task menu, Shift+F10 and the Menu key too.
- **Deleting a selected bullet line in notes took the bullet off the line below.** Selecting a whole list line by
  dragging down to the start of the next one, then pressing Delete or Backspace, left the next line as plain text.
  Now the lines below keep their bullets and checkboxes.

## 2026-11-20, second deployment

Data version 86.

### Changed

- **The Planner is a scratch pad: planning a task never changes its dates.** Dragging a task to a day only plans it
  there. The earlier behavior, where dragging a follow-up task moved its follow-up date, is gone. A task you haven't
  planned sits on the day it is due or due for a follow-up, so an untouched Planner matches the Calendar.
- **One list of days, two trays.** Today and the days after it are one scrolling list on the left. On the right, on a
  darker ground, are **Delayed** and **Unplanned**. A click on a day in the strip scrolls the list to that day.
- **A plan you didn't get to goes to Delayed** instead of joining Today by itself. The **Unplan** button between the
  trays moves every Delayed task to Unplanned.
- **The strip shows real dates and plans separately:** a solid tick for a due date or follow-up that falls on a day,
  a hollow tick for a task planned there. A thin rule marks where the week turns.

### Added

- **A flag on placed tasks.** A task you planned or set aside carries a small folded corner, so you can tell your plan
  from what the dates alone would show.
- **Planned past a date.** When a plan falls after a task's due date or follow-up, that date shows as late and a tag
  after the title says by how much (`1 day after due`). The tag offers two fixes: move the date to the planned day, or
  plan the task for that date.
- **Snooze and Unplan** on a row's hover and in its menu. Snooze moves the plan to the next day. Unplan sets the task
  aside in Unplanned; any task can go there, and one with dates keeps them and shows the day it came off.
- **Reset plan,** in the Planner's header and its menu: put placed tasks back for the whole week, for today only, or
  for the Delayed ones.

### Removed

- **The "Focus, no day" group** is now Unplanned, and the "No day" entry in a row's Move to day menu is replaced by
  Unplan.

## 2026-11-20

Data version 85.

### Added

- **Planner widget.** A Today list beside a strip of the next seven days. It gathers your Focus tasks and everything
  due or due for a follow-up in the week, each on its day; Focus tasks with no day wait in their own group.
  - Drag a row onto a day, or use **Move to day ›** in its menu, to plan it. A row that is on its day because of its
    follow-up gets its follow-up date moved; any other row gets a **Do day**, a planning date that only the Planner
    shows. A due date never moves. A label on the dragged row says which date will change.
  - Today is in your own order: drag rows to arrange them. An unfinished Do day carries over to Today by itself.
  - Planning a task does not count as working on it, so a neglected task still fades and gathers its cobweb.
  - The arrows move the strip a week at a time. Narrow cells and the phone show one column.
- **A start screen that explains a slow launch.** After a few seconds on `Loading…` it says which step is waiting
  (opening the database, checking the sync file, loading tasks) and offers Reload. While the browser is being asked
  about the sync file it also offers **Continue without the file** and **Forget the sync file…**, which removes only
  the app's link to the file: your tasks and the file itself are untouched.

### Fixed

- **Launch could wait forever on the sync file.** When the browser never answered about the attached sync file (seen
  after a browser restart), the app stayed on `Loading…` with no way in. The browser now gets five seconds: if the
  link can't be read the app opens without the file and the storage pill shows **Sync off** until you reload or attach
  the file again, and if only the permission check is silent the usual Grant access question appears, noting that the
  link could not be checked. Either way your edits are tracked, so the file is never loaded over them later.

## 2026-11-19

Data version 84.

### Added

- **Breakdown:** a count column can show the days since the row's oldest follow-up after its count (`3  23d`), turning
  yellow past a threshold you set. Its heading has an `age` toggle that sorts by it, and a click on the age reviews
  those tasks. A new People breakdown's Follow-up column shows it by default.
- **Settings › Tasks:** you choose the quick follow-up intervals (the `1d 1w 1m 3m` buttons beside a follow-up date).
- **Review card:** the title is edited in place, the Created and Modified dates show beside it, and a ⋯ menu offers
  Open in editor, Duplicate, Make subtask of… and Delete.
- **Calendar:** a click on a date opens that day's tasks.

### Changed

- **Repeats are any interval.** A task's repeat is typed (`Repeat every 2w`, `3d`, `1m`, `1y`) instead of picked from
  a fixed list, and reads back as `Every 2 weeks · next Mon, Dec 7`. Existing repeats are converted.
- **Date filters take typed intervals.** A Relative end is typed as an interval from today (`+2w`, `-1m`, `today`),
  and filter expressions read weeks, months and years the same way (`due <= +2w`).
- **One × everywhere.** Every pill's remove, every field's clear and every dialog's close use the same centered
  button.
- **List wall:** a task's priority is drawn as it is on the task's checkbox.
