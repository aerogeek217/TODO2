# Maps: the outline

A map's Outline drawing: the map as an indented list edited like a document. The data, an item's menu, undo and the boundary are in [maps](maps.md); the Canvas in [maps-canvas](maps-canvas.md).

## What is drawn

Switching drawings transfers a title selection or caret through the existing reveal mechanism. A Canvas selection visits its active Outline row and returns as a selection if untouched. The Outline remembers its scroll and the Canvas keeps its zoom and position, scrolling or panning as needed to show the destination. Timelines have no Outline row.

With **Keep outline order independent of Canvas** enabled, placed nodes follow sibling order. Turning it on starts from their current reading order. Alt+Shift+↑ or ↓ then swaps their order values and leaves their coordinates alone. The optional map flag `manualOrder` survives reload and export. Turning it off resumes the default spatial order.

`components/maps/MapOutline` draws the open map. The placed boxes and notes come first in the order read off the canvas — left to right, top to bottom, nodes starting within 48 canvas units of a row's top read as one row (`utils/maps/outline.outlineRows`) — then Unsorted, its heading counting its top-level items. A timeline is not in the Outline.

- Every line is a text field, after its collapse chevron, its number in a sequence, a task item's square ([maps-tasks](maps-tasks.md#a-task-item)) and its type's icon (a button opening the type picker; a plain item without a type shows a dot), and before its date mark ([maps-objects](maps-objects.md#dates)) and, when it has details, a details glyph that opens them. A collapsed line shows how many nodes it holds.
- Pointed at, a line takes a task row's hover (`--color-surface-high`, `--radius-chip`); the line typed in, a list's keyboard cursor (a 1px accent ring).
- The placed section shows a blank `New box` line while it holds nothing, and Unsorted always ends with a blank `New item` line; typing into one makes a node, and a blank line left stores nothing.
- A box shown as a table is its list here (no cells), and the Outline has no Show as.

## Keys

- **Alt+I** jumps to Unsorted from the page or a line. Paste directly on the page to capture in Unsorted.
- Joining two lines keeps both sets of details, compatible dates and types, cell values and connections. A conflict, lost link or length overflow leaves both lines intact and displays the reason. The same rules apply inside Canvas boxes.

- **Enter** adds a line below, splitting the words at the caret (at the start of a line with words, a blank line above). At the end of a node whose children show, the new line is its first child; at the end of a placed node, a sibling of its role (a box after a box, a note after a note) placed right after it on the canvas.
- **Tab** moves a line in, as the last child of its previous sibling, which unfolds (holding nothing, it becomes an item); the first Unsorted item goes under the last placed node. **Shift+Tab** moves it out one level: out of a placed box or note to the top level it becomes a box placed after its parent; out of an Unsorted item it stays in Unsorted; an Unsorted item comes out onto the canvas as a box after the last placed node.
- **↑ ↓** move between lines; **Alt+Shift+↑ ↓** move a line among its siblings (two placed nodes swap places on the canvas).
- **Ctrl+↓** expands a collapsed line; **Ctrl+↑** collapses a line whose children show, else collapses its parent and moves the caret there. The chevron collapses and expands too.
- **Backspace** at a line's start removes a blank line or joins it to the line above (not a line holding others). **Ctrl+Shift+Backspace** removes the branch, with the undo bar.
- **Shift+Enter** opens the item's details. **Right-click, Shift+F10 or the menu key** opens the line's menu ([maps](maps.md#an-items-menu)); past the lines, the nearest line's.
- Typing is one step a line; collapsing is view state, no step; the other keys are quiet steps; the menu's changes, Remove and a paste show the undo bar.

## Paste

Text of two lines or more with words becomes branches (`outline-paste.parseOutlinePaste`, `outline-edits.pasteBranches`): a line nests under the nearest line above it indented less (tabs or any number of spaces), list marks (`-`, `*`, `•`, `1.`, `+`, `–`) are taken off, and a task box after a list mark. One line is pasted as it is (`oneLine`). What Copy as text writes comes back with it:

- a type named before the words (`Risk: …`, the name matched ignoring case), or `+` / `–` for the first type whose meaning is For / Against;
- numbered lines as a sequence (Number the items);
- among marked lines, an unmarked line holding others as a box, and at the top level beside placed nodes, marked lines among unmarked headings as notes;
- `see also:` / `then:` lines under an item as lines and arrows to the item or box of those words (an item first, then a box).

## References

An item's lines follow its words as references: each line it has, the other end's words (an arrow only on the item it starts from; a line with heads at both ends at both). → past the words reaches them; on one, ← → move between them, ↑ ↓ go to the line above or below, Esc goes back to the words, Enter goes to the other end, and a right-click, Shift+F10 or the menu key opens the line's menu ([maps-lines](maps-lines.md#selecting-a-line)).

Connect to… and Arrow to… here open a search picker naming the other end (`MapLinkPicker`); the new line's label field opens at once, and the label typed joins the line's step. A refused line says why: `“A” and “B” are already connected.`, `A line can’t join a box to what is inside it.`
