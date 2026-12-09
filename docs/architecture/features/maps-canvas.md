# Maps: the canvas

A map's Canvas drawing: parts as boxes and loose items as notes on a free canvas. Its lines and handles are in [maps-lines](maps-lines.md); the rest of Maps — the data, the outline, tasks, undo, the boundary — is in [maps](maps.md).

## What is drawn

`components/maps/MapCanvas` draws the open map; `CanvasNodes` draws its nodes.

- **A part** is a titled box whose items stack themselves: items inside items indented, a part inside a part as a box in the box. A part whose children are all parts, and which is a question or whose children are all options, draws them side by side. The box's width follows its content. Its color (its own, else its type's) is a quiet wash on its box and border (`--part-tint`, `[data-tinted]`), lighter than a note's. Collapsed, it shows its title and a count of what is under it.
- **A loose item** — a top-level item with a place — is a sticky note in its color's tint (its own, else its type's), with any items under it. Notes may overlap each other.
- **Unsorted** is a strip floating over the canvas's right side, listing the top-level items with no place, in their order, and last a blank `New item` line: typing into it adds an item there, which takes the caret. Its header's chevron collapses it to a pill (`Unsorted 2`) that opens it again; the choice is kept per map in this browser (`hooks/maps/use-unsorted-folded`, `todo2-maps-unsorted-folded-<mapId>`). An item made, revealed or typed into Unsorted opens it.
- **A list part** (not a grid, nor one drawn side by side) shows a quiet `+` line at the foot of its stack while it is pointed at or selected, drawn as Unsorted's New item line: a click adds an item there, the caret in it (`CanvasNodes.AddLine`). It is drawn inside the box, whose frame grows by it while it shows, and the grown box is drawn over its neighbors; it is left out of the part's measured size (`data-canvas-add`), so showing it pushes nothing. While it shows, the box's bottom as drawn is under it: a line into the bottom ends there and the bottom handle sits below it.
- Each node shows its collapse chevron, its number in a sequence, its type's icon (a button opening the type picker, tooltip `Type`, a 20px-wide target reaching into the gaps beside it; a plain item without a type shows a dot), its words (a task item's square before them, in the dot's place, [maps-tasks](maps-tasks.md#a-task-item)), its date mark when it has dates ([maps-objects](maps-objects.md#dates)), and a notes glyph (a 16px target) when it has notes. The words and the mark are one run that wraps (`RUN_ATTR`): the mark drops under the words when there is no room beside them, and words break only whole. Words are text until clicked, then a field.
- **A width of its own.** A placed list part or note may have a `width` (canvas units, 140 to 720) set by its width handle; its height follows its content. A part shown as a grid or side by side sizes itself and ignores it.
- The background is dotted, its dots scaling with the zoom.

## Placing things

Everything is placed by hand, with pointer events (not dnd-kit). A press that travels 4 px is a drag.

- **Drag a part by its title, or a note,** to place it. **Drag an item** to reorder its stack, into another part, out onto the canvas (it becomes a note) or into Unsorted. A marker shows where it lands; Esc cancels. The dragged node moves by a CSS transform, so a drag renders nothing else.
- **Double-click the canvas** for a new note there. **Right-click the canvas** for New part here, New note here, New timeline here ([maps-objects](maps-objects.md#the-timeline)) and Add tasks here…. A thing placed so (or by the tool palette) where it would crowd something settles in the nearest free room beside the press (`canvas-push.placeClear`); what was placed stays where it is. A note made and left blank is taken back with no step (`maps-store.withdrawLastStep`), and so is one made by Enter in a note.
- **Inside a part**, Enter, Tab, Shift+Tab and Backspace are the outline's ([maps](maps.md#the-outline)); Enter on a part's title adds its first item; Enter in a note with nothing under it adds a note below it, with the words after the caret. **Tab in a note** that directly follows another note in reading order makes it an item under that note (`canvas-edits.noteUnderPrevious`); Shift+Tab makes it a note again, under that note. Esc leaves the words, its thing selected — a part, note or timeline; an item in a part: that part (none for an Unsorted line) — and a second Esc lets go; it lets go of an armed tool too.
- A thing made by the palette, a menu, the tool palette or a double-click opens with the caret in its words.
- **The push.** Nothing overlaps a part: when a part grows into a neighbor or is dropped onto one, the neighbor moves just far enough out of the way, 16 px clear, and its neighbors in turn (`utils/maps/canvas-push.settleCanvas`, pure over the sizes the canvas measures). Only parts (and timelines) push: a note is moved off a part, never off another note.
- **The push joins the step it follows** (`maps-store.settlePlaces`): on the map exactly as the newest step left it, its places are written into that step, so one Ctrl+Z takes back the line typed and the move. Otherwise — a map grown in the outline, settled on opening the canvas — the places are a quiet write, no step.
- **Order on the canvas is the outline's order**: the outline and Copy as text read the parts and notes left to right, top to bottom, as they sit (`utils/maps/outline.outlineRows`).

## Selection

Parts, loose notes and timelines are selected; items inside a part are not.

- **A click** on a part's title or padding, a note, or a timeline's header or body selects it (a ring of the accent, one style for all three) and types nothing. A click on the words of the one thing selected, a double-click, **Enter** or **F2** puts the caret in its words (a task note: opens the task); a character typed goes nowhere until then. Items inside a part, and Unsorted's lines, take the caret on a click, as in the outline.
- **A drag on the empty canvas** draws the selection box: it takes the parts, notes and timelines it touches (`canvas-push.rectsTouched`), replacing the selection, or adding to it with Shift or Ctrl held. **Shift- or Ctrl-click** toggles one. **Ctrl+A** selects every part, note and timeline. Esc or a click on the empty canvas lets go.
- A drag that starts in a part's padding or a timeline's body moves that part or timeline. Dragging a selected thing moves the selection; dragging another selects it.
- With a selection and no caret: **Delete** or **Backspace** removes it (one step, with the undo bar); the **arrows** nudge it 8 canvas units, 32 with Shift (`canvas-edits.nudgePlaces`), a run of nudges one step (merged until the selection changes), the push following as after a drag.
- Right-click on one of several selected opens the selection's menu: **Group into a part** (the selected notes into a new part where the first sat, in reading order, its title taking the caret: `canvas-edits.groupIntoPart`), Type ›, Color › (all of them, one step), Remove. Shift+F10 opens it from the keys, or the one thing's own menu.
- The cursor says what a press does: `text` over words a click would type into, `grab` over a frame or a row, the default on the empty canvas.
- **The width handle.** The one part or note selected (a list part, not a grid or one drawn side by side) shows a quiet accent grip just inside its right edge, about 10 screen pixels wide at any zoom and 2 clear of the right handle (cursor `ew-resize`): a drag sets its width, held between 140 and 720, its height following its content and its lines following each frame; let go, it is one step (`Resized “…”`, `maps-store.setNodeWidth`), the push following as after a drag; Esc mid-drag puts it back. A double-click gives it its own width again (one step). It is drawn over the edge, so it moves nothing.

## The selection bar

`components/maps/CanvasSelectionBar` floats `MapActionBar` (the line's bar) over the viewport just above what is selected, centered on it, clear of one thing's handles (26 screen pixels; 10 for several or a timeline), and always inside the viewport (`canvas-view.barPlace`). With no room above it is pinned to the viewport's top edge, over the thing's own title rather than a neighbor; below only when the thing is taller than the view. It follows every canvas frame, set straight on the page. It is hidden while a thing is dragged, nudged (the arrows held), resized or typed in, while a box is drawn, a line made or a tool armed. It adds no action of its own: each button does what the menu's entry does.

- **One part:** Type · Color · Dates… · Link to… · More…. **One note:** Type · Color · Dates… · Link to… · Make a task · More… (a task note has no Dates… nor Make a task: they are its task's). **Several:** Type · Color · Group into a part (with a note among them) · Remove · More… (Type and Color leave timelines out). **A timeline:** Shows · Remove.
- **Type** opens the type list the menu has (Edit types… at its foot); **Color** the color picker ([maps](maps.md#the-outline)); **Dates…** its popover; **Link to…** the pointing mode from that thing (from the keys, its picker); **More…** the menu a right-click opens, at the bar, as does a right-click on the bar.
- **Keys.** Tab on the page with a bar shown (the selection's or a line's) goes into it; ← → Home End move between its buttons (one is in the Tab order, the last moved to); Esc gives the focus back to the page, the selection kept. Each button has the app's tooltip, with its key where it has one (Remove: Del; More…: Shift+F10).

## The item's bar

While an item inside a part or a note, a part inside a part, a grid row's Item cell or an Unsorted line has the caret, a slim bar (`CanvasFloatingBar`, `ITEM_BAR_ATTR`) floats in the slot of its outermost top-level part's or note's selection bar, placed by the same rule, so it stays put as the caret moves down a list and covers none of its rows unless pinned; for an Unsorted line it sits beside the strip, on its left, level with the line. It and the part's own bar never show together: **Type · Dates… · Link to… · Make a task · More…**, leaving out what does not apply as the menu does (a task item: no Dates…, no Make a task; a part: no Make a task). Each does what its menu entry does; More… opens the item's menu at the bar. It hides while characters are typed and shows again when typing pauses or the pointer moves. **Alt+F10** goes into it (Tab is the outline's in the words); ← → move between its buttons; Esc puts the caret back. A popover or picker opened from it puts the caret back in the words when it closes.

## The tool palette

`components/maps/CanvasTools` floats at the canvas's bottom center (at its left on a narrow window), drawn as the zoom readout is: **Select · Hand | Part · Note · Timeline · Line**, icon buttons whose tooltips name each and its key. The armed one shows pressed. It is on the Canvas only, and Save picture and Print never draw it.

- **Select** (V) is the default. **Hand** (H) makes a plain drag pan.
- **Part** (P), **Note** (N), **Timeline** (T): a click arms the tool (the cursor a crosshair) and the next press on the canvas places one there, its words taking the caret; the tool goes back to Select. A button pressed and dragged onto the canvas places one where it is let go, a ghost showing where. Esc, or the button again, lets go.
- **Line** (L) arms Link to…'s pointing mode: the node pressed is the line's first end, the next the other (on a handle: that side).
- While the app's undo bar shows over it, it lifts clear of the bar (a short eased move; the reduced-motion rule makes it a jump) and comes back when the bar goes: it reads the undo store's `snackbar` and the bar's place from the page. A right-click on it opens no menu.

## The canvas's keys

`utils/maps/canvas-keys.canvasKey` reads a key pressed with no field holding the caret (on the page, a top-row control, or the tool palette); `MapCanvas` listens on the window, ahead of the page's own keys. Shift+1, Shift+0, Ctrl+A, Delete, the arrows, Enter, F2, Space and the tools' letters are Maps' own: never the app's shortcut registry. A tool's letter arms its tool whether or not anything is selected; no other character does anything (Unsorted's New item line, the Note tool and the palette's New Unsorted Item make one). Esc lets go of an open popover first, then an armed tool (Hand too), then the selection. A key while the focus has fallen to the body counts as on the page.

## Right-click

No right-click on the Maps page shows the browser's menu, nor does nothing; each opens the menu of the thing under the pointer (`MapCanvas.onContextMenu`):

- a line, its label or its bar: the line's (the line selected); an item's words, its field with the caret (and the empty row right of its words), its handle, a grid's or a timeline's row: the item's;
- a part's padding, a grid part past its table, a timeline's body: that part's or timeline's;
- Unsorted (its header, the pill, its blank line): **Add tasks…** and **Collapse** / **Expand**; the zoom readout: its menu; the tool palette: none (nor the browser's); elsewhere the canvas's.

A field keeps the browser's menu only while text is selected in it, for Copy and Paste by mouse (`hooks/maps/map-key-target.keepsBrowserMenu`). The Outline opens the nearest line's menu past its lines, and the Maps top row the open map's tab menu past its tabs ([maps](maps.md)).

## Pan and zoom

- **Space** held and a drag, the middle button, the Hand tool, or a scroll pan; with Space held or Hand the cursor is a hand, and a drag pans wherever it starts. Ctrl+scroll or a pinch zooms around the pointer.
- The readout at the bottom right: − and + step the zoom, the percentage (tooltip `Zoom`) opens Zoom to 100% (Shift+0) and Zoom to fit (Shift+1). The palette's Zoom to Fit and Zoom to 100% are asked of the canvas (`map-dialogs-store.zoomCanvas`), which holds its own pan and zoom. A fit leaves room for the Unsorted strip or its pill and for the tool palette.
- A map opened for the first time in this browser (no view remembered) opens fitted.
- The zoom is held between 25% and 200% (`utils/maps/canvas-view`).
- Each map's pan and zoom are remembered in this browser (`hooks/maps/use-canvas-view`, `todo2-maps-view-<mapId>`), never in the map: view state is not an undo step and not exported.
- Popovers on the canvas close on a press on the empty canvas.
