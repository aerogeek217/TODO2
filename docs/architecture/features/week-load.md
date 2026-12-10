# Week load

How well the dates that put tasks on each day were kept, week by week, against the usual week. A meter at the top of every [Planner](planner-widget.md) opens a popover with one week's chart, day by day; each part of the chart lists its tasks. It always counts every task: the [screen filter](screen-filter.md) is never applied, so the meter means the whole workload whatever filter is on.

## The rules

`services/stats/week-load.computeWeekLoad` is pure. `hooks/use-week-load.useWeekLoad` hands it every task, their events (`trend-events-store`'s `week-load` window: from 8 weeks before this week's start, the trend's event types plus `followup`, `followedUp` and `planned`), the status updates, Settings' first day of the week (`weekStartsOn`), the two log stamps and now. The hook is `null` until the events are read, and memoized on the tasks, the events, the status updates, the day and the settings.

The result holds 15 weeks, 8 back to 6 ahead, this week at offset 0. Each week has its 7 days, and each day, for each kind — `due`, `followup`, `planned` —, the counts `done`, `late`, `moved`, `removed`, `ahead`, and the tasks behind each count (`taskIds`). Each week also has its totals, its slipped share and its notes. The result also holds the usual week.

### Where a date lands

- A task's **Planner day** at a moment is its planned day if it has one, else the earlier of its due date and next follow-up (the due date's on a tie): `utils/planner.plannerNaturalDay`'s rule without its clamps. Its **kind** is the date that put it there.
- A task **lands on day D** when, open, its Planner day was D at D's start or became D during D. It lands once per day, under the kind that put it there first.
- A task can land on several days of a week: a due date moved from Monday to Wednesday on Monday slips on Monday and lands again on Wednesday.
- A date moved off D before D began never lands on D: that is planning ahead.
- A deleted task's history goes with it, so it counts nowhere.
- The fields come from the one replay, `task-history.taskFieldReplayAt`, read at each day's start and after each change during it.

### What became of it

On a day gone by, a landing is **done** when, by the end of D:

- **due**: the task was completed (a repeating task's advance counts: a `deadline` event to exactly the date its rule advances to that day);
- **follow-up**: the task was followed up or completed — a follow-up moved by Mark followed up is followed up, not moved;
- **planned**: the task was completed, followed up, or got a status update dated from the day it was planned for D through D.

**What a follow-up is** (`followedUpsOf`, over the task's `followedUp` events):

- One that moves the last follow-up forward (from none, or to a later date) is a follow-up: Mark followed up, a status update entered after the last follow-up, a redo.
- One that moves it back (to an earlier date, or to none) never is. It takes back the latest follow-up still standing that set the date it moves from: an undo, or the date edited back by hand.
- The pair is left out together, and so are the moments they were written (unless something else was written then), so the replay reads past them as though neither happened. A landing whose follow-up was undone is late, or ahead today, not done; the undo's change of the next follow-up is not read as a move.
- The chart judges a follow-up at the moment it was recorded.

Otherwise it **slipped**. It was **late** if the date was still on D when D ended (completed later, or still open), **moved** if its Planner day changed to another day, or **removed** if the date was cleared and nothing else put it on D.

**Today**, what is done so far is done, a landing moved or removed today has slipped, and the rest is still **ahead**. **Days to come** count the tasks' current dates, all ahead.

The **slipped share** (`slipPct`) is `slipped / (done + slipped)` over the week as a whole percentage, or null when nothing has closed.

### The usual week

- `usual.perWeek` is the median number of **dates kept** per week over the 8 full weeks before this one, zeros included: the landings that were done, as the chart counts them. It may be a half.
- It is in the load's own unit: a follow-up kept on its day counts, and a task completed with no date on it does not.
- A landing done only by a completion a later reopen took back is none (`task-history.completionsNotReopened`, as in Created vs completed). The chart still shows it done.
- `usual.weekdayShares` are those weeks' dates kept by weekday, from `weekStartsOn`. They are even when there were none.
- This week is never part of it.

### Undo

- A change an Undo took back is left out with its undo, so the replay reads as though neither happened (`task-history.withoutUndone`). A day planned and undone never landed; a due date moved and undone stayed where it was; a completion undone is none.
- An Undo's write marks its events (`TodoEvent.undo`, [Task writes](tasks.md#the-modifiedat-stamp)). A marked event takes back the latest event of its field still standing when it is that one's exact reverse: the same two values the other way, or a completion and a reopening.
- Any other marked event stays, as an ordinary change: something else changed the field in between.
- A redo is an ordinary event: the change made then.
- A date changed back by hand is no undo: it moved or was removed. Follow-ups keep their own rule, [above](#what-became-of-it), which also reads an edit back by hand.
- History written before the mark existed carries none, so an undo from then still counts as it did.

### Before the logs reach back

- A day before `planLogSince`'s day places tasks without their planned day. The note says `Planned days are recorded from Nov 25`.
- A day before `historyLogSince`'s day places them without their follow-up. The note says `Follow-ups are recorded from …`, with the year when it isn't this one.
- A stamp not yet written reads as now.

## The meter

`planner/WeekLoadMeter` sits in the Planner's top line, before Reset plan. It is drawn only while the Planner is alone in its cell.

- **One reading per Planner.** `PlannerWidget` calls `useWeekLoad` once and hands the result to both its meters, the line's and the bar; the popover a meter opens draws that same result. The ⋯ menu's popover (`WeekLoadHost`) sits outside the widget and reads the hook itself.

- A 56 × 6px bar of this week's dates in the kinds' solid colors: due, then follow-up, then planned, each as long as its count. A dashed mark sits at the usual week. The scale is the larger of the load and 1.5 × the usual week.
- Then `19 / 13`: the load, then the usual week.
- Its accessible name and tooltip: `This week: 19 dates, usual 13`.
- A click opens or closes the popover under it (`aria-expanded`, the open trigger's ring). Esc hands the focus back to it.
- It draws nothing until the events are read.
- **In a widget 540px wide or less it is not drawn**, before Reset plan's words go at 420px. Measured in Chromium: with the name shown, the week arrows in the top line, a badge and a range across two months, the line keeps about 40px to spare at 541px.

### The bar

Where the top line has no meter, the same meter is a **slim bar across the top of the Planner's body** (`WeekLoadMeter bar`, `data-week-load-bar`), under the top line and over the strip: the track as wide as the widget, then `19 / 13`, 20px tall. It has the meter's name, tooltip and popover, which opens under its left end.

- It shows in a cell of tabs, in the widget popup and on the phone, where there is no top line.
- Alone in its cell it shows only at 540px or less, as the line's meter goes (`data-alone`, a container query).

**The usual week is shown whole**: a half rounds up (12.5 → 13). Every comparison in words (the pill, the line under the chart) uses that shown number, so the words agree with what is on screen. The marks sit at the exact value.

## The ⋯ menu's Week load…

The widget's ⋯ menu also has **Week load…** between Unplanned filter… and Reset plan › while the Planner is drawn (`planner-reset.usePlannerMenuEntries`).

- It sets `planner-store.weekLoadTabId`. `WeekLoadHost`, on the workspace page, opens the popover beside that tab's widget (the popup's while the popup shows it), on its right, or on its left where the right has no room.
- A press on the widget closes it. Esc hands the focus back to what opened it (the ⋯ button), else to the widget's first control.
- It closes with the widget editors (`registerEditorFields`): Settings opening, the widget popup, a data replace, another editor opening.

## The popover

`planner/WeekLoadPopover`, a `dialog` named `Week load`, on the shared popover root (`usePopoverAnchor` with a caret: under the meter on its right edge, flipped above it near the viewport's foot). It opens on this week every time and takes the focus.

Top down:

- **The header**: `‹`, `This week · Nov 23 – 29`, `›`. Other weeks are `Last week`, `3 weeks ago`, `Next week`, `In 2 weeks`. The arrows step one week and are inert at either end; an arrow going inert keeps the focus in the popover.
- **The summary**: the load, `dates · usual 13`, then the pills:
  - `50% slipped`, on past weeks and this week, once something has closed;
  - `6 over usual`, `Room for 4` or `At usual`.
- **The day chart**: 7 columns over a baseline, about 120px tall. Each column holds the day's count above it and one box per kind, bottom up: due, follow-up, planned.
  - A box is outlined in its kind's color and filled from the bottom as far as its dates were done, so it reads as a progress bar. Its empty part is slipped on a day gone by and still ahead on a day to come.
  - A dashed mark across the column sits at that weekday's usual: `usual.perWeek × weekdayShares[i]`.
  - Every column shares one scale (`week-load-words.chartScale`): the busiest day of all 15 weeks, or the highest usual mark, never under 6. So the weeks compare as they are stepped.
  - Each column is a `group` named with the day in words: `Wed, Nov 25: 3 due (2 done, 1 late); 2 follow-up (2 ahead)`, or `Thu, Nov 26: nothing`.
  - **Each box is two buttons**: its filled part (done) and the rest (slipped on a day gone by, still ahead on a day to come), each as tall as its share. Each is named and has a tooltip in words: `Wed, Nov 25 · 2 due done`, `Wed, Nov 25 · 3 due: 1 late, 2 moved`, `Fri, Nov 27 · 2 follow-up ahead`. A click closes the popover and opens the [task dialog](widget-chrome.md) on its tasks (`week-load-words.weekLoadDrill`, from the result's `taskIds`): titled `Due · Wed, Nov 25`, the done part's tasks as they are, the rest's under **Late**, **Moved**, **Removed** and **Ahead**.
  - Under the baseline, the weekday and date; today's in the accent.
- **The legend**: Due, Follow-up, Planned, Usual (the dashed line), and the empty box: `Slipped` on a past week, `Slipped or ahead` this week, `Ahead` on a week to come.
- **One line of words**:
  - a past week: `13 of 26 slipped: 4 late, 8 moved, 1 removed.`, or `Nothing slipped.`;
  - this week: `12 still ahead this week; 2 slipped so far (2 moved).`;
  - a week ahead: `Already over your usual week.`, `Already at your usual week.` or `Room for 4 more before your usual week.`
- **The often delayed line**, under a hairline: `5 tasks often delayed · last 8 weeks` (`1 task` for one; `week-load-words.oftenDelayedWords`). The count is every often delayed task (`often-delayed-store`'s `ids`), the screen filter not applied, as the week load counts; it is the same on every week. The line is one button, named `Show the 5 often delayed tasks` (`oftenDelayedShowName`): it closes the popover and opens those tasks in the task dialog, titled `Often delayed` (`oftenDelayedDrill`), whose Review reviews them. No line while Often delayed after is `0` or no task is often delayed.
- **The notes**, one line each, when the week reaches back before a log began.

Esc and a press outside close it; Esc stops there, so a widget popup behind it stays open.

### Colors

The kinds' colors are the app's: due `--color-deadline`, follow-up `--color-followup`, planned `--color-week-load-planned` (the plan tick's `--color-text-secondary`), all in `tokens.css`, so both themes come from the tokens.

## Often delayed

An open task is **often delayed** when it has Settings' **Often delayed after** (`oftenDelayedAfter`: default 3, `0` = off, at most 20) slips or more **since its last success**, looking back as far as the week load: this week's start, 8 weeks back. Completed tasks never are.

`services/stats/often-delayed.computeOftenDelayed` is pure. It reads each task's landings from the week load's own pass (`week-load.taskLandings`, over `landingFrame`), so it sees exactly what the chart counts.

- **A slip** is a landing that slipped: late, moved or removed, at the moment it settled (a move or removal at that change, a late landing at its day's end). A date moved before its day never lands, so it is no slip. A task left overdue lands once, so it counts once. Today, a move or removal counts at once; a landing still on today is ahead, not a slip.
- **A success** resets the count to zero:
  - a landing done, as the chart counts it (completed, followed up, or for a planned day a status update by the day's end);
  - a follow-up, as [above](#what-became-of-it) (an undone one is none), made on or before the next follow-up date it answered, or with none set. An early one counts; a late one does not. One dated back (a status update dated on a past day) is judged on the earlier of when it was recorded and the day it says, but resets the count only from when it was recorded;
  - a completion, or a repeating task's round, on or before the due date it had, or with none.
- **A completion reopened the same local day** is no success here, neither as a completion nor as the landing it made done. The chart still counts that landing as done.
- **A tie** between a slip and a success at the same moment goes to the success.
- **The count** is the slips after the last success. `since` is the earliest day among them that a counted slip's date was on. A row reads them as `Delayed 4 times since Nov 3`, with the year when it isn't this one (`utils/often-delayed.oftenDelayedLine`).
- **The logs' limits** hold: before `planLogSince` planned days place no task, and before `historyLogSince` follow-ups place none and there are no `followedUp` events to succeed with.

Where a date lands sets what can slip:

- While a due date sits overdue, it is the task's Planner day, so later follow-up dates never land and cannot slip. An on-time follow-up still resets the count.
- A planned day outranks the due date: a planned task's due date passing does not land.
- Moving a repeating task's due date forward by exactly its interval reads as a completed round: the week load cannot tell skipping a round from doing it, so it counts as done and resets the count.

**Computed once.** `hooks/use-often-delayed.useOftenDelayedSync` runs in `OftenDelayedHost`, in `App.tsx`'s shell beside `PurgeNoticeHost`: on every route, desktop and phone, once launch is done. It reads what `useWeekLoad` reads (the `week-load` events window is the same cache entry, so one read serves both) plus the threshold, and publishes to `stores/often-delayed-store`: `byId` (count and `since`) for the rows, `ids` for the filter word `often delayed`. A task whose count and `since` are unchanged keeps its object and an unchanged set keeps its `ids`, so rows and filters re-render only on a change. A new day recomputes. While the threshold is `0` it reads no events and publishes an empty result.

Where it shows:

- The checkbox's dog-ear and the row's words ([Lists](lists.md#often-delayed-tasks)).
- The filter word `often delayed` ([Filters](filters.md#the-words-that-read-settings)).
- The Review field's Often delayed sweep ([Review](review.md)).
- The popover's often delayed line, above.

## Where it lives

| Part | File |
|---|---|
| The statistic | `services/stats/week-load.ts` |
| The hook | `hooks/use-week-load.ts` |
| The meter | `components/workspace/planner/WeekLoadMeter.tsx` |
| The popover and its host | `components/workspace/planner/WeekLoadPopover.tsx` |
| The words and numbers | `components/workspace/planner/week-load-words.ts` |
| The styles | `components/workspace/planner/WeekLoad.module.css` |
| The ⋯ entry | `components/workspace/planner/planner-reset.tsx` |
| Often delayed: the rule, its host, its store | `services/stats/often-delayed.ts`, `hooks/use-often-delayed.ts`, `stores/often-delayed-store.ts` |
| Often delayed: the setting's bounds, the row's words | `utils/often-delayed.ts` |

Tests: `src/test/services/stats/week-load.test.ts` (one per rule), `src/test/hooks/use-week-load.test.tsx`, `src/test/components/workspace/planner-week-load.test.tsx` (the meter, the popover's weeks, stepping, the ⋯ entry), `e2e/planner-week-load.spec.ts` (placement and flip, the narrow widget and its bar, focus on Esc, a part opening its tasks). Often delayed: `src/test/services/stats/often-delayed.test.ts` (one per rule), `src/test/hooks/use-often-delayed.test.tsx`, `src/test/utils/often-delayed.test.ts`, `e2e/planner-review.spec.ts` (the line's Review).
