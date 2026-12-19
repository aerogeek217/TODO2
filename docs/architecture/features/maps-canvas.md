# Maps: the canvas

A map's Canvas drawing: boxes and notes on a free canvas. Selecting things and items, and the bars over them, are in [maps-selection](maps-selection.md); its lines and handles in [maps-lines](maps-lines.md); the rest of Maps — the data, the outline, tasks, undo, the boundary — is in [maps](maps.md).

## What is drawn

`components/maps/MapCanvas` draws the open map; `CanvasNodes` draws its nodes.

- **A box** is a titled frame whose items stack themselves: items inside items indented, a box inside a box drawn inside it. A box with two or more children, all boxes, which is a question or whose children are all options, draws them side by side (`canvas-shape`). The box's width follows its content. Its color (its own, else its type's) is a quiet wash on its box and border (`--part-tint`, `[data-tinted]`), lighter than a note's. Collapsed, it shows its title and a count of what is under it.
- **A note** — a top-level item with a place — is a sticky note in its color's tint (its own, else its type's), with any items under it. Notes may overlap each other.
- **Unsorted** is a strip floating over the canvas's right side, listing the top-level items with no place, in their order, and last a blank `New item` line: typing into it adds an item there, which takes the caret. Its header's chevron collapses it to a pill (`Unsorted 2`) that opens it again; the choice is kept per map in this browser (`hooks/maps/use-unsorted-folded`, `todo2-maps-unsorted-folded-<mapId>`). The palette's New Unsorted Item and a reveal open it; an item dropped on the pill lands first in Unsorted and leaves it folded. Esc on the New item line gives the focus back to the page.
- **A top-level list box** (not a table, nor one drawn side by side) shows a quiet `+` line at the foot of its stack while it is pointed at or selected (not while it is collapsed with children, nor during a drag, a pan (Hand or Space held), or with a tool or Connect to… armed), drawn as Unsorted's New item line: a click adds an item there, the caret in it (`CanvasNodes.AddLine`). It is drawn inside the box, whose frame grows by it while it shows, and the grown box is drawn over its neighbors; it is left out of the box's measured size (`data-canvas-add`), so showing it pushes nothing. While it shows, the box's bottom as drawn is under it: a line into the bottom ends there and the bottom handle sits below it. The pointer on one of the box's own handles keeps it pointed at (`data-handle-pointed`, set by `CanvasLinks`), so moving down to the bottom handle leaves the `+` line and the handle where they are.
- Each node shows its collapse chevron, its number in a sequence, its type's icon (a button opening the type picker, tooltip `Type`, a 20px-wide target reaching into the gaps beside it; a plain item with no type and no children shows a dot), its words (a task item's square before them, in the dot's place, [maps-tasks](maps-tasks.md#a-task-item)), its date mark when it has dates ([maps-objects](maps-objects.md#dates)), and a details glyph (a 16px target, tooltip `Details`) when it has details. The words and the mark are one run that wraps (`RUN_ATTR`): the mark drops under the words when there is no room beside them, and words break only whole. Words are text until clicked, then a field.
- **Rows look like task rows.** Pointed at, an item's row (in a box, a table, a timeline, Unsorted) takes a task row's hover: `--color-surface-high`, corners `--radius-chip`. The line being typed in has a list's keyboard cursor: a 1px accent ring, no fill (`.editing`).
- **A width of its own.** A placed list box or note may have a `width` set by its width grip ([maps-selection](maps-selection.md#boxes-notes-and-timelines)); its height follows its content. A box shown as a table or side by side sizes itself and ignores it.
- The background is dotted, its dots scaling with the zoom.

## Placing things

Everything is placed by hand, with pointer events (not dnd-kit). A press that travels 4 px is a drag.

- **Drag a box by its title** to place it. Drop in the middle of another list box to nest it. Near the edge the box stays on the canvas. Drag a note to place it, into a box or into Unsorted. Drag an item to reorder it, move it between boxes or drop it on the canvas as a note. Within a list, move sideways by one indent per level. The target parent lights up and an insertion line previews the depth. Esc cancels. A drag never makes a line connect an ancestor and a descendant.
- **Double-click the canvas** for a new note there. **Right-click the canvas** for New box, New note, New table, New timeline, New chart, New board ([maps-objects](maps-objects.md#the-timeline), [maps-chart-board](maps-chart-board.md)), Compare options… and Add tasks…, each with its tool’s icon from the palette (`CanvasTools.ToolIcon`). A thing a tool places goes just up and left of the pointer, so its words start under it (`PLACE_OFFSET`). A thing placed by the tool palette is first moved just enough to lie wholly in view, 16 screen pixels in from the edges and clear of the Unsorted strip (`MapCanvas.inView`). A thing placed so (or by the tool palette) where it would crowd something is slid off the first thing it comes within 16 canvas units of, across or along, whichever is shorter (`canvas-push.placeClear`); what was placed stays where it is. A box or note made and left blank (no words, details or items) is taken back with no step (`maps-store.withdrawLastStep`), and so is a note made by Enter in a note and an item made by Enter with the caret in it (a blank line made above the caret stays); a press in its own item's bar does not leave it. Only its own step is taken back: once any other step followed, or the map changed some other way, nothing is.
- **Inside a box, a note or Unsorted** the keys in an item's words are the outline's ([maps-outline](maps-outline.md#keys)): Enter, Tab, Shift+Tab, Backspace, Alt+Shift+↑ ↓, Ctrl+↑ ↓, Shift+Enter, Ctrl+Shift+Backspace; plain ↑ ↓ move the caret between the lines of the same box, note or Unsorted; Enter on a box's title adds its first item; Enter in a note with nothing under it adds a note below it, with the words after the caret. **Tab in a note** that directly follows another note in reading order makes it an item under that note (`canvas-edits.noteUnderPrevious`); Shift+Tab makes it a note again, under that note; Shift+Tab on an item directly in a top-level box puts it on the canvas beside the box, 16 units clear, a note if it holds nothing. Esc leaves the words, its thing selected — a box, note or timeline, or for an item the top-level box or note it is in (none for an Unsorted line) — and a second Esc lets go; it lets go of an armed tool too.
- A thing made by the palette, a menu, the tool palette or a double-click opens with the caret in its words.
- **The push.** Nothing overlaps a box: when a box grows into a neighbor or is dropped onto one, the neighbor moves just far enough out of the way, 16 canvas units clear, and its neighbors in turn (`utils/maps/canvas-push.settleCanvas`, pure over the sizes the canvas measures). Only boxes (and timelines) push: a note is moved off a box, never off another note. The note being typed in is left out of the push until typing ends.
- **The push joins the step it follows** (`maps-store.settlePlaces`): on the map exactly as the newest step left it, its places are written into that step, so one Ctrl+Z takes back the line typed and the move. Otherwise — a map grown in the outline, settled on opening the canvas — the places are a quiet write, no step.
- **Order on the canvas is the outline's order**: the outline and Copy as text read the boxes and notes left to right, top to bottom, as they sit (`utils/maps/outline.outlineRows`).

## Alignment guides

While a box, note or timeline is dragged (alone or with the selection), it snaps (`utils/maps/canvas-snap.snapMove`, pure over the boxes the canvas measured):

- **What to.** Its left, right, top and bottom edges and its two centers meet the same lines of the other top-level things in view, measured once as the drag starts; an end meets a start only where the two do not share the other axis (they would touch, and the push would part them). With several moving, the selection's bounds and the dragged thing's own box both count for edges and centers, the bounds alone for spacing. Each axis takes its nearest match within **6 screen pixels** (6 over the zoom in canvas units). It also snaps to **equal spacing**: between two neighbors in a row or column at the middle of the room, or past a pair at the gap they keep.
- **What shows.** A thin accent guide along each matched line, spanning the things it joins (`CanvasGuides`, a screen pixel thick at any zoom), and spacing marks with end ticks in the equal gaps. They are drawn on the scaled layer while the drag lasts, take no pointer events, are never stored, and go the moment it ends or Esc puts it back; Save picture and Print draw their own stage, without them.
- **Alt** held turns snapping off for that drag (pressed or let go mid-drag, it applies where the pointer is; for the width grip, at the next pointer move). The arrows never snap.
- **The drop.** The drag moves in whole canvas units and the snap decides where it lands (a center may land on a half unit); the push then runs from there, and a place that crowds nothing is kept exactly.
- **The width grip** snaps its edge to the upright lines of the things in view the same way, with the guide, when the width snapped to stays between 140 and 720.
- The selection's **Align** and **Distribute** are in [maps-selection](maps-selection.md#boxes-notes-and-timelines).

## The tool palette

`components/maps/CanvasTools` floats at the canvas's bottom center (at its left on a narrow window), drawn as the zoom readout is: **Select · Hand | Box · Note · Table · Line · Insert** (Insert reveals Timeline, Chart and Board), icon buttons whose tooltips name each and its key. The armed one shows pressed. It is on the Canvas only, and Save picture and Print never draw it.

- **Select** (V) is the default. **Hand** (H) makes a plain drag pan.
- **Box** (B), **Note** (N), **Table** (G: a box shown as a table, named `Table` with its name selected: [a new table](maps-tables.md#the-table)), **Timeline** (T), **Chart** (C), **Board** (K): a click arms the tool (the cursor a crosshair) and the next press on the canvas places one there, its words taking the caret; the tool goes back to Select. A button pressed and dragged onto the canvas places one where it is let go, a ghost showing where. Esc, or the button again, lets go.
- **Line** (L) arms Connect to…'s pointing mode: the node pressed is the line's first end and the tool goes back to Select; the next node pressed is the other end (on a handle: that side). While it is armed a quiet line over the palette (a status) says `Click a box or note to start a line`, then, while a line made by pointing waits for its other end (Connect to… and Arrow to… too), `Click the box or note to connect to` (`… the arrow points to`). A first press off any node lets go with a notice of what the tool waits for; on a timeline, a chart or a board it says `A line can’t end on a timeline.` (`… on a chart.`, `… on a board.`)
- A tool dragged out and let go over Unsorted, a bar, the palette, the zoom readout or off the canvas places nothing; Esc mid-drag cancels it. With a tool armed, a press in Unsorted does nothing.
- While the app's undo bar shows over it, it lifts clear of the bar (a short eased move; the reduced-motion rule makes it a jump) and comes back when the bar goes: it reads the undo store's `snackbar` and the bar's place from the page. A right-click on it opens no menu.

## The canvas's keys

`utils/maps/canvas-keys.canvasKey` reads a key pressed with no field holding the caret; `MapCanvas` listens on the window, ahead of the page's own keys. Space, Esc, Shift+1, Shift+0, Ctrl+A, Ctrl+D (Cmd+D on macOS), Delete and Backspace, the arrows, Enter, F2 and the tools' letters are Maps' own: never the app's shortcut registry.

- **On the page** (or with the focus fallen to the body): all of them, by the selection — Ctrl+D duplicates the selected top-level things, Delete, Backspace and the arrows act with something selected, Enter and F2 with one thing.
- **On a top-row control, the tool palette or the focus bar**: Shift+1, Shift+0, Esc and the tools' letters only.
- A tool's letter arms its tool whether or not anything is selected. With nothing selected and the Select tool armed, any other character starts an Unsorted item ([Capturing items](#capturing-items)).
- **The keyboard's drawing is the Outline.** Boxes, notes and objects take no Tab stop. The canvas's first Tab stop is a skip link, drawn only while it has the focus (`data-canvas-to-outline`): **Keyboard or screen reader? Open the Outline** switches the drawing and puts the caret in the Outline's first line (`map-dialogs-store.focusFirstLine`). Keys on it are its own.
- **Esc** lets go of an open popover first, then an armed tool (Hand too), then a selected line, then the selection. Selected items: [maps-selection](maps-selection.md#several-items).

## Capturing items

With nothing selected and the Select tool armed, a character typed on the page starts an Unsorted item holding it, as the Outline does. A tool's letter still arms its tool: `utils/maps/canvas-keys.typeOnCanvas` holds it for 0.8 seconds, so tool letters typed one after another only switch tools, and a word that starts with them is captured whole when its next character follows in time. Space stays the pan key. **Alt+I** puts the caret in Unsorted's New item line from anywhere on the page, and a paste on the page goes there (`hooks/maps/use-quick-capture`); a pasted outline keeps its indentation, markers, types and references as in the Outline ([maps-outline](maps-outline.md#paste)), one undo step.

## Comparing options

A box whose boxes are drawn side by side — a Question box, a box holding only Options, or one **Compare options…** made (`form: 'comparison'`; `canvas-shape.sideBySide`) — is a comparison.

- **Compare options…** is in the palette, the blank canvas's menu and a list box's menu (`MapOrganizeDialogs.CompareDialog`, `utils/maps/organize.compareOptions`): a question and at least two options, one a line. On a box, its children become the option boxes in place, keeping their words, details, branches and lines; a task item must be inside an option first.
- **Add option** under the comparison adds an option box, the caret in its name (`organize.addOption`). An option's × removes it with what it holds and its lines, one undo step. With its last option gone the box is still a comparison.
- Under an option, a button per type that means For, Against, a risk or a question (`MAP_KIND_MEANINGS`: the type's meaning, never its icon or name), named and colored as the type, adds an item of that type there. A map without such a type has no button for it.
- The × and the reasons row are seen while the option is pointed at or holds the focus, and are left out of pictures and print.

## Focus

**Focus on box** (a box's menu, the palette) zooms and pans to the box for the moment: its branch and the lines to it stay bright, and a bar names it beside **Connected**, the app's menu (`MapPickMenu`) of the other ends of its lines. Picking one goes there, and the box's name in the bar comes back. Exit focus, or Esc on the page or from the bar, puts back the view from before. Focus is `MapCanvas` state: it ends on leaving the drawing and changes neither the remembered zoom nor the undo history.

## Right-click

No right-click on the Maps page shows the browser's menu (but in a field with text selected); each opens the menu of the thing under the pointer, except on the tool palette (`MapCanvas.onContextMenu`):

- a line, its label or its bar: the line's (the line selected); the selection's bar: the selection's menu, or the one thing's; an item's words, its field with the caret (and the empty row right of its words), its handle, a table's or a timeline's row, a chart's dot, a board's card: the item's (on a selected table row, the items' menu);
- a box's padding, a box shown as a table, past its rows, a timeline's, a chart's or a board's body: that box's, timeline's, chart's or board's;
- Unsorted (its header, the pill, its blank line): **Add tasks…** and **Collapse** / **Expand**; the zoom readout: its menu; the tool palette: none (nor the browser's); elsewhere the canvas's — the item's bar and the items' bar included.

A field keeps the browser's menu only while text is selected in it, for Copy and Paste by mouse (`hooks/maps/map-key-target.keepsBrowserMenu`). The Outline opens the nearest line's menu past its lines, and the Maps top row the open map's tab menu past its tabs ([maps](maps.md)).

## Duplicating and exporting selected objects

- **Duplicate** (`Ctrl+D` / `Cmd+D` on the canvas, or **Duplicate** in a box's, note's, object's, or multi-selection menu) clones the selected top-level items via `utils/maps/map-duplicate.duplicateSelection` in one undo step: allocates fresh map-unique node, column, and link IDs, preserves descendants, cells, column widths and settings, remaps links connecting duplicated items, and rebinds duplicated charts, boards, and timelines when copied together with their source (a view duplicated on its own keeps pointing at the original source). Follows Duplicate map's one-place task rule by stripping `taskId` while keeping words. Places copies in nearby free space (`placeClear`) and selects them.
- **Duplicate structure** (on a table's menu) duplicates a table's frame, columns, widths, formulas, options, and color rules without copying its rows.
- **Copy as picture** and **Save as picture** (in the menu of any selected box, note, chart, board, timeline, or multi-selection) render only the selected top-level items and links between them tightly framed (`MapExportStage`, no Unsorted strip) while building `CanvasContext` from the full map so linked views render their full source data even when their source table is not selected. **Copy as picture** writes PNG to the clipboard via `ClipboardItem` (`MapExportHost`) and shows a notice with a **Save as picture** fallback if the browser denies clipboard access.

## Pan and zoom

- **Space** held and a drag, the middle button, the Hand tool, or a scroll pan (Shift+scroll sideways); with Space held or Hand the cursor is a hand, and a drag pans wherever it starts but in Unsorted: on a box, a note, a timeline's mark, a chart's dot, a board's card or one of their controls (Add row, a column's header or grip, a chart's or a board's count) too, which leave such a press to the canvas (`canvas-context.pressPans`). The click that ends a pan is dropped, so what the drag started on is not clicked. Ctrl+scroll or a pinch zooms around the pointer. A scroll over the Unsorted strip scrolls the strip; Ctrl+scroll there still zooms (`hooks/maps/use-wheel-pan-zoom`). To whatever is open over the canvas a pan or a zoom is a scroll (the world sends one as its view changes): a popover on an anchor (Formula…, Options…, Axes…) follows its anchor, and a menu opened at a point of the canvas closes.
- The readout at the bottom right (`CanvasZoom`): − and + step the zoom through 25, 33, 50, 67, 75, 90, 100, 110, 125, 150, 175 and 200% round the view's middle, the percentage (tooltip `Zoom`) opens Zoom to 100% (Shift+0, round the middle) and Zoom to fit (Shift+1: everything in view, 32 px clear, never above 100%). The palette's Zoom to Fit and Zoom to 100% are asked of the canvas (`map-dialogs-store.zoomCanvas`), which holds its own pan and zoom. A fit leaves room for the Unsorted strip or its pill and for the tool palette.
- A map opened for the first time in this browser (no view remembered) opens fitted.
- The zoom is held between 25% and 200% (`utils/maps/canvas-view`).
- Each map's pan and zoom are remembered in this browser (`hooks/maps/use-canvas-view`, `todo2-maps-view-<mapId>`), never in the map: view state is not an undo step and not exported.
- Popovers on the canvas close on any press on the canvas, keeping what was typed.

## Save picture and Print

Both are in a map tab's menu and the palette ([maps](maps.md#presenting-and-exporting)).

- **Save picture** (`MapExportHost`, mounted by `MapsPage`): the map drawn light, unfolded and off screen (`MapExportStage`), cloned into an SVG `foreignObject` with the page's stylesheets and the font as `data:` URLs (`map-picture`, fonts via `?inline`), drawn on a canvas at twice its size (less for a very large map: at most 16,000 px a side and 40 million in all) and downloaded as `<name>.png` (characters a file name can't hold replaced, at most 120, `Map.png` when blank). The bar says `Downloading <file> — check your Downloads folder.` (the browser may still ask, so it claims no more), or `Couldn’t save the picture.` Nothing is fetched or parsed from a string ([build-and-csp](build-and-csp.md)).
- **Print / Save as PDF…** (the tab menu, the palette, or the browser's own Print while a map is open): on `beforeprint` a print-only light copy is mounted (`html[data-map-printing]`, the print stylesheet in `MapExport.module.css` hiding the rest) with 12 mm margins (a `@page` rule added while printing). From the canvas it is the whole map on one page, turned landscape when wider than tall and enlarged up to 1.5× when small; from the outline, the outline as a document (`MapPrintOutline`). Saving a PDF is the print dialog's.
