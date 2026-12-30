# Settings

The app's settings are the rows of the `settings` table. `data/setting-keys` names their keys. `stores/settings-store` reads and writes them: `useSettingsStore`, with `SETTINGS`, the table of every setting the store holds. `stores/setting-writes` is the one way a setting is written. `stores/ui-store` holds the Settings modal's state.

## The `settings` table

- A row is a key and a text value. `SETTING_KEYS` names the keys; a color override's row is `color.<theme>.<key>`.
- `MUTATION_NEUTRAL_SETTING_KEYS` are the settings the app writes for itself (`purgePromptLastAt`, `historyLogSince`, `planLogSince`, `seededAssignedStatusId`). Writing one never marks user data as needing a fresh manual/folder backup.
- One key is not the settings store's: `activeLayoutId`, the open layout ([workspace layout](workspace-layout.md)).

## Reading a setting

`SETTINGS` has one entry per setting. An entry names the store fields it shows and has `read(rows)`: its value from the rows by key.

- An absent or unreadable row reads as the default.
- The store's initial state is `read` of no rows.
- `load()` is `read` over every entry, then the theme on the page. A failed read says so, and still sets `data-theme` from the current mode.

## Writing a setting

An entry the store writes also has:

- `rows(value)`: every row that stores the value. A string puts the row and `null` deletes it, which is how a setting stored only off its default drops its row.
- `undo`: its undo step's name.
- `failure`: its failure notice.

Each such entry is also its writer, `SETTINGS.<name>.write(value, options?)` (`stores/setting-writes.settingWriter`).

The setters validate (an invalid value is ignored) and write through their entry:

- The value is shown at once, and saved after that setting's writes before it.
- A failed save puts back the value saved before and says so.
- The same value again writes nothing.

### Undo

Settings takes no Ctrl+Z, so a setting's undo step comes with the undo snackbar.

- **With an undo step:** `setDefaultStatusId(id, options?)`, `setCompletionStatus(value, options?)`, `setCompletedRetentionDays`, `setWeekStartsOn`, `setFollowupDefaultInterval`, `setFollowupQuickIntervals`, `setAutoFollowup`, `setRemoveConvertedLines`, `setStaleCobwebs`, `setStaleFade`, `setOftenDelayedDogEars`, `setTallyMarks`, `setBackupFolderAuto`, `setBackupFolderRetention`, `setShowWidgetNames`, `setUrgentDueWithinDays`, `setNewListSort(sort, direction?)`, `setNewListGroup`, `setPurgePromptIntervalDays`, `setStaleAfterDays`, `setOftenDelayedAfter`, `setTabBadges`, `setPriorityCues`, `setListZoom`, `setRowDates` and `setAmbience`.
- **Without one:** `setColor(theme, key, value)`, `resetColor(theme, key)`, `resetColors(theme?)`, `setThemeMode`, `setCheckinTaskFilter`, `setShortcut(id, chord)`, `resetShortcut`, `resetAllShortcuts`, `setPurgePromptLastAt(at)` and `stampHistoryLogSince`.
- `setDefaultStatusId` and `setCompletionStatus` with `{ record: false }` record none: a status delete that clears them records its own.

## The settings

Each is a store field. Its row has the field's name unless one is given.

### Theme

- `themeMode`: light / dark / system.
- `colors: ThemedColors { dark, light }` over the twelve `ThemeColors` keys, with `customizedColors`: which of them are overrides, the `color.<theme>.<key>` rows. The two are one entry, so a rollback or a reset restores both.
  - A picker writes on every move (`setColor`).
  - `resetColor` removes one color's override: a row's Reset in Theme colors. A priority then follows the accent / Danger / Follow up again.
  - An accent override also sets its hover (`--color-accent-dim`) and the accent as text (`--color-accent-text`: the color itself in dark, 76 % of it with black in light). Without one, the light theme's accent text is its own teal, `#24756d`.
- `ThemeColors` and `ThemeName` are re-exported from `models/theme-colors`, where `ThemedColors` and `DEFAULT_THEMED_COLORS` also live.

### New tasks and follow-ups

- `defaultStatusId`: new tasks' status.
- `completionStatus`: Status on completion, the status a task gets when completed ([tasks](tasks.md#completing)): `null` = No change, `'none'` = No status, else a status id. Stored `none` or the id; absent = No change. Deleting its status puts it back to No change within the delete's undo step (`setCompletionStatus(null, { record: false })`), as it does the default status. A completion treats any id with no status behind it as No change.
- `seededAssignedStatusId`: read only here. The status seed writes it, and the status store removes it when the seeded status is deleted.
- `followupDefaultInterval`: a `FollowupInterval`, stored compact (`1m`, `2w`, `10d`), default 1 month.
- `followupQuickIntervals`: the quick follow-up intervals ([status updates](status-updates-and-subtasks.md)).
- `autoFollowup`: "Auto next follow-up", for new tasks and Mark followed up. Its row is `newTaskFollowup`, `true` / `false`: stored only as `false`, absent = on.
- `removeConvertedLines`: stored only while on ([notes → tasks](status-updates-and-subtasks.md)).

### Dates and rules

- `weekStartsOn`: 0 = Sunday, 1 = Monday. The default is 1.
- `urgentDueWithinDays`: days ahead, `0` = today, `null` = off (`utils/urgency`). Stored `off` or the day count, 0–365; absent = 3. Its undo step reads `Due within 1 week makes a task urgent`.
- `staleAfterDays`: 0–365, 0 = off, default 30 (`utils/stale`).
- `oftenDelayedAfter`: the slips since its last success after which an open task is often delayed ([week load](week-load.md#often-delayed)): a whole number 0–20 as text, 0 = off; absent = 3 (`utils/often-delayed`). Its undo step reads `Tasks are often delayed after 4 delays`. Its control in Tasks › Rules sits under Stale after, a number of `times` (`times (never)` at 0). Both are `RulesSection`'s `RuleCountSetting`: Enter or blur commits a whole number in range, anything else reverts, Esc reverts a changed draft.

### Rows and lists

What each does to a row or a list is in [lists](lists.md).

- `staleCobwebs`: Cobwebs on stale tasks. Stored `false` only while off; absent = on.
- `staleFade`: Fade stale tasks, a stale row's `data-faded`. Stored `false` only while off; absent = on.
- `oftenDelayedDogEars`: Dog-ears on often delayed tasks, the checkbox's folded corner: a switch in Appearance › Task rows under Cobwebs on stale tasks, whose ⓘ names the threshold (`Often delayed: 3 missed dates in a row (Tasks › Rules).`). Stored `false` only while off; absent = on.
- `tallyMarks`: Today’s tally, the top bar's `TallyMarks`. Stored `false` only while off; absent = on.
- `showWidgetNames`: Show widget names (Appearance › Theme), read by `WidgetNameLine`. Stored `true` only while on; absent = off.
- `tabBadges`: its rows are `tabBadgeDue` and `tabBadgeFollowup`, both written in one transaction.
- `priorityCues`: one JSON row, each priority's `semibold` (`{ focus: { semibold }, urgent: …, important: … }`, Appearance › Task rows › Priority cues). A value that isn't exactly that reads as the defaults, Important alone on; a file holding one is refused by the import.
- `listZoom`: the default list zoom, `auto` / `stacked` / `rows` / `lines` (`utils/list-zoom`). Its row is `rowDensity`. The default `auto` is the absent row and is never stored; a picked `rows` is stored. Its undo step reads `Default list zoom: Lines`.
- `rowDates`: `relative` / `numeric`, default relative (`utils/row-dates`).
- `newListSort` and `newListSortDirection` are one entry, both rows in one transaction.
  - `newListSort` is a `TodoSortBy`; absent = `manual`.
  - The direction is `asc` / `desc`, and only `desc` is written. A stored direction for a sort without one reads as `asc`.
- `newListGroup`: a `TodoGroupBy`; absent = `none`.

### Backup folder

These drive the backup folder (`services/backup-folder`, [startup and data replaces](startup-and-data-replaces.md)).

- `backupFolderAuto`: "Back up automatically". Off, only Back up now writes, and a folder waiting for access shows no warning. Stored `false` only while off; absent = on.
- `backupInterval`: "Back up every", `<n>h` (1–720) or `<n>d` (1–365) (`utils/backup-folder-settings`); absent = `1d`. The last backup's age, with changes after it, at which the next is due: the folder writes it (Back up automatically), else **Backup due** shows. Its control is a number and hours / days, in the Backup folder section where folders work and in Import / Export where they don't (a phone, Firefox, Safari). Remind me later snoozes Backup due for one interval.
- `backupFolderRetention`: "Keep the last", how many days of backup files the folder keeps (and always the newest 5): a whole number 1–365 as text; absent = 14. A lowered count prunes at the next backup.

The section's rows are **Folder** (its ⓘ says what goes there; its status is the folder's last backup, or that none is chosen; browsers show TODO2 a folder's name, not its path), **Back up automatically**, **Back up every** and **Keep the last** — all four whether or not a folder is chosen.

### Completed tasks

These drive [the purge notice](startup-and-data-replaces.md).

- `completedRetentionDays`: `null` = keep forever.
- `purgePromptIntervalDays`: a whole number 1–365 as text; absent = 7.
- `purgePromptLastAt`: a `Date`, stored as a date-time text; `null` (absent) = never. It is when the user was last asked about old completed tasks: the purge dialog opened, or Not now in the storage status's notice. Its write is an internal stamp: no undo step and no notice, and a failure is only logged.

### The check-in filter

- `checkinTaskFilter`: a list predicate without people, completed off (`utils/checkin-settings.checkinFilterOf`). The default is `emptyPredicate()`: no filter.
- It is stored as JSON and read through `data/checkin-filter-shape`. The row is deleted when the filter narrows nothing.
- The check-in dialog's filter line writes on every edit ([check-ins](check-ins.md)).

### Keyboard shortcuts

- `shortcutOverrides`: the user's shortcut changes. Its row is `keyboardShortcuts`: a JSON object of chord texts by binding id, only changed bindings (`utils/shortcut-bindings`).
- It is read through `utils/shortcut-bindings.readShortcutOverrides`: what the editor couldn't have saved is dropped.
- `setShortcut` resolves the refusal reason from `shortcutRefusal` and writes nothing, else saves and resolves null.

### Ambience

`ambience` is one JSON row (`models/ambience`), written by `setAmbience(changes, { mergeKey })`: fields out of range are ignored, a place is kept to two decimals, the row is removed at the defaults, and each change is one undo step named for it (`Ambience off`, `Ambience sky: Vivid`, `Header motion 60%`). What it draws is in [ambience](ambience.md).

### The history log's start

`historyLogSince` is a date-time text: when this database began logging follow-ups, markers, people and tags. `settings-store.stampHistoryLogSince` stamps it once while it is absent, at launch and after a data replace. Only an append import moves it forward (`append-import.coverAppendedHistory`): see [glance widgets](glance-widgets.md).

`planLogSince` is the same for the Planner's planned days (the `planned` event): stamped once by `settings-store.stampPlanLogSince` in the same places, moved forward by an append import the same way.

## The automatic next follow-up

`autoNextFollowup(now, s?)` is the one rule: today + `followupDefaultInterval` while `autoFollowup` is on, `null` while off.

- Every Mark followed up path uses it, for a task whose next follow-up isn't after today (`utils/followup.nextAfterFollowup`).
- So do the follow-up popover's proposal and new tasks.
- `newTaskDefaultFollowup(now)` is the same, as `undefined` when none.
- `autoFollowupInterval` is the selector.

## The theme on the page

`themeMode`'s and `colors`' entries put the page right whenever they show a value (a write, a rollback):

- `data-theme`, set to the resolved theme.
- Under System, the `matchMedia('(prefers-color-scheme: dark)')` listener, which re-applies on an OS flip.
- One inline `style.setProperty(...)` per customized color of the resolved theme. The rest fall through to `tokens.css`.

`resetSettingsModuleState()` (tests) stops following the OS theme.

## Filter settings

`currentFilterSettings()` returns `FilterSettings` (urgent range, week start, Stale after, and the often delayed tasks' ids from `often-delayed-store`) as they are now. Memoized callers use `hooks/use-filter-settings`.

## Settings rows on import

`ALL_SETTING_KEYS` is the allowlist ([import and export](import-and-export.md)).

- A row's value is validated by its key, among them `urgentDueWithinDays`, `oftenDelayedAfter` (0–20), `oftenDelayedDogEars` (`true` / `false`), `newListSort`, `newListSortDirection`, `newListGroup`, `purgePromptIntervalDays`, `purgePromptLastAt`, `historyLogSince` and `planLogSince`.
- `checkinTaskFilter`: any text passes the check. Import keeps the parts that read (no people, completed off) and names the rest in a warning, `check-in filter (…)`.
- `keyboardShortcuts`: any text passes the check. Import keeps only the bindings that read, pass the rules and don't clash, and names the rest in a warning.

## The Settings modal

On desktop Settings is a modal over either space, Tasks or Maps. Its state is in `useUIStore`:

- `settingsOpen`.
- `settingsSection: SettingsSectionId`, the section shown: `appearance`, `tasks`, `entities`, `maps`, `database`, `shortcuts`, `about`. `maps` (Settings › Maps, the map types: [maps](maps-tabs.md#settings--maps)) is desktop only, as Maps is.
- `settingsPart: SettingsPartId | null`, a merged section's part to scroll to once: `theme`, `task-rows`, `ambience`, `new-tasks`, `rules`, `new-lists`, `completed`, `backup-folder`, `backups`, `import-export`, `data-integrity`. `clearSettingsPart` and `closeSettings` clear it.

### The section it opens on

- The last section shown is kept across reloads in `localStorage`, under `SETTINGS_SECTION_KEY` (`todo2-settings-section`).
- `readLastSettingsSection` reads it. An unknown or unreadable value, or none, is `FIRST_SETTINGS_SECTION`, `appearance`.
- `openSettings(target)` and `setSettingsSection` write it. `openSettings()` with no target keeps it.

### Opening and closing

- `openSettings(target?)` and `setSettingsSection(target)` take a `SettingsTarget`: a section or a part, resolved by `resolveSettingsTarget` over `SETTINGS_PART_SECTION`.
- It is opened by the top row's gear, `G S`, the palette's Open Settings (on Maps too), Map Types… (on `maps`), the storage status under the gear (on `backup-folder`, `import-export` or `backups`) and the `#/settings` deep link. On Maps `G S` doesn't reach it: the Maps page keeps the app's shortcuts out.
- An editor with changes under it is asked first ([popovers and editors](popovers-and-editors.md)).
- `closeSettings` is every close: Esc, ×, the backdrop, and `App.tsx` at phone width, where the modal isn't shown.
- Settings holds no unsaved work, so no close asks.

### The gear and the storage status

The gear (`layout/SettingsButton`, through `SpaceGear`) ends every desktop top row, at its right ([maps](maps.md#the-two-spaces)). It is tinted while Settings is open, and its status popover hangs from its right edge.

- **All well**, it is a plain gear: its tooltip is `Settings` with the shortcut and a click opens Settings. How the data is stored and backed up is read in Settings › Database.
- **A warning or a notice** (`sync-status.useStorageStatus`) puts an 8px mark on its upper right: red for an error, amber for a backup warning or a backup due, gray for the purge notice. The tooltip is the status (`Backup due`; `Backup due · 2 warnings` with more than one), and the gear's name says it too (`Settings, Storage: Backup due`). A new warning is announced (`SyncWarningAnnouncer`).
- **A click on a marked gear** opens the status under it, not Settings: a popover with one section per warning and its actions (`SyncWarningSections`), then a **Settings…** row, which opens Settings on Database (at Backup folder, or Import / Export in a browser without a folder picker). A second click, Esc or a press outside closes it. It closes by itself when the last warning clears or when Settings opens.
- `G S` and the palette always open Settings.
- The phone has its own status button and sheet (`layout/SyncStatusButton`).

## Beside it in the UI store

- A person's or tag's menu (a task row's avatar or tag, a people or tag picker's option) sets `entityAction: EntityAction | null` (`{ kind: 'person' | 'tag', id, action: 'edit' | 'delete' }`) through `openEntityAction` / `closeEntityAction`, and `EntityActionHost`, mounted once by `App`, renders it on any page ([people and tags](tasks.md)).
- `rowPopover` (`openRowPopover` / `closeRowPopover`) is a row's notes popover or checklist, shown by `RowPopoverHost` ([popovers and editors](popovers-and-editors.md)).
