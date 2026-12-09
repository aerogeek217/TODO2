# Maps: the canvas

A map's Canvas drawing: boxes and notes on a free canvas. Its lines and handles are in [maps-lines](maps-lines.md); the rest of Maps — the data, the outline, tasks, undo, the boundary — is in [maps](maps.md).

## What is drawn

`components/maps/MapCanvas` draws the open map; `CanvasNodes` draws its nodes.

- **A box** is a titled frame whose items stack themselves: items inside items indented, a box inside a box drawn inside it. A box whose children are all boxes, and which is a question or whose children are all options, draws them side by side. The box's width follows its content. Its color (its own, else its type's) is a quiet wash on its box and border (`--part-tint`, `[data-tinted]`), lighter than a note's. Collapsed, it shows its title and a count of what is under it.
- **A note** — a top-level item with a place — is a sticky note in its color's tint (its own, else its type's), with any items under it. Notes may overlap each other.
- **Unsorted** is a strip floating over the canvas's right side, listing the top-level items with no place, in their order, and last a blank `New item` line: typing into it adds an item there, which takes the caret. Its header's chevron collapses it to a pill (`Unsorted 2`) that opens it again; the choice is kept per map in this browser (`hooks/maps/use-unsorted-folded`, `todo2-maps-unsorted-folded-<mapId>`). An item made, revealed or typed into Unsorted opens it.
- **A list box** (not a table, nor one drawn side by side) shows a quiet `+` line at the foot of its stack while it is pointed at or selected, drawn as Unsorted's New item line: a click adds an item there, the caret in it (`CanvasNodes.AddLine`). It is drawn inside the box, whose frame grows by it while it shows, and the grown box is drawn over its neighbors; it is left out of the box's measured size (`data-canvas-add`), so showing it pushes nothing. While it shows, the box's bottom as drawn is under it: a line into the bottom ends there and the bottom handle sits below it. The pointer on one of the box's own handles keeps it pointed at (`data-handle-pointed`, set by `CanvasLinks`), so moving down to the bottom handle leaves the `+` line and the handle where they are.
- Each node shows its collapse chevron, its number in a sequence, its type's icon (a button opening the type picker, tooltip `Type`, a 20px-wide target reaching into the gaps beside it; a plain item without a type shows a dot), its words (a task item's square before them, in the dot's place, [maps-tasks](maps-tasks.md#a-task-item)), its date mark when it has dates ([maps-objects](maps-objects.md#dates)), and a details glyph (a 16px target, tooltip `Details`) when it has details. The words and the mark are one run that wraps (`RUN_ATTR`): the mark drops under the words when there is no room beside them, and words break only whole. Words are text until clicked, then a field.
- **Rows look like task rows.** Pointed at, an item's row (in a box, a table, a timeline, Unsorted) takes a task row's hover: `--color-surface-high`, corners `--radius-chip`. The line being typed in has a list's keyboard cursor: a 1px accent ring, no fill (`.editing`).
- **A width of its own.** A placed list box or note may have a `width` (canvas units, 140 to 720) set by its width handle; its height follows its content. A box shown as a table or side by side sizes itself and ignores it.
- The background is dotted, its dots scaling with the zoom.

## Placing things

Everything is placed by hand, with pointer events (not dnd-kit). A press that travels 4 px is a drag.

- **Drag a box by its title, or a note,** to place it. **Drag an item** to reorder its stack, into another box, out onto the canvas (it becomes a note) or into Unsorted. A marker shows where it lands; Esc cancels. The dragged node moves by a CSS transform, so a drag renders nothing else.
- **Double-click the canvas** for a new note there. **Right-click the canvas** for New box here, New note here, New timeline here ([maps-objects](maps-objects.md#the-timeline)) and Add tasks here…. A thing placed by the tool palette is first moved just enough to lie wholly in view, 16 screen pixels in from the edges and clear of the Unsorted strip (`MapCanvas.inView`). A thing placed so (or by the tool palette) where it would crowd something settles in the nearest free room beside the press (`canvas-push.placeClear`); what was placed stays where it is. A note made and left blank is taken back with no step (`maps-store.withdrawLastStep`), and so is one made by Enter in a note.
- **Inside a box**, Enter, Tab, Shift+Tab and Backspace are the outline's ([maps](maps.md#the-outline)); Enter on a box's title adds its first item; Enter in a note with nothing under it adds a note below it, with the words after the caret. **Tab in a note** that directly follows another note in reading order makes it an item under that note (`canvas-edits.noteUnderPrevious`); Shift+Tab makes it a note again, under that note. Esc leaves the words, its thing selected — a box, note or timeline; an item in a box: that box (none for an Unsorted line) — and a second Esc lets go; it lets go of an armed tool too.
- A thing made by the palette, a menu, the tool palette or a double-click opens with the caret in its words.
- **The push.** Nothing overlaps a box: when a box grows into a neighbor or is dropped onto one, the neighbor moves just far enough out of the way, 16 px clear, and its neighbors in turn (`utils/maps/canvas-push.settleCanvas`, pure over the sizes the canvas measures). Only boxes (and timelines) push: a note is moved off a box, never off another note.
- **The push joins the step it follows** (`maps-store.settlePlaces`): on the map exactly as the newest step left it, its places are written into that step, so one Ctrl+Z takes back the line typed and the move. Otherwise — a map grown in the outline, settled on opening the canvas — the places are a quiet write, no step.
- **Order on the canvas is the outline's order**: the outline and Copy as text read the boxes and notes left to right, top to bottom, as they sit (`utils/maps/outline.outlineRows`).

## Alignment guides

While a box, note or timeline is dragged (alone or with the selection), it snaps (`utils/maps/canvas-snap.snapMove`, pure over the boxes the canvas measured):

- **What to.** Its left, right, top and bottom edges and its two centers meet the same lines of the other top-level things in view, measured once as the drag starts; an end meets a start only where the two do not share the other axis (they would touch, and the push would part them). With several moving, the selection's bounds and the dragged thing's own box both count. Each axis takes its nearest match within **6 screen pixels** (6 over the zoom in canvas units). It also snaps to **equal spacing**: between two neighbors in a row or column at the middle of the room, or past a pair at the gap they keep.
- **What shows.** A thin accent guide along each matched line, spanning the things it joins (`CanvasGuides`, a screen pixel thick at any zoom), and spacing marks with end ticks in the equal gaps. They are drawn on the scaled layer while the drag lasts, take no pointer events, are never stored, and go the moment it ends or Esc puts it back; Save picture and Print draw their own stage, without them.
- **Alt** held turns snapping off for that drag (pressed or let go mid-drag, it applies where the pointer is). The arrows never snap.
- **The drop.** The drag moves in whole canvas units and the snap decides where it lands (a center may land on a half unit); the push then runs from there, and a place that crowds nothing is kept exactly.
- **The width grip** snaps its edge to the upright lines of the things in view the same way, with the guide.

## Selection

Boxes, notes and timelines are selected as things on the canvas; items inside one box, note or Unsorted as rows ([Several items](#several-items)). Selecting one kind lets go of the other.

- **A click** on a box's title or padding, a note, or a timeline's header or body selects it (a ring of the accent, one style for all three) and types nothing. A click on the words of the one thing selected, a double-click, **Enter** or **F2** puts the caret in its words; a character typed goes nowhere until then. Items inside a box, table rows' Item cells and Unsorted's lines take the caret on a click, as in the outline. A task item takes the caret or the selection as a plain one does, and a **double-click** on its words or row opens the task ([maps-tasks](maps-tasks.md#a-task-item)).
- **A drag on the empty canvas** draws the selection box: it takes the boxes, notes and timelines it touches (`canvas-push.rectsTouched`), replacing the selection, or adding to it with Shift or Ctrl held. **Shift- or Ctrl-click** toggles one. **Ctrl+A** selects every box, note and timeline. Esc or a click on the empty canvas lets go.
- A drag that starts in a box's padding or a timeline's body moves that box or timeline. Dragging a selected thing moves the selection; dragging another selects it.
- With a selection and no caret: **Delete** or **Backspace** removes it (one step, with the undo bar); the **arrows** nudge it 8 canvas units, 32 with Shift (`canvas-edits.nudgePlaces`), a run of nudges one step (merged until the selection changes), the push following as after a drag.
- Right-click on one of several selected opens the selection's menu: **Group into a box** (the selected notes into a new box where the first sat, in reading order, its title taking the caret: `canvas-edits.groupIntoPart`), **Align ›** Left, Center, Right, Top, Middle, Bottom (on the selection's bounds: `canvas-snap.alignBoxes`), with three or more **Distribute ›** Horizontally, Vertically (the first and last stay, equal gaps between: `distributeBoxes`), Type ›, Color › (all of them, one step), Remove. Align and Distribute are one step each with the undo bar, the push following. Shift+F10 opens it from the keys, or the one thing's own menu; with nothing selected, the canvas's own menu at the view's middle.
- The cursor says what a press does: `text` over words a click would type into, `grab` over a frame or a row, the default on the empty canvas.
- **The width handle.** The one box or note selected (a list box, not a table or one drawn side by side) shows a quiet accent grip just inside its right edge, about 10 screen pixels wide at any zoom and 2 clear of the right handle (cursor `ew-resize`): a drag sets its width, held between 140 and 720, its height following its content and its lines following each frame; let go, it is one step (`Resized “…”`, `maps-store.setNodeWidth`), the push following as after a drag; Esc mid-drag puts it back. A double-click gives it its own width again (one step); its tooltip says `Width · double-click to reset`. It is drawn over the edge, so it moves nothing.

## Several items

Items inside one box (at any depth, its nested boxes and a table's rows among them), one note's own items, or Unsorted's lines are selected together, as in an outliner: the selection lives in one container, and a click in another starts there. The pure parts are `utils/maps/item-selection`; `MapCanvas` holds the selection (never stored).

- **Clicks.** A plain click still puts the caret in one item. **Ctrl-click** adds an item (the caret's item with it the first time) or takes one out; **Shift-click** selects the run from the last item clicked, else the caret's, to the one clicked, across depths (`itemRun` over `containerRows`: the rows as drawn, a collapsed line's children left out). The item clicked takes the caret. **Shift+↑ / ↓** in an item's words extends the run a line at a time. Fewer than two rows is just the caret.
- **The look.** Each selected row takes a selected task row's fill (`--color-accent-bg-medium`, the list's `.rowSelected`); a nested box its title row; a table's row across its cells (`data-item-selected`). The caret's row keeps its ring over the fill, as a list's cursor sits on a selected row.
- **Letting go.** Esc, a plain click, a character typed (it goes to the caret's item), Enter or a plain arrow end it; so do a press on the empty canvas, on a cell, or on a box, note or timeline.
- **What it does**, each one step on their topmost (`itemRoots`: a parent selected with its children acts once, as the parent), order kept:
  - **Drag** any selected row: they all go, to another place in the box, into another box, into Unsorted (`moveItems`), or onto the empty canvas, where they become notes stacked from the drop by their drawn heights, clear of the boxes, then selected as things (the stack is written into the drop's step). The ghost shows the row grabbed and how many go.
  - **Delete / Backspace** removes them with the undo bar (`Removed 3 items`); the caret goes to the line above. **Tab / Shift+Tab** indent and outdent them together (`indentItems`, `outdentItems`): a run goes in under the line above its first; out of a box or note onto the canvas they become notes stacked beside the box (under the note) and selected. **Alt+Shift+↑ / ↓** moves them together among their siblings. **Ctrl+A** in an item's words selects its words, then every item of its container, then every thing on the canvas. **Shift+F10** opens their menu.
  - **The bar** (`Items`, in the item bar's slot): **Type · Dates… · Remove · More…**. Type sets the type of all; Dates… opens one popover setting the same date on those that are not tasks (each field the date they share, else none; each keeps its other date); More… the menu. Make a task opens Quick Add for one item, so several are left to one at a time.
  - **The menu** (a right-click on a selected row, More…, Shift+F10, the palette): Type ›, Dates…, Remove.
- A table's rows are items: Ctrl- and Shift-click on the Item cell select rows; a click on another cell selects that cell and lets go. With rows selected Tab and Shift+Tab indent and outdent them rather than moving across cells.

## The selection bar

`components/maps/CanvasSelectionBar` floats `MapActionBar` (the line's bar) over the viewport just above what is selected, centered on it, clear of one thing's handles (26 screen pixels; 10 for several or a timeline), and always inside the viewport (`canvas-view.barPlace`). With no room above it is pinned to the viewport's top edge, over the thing's own title rather than a neighbor; below only when the thing is taller than the view. It follows every canvas frame, set straight on the page. It is hidden while a thing is dragged, nudged (the arrows held), resized or typed in, while a box is drawn, a line made or a tool armed. It adds no action of its own: each button does what the menu's entry does.

- **One box:** Type · Color · Dates… · Connect to… · More…. **One note:** Type · Color · Dates… · Connect to… · Make a task · More… (a task note has no Dates… nor Make a task, they are its task's, and has **Open**, F2: the task details). **Several:** Type · Color · Group into a box (with a note among them) · Remove · More… (Type and Color leave timelines out). **A timeline:** Boxes shown · Remove.
- **Type** opens the type list the menu has (Edit types… at its foot); **Color** the color picker ([maps](maps.md#the-outline)); **Dates…** its popover; **Connect to…** the pointing mode from that thing (from the keys, its picker); **More…** the menu a right-click opens, at the bar, as does a right-click on the bar.
- **Keys.** Tab on the page with a bar shown (the selection's or a line's) goes into it; ← → Home End move between its buttons (one is in the Tab order, the last moved to); Esc gives the focus back to the page, the selection kept. Each button has the app's tooltip, with its key where it has one (Remove: Del; More…: Shift+F10).

## The item's bar

While an item inside a box or a note, a box inside a box, a table row's Item cell or an Unsorted line has the caret, a slim bar (`CanvasFloatingBar`, `ITEM_BAR_ATTR`) floats in the slot of its outermost top-level box's or note's selection bar, placed by the same rule, so it stays put as the caret moves down a list and covers none of its rows unless pinned; for an Unsorted line it sits beside the strip, on its left, level with the line. It and the box's own bar never show together: **Type · Dates… · Connect to… · Make a task · More…**, leaving out what does not apply as the menu does (a task item: no Dates…, no Make a task, and **Open** in their place; a box: no Make a task). Each does what its menu entry does; More… opens the item's menu at the bar. It hides while characters are typed and shows again when typing pauses or the pointer moves. **Alt+F10** goes into it (Tab is the outline's in the words); ← → move between its buttons; Esc puts the caret back. A popover or picker opened from it puts the caret back in the words when it closes.

## The tool palette

`components/maps/CanvasTools` floats at the canvas's bottom center (at its left on a narrow window), drawn as the zoom readout is: **Select · Hand | Box · Note · Timeline · Line**, icon buttons whose tooltips name each and its key. The armed one shows pressed. It is on the Canvas only, and Save picture and Print never draw it.

- **Select** (V) is the default. **Hand** (H) makes a plain drag pan.
- **Box** (B), **Note** (N), **Timeline** (T): a click arms the tool (the cursor a crosshair) and the next press on the canvas places one there, its words taking the caret; the tool goes back to Select. A button pressed and dragged onto the canvas places one where it is let go, a ghost showing where. Esc, or the button again, lets go.
- **Line** (L) arms Connect to…'s pointing mode: the node pressed is the line's first end, the next the other (on a handle: that side).
- While the app's undo bar shows over it, it lifts clear of the bar (a short eased move; the reduced-motion rule makes it a jump) and comes back when the bar goes: it reads the undo store's `snackbar` and the bar's place from the page. A right-click on it opens no menu.

## The canvas's keys

`utils/maps/canvas-keys.canvasKey` reads a key pressed with no field holding the caret (on the page, a top-row control, or the tool palette); `MapCanvas` listens on the window, ahead of the page's own keys. Shift+1, Shift+0, Ctrl+A, Delete, the arrows, Enter, F2, Space and the tools' letters are Maps' own: never the app's shortcut registry. A tool's letter arms its tool whether or not anything is selected; no other character does anything (Unsorted's New item line, the Note tool and the palette's New Unsorted Item make one). Esc lets go of an open popover first, then an armed tool (Hand too), then the selection. A key while the focus has fallen to the body counts as on the page.

## Right-click

No right-click on the Maps page shows the browser's menu, nor does nothing; each opens the menu of the thing under the pointer (`MapCanvas.onContextMenu`):

- a line, its label or its bar: the line's (the line selected); an item's words, its field with the caret (and the empty row right of its words), its handle, a table's or a timeline's row: the item's;
- a box's padding, a box shown as a table, past its rows, a timeline's body: that box's or timeline's;
- Unsorted (its header, the pill, its blank line): **Add tasks…** and **Collapse** / **Expand**; the zoom readout: its menu; the tool palette: none (nor the browser's); elsewhere the canvas's.

A field keeps the browser's menu only while text is selected in it, for Copy and Paste by mouse (`hooks/maps/map-key-target.keepsBrowserMenu`). The Outline opens the nearest line's menu past its lines, and the Maps top row the open map's tab menu past its tabs ([maps](maps.md)).

## Pan and zoom

- **Space** held and a drag, the middle button, the Hand tool, or a scroll pan; with Space held or Hand the cursor is a hand, and a drag pans wherever it starts. Ctrl+scroll or a pinch zooms around the pointer.
- The readout at the bottom right: − and + step the zoom, the percentage (tooltip `Zoom`) opens Zoom to 100% (Shift+0) and Zoom to fit (Shift+1). The palette's Zoom to Fit and Zoom to 100% are asked of the canvas (`map-dialogs-store.zoomCanvas`), which holds its own pan and zoom. A fit leaves room for the Unsorted strip or its pill and for the tool palette.
- A map opened for the first time in this browser (no view remembered) opens fitted.
- The zoom is held between 25% and 200% (`utils/maps/canvas-view`).
- Each map's pan and zoom are remembered in this browser (`hooks/maps/use-canvas-view`, `todo2-maps-view-<mapId>`), never in the map: view state is not an undo step and not exported.
- Popovers on the canvas close on a press on the empty canvas.
