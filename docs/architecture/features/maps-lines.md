# Maps: lines and handles

The lines between items, notes and parts on a map's Canvas, the handles they are drawn from, and selecting, making and styling a line. The canvas itself is in [maps-canvas](maps-canvas.md); the rest of Maps — the data, the outline, undo, the boundary — in [maps](maps.md).

## Lines

`components/maps/CanvasLinks` draws the open map's links in the canvas's scaled layer, over the boxes and notes and under the Unsorted strip.

- **What a line joins.** Items, notes and parts — a part at any depth, collapsed or not, drawn as a grid, or a heading row in a grid — never a timeline, nor a part and what is inside it; two nodes are joined by one line at most (`utils/maps/map-links.checkLink`).
- **Its sides.** Each end keeps to a side when one is stored (`fromSide`, `toSide`: left, right, top, bottom); else the side is chosen (`utils/maps/link-path.linkShape`): it leaves past the first node's words and lands on the other's left when that lies to the right; leaves from the first's left and lands on the other's right when that lies wholly to the left; between two boxes or notes one wholly above the other, from the bottom of the upper to the top of the lower; else it loops out to the right. With one side kept, the other end takes its side nearest it. An item in a stack or a grid has a left and a right; a box and a note all four. A side a node has not (an item's top) is chosen as if none were kept. The curve leaves each side straight out.
- **Where an end is drawn** is read from the page (`link-anchors.anchorsOf`): an item in a stack past its words on their last line and before its first glyph (a grid row's right end at the table's right edge, never across its own cells); a note or a box at its left and right edges by its title (a note's first lines) and the middles of its top and bottom as drawn (under a part's `+` line while it shows). A node collapsed away is drawn at the outermost collapsed box or line it is in (`map-links.shownEnd`), on that box's chosen side. An Unsorted item's line stops at the strip's edge.
- **Its look** (`utils/maps/link-look`): a stroke (solid, dashed, dotted), heads (none, one at its `to` end, both) and a color of its own (a hex; else muted with no heads, a step brighter with any). They are independent. A line stores only what differs from what its heads imply — a plain link is dashed with no head, an arrow solid with one — so a line made before lines had a look draws as it always did, and a new line is a plain link or an arrow. A dot marks each end without a head. Its label sits at the middle, sliding along its own line off another label.
- **Lines follow everything.** React draws which lines there are; where they run is set straight on the page on each canvas frame — a drag frame, a push, an edit, a pan or zoom (`CANVAS_FRAME_EVENT`, fired on `[data-canvas-world]`) — and through a push's glide and the strip's scroll, never by a render of the canvas per pointer move.
- **Pointing lights them.** Pointing at an item, a note, a box or a line, or the focus in an item's words, lights its lines and their two ends and quiets the others. A line of its own color keeps it, drawn heavier.
- **The hit band** along a line is about 16 screen pixels wide at any zoom (`--map-inv-zoom`, set on the layer).

## Handles

A node pointed at, and the one part or note selected, show **handles**: at the two ends of the row of an item in a stack or a grid (a grid row's right one past the table) and of a part's heading row in a grid; on all four sides of a part's box and a note (the bottom one under its `+` line); one at the strip's edge for an Unsorted line (`link-anchors.handleSpots`). Each is a 9px accent dot in a 22px target, both that size on screen at any zoom, its middle 11 screen pixels outside the edge, so it covers nothing of the node — not its words, nor the empty row a press drags, nor a cell — and moves or resizes nothing. The cursor is a crosshair; the tooltip `Drag to link · Shift for an arrow`. No handles show while Space or Hand pans, during a drag, or on a timeline; a node's handles go as soon as the pointer leaves it, unless it is on one of them. **A handle over another thing's content** (a neighbor close under a box) yields to it (`link-anchors.yieldsTo`, `data-yield`, drawn faint): a press there is that thing's — its click, its drag — so a neighbor can always be clicked and dragged.

- **Drag from a handle** (`MapCanvas.startLineDrag`): the line leaves from that side. It takes a real drag (the canvas's 4 px): a click on a handle makes nothing, and a line is never made onto the node the press sat on. The rubber line follows, the node it would take lights with its handles shown, the handle pointed at lit. Let go on a node's handle and the line lands on that side; anywhere else on a node and its side is chosen (`link-anchors.dropTargetAt`); Shift held makes an arrow; on the empty canvas, or Esc, nothing. The press never starts the node's drag, a pan, a selection or the caret.

## Selecting a line

- **A click** on a line or its label selects it (a soft accent band under it, lit with its two ends) and lets go of any selected part or note; selecting one lets go of the line. Esc or a click elsewhere lets go (Esc in its open Color picker closes the picker alone). A click on a label also opens its field.
- **Delete** or **Backspace** removes it (one step, the undo bar); **Enter** or **F2** opens its label.
- **A double-click** on a line opens its label's field where it was clicked (`MapLinkLabelPopover`), with a label or without; it makes no note.
- **Its bar** (`components/maps/MapActionBar`, drawn as the tool palette, with the selection bar's keys) floats just above its label (or its middle), placed as the selection's bar is and kept inside the view: **Style** and **Ends** open small menus, **Color** the app's `ColorPicker` with **Default** first (`MapLinkColorPopover`), then **Label**, **Reverse** (swaps its ends and their sides) and **Remove**, each with the app's tooltip.
- **Its end grips**, rings at its two ends: one dragged (4 px, as a handle; a click moves nothing) onto a node moves that end there (on a handle: kept to that side; on the node it is on: a side changed), one step `Moved an end of …`, refused as a new line would be.
- **Its menu** — a right-click on a line, its label or its bar (the line selected), or an item's **Links ›**: Style ›, Ends ›, Color…, Edit label…, Reverse, Remove. The palette lists the same for a selected line. Each change is one step; a custom color dragged in the open picker is one.

## Making a line

- **Link to…** and **Arrow to…** in an item's, a note's or a part's menu. Opened by the pointer, the next node clicked is the other end (on a handle: that side): a rubber line runs to the pointer and lights the node it would take; Esc lets go. Opened by the keyboard (Shift+F10), or in the outline, a search picker names the other node (`MapLinkPicker`). The **Line** tool takes the node pressed first, then the same.
- The new line is one undo step (`Linked “A” to “B”`, `Drew an arrow from “A” to “B”`), left selected with its bar; its label is typed by a double-click (in the outline, its field opens at once, and the label typed then joins the line's step). Refusals say why: `“A” and “B” are already linked.`, `A line can’t end on a timeline.`, `A line can’t join a part to what is inside it.`
- Removing a node removes the lines that touch it or anything under it, in the same step.

## Lines elsewhere

- **The Outline** shows a line to a part as a reference on the part's line, as any other.
- **Copy as text** writes a `see also:` line under each end of a line with no head or two, a `then:` line under the start of an arrow; a part is named by its words, and a paste finds an item first, then a part (`outline-edits`).
- **Save picture and Print** draw every line with its stroke, heads, color and sides (`MapExportStage` uses `CanvasLinks`), never a handle, grip or bar.
