import { todoEventRepository } from '../data/todo-event-repository'
import { usePersonStore } from '../stores/person-store'
import { useStatusStore } from '../stores/status-store'
import { useTagStore } from '../stores/tag-store'
import { useTodoStore } from '../stores/todo-store'
import { useUndoStore } from '../stores/undo-store'
import { buildHistoryRows, historyUndoWrites, type HistoryLookups, type HistoryRow, type HistoryUndoWrite } from './history-rows'

/**
 * History (the top bar's History popover): its rows read from the stored log
 * (`history-rows` names them and says which can be undone), and the Undo of
 * one row as a change of its own.
 */

/** The rows History shows at first, and how many more `Earlier` loads. */
export const HISTORY_PAGE_ROWS = 50

/** Events read from the log at a time while History fills a page. */
const EVENTS_PER_READ = 200

/** What the rows read from the stores now: titles, rules, and the names of statuses, people and tags. */
function currentLookups(): HistoryLookups {
  const todos = new Map(useTodoStore.getState().todos.map((t) => [t.id, t]))
  const name = <T extends { id?: number; name: string }>(list: readonly T[]) => {
    const byId = new Map(list.flatMap((x) => (x.id != null ? [[x.id, x.name] as const] : [])))
    return (id: number) => byId.get(id)
  }
  return {
    title: (id) => todos.get(id)?.title,
    recurring: (id) => todos.get(id)?.recurrenceRule != null,
    statusName: name(useStatusStore.getState().statuses),
    personName: name(usePersonStore.getState().people),
    tagName: name(useTagStore.getState().tags),
  }
}

/**
 * The newest `limit` rows of the log, newest first, and whether there are
 * more. Reads the log a run at a time (no write split), with every event of
 * the run's tasks, until it has a row past `limit` or the log ends.
 */
export async function loadHistory(limit: number): Promise<{ rows: HistoryRow[]; more: boolean }> {
  const lookups = currentLookups()
  const rows: HistoryRow[] = []
  let before: string | null = null
  while (rows.length <= limit) {
    const page = await todoEventRepository.newestBefore(before, EVENTS_PER_READ)
    const last = page.at(-1)
    if (!last) break
    const taskEvents = await todoEventRepository.forTodos([...new Set(page.map((e) => e.todoId))])
    rows.push(...buildHistoryRows(page, taskEvents, lookups))
    before = last.timestamp
    if (page.length < EVENTS_PER_READ) break
  }
  return { rows: rows.slice(0, limit), more: rows.length > limit }
}

/** The undo step's name for undoing `row` (the undo bar shows it). */
function historyUndoName(row: Pick<HistoryRow, 'name'>): string {
  return `Undid: ${row.name}`
}

/** One write of an Undo, through the writers the bulk bar and the menus use. */
async function runWrite(write: HistoryUndoWrite, description: string): Promise<void> {
  const todos = useTodoStore.getState()
  switch (write.kind) {
    case 'completion': return todos.bulkSetCompleted(write.ids, write.completed)
    case 'date':
      if (write.field === 'deadline') return todos.bulkSetDeadline(write.ids, write.date)
      if (write.field === 'followup') return todos.bulkSetFollowup(write.ids, write.date)
      return todos.bulkSetLastFollowup(write.ids, write.date)
    case 'plan': {
      const saved = await todos.setPlans(write.plans.map(({ id, day }) => ({ id, plan: day ? { day } : null })), description)
      if (!saved) throw new Error('The plan was not saved')
      return
    }
    case 'status': return todos.bulkSetStatus(write.ids, write.statusId)
    case 'markers': return todos.setMarkerFlags(write.changes, description)
    case 'assignment':
      if (write.type === 'person') {
        const people = usePersonStore.getState()
        return write.assign ? people.bulkAssignPerson(write.ids, write.entityId) : people.bulkUnassignPerson(write.ids, write.entityId)
      }
      {
        const tags = useTagStore.getState()
        return write.assign ? tags.bulkAssignTag(write.ids, write.entityId) : tags.bulkUnassignTag(write.ids, write.entityId)
      }
  }
}

/**
 * Undoes `row` on its own: writes each of its changes back to the value it
 * had before — one undo step (`historyUndoName`) with the undo bar. The
 * events those writes log are then marked `undo`, as a Ctrl+Z's are, so each
 * pairs with the change it took back: the row leaves History (and the week
 * load reads the change as never made). Ctrl+Z puts the change back, as a
 * change made then.
 */
export function undoHistoryRow(row: HistoryRow): Promise<void> {
  const name = historyUndoName(row)
  const writes = historyUndoWrites(row)
  return useUndoStore.getState().runGroup(name, async () => {
    const before = await todoEventRepository.newestId()
    for (const write of writes) await runWrite(write, name)
    await todoEventRepository.markUndo(row.todoIds, before)
  })
}
