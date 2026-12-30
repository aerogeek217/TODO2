/**
 * Centralized setting keys persisted in the `settings` table.
 *
 * Three call sites consume these:
 *   - `stores/settings-store.ts` (read/write)
 *   - `data/import-validation.ts` (allowlist + per-key validation)
 *   - `data/database.ts` (status-seed sentinel reads/writes)
 *
 * Adding a setting means adding one row here and updating those three sites.
 * Per-theme color keys (`color.<theme>.<colorKey>`) are not enumerated; they
 * use a structured prefix recognized by the load loop.
 */
export const SETTING_KEYS = {
  themeMode: 'themeMode',
  defaultStatusId: 'defaultStatusId',
  /**
   * "Status on completion" (Settings › Tasks › New tasks): the status a task
   * gets when it is completed. `none` = no status; a status id; absent (or
   * empty) = no change.
   */
  completionStatus: 'completionStatus',
  seededAssignedStatusId: 'seededAssignedStatusId',
  completedRetentionDays: 'completedRetentionDays',
  weekStartsOn: 'weekStartsOn',
  /** Default next-follow-up interval for new tasks / "Mark followed up", compact form (`1m`, `2w`, `10d`). */
  followupDefaultInterval: 'followupDefaultInterval',
  /**
   * The quick follow-up intervals (Settings › Tasks › New tasks): their
   * compact forms, space-separated (`1d 1w 1m 3m`), 1–6. Absent = the
   * default (`utils/followup.DEFAULT_QUICK_FOLLOWUP_INTERVALS`).
   */
  followupQuickIntervals: 'followupQuickIntervals',
  /**
   * "Auto next follow-up" (the key predates its wider
   * meaning): whether new tasks and "Mark followed up" set the next
   * follow-up to today + the default interval (off: new tasks get none, Mark
   * followed up clears it). `false` = off; absent (or `true`) = on.
   */
  newTaskFollowup: 'newTaskFollowup',
  /**
   * "Remove converted lines": a line made into a task goes from
   * the note, asking nothing, instead of becoming `✓ <title>`. `true` = on;
   * absent (or `false`) = off.
   */
  removeConvertedLines: 'removeConvertedLines',
  /**
   * "Due date makes a task urgent": days ahead (`0` = today) or `off`.
   * Absent = the default (3 days).
   */
  urgentDueWithinDays: 'urgentDueWithinDays',
  /**
   * Which of a person's open tasks a check-in covers: JSON of a list
   * predicate without a people filter (`data/checkin-filter-shape`).
   * Absent = no filter (all their open tasks).
   */
  checkinTaskFilter: 'checkinTaskFilter',
  /** Id of the workspace layout that is open (a `layouts` row). */
  activeLayoutId: 'activeLayoutId',
  /**
   * The user's keyboard shortcut changes: JSON object of chord texts by
   * binding id (`{"command-palette":"Mod-Shift-p","open-settings":"g o"}`,
   * `utils/shortcut-bindings`). Only changed bindings; absent = all defaults.
   */
  keyboardShortcuts: 'keyboardShortcuts',
  /** What a new blank list sorts by (a `TodoSortBy`). Absent = `manual`. */
  newListSort: 'newListSort',
  /**
   * Which way a new blank list sorts: `desc` (only stored for a sort with a
   * direction). Absent = `asc`.
   */
  newListSortDirection: 'newListSortDirection',
  /** What a new blank list groups by (a `TodoGroupBy`). Absent = `none`. */
  newListGroup: 'newListGroup',
  /**
   * The fewest days between two launch prompts about deleting old completed
   * tasks: a whole number 1–365. Absent = 7.
   */
  purgePromptIntervalDays: 'purgePromptIntervalDays',
  /** When the launch prompt about deleting old completed tasks last showed (an ISO date-time). Absent = never. */
  purgePromptLastAt: 'purgePromptLastAt',
  /**
   * "Stale after" (Tasks › Rules): days without a change after which an open
   * task's row is drawn faded — a whole number 0–365, `0` = off. Absent = 30.
   */
  staleAfterDays: 'staleAfterDays',
  /**
   * "Often delayed after" (Tasks › Rules): the slips since its last success
   * after which an open task is often delayed (`services/stats/often-delayed`)
   * — a whole number 0–20, `0` = off. Absent = 3.
   */
  oftenDelayedAfter: 'oftenDelayedAfter',
  /** What a list tab's due badge counts (`utils/tab-badges`): `off`, `overdue` or a day count; absent = the default. */
  tabBadgeDue: 'tabBadgeDue',
  /** What a list tab's follow-up badge counts, as `tabBadgeDue`. */
  tabBadgeFollowup: 'tabBadgeFollowup',
  /** What each priority adds to a task's row (`utils/priority-cues`): JSON; absent = the default. */
  priorityCues: 'priorityCues',
  /**
   * The default list zoom (Settings › Appearance; a list tab that hasn't picked one): `stacked`, `rows` or `lines`
   * (v79 wrote the removed `strips` as `lines`, the densities before the levels as levels: `comfortable` →
   * `stacked`, `compact` → `rows`). Absent = Auto.
   */
  rowDensity: 'rowDensity',
  /** How the task rows show their due and follow-up dates: `relative` (`Today`, `Sat`, `11/20`) or `numeric` (`MM/DD`). Absent = `relative`. */
  rowDates: 'rowDates',
  /**
   * "Cobwebs on stale tasks" (Settings › Appearance): a stale row's checkbox
   * draws a small cobweb. `false` = off; absent (or `true`) = on.
   */
  staleCobwebs: 'staleCobwebs',
  /**
   * "Fade stale tasks" (Settings › Appearance › Task rows): a stale row is drawn faded
   * until hovered. `false` = off; absent (or `true`) = on. Which tasks are stale is
   * `staleAfterDays`.
   */
  staleFade: 'staleFade',
  /**
   * "Dog-ears on often delayed tasks" (Settings › Appearance › Task rows): an often
   * delayed row's checkbox folds its bottom-right corner. `false` = off; absent (or
   * `true`) = on. Which tasks are often delayed is `oftenDelayedAfter`.
   */
  oftenDelayedDogEars: 'oftenDelayedDogEars',
  /**
   * "Today’s tally" (Settings › Appearance › Theme): the top bar
   * scratches a mark for each task completed today. `false` = off; absent (or `true`) = on.
   */
  tallyMarks: 'tallyMarks',
  /**
   * "Back up automatically" (Settings › Database › Backup folder): the folder
   * gets a new backup file each day, and another within the hour after
   * changes, while the app is open. `false` = off, only Back up now writes; absent (or `true`) = on.
   */
  backupFolderAuto: 'backupFolderAuto',
  /**
   * "Keep the last" (Settings › Database › Backup folder): how many days of
   * backup files the folder keeps — a whole number 1–365. Absent = 14.
   */
  backupFolderRetention: 'backupFolderRetention',
  /**
   * "Back up every" (Settings › Database): how old the last backup may get,
   * with changes after it, before the next is due — the backup folder then
   * writes one (Back up automatically), else the storage status shows Backup
   * due. `<n>h` (1–720) or `<n>d` (1–365). Absent = `1d`.
   */
  backupInterval: 'backupInterval',
  /**
   * "Show widget names" (Settings › Appearance › Theme): a widget alone in its cell
   * names itself on a name line (`WidgetNameLine`). `true` = on; absent (or `false`) = off.
   */
  showWidgetNames: 'showWidgetNames',
  /**
   * Ambience (Settings › Appearance › Ambience): JSON
   * `{ enabled, place: { lat, lon } | null, sky, motion, seasons }` (`utils/ambience-settings`);
   * a field missing or out of range reads as its default. Absent = all defaults (on, place
   * guessed from the time zone, Whisper, 40 %, seasons on).
   */
  ambience: 'ambience',
  /**
   * When this database began logging the history log's events for
   * follow-ups, priority markers, people and tags (`models/todo-event`):
   * an ISO date-time, stamped once by the first launch (or data replace)
   * of a build that logs them, while the row is absent
   * (`settings-store.stampHistoryLogSince`). A replay before it reads those
   * fields as they were when the log began. Absent = not stamped yet.
   */
  historyLogSince: 'historyLogSince',
  /**
   * When this database began logging the Planner's planned days (the
   * `planned` event, `models/todo-event`): an ISO date-time, stamped once
   * as `historyLogSince` is (`settings-store.stampPlanLogSince`). Before
   * it, a task's planned day can't be known (the week load places tasks by
   * their due date and follow-up only). Absent = not stamped yet.
   */
  planLogSince: 'planLogSince',
} as const

export type SettingKey = (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS]

/**
 * Settings the app writes for itself while nobody changed anything — the
 * purge prompt's last showing, the history log's start, the plan log's start,
 * and the seeded "Assigned" status pointer. Updating one never marks user data
 * as needing a fresh manual/folder backup.
 */
export const MUTATION_NEUTRAL_SETTING_KEYS: ReadonlySet<string> = new Set<string>([
  SETTING_KEYS.purgePromptLastAt,
  SETTING_KEYS.historyLogSince,
  SETTING_KEYS.planLogSince,
  SETTING_KEYS.seededAssignedStatusId,
])

/** Allowlist used by import validation; mirrors `Object.values(SETTING_KEYS)`. */
export const ALL_SETTING_KEYS: readonly SettingKey[] = Object.values(SETTING_KEYS)
