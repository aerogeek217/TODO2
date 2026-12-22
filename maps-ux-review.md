# Maps UX review

Date: 2026-12-19
Branch: feature/maps at 64b4df25
Worktree: ~/Documents/projects/TODO2-maps
Environment: Safari on macOS, 1024 x 640, local development server at localhost:5199. Synthetic data only.

> A second review of these findings, checked against the code and in Chromium, and the two fixes it led to, are in
> [Response and fixes](#response-and-fixes) at the end.

## Scope and answer
No, every feature has not been tested. This is a broad exploratory review of the maps surface, not an exhaustive feature, accessibility, compatibility, or production-performance certification. The main checkout was not edited. Results below distinguish observed behavior from hypotheses and untested paths.

## Findings

### 1. Timeline content escapes its card (high)
Reproduce: insert an empty Timeline, then set an existing item's start date (tested with 2026-12-21). The Timeline populated, but its date axis and marker extended far beyond the roughly 100-pixel card and selection outline, over the neighboring Risks box. Moving the Timeline and reloading did not eliminate the overlap. The same overlap appeared in the exported PNG. No obvious resize handles were visible on selection.
Impact: dates and adjacent content become hard to read, and the visible card bounds misrepresent the Timeline's footprint. Give the populated Timeline an appropriate measured width and include the axis in layout/collision bounds; test empty-to-populated transitions, movement, zoom, and export.

### 2. Ending keyboard entry leaves an empty item (medium)
Reproduce: create a new map, type the seeded Box title and press Enter, type the first item and press Enter, then press Escape at the automatically opened next item. Canvas retained a second row displayed as “Item”; Outline showed an empty bullet. The row survived duplication and reload, and Copy as text exported it as “Item”.
Impact: a normal way to finish entry can introduce misleading data. Discard an untouched new row on Escape/blur, or create it only when content is committed. Check consistency between Canvas, Outline and export.

### 3. Additional canvas placement by keyboard is not discoverable (high concern; needs verification)
In the earlier keyboard sequence, B selected the Box tool but Enter did not place a box. Option-Tab from the canvas reached Unsorted and toolbar controls rather than a box in that sequence. This is not a complete accessibility audit and does not prove there is no alternative path.
A positive qualifier: the initial seeded Box is focused on new-map creation; typing its title, Enter, then item text and Enter worked without a pointer. Provide or document a visible keyboard path to create, select, move and connect additional objects, and validate with keyboard-only and screen-reader users.

### 4. Undirected relationship wording can imply reciprocity (medium)
A link labeled “depends on” with no arrow appeared under both endpoints with the same phrase in Outline, suggesting both objects depend on each other. Adding a one-end arrow made it source-only in the tested case. Prompt for direction when wording is directional, or distinguish symmetric relationships from directional ones in Outline.

### 5. Onboarding and control discoverability (medium)
A new map starts with a Box and an icon-only toolbar but little in-context guidance about creating boxes, items and links. Tooltips expose names and shortcuts on hover, but the first steps are not obvious. Add short first-run instructions or labeled affordances, including the keyboard path.

### 6. Readability and fixed overlays (medium)
At 100% in the tested 1024 x 640 window, map text and persistent controls were small. 150% improved map content but not the fixed controls. A Board placed near the upper right expanded under the fixed Unsorted area, which could obscure it. Increase control label/target size and account for fixed overlays in placement or safe areas; verify at other sizes and zoom levels.

### 7. Picture export reports success before browser permission (low)
Save picture showed “Downloaded Launch decision.png” while Safari's first-download permission prompt was still unanswered. After Allow, a 205 KB PNG appeared in Downloads and opened in Preview. The toast is premature while the browser may still block the download; avoid claiming completion before confirmation. Cancellation was not tested.

## Coverage performed
- Created maps and a small synthetic decision map; renamed boxes, added items and a note, moved an Unsorted item into a box, connected and labeled boxes, changed link direction, moved and nudged, deleted and used Undo, and reloaded to check persistence.
- Switched Canvas/Outline, searched, used unresolved/resolve, and changed zoom. The prior link-direction observation was made in Outline.
- Inserted a Timeline and assigned an item start date; observed populated rendering and reload/export behavior.
- Inserted a Chart, used its New table action, added a Score column and value 42, selected the same numeric column for both axes, and saw Alpha plotted (“1 of 4 items shown”). The chart expanded and the adjacent table reflowed after a brief overlap.
- Inserted a Board; added Todo/Done options to a table column, selected it for lanes, assigned Alpha to Done, then dragged it to Todo. Counts and the table cell updated.
- Created and duplicated a scratch map; title and items appeared in the copy. Add tasks opened a search dialog but no tasks matched in this local dataset. Copy as text was pasted and inspected. Save picture was opened in Preview. Safari's localhost download permission was restored to Ask.
- Viewed Maps type settings and shortcut settings without editing them. A Risk type was used in the synthetic map.

## Not yet covered
- Full keyboard and assistive-technology traversal, focus order, names, announcements, contrast and target-size measurements; touch/mobile and responsive layouts; other browsers and operating systems.
- Large/dense maps, long text, complex link graphs, zoom extremes, performance under production conditions, offline/recovery and storage limits.
- Task ingestion with real or representative task data; all semantic types and custom type management; map rename/icon/color, reorder and removal; duplication independence across all object types.
- Table formulas, color rules, duplicate/copy settings, sorting, width, hidden columns, removal, other cell values and edge cases; other chart and board modes, multi-row data, unassigned workflows, and timeline ranges.
- Copy/export fidelity for complex maps, cancellation/error paths, print/PDF, save-picture clipping across layouts, and interoperability. No user study or production telemetry was reviewed.

## Recommended next pass
First fix Timeline bounds and unintended empty rows. Then run a structured keyboard and screen-reader pass, verify directional semantics and fixed-overlay placement, and exercise the untested feature matrix above with representative data across browsers and viewport sizes. Treat priorities as review judgments, not measured incidence.

## Follow-up tests (supersedes the corresponding gaps above only for these cases)
- Created one synthetic task, "Maps review test task", in the local task dataset. Add tasks listed it; selecting it and choosing Add to Unsorted added it to the map. Its checkbox completed it and the toast's Undo restored it. Cross-view synchronization and multi-task ingestion remain unverified.
- On the duplicate, applied a new map name, a Calendar icon and purple color, then moved the tab left. The name, selected color and order persisted after reload. Editing the duplicate's Box title to "Copy only" left the source Box titled "Review"; the copy's title also persisted after reload. This tests only one object and one edit, not independence of every object type.
- Print/Save as PDF opened Safari's print dialog. With US Letter portrait, scaling 100%, backgrounds off and headers/footers on, Open in Preview produced one page containing the synthetic map. The Timeline overlap was still visible.

### Board can obscure Unsorted (medium)
Reproduce: configure and expand a Board near the fixed upper-right Unsorted area, then add a task via the map tab's Add tasks action. The Board covered most of the newly added task in Unsorted until the Board was dragged away. Impact: an apparently successful add can be hard to find or act on. Reserve or protect the fixed region, or reflow canvas objects when they expand; check z-order and small viewports.

### Default portrait PDF is hard to read (medium, layout-dependent)
In the above print flow, the wide map occupied only the upper portion of the portrait page, with very small text and extensive blank space below. The output included the objects, but is difficult to read at page scale. Consider a map-specific landscape/fit-to-page or tiling option and a print preview that makes scale clear. Landscape, other page sizes, and printing to a physical device were not tested.

## Table and chart follow-up
- Added Beta with Score 10 alongside Alpha with 42. The chart updated to two plotted points and rescaled its axes. Sort ascending put Beta before Alpha; the toast's Undo restored the prior order.
- Hiding Score removed it from the table but the chart retained the two points. Show 3 hidden columns restored Score, Start and End, with the original numeric values.
- Duplicating Score created Score copy with blank cells. Entering 5 in Alpha's copy left the original 42 unchanged. Setting the copy's formula to =1+1 showed 2 in empty rows while Alpha retained 5 with an asterisk. An incomplete =1+ preview showed "Ends too soon"; Escape retained the prior formula. This is a narrow smoke test, not coverage of references, overrides, functions or edge cases.

### Duplicate column does not copy values (low/medium, expectation gap)
Reproduce: populate Score with 42 and 10, then choose Duplicate column. Score copy appears, but both cells are blank. Because the same menu separately offers Copy column settings, "Duplicate column" can imply that data will also be duplicated. If schema-only duplication is intentional, name it explicitly and explain that values are not copied; otherwise copy the values. Validate the intended behavior with users.

## Further management smoke tests
- Removed the synthetic duplicate map through its confirmation dialog. The dialog said its three items would be removed and tasks would not be affected. The toast's Undo restored the tab, its reordered position, and the "Copy only" Box with its items. Linked-task and complex-object recovery were not tested.
- Added a temporary custom type "Review test" in Maps settings, applied it to one scratch item and saw its blue icon on the canvas. Undo restored the item's previous type; removing the temporary type with its confirmation returned the settings list to the original eight defaults. This supersedes the earlier statement that settings were only viewed. Editing/reordering types and removing one still in use remain untested.
## Response and fixes

Second review, 2026-12-19, on feature/maps at 64b4df25 plus the uncommitted fixes below. Each finding was checked
against the code and the Maps feature docs; findings 1–3 were reproduced in Chromium 156 at the same 1024 x 640 size,
against the same server on port 5199 (a separate browser profile, so none of the data above was touched). Safari
could not be driven, so nothing below was re-run in Safari.

The main gap in the review: it was done in Safari only and does not say which problems are Safari-only. The
project's tests run in Chromium only, so Safari-only problems are the ones this review is best placed to catch.

### Verdicts

| Finding | Verdict | Evidence |
|---------|---------|----------|
| 1. Timeline escapes its card | **Real in Safari, misdiagnosed. Fixed.** | In Chromium the card is 490 px around a 264 px axis and pushes the box below it. The card is `width: max-content`, and its width came only from the flex basis of two columns (`flex: 0 0 200px`, `flex: 0 0 var(--axis-width)`) whose content is all absolutely placed. Safari sizes a `max-content` box from its items' widths, not their bases, so the axis counted as nothing. The suggested "measured width and collision bounds" already exist. No resize handles is by design: a timeline's width is its axis's. |
| 2. Escape leaves an empty item | **Holds, worse than stated. Fixed.** | Reproduced in Chromium. It also broke the app's own rule: a blank new box or note is taken back, but a blank item made by Enter was kept. |
| 3. No keyboard way to add objects | **Overstated as high.** | Ctrl+K → New Box → Enter makes a box in view with the caret in its title (also New Note, Timeline, Chart, Board). B then Enter placing nothing is by design: an armed tool waits for a press. What holds: no box, item or object on the canvas is reachable by Tab (Tab stops are the top row, Unsorted, the tool buttons and the zoom). The review did not try the Outline, which holds the same content and is the keyboard path. |
| 4. "depends on" reads both ways | **Weak; works as documented.** | A line with no head is listed under both ends in the Outline, and Copy as text writes "see also" under each. The tester gave a plain line a directional label; arrows exist (Shift while dragging, Arrow to…). Detecting directional wording in labels is not practical. |
| 5. Onboarding | **Opinion, not a finding.** | No evidence given; a new map already puts the caret in its first box's title. |
| 6. Readability and fixed overlays | **Mixes three things.** | "150% improved map content but not the fixed controls" describes the map's own zoom, which by design scales only the map; browser zoom scales both. 1024 x 640 is small for a desktop canvas. The Board under Unsorted is plausible (placement keeps clear of the strip only when a thing is made, not when it grows) but is listed twice, here and under "Board can obscure Unsorted". |
| 7. "Downloaded" before Safari's prompt | **Low; the asked-for fix is not possible.** | No web API tells a page whether a download finished. At most the message could be worded more softly. |
| Default portrait PDF | **Misframed.** | The app already prints a wide map landscape and fits it to one page (`MapExportHost.tsx`, an `@page { size: landscape }` rule). The likely real problem: if Safari ignores that rule, the map is still scaled for a landscape page and shrinks on portrait paper. Not verified; the tester also chose portrait in the print dialog. |
| Duplicate column copies no values | **Holds, stronger than stated.** | Duplicate column is the same as Copy column settings then Add copied column, placed beside it (`map-duplicate.ts`): two entries that do the same thing, neither copying values. |

**Missed:** "Show 3 hidden columns" also brought back Start and End, which new tables hide by default, so wanting
Score back showed two columns the tester never hid. When several columns are hidden in one run, the menu cannot show
just one. Likely, not verified.

**Method:** severities were not re-ranked after the follow-up sections were added; "high concern; needs
verification" contradicts itself; there are no screenshots and no Safari version.

### Fixes made (committed: a692fbae, fa43e2f4)

1. **A blank item made by Enter on the Canvas is taken back** when it is left untouched (Esc, or a press or focus
   elsewhere), as a blank box or note already is, with no undo step. A blank line Enter makes above the caret (Enter
   at the start of an item's words) stays, and so does an item typed in. A press in the item's own bar (Type, Dates…,
   Connect to…) does not count as leaving it, so a type can be picked first. The Outline is unchanged: blank lines
   there stay, as in other outliners. (`src/components/maps/MapCanvas.tsx`)
2. **The Timeline's two columns now give a `width` as well as a flex basis**, so Safari sizes the card to its axis.
   No change in Chromium. (`src/components/maps/MapCanvas.module.css`)

Tests: a Playwright test for the item cases (`e2e/maps-hands.spec.ts`); an assertion that the Timeline's card holds
its axis (`e2e/maps-timeline.spec.ts`, Chromium); a style test that both columns declare their width
(`src/test/styles/timeline-widths.test.ts`), because nothing in the gate runs Safari's engine. The canvas doc
(`maps-canvas.md`) and the changelog's Unreleased › Fixed list are updated.

**Results on this Mac:** the full unit suite passes (593 files, 9,319 tests), as do the type check and lint on the
changed files. Of the 361 Maps Playwright tests, 354 pass. The other 7 fail the same way on the unchanged code, so
they predate the fixes. Each presses Ctrl (Ctrl+D, Ctrl+A, Ctrl+click and others), which the app reads as Cmd on
macOS, the likely cause; the gate runs them on Linux. They are in `maps-duplicate-export`, `maps-items-select`, `maps-links`, `maps-map-look`,
`maps-present-export` and `maps-tasks` (two).

**Not verified:** the Timeline fix in Safari itself. The only Safari window open was its Websites settings, and
Safari can be looked at but not driven.

### Still worth doing — status

1. **Duplicate column:** done (008c1877). It copies every cell with the settings; Copy column settings stays the
   settings-only entry.
2. **Check Safari:** done in Playwright WebKit 27.2. The Timeline fix holds: without it WebKit draws the dates to
   581 px against the card's right edge at 209 px; with it 10 of the 11 timeline specs pass (the 11th asks for a
   clipboard permission only Chromium has). Print: WebKit reads `@page { size: landscape }`, but Playwright cannot
   print in WebKit, so whether Safari's print dialog uses it is still to be seen by hand. The WebKit config is local
   only, in the ignored `test-results/webkit.config.ts`.
3. **Keyboard access to the canvas:** done (0151009c). The Outline is the keyboard and screen-reader drawing:
   the canvas's first Tab stop is a skip link, "Keyboard or screen reader? Open the Outline", which switches the
   drawing and puts the caret in the first line.
4. **Showing one hidden column:** confirmed and done (5dde915b). With several hidden, a header menu has Show hidden
   column ›, each by its name, then Show all N.
5. **"Downloaded" message:** done (94f12021). Downloads now say "Downloading <file> — check your Downloads folder."
   (Settings exports too). The task archive keeps "Downloaded", since it follows the user saying the file saved.
6. **Board and Unsorted:** done (7f89da8e). In Chromium the Board passes under the strip (z-index 10 over the map).
   What covered the strip was the selected Board's own bar, which now slides left of the strip.

Also seen: a React missing-key warning from the table's Start and End headers (`fixedHead` in a `map` with no
key), older than these changes and harmless.

## Independent post-fix retest (Safari, 2026-12-19)

Scope: synthetic “Retest scratch” at localhost:5189, feature/maps worktree, Safari on macOS at 1024×640 and 100% map zoom. This is a focused manual retest of the six fixes and a few related paths, not exhaustive compatibility, screen-reader or performance coverage. The earlier findings above are historical; the observations below supersede them only for the paths exercised here.

- **Untouched items:** Enter after Alpha opened a blank editor; Escape and click-away in separate attempts removed it. Only Alpha appeared in Outline after reload. Table Add row also removed the untouched row on Escape and click-away. Existing unnamed table rows remained; the test did not establish their origin.

- **Hidden columns:** Restored Score and Score copy 2 individually while the others stayed hidden and their values returned. With all non-Item columns hidden, Item’s menu listed all five and Show all 5; restoring Score copy alone returned 99 and 17. Its visible state and the others’ hidden state persisted after reload. Recovery is nested in a header menu, with no obvious persistent table-level indicator in this view.

- **Duplicate column:** Numeric 42 and 17 copied; changing the first copy to 99 did not change the original. A second duplicate of the original retained 42 and 17. Text values “blue sky” and “red leaf” and a blank copied. An options column copied Ready and offered both Ready and Pending; setting Pending in the copy left the corresponding original cell blank. Formula, date and more complex settings were not tested.

- **Toolbar and Unsorted:** Selecting a box directly beneath the fixed panel placed its toolbar to the left and left New item uncovered in this layout. Other positions and viewports remain untested. A one-item Timeline expanded to contain its axis and marker, reflowed below the nearby table, and stayed bounded after reload; larger ranges and multiple items were not tested.

- **Keyboard route:** After Settings and Escape, plain Tab in this Safari session went to Unsorted’s New item. Option-Tab exposed “Keyboard or screen reader? Open the Outline”; Enter opened Outline and focused the Retest box title. This works with Safari’s all-controls navigation but is not proof of screen-reader support or full keyboard placement and manipulation on canvas.

- **Save picture:** The toast now says “Downloading Retest scratch.png — check your Downloads folder” before Safari’s permission prompt. Cancel dismisses the prompt but the toast briefly remains and does not report cancellation. On a second attempt, Allow produced a 53 KB PNG in Safari’s downloads list and Preview opened it. Safari’s localhost download permission was restored to Ask.

- **Export legibility:** At the default 64 px Item width, even “Row A” appeared as “Row…” on canvas and in the static PNG. Item header > Column width set to 160 px showed the full label on canvas. Compared with table tools where a drag or auto-fit is readily discoverable, requiring a menu and a pixel value makes this easy to miss; the exported image cannot reveal the hidden text.

- **Relation semantics:** An undirected line labeled “depends on” appeared in Outline under both endpoints, giving reciprocal readings. This remains a semantic ambiguity, not evidence of data corruption. Changing Ends to One end produced an arrow from Other to Retest box, and Outline showed only the corresponding outgoing relation. A more explicit visual distinction or guidance for directional labels would better match expectations from diagramming tools.

Suggested follow-ups: make hidden-column recovery more visible; provide an accessible, discoverable canvas-creation path and test with a screen reader; consider auto-fit/direct width adjustment or export-aware label handling; avoid leaving a downloading message after cancellation when the browser exposes that outcome. Validate the toolbar at additional viewport sizes and the Timeline with several items and long spans.

## Cruise-planning canvas: observations

- Canvas menu labeling: right-clicking the canvas showed “New box”, “New note”, “New table”, “New timeline”, “New chart” and “New board”, but “Compare options…”. The user flagged the inconsistency and suggested omitting “New” from the other entries (Box, Note, Table, Timeline, etc.).

- Compare existing rows: the Skagway table already held three excursions. In the Compare Options flow used, the dialog asked for option text, so their names were entered again. The user liked the idea of selecting existing rows and comparing them without re-entry. Another route and linkage to the earlier table were not verified.

- Table setup: the initial 64 px Item width truncated long excursion names; 300 px still clipped them and 500 px displayed all three. Width was entered numerically in the column menu rather than via an evident drag handle in this flow. The table began with three blank rows; Enter after naming the first inserted new rows before the remaining seed rows, so two unused blank rows had to be removed.

- Building lists: Box and Enter-to-create-next-item made list building straightforward; Escape removed the empty trailing item. While editing a long title or item, the single-line editor scrolled to the end and hid the beginning until blur, when the full text wrapped.

- Timeline discoverability: in this setup it was not obvious from the collapsed Insert toolbar. Expanding Insert exposed unlabeled icons, and hovering the calendar-like icon revealed “Timeline T”. The canvas context menu also offers “New timeline”; this observation does not establish that no other entry exists.

## Response to the cruise-planning notes

Third review, 2026-12-19, on feature/maps. Everything below is committed (10 commits after 66537d25, none pushed)
and checked in Chromium; the comparison and the Compare options dialog were also drawn in Playwright WebKit 27.2,
with the same sizes as in Chromium. Safari itself was not driven.

| Note | Verdict | Done |
|------|---------|------|
| Canvas menu labels | **Agreed.** | 35dabb27 |
| Compare existing rows | **Agreed, and built linked to the table.** | 67eb592f, 70e6a563, 68952475, 8487e5dc, af020ffe |
| Item width | **Partly.** A drag grip was there; fitting by double-click was not. | 704a3d43 |
| Enter in a new table | **A real bug.** | 19a293d6 |
| One-line editor | **A real bug.** | 3b5b249b |
| Timeline discoverability | **Not changed.** | — |

1. **Canvas menu labels.** The canvas menu now has a **New** heading over Box, Note, Table, Timeline, Chart, Board
   and Comparison…, then a divider and Add tasks…. A screen reader still hears each entry in full ("New box",
   "New comparison…").
2. **Compare existing rows.** A comparison can now read a table instead of copying from it: the table's rows side
   by side as options, each with its values in the table's columns and the rows under it as its points. Nothing is
   copied, so a row renamed, a cell typed or a row added in the table shows in the comparison at once. Three ways
   to make one:
   - **Create comparison** in a table's menu compares every row, including rows added later.
   - **Compare rows** in the menu of two or more rows picked in one table compares those rows.
   - **Compare options…** on a map with a table has a switch, **New options** or **Rows of a table**; the second
     picks the table and ticks its rows.

   A click on an option puts the caret in its row in the table. Its For, Against, Risk and Question buttons add a
   row of that type under it in the table. Its menu picks the table, which rows it compares and which columns it
   shows. For now it shows no date columns, and a value is edited in the table, not in the comparison. A
   comparison made the old way (typed options, its own boxes) is unchanged.
3. **Item width.** A column's width could already be dragged with the grip at its header's right edge (its tooltip
   says Resize), but nothing fitted it to its contents. A double-click on the grip now fits the column to its
   longest entry, on Item and on added columns, as one undo step. This should also help the retest's
   export-legibility note, since a picture draws the table at its column widths; not checked in an exported file.
4. **Enter in a new table.** Confirmed: the table's rows are ordered by their stored order, and Enter in a row's
   Item cell added a row right below it, above the blank starter rows. Enter at the end of a row's words now goes
   down into the next row when that row is blank, so the starter rows fill in turn; past the last blank row Enter
   adds one as before.
5. **One-line editor.** Confirmed in both engines: the editor's height was fixed at one line, so long words
   scrolled sideways and hid their start until the editor closed. It now grows with its words as they wrap (a
   table cell stays one line).
6. **Timeline discoverability.** Left as it is. The Insert tools are icons with tooltips that give each tool's name
   and key, as in other canvas apps; New › Timeline in the canvas menu and New Timeline in the command palette
   name it in words, and the new menu heading makes the menu easier to scan.

**Also fixed:** the React missing-key warning on a table's Start and End headers noted above (05721a36).

**Results on this Mac:** lint passes, and all 9,348 unit tests pass. Of the 372 Maps Playwright tests, 365 pass; the
other 7 are the same macOS-only Ctrl failures listed above. The new comparison spec has 6 tests, all passing.

- Cross-view reuse (Retest scratch): Board lanes reflected a table option value, and moving a card updated that cell; Timeline reflected a dated item. In Compare Options, a typed "Row A" became a separate option: renaming the table row did not change the comparison option. Setting the row's type to Option and using Move to the comparison removed it from the table and placed it as a plain item alongside the option cards; Undo restored the row and its visible values. Selecting existing rows as linked comparison options could avoid re-entry and drift. Further tests (Retest scratch): Dragging the row to the comparison root moved it out of the table as a plain item; dragging it onto an option moved it inside that option. Add tasks did not find the non-task row; after making it a task, adding it likewise moved it out of the table as a plain task. Undo restored the row. Showing the table parent as a List exposed Compare options: its dialog listed the existing rows, and Compare turned them into option boxes in the same container, replacing the table view. Undo restored the table and its visible values. These tested routes did not produce simultaneous linked table and comparison views; ongoing cross-view sync and other routes remain unverified.