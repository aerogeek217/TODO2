/**
 * Dev seed — a realistic export in the **current** schema for manual testing.
 *
 * Run `npm run seed:dev` (see `generate-dev-seed.ts`), then load the file in
 * the dev server via Settings → Import / Export → Import JSON (it replaces
 * that browser's database).
 *
 * Dates are relative to the run day (overdue / today / this week / later /
 * none) so the seed stays meaningful whenever it is regenerated; everything
 * else comes from a fixed-seed PRNG, so two runs on the same day write the
 * same file.
 *
 * Covers: ~145 work-like tasks, each of five projects a `Project: <name>`
 * tag (plus a few loose tasks); 12 people and 4
 * `Org: <name>` people; 10 plain tags; the seeded Assigned / Follow-up
 * statuses plus Waiting and Parked; due dates incl. overdue + today, some
 * pushed out (deadline history); next follow-ups incl. overdue and today,
 * some followed up before; a handful of open tasks planned for a day (the
 * Planner's: days past — Delayed —, today and the next few days; some on
 * their own due day, some after their due date or follow-up); a Planner with an Unplanned filter of its own
 * (`/important or #quick-win`), a list sorted and grouped by Planned and a Number
 * filtered by it; recurring tasks (one
 * monthly on the month's last day); Urgent / Important flags; completed tasks old and recent
 * with `completed` events, one with no event, one reopened (with the 30-day
 * retention setting the old ones trigger the purge prompt); notes and
 * status updates (a few per task, one added with a follow-up); 8 weeks of
 * finished work for the week load (due dates kept, done late, moved and
 * cleared; follow-ups followed up or missed; planned days kept, kept by a
 * status update or moved; `planLogSince` 8 weeks back); four open tasks
 * whose dates kept slipping (three often delayed, one control followed up on
 * time in between); the global note; two layouts, each a
 * table (D26) — Default (tall cells over a collapsed row, a fit row of
 * Numbers, a fixed strip of glance widgets) and Planning (a fit row of
 * Numbers across the top, lists — a tab at each zoom —, next week's
 * calendar, a Neglect map by project, glance widgets — Tags, Created vs
 * completed, Status —, a fixed strip with the month and a
 * Breakdown by due date) — each owning its lists, with list prompts, an
 * "is not" filter, a descending sort, Priority filters (several values,
 * "is not") and manual orders; a check-in filter; one map (Maps) of 45
 * items — four parts on the canvas, nested boxes, a question with its
 * options and what speaks for and against each, a sequence, loose notes on
 * the canvas and in Unsorted, kinds, notes, two cross-links and an arrow,
 * two items that are seeded tasks, a table with options, numbers, a
 * formula, colors and heading sums, and a timeline, a chart and a board
 * that read it — with the eight starter kinds.
 *
 * Pure: no Node or DOM APIs, so the vitest suite can run it in memory. The
 * rows are typed by the app's models (type imports only — Node strips them),
 * so a model change shows up here at compile time; a schema step bumps
 * `__schemaVersion` with it (`dev-seed.test.ts` checks it is current).
 */

import type { TodoItem } from '../src/models/todo-item'
import type { Person } from '../src/models/person'
import type { Status } from '../src/models/status'
import type { Tag } from '../src/models/tag'
import type { Note } from '../src/models/note'
import type { TodoPerson } from '../src/models/todo-person'
import type { TodoTag } from '../src/models/todo-tag'
import type { TodoEvent } from '../src/models/todo-event'
import type { StatusUpdate } from '../src/models/status-update'
import type { Subtask } from '../src/models/subtask'
import type { ListOrder } from '../src/models/list-order'
import type { Interval } from '../src/models/interval'
import type { ListDefinition } from '../src/models/list-definition'
import type { DateAnchor, DateMatch, TodoPredicate } from '../src/models/filter-predicate'
import type { TodoGroupBy, TodoSortBy } from '../src/models/todo-sort-group'
import type { BreakdownConfig } from '../src/models/chart-widgets'
import { numberConfigOfMetric, type V77NumberMetric } from './number-metrics.ts'
import type { GridTrack, LayoutCell, LayoutTab, ListZoom, WorkspaceLayout } from '../src/models/workspace-layout'
import type { SettingKey } from '../src/data/setting-keys'
import type { MapDoc, MapGridColumn, MapLink, MapNode } from '../src/models/maps/map-doc'
import type { MapKind } from '../src/models/maps/map-kind'

/** The schema the seed is written in (`CURRENT_DB_VERSION`; the test keeps them equal). */
export const DEV_SEED_SCHEMA_VERSION = 94

// ── Deterministic randomness ────────────────────────────────────────────

/** mulberry32 — tiny seeded PRNG (public domain). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const PRNG_SEED = 0x7d02_5eed
/** A separate stream for task uids, so they don't shift the other choices. */
const UID_SEED = 0x0de7_5eed
/** A separate stream for the earlier status updates, likewise. */
const UPDATE_SEED = 0x57a7_5eed
/** A separate stream for the week load's history, likewise. */
const HISTORY_SEED = 0x3eec_5eed

/** The week load's past weeks: the work done day by day, each title made a week's own by its day. */
const HISTORY_DUE_TITLES = [
  'Send the weekly status update',
  'Review the sprint board',
  'Approve the timesheets',
  'Update the risk register',
  'Reply to the vendor questions',
  'Prepare the steering deck',
  'File the expense report',
] as const
const HISTORY_FOLLOWUP_TITLES = ['Chase the contract signature', 'Check in on the data export', 'Nudge finance about the PO'] as const
const HISTORY_PLAN_TITLES = ['Draft the retro notes', 'Tidy the team wiki', 'Write up the incident review'] as const
/** The open tasks whose dates kept slipping, and a control that was followed up on time in between (`dev-seed.test` pins which are often delayed). */
export const OFTEN_DELAYED_TITLES = {
  dueMoved: 'Renew the vendor insurance certificate',
  followupMissed: 'Get sign-off on the Q1 hiring plan',
  planMoved: 'Sort the conference receipts',
  control: 'Confirm the offsite venue',
} as const
/** Weeks of history before this one (the week load's usual week reads 8). */
const HISTORY_WEEKS = 8

interface Rng {
  next: () => number
  int: (min: number, max: number) => number
  chance: (p: number) => boolean
  pick: <T>(items: readonly T[]) => T
  pickN: <T>(items: readonly T[], n: number) => T[]
}

function makeRng(seed: number): Rng {
  const next = mulberry32(seed)
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1))
  const pick = <T>(items: readonly T[]): T => {
    const item = items[Math.floor(next() * items.length)]
    if (item === undefined) throw new Error('pick from an empty list')
    return item
  }
  const pickN = <T>(items: readonly T[], n: number): T[] => {
    const pool = [...items]
    const out: T[] = []
    while (out.length < n && pool.length > 0) out.push(pool.splice(Math.floor(next() * pool.length), 1)[0] as T)
    return out
  }
  return { next, int, chance: (p) => next() < p, pick, pickN }
}

/** A version-4-shaped UUID from the seeded stream (the app mints `crypto.randomUUID()`). */
function seededUid(rng: Rng): string {
  const b = Array.from({ length: 16 }, () => rng.int(0, 255))
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80
  const hex = b.map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

// ── Row types: the models as JSON (dates are ISO strings) ───────────────

type Json<T> = T extends Date
  ? string
  : T extends readonly (infer U)[]
    ? Json<U>[]
    : T extends object
      ? { [K in keyof T]: Json<T[K]> }
      : T

type TodoRow = Json<TodoItem>
type StatusUpdateRow = Json<StatusUpdate>
type SubtaskRow = Json<Subtask>
type LayoutRow = Json<WorkspaceLayout>
type TabRow = Json<LayoutTab>
type CellRow = Json<LayoutCell>
type TrackRow = Json<GridTrack>
type MapRow = Json<MapDoc>
interface SettingRow {
  key: SettingKey | `color.${'dark' | 'light'}.${string}`
  value: string
}

// ── Entities ────────────────────────────────────────────────────────────

/** Name, initials, avatar color. */
const PEOPLE = {
  priya: ['Priya Shah', 'PS', '#4f8cff'],
  marcus: ['Marcus Chen', 'MC'],
  elena: ['Elena Rossi', 'ER'],
  david: ['David Okafor', 'DO'],
  sarah: ['Sarah Kim', 'SK', '#34c759'],
  tom: ['Tom Becker', 'TB', '#d4a017'],
  aisha: ['Aisha Rahman', 'AR'],
  jonas: ['Jonas Weber', 'JW'],
  laura: ['Laura Martinez', 'LM', '#d4a017'],
  kenji: ['Kenji Watanabe', 'KW', '#2bb3a3'],
  nina: ['Nina Petrova', 'NP', '#2bb3a3'],
  sam: ['Sam Taylor', 'ST'],
} as const satisfies Record<string, readonly [string, string, string?]>
type PersonKey = keyof typeof PEOPLE

/** Organisations, kept as `Org: <name>` people (a naming convention only). */
const ORGS = {
  northwind: { name: 'Northwind Logistics', initials: 'NL', color: '#e05050' },
  bluefield: { name: 'Bluefield Analytics', initials: 'BA', color: '#2bb3a3' },
  finance: { name: 'Finance Team', initials: 'FIN', color: '#d4a017' },
  halcyon: { name: 'Halcyon Legal', initials: 'HL' },
} as const satisfies Record<string, { name: string; initials: string; color?: string }>
type OrgKey = keyof typeof ORGS

const TAGS = {
  urgent: '#ff3b30',
  Q4: '#34c759',
  budget: '#f5a623',
  customer: '#4f8cff',
  hiring: '#a070e0',
  '1:1': '#5ac8fa',
  docs: '#8e8e93',
  security: '#ff9500',
  travel: '#30b0c7',
  'quick-win': '#64d2ff',
} as const
type TagKey = keyof typeof TAGS

/** Seeded Assigned / Follow-up + two custom statuses. */
const STATUSES = {
  assigned: { name: 'Assigned', color: '#537FE7', icon: 'person' },
  followup: { name: 'Follow-up', color: '#f5a623', icon: 'message-bubble' },
  waiting: { name: 'Waiting', color: '#a070e0', icon: 'clock' },
  parked: { name: 'Parked', color: '#8a8a8a', icon: 'snooze' },
} as const satisfies Record<string, Omit<Status, 'id' | 'sortOrder'>>
type StatusKey = keyof typeof STATUSES

/** How the seed names a task's repeat; each is written as its interval (schema v84). */
type RecurWord = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly'

const RECUR_EVERY: Record<RecurWord, Interval> = {
  daily: { count: 1, unit: 'd' },
  weekly: { count: 1, unit: 'w' },
  biweekly: { count: 2, unit: 'w' },
  monthly: { count: 1, unit: 'm' },
  quarterly: { count: 3, unit: 'm' },
  yearly: { count: 1, unit: 'y' },
}

const RECUR_DAYS: Record<RecurWord, number> = {
  daily: 1, weekly: 7, biweekly: 14, monthly: 30, quarterly: 91, yearly: 365,
}

/** Earlier due dates a recurring task rolled over from (its deadline history). */
function rollovers(type: RecurWord): number {
  const days = RECUR_DAYS[type]
  return days <= 30 ? 2 : days <= 91 ? 1 : 0
}

// ── Tasks ───────────────────────────────────────────────────────────────

/**
 * Explicit task scenario. Day offsets are relative to the run day (negative =
 * past). A task with options uses exactly these; a bare title gets random
 * attributes from its project's affinities.
 */
interface TaskOpts {
  /** Due day. */
  due?: number
  /** Number of earlier due dates (the deadline was pushed out). */
  dueMoves?: number
  /** Due on the last day of this month (monthly `originalDayOfMonth`). */
  dueMonthEnd?: boolean
  /** Next follow-up day. */
  followup?: number
  /** Last followed up on this day (≤ 0). */
  followedUp?: number
  /** The planned day: the day the (open) task is planned for (schema v85). */
  doDay?: number
  recur?: RecurWord
  status?: StatusKey
  people?: PersonKey[]
  orgs?: OrgKey[]
  tags?: TagKey[]
  urgent?: boolean
  important?: boolean
  notes?: string
  /** The newest status update's text (a few earlier ones are made up). */
  update?: string
  /** The task's checklist, in order; a `[x] ` prefix marks a line done. */
  subtasks?: string[]
  /** Completed on this day (≤ 0), with a `completed` event. */
  done?: number
  /** Completed on this day with no event (a completion from before the history log). */
  legacyDone?: number
  /** Completed on day [0], reopened on day [1]; open now. */
  reopened?: [number, number]
  /** Created this many days ago (default: derived). */
  age?: number
}

type TaskDef = string | [string, TaskOpts]

interface ProjectDef {
  name: string
  color: string
  people: PersonKey[]
  orgs: OrgKey[]
  tags: TagKey[]
  tasks: TaskDef[]
}

const NOTES_POOL = [
  'Context in the thread from last Tuesday.',
  '- [ ] confirm owner\n- [ ] agree on date\n- [ ] send summary',
  'Blocked until the vendor answers. **Do not** chase before Thursday.',
  'Link: see the shared drive folder *Planning / Q4*.',
  'Keep it short — one page max.',
  'Questions:\n1. Who signs off?\n2. Is there budget left this quarter?',
]

const NEWEST_UPDATES_POOL = ['first draft done', 'waiting on numbers', 'half way', 'outline agreed', '2 of 5 done']

/** Earlier status updates, before the newest (`update`). */
const EARLIER_UPDATES_POOL = [
  'Kicked off; owner agreed',
  'Asked for the inputs on Slack',
  'Pinged again — no answer yet',
  'Met to go through the open questions',
  'Scope trimmed to the must-haves',
  '10% — just started',
]

const PROJECTS: ProjectDef[] = [
  {
    name: 'Platform Migration',
    color: '#4f8cff',
    people: ['marcus', 'sarah', 'kenji', 'nina', 'jonas'],
    orgs: ['bluefield'],
    tags: ['security', 'docs', 'urgent', 'quick-win'],
    tasks: [
      ['Draft cutover runbook for the billing service', {
        due: 6, followup: 2, people: ['marcus'], tags: ['docs'], status: 'followup', important: true,
        update: 'steps 1–6 drafted',
        subtasks: ['[x] Freeze writes', '[x] Snapshot the database', 'Flip DNS', 'Smoke test'],
        notes: '## Steps\n- Freeze writes\n- Snapshot the database\n- Flip DNS\n- Smoke test\n\nOwner: **Marcus**',
      }],
      ["Review Marcus's PR for the auth token refresh", { due: 0, people: ['marcus'], tags: ['security', 'urgent'], urgent: true }],
      'Schedule load test with Bluefield',
      ['Follow up with Kenji on data export format', { followup: -2, followedUp: -9, doDay: 2, people: ['kenji'], orgs: ['bluefield'], status: 'waiting' }],
      'Decommission legacy reporting cron jobs',
      'Update architecture diagram after the queue change',
      'Email Nina the staging access checklist',
      'Confirm rollback window with ops',
      'Write post-migration monitoring dashboards',
      ['Review incident postmortem from the last dry run', { done: -2, people: ['sarah'], tags: ['docs'] }],
      'Get sign-off on the data retention policy',
      'Migrate feature flags to the new service',
      ['Book a room for the cutover war room', { done: -1, tags: ['quick-win'] }],
      'Pair with Sarah on the schema diff',
      'Triage open migration bugs',
      'Prepare go/no-go checklist',
      ['Send weekly migration status update', { recur: 'weekly', due: 4, tags: ['docs'] }],
      'Check TLS certificate expiry on the old cluster',
      ['Archive the old wiki pages', { done: -90, tags: ['docs'] }],
      ['Ask Bluefield for the revised SOW', { followup: 3, followedUp: -1, orgs: ['bluefield'], status: 'followup', update: 'Revised SOW promised for Friday' }],
      'Verify backups restore cleanly in staging',
      'Document the new deploy pipeline',
      'Clean up unused IAM roles',
      'Review cost estimate for the new cluster',
      'Demo the migration dashboard at all-hands',
      'Retire the v1 API endpoints',
      ['Reply to security review questions', { due: -1, doDay: 0, people: ['nina'], tags: ['security', 'urgent'], status: 'followup', urgent: true, important: true }],
      ['Plan the second dry run', { due: 9, dueMoves: 2, people: ['marcus', 'sarah'], important: true }],
    ],
  },
  {
    name: 'Q4 Planning & Budget',
    color: '#34c759',
    people: ['priya', 'laura', 'tom'],
    orgs: ['finance'],
    tags: ['budget', 'Q4', 'urgent'],
    tasks: [
      ['Submit Q4 budget draft to Finance', {
        due: 0, doDay: 0, orgs: ['finance'], tags: ['budget', 'Q4', 'urgent'], status: 'followup', important: true, update: 'waiting on numbers',
        subtasks: ['[x] Send the template to all leads', '[x] Headcount from Aisha', 'Get travel actuals from Marco', 'Compare with Q3 actuals', 'Review with Ben'],
      }],
      ['Reconcile September vendor invoices', { due: -6, doDay: 1, dueMoves: 1, people: ['laura'], tags: ['budget'], status: 'followup' }],
      'Review headcount plan with Priya',
      ['Prepare board deck: engineering section', { recur: 'quarterly', due: 25, people: ['priya'], tags: ['Q4'], important: true }],
      ['Collect team OKR drafts', { done: -5, tags: ['Q4'] }],
      ['Follow up on the unpaid Northwind invoice', {
        due: -10, followup: -1, followedUp: -6, orgs: ['northwind', 'finance'], tags: ['urgent', 'budget'], status: 'waiting', urgent: true,
        notes: 'Invoice #4471, net 30. Their AP contact changed in August.',
      }],
      'Update the forecast spreadsheet with October actuals',
      ['Submit monthly expense report', { recur: 'monthly', dueMonthEnd: true, tags: ['budget'] }],
      'Negotiate the analytics license renewal',
      'Approve training budget requests',
      'Review the software spend audit',
      'Send Q4 priorities email to the team',
      ['Draft 2027 planning assumptions', { followup: 35, people: ['priya'], tags: ['Q4'], important: true }],
      'Meet Laura about cost-center changes',
      'Check capex vs opex split for hardware',
      'Finalize the conference sponsorship decision',
      'Ask Tom for the updated cloud spend report',
      'Prepare the quarterly business review',
      ['Close out the Q3 accruals', { done: -40, people: ['laura'], orgs: ['finance'], tags: ['budget'] }],
      ['Read the finance policy update', { done: -55 }],
      'Respond to the procurement questionnaire',
      ['Renew the design tool seats', { recur: 'yearly', due: 40, tags: ['budget'] }],
      'Sanity-check the offsite budget',
      'Share the Q4 roadmap one-pager',
      'Review contractor rates for next year',
      'Draft the hiring budget justification',
      'Confirm the year-end freeze dates',
    ],
  },
  {
    name: 'Northwind Rollout',
    color: '#e05050',
    people: ['elena', 'david', 'aisha', 'sam'],
    orgs: ['northwind', 'halcyon'],
    tags: ['customer', 'urgent', 'docs', 'travel'],
    tasks: [
      ['Kickoff call with Northwind stakeholders', { done: -75, people: ['elena', 'david'], orgs: ['northwind'], tags: ['customer'] }],
      'Send Elena the integration timeline',
      "Review Northwind's SSO requirements",
      'Prepare the rollout training deck',
      ['Follow up with David on the pilot feedback', { followup: 8, followedUp: -2, people: ['david'], status: 'followup', tags: ['customer'] }],
      ['Fix the CSV import edge case they reported', { reopened: [-8, -6], due: 3, doDay: 3, people: ['aisha'], orgs: ['northwind'], tags: ['customer'], urgent: true }],
      'Schedule the go-live readiness review',
      'Draft the customer success plan',
      'Confirm data residency requirements',
      ['Send the weekly Northwind status report', { recur: 'weekly', due: 3, orgs: ['northwind'], tags: ['customer'] }],
      'Collect sign-offs on the pilot results',
      'Update the shared project tracker',
      ["Answer Northwind's security questionnaire", { due: -3, orgs: ['northwind'], tags: ['security', 'customer'], status: 'assigned', people: ['sam'], urgent: true }],
      'Plan the phase 2 regional rollout',
      ['Book onsite visit to the Rotterdam warehouse', { followup: 12, tags: ['travel'], people: ['elena'] }],
      'Review the support escalation path',
      ['Get legal review of the Northwind DPA', { due: 14, orgs: ['halcyon'], status: 'waiting', tags: ['customer'] }],
      'Draft release notes for the pilot build',
      'Check in with Elena about user adoption',
      'Escalate the API rate-limit issue',
      'Prepare the executive sponsor update',
      'Map Northwind roles to our permission model',
      'Write the admin quick-start guide',
      'Close the pilot feedback survey',
      ['Send thank-you note to the pilot team', { done: -3, orgs: ['northwind'], tags: ['customer'] }],
      'Review contract renewal terms',
      'Hand off support runbook to customer success',
    ],
  },
  {
    name: 'Team & People',
    color: '#a070e0',
    people: ['aisha', 'jonas', 'marcus', 'sarah', 'priya'],
    orgs: [],
    tags: ['hiring', '1:1', 'docs'],
    tasks: [
      ['1:1 with Marcus', { recur: 'weekly', due: 2, doDay: 2, people: ['marcus'], tags: ['1:1'], notes: '- migration workload\n- conference talk?\n- feedback on the runbook' }],
      ['1:1 with Sarah', { recur: 'biweekly', due: 9, people: ['sarah'], tags: ['1:1'] }],
      ["Write Aisha's performance review", { due: -4, doDay: 1, people: ['aisha'], status: 'followup', update: 'half way', important: true }],
      'Prepare interview loop for the senior backend role',
      "Review Jonas's promotion packet",
      'Schedule team retro',
      ['Plan the team offsite agenda', { followup: 9, doDay: 4, tags: ['travel'] }],
      "Give feedback on Tom's design doc",
      'Onboarding checklist for the new hire',
      ['Phone screen: platform engineer candidate', { followup: 0, doDay: -2, tags: ['hiring'] }],
      'Debrief with interviewers on the backend candidates',
      'Update the team on-call rotation',
      'Recognize the migration crew at all-hands',
      'Draft career ladder updates',
      'Send offer letter details to recruiting',
      'Book team dinner for the release',
      'Mentor session with Aisha',
      'Collect peer feedback for review cycle',
      'Reply to the internal transfer request',
      ['Order a welcome kit for the new hire', { done: 0, tags: ['hiring', 'quick-win'] }],
      'Set up shadowing for the support rotation',
      'Review the hiring scorecard template',
      'Talk to Jonas about his conference talk proposal',
      ['Plan learning-day topics', { status: 'parked' }],
      'Ask Priya about the reorg timeline',
      'Respond to engagement survey results',
      'Write job description for data engineer',
    ],
  },
  {
    name: 'Admin & Ops',
    color: '#f5a623',
    people: ['sam', 'tom', 'laura'],
    orgs: ['finance', 'halcyon'],
    tags: ['quick-win', 'travel', 'security', 'budget'],
    tasks: [
      ['Weekly metrics email', { recur: 'weekly', due: 1, tags: ['docs'] }],
      ['Renew the domain registration', { recur: 'yearly', due: 60 }],
      ['Submit timesheet', { recur: 'weekly', due: -2, tags: ['quick-win'] }],
      ['Clean up the shared drive', { followup: -12, status: 'parked' }],
      'Update the vendor contact list',
      ['Review access for departing contractors', { due: 5, tags: ['security'], people: ['sam'] }],
      'Audit shared service accounts',
      ['Book flights for the November offsite', { followup: 2, doDay: 2, tags: ['travel'] }],
      'Renew the parking permit',
      'File the security training certificate',
      'Order replacement laptop for Sam',
      'Update the team calendar with holidays',
      "Archive last quarter's chat channels",
      ['Fix the broken link in the onboarding doc', { legacyDone: -50, tags: ['quick-win'] }],
      'Expense the conference tickets',
      ['Daily standup notes', { recur: 'daily', due: 0 }],
      'Check the printer contract renewal',
      'Respond to the IT asset inventory request',
      'Unsubscribe from noisy alert emails',
      "Back up the team's dashboards",
      ['Organize the team wiki sidebar', { followup: -15 }],
      'Review the office move plan',
      ['Request a new monitor', { followup: 0, doDay: -1, tags: ['quick-win'] }],
      'Update the email signature with the new title',
      'Confirm the hotel booking for Berlin',
      'Submit the vendor onboarding form',
      'Cancel the unused SaaS trial',
    ],
  },
]

/** Tasks in no project. */
const LOOSE_TASKS: TaskDef[] = [
  'Call back the recruiter',
  ['Read the distributed systems book, chapter 8', { status: 'parked' }],
  ['Look into a new note-taking workflow', { followup: 1 }],
  ['Pick up dry cleaning', {}],
  ['Renew passport', { done: -120, due: -125 }],
  ['Think about a 2027 conference talk', { important: true }],
  ['Draft blog post on the migration lessons', { notes: 'Angle: what we would do differently.\n\n- dry runs\n- comms\n- rollback drills' }],
]

/** Titles flagged important, in the Important list's manual order (its first ones). */
const IMPORTANT_TITLES = [
  'Submit Q4 budget draft to Finance',
  "Review Marcus's PR for the auth token refresh",
  'Follow up on the unpaid Northwind invoice',
  'Reply to security review questions',
  'Daily standup notes',
  'Plan the second dry run',
]

/** Titles in the Someday list's manual order (open tasks with no due date). */
const SOMEDAY_ORDER = [
  'Draft blog post on the migration lessons',
  'Think about a 2027 conference talk',
  'Plan learning-day topics',
  'Pick up dry cleaning',
]

// ── Generation ──────────────────────────────────────────────────────────

export interface DevSeed {
  __schemaVersion: typeof DEV_SEED_SCHEMA_VERSION
  todos: TodoRow[]
  people: Person[]
  settings: SettingRow[]
  todoPeople: TodoPerson[]
  statuses: Status[]
  listDefinitions: ListDefinition[]
  notes: Json<Note>[]
  tags: Tag[]
  todoTags: TodoTag[]
  todoEvents: TodoEvent[]
  statusUpdates: StatusUpdateRow[]
  subtasks: SubtaskRow[]
  layouts: LayoutRow[]
  listOrders: ListOrder[]
  maps: MapRow[]
  mapKinds: MapKind[]
  exportedAt: string
}

const personKeys = Object.keys(PEOPLE) as PersonKey[]
const orgKeys = Object.keys(ORGS) as OrgKey[]
const tagKeys = Object.keys(TAGS) as TagKey[]

/** Ids of the seed's named entities (stable across runs). */
export const DEV_SEED_IDS = {
  people: Object.fromEntries(personKeys.map((k, i) => [k, i + 1])) as Record<PersonKey, number>,
  /** The `Org: <name>` people, after the 12 people. */
  orgs: Object.fromEntries(orgKeys.map((k, i) => [k, personKeys.length + i + 1])) as Record<OrgKey, number>,
  tags: Object.fromEntries(tagKeys.map((k, i) => [k, i + 1])) as Record<TagKey, number>,
  /** The `Project: <name>` tags, after the plain tags, in project order. */
  projectTags: PROJECTS.map((_, i) => tagKeys.length + i + 1),
  statuses: Object.fromEntries(Object.keys(STATUSES).map((k, i) => [k, i + 1])) as Record<StatusKey, number>,
  lists: {
    thisWeek: 1, nextWeek: 2, restOfMonth: 3, later: 4, someday: 5,
    dueSoon: 6, followupsThisWeek: 7, northwind: 8, tasksFor: 9, byPerson: 10,
    important: 11, hot: 12, recentlyAdded: 13,
    doneThisWeek: 15, notFollowedUp: 16, followupsToChase: 17, planned: 18,
  },
  layouts: { default: 1, planning: 2 },
  maps: { springFair: 1 },
}

const IDS = DEV_SEED_IDS

interface Spec {
  title: string
  /** Index into `PROJECTS`, or none. */
  project?: number
  opts: TaskOpts
  /** Creation timestamp (ms). */
  created: number
}

/**
 * Builds the export for `today` (only its local calendar day is used).
 */
export function generateDevSeed(today: Date = new Date()): DevSeed {
  const rng = makeRng(PRNG_SEED)
  const uidRng = makeRng(UID_SEED)
  const updateRng = makeRng(UPDATE_SEED)
  const y = today.getFullYear()
  const m = today.getMonth()
  const d = today.getDate()
  /** Local midnight `n` days from today. */
  const day = (n: number) => new Date(y, m, d + n)
  /** Local time on day `n`. */
  const at = (n: number, hh: number, mm = 0) => new Date(y, m, d + n, hh, mm)
  const iso = (dt: Date | number) => new Date(dt).toISOString()
  /** Export moment; "today" activity is kept before it. */
  const exportedAt = at(0, 8, 30)
  const nowMs = exportedAt.getTime()

  // ── Task specs (random attributes for bare titles) ──
  const specs: Spec[] = []
  const randomOpts = (p: ProjectDef | null): TaskOpts => {
    const o: TaskOpts = {}
    const people = p?.people ?? (['priya'] as PersonKey[])
    if (rng.chance(0.2)) {
      o.done = rng.chance(0.5) ? -rng.int(1, 25) : -rng.int(31, 110)
      if (rng.chance(0.4)) o.due = o.done - rng.int(0, 4)
    } else {
      const r = rng.next()
      if (r < 0.14) o.due = -rng.int(1, 14)
      else if (r < 0.2) o.due = 0
      else if (r < 0.45) o.due = rng.int(1, 14)
      else if (r < 0.57) o.due = rng.int(15, 75)
      if (o.due !== undefined && rng.chance(0.15)) o.dueMoves = rng.int(1, 2)
      if (rng.chance(0.55)) {
        o.followup = rng.int(-10, 21)
        if (rng.chance(0.3)) o.followedUp = -rng.int(1, 12)
      }
      const s = rng.next()
      if (s < 0.18) o.status = 'followup'
      else if (s < 0.32) o.status = 'waiting'
      else if (s < 0.44) o.status = 'assigned'
      else if (s < 0.5) o.status = 'parked'
      if (rng.chance(0.1)) o.urgent = true
      if (rng.chance(0.15)) o.important = true
    }
    const pr = rng.next()
    if (pr < 0.55) o.people = [rng.pick(people)]
    else if (pr < 0.7) o.people = rng.pickN(people, 2)
    if (o.status === 'assigned' && !o.people) o.people = [rng.pick(people)]
    if (p && p.orgs.length > 0 && rng.chance(0.22)) o.orgs = [rng.pick(p.orgs)]
    const tags = p?.tags ?? (['quick-win'] as TagKey[])
    const tr = rng.next()
    if (tr < 0.4) o.tags = rng.pickN(tags, 1)
    else if (tr < 0.55) o.tags = rng.pickN(tags, 2)
    else if (tr < 0.6) o.tags = rng.pickN(tags, 3)
    if (rng.chance(0.15)) o.notes = rng.pick(NOTES_POOL)
    if (o.done === undefined && rng.chance(0.07)) o.update = rng.pick(NEWEST_UPDATES_POOL)
    return o
  }

  /** Days ago the task must at least be, so every event fits after creation. */
  const minAge = (o: TaskOpts): number => {
    const past = [0]
    if (o.done !== undefined) past.push(-o.done + 2)
    if (o.legacyDone !== undefined) past.push(-o.legacyDone + 2)
    if (o.reopened) past.push(-o.reopened[0] + 2)
    if (o.due !== undefined && o.due < 0) past.push(-o.due + 3)
    if (o.followup !== undefined && o.followup < 0) past.push(-o.followup + 2)
    if (o.followedUp !== undefined) past.push(-o.followedUp + 2)
    if (o.dueMoves) past.push(o.dueMoves * 4 + 2)
    if (o.recur) past.push(RECUR_DAYS[o.recur] * rollovers(o.recur) + 3)
    return Math.max(...past)
  }

  const addSpecs = (defs: TaskDef[], project: number | undefined) => {
    const def = project !== undefined ? PROJECTS[project] ?? null : null
    for (const taskDef of defs) {
      const [title, explicit] = typeof taskDef === 'string' ? [taskDef, null] : taskDef
      const opts = explicit ?? randomOpts(def)
      const lo = minAge(opts)
      const age = opts.age ?? lo + (rng.chance(0.1) ? 0 : rng.int(0, 45))
      // Same-day creations land before the export moment.
      const created = age === 0
        ? at(0, 7, rng.int(0, 59)).getTime()
        : at(-age, rng.int(8, 17), rng.int(0, 59)).getTime()
      specs.push({ title, project, opts, created })
    }
  }
  PROJECTS.forEach((p, i) => addSpecs(p.tasks, i))
  addSpecs(LOOSE_TASKS, undefined)

  // Autoincrement ids follow creation time.
  specs.sort((a, b) => a.created - b.created)

  const todos: TodoRow[] = []
  const todoPeople: Omit<TodoPerson, 'id'>[] = []
  const todoTags: Omit<TodoTag, 'id'>[] = []
  const events: Omit<TodoEvent, 'id'>[] = []
  const statusUpdates: Omit<StatusUpdateRow, 'id'>[] = []
  const subtasks: Omit<SubtaskRow, 'id'>[] = []

  specs.forEach((spec, index) => {
    const id = index + 1
    const o = spec.opts
    const created = spec.created
    const completedMs = o.done !== undefined ? at(o.done, 16, rng.int(0, 59)).getTime()
      : o.legacyDone !== undefined ? at(o.legacyDone, 15, rng.int(0, 59)).getTime()
        : null
    // Same-day completions stay before the export moment.
    const endMs = completedMs !== null ? Math.min(completedMs, nowMs - 60_000) : nowMs
    // Whole minutes, like a person's edits.
    const between = (frac: number) => created + Math.floor(((endMs - created) * frac) / 60_000) * 60_000
    const ev = (type: TodoEvent['type'], ts: number, fromValue: string | number | null = null, toValue: string | number | null = null) => {
      events.push({ todoId: id, type, fromValue, toValue, timestamp: iso(ts) })
    }
    ev('created', created)

    // Due date (with earlier values when it was pushed out / rolled over).
    let due: Date | null = null
    if (o.dueMonthEnd) due = new Date(y, m + 1, 0)
    else if (o.due !== undefined) due = day(o.due)
    if (due) {
      const step = o.recur ? RECUR_DAYS[o.recur] : 0
      const moves = o.recur ? rollovers(o.recur) : (o.dueMoves ?? 0)
      // Earlier values: recurrence rollovers, or a deadline pushed out a few days at a time.
      const shifts = [0]
      for (let k = 0; k < moves; k++) shifts.unshift((shifts[0] ?? 0) - (step || rng.int(3, 7)))
      let prev: string | null = null
      shifts.forEach((shift, k) => {
        const value = iso(new Date(due.getFullYear(), due.getMonth(), due.getDate() + shift))
        ev('deadline', between((k + 0.5) / (moves + 2)), prev, value)
        prev = value
      })
    }

    // Followed up: an exact moment that day, after creation and before now.
    const lastFollowupMs = o.followedUp !== undefined
      ? Math.min(nowMs - 60_000, Math.max(created + 60_000, at(o.followedUp, rng.int(9, 17), rng.int(0, 59)).getTime()))
      : null

    if (o.status) {
      if (o.status === 'waiting' && rng.chance(0.5)) {
        ev('status', between(0.2), null, IDS.statuses.followup)
        ev('status', between(0.6), IDS.statuses.followup, IDS.statuses.waiting)
      } else {
        ev('status', between(0.3), null, IDS.statuses[o.status])
      }
    }
    if (o.reopened) {
      ev('completed', at(o.reopened[0], 17, 10).getTime())
      ev('reopened', at(o.reopened[1], 9, 40).getTime())
    }
    if (o.done !== undefined && completedMs !== null) ev('completed', endMs)

    const mine = events.filter((e) => e.todoId === id).map((e) => Date.parse(e.timestamp))
    const modified = Math.max(created, ...mine, completedMs !== null ? endMs : created, lastFollowupMs ?? created)

    const todo: TodoRow = {
      id,
      uid: seededUid(uidRng),
      title: spec.title,
      isCompleted: completedMs !== null,
      createdAt: iso(created),
      modifiedAt: iso(modified),
      sortOrder: index,
    }
    if (o.notes) todo.notes = o.notes
    if (completedMs !== null) todo.completedAt = iso(endMs)
    if (due) todo.dueDate = iso(due)
    if (lastFollowupMs !== null) todo.lastFollowupAt = iso(lastFollowupMs)
    if (o.followup !== undefined && completedMs === null) todo.nextFollowupAt = iso(day(o.followup))
    if (o.doDay !== undefined && completedMs === null) todo.doDate = iso(day(o.doDay))
    if (o.recur) {
      todo.recurrenceRule = o.recur === 'monthly' && due && due.getDate() >= 29
        ? { every: { ...RECUR_EVERY.monthly }, originalDayOfMonth: due.getDate() }
        : { every: { ...RECUR_EVERY[o.recur] } }
    }
    if (o.urgent) todo.urgent = true
    if (o.important || IMPORTANT_TITLES.includes(spec.title)) todo.important = true
    if (o.status) todo.statusId = IDS.statuses[o.status]
    // The history log H3 (D26): the flags and the follow-ups as set when the
    // task was made, and the follow-up when it was marked.
    const flags = [todo.urgent && 'urgent', todo.important && 'important'].filter(Boolean)
    if (flags.length > 0) ev('marker', created, null, flags.join(','))
    if (todo.nextFollowupAt) ev('followup', created, null, todo.nextFollowupAt)
    if (todo.lastFollowupAt) ev('followedUp', lastFollowupMs ?? created, null, todo.lastFollowupAt)
    // Field order of the model (cosmetic — keeps diffs against real exports readable).
    todos.push(reorder(todo, ['id', 'uid', 'title', 'notes', 'isCompleted', 'completedAt', 'dueDate',
      'lastFollowupAt', 'nextFollowupAt', 'doDate', 'recurrenceRule', 'urgent', 'important', 'createdAt', 'modifiedAt',
      'statusId', 'sortOrder']))

    const personIds = new Set([...(o.people ?? []).map((p) => IDS.people[p]), ...(o.orgs ?? []).map((g) => IDS.orgs[g])])
    for (const personId of personIds) todoPeople.push({ todoId: id, personId })
    const tagIds = new Set((o.tags ?? []).map((t) => IDS.tags[t]))
    const projectTag = spec.project !== undefined ? IDS.projectTags[spec.project] : undefined
    if (projectTag !== undefined) tagIds.add(projectTag)
    for (const tagId of tagIds) todoTags.push({ todoId: id, tagId })
    // A create logs its people and tags as added with it.
    for (const personId of personIds) ev('person', created, null, personId)
    for (const tagId of tagIds) ev('tag', created, null, tagId)

    // The checklist, written a minute apart soon after the task.
    o.subtasks?.forEach((line, k) => {
      const done = line.startsWith('[x] ')
      subtasks.push({
        todoId: id,
        title: done ? line.slice(4) : line,
        isCompleted: done,
        sortOrder: k,
        createdAt: iso(Math.min(created + (k + 1) * 60_000, endMs)),
      })
    })

    // Status updates: a few made-up earlier ones, then `update` the newest
    // — added with the last follow-up when the task was followed up.
    if (o.update) {
      const texts = [...updateRng.pickN(EARLIER_UPDATES_POOL, updateRng.int(1, 3)), o.update]
      const newestMs = lastFollowupMs ?? between(texts.length / (texts.length + 1))
      texts.forEach((text, k) => {
        const newest = k === texts.length - 1
        // The earlier ones spread from creation to the newest, in whole minutes.
        const ms = newest ? newestMs : created + Math.floor(((newestMs - created) * (k + 1)) / texts.length / 60_000) * 60_000
        const written = new Date(ms)
        statusUpdates.push({
          todoId: id,
          date: iso(new Date(written.getFullYear(), written.getMonth(), written.getDate())),
          text,
          createdAt: iso(ms),
          ...(newest && lastFollowupMs !== null ? { followedUp: true as const } : {}),
        })
      })
    }
  })

  // ── The week load's history: 8 weeks of finished work, Monday to Friday (`weekStartsOn` 1) ──
  const historyRng = makeRng(HISTORY_SEED)
  const thisMonday = -((today.getDay() + 6) % 7)
  /** Kept before the export moment. */
  const past = (ms: number) => Math.min(ms, nowMs - 60_000)
  const monthDay = (n: number) => `${day(n).toLocaleString('en-US', { month: 'short' })} ${day(n).getDate()}`
  const historyTask = (title: string, created: number, completed: number, fields: Partial<TodoRow>) => {
    const id = todos.length + 1
    const ev = (type: TodoEvent['type'], ts: number, from: string | null = null, to: string | null = null) => {
      events.push({ todoId: id, type, fromValue: from, toValue: to, timestamp: iso(past(ts)) })
    }
    ev('created', created)
    ev('completed', completed)
    const row: TodoRow = {
      id, uid: seededUid(uidRng), title, isCompleted: true, completedAt: iso(past(completed)), ...fields,
      createdAt: iso(created), modifiedAt: iso(past(completed)), sortOrder: id - 1,
    }
    todos.push(reorder(row, ['id', 'uid', 'title', 'isCompleted', 'completedAt', 'dueDate', 'lastFollowupAt', 'createdAt', 'modifiedAt', 'sortOrder']))
    return { id, ev }
  }
  for (let week = HISTORY_WEEKS; week >= 1; week--) {
    const monday = thisMonday - 7 * week
    const created = at(monday - 3, 9, historyRng.int(0, 59)).getTime()
    for (let wd = 0; wd < 5; wd++) {
      const n = monday + wd
      // A due date: kept, done late, moved later on its day, or cleared on its day.
      const roll = historyRng.next()
      const title = `${HISTORY_DUE_TITLES[(week + wd) % HISTORY_DUE_TITLES.length] ?? ''} (${monthDay(n)})`
      if (roll < 0.55) {
        const t = historyTask(title, created, at(n, historyRng.int(10, 17), historyRng.int(0, 59)).getTime(), { dueDate: iso(day(n)) })
        t.ev('deadline', created, null, iso(day(n)))
      } else if (roll < 0.75) {
        const t = historyTask(title, created, at(n + historyRng.int(1, 3), 16, historyRng.int(0, 59)).getTime(), { dueDate: iso(day(n)) })
        t.ev('deadline', created, null, iso(day(n)))
      } else if (roll < 0.92) {
        const later = n + historyRng.int(2, 4)
        const t = historyTask(title, created, at(later, 15, historyRng.int(0, 59)).getTime(), { dueDate: iso(day(later)) })
        t.ev('deadline', created, null, iso(day(n)))
        t.ev('deadline', at(n, 11, historyRng.int(0, 59)).getTime(), iso(day(n)), iso(day(later)))
      } else {
        const t = historyTask(title, created, at(n + 2, 15, historyRng.int(0, 59)).getTime(), {})
        t.ev('deadline', created, null, iso(day(n)))
        t.ev('deadline', at(n, 12, historyRng.int(0, 59)).getTime(), iso(day(n)), null)
      }
      // A follow-up every other day: followed up on its day (the follow-up cleared in the same write), or missed.
      if (wd % 2 === 0) {
        const fuTitle = `${HISTORY_FOLLOWUP_TITLES[(week + wd) % HISTORY_FOLLOWUP_TITLES.length] ?? ''} (${monthDay(n)})`
        if (historyRng.chance(0.65)) {
          const followedMs = at(n, historyRng.int(9, 12), historyRng.int(0, 59)).getTime()
          const t = historyTask(fuTitle, created, at(n + 1, 14, historyRng.int(0, 59)).getTime(), { lastFollowupAt: iso(followedMs) })
          t.ev('followup', created, null, iso(day(n)))
          t.ev('followedUp', followedMs, null, iso(followedMs))
          t.ev('followup', followedMs, iso(day(n)), null)
        } else {
          const doneMs = at(n + 2, 15, historyRng.int(0, 59)).getTime()
          const t = historyTask(fuTitle, created, doneMs, {})
          t.ev('followup', created, null, iso(day(n)))
          t.ev('followup', doneMs, iso(day(n)), null)
        }
      }
      // A plan on Tuesday and Thursday, made the evening before: kept, kept by a status update, or moved two days on.
      if (wd === 1 || wd === 3) {
        const planTitle = `${HISTORY_PLAN_TITLES[(week + wd) % HISTORY_PLAN_TITLES.length] ?? ''} (${monthDay(n)})`
        const plannedMs = at(n - 1, 17, historyRng.int(0, 59)).getTime()
        const roll2 = historyRng.next()
        if (roll2 < 0.5) {
          const doneMs = at(n, historyRng.int(10, 16), historyRng.int(0, 59)).getTime()
          const t = historyTask(planTitle, created, doneMs, {})
          t.ev('planned', plannedMs, null, iso(day(n)))
          t.ev('planned', doneMs, iso(day(n)), null)
        } else if (roll2 < 0.75) {
          const doneMs = at(n + 3, 11, historyRng.int(0, 59)).getTime()
          const t = historyTask(planTitle, created, doneMs, {})
          t.ev('planned', plannedMs, null, iso(day(n)))
          t.ev('planned', doneMs, iso(day(n)), null)
          const outlinedMs = past(at(n - 1, 17, 50).getTime())
          const writtenMs = past(at(n, 15, historyRng.int(0, 59)).getTime())
          statusUpdates.push({ todoId: t.id, date: iso(day(n - 1)), text: 'Started an outline.', createdAt: iso(outlinedMs) })
          statusUpdates.push({ todoId: t.id, date: iso(day(n)), text: 'First pass done; finishing it later this week.', createdAt: iso(writtenMs) })
        } else {
          const movedMs = at(n + 1, 9, historyRng.int(0, 59)).getTime()
          const doneMs = at(n + 2, 16, historyRng.int(0, 59)).getTime()
          const t = historyTask(planTitle, created, doneMs, {})
          t.ev('planned', plannedMs, null, iso(day(n)))
          t.ev('planned', movedMs, iso(day(n)), iso(day(n + 2)))
          t.ev('planned', doneMs, iso(day(n + 2)), null)
        }
      }
    }
  }

  // ── Often delayed: open tasks whose dates kept slipping (Settings' Often delayed after, 3 by default) ──
  const delayedTask = (title: string, createdDay: number, fields: Partial<TodoRow>, history: (ev: (type: TodoEvent['type'], ts: number, from?: string | null, to?: string | null) => void) => void) => {
    const id = todos.length + 1
    const created = at(createdDay, 9).getTime()
    let lastMs = created
    const ev = (type: TodoEvent['type'], ts: number, from: string | null = null, to: string | null = null) => {
      lastMs = Math.max(lastMs, ts)
      events.push({ todoId: id, type, fromValue: from, toValue: to, timestamp: iso(ts) })
    }
    ev('created', created)
    history(ev)
    const row: TodoRow = {
      id, uid: seededUid(uidRng), title, isCompleted: false, ...fields,
      createdAt: iso(created), modifiedAt: iso(lastMs), sortOrder: id - 1,
    }
    todos.push(reorder(row, ['id', 'uid', 'title', 'isCompleted', 'dueDate', 'lastFollowupAt', 'nextFollowupAt', 'doDate', 'createdAt', 'modifiedAt', 'sortOrder']))
  }
  // Its due date moved on its own day three times: delayed 3 times.
  delayedTask(OFTEN_DELAYED_TITLES.dueMoved, -25, { dueDate: iso(day(5)) }, (ev) => {
    ev('deadline', at(-25, 9).getTime(), null, iso(day(-20)))
    ev('deadline', at(-20, 11).getTime(), iso(day(-20)), iso(day(-15)))
    ev('deadline', at(-15, 11).getTime(), iso(day(-15)), iso(day(-10)))
    ev('deadline', at(-10, 11).getTime(), iso(day(-10)), iso(day(5)))
  })
  // Its follow-up missed three times, each moved on a couple of days later: delayed 3 times.
  delayedTask(OFTEN_DELAYED_TITLES.followupMissed, -25, { nextFollowupAt: iso(day(3)) }, (ev) => {
    ev('followup', at(-25, 9).getTime(), null, iso(day(-18)))
    ev('followup', at(-16, 10).getTime(), iso(day(-18)), iso(day(-12)))
    ev('followup', at(-10, 10).getTime(), iso(day(-12)), iso(day(-6)))
    ev('followup', at(-4, 10).getTime(), iso(day(-6)), iso(day(3)))
  })
  // Its planned day moved on the day four times: delayed 4 times.
  delayedTask(OFTEN_DELAYED_TITLES.planMoved, -25, { doDate: iso(day(2)) }, (ev) => {
    ev('planned', at(-21, 17).getTime(), null, iso(day(-20)))
    ev('planned', at(-20, 10).getTime(), iso(day(-20)), iso(day(-17)))
    ev('planned', at(-17, 10).getTime(), iso(day(-17)), iso(day(-14)))
    ev('planned', at(-14, 10).getTime(), iso(day(-14)), iso(day(-11)))
    ev('planned', at(-11, 10).getTime(), iso(day(-11)), iso(day(2)))
  })
  // The control: three missed follow-ups, then one on time (the count starts again), then one more missed: not often delayed.
  const onTimeMs = at(-8, 10).getTime()
  delayedTask(OFTEN_DELAYED_TITLES.control, -25, { nextFollowupAt: iso(day(-1)), lastFollowupAt: iso(onTimeMs) }, (ev) => {
    ev('followup', at(-25, 9).getTime(), null, iso(day(-20)))
    ev('followup', at(-19, 10).getTime(), iso(day(-20)), iso(day(-16)))
    ev('followup', at(-15, 10).getTime(), iso(day(-16)), iso(day(-12)))
    ev('followup', at(-11, 10).getTime(), iso(day(-12)), iso(day(-8)))
    // Followed up on its day: the last follow-up moves forward, and the next one is set for a week on.
    ev('followedUp', onTimeMs, null, iso(onTimeMs))
    ev('followup', onTimeMs, iso(day(-8)), iso(day(-1)))
  })

  const idOf = (title: string): number => {
    const t = todos.find((r) => r.title === title)
    if (t?.id === undefined) throw new Error(`dev seed: no task titled "${title}"`)
    return t.id
  }

  events.sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.todoId - b.todoId)
  const withIds = <T extends object>(rows: T[]): (T & { id: number })[] => rows.map((r, i) => ({ ...r, id: i + 1 }))

  // ── Entities ──
  const longAgo = iso(at(-200, 9))
  const people: Person[] = [
    ...personKeys.map((key, i): Person => {
      const [name, initials, color] = PEOPLE[key] as readonly [string, string, string?]
      const row: Person = { id: i + 1, name, initials }
      if (color) row.color = color
      return row
    }),
    ...orgKeys.map((key): Person => {
      const org: { name: string; initials: string; color?: string } = ORGS[key]
      const row: Person = { id: IDS.orgs[key], name: `Org: ${org.name}`, initials: org.initials }
      if (org.color) row.color = org.color
      return row
    }),
  ]
  const tags: Tag[] = [
    ...tagKeys.map((name, i) => ({ id: i + 1, name, color: TAGS[name] })),
    ...PROJECTS.map((p, i) => ({ id: IDS.projectTags[i] ?? 0, name: `Project: ${p.name}`, color: p.color })),
  ]
  const statuses: Status[] = Object.values(STATUSES).map((s, i) => ({ id: i + 1, name: s.name, color: s.color, sortOrder: i, icon: s.icon }))

  // ── List definitions ──
  const filter = (over: Partial<TodoPredicate> = {}): TodoPredicate => ({
    showCompleted: false,
    personIds: null,
    statusIds: null,
    searchText: '',
    dates: {},
    markers: null,
    tags: null,
    ...over,
  })
  const rel = (token: 'start-of-week' | 'end-of-week' | 'start-of-next-week' | 'end-of-next-week' | 'tomorrow'
    | 'end-of-month' | 'start-of-next-month' | 'end-of-month-plus-3') => ({ kind: 'relative', token }) as const
  const range = (start: DateAnchor | null, end: DateAnchor | null, includeNoDate = false): DateMatch =>
    includeNoDate ? { match: 'range', start, end, includeNoDate } : { match: 'range', start, end }
  const L = IDS.lists
  const layoutOwner = (layoutId: number) => ({ layoutId })
  const list = (
    id: number, name: string, predicate: TodoPredicate, sort: TodoSortBy, grouping: TodoGroupBy,
    owner: ListDefinition['owner'], extra: Partial<ListDefinition> = {},
  ): ListDefinition => ({ id, name, sortOrder: id - 1, membership: { kind: 'custom', predicate }, sort, ...extra, grouping, owner })
  const def = layoutOwner(IDS.layouts.default)
  const plan = layoutOwner(IDS.layouts.planning)
  const listDefinitions: ListDefinition[] = [
    list(L.thisWeek, 'This week', filter({ dates: { deadline: range(rel('start-of-week'), rel('end-of-week')) } }), 'deadline', 'none', def),
    list(L.nextWeek, 'Next week', filter({ dates: { deadline: range(rel('start-of-next-week'), rel('end-of-next-week')) } }), 'deadline', 'none', plan),
    list(L.restOfMonth, 'Rest of month', filter({ dates: { deadline: range(rel('tomorrow'), rel('end-of-month')) } }), 'deadline', 'none', plan),
    list(L.later, 'Later', filter({ dates: { deadline: range(rel('start-of-next-month'), rel('end-of-month-plus-3')) } }), 'deadline', 'deadline', plan),
    list(L.someday, 'Someday', filter({ dates: { deadline: { match: 'unset' } } }), 'manual', 'none', plan),
    list(L.dueSoon, 'Overdue & due soon', filter({ dates: { deadline: range(null, { kind: 'offset', days: 7 }) } }), 'deadline', 'tag', def),
    list(L.followupsThisWeek, 'Follow-ups this week',
      filter({ dates: { followup: range(null, rel('end-of-week')) } }), 'followup', 'people', plan),
    list(L.northwind, 'Northwind', filter({
      personIds: [IDS.orgs.northwind], tags: [IDS.projectTags[2] ?? 0],
      dates: { deadline: range({ kind: 'fixed', iso: iso(day(-60)) }, null, true) },
    }), 'deadline', 'people', plan),
    list(L.tasksFor, 'Tasks for…', filter({ statusIds: [IDS.statuses.assigned, IDS.statuses.followup, IDS.statuses.waiting] }),
      'deadline', 'status', def, { runtimeFilter: { field: 'person' } }),
    list(L.byPerson, 'By person', filter({
      personIds: [IDS.people.elena, IDS.people.david, 0], tags: [IDS.tags.customer, IDS.tags.urgent],
    }), 'people', 'people', def, { runtimeFilter: { field: 'person' } }),
    list(L.important, 'Important', filter({ markers: [{ values: ['important'] }] }), 'manual', 'none', def),
    list(L.hot, 'Top priority', filter({ markers: [{ values: ['urgent'] }, { values: ['important'] }] }), 'priority', 'none', plan),
    list(L.recentlyAdded, 'Recently added', filter({
      statusIds: [IDS.statuses.parked], negate: { statusIds: true },
      dates: { created: range({ kind: 'offset', days: -14 }, null) },
    }), 'created', 'status', plan, { sortDirection: 'desc', showFilterLine: false }),
    // A Completed range brings in the tasks completed in it without Show completed.
    list(L.doneThisWeek, 'Done this week', filter({ dates: { completed: range(rel('start-of-week'), { kind: 'relative', token: 'today' }) } }),
      'completed', 'none', plan, { sortDirection: 'desc' }),
    list(L.notFollowedUp, 'Not followed up lately', filter({
      personIds: [0], negate: { personIds: true },
      dates: { lastFollowup: range(null, { kind: 'offset', days: -14 }, true) },
    }), 'lastFollowup', 'people', plan),
    // An expression: hides the tasks followed up this past week that also
    // have a next follow-up in the coming two weeks —
    // `not followed within last 7 days or not followup within 14 days`.
    list(L.followupsToChase, 'Follow-ups to chase', filter({
      expression: {
        kind: 'or',
        items: [
          { kind: 'not', item: { kind: 'date', field: 'lastFollowup', match: { match: 'range', start: { kind: 'offset', days: -7 }, end: { kind: 'relative', token: 'today' } } } },
          { kind: 'not', item: { kind: 'date', field: 'followup', match: { match: 'range', start: { kind: 'relative', token: 'today' }, end: { kind: 'offset', days: 14 } } } },
        ],
      },
    }), 'followup', 'people', plan),
    // The planned date: every task with a plan state — `planned any` —, sorted and grouped by
    // Planned (Delayed · Today · This Week · Later).
    list(L.planned, 'Planned', filter({ dates: { planned: { match: 'set' } } }), 'planned', 'planned', plan),
  ]

  // ── Layouts ──
  const lens = (id: string, listDefinitionId: number, zoom?: ListZoom): TabRow =>
    ({ id, kind: 'lens', config: { listDefinitionId }, ...(zoom ? { viewState: { zoom } } : {}) })
  const calendar = (id: string, view: 'week' | 'month', offset: number, followup = true): TabRow =>
    ({ id, kind: 'calendar', config: { dateTypes: { due: true, followup, plan: true } }, viewState: { view, offset } })
  const notes = (id: string): TabRow => ({ id, kind: 'notes', config: {} })
  /** A Number (a Numbers widget's item): a metric's ready-made config under its own id. */
  const number = (id: string, metric: V77NumberMetric): Record<string, unknown> => ({ id, ...numberConfigOfMetric(metric) })
  /** A Numbers widget (v90): its Numbers side by side, evenly divided. */
  const numbers = (id: string, items: ReadonlyArray<Record<string, unknown>>): TabRow => ({ id, kind: 'numbers', config: { items } }) as unknown as TabRow
  /** A Breakdown (D26 P8): every open task split by `splitBy`, as bars, unless `over` says otherwise. */
  const breakdown = (id: string, name: string, splitBy: BreakdownConfig['splitBy'], over: Partial<BreakdownConfig> = {}): TabRow =>
    ({ id, kind: 'breakdown', config: { name, filter: filter(), splitBy, style: 'bars', show: 'count', showNone: true, ...over } })
  /** A cell's contents: its id and tabs (the first active unless `activeTabId` says); its area comes from `table`. */
  const cell = (id: string, tabs: TabRow[], activeTabId = tabs[0]?.id): Omit<CellRow, 'area'> =>
    ({ id, tabs, ...(activeTabId ? { activeTabId } : {}) })
  /**
   * A layout's table (D26) drawn as text: each string a row track, each
   * word a column track, each letter a cell — a letter over several tracks
   * spans them. `cols` the column weights; `rows` each row track's weight,
   * or `{ px }` (fixed), `{ fit: true }` (a row of Numbers: its weight a
   * nominal 95, it fits its content), `collapsed` on either.
   */
  const table = (
    prefix: string,
    template: readonly string[],
    cells: Readonly<Record<string, Omit<CellRow, 'area'>>>,
    cols: readonly number[],
    rows: ReadonlyArray<number | { px: number; collapsed?: boolean } | { weight: number; collapsed?: boolean } | { fit: true }>,
  ): Pick<LayoutRow, 'grid' | 'cells'> => {
    const grid = template.map((line) => line.trim().split(/\s+/))
    const area = (key: string) => {
      const at = grid.flatMap((line, r) => line.flatMap((k, c) => (k === key ? [[r, c] as const] : [])))
      const rs = at.map(([r]) => r)
      const cs = at.map(([, c]) => c)
      const row = Math.min(...rs)
      const col = Math.min(...cs)
      return { col, row, colSpan: Math.max(...cs) - col + 1, rowSpan: Math.max(...rs) - row + 1 }
    }
    const track = (id: string, spec: (typeof rows)[number]): TrackRow => {
      if (typeof spec === 'number') return { id, weight: spec }
      if ('fit' in spec) return { id, weight: 95 }
      return { id, ...spec }
    }
    return {
      grid: {
        columns: cols.map((weight, i) => ({ id: `${prefix}-c${i + 1}`, weight })),
        rows: rows.map((spec, i) => track(`${prefix}-r${i + 1}`, spec)),
      },
      cells: Object.entries(cells)
        .map(([key, c]) => ({ ...c, area: area(key) }))
        .sort((a, b) => a.area.row - b.area.row || a.area.col - b.area.col),
    }
  }

  const layouts: LayoutRow[] = [
    {
      id: IDS.layouts.default,
      name: 'Default',
      sortOrder: 0,
      // The table (D26): three tall cells over a collapsed row (Due soon), a fit row of Numbers, and a fixed strip of glance widgets.
      ...table('default', [
        'F P B',
        'C P B',
        'C P S',
        'O O O',
        'X T E',
      ], {
        // The Planner as a tab: today and the week ahead, over the tasks' planned days, follow-ups and due dates.
        // Its Unplanned filter is `/important or #quick-win`: important tasks and quick wins with no date join Unplanned.
        F: cell('cell-focus', [lens('tab-who', L.tasksFor), lens('tab-week', L.thisWeek), {
          id: 'tab-planner',
          kind: 'planner',
          config: {
            unplanned: filter({
              expression: { kind: 'or', items: [{ kind: 'priority', value: 'important' }, { kind: 'tag', id: IDS.tags['quick-win'] }] },
            }),
          },
        }, notes('tab-notes')]),
        P: cell('cell-person', [lens('tab-person', L.byPerson)]),
        B: cell('cell-board', [lens('tab-board', L.important)]),
        C: cell('cell-cal', [calendar('tab-cal', 'week', 0)]),
        S: cell('cell-soon', [lens('tab-soon', L.dueSoon)]),
        // A Numbers widget (v90): four Numbers side by side, evenly divided.
        O: cell('cell-open', [numbers('tab-numbers', [
          number('tab-open', 'open'),
          number('tab-late', 'overdue'),
          number('tab-followup-due', 'followupDue'),
          number('tab-due-today', 'dueToday'),
        ])]),
        X: cell('cell-status', [breakdown('tab-status', 'Status', 'status', { style: 'stacked' })]),
        T: cell('cell-trend', [{ id: 'tab-trend', kind: 'trend', config: { range: '4w' } }]),
        // Waiting on (D26 P8 / Z3): the Waiting tasks by person, oldest last follow-up first.
        E: cell('cell-people', [
          breakdown('tab-waiting', 'Waiting on', 'people', { filter: filter({ statusIds: [IDS.statuses.waiting] }), show: 'oldest', oldestBy: 'lastFollowup' }),
          breakdown('tab-people', 'People', 'people'),
        ]),
      }, [500, 220, 280], [400, 250, { weight: 150, collapsed: true }, { fit: true }, { px: 240 }]),
      createdAt: longAgo,
      modifiedAt: iso(at(-3, 17, 20)),
      lastUsedAt: iso(at(0, 8, 0)),
    },
    {
      id: IDS.layouts.planning,
      name: 'Planning',
      sortOrder: 1,
      // The table (D26): a fit row of Numbers across the top, columns of lists and glance widgets, a fixed strip with the month and a Breakdown.
      ...table('planning', [
        'a a a a',
        'H F M G',
        'H N M R',
        'S W T Y',
        'K K K Q',
      ], {
        a: cell('cell-n-late', [numbers('tab-n-numbers', [
          number('tab-n-late', 'overdue'),
          number('tab-n-followup', 'followupDue'),
          number('tab-n-today', 'dueToday'),
          number('tab-n-open', 'open'),
          number('tab-n-closed', 'closedThisWeek'),
          // A Number filtered by the planned date: the plans whose day has passed (the Planner's Delayed).
          {
            id: 'tab-n-delayed',
            name: 'Delayed plans',
            filter: filter({ dates: { planned: range(null, { kind: 'relative', token: 'yesterday' }) } }),
            show: 'count',
            litWhen: 'above',
            litAt: 0,
            compare: 'yesterday',
          },
        ])]),
        // A list tab at each zoom (D25 C + I1): Stacked, Rows and Lines; then the plans, grouped by Planned.
        H: cell('cell-horizon', [
          lens('tab-next', L.nextWeek, 'stacked'), lens('tab-rest', L.restOfMonth, 'rows'), lens('tab-later', L.later, 'lines'), lens('tab-planned', L.planned),
        ], 'tab-rest'),
        F: cell('cell-followups', [lens('tab-followups', L.followupsThisWeek), lens('tab-not-followed', L.notFollowedUp), lens('tab-chase', L.followupsToChase)]),
        M: cell('cell-plan-week', [calendar('tab-plan-week', 'week', 1)]),
        // Glance widgets (D25 N + L, D26 P8): Tags and Status Breakdowns, Created vs completed.
        G: cell('cell-g-tags', [breakdown('tab-g-tags', 'Tags', 'tags'), breakdown('tab-g-priority', 'Priority', 'priority', { style: 'donut' })]),
        // The Neglect map (D25 H), coloured by the `Project: …` tags as a new tab is; Work clusters
        // beside it; then two List boards: this layout's lists, and lists picked from both layouts.
        N: cell('cell-neglect', [{
          id: 'tab-neglect',
          kind: 'neglect',
          config: { colourBy: { kind: 'tags', tagIds: [...IDS.projectTags] } },
        }, {
          id: 'tab-clusters',
          kind: 'clusters',
          config: {},
        }, {
          id: 'tab-board-layout',
          kind: 'shortcuts',
          config: { source: 'layout' },
        }, {
          // Lists of both layouts, in reach from this one.
          id: 'tab-shortcuts',
          kind: 'shortcuts',
          config: { lists: [L.important, L.dueSoon, L.someday, L.followupsThisWeek] },
        }]),
        R: cell('cell-g-trend', [{ id: 'tab-g-trend', kind: 'trend', config: { range: '14d' } }]),
        S: cell('cell-someday', [lens('tab-someday', L.someday)]),
        W: cell('cell-northwind', [lens('tab-northwind', L.northwind)]),
        T: cell('cell-stats', [lens('tab-hot', L.hot), lens('tab-recent', L.recentlyAdded), lens('tab-done', L.doneThisWeek)]),
        Y: cell('cell-g-status', [breakdown('tab-g-status', 'Status', 'status')]),
        K: cell('cell-month', [calendar('tab-month', 'month', 0, false)]),
        Q: cell('cell-g-due', [breakdown('tab-g-due', 'Due', 'due')]),
      }, [250, 250, 250, 250], [{ fit: true }, 300, 200, 300, { px: 220 }]),
      createdAt: iso(at(-60, 10)),
      modifiedAt: iso(at(-8, 16, 45)),
      lastUsedAt: iso(at(-1, 14, 10)),
    },
  ]

  // ── Manual orders ──
  const listOrders: ListOrder[] = withIds([
    ...IMPORTANT_TITLES.map((t, i) => ({ listDefinitionId: L.important, todoId: idOf(t), rank: i + 1 })),
    ...SOMEDAY_ORDER.map((t, i) => ({ listDefinitionId: L.someday, todoId: idOf(t), rank: i + 1 })),
  ])

  // ── Settings ──
  const checkinFilter = filter({ statusIds: [IDS.statuses.parked], negate: { statusIds: true } })
  const settings: SettingRow[] = ([
    { key: 'activeLayoutId', value: String(IDS.layouts.default) },
    { key: 'checkinTaskFilter', value: JSON.stringify(checkinFilter) },
    { key: 'color.dark.accent', value: '#4f8cff' },
    { key: 'color.dark.appBg', value: '#111110' },
    { key: 'color.light.appBg', value: '#f5f4f2' },
    { key: 'completedRetentionDays', value: '30' },
    { key: 'followupDefaultInterval', value: '1w' },
    // Every task's history was logged (D26's history log H3) from before the first one.
    { key: 'historyLogSince', value: longAgo },
    // Planned days recorded from 8 weeks before this week (the week load's history reaches back that far).
    { key: 'planLogSince', value: iso(at(thisMonday - 7 * HISTORY_WEEKS, 0, 0)) },
    { key: 'seededAssignedStatusId', value: String(IDS.statuses.assigned) },
    { key: 'themeMode', value: 'dark' },
    { key: 'urgentDueWithinDays', value: '2' },
    { key: 'weekStartsOn', value: '1' },
  ] satisfies SettingRow[]).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))

  return {
    __schemaVersion: DEV_SEED_SCHEMA_VERSION,
    todos,
    people,
    settings,
    todoPeople: withIds(todoPeople),
    statuses,
    listDefinitions,
    notes: [{
      id: 1,
      content: '# Scratch\n\n- Ask Priya about Q4 headcount before Thursday\n- Northwind wants the SSO doc by end of month\n- Idea: rollback drill before the second dry run\n- Book dentist',
      createdAt: longAgo,
      modifiedAt: iso(at(-1, 18, 5)),
    }],
    tags,
    todoTags: withIds(todoTags),
    todoEvents: withIds(events),
    statusUpdates: withIds(statusUpdates),
    subtasks: withIds(subtasks),
    layouts,
    listOrders,
    maps: [{
      id: IDS.maps.springFair,
      name: 'Spring fair',
      sortOrder: 0,
      view: 'canvas',
      nodes: sampleMapNodes(idOf, (n) => {
        const dt = day(n)
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
      }),
      links: SAMPLE_MAP_LINKS,
      createdAt: iso(at(-21, 9, 15)),
      modifiedAt: iso(at(-1, 16, 40)),
    }],
    mapKinds: DEV_SEED_MAP_KINDS,
    exportedAt: iso(exportedAt),
  }
}

// ── Maps ────────────────────────────────────────────────────────────────

type KindName = MapKind['icon']

/**
 * The eight starter kinds, as the app writes them into an empty table
 * (`MAP_STARTER_KINDS`; `dev-seed.test` keeps them equal), ids 1–8 in order.
 */
export const DEV_SEED_MAP_KINDS: MapKind[] = ([
  { name: 'Idea', icon: 'idea', color: '#7ec4bc' },
  { name: 'Goal', icon: 'action', lineIcon: 'flag', color: '#9a9a9a' },
  { name: 'Question', icon: 'question', color: '#5b8def' },
  { name: 'Decision', icon: 'decision', color: '#a78bfa' },
  { name: 'Risk', icon: 'risk', color: '#e9a23b' },
  { name: 'Option', icon: 'option', color: '#9a9a9a' },
  { name: 'For', icon: 'for', color: '#4fb286' },
  { name: 'Against', icon: 'against', color: '#e07a9a' },
] satisfies Omit<MapKind, 'id' | 'sortOrder'>[]).map((k, i) => ({ ...k, id: i + 1, sortOrder: i }))

/** One node of the sample map: its id, words and what else it has; `kids` are the nodes in it, in order. */
interface MapSpec {
  id: string
  text: string
  kind?: KindName
  notes?: string
  /** The seeded task it is (its words are the task's title). */
  task?: true
  at?: { x: number; y: number }
  steps?: true
  /** Its dates, in days from today: a start, and an end. */
  dates?: [number, number?]
  /** A part shown as a grid, with these columns added (ids `c1`, `c2`, … in order). */
  grid?: Omit<MapGridColumn, 'id'>[]
  /** Its cells, by column name (of the grid it is a row of). */
  cells?: Record<string, string>
  kids?: MapSpec[]
}

/**
 * The columns of the sample map's table: who has each job (options, a color
 * for each but the one nobody has yet), how many helpers it needs and for
 * how many hours (a scale), and the two multiplied (a formula, with rules).
 */
const SAMPLE_COLUMNS: Omit<MapGridColumn, 'id'>[] = [
  {
    name: 'Owner',
    options: ['Me', 'Stall lead', 'Kitchen', 'Street reps', 'Committee'],
    colors: { kind: 'rules', rules: [
      { test: 'is', value: 'Me', color: '#5b8def' },
      { test: 'is', value: 'Stall lead', color: '#4fb286' },
      { test: 'is', value: 'Kitchen', color: '#e9a23b' },
      { test: 'is', value: 'Street reps', color: '#a78bfa' },
    ] },
  },
  { name: 'Helpers' },
  { name: 'Hours', colors: { kind: 'scale', low: '#5b8def', high: '#e9a23b' } },
  {
    name: 'Work',
    formula: '=Helpers * Hours',
    colors: { kind: 'rules', rules: [
      { test: 'atLeast', value: '10', color: '#e07a9a' },
      { test: 'atLeast', value: '6', color: '#e9a23b' },
      { test: 'under', value: '6', color: '#4fb286' },
    ] },
  },
]

/**
 * The sample map: neighbors plan a spring fair and have to pick a place for
 * it with the helpers and supplies they have (the Maps boards' example). A
 * node with kids is a part (a box).
 */
const SAMPLE_MAP: MapSpec[] = [
  { id: 'idea', text: 'The idea', at: { x: 28, y: 24 }, kids: [
    { id: 'a1', text: 'Neighbors want a spring fair in the park this year' },
    { id: 'a2', text: 'The fair is set for the last Saturday in April' },
    { id: 'a3', text: 'Do we charge for the stalls or keep them all free?', kind: 'question', notes: 'Ask the committee before the next meeting: the answer decides how much of the plan is money.', dates: [6] },
    { id: 'a4', text: 'Who signs the permit?', kind: 'question', dates: [21] },
  ] },
  { id: 'where', text: 'Where do we hold it?', kind: 'question', at: { x: 600, y: 44 }, kids: [
    { id: 'o1', text: 'The park', kind: 'option', kids: [
      { id: 'o1a', text: 'Room for everyone', kind: 'for' },
      { id: 'o1b', text: 'Needs more helpers than we have', kind: 'against' },
      { id: 'o1c', text: 'Rain would spoil it', kind: 'against' },
    ] },
    { id: 'o2', text: 'The school hall', kind: 'option', kids: [
      { id: 'o2a', text: 'Dry whatever the weather', kind: 'for' },
      { id: 'o2b', text: 'Tables are already there', kind: 'for' },
      { id: 'o2c', text: 'Only free after four', kind: 'against' },
    ] },
    { id: 'o3', text: 'The closed-off street', kind: 'option', kids: [
      { id: 'o3a', text: 'Every house can join in from its door', kind: 'for' },
      { id: 'o3b', text: 'Easy to find for visitors', kind: 'for' },
      { id: 'o3c', text: 'Cars need another way', kind: 'against' },
    ] },
  ] },
  { id: 'have', text: 'What we have', at: { x: 52, y: 204 }, kids: [
    { id: 'helpers', text: 'Helpers', kids: [
      { id: 'c1', text: 'Twelve neighbors signed up to help on the day' },
      { id: 'c2', text: 'Half of the helpers can only stay for the morning', notes: 'From the sign-up sheet: 7 of the 12 helpers leave at noon, most of them from the food stalls.' },
      { id: 'c3', text: 'Two stall leads still not found' },
      { id: 'c4', text: 'Most helpers are also running a stall', kind: 'risk' },
      { id: 'c5', text: OFTEN_DELAYED_TITLES.dueMoved, task: true },
      { id: 'c6', text: 'Renew the parking permit', task: true },
    ] },
    { id: 'supplies', text: 'Supplies', kids: [
      { id: 'q1', text: 'Folding tables must go back by noon' },
      { id: 'q2', text: 'The bunting from last year needs mending' },
      { id: 'q3', text: 'No speakers for the music corner yet' },
      { id: 'q4', text: 'A rainy day would stop everything else', kind: 'risk' },
      { id: 'q5', text: 'Borrow the café’s tent', kind: 'idea', dates: [28, 84] },
    ] },
  ] },
  { id: 'ready', text: 'Getting ready', at: { x: 648, y: 330 }, dates: [1, 86], grid: SAMPLE_COLUMNS, kids: [
    { id: 'site', text: 'The site', cells: { Helpers: '=sum(Helpers)', Work: '=sum(Work)' }, kids: [
      { id: 'p1', text: 'Measure the park for the stalls', kind: 'action', dates: [1, 14], cells: { Owner: 'Me', Helpers: '2', Hours: '4' } },
      { id: 'p2', text: 'Agree the stall rules that keep the paths clear', kind: 'action', dates: [8, 27], cells: { Owner: 'Stall lead', Helpers: '4', Hours: '2' } },
      { id: 'p3', text: 'Size the food corner', kind: 'action', dates: [28, 38], cells: { Owner: 'Kitchen', Helpers: '4', Hours: '4' } },
    ] },
    { id: 'plan', text: 'The plan', steps: true, cells: { Helpers: '=sum(Helpers)', Work: '=sum(Work)' }, kids: [
      { id: 'p4', text: 'Draft the plan for the committee', kind: 'action', dates: [42, 63], cells: { Owner: 'Me', Helpers: '1', Hours: '5' } },
      { id: 'p5', text: 'Review with the street reps', kind: 'action', dates: [70, 74], cells: { Owner: 'Street reps', Helpers: '5', Hours: '2' } },
      { id: 'p6', text: 'Pick one place for the fair', kind: 'decision', dates: [86], cells: { Owner: 'Me', Helpers: '2', Hours: '1' } },
    ] },
  ] },
  // Loose notes: two on the canvas, two in Unsorted.
  { id: 'l1', text: 'Could the library lend us chairs?', kind: 'idea', at: { x: 690, y: 632 } },
  { id: 'l2', text: 'The next street held one last year', at: { x: 930, y: 664 } },
  { id: 'l3', text: 'The bakery asked about a stall twice' },
  { id: 'l4', text: 'Is the April date movable?', kind: 'question' },
]

/** The sample map's timeline: under the plan, showing every part and the loose notes. */
const SAMPLE_TIMELINE = { id: 'tl', text: 'Fair timeline', at: { x: 648, y: 760 } }

/**
 * The sample map's chart and board, each reading the table: the jobs by
 * their hours and helpers, colored by owner, cut 2 by 2 with the corners
 * named and shaded by the work; and the jobs as cards, a lane per owner.
 */
const SAMPLE_CHART = { id: 'ch', text: 'How big each job is', at: { x: 52, y: 760 } }
const SAMPLE_CHART_CORNERS = ['Many hands', 'Big jobs', 'Small jobs', 'Long hauls']
const SAMPLE_BOARD = { id: 'bd', text: 'Who does what', at: { x: 52, y: 1240 } }

/** The sample map's lines: two cross-links and an arrow, each with its words. */
const SAMPLE_MAP_LINKS: MapLink[] = [
  { id: 'k1', from: 'c2', to: 'q1', label: 'both by noon' },
  { id: 'k2', from: 'c3', to: 'o1b', label: 'holds up' },
  { id: 'k3', from: 'a3', to: 'p4', label: 'decide first', arrow: true },
]

/** The sample map's nodes, depth first, then its timeline; a task item's id from `taskId` (by its title), a date's day from `dayKey` (days from today). */
function sampleMapNodes(taskId: (title: string) => number, dayKey: (days: number) => string): MapNode[] {
  const kindId = (k: KindName) => DEV_SEED_MAP_KINDS.findIndex((kind) => kind.icon === k) + 1
  const nodes: MapNode[] = []
  /** Column ids are numbered across the map; `grid` is the column ids by name of the grid a node is a row of. */
  let columnCount = 0
  const walk = (specs: readonly MapSpec[], parentId: string | null, grid?: ReadonlyMap<string, string>) => specs.forEach((spec, order) => {
    const columns = spec.grid?.map((column): MapGridColumn => ({ id: `c${++columnCount}`, ...column }))
    const cells = spec.cells && grid
      ? Object.fromEntries(Object.entries(spec.cells).flatMap(([name, text]) => { const id = grid.get(name); return id ? [[id, text]] : [] }))
      : undefined
    nodes.push({
      id: spec.id,
      parentId,
      order,
      role: spec.kids ? 'part' : 'item',
      text: spec.text,
      ...(spec.kind ? { kindId: kindId(spec.kind) } : {}),
      ...(spec.notes ? { notes: spec.notes } : {}),
      ...(spec.task ? { taskId: taskId(spec.text) } : {}),
      ...(spec.at ? { at: spec.at } : {}),
      ...(spec.steps ? { steps: true as const } : {}),
      ...(spec.dates ? { start: dayKey(spec.dates[0]) } : {}),
      ...(spec.dates?.[1] !== undefined ? { end: dayKey(spec.dates[1]) } : {}),
      ...(columns ? { form: 'grid' as const, columns } : {}),
      ...(cells ? { cells } : {}),
    })
    // A box inside a grid is a heading row of it: its items are the grid's rows too.
    if (spec.kids) walk(spec.kids, spec.id, columns ? new Map(columns.map((c) => [c.name, c.id])) : grid)
  })
  walk(SAMPLE_MAP, null)
  nodes.push({ ...SAMPLE_TIMELINE, parentId: null, order: SAMPLE_MAP.length, role: 'timeline' })
  // The chart and the board read the one table, each column by its id.
  const table = nodes.find((n) => n.columns !== undefined)
  const column = (name: string) => table?.columns?.find((c) => c.name === name)?.id
  if (table) {
    nodes.push({
      ...SAMPLE_CHART,
      parentId: null,
      order: SAMPLE_MAP.length + 1,
      role: 'chart',
      reads: table.id,
      chart: { x: column('Hours'), y: column('Helpers'), colorBy: column('Owner'), bands: { x: 2, y: 2 }, shadeBy: column('Work'), corners: SAMPLE_CHART_CORNERS },
    })
    nodes.push({ ...SAMPLE_BOARD, parentId: null, order: SAMPLE_MAP.length + 2, role: 'board', reads: table.id, board: { lanes: column('Owner') } })
  }
  return nodes
}

/** `row` with its keys in `order` (keys not listed are dropped; absent ones stay absent). */
function reorder<T extends object>(row: T, order: readonly (keyof T)[]): T {
  const out: Partial<T> = {}
  for (const k of order) if (k in row) out[k] = row[k]
  return out as T
}
