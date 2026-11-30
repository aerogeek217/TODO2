import { DATE_FIELD_VALUES, type DateAnchor, type DateField, type DateMatch, type FilterExpr, type TodoItem, type PersistedTodoItem, type TodoPredicate } from '../models'
import { expressionAtoms } from './filter-expression'
import { startOfDay } from './date'
import { isNegatableDateField } from './date-filters'
import { daysUntil, resolveDateAnchor, type WeekStart } from './effective-date'
import { matchTodoText, textMatchContextFor, type TextMatchContext, type TodoNameLookups } from './filter'
import { admitsCompleted, composeScreenFilter, predicateToCriteria, type CriteriaClauses, type FilterCriteria } from './filter-criteria'
import { matchesMarkerClause, type MarkerSettings } from './markers'
import { isStale } from './stale'
import { isDueNear } from './urgency'

/**
 * The settings a filter is evaluated with: the Markers filter's (urgent
 * range, which `due soon` / `followup soon` read too), the week start that
 * relative date anchors resolve against, Stale after (`stale`) and the
 * often delayed tasks (`often delayed`).
 * `settings-store.currentFilterSettings` reads them as they are now; a
 * memoized caller passes its own subscribed copy (`useFilterSettings`) so a
 * settings change re-runs it.
 */
export interface FilterSettings extends MarkerSettings {
  weekStartsOn: WeekStart
  /** Settings' Stale after, in days (`0`: off, so `stale` keeps nothing). */
  staleAfterDays: number
  /**
   * The often delayed tasks (`stores/often-delayed-store`'s `ids`; empty
   * while Often delayed after is off or before the first read), which
   * `often delayed` keeps.
   */
  oftenDelayedIds: ReadonlySet<number>
}


/** One task as the clause matchers read it. */
interface ClauseTask {
  todo: TodoItem
  personIds: number[] | undefined
  tagIds: number[] | undefined
  today: Date
  searchCtx: TextMatchContext | undefined
  settings: FilterSettings
}

// ── One clause each (the caller checks that the clause filters) ─────────────

function matchesStatusClause(c: CriteriaClauses, t: ClauseTask): boolean {
  // 0 = no status.
  const ticked = c.statusIds?.has(t.todo.statusId ?? 0) === true
  return ticked !== (c.negate?.statusIds === true)
}

function matchesTextClause(c: CriteriaClauses, t: ClauseTask): boolean {
  return matchTodoText(t.todo, c.searchText, t.searchCtx).matched
}

function matchesPeopleClause(c: CriteriaClauses, t: ClauseTask): boolean {
  const ids = c.personIds
  const people = t.personIds ?? []
  const personMatch = ids != null && people.some((id) => ids.has(id))
  const unassignedSentinel = people.length === 0 && ids?.has(0) === true
  // Is: one of the ticked people (or unassigned when ticked). Is not: none of them.
  return (personMatch || unassignedSentinel) !== (c.negate?.personIds === true)
}

function matchesTagsClause(c: CriteriaClauses, t: ClauseTask): boolean {
  // 0 = no tags. Is: one of the ticked tags (or untagged when No tags is
  // ticked). Is not: none of them (untagged passes unless No tags is ticked).
  const ids = c.tags
  const assigned = t.tagIds ?? []
  const tagMatch = ids != null && (assigned.some((id) => ids.has(id)) || (assigned.length === 0 && ids.has(0)))
  return tagMatch !== (c.negate?.tags === true)
}

function matchesDateClause(c: CriteriaClauses, field: DateField, t: ClauseTask): boolean {
  const clause = c.dates[field]
  return clause == null || matchesDateMatch(t.todo, field, clause, t.today, t.settings.weekStartsOn)
}

/**
 * Runs `test` on each clause of `c` that filters, in a fixed order (cheap
 * ones first), and stops at the first result equal to `stopAt`: with
 * `false` that is "every clause passes", with `true` "some clause passes".
 * Returns `stopAt` when it stopped, `!stopAt` when it ran through, and `null`
 * when no clause filters.
 */
function scanClauses(c: CriteriaClauses, t: ClauseTask, stopAt: boolean): boolean | null {
  let any = false
  const hit = (result: boolean): boolean => {
    any = true
    return result === stopAt
  }
  if (c.statusIds != null && hit(matchesStatusClause(c, t))) return stopAt
  if (c.searchText && hit(matchesTextClause(c, t))) return stopAt
  if (c.personIds != null && hit(matchesPeopleClause(c, t))) return stopAt
  for (const clause of c.markers ?? []) {
    if (hit(matchesMarkerClause(t.todo, clause, t.today, t.settings))) return stopAt
  }
  if (c.tags != null && hit(matchesTagsClause(c, t))) return stopAt
  for (const field of DATE_FIELD_VALUES) {
    if (c.dates[field] && hit(matchesDateClause(c, field, t))) return stopAt
  }
  return any ? !stopAt : null
}

/** Whether the task passes every clause of `c` (no clause: it passes). */
function passesEveryClause(c: CriteriaClauses, t: ClauseTask): boolean {
  return scanClauses(c, t, false) !== false
}

/** Whether the task passes an expression (`TodoPredicate.expression`): each atom read as the chip that says it. */
function matchesExpression(e: FilterExpr, t: ClauseTask): boolean {
  switch (e.kind) {
    case 'and': return e.items.every((item) => matchesExpression(item, t))
    case 'or': return e.items.some((item) => matchesExpression(item, t))
    case 'not': return !matchesExpression(e.item, t)
    case 'person': {
      const people = t.personIds ?? []
      return e.id === 0 ? people.length === 0 : people.includes(e.id)
    }
    case 'tag': {
      const tags = t.tagIds ?? []
      return e.id === 0 ? tags.length === 0 : tags.includes(e.id)
    }
    case 'status': return (t.todo.statusId ?? 0) === e.id
    case 'priority': return matchesMarkerClause(t.todo, { values: [e.value] }, t.today, t.settings)
    case 'text': return matchTodoText(t.todo, e.text, t.searchCtx).matched
    case 'date': return matchesDateMatch(t.todo, e.field, e.match, t.today, t.settings.weekStartsOn)
    case 'stale': return isStale(t.todo, t.today, t.settings.staleAfterDays)
    case 'oftenDelayed': return t.todo.id != null && t.settings.oftenDelayedIds.has(t.todo.id)
    case 'soon': {
      const dueIn = daysUntil(e.field === 'deadline' ? t.todo.dueDate : t.todo.nextFollowupAt, t.today)
      return dueIn != null && isDueNear(dueIn, t.settings.urgentRange)
    }
  }
}

/**
 * Canonical evaluator. Takes runtime filter state (`FilterCriteria`) and a
 * single todo; returns whether the todo passes the filter: its completion
 * (`admitsCompleted`: Show completed, or a Completed range among the clauses
 * or the expression's top-level terms), every clause and the expression (`matchesExpression`). A People / Status /
 * Tags clause with its "is not" switch passes the tasks the clause without
 * it would fail (`FilterNegation`), and an "is not" date range the dated
 * tasks outside it and every task without the date (`matchesDateMatch`).
 */
export function matchesFilter(
  filters: FilterCriteria,
  todo: TodoItem,
  assignedPersonIds: number[] | undefined,
  today: Date,
  searchCtx: TextMatchContext | undefined,
  assignedTagIds: number[] | undefined,
  settings: FilterSettings,
): boolean {
  if (todo.isCompleted && !admitsCompleted(filters)) return false
  const t: ClauseTask = { todo, personIds: assignedPersonIds, tagIds: assignedTagIds, today, searchCtx, settings }
  if (!passesEveryClause(filters, t)) return false
  return filters.expression == null || matchesExpression(filters.expression, t)
}

/** Whether evaluating `f` reads a text filter — its own or its expression's — so needs the task's names. */
export function readsText(f: FilterCriteria): boolean {
  return !!f.searchText
    || (f.expression != null && expressionAtoms(f.expression).some((a) => a.kind === 'text'))
}

/** The task's date of one date type, or null when it has none. */
function todoDate(todo: TodoItem, field: DateField): Date | null {
  switch (field) {
    case 'deadline': return todo.dueDate ? new Date(todo.dueDate) : null
    case 'planned': return todo.doDate ? new Date(todo.doDate) : null
    case 'followup': return todo.nextFollowupAt ? new Date(todo.nextFollowupAt) : null
    case 'lastFollowup': return todo.lastFollowupAt ? new Date(todo.lastFollowupAt) : null
    // Only a completed task has a completion date (reopening clears it).
    case 'completed': return todo.isCompleted && todo.completedAt ? new Date(todo.completedAt) : null
    case 'created': return todo.createdAt
    case 'modified': return todo.modifiedAt
  }
}

/**
 * Whether a task passes one date clause: Any / None (`set` / `unset`) by whether the
 * date is set; a range by the date as a day (anchors resolved against
 * `today`; either end open), a task without the date passing only with
 * `includeNoDate`. An "is not" range (`not`; ignored on Completed, which
 * has none) passes the dated tasks the range without it fails, and every
 * task without the date. A range with neither end passes every task.
 */
export function matchesDateMatch(todo: TodoItem, field: DateField, clause: DateMatch, today: Date, weekStartsOn: WeekStart): boolean {
  const raw = todoDate(todo, field)
  if (clause.match === 'set') return raw != null
  if (clause.match === 'unset') return raw == null
  if (clause.start == null && clause.end == null) return true
  const not = clause.not === true && isNegatableDateField(field)
  if (!raw) return not || clause.includeNoDate === true
  return dayInRange(startOfDay(new Date(raw)), clause.start, clause.end, today, weekStartsOn) !== not
}

/** Whether day `d` is within [start, end] (the end's whole day; either end open). */
function dayInRange(d: Date, start: DateAnchor | null, end: DateAnchor | null, today: Date, weekStartsOn: WeekStart): boolean {
  if (start != null && d < startOfDay(resolveDateAnchor(start, today, weekStartsOn))) return false
  if (end != null) {
    const last = new Date(resolveDateAnchor(end, today, weekStartsOn))
    last.setHours(23, 59, 59, 999)
    if (d > last) return false
  }
  return true
}

/**
 * `matchesFilter` with assignments and names resolved from `lookups` — the
 * one evaluation path shared by the screen filter (`applyFilter`, e.g. the
 * calendar widget) and list widgets (`createPredicateEvaluator`), so search
 * hits the same person / status / tag names on both.
 */
export function matchesFilterWithLookups(
  filters: FilterCriteria,
  todo: PersistedTodoItem,
  lookups: TodoNameLookups,
  today: Date,
  settings: FilterSettings,
): boolean {
  const personIds = (lookups.assignedPeopleMap.get(todo.id) ?? []).map((p) => p.id!)
  const tagIds = (lookups.assignedTagsMap.get(todo.id) ?? []).map((t) => t.id!)
  const searchCtx = readsText(filters) ? textMatchContextFor(todo, lookups) : undefined
  return matchesFilter(filters, todo, personIds, today, searchCtx, tagIds, settings)
}

/**
 * Canonical bulk evaluator. See `matchesFilter`.
 */
export function applyFilter(
  filters: FilterCriteria,
  todos: readonly PersistedTodoItem[],
  lookups: TodoNameLookups,
  today: Date,
  settings: FilterSettings,
): PersistedTodoItem[] {
  return todos.filter((t) => matchesFilterWithLookups(filters, t, lookups, today, settings))
}

/**
 * Membership evaluator for stored list predicates (`buildList`'s
 * `evalPredicate`). Converts each predicate to criteria once.
 */
export function createPredicateEvaluator(
  lookups: TodoNameLookups,
  today: Date,
  settings: FilterSettings,
): (predicate: TodoPredicate, todo: PersistedTodoItem) => boolean {
  const criteriaByPredicate = new WeakMap<TodoPredicate, FilterCriteria>()
  return (predicate, todo) => {
    let criteria = criteriaByPredicate.get(predicate)
    if (!criteria) {
      criteria = predicateToCriteria(predicate)
      criteriaByPredicate.set(predicate, criteria)
    }
    return matchesFilterWithLookups(criteria, todo, lookups, today, settings)
  }
}

/** Whether `todo` passes `list` composed with the `screen` filter (see `composeScreenFilter`). */
export function matchesComposedFilter(
  screen: FilterCriteria,
  list: FilterCriteria,
  todo: PersistedTodoItem,
  lookups: TodoNameLookups,
  today: Date,
  settings: FilterSettings,
): boolean {
  const [screenStage, listStage] = composeScreenFilter(screen, list)
  return matchesFilterWithLookups(listStage, todo, lookups, today, settings)
    && matchesFilterWithLookups(screenStage, todo, lookups, today, settings)
}

/**
 * `createPredicateEvaluator` with the screen filter composed in: a stored list
 * predicate matches a task only when the task also passes `screen` (see
 * `composeScreenFilter`).
 */
export function createScreenComposedEvaluator(
  screen: FilterCriteria,
  lookups: TodoNameLookups,
  today: Date,
  settings: FilterSettings,
): (predicate: TodoPredicate, todo: PersistedTodoItem) => boolean {
  // Composed once per predicate, not once per task.
  const stagesByPredicate = new WeakMap<TodoPredicate, readonly [FilterCriteria, FilterCriteria]>()
  return (predicate, todo) => {
    let stages = stagesByPredicate.get(predicate)
    if (!stages) {
      stages = composeScreenFilter(screen, predicateToCriteria(predicate))
      stagesByPredicate.set(predicate, stages)
    }
    const [screenStage, listStage] = stages
    return matchesFilterWithLookups(listStage, todo, lookups, today, settings)
      && matchesFilterWithLookups(screenStage, todo, lookups, today, settings)
  }
}
