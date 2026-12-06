import type { FilterClauses } from '../models/filter-predicate'
import { hasDateFilters } from './date-filters'
import { hasMarkers } from './markers'

/**
 * Whether any clause of `c` filters: an id filter that is set (even with
 * nothing ticked — it then keeps no task), a text filter (not spaces alone),
 * a date clause or a Priority filter.
 */
export function hasFilterClause(c: FilterClauses): boolean {
  return c.personIds != null
    || c.statusIds != null
    || c.tags != null
    || (c.searchText ?? '').trim() !== ''
    || hasDateFilters(c.dates)
    || hasMarkers(c.markers)
}
