# Maps: the outline

A map's Outline drawing: the map as an indented list edited like a document, and the drawing for the keyboard and screen readers (the Canvas's first Tab stop offers it). The data, an item's menu, undo and the boundary are in [maps](maps.md); the Canvas in [maps-canvas](maps-canvas.md).

## What is drawn

`components/maps/MapOutline` draws the open map. The placed boxes and notes come first in the order read off the canvas — left to right, top to bottom, nodes starting within 48 canvas units of a row's top read as one row (`utils/maps/outline.outlineRows`) — then Unsorted, its heading counting its top-level items. A timeline is not in the Outline.

**Outline’s own order** (the map tab's menu; the map's optional `manualOrder`, `utils/maps/outline.toggleOutlineOrder`) reads the placed nodes by their sibling order instead. Turning it on starts from the order read off the canvas; Alt+Shift+↑ / ↓ then swaps two nodes' order and leaves their places alone; turning it off reads the canvas again. One undo step, kept in the map and its export.

The drawing switch keeps the place (`hooks/maps/use-drawing-position`): the caret or the selected words of an item's line go to the same item in the other drawing, a box selected on the Canvas gets the caret in its Outline line and comes back selected if nothing was typed, and each drawing keeps its own scroll or pan, moving only as far as showing that item needs.

- Every line is a text field, after its collapse chevron, its number in a sequence, a task item's square ([maps-tasks](maps-tasks.md#a-task-item)) and its type's icon (a button opening the type picker; a plain item without a type shows a dot), and before its date mark ([maps-objects](maps-objects.md#dates)) and, when it has details, a details glyph that opens them. A collapsed line shows how many nodes it holds.
- Pointed at, a line takes a task row's hover (`--color-surface-high`, `--radius-chip`); the line typed in, a list's keyboard cursor (a 1px accent ring).
- The placed section shows a blank `New box` line while it holds nothing, and Unsorted always ends with a blank `New item` line; typing into one makes a node, and a blank line left stores nothing.
- A box shown as a table is its list here (no cells), and the Outline has no Show as.

## Keys

- **Enter** adds a line below, splitting the words at the caret (at the start of a line with words, a blank line above). At the end of a node whose children show, the new line is its first child; at the end of a placed node, a sibling of its role (a box after a box, a note after a note) placed right after it on the canvas.
- **Tab** moves a line in, as the last child of its previous sibling, which unfolds (holding nothing, it becomes an item); the first Unsorted item goes under the last placed node. **Shift+Tab** moves it out one level: out of a placed box or note to the top level it becomes a box placed after its parent (a task, a note: a task is never a box); out of an Unsorted item it stays in Unsorted; an Unsorted item comes out onto the canvas as a box after the last placed node.
- **↑ ↓** move between lines; **Alt+Shift+↑ ↓** move a line among its siblings (two placed nodes swap places on the canvas).
- **Ctrl+↓** expands a collapsed line; **Ctrl+↑** collapses a line whose children show, else collapses its parent and moves the caret there. The chevron collapses and expands too.
- **Backspace** at a line's start removes a blank line or joins it to the line above (not a line holding others; `utils/maps/outline-edits.backspaceAtStart`). The joined line keeps both lines' details, dates, type, cells and lines; a join that would lose one of them (two dates or types that differ, a line left joining an item to itself, words past the limit) is refused with a notice, both lines staying. The Canvas's items join the same way. **Ctrl+Shift+Backspace** removes the branch, with the undo bar.
- **Shift+Enter** opens the item's details. **Right-click, Shift+F10 or the menu key** opens the line's menu ([maps](maps.md#an-items-menu)); past the lines, the nearest line's.
- **Alt+I** puts the caret in Unsorted's New item line, from the page or a line; a paste on the page goes there (`hooks/maps/use-quick-capture`).
- Typing is one step a line; collapsing is view state, no step; the other keys are quiet steps; the menu's changes, Remove and a paste show the undo bar.

## Paste

Text of two lines or more with words becomes branches (`outline-paste.parseOutlinePaste`, `outline-edits.pasteBranches`): a line nests under the nearest line above it indented less (tabs or any number of spaces), list marks (`-`, `*`, `•`, `1.`, `+`, `–`) are taken off, and a task box after a list mark. One line is pasted as it is (`oneLine`). What Copy as text writes comes back with it:

- a Markdown heading (`## Stalls`) as a box holding what follows it, down to the next heading of its level or above. Pasted on the Canvas with nothing being typed in, such notes are boxes in free room in view, not lines in Unsorted;
- Markdown's bold marks are taken off, a rule (`---`) is skipped, and a link is its words, its address in the item's details (the app opens no address: [build-and-csp](build-and-csp.md));
- a type named before the words (`Risk: …`, the name matched ignoring case), or `+` / `–` for the first type whose meaning is For / Against;
- numbered lines as a sequence (Number the items);
- among marked lines, an unmarked line holding others as a box, and at the top level beside placed nodes, marked lines among unmarked headings as notes;
- `see also:` / `then:` lines under an item as lines and arrows to the item or box of those words (one just pasted before any other; an item first, then a box; `[2 of 3]` after the words, the second of the three pasted), the last brackets its label;
- a backslash before a mark, a number's dot or a type's colon taken off, the words kept (`1\. Discovery`).

## Copy as text

**Copy as text** is in a map tab's menu and the palette, in either drawing (`services/maps/map-export.copyMapAsText`, `utils/maps/map-text.mapAsText`): the map's top level in canvas order with a blank line between, Unsorted last under its own heading, two spaces a level; a box a line of its own, an item `- ` (a sequence's `1. `), a node with no words `Box` / `Item`; a type as `Name: `, a For or Against meaning as `+` / `–`; a task `[ ]` / `[x]` with its live title; a line with no head or two heads a `see also:` line under each end, an arrow a `then:` line under its start, each with the other end's words and its label in parentheses. Words a paste would misread get Markdown's backslash (`1\. Discovery`, `Decision\: paint it`), and an end whose words others share says which it is (`Chairs [2 of 3]`, counted down the text): `utils/maps/outline-words`. Folds, details, dates and table cells are left out; the map's name is not written. The bar says `Copied “name” as text`, or `Couldn’t copy: the browser didn’t allow access to the clipboard.`; an empty map copies nothing. [A paste](#paste) reads it back.

## References

An item's lines follow its words as references: each line it has, the other end's words (an arrow only on the item it starts from; a line with heads at both ends at both). → past the words reaches them; on one, ← → move between them, ↑ ↓ go to the line above or below, Esc goes back to the words, Enter goes to the other end, and a right-click, Shift+F10 or the menu key opens the line's menu ([maps-lines](maps-lines.md#selecting-a-line)).

Connect to… and Arrow to… here open a search picker naming the other end (`MapLinkPicker`); the new line's label field opens at once, and the label typed joins the line's step. A refused line says why: `“A” and “B” are already connected.`, `A line can’t join a box to what is inside it.`

## Unresolved and Find in map

The search button, Ctrl+F or **Unresolved** opens `components/maps/MapReview` on the right of either drawing. Unresolved shows the open count when nonzero. While reviewing on Canvas, Unsorted folds temporarily. A result in Unsorted opens the strip beside the panel until the panel closes (the strip's saved choice is kept); opening it by hand closes the review. Search, filters and unresolved or resolved results light matches in place, dim unrelated branches and lines, and show hidden match counts on folded branches. Clearing filters or closing the panel restores the drawing.

- **Find in map** searches the open map (`utils/maps/review.reviewIndex`, `reviewResults`): its items, boxes, notes, and named canvas objects (charts, boards, timelines), collapsed ones too, by their words (a task item's: its task's title), details (the task's notes), line labels, and a table's columns and cells, narrowed by type, by status (a task's its task's; **No status**) and by color. Object hits show their kind and source context; clicking one switches from Outline to Canvas if needed, clears incompatible Focus, reveals it, and highlights it. The palette searches every map.
- **Unresolved** lists what is still open: an item or box whose type means a question or a risk, and a box whose options are compared (`form: 'comparison'`). The type's `meaning` decides, never its icon or name; being in Unsorted makes nothing unresolved.
- **Resolved** is a node's optional `resolved` flag: set by the check on a result or by **Resolved** in the item's menu, cleared by Reopen or the same entry (`review.setResolved`, one undo step). A resolved item shows a check after its words in both drawings (`MapResolvedMark`). A task item has no Resolved: its checkbox is its task's.
- The type and group filters are the app's menu (`MapPickMenu`).
