# Startup and data replaces

Launch is `services/app-startup.runAppStartup`, behind a database version check in `App.tsx`; the start screen (`layout/StartScreen`) shows until both are done. A data replace swaps the data underneath the stores, and every one goes through `services/replace-data.replaceData`. The global note's save (`stores/note-store`) is here too, because every replace holds it.

## Launch order

1. `App.tsx` checks the database's version.
2. Settings load (theme, color overrides) and `useBackupStatusStore` reads persisted freshness metadata.
3. `historyLogSince` / `planLogSince` stamps are ensured and `navigator.storage.persist()` persistence status is recorded.
4. People, statuses, and tags load.
5. Expired-task purge check runs (`onPurgeCheck` + `expiredCompletedUids`) and `loadLastAutoBackupAt()` populates latest auto-backup status.
6. `backupScheduler.start()` takes an in-browser automatic backup if ≥ 24 h since the previous one (each backup kind keeps its newest few within a byte budget).
7. Once startup marks initialized, `useBackupFolderStore.initialize()` runs non-blockingly in the background: migrates any legacy sync-file handle into a one-time notice, checks directory handle permission (5 s timeout), and writes a daily JSON backup if due.

## The database version check

- Below the floor → `DatabaseTooOldDialog`. Nothing is read or written. It offers **Download this data**, **Import a file…** (which replaces the data after asking) or **Reload**.
- Saved by a newer build → `DatabaseTooNewDialog`. **Reload** only; nothing is read or written.

## One-way backup folder and legacy notice

- Browser IndexedDB is the single live database (`CURRENT_DB_VERSION`); optional desktop Chrome/Edge folder backups (`services/backup-folder.ts`) write one-way dated JSON exports (`todo2-backup-YYYY-MM-DD.json`): one a day, today's rewritten within the hour after changes (both only while Settings' **Back up automatically** is on), the newest 14 kept (Settings' **Keep the newest**), never read back automatically.
- If a prior session stored a legacy sync-file handle in `todo2-meta`, startup clears that handle once, sets `legacySyncFileName` in `todo2-backup-freshness`, and surfaces a dismissible notice in the top-bar storage popover (`Sync replaced`): the app no longer reads or writes that file, and a user who edited on another computer since imports it first. It links to the backup folder (where supported) and Import / Export. The file itself is never read.

## The start screen

`layout/StartScreen` stands behind the version check and launch alike. It says `Loading…`. Once one part of launch has taken 6 s (`START_SCREEN_EXPLAIN_MS`) it names that part (`database` or `tasks`) and offers **Reload**. Nothing there deletes or changes a task, and launch never waits on external file pickers or directory handles.

## The purge notice

Completed tasks past the retention are **never purged silently**, and launch opens no dialog about them.

- The storage pill shows a **purge notice** (`17 old completed`), and so does the phone's status sheet. It comes after any backup warning or reminder, which outranks it.
- Its section offers **Review…** and **Not now**. **Review…** opens the purge dialog (**Export & delete** / **Delete** / **Not now**; a backup snapshot first), the only way anything is deleted.
- It is offered at most once every N days, counted from when the user was last asked (the dialog opened, or **Not now**). A notice merely shown stamps nothing, so one left unanswered is there at the next launch.
- A change that leaves none expired (deleted, reopened, retention off) removes it.
- Its state is `stores/purge-notice-store`, read by `overlays/PurgeNoticeHost`.

## Data replaces

`services/replace-data.replaceData` runs every data replace: a Settings import, a backup restore, the audit's cleanup, the append import. Its steps, in order:

1. Note saves are held (`holdForDataReplace`, see [The note hold](#the-note-hold)).
2. The safety snapshot is taken.
3. Layout writes in flight settle.
4. The write.
5. The stores reload (`refresh-all`). An append import reloads the task stores only and keeps the undo history.
6. The `onDataReplaced` listeners run.

### The replace hold

From the write until the reload has opened the new data, a replace (not an append import) holds layout and list writes (`stores/replace-hold`). The stores still hold the replaced data and their writes put whole rows. So an edit made then (a tab closed, a rename, an undo) changes nothing and says why, rather than writing the old layout or list over the new data.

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
- It then holds every later save (`replaceHolds > 0`) until the returned release is called: after the stores reload, or when the replace was cancelled or failed.
- Text typed during the hold stays pending. The reload after a replace drops it. When the replace was cancelled or failed, or after an append import, whose reload leaves the note alone, the release saves it.
- Holds nest: only the outermost saves and drops, and text typed during an outer hold stays pending.
- It waits only on note saves, which are not tracked writes, and never on a load, so it cannot deadlock with the replace.

So no save can land after a replace, and text typed just before one is recoverable from Settings › Backups.

### The import pipeline

A file (an import or a backup) is read through the import pipeline before a replace writes anything. What it refuses, repairs and reports is in [import-and-export](import-and-export.md).
