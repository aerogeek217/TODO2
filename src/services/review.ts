import type { FilterExpr, Person, Tag, TodoPredicate } from '../models'
import type { BreakdownColumn, BreakdownConfig } from '../models/chart-widgets'
import { currentScreenFilter } from '../stores/screen-filter'
import { listAsShownNow } from '../stores/list-draft-store'
import { useListWidgetStore, type ReviewFilter, type ShownListSection } from '../stores/list-widget-store'
import { useStatusStore } from '../stores/status-store'
import type { TaskDialogPayload } from '../stores/task-dialog-payload'
import { useTodoStore } from '../stores/todo-store'
import { admitsCompleted, criteriaToPredicate, predicateToCriteria } from '../utils/filter-criteria'
import { normalizeExpression, wholeExpression } from '../utils/filter-expression'
import { PLANNER_WINDOW_DAYS, plannerOffset } from '../utils/planner'
import { applyRuntimeFilter } from './build-list'
import { zoomTargetTab } from './list-zoom'
import type { AgeBucket, BreakdownRow, DueBucket, PriorityGroupKey } from './stats/breakdown'

/**
 * What each Review button sends to a Review widget: a
 * filter (`ReviewFilter`, the expression its field shows) built from where
 * the button is — a list tab as it shows its tasks, a person, a tag, several
 * people, a Breakdown row or one of its count columns, the top bar's filter.
 * The jump itself is `services/review-jump`. Every filter is built as a tree
 * of ids (`FilterExpr`), never as text: a name with spaces, quotes or
 * parentheses prints as the field quotes it.
 */

/** The filter that keeps every open task (an `and` of nothing; it prints as an empty field). */
const EVERY_TASK: FilterExpr = { kind: 'and', items: [] }

/** `terms` ANDed (the absent ones left out) in normal form; null when none is left. */
function allOf(terms: readonly (FilterExpr | null | undefined)[]): FilterExpr | null {
  const items = terms.filter((t): t is FilterExpr => t != null)
  if (items.length === 0) return null
  return normalizeExpression(items.length === 1 && items[0] ? items[0] : { kind: 'and', items })
}

/** A Review widget's filter of `expression` (null: every open task). The widget reviews open tasks, so never `done`. */
function reviewFilterOf(expression: FilterExpr | null): ReviewFilter {
  return { expression: expression ?? EVERY_TASK, showCompleted: false }
}

/** A review entry point's label for `n` tasks: `Review these 8 tasks` (`Review this task` for one). */
export function reviewTasksLabel(n: number): string {
  return n === 1 ? 'Review this task' : `Review these ${n} tasks`
}

// ── People and tags ─────────────────────────────────────────────────────────

/** A person's open tasks: `@Name`. */
export function personReviewFilter(person: Pick<Person, 'id'> & { id: number }): ReviewFilter {
  return reviewFilterOf({ kind: 'person', id: person.id })
}

/** A tag's open tasks: `#name`. */
export function tagReviewFilter(tag: Pick<Tag, 'id'> & { id: number }): ReviewFilter {
  return reviewFilterOf({ kind: 'tag', id: tag.id })
}

/** Several people's open tasks together: `@A or @B` (one person: `@A`). Null with none. */
export function peopleReviewFilter(people: readonly Pick<Person, 'id'>[]): ReviewFilter | null {
  const atoms = people.flatMap((p): FilterExpr[] => (p.id != null ? [{ kind: 'person', id: p.id }] : []))
  if (atoms.length === 0) return null
  return reviewFilterOf(normalizeExpression(atoms.length === 1 && atoms[0] ? atoms[0] : { kind: 'or', items: atoms }))
}

// ── A list tab ──────────────────────────────────────────────────────────────

/** A list's sections as their tasks, each once, at its first place (a task in several People groups). */
export function sectionTaskIds(sections: readonly ShownListSection[]): number[] {
  const seen = new Set<number>()
  for (const section of sections) for (const t of section.todos) seen.add(t.id)
  return [...seen]
}

/** How many open tasks list tab `tabId` shows now (each once); 0 while it isn't on screen. */
export function listReviewCount(tabId: string): number {
  const shown = useListWidgetStore.getState().shown[tabId]
  if (!shown) return 0
  return openCount(sectionTaskIds(shown.sections))
}

/** How many of `ids` are open tasks. */
function openCount(ids: readonly number[]): number {
  const open = new Set(useTodoStore.getState().todos.filter((t) => !t.isCompleted).map((t) => t.id))
  return ids.filter((id) => open.has(id)).length
}

/**
 * List tab `tabId`'s filter as it shows its tasks: the list's whole
 * filter as edited (its chips or its expression as one expression,
 * `wholeExpression`), its prompt pick taking the place of that field's own
 * term as the list applies it (`applyRuntimeFilter`). Its manual order and
 * group dividers don't carry over. Null while the tab isn't on screen or its
 * prompt waits for a pick.
 */
export function listReviewFilter(tabId: string): ReviewFilter | null {
  const shown = useListWidgetStore.getState().shown[tabId]
  if (!shown) return null
  const definition = listAsShownNow(shown.listId)
  if (!definition) return null
  let predicate: TodoPredicate = definition.membership.predicate
  if (definition.runtimeFilter) {
    const pick = useListWidgetStore.getState().picks[tabId]
    if (!pick || pick.length === 0) return null
    predicate = applyRuntimeFilter(predicate, definition.runtimeFilter, pick)
  }
  return reviewFilterOf(wholeExpression(predicate))
}

/**
 * The list tab Review List acts on (the shortcut, the palette): the one on
 * screen the user was last in, as the zoom commands pick it
 * (`zoomTargetTab`), while it shows an open task; else null.
 */
export function reviewTargetTabId(): string | null {
  const tab = zoomTargetTab()
  return tab && listReviewCount(tab.id) > 0 ? tab.id : null
}

// ── The top bar's filter ────────────────────────────────────────────────────

/** The filtered-tasks panel's review: the top bar's chips, its text search and the expression typed beside them, as one expression (none while the filter is paused). */
export function screenReviewFilter(): ReviewFilter {
  return reviewFilterOf(wholeExpression(criteriaToPredicate(currentScreenFilter())))
}

// ── The task dialog ─────────────────────────────────────────────────────────

/** A review of exactly `ids` (open ones), named `name` (the task dialog's title): no filter says what it lists. */
export function givenTasksReviewFilter(ids: readonly number[], name: string): ReviewFilter {
  return { ...reviewFilterOf(null), tasks: { ids: [...ids], name } }
}

/** What the Review field and the small face say for a review of given tasks: `Tasks from “Late · Tue”`. */
export function givenTasksWords(name: string): string {
  return `Tasks from “${name}”`
}

/**
 * The task dialog's Review these N tasks: the opener's own filter where it
 * handed one (`payload.review`: a Breakdown row, a Neglect zone), the screen
 * filter's tasks as the screen filter, a person's as `@Name`, a tag's (any
 * other predicate) as that filter, and given tasks — a Number, a week load
 * day, a cluster, the often delayed tasks — as exactly the open tasks it
 * lists (`listed`).
 */
export function taskDialogReviewFilter(payload: TaskDialogPayload, listed: readonly number[]): ReviewFilter {
  const { source } = payload
  if (payload.review) return payload.review
  if (source.kind === 'screen') return screenReviewFilter()
  if (payload.personId != null) return personReviewFilter({ id: payload.personId })
  if (source.kind === 'predicate') return reviewFilterOf(wholeExpression(source.predicate))
  return givenTasksReviewFilter(listed, payload.title)
}

// ── A Neglect map zone ──────────────────────────────────────────────────────

/** The Neglect map zones a filter says (handed to their lists for the lists' Review). */
export type NeglectReviewZone = 'slipping' | 'drifting' | 'forgotten'

const STALE: FilterExpr = { kind: 'stale' }
const DUE_SOON: FilterExpr = { kind: 'soon', field: 'deadline' }
const FOLLOWUP_SOON: FilterExpr = { kind: 'soon', field: 'followup' }
const dateIs = (field: 'deadline' | 'followup' | 'planned', match: 'set' | 'unset'): FilterExpr => ({ kind: 'date', field, match: { match } })
const not = (item: FilterExpr): FilterExpr => ({ kind: 'not', item })

/**
 * Each zone as the words that read Settings say it, so the review keeps
 * what the map counts and follows Settings as they change (`utils/neglect-map`):
 * - Slipping: `(due soon or followup soon) and stale`;
 * - Drifting: `(due any or followup any) and not due soon and not followup soon and stale`;
 * - Forgotten: `no due and no followup and planned none and stale`.
 */
const NEGLECT_ZONE_TERMS: Record<NeglectReviewZone, readonly FilterExpr[]> = {
  slipping: [{ kind: 'or', items: [DUE_SOON, FOLLOWUP_SOON] }, STALE],
  drifting: [{ kind: 'or', items: [dateIs('deadline', 'set'), dateIs('followup', 'set')] }, not(DUE_SOON), not(FOLLOWUP_SOON), STALE],
  forgotten: [dateIs('deadline', 'unset'), dateIs('followup', 'unset'), dateIs('planned', 'unset'), STALE],
}

/**
 * A Neglect map zone's review (its words' and its list's Review): the zone
 * as an expression, AND `not !Status` for each hidden status of the tab
 * that still exists (a deleted one's id hides nothing on the map either).
 * The popup review composes the screen filter as the map does (both start
 * from `useStatsBase().shown`), so its queue is the zone's count.
 */
export function neglectZoneReviewFilter(zone: NeglectReviewZone, hiddenStatusIds: readonly number[] = []): ReviewFilter {
  const known = new Set(useStatusStore.getState().statuses.flatMap((s) => (s.id != null ? [s.id] : [])))
  const hidden = hiddenStatusIds.filter((id) => known.has(id)).map((id): FilterExpr => not({ kind: 'status', id }))
  return reviewFilterOf(allOf([...NEGLECT_ZONE_TERMS[zone], ...hidden]))
}

// ── Sweeps ──────────────────────────────────────────────────────────────────

/** The Review field's sweeps (its browse list's first section). */
export type ReviewSweepId = 'forgotten' | 'attention' | 'oftenDelayed' | 'unassigned'

interface ReviewSweep {
  id: ReviewSweepId
  label: string
  filter: ReviewFilter
}

/** `followup <= today`: a next follow-up due today or late. */
const FOLLOWUP_BY_TODAY: FilterExpr = {
  kind: 'date',
  field: 'followup',
  match: { match: 'range', start: null, end: { kind: 'relative', token: 'today' } },
}

/** The often delayed tasks' review: `often delayed` (the week load popover's Review, the Often delayed sweep). */
export function oftenDelayedReviewFilter(): ReviewFilter {
  return reviewFilterOf({ kind: 'oftenDelayed' })
}

/**
 * The sweeps the Review field's browse list starts with, in order, each a
 * whole filter the field shows as its expression; the field lists only
 * those with tasks. Forgotten is the Neglect map's zone as its list's
 * Review sends it; it and Often delayed follow Settings (Stale after, the
 * due-soon range, Often delayed after) as they change:
 * - Forgotten: `no due and no followup and planned none and stale`;
 * - Needs attention: `due soon or followup <= today`;
 * - Often delayed: `often delayed`;
 * - No person: `no person`.
 */
export const REVIEW_SWEEPS: readonly ReviewSweep[] = [
  { id: 'forgotten', label: 'Forgotten', filter: reviewFilterOf(allOf(NEGLECT_ZONE_TERMS.forgotten)) },
  { id: 'attention', label: 'Needs attention', filter: reviewFilterOf({ kind: 'or', items: [DUE_SOON, FOLLOWUP_BY_TODAY] }) },
  { id: 'oftenDelayed', label: 'Often delayed', filter: oftenDelayedReviewFilter() },
  { id: 'unassigned', label: 'No person', filter: reviewFilterOf({ kind: 'person', id: 0 }) },
]

// ── A Planner group ─────────────────────────────────────────────────────────

/** `field` on a day from `start` through `end` days from today (null: open). */
const offsetRange = (field: 'planned' | 'deadline' | 'followup', start: number | null, end: number | null): FilterExpr => ({
  kind: 'date',
  field,
  match: {
    match: 'range',
    start: start == null ? null : { kind: 'offset', days: start },
    end: end == null ? null : { kind: 'offset', days: end },
  },
})

/** `field <= today`. */
const byToday = (field: 'deadline' | 'followup'): FilterExpr => ({
  kind: 'date',
  field,
  match: { match: 'range', start: null, end: { kind: 'relative', token: 'today' } },
})

/**
 * A Planner group's review (the ⋯ menu's Review › Today / Delayed), as an
 * expression that keeps what `utils/planner.plannerView` puts in the group
 * for a window `offset` days on (a multiple of 7):
 * - Delayed: `planned < today`;
 * - Today: `planned = today`, or — not planned, or planned past the
 *   window (`planned >= +{offset + 7}d`), where it sits on its natural day —
 *   `due <= today or followup <= today`;
 * - late (Also today's Review button): those not planned, or planned past
 *   the window, with `due < today or followup < today`.
 */
export function plannerReviewFilter(group: 'today' | 'late' | 'delayed', offset: number): ReviewFilter {
  if (group === 'delayed') return reviewFilterOf(offsetRange('planned', null, -1))
  const pastWindow = plannerOffset(offset) + PLANNER_WINDOW_DAYS
  const onItsDates: FilterExpr = { kind: 'or', items: [{ kind: 'date', field: 'planned', match: { match: 'unset' } }, offsetRange('planned', pastWindow, null)] }
  if (group === 'late') {
    return reviewFilterOf({ kind: 'and', items: [onItsDates, { kind: 'or', items: [offsetRange('deadline', null, -1), offsetRange('followup', null, -1)] }] })
  }
  return reviewFilterOf({
    kind: 'or',
    items: [
      offsetRange('planned', 0, 0),
      { kind: 'and', items: [onItsDates, { kind: 'or', items: [byToday('deadline'), byToday('followup')] }] },
    ],
  })
}

// ── A Breakdown row ─────────────────────────────────────────────────────────

/** A date range of `field`, each end a day offset from today (null: open). */
function daysRange(field: 'deadline' | 'created', start: number | null, end: number | null): FilterExpr {
  return {
    kind: 'date',
    field,
    match: {
      match: 'range',
      start: start == null ? null : { kind: 'offset', days: start },
      end: end == null ? null : { kind: 'offset', days: end },
    },
  }
}

const URGENT: FilterExpr = { kind: 'priority', value: 'urgent' }
const IMPORTANT: FilterExpr = { kind: 'priority', value: 'important' }
const FOCUS: FilterExpr = { kind: 'priority', value: 'focus' }

/** Each priority row: the exclusive priority groups (`utils/markers.priorityRank`). */
const PRIORITY_TERMS: Record<PriorityGroupKey, FilterExpr> = {
  focus: FOCUS,
  urgentImportant: { kind: 'and', items: [URGENT, IMPORTANT, not(FOCUS)] },
  urgent: { kind: 'and', items: [URGENT, not(IMPORTANT), not(FOCUS)] },
  important: { kind: 'and', items: [IMPORTANT, not(URGENT), not(FOCUS)] },
}

/** Each due row (`services/stats/breakdown` `dueBucketOf`: days until due). */
const DUE_TERMS: Record<DueBucket, FilterExpr> = {
  overdue: daysRange('deadline', null, -1),
  today: daysRange('deadline', 0, 0),
  week: daysRange('deadline', 1, 7),
  later: daysRange('deadline', 8, null),
}

/** Each age row (`ageBucketOf`: whole days since created). */
const AGE_TERMS: Record<AgeBucket, FilterExpr> = {
  week: daysRange('created', -6, null),
  month: daysRange('created', -27, -7),
  quarter: daysRange('created', -90, -28),
  older: daysRange('created', null, -91),
}

/**
 * A people (tags) row's term: its person (tag) — and, under `@` / `#` picks
 * on both the Breakdown's filter and the top bar that overlap in part, none
 * of the people every pick names (`BreakdownRow.excludes`): a task that has
 * one of those counts under them alone, so `@Ben and not @Aisha` is what
 * Ben's row holds.
 */
function apartFrom(term: FilterExpr, kind: 'person' | 'tag', excludes: readonly number[] | undefined): FilterExpr {
  if (!excludes || excludes.length === 0) return term
  return { kind: 'and', items: [term, ...excludes.map((id) => not({ kind, id }))] }
}

/**
 * A Breakdown row as a filter term — the tasks the row holds among the
 * chart's (`services/stats/breakdown`): a person, a tag (without the ones
 * the row leaves out, `apartFrom`), a status, a priority group, a due or an
 * age bucket, or the split's none row (Unassigned, No tags, No status, No
 * priority, No due date). Every split's rows are expressible; null only for
 * a row this build doesn't know.
 */
export function breakdownRowTerm(row: Pick<BreakdownRow, 'entity' | 'excludes'>, splitBy: BreakdownConfig['splitBy']): FilterExpr | null {
  const e = row.entity
  switch (e.kind) {
    case 'person': return apartFrom({ kind: 'person', id: e.person.id }, 'person', row.excludes)
    case 'tag': return apartFrom({ kind: 'tag', id: e.tag.id }, 'tag', row.excludes)
    case 'status': return { kind: 'status', id: e.status.id }
    case 'priority': return PRIORITY_TERMS[e.group]
    case 'due': return DUE_TERMS[e.bucket]
    case 'age': return AGE_TERMS[e.bucket]
    case 'none':
      switch (splitBy) {
        case 'people': return { kind: 'person', id: 0 }
        case 'tags': return { kind: 'tag', id: 0 }
        case 'status': return { kind: 'status', id: 0 }
        case 'priority': return { kind: 'priority', value: 'none' }
        case 'due': return { kind: 'date', field: 'deadline', match: { match: 'unset' } }
        default: return null
      }
  }
}

/**
 * Whether a Breakdown's rows can be reviewed: not while its filter lets
 * completed tasks through (Show completed, a Completed range — "completed
 * this week by person"). Its rows then count tasks a review, which takes
 * open tasks only, would not show, so no filter is handed: their lists
 * review the open tasks they list.
 */
export function breakdownReviews(config: Pick<BreakdownConfig, 'filter'>): boolean {
  return !admitsCompleted(predicateToCriteria(config.filter))
}

/**
 * A Breakdown row's review, handed to its list for the list's Review: the
 * Breakdown's own filter AND the row; with `column` (a count column's
 * count), AND that column's filter too. Null when the row can't be said as
 * a filter, or the Breakdown counts completed tasks (`breakdownReviews`) —
 * the list then reviews the open tasks it lists.
 */
export function breakdownReviewFilter(
  config: Pick<BreakdownConfig, 'filter' | 'splitBy'>,
  row: Pick<BreakdownRow, 'entity' | 'excludes'>,
  column?: Pick<BreakdownColumn, 'filter'>,
): ReviewFilter | null {
  if (!breakdownReviews(config)) return null
  const term = breakdownRowTerm(row, config.splitBy)
  if (!term) return null
  return reviewFilterOf(allOf([wholeExpression(config.filter), term, column ? wholeExpression(column.filter) : null]))
}
