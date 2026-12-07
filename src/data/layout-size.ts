import { isRecord } from '../utils/is-record'
import { LAYOUT_PART_LIMIT } from './layout-shape'

/**
 * The size of the layouts in a file, checked **before anything else reads
 * them** (`import-pipeline.prepareImport`, ahead of any schema upgrade and
 * the layout check): a layout holding far more parts than the app keeps is
 * refused with a message that says so.
 *
 * What reads a layout can take time with the square of its parts — the
 * tiling check, the repair's close — and the only limit before them is
 * 100,000 rows a table. The part limit a layout keeps (`LAYOUT_PART_LIMIT`)
 * is applied last, by the layout repair, to the current shape only.
 *
 * Counted on the raw row, by the keys that hold a layout's parts: the table
 * (`grid.columns`, `grid.rows`, `cells`, each cell's `tabs`) and a Numbers
 * widget's Numbers (`config.items`). The check runs after the version check,
 * so a file below the schema floor, whose layouts had other shapes, never
 * reaches it.
 */

/**
 * The most parts — column and row tracks, cells and tabs, all together — a
 * layout row in a file may hold: ten times what a layout keeps of any one
 * of them. A layout past `LAYOUT_PART_LIMIT` of one sort and within this
 * still imports, trimmed with a warning (the layout repair), as before.
 */
export const LAYOUT_FILE_PART_LIMIT = 10 * LAYOUT_PART_LIMIT

/**
 * The most the layouts of one file may hold together, as the sum of each
 * layout's parts squared: what one layout at `LAYOUT_FILE_PART_LIMIT` comes
 * to. The cost of reading a layout grows with that square, so this holds a
 * file of many large layouts to the cost of one at the limit — a hundred
 * layouts of a thousand parts each, or ten thousand of a hundred.
 */
export const LAYOUT_FILE_WORK_LIMIT = LAYOUT_FILE_PART_LIMIT ** 2

/**
 * How many parts a raw layout row holds: its column and row tracks
 * (`grid.columns`, `grid.rows`), its cells, each cell's tabs and each
 * Numbers widget's Numbers. A list that isn't an array counts nothing.
 */
export function layoutPartCount(row: unknown): number {
  if (!isRecord(row)) return 0
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v as unknown[] : [])
  const grid = isRecord(row.grid) ? row.grid : {}
  let count = list(grid.columns).length + list(grid.rows).length
  for (const cell of list(row.cells)) {
    count++
    if (!isRecord(cell)) continue
    for (const tab of list(cell.tabs)) {
      count++
      if (isRecord(tab) && tab.kind === 'numbers' && isRecord(tab.config)) count += list(tab.config.items).length
    }
  }
  return count
}

/** Longest layout name a message quotes; longer ones end in `…`. */
const NAME_MAX = 60

function layoutLabel(row: unknown): string {
  const name = isRecord(row) && typeof row.name === 'string' && row.name.trim() !== '' ? row.name : null
  if (name === null) return 'A layout'
  return `Layout "${name.length > NAME_MAX ? `${name.slice(0, NAME_MAX)}…` : name}"`
}

const count = (n: number) => n.toLocaleString('en-US')

/**
 * Why a file's layouts are too large to read, in words for the import's
 * error; `null` when they are within the limits: one layout past
 * `LAYOUT_FILE_PART_LIMIT` (named), or all of them together past
 * `LAYOUT_FILE_WORK_LIMIT`.
 */
export function layoutSizeProblem(layouts: readonly unknown[]): string | null {
  let work = 0
  let total = 0
  for (const row of layouts) {
    const parts = layoutPartCount(row)
    if (parts > LAYOUT_FILE_PART_LIMIT) {
      return `${layoutLabel(row)} holds too many parts to read: ${count(parts)} columns, rows, cells and tabs. `
        + `TODO2 reads at most ${count(LAYOUT_FILE_PART_LIMIT)} in one layout (and keeps ${count(LAYOUT_PART_LIMIT)} of each).`
    }
    work += parts * parts
    total += parts
  }
  if (work > LAYOUT_FILE_WORK_LIMIT) {
    return `The layouts in this file are too large to read together: ${count(layouts.length)} layouts holding `
      + `${count(total)} columns, rows, cells and tabs. TODO2 reads one layout of ${count(LAYOUT_FILE_PART_LIMIT)}, or many smaller ones.`
  }
  return null
}
