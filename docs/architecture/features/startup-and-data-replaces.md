# Startup and data replaces

Launch is `services/app-startup.runAppStartup`, behind a database version check in `App.tsx`; the start screen (`layout/StartScreen`) shows until both are done. A data replace swaps the data underneath the stores, and every one goes through `services/replace-data.replaceData`. The global note's save (`stores/note-store`) is here too, because every replace holds it.

## Launch order

1. `App.tsx` checks the database's version, [an update backs up the data](#the-backup-before-an-update) if it converts it, then the database opens. Any open failure stops launch: the version dialogs below, or else **Failed to start TODO2** with the error, which advises reloading and warns that clearing site data deletes the tasks and the in-browser backups.
2. Settings load (theme, color overrides) and `useBackupStatusStore` reads persisted freshness metadata.
3. `historyLogSince` / `planLogSince` stamps are ensured and `navigator.storage.persist()` persistence status is recorded.
4. People, statuses, and tags load.
5. Expired-task purge check runs (`onPurgeCheck` + `expiredCompletedUids`) and `loadLastAutoBackupAt()` populates latest auto-backup status.
6. `backupScheduler.start()` takes an in-browser automatic backup if ≥ 24 h since the previous one (each backup kind keeps its newest few within a byte budget).
7. Once startup marks initialized, `useBackupFolderStore.initialize()` runs non-blockingly in the background: checks directory handle permission (5 s timeout), and writes a JSON backup if one is due.

## The database version check

- Below the floor → `DatabaseTooOldDialog`. Nothing is read or written. It offers **Download this data**, **Import a file…** (which replaces the data after asking) or **Reload**.
- Saved by a newer build → `DatabaseTooNewDialog`. **Reload** only; nothing is read or written.

## The backup before an update

The first open by a build with a newer data version converts the stored data. When a step between the two versions has a transform (`data/schema-upgrades.convertsStoredData`), launch first stores the data as it is among the browser's backups (`services/pre-update-backup` over `data/old-database.backUpBeforeUpgrade`). It is read raw, before anything opens the database, and stamped with its own version, so a restore brings it up to date as an import does.

- Settings › Backups lists it as **before update**. The newest 5 are kept, apart from the other kinds.
- An update that only adds tables, the same version again, and an empty database make none. A launch that failed after its backup makes no second one of the same data.
- When it can't be stored nothing has changed yet, and the app asks: **Save to a file…** (then the update goes on), **Continue without** (leaves a Backup warning) or **Try again** (Esc too). A file not saved asks again.

## One-way backup folder

- Browser IndexedDB is the single live database (`CURRENT_DB_VERSION`); optional desktop Chrome/Edge folder backups (`services/backup-folder.ts`) write one-way JSON exports, never read back automatically.
- **Every backup is a new file**, named like a manual export with its UTC time (`todo2-backup-2026-11-29_21-05-03-123.json`); a name already in the folder gets `-2`, `-3`, … — a file is never written over.
- **When.** Settings' **Back up every** (`backupInterval`, 1 day by default): with **Back up automatically** on, a connected folder writes a backup once the last is that old and changes came after it (none yet: at once), checked every 15 minutes, the tab hidden or not. Nothing changed, nothing is written. Off, only Back up now writes, and **Backup due** on the Settings gear is the reminder.
- **Pruning.** After a backup that passes its self-check, files older than Settings' **Keep the last** N days (14 by default) are deleted, their age read from their names (`backupFileTime`; an older day-only name, `todo2-backup-2026-11-29.json`, counts as that local day). The newest 5 backup files are never deleted, whatever their age. A file not named like a backup is never touched.
- **A file that fails its self-check** is kept but stamps no backup and prunes nothing, and the error says so. The next automatic try waits **Back up every** from it (Back up now runs at once). Only the newest such file is kept: the next backup written removes the one before, by the name recorded with the folder's state.

## The start screen

`layout/StartScreen` stands behind the version check and launch alike. It says `Loading…`. Once one part of launch has taken 6 s (`START_SCREEN_EXPLAIN_MS`) it names that part (`database` or `tasks`) and offers **Reload**. Nothing there deletes or changes a task, and launch never waits on external file pickers or directory handles.

## The purge notice

Completed tasks past the retention are **never purged silently**, and launch opens no dialog about them.

- The Settings gear shows a **purge notice** (a gray mark; `17 old completed` in its tooltip and its popover), and so does the phone's status sheet. It comes after any backup warning or reminder, which outranks it.
- Its section offers **Review…** and **Not now**. **Review…** opens the purge dialog (**Export & delete** / **Delete** / **Not now**; a backup snapshot first), the only way anything is deleted.
- It is offered at most once every N days, counted from when the user was last asked (the dialog opened, or **Not now**). A notice merely shown stamps nothing, so one left unanswered is there at the next launch.
- A change that leaves none expired (deleted, reopened, retention off) removes it.
- Its state is `stores/purge-notice-store`, read by `overlays/PurgeNoticeHost`.

## Data replaces

`services/replace-data.replaceData` runs every data replace: a Settings import, a backup restore, the audit's cleanup, the append import. Its steps, in order:

1. Note saves are held (`holdForDataReplace`, see [The note hold](#the-note-hold)).
2. The safety snapshot is taken.
3. Layout and map writes in flight settle.
4. The write.
5. The stores reload (`refresh-all`). An append import reloads the task stores only and keeps the undo history.
6. The `onDataReplaced` listeners run. Maps' is one: the Maps store reads the maps and kinds again, if it had read them (`services/maps/maps-reload`); `refresh-all` is the task side's roster.

A write that fails leaves the data as it was. Settings says so for an import, a restore and a cleanup (`{ status: 'failed' }`); the append dialog shows the error. One that fails after the write rejects, and Settings asks for a reload.

### The replace hold

From the write until the reload has opened the new data, a replace (not an append import) holds layout, list and map writes (`stores/replace-hold`). The stores still hold the replaced data and their writes put whole rows. So an edit made then (a tab closed, a rename, an undo) changes nothing and says why, rather than writing the old layout or list over the new data.

### The note's save

`stores/note-store` (`useNoteStore`) holds the single global "outside-tasks" note that every notes widget shows: a `notes` map, `activeId` and `lastSavedAt`.

- `load()` seeds the row if it is missing (`noteRepository.getOrSeedGlobal`, one transaction). Concurrent loads share one (`loadInFlight`), and text still unsaved stays what the store shows.
- `setContent(id, content)` saves after a debounce (`SAVE_DEBOUNCE_MS`, 500). When the page is hidden or closed, the pending text is saved at once (`utils/page-hide`). `flush` saves it on demand and never rejects.
- The latest edit is `pending`, sequenced, until a save of it or of newer text succeeds. Saves run one at a time. Each writes the latest text (`saveContent`: content and `modifiedAt` only) and never puts older text back into the store.
- A failed save keeps the text and sets `saveFailed`. It shows `Couldn't save your notes. They'll be saved with your next change.` once, as an undo snackbar notice, not again until a save succeeds. The next change or `flush` retries it.
- `discardPending()` drops unsaved text and its scheduled save. `refreshAllStores` calls it.
- `resetNoteSaves()` clears the save timer and the save chain, for tests sharing one module instance.

### The note hold

`holdForDataReplace()` is called before every data replace takes its backup: every replace goes through `services/replace-data`.

- It saves the text typed so far (`flush`, which also waits for a save already started), so the backup taken before the replace holds it. If that save fails, the text is dropped and the replace goes ahead.
- It then holds every later save (`replaceHolds > 0`) until the returned release is called: after the stores reload, or when the replace was canceled or failed.
- Text typed during the hold stays pending. The reload after a replace drops it. When the replace was canceled or failed, or after an append import, whose reload leaves the note alone, the release saves it.
- Holds nest: only the outermost saves and drops, and text typed during an outer hold stays pending.
- It waits only on note saves, which are not tracked writes, and never on a load, so it cannot deadlock with the replace.

So no save can land after a replace, and text typed just before one is recoverable from Settings › Backups.

### The import pipeline

A file (an import or a backup) is read through the import pipeline before a replace writes anything. What it refuses, repairs and reports is in [import-and-export](import-and-export.md).
