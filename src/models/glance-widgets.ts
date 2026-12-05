/**
 * The glance widgets' settings (D25 N): a Number's config (D26 P5) and each section
 * widget's options — the choices a tab menu offers, their defaults, and the
 * pickers that read them from untrusted input (a stored layout, an import).
 */

import type { TodoPredicate } from './filter-predicate'
import type { IconValue } from './icon'
import {
  DEFAULT_NUMBER_OLDEST_BY,
  isNumberListRef,
  isNumberOldestBy,
  NUMBER_GROUP_MAX,
  NUMBER_SHAPE_FIELD,
  NUMBER_SHAPE_FIELDS,
  NUMBER_SHOWS,
  pickNumberGoal,
  type NumberGoal,
  type NumberGroupItem,
  type NumberListRef,
  type NumberOldestBy,
  type NumberShow,
} from './number-shapes'
import { includes } from './includes'

type Obj = Record<string, unknown>

// ── Numbers ─────────────────────────────────────────────────────────────────

/** When a Number lights up in its colour (D18): never, or while its count is above / below `litAt`. */
export const NUMBER_LIT_WHEN = ['never', 'above', 'below'] as const
export type NumberLitWhen = (typeof NUMBER_LIT_WHEN)[number]

/** What a Number's change is against: yesterday's end, the same point of last week, or nothing (no change shown). */
const NUMBER_COMPARES = ['yesterday', 'lastWeek', 'none'] as const
export type NumberCompare = (typeof NUMBER_COMPARES)[number]

/** A new Number's name: its empty filter counts every open task. */
const DEFAULT_NUMBER_NAME = 'Open'

/**
 * The longest Number name kept — a chart's too (`CHART_NAME_MAX`): what the
 * editors' name fields take, and what a label on a glance widget has room
 * for. Shorter than a tab's own name (`TAB_NAME_MAX`, 200): a stored name
 * past it is cut to it when read (`readStoredName`), never reset.
 */
export const NUMBER_NAME_MAX = 80

/** The largest `litAt` kept. */
export const NUMBER_LIT_AT_MAX = 1_000_000

/**
 * A Number (D26 P5, board X): the tasks a filter keeps — composed with the
 * top bar's filter, as a list's is — shown as their count.
 */
export interface NumberConfig {
  /** Its label and tab title (may be blank while it's being typed: the tab then reads `Number`). */
  name: string
  /** Its colour when lit — its label, count and line —, a hex (`#rgb` / `#rrggbb`, drawn per theme: `utils/theme-color`); absent = Auto (the accent). */
  color?: string
  /**
   * Its colour while not lit (widget feedback 2D) — its label, count and line —, a hex as `color`;
   * absent = Auto (the label muted, the count in the text colour, the line in the accent). Optional.
   */
  unlitColor?: string
  /** What it counts: a Graphical or expression filter, as a list's (an empty one keeps every open task). */
  filter: TodoPredicate
  show: NumberShow
  litWhen: NumberLitWhen
  /** The threshold of `above` / `below` (a whole number); absent with `never`. */
  litAt?: number
  compare: NumberCompare
  /** Its large face's breakdown (the count's); absent = `none`. */
  breakdown?: NumberBreakdown
  // The active shape's field (D26 P6, `models/number-shapes`): only that one is kept.
  /** `share`: the tasks it is a share of; absent = every open task. */
  of?: TodoPredicate
  /** `oldest`: the date its tasks age by. */
  oldestBy?: NumberOldestBy
  /** `goal`: its goal. */
  goal?: NumberGoal
  /** `group`: its counts (1 – `NUMBER_GROUP_MAX`), each with its own filter; its own `filter` is unused. */
  items?: NumberGroupItem[]
  /** `list`: the list it follows (absent until one is picked); its own `filter` is unused. */
  list?: NumberListRef
}

/** A new Number's config: an empty filter (every open task), never lit, against yesterday. */
function newNumberConfig(filter: TodoPredicate): NumberConfig {
  return { name: DEFAULT_NUMBER_NAME, filter, show: 'count', litWhen: 'never', compare: 'yesterday' }
}

/**
 * One Number of a Numbers widget (`NumbersTabConfig.items`): its config, its
 * id — in its layout's id space, so no item id is a track's, a cell's, a
 * tab's or another item's — and its own icon (absent = never picked; `{ kind:
 * 'none' }` = No icon, picked).
 */
export interface NumberItem extends NumberConfig {
  id: string
  icon?: IconValue
}

/** A new Number with id `id`: `newNumberConfig`'s config. */
export function newNumberItem(id: string, filter: TodoPredicate): NumberItem {
  return { id, ...newNumberConfig(filter) }
}

/** A Number's config without its item's id and icon. */
export function numberConfigOfItem(item: NumberItem): NumberConfig {
  const { id: _id, icon: _icon, ...config } = item
  void _id
  void _icon
  return config
}

/**
 * One Number as its face, its editor and its menu read it: its item's id,
 * its config apart (`numberConfigOfItem`) and its icon. `kind` marks it a
 * Number wherever a tab could stand (`data-glance="number"`, a face's rule).
 */
export interface NumberEntry {
  id: string
  kind: 'number'
  config: NumberConfig
  icon?: IconValue
}

const entries = new WeakMap<NumberItem, NumberEntry>()

/**
 * `item` as a `NumberEntry` — `preview` (its editor's draft) for its config
 * when given. Without one, the same item gives the same object (the Number's
 * hooks' shared memos key on it).
 */
export function numberEntryOf(item: NumberItem, preview?: NumberConfig): NumberEntry {
  const known = preview ? undefined : entries.get(item)
  if (known) return known
  const entry: NumberEntry = { id: item.id, kind: 'number', config: preview ?? numberConfigOfItem(item), ...(item.icon ? { icon: item.icon } : {}) }
  if (!preview) entries.set(item, entry)
  return entry
}

const HEX_COLOR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

/** A Number's stored colour: a hex. */
export function isNumberColor(v: unknown): v is string {
  return typeof v === 'string' && HEX_COLOR.test(v)
}

/** A Number's stored threshold: a whole number from 0 to `NUMBER_LIT_AT_MAX`. */
export function isNumberLitAt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= NUMBER_LIT_AT_MAX
}

function isNumberName(v: unknown): v is string {
  return typeof v === 'string' && v.length <= NUMBER_NAME_MAX
}

/**
 * A stored name as the repair reads it: text within `max` as it is; longer
 * text **cut** to `max` (`cut`) — what was typed is kept as far as it fits,
 * never replaced by the default name (Name and icon… took up to 200
 * characters and wrote them into a Number's or a chart's `name`, whose
 * limit is `NUMBER_NAME_MAX`: cr34 D1) —; anything but text, `null`. A cut
 * never splits a surrogate pair.
 */
export function readStoredName(v: unknown, max: number = NUMBER_NAME_MAX): { name: string; cut: boolean } | null {
  if (typeof v !== 'string') return null
  if (v.length <= max) return { name: v, cut: false }
  const last = v.charCodeAt(max - 1)
  const splitsPair = last >= 0xd800 && last <= 0xdbff
  return { name: v.slice(0, splitsPair ? max - 1 : max), cut: true }
}

/** Whether `count` lights a Number up (`litWhen` against `litAt`, 0 when absent). */
export function numberIsLit(config: Pick<NumberConfig, 'litWhen' | 'litAt'>, count: number): boolean {
  const at = config.litAt ?? 0
  if (config.litWhen === 'above') return count > at
  if (config.litWhen === 'below') return count < at
  return false
}

/**
 * Where a stored Number config goes wrong (its scalar fields — the filter
 * is the caller's: `data/predicate-shape`): the bad key, or `null`.
 */
export function numberConfigProblem(raw: Obj): string | null {
  if (!isNumberName(raw.name)) return 'name'
  if (raw.color !== undefined && !isNumberColor(raw.color)) return 'color'
  if (raw.unlitColor !== undefined && !isNumberColor(raw.unlitColor)) return 'unlitColor'
  if (!includes(NUMBER_SHOWS, raw.show)) return 'show'
  if (!includes(NUMBER_LIT_WHEN, raw.litWhen)) return 'litWhen'
  if (raw.litWhen === 'never' ? raw.litAt !== undefined : !isNumberLitAt(raw.litAt)) return 'litAt'
  if (!includes(NUMBER_COMPARES, raw.compare)) return 'compare'
  if (raw.breakdown !== undefined && !isNumberBreakdown(raw.breakdown)) return 'breakdown'
  return numberShapeProblem(raw)
}

/** A group item's scalar fields (its filter is the caller's): an object with a name and an optional colour. */
function groupItemProblem(v: unknown): boolean {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return true
  const item = v as Obj
  if (!isNumberName(item.name)) return true
  if (item.color !== undefined && !isNumberColor(item.color)) return true
  return Object.keys(item).some((k) => k !== 'name' && k !== 'filter' && k !== 'color')
}

/**
 * Where a stored Number's shape fields go wrong (D26 P6): a field of another
 * shape (a stray), or its own field missing or unreadable — its predicates
 * (`of`, each item's `filter`) are the caller's.
 */
function numberShapeProblem(raw: Obj): string | null {
  const show = raw.show as NumberShow
  const own = NUMBER_SHAPE_FIELD[show]
  for (const key of NUMBER_SHAPE_FIELDS) if (key !== own && raw[key] !== undefined) return key
  switch (show) {
    case 'oldest':
      return isNumberOldestBy(raw.oldestBy) ? null : 'oldestBy'
    case 'goal':
      return pickNumberGoal(raw.goal).fixed ? 'goal' : null
    case 'group': {
      const items = raw.items
      if (!Array.isArray(items) || items.length === 0 || items.length > NUMBER_GROUP_MAX) return 'items'
      return items.some(groupItemProblem) ? 'items' : null
    }
    case 'list':
      return raw.list === undefined || isNumberListRef(raw.list) ? null : 'list'
    case 'share':
    case 'count':
      return null
  }
}

/** Reads a stored predicate (the data layer's `pickPredicate`): a missing or unreadable one is no filter, a fix. */
export type NumberPredicateRead = (raw: unknown) => PickedConfig<TodoPredicate>

/**
 * A Number's config read from untrusted input, `filter` already picked (the
 * caller's predicate read; `readPredicate` reads its shape's): a bad or
 * missing field gets its default (`fixed`) — the name `Number`, Auto, a
 * count, never lit (a threshold of 0 when `above` / `below` lacks one),
 * against yesterday —; a name past the limit is cut to it (`shortened`,
 * `readStoredName`); an unknown colour or breakdown is dropped (`fixed`). Its shape's field is read too
 * (`pickShapeField`); another shape's is dropped (`fixed`).
 */
export function pickNumberConfig(raw: Obj, filter: PickedConfig<TodoPredicate>, readPredicate: NumberPredicateRead): PickedConfig<NumberConfig> {
  let fixed = filter.fixed
  const pick = <V,>(v: unknown, ok: (v: unknown) => v is V, fallback: V): V => {
    if (ok(v)) return v
    fixed = true
    return fallback
  }
  const named = readStoredName(raw.name)
  if (!named) fixed = true
  const name = named ? named.name : 'Number'
  const show = pick(raw.show, (v): v is NumberShow => includes(NUMBER_SHOWS, v), 'count')
  const litWhen = pick(raw.litWhen, (v): v is NumberLitWhen => includes(NUMBER_LIT_WHEN, v), 'never')
  const compare = pick(raw.compare, (v): v is NumberCompare => includes(NUMBER_COMPARES, v), 'yesterday')
  const config: NumberConfig = { name, filter: filter.config, show, litWhen, compare }
  if (isNumberColor(raw.color)) config.color = raw.color
  else if (raw.color !== undefined) fixed = true
  if (isNumberColor(raw.unlitColor)) config.unlitColor = raw.unlitColor
  else if (raw.unlitColor !== undefined) fixed = true
  if (litWhen !== 'never') config.litAt = pick(raw.litAt, isNumberLitAt, 0)
  else if (raw.litAt !== undefined) fixed = true
  if (isNumberBreakdown(raw.breakdown)) config.breakdown = raw.breakdown
  else if (raw.breakdown !== undefined) fixed = true
  if (pickShapeField(raw, config, readPredicate)) fixed = true
  return named?.cut ? { config, fixed, shortened: true } : { config, fixed }
}

/**
 * Sets `config`'s shape field from `raw` (D26 P6): `share`'s `of` (absent =
 * every open task), `oldest`'s date (default the last follow-up), `goal`'s
 * goal (default at least 10 a week), `group`'s items (each a name, a filter
 * and a colour; the first `NUMBER_GROUP_MAX`; none = one item counting
 * every open task), `list`'s list (absent until picked). Whether anything
 * was reset or dropped — another shape's field among them.
 */
function pickShapeField(raw: Obj, config: NumberConfig, readPredicate: NumberPredicateRead): boolean {
  const own = NUMBER_SHAPE_FIELD[config.show]
  let fixed = NUMBER_SHAPE_FIELDS.some((key) => key !== own && raw[key] !== undefined)
  switch (config.show) {
    case 'share':
      if (raw.of !== undefined) {
        const of = readPredicate(raw.of)
        config.of = of.config
        if (of.fixed) fixed = true
      }
      return fixed
    case 'oldest':
      config.oldestBy = isNumberOldestBy(raw.oldestBy) ? raw.oldestBy : DEFAULT_NUMBER_OLDEST_BY
      return fixed || config.oldestBy !== raw.oldestBy
    case 'goal': {
      const goal = pickNumberGoal(raw.goal)
      config.goal = goal.goal
      return fixed || goal.fixed
    }
    case 'group': {
      const stored: unknown[] = Array.isArray(raw.items) ? raw.items : []
      if (stored.length === 0 || stored.length > NUMBER_GROUP_MAX) fixed = true
      const items: NumberGroupItem[] = []
      for (const v of stored.slice(0, NUMBER_GROUP_MAX)) {
        if (groupItemProblem(v)) fixed = true
        const item = (v !== null && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Obj
        const filter = readPredicate(item.filter)
        if (filter.fixed) fixed = true
        const picked: NumberGroupItem = { name: isNumberName(item.name) ? item.name : 'Number', filter: filter.config }
        if (isNumberColor(item.color)) picked.color = item.color
        items.push(picked)
      }
      if (items.length === 0) items.push({ name: DEFAULT_NUMBER_NAME, filter: readPredicate(undefined).config })
      config.items = items
      return fixed
    }
    case 'list':
      if (isNumberListRef(raw.list)) config.list = { listDefinitionId: raw.list.listDefinitionId }
      return fixed || (raw.list !== undefined && config.list === undefined)
    case 'count':
      return fixed
  }
}

/**
 * What a Number's large face breaks its tasks down by (D25 R): their people,
 * their tags, their status, their priority (the Priority sort's groups), or
 * nothing. Status and priority came later with no schema step: an older
 * build reads them as invalid and drops them (no breakdown).
 */
export const NUMBER_BREAKDOWNS = ['none', 'people', 'tags', 'status', 'priority'] as const
export type NumberBreakdown = (typeof NUMBER_BREAKDOWNS)[number]

/** A Number shows no breakdown until one is picked (a config without one reads as this). */
export const DEFAULT_NUMBER_BREAKDOWN: NumberBreakdown = 'none'

/** Each breakdown's menu choice. */
export const NUMBER_BREAKDOWN_LABELS: Record<NumberBreakdown, string> = {
  none: 'None',
  people: 'By person',
  tags: 'By tag',
  status: 'By status',
  priority: 'By priority',
}

export function isNumberBreakdown(v: unknown): v is NumberBreakdown {
  return includes(NUMBER_BREAKDOWNS, v)
}

// ── Section options ─────────────────────────────────────────────────────────

/** Created vs completed: 14 days (daily bars) or 4 / 12 weeks (weekly bars). */
export const TREND_RANGES = ['14d', '4w', '12w'] as const
export type TrendRange = (typeof TREND_RANGES)[number]

export const DEFAULT_TREND_RANGE: TrendRange = '14d'

// ── The glance widget kinds' configs ────────────────────────────────────────

/**
 * How Created vs completed shows its range: per-bar created and completed
 * (`bars`), the filter's open tasks at each day's end (`burndown`), or the
 * running totals of created and completed (`cumulative`).
 */
export const TREND_SHOWS = ['bars', 'burndown', 'cumulative'] as const
export type TrendShow = (typeof TREND_SHOWS)[number]

export const DEFAULT_TREND_SHOW: TrendShow = 'bars'

/** Created vs completed's name until it is given one. */
export const DEFAULT_TREND_NAME = 'Created vs completed'

/**
 * Created vs completed's settings (layout config). `name`, `filter` and
 * `show` came after v78; v79 wrote `name` and `show` on every stored tab and
 * a new tab writes them (`WIDGET_KIND_SPECS`). All three stay optional and
 * read with their defaults — a name renamed blank, a hand-made file: its
 * default name, every task, Bars (`trendName`, `trendFilter`, `trendShow`).
 * An absent `filter` reads as the empty one (`trendFilter`), so it is left
 * absent rather than written.
 */
export interface TrendTabConfig {
  range: TrendRange
  /** Its title (blank or absent: `DEFAULT_TREND_NAME`). */
  name?: string
  /** What it counts, among the tasks the top bar shows: a Graphical or expression filter (absent: every task). */
  filter?: TodoPredicate
  /** How it shows the range (absent: `bars`). */
  show?: TrendShow
}

/** Created vs completed's title: its name, else the default. */
export function trendName(config: Pick<TrendTabConfig, 'name'>): string {
  return config.name?.trim() || DEFAULT_TREND_NAME
}

/** How Created vs completed shows its range. */
export function trendShow(config: Pick<TrendTabConfig, 'show'>): TrendShow {
  return config.show ?? DEFAULT_TREND_SHOW
}

function isTrendShow(v: unknown): v is TrendShow {
  return includes(TREND_SHOWS, v)
}

/** A config read from untrusted input, and whether a bad or missing value was reset to its default. */
export interface PickedConfig<C> {
  config: C
  fixed: boolean
  /** Its name was past the limit and was cut to it (`readStoredName`): a change of its own, not counted in `fixed`. */
  shortened?: boolean
}

const isTrendRange = (v: unknown): v is TrendRange => includes(TREND_RANGES, v)

/** `v` when `ok`, else `fallback` (and `fixed`). */
function pickOne<V>(v: unknown, ok: (v: unknown) => v is V, fallback: V): { value: V; fixed: boolean } {
  return ok(v) ? { value: v, fixed: false } : { value: fallback, fixed: true }
}

/**
 * Where a stored Created vs completed config goes wrong (its scalar fields —
 * the filter is the caller's: `data/predicate-shape`): the bad key, or `null`.
 */
export function trendConfigProblem(raw: Obj): string | null {
  if (!isTrendRange(raw.range)) return 'range'
  if (raw.name !== undefined && !isNumberName(raw.name)) return 'name'
  if (raw.show !== undefined && !isTrendShow(raw.show)) return 'show'
  if (raw.filter !== undefined && (raw.filter === null || typeof raw.filter !== 'object' || Array.isArray(raw.filter))) return 'filter'
  return null
}

/**
 * A Created vs completed's config read from untrusted input: a known range,
 * else 14 days (`fixed`); its optional name, filter (read as a Number's,
 * `readPredicate`) and Show as kept when they read, else dropped (`fixed`) —
 * an absent one stays absent (the defaults, no fix); a name past the limit
 * is cut to it (`shortened`).
 */
export function pickTrendConfig(raw: Obj, readPredicate: NumberPredicateRead): PickedConfig<TrendTabConfig> {
  const range = pickOne(raw.range, isTrendRange, DEFAULT_TREND_RANGE)
  let fixed = range.fixed
  const config: TrendTabConfig = { range: range.value }
  const named = readStoredName(raw.name)
  if (named) config.name = named.name
  else if (raw.name !== undefined) fixed = true
  if (isTrendShow(raw.show)) config.show = raw.show
  else if (raw.show !== undefined) fixed = true
  if (raw.filter !== null && typeof raw.filter === 'object' && !Array.isArray(raw.filter)) {
    const filter = readPredicate(raw.filter)
    config.filter = filter.config
    if (filter.fixed) fixed = true
  } else if (raw.filter !== undefined) fixed = true
  return named?.cut ? { config, fixed, shortened: true } : { config, fixed }
}
