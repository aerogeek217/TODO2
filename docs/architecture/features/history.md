# History

History lists the changes made to tasks, newest first, read from the stored log (`db.todoEvents`, [models-and-data](../models-and-data.md)), so it reaches back to when the log began and survives a reload. Any row can be undone on its own when nothing has changed its field since. On desktop the undo bar and the New notice open under its button. It is desktop only: the phone keeps its undo bar above the tab bar and its New notice at the top.

## The button

`components/layout/HistoryButton` sits right after New task, which follows the filter tray in the middle of the top bar, in the gear's shape (`HistoryIcon`: the Reset arrow with clock hands). Its tooltip is `History`. It is the Tasks side's: the Maps top row has none, and entering Maps closes History.

- It is pressed, as the top row's gear is while Settings is open, while History is open (`ui-store.historyOpen`) or the undo bar shows.
- A click opens or closes History. There is no shortcut and no palette command.
- The bar's fold (`use-top-bar-fold`) counts it and New task in its base, the centering centers them with the tray, and the tally's room (`TallyMarks`) starts after it.

## The popover

History is a popover like the app's menus (`PopoverRoot`, `usePopoverAnchor` `bottom-end`): 6px under the top bar, its right edge on the button's, 500px wide, with its own scroll. It leaves room under it for the undo bar. Esc, an outside press, a window resize or the button close it; a press on the undo bar or the New notice (`[data-confirm-stack]`) does not.

- Rows sit under day labels: `Today`, `Yesterday`, then the weekday and date (`Thu, Dec 3`; another year's with its year). The time is at the right (`2:41 PM`).
- A row's icon: a check for a completion, a plus for a new task, a pencil for any other change.
- It shows the newest 50 rows; a last row `Earlier` loads 50 more (`HISTORY_PAGE_ROWS`).
- It reads the log again whenever the log changes while it is open (`todoEventRepository.onChange`, `hooks/use-history`).
- A click on a row's text closes History and opens the task's editor; a row of several tasks opens them in the task dialog.
- Empty, it says `No changes yet.`

## Rows

`services/history-rows` builds the rows; it is pure. `services/history.loadHistory(limit)` reads the log a run at a time (`todoEventRepository.newestBefore`, which never splits a timestamp) with every event of the run's tasks (`forTodos`), until it has one row past `limit`.

- **One row per write**: the events that share a timestamp. `todoRepository.bulkUpdate` gives a write's events one timestamp, so a bulk change is one row.
- **Named by kind**, the first of: completed, reopened, created, due, follow-up, followed up, planned, status, markers, people, tags. A completion that also set the status is a completion, and the status it set shows as a chip beside it.
  - `Added “Title”` (the new task's people and tags fold into it), `Completed “Title”`, `Reopened “Title”`.
  - `Due 12/04 → 12/09 · Title` (`none` for unset), `Follow-up …`, `Planned …`, `Followed up · Title`.
  - `Status Waiting → Follow-up · Title` (`No status`; a deleted status reads `a deleted status`).
  - `Important on · Title`, `Urgent off, Important on · Title`.
  - `@Ann added · Title`, `#docs removed · Title` (a deleted one reads `A deleted person` / `A deleted tag`).
  - Several tasks: a count instead of the title (`Completed 12 tasks`), and the values only when every task shares them (`Due 12/09 · 3 tasks` when only the new date is shared).
- **Hidden**: a change an Undo took back and its undo, by the week load's rule (`task-history.withoutUndone`), and `scheduled` events (history only).
- A deleted task's events go with it; a row whose tasks are all gone is skipped.

## Undo on a row

Undo shows on a row's hover and keyboard focus, and always on the newest row when it can be undone.

- **A row can be undone alone** when it made no task, every task in it still exists, and no later change touched any of its fields for that task (a person or tag: the same one; a change since undone does not count). What it puts back must still exist (a status, a person, a tag), and a reopened task it would complete must not repeat (completing would move it to its next date).
- `services/history.undoHistoryRow(row)` writes each change back to its old value (`historyUndoWrites`) through the writers the bulk bar and the menus use: `bulkSetCompleted`, `bulkSetDeadline` / `bulkSetFollowup` / `bulkSetLastFollowup`, `setPlans`, `bulkSetStatus`, `setMarkerFlags`, and the people and tag stores' bulk assign and unassign.
- It is **one undo step**, `Undid: <row name>`, run through `undo-store.runGroup`, with the undo bar. Its events are then marked `undo` (`todoEventRepository.markUndo`), as a Ctrl+Z's are, so each pairs with the change it took back and the row leaves the list; the week load reads the change as never made. Ctrl+Z puts the change back as a change made then, a row of its own.
- History stays open after an Undo; the focus stays in it.

## The undo bar and the New notice

`components/overlays/ConfirmationStack` holds the undo bar (`UndoSnackbar`) and the New notice (`RecentTaskPill`), the notice first.

- On desktop, while either shows, it is one fixed column 6px under the top bar, its right edge on the History button's, kept 8px inside the window. While History is open it hangs 6px under History instead.
- With both up, the New notice is on top and the undo bar under it.
- It measures as each box is first seen, before paint, and again on a window resize or a change in History's size (`ResizeObserver`).
- Inside it the bar and the notice drop their own places (`confirm-anchor.ConfirmAnchoredContext`) and drop in from the top. Their timers, Ctrl+Z, the status chip, notices, `detail` lines, the offer button and a new task's flight to its row work wherever they sit.
- The completion bar's status menu opens below its chip: with room below, the menu does not flip.
- Without the button — a phone, or the layout edit mode's bar — the box is no box, and each keeps its own place: the bar bottom center (above the tab bar on a phone), the notice top center.

## What is not listed

- Deletes, title and notes edits, layout changes and map edits are not in the log. Ctrl+Z and the undo bar undo them.
