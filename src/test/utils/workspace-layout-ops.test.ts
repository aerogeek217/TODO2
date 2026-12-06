import { describe, it, expect } from 'vitest'
import { createTab, type GridAxis, type LayoutBody, type LayoutCell, type LayoutTab, type WorkspaceLayout } from '../../models/workspace-layout'
import { edgeBetween, edgeStretches, isNormalized, lineCrossings, orphanCollapsedTracks, validateTiling, wholeLine, type EdgeStretch, type Side } from '../../utils/workspace-grid'
import { findTab, getTab, layoutIds, layoutStructureEqual, layoutStructureKey, panelOfTab } from '../../utils/workspace-layout-queries'
import { countListTabs } from '../../utils/workspace-layout-lists'
import { copySizes, setTrackSizes, trackAxes, withoutTrackFitPx } from '../../utils/workspace-layout-sizes'
import { FIT_ROW_PX, isFitTrack } from '../../utils/workspace-rows'
import { cellMinPx, isCellCollapsedIn, rowDrawsFitFaces, tableTrackSizes, trackSizing } from '../../utils/workspace-table'
import {
  addTab,
  cellAreaFits,
  cellRowTracks,
  closeCell,
  closeTab,
  edgeSnap,
  edgeSnapLine,
  evenStretchDelta,
  evenTracks,
  insertTrack,
  insertTrackAt,
  insertTrackBeside,
  mergeCells,
  mergeTrackInto,
  moveEdge,
  movePanel,
  moveTab,
  patchTabConfig,
  patchTabViewState,
  removeTabKeepCell,
  removeTrack,
  replaceTab,
  setActiveTab,
  setCellArea,
  setTrackCollapsed,
  splitCell,
  swapCells,
  withRowDrawnAt,
  type LayoutDropTarget,
} from '../../utils/workspace-layout-ops'

/** Whether cell `cellId` is collapsed (every row track it covers is); false for no such cell. */
function isCellCollapsed(layout: LayoutBody, cellId: string): boolean {
  const cell = layout.cells.find((c) => c.id === cellId)
  return cell != null && isCellCollapsedIn(layout, cell)
}
import { cell as spec, emptyBody, grid, picture, type CellSpec, freshNumberTab, numberWidgetId } from '../helpers/layout-builders'

/** A cell of notes tabs (`<id>-t` unless named), its first tab active. */
function cell(id: string, tabIds: string[] = [`${id}-t`]): CellSpec {
  const tabs = tabIds.map((t) => createTab('notes', t))
  return spec(id, tabs, tabs[0] ? { activeTabId: tabs[0].id } : {})
}

function layout(body: LayoutBody): WorkspaceLayout {
  return { sortOrder: 0, name: 'L', ...body, createdAt: new Date(0), modifiedAt: new Date(0) }
}

/** Ids `n1`, `n2`, … */
function ids(prefix = 'n') {
  let n = 0
  return () => `${prefix}${++n}`
}

/** Holds the table's invariants: an exact tiling in normal form, unique ids. */
function expectValid(body: LayoutBody): void {
  expect(validateTiling(body)).toBe(true)
  expect(isNormalized(body)).toBe(true)
  const all = [
    ...body.grid.columns.map((t) => t.id),
    ...body.grid.rows.map((t) => t.id),
    ...body.cells.flatMap((c) => [c.id, ...c.tabs.map((t) => t.id)]),
  ]
  expect(new Set(all).size).toBe(all.length)
}

const tabIdsOf = (body: LayoutBody, cellId: string) => body.cells.find((c) => c.id === cellId)?.tabs.map((t) => t.id)

/** Collapse row, as a cell's menu does it: every row track the cell covers. */
function collapseRow<L extends LayoutBody>(body: L, cellId: string): L {
  return cellRowTracks(body, cellId).reduce((next, t) => setTrackCollapsed(next, t.id, true), body)
}

/** Expand row, as a cell's menu does it: every row track the cell covers. */
function expandRow<L extends LayoutBody>(body: L, cellId: string): L {
  return cellRowTracks(body, cellId).reduce((next, t) => setTrackCollapsed(next, t.id, false), body)
}

describe('splitCell', () => {
  it('splits a one-track cell on each side: its track halves, the cells crossing it span both halves', () => {
    const a = cell('a')
    const b = cell('b')
    const base = layout(grid([[a], [b]], { cols: [1000], rows: [600, 400] }))
    const right = splitCell(base, 'a', 'right', ids())
    expect(picture(right.layout)).toEqual(['a n2', 'b b'])
    expect(right.cellId).toBe('n2')
    expect(right.layout.grid.columns.map((t) => t.weight)).toEqual([500, 500])
    expectValid(right.layout)

    const left = splitCell(base, 'a', 'left', ids())
    expect(picture(left.layout)).toEqual(['n2 a', 'b b'])

    const below = splitCell(base, 'b', 'bottom', ids())
    expect(picture(below.layout)).toEqual(['a', 'b', 'n2'])
    expect(below.layout.grid.rows.map((t) => t.weight)).toEqual([600, 200, 200])

    const above = splitCell(base, 'b', 'top', ids())
    expect(picture(above.layout)).toEqual(['a', 'n2', 'b'])
    expectValid(above.layout)
  })

  it('a cell spanning an even number of tracks splits on its middle line; an odd number splits its middle track', () => {
    const a = cell('a')
    const b = cell('b')
    const c = cell('c')
    const even = layout(grid([[a, a], [b, c]]))
    expect(picture(splitCell(even, 'a', 'right', ids()).layout)).toEqual(['a n1', 'b c'])
    const odd = layout(grid([[a, a, a], [b, c, c]]))
    const out = splitCell(odd, 'a', 'right', ids())
    // The middle track (1) splits in two: `a` keeps 1.5 tracks, the new cell the other 1.5; the line
    // between the second half and the last track is no cell's edge any more, so they merge.
    expect(picture(out.layout)).toEqual(['a a n2', 'b c c'])
    expect(out.layout.grid.columns.map((t) => t.weight)).toEqual([1000, 500, 1500])
    expectValid(out.layout)
  })

  it('a fixed track splits into two fixed halves; an unknown cell changes nothing', () => {
    const a = cell('a')
    const base = layout(grid([[a]], { rows: [{ px: 160 }] }))
    const out = splitCell(base, 'a', 'bottom', ids())
    expect(out.layout.grid.rows.map((t) => t.px)).toEqual([80, 80])
    expect(splitCell(base, 'zz', 'right', ids())).toEqual({ layout: base, cellId: null })
  })

  it('the new cell never comes out collapsed: a collapsed cell split below or above keeps its own collapse', () => {
    const a = cell('a')
    const b = cell('b')
    const base = layout(grid([[a, b]], { rows: [{ weight: 1000, collapsed: true }] }))
    const below = splitCell(base, 'a', 'bottom', ids())
    expect(picture(below.layout)).toEqual(['a b', 'n2 b'])
    expect(isCellCollapsed(below.layout, 'n2')).toBe(false)
    expect(isCellCollapsed(below.layout, 'a')).toBe(true)
    expectValid(below.layout)
    const above = splitCell(base, 'a', 'top', ids())
    expect(picture(above.layout)).toEqual(['n2 b', 'a b'])
    expect(isCellCollapsed(above.layout, 'n2')).toBe(false)
    expect(isCellCollapsed(above.layout, 'a')).toBe(true)
    // Two collapsed tracks: the split lands on the middle line, the new cell's track expands.
    const two = layout(grid([[a], [a]], { rows: [{ weight: 1000, collapsed: true }, { weight: 1000, collapsed: true }] }))
    const evenOut = splitCell(two, 'a', 'bottom', ids())
    expect(isCellCollapsed(evenOut.layout, 'n1')).toBe(false)
    expect(isCellCollapsed(evenOut.layout, 'a')).toBe(true)
    // Beside it, in the same collapsed row: the row expands (collapse is the row's).
    const right = splitCell(base, 'a', 'right', ids())
    expect(isCellCollapsed(right.layout, 'n2')).toBe(false)
  })
})

describe('insertTrackBeside (Insert row ▸ Above this row …, layout menus option A)', () => {
  const a = cell('a')
  const b = cell('b')
  const c = cell('c')
  const d = cell('d')

  it('a row above a cell’s row: full width, half of that row’s size', () => {
    const base = layout(grid([[a, b], [c, d]], { rows: [500, 500] }))
    const out = insertTrackBeside(base, 'c', 'top', ids())
    expect(picture(out.layout)).toEqual(['a b', 'n2 n2', 'c d'])
    expect(out.layout.grid.rows.map((t) => t.weight)).toEqual([500, 250, 250])
    expect(out.cellId).toBe('n2')
    expectValid(out.layout)
  })

  it('a column right of a cell’s column: full height, half of that column', () => {
    const base = layout(grid([[a, b]], { cols: [600, 400] }))
    const out = insertTrackBeside(base, 'a', 'right', ids())
    expect(picture(out.layout)).toEqual(['a n2 b'])
    expect(out.layout.grid.columns.map((t) => t.weight)).toEqual([300, 300, 400])
  })

  it('a cell spanning across the line grows into the new row; the gap beside it gets a new cell', () => {
    const t = cell('t')
    const base = layout(grid([[t, a], [t, b]]))
    const out = insertTrackBeside(base, 'b', 'top', ids())
    expect(picture(out.layout)).toEqual(['t a', 't n2', 't b'])
    expectValid(out.layout)
  })

  it('at the layout’s outer edge it is Row at the top', () => {
    const base = layout(grid([[a, b], [c, d]]))
    expect(picture(insertTrackBeside(base, 'a', 'top', ids()).layout)).toEqual(picture(insertTrack(base, 'top', ids()).layout))
  })

  it('an unknown cell: the same layout', () => {
    const base = layout(grid([[a, b]]))
    expect(insertTrackBeside(base, 'zz', 'top', ids())).toEqual({ layout: base, cellId: null })
  })
})

describe('insertTrack', () => {
  const a = cell('a')
  const b = cell('b')

  it('adds a full-width row or full-height column at the layout edge, taking half of the nearest weighted track', () => {
    const base = layout(grid([[a, b]], { cols: [600, 400] }))
    const right = insertTrack(base, 'right', ids())
    expect(picture(right.layout)).toEqual(['a b n2'])
    expect(right.layout.grid.columns.map((t) => t.weight)).toEqual([600, 200, 200])
    const top = insertTrack(base, 'top', ids())
    expect(picture(top.layout)).toEqual(['n2 n2', 'a b'])
    expect(top.layout.grid.rows.map((t) => t.weight)).toEqual([500, 500])
    expectValid(top.layout)
  })

  it('skips fixed tracks for the weight it takes', () => {
    const base = layout(grid([[a], [b]], { rows: [800, { px: 160 }] }))
    const out = insertTrack(base, 'bottom', ids())
    expect(out.layout.grid.rows).toEqual([{ id: 'r1', weight: 400 }, { id: 'r2', px: 160 }, { id: 'n1', weight: 400 }])
  })

  it('skips a Numbers-only (fit) row and a collapsed row too: their weights share nothing (cr34 W6)', () => {
    const n = spec('n', [freshNumberTab('num')])
    // A list over a Numbers row, both weight 1000: Row at the bottom takes half of the list.
    const fit = layout(grid([[a], [n]], { rows: [1000, 1000] }))
    expect(trackSizing(fit, 'rows', 1).kind).toBe('fit')
    const below = insertTrack(fit, 'bottom', ids())
    expect(picture(below.layout)).toEqual(['a', 'n', 'n2'])
    expect(below.layout.grid.rows).toEqual([{ id: 'r1', weight: 500 }, { id: 'r2', weight: 1000 }, { id: 'n1', weight: 500 }])
    // The Numbers row first, Row at the top: the same list gives.
    const above = insertTrack(layout(grid([[n], [a]], { rows: [40, 1000] })), 'top', ids())
    expect(above.layout.grid.rows).toEqual([{ id: 'n1', weight: 500 }, { id: 'r1', weight: 40 }, { id: 'r2', weight: 500 }])
    // A collapsed row beside the edge: the next weighted row gives.
    const folded = layout(grid([[a], [b]], { rows: [800, { weight: 1000, collapsed: true }] }))
    const under = insertTrack(folded, 'bottom', ids())
    expect(under.layout.grid.rows).toEqual([{ id: 'r1', weight: 400 }, { id: 'r2', weight: 1000, collapsed: true }, { id: 'n1', weight: 400 }])
    // No weighted row at all: the new one takes the default weight, the others keep theirs.
    const none = insertTrack(layout(grid([[n]], { rows: [700] })), 'bottom', ids())
    expect(none.layout.grid.rows).toEqual([{ id: 'r1', weight: 700 }, { id: 'n1', weight: 1000 }])
  })

  it('a new column across collapsed rows expands them: its cell never comes out collapsed', () => {
    const base = layout(grid([[a, b]], { rows: [{ weight: 1000, collapsed: true }] }))
    const out = insertTrack(base, 'right', ids())
    expect(isCellCollapsed(out.layout, out.cellId)).toBe(false)
    expect(isCellCollapsed(insertTrack(base, 'bottom', ids()).layout, 'a')).toBe(true)
  })

  it('an empty layout gets its first cell', () => {
    const out = insertTrack(layout(emptyBody()), 'left', ids())
    expect(picture(out.layout)).toEqual(['n1'])
    expectValid(out.layout)
  })
})

describe('mergeCells', () => {
  it('merges two cells making a rectangle; the tabs join, the first cell’s active tab stays', () => {
    const a = cell('a', ['t1', 't2'])
    const b = cell('b', ['t3'])
    const c = cell('c')
    const base = layout(grid([[a, b], [c, c]]))
    const out = mergeCells(base, 'a', 'b')
    expect(picture(out)).toEqual(['a', 'c'])
    expect(tabIdsOf(out, 'a')).toEqual(['t1', 't2', 't3'])
    expect(out.cells.find((x) => x.id === 'a')?.activeTabId).toBe('t1')
    expect(out.grid.columns).toEqual([{ id: 'c1', weight: 2000 }])
    expectValid(out)
  })

  it('refuses anything but a rectangle', () => {
    const a = cell('a')
    const b = cell('b')
    const c = cell('c')
    const base = layout(grid([[a, a], [b, c]]))
    expect(mergeCells(base, 'a', 'b')).toBe(base)
    expect(mergeCells(base, 'a', 'a')).toBe(base)
    expect(mergeCells(base, 'a', 'zz')).toBe(base)
  })
})

describe('closeCell (the absorb rule)', () => {
  it('gives its space to a neighbour sharing the whole edge: left first, then above, right, below', () => {
    const a = cell('a')
    const b = cell('b')
    const c = cell('c')
    const d = cell('d')
    // a b
    // c d
    const base = layout(grid([[a, b], [c, d]]))
    expect(picture(closeCell(base, 'd'))).toEqual(['a b', 'c c'])
    expect(picture(closeCell(base, 'a'))).toEqual(['b b', 'c d'])
    expect(picture(closeCell(base, 'b'))).toEqual(['a a', 'c d'])
    // b shares no whole edge on its left (a is taller), none above or right: c, below, takes it — and the row line goes.
    const tall = layout(grid([[a, b], [a, c]]))
    expect(picture(closeCell(tall, 'b'))).toEqual(['a c'])
  })

  it('with no taker the cell stays as an empty cell; closing that again changes nothing', () => {
    const a = cell('a')
    const b = cell('b')
    const c = cell('c')
    const d = cell('d')
    // a a b      Closing `e`: no neighbour shares a whole edge.
    // c e b
    // c d d
    const e = cell('e')
    const base = layout(grid([[a, a, b], [c, e, b], [c, d, d]]))
    const out = closeCell(base, 'e')
    expect(out.cells.find((x) => x.id === 'e')).toEqual({ id: 'e', area: { col: 1, row: 1, colSpan: 1, rowSpan: 1 }, tabs: [] })
    expect(closeCell(out, 'e')).toBe(out)
    // The lone cell of a layout stays as an empty cell.
    const lone = layout(grid([[a]]))
    expect(closeCell(lone, 'a').cells).toEqual([{ id: 'a', area: { col: 0, row: 0, colSpan: 1, rowSpan: 1 }, tabs: [] }])
  })

  it('with no single whole-edge neighbour, the neighbours along a side that cover its whole edge together grow across it', () => {
    const a = cell('a')
    const b = cell('b')
    const c = cell('c')
    const d = cell('d')
    // a b      Closing `b`: a and c together cover its left edge (each part of it).
    // c b
    const tall = layout(grid([[a, b], [c, b]]))
    expect(picture(closeCell(tall, 'b'))).toEqual(['a', 'c'])
    // a b      Closing `a`: no whole-edge neighbour; on its right b and d together cover it.
    // a d
    const left = layout(grid([[a, b], [a, d]]))
    expect(picture(closeCell(left, 'a'))).toEqual(['b', 'd'])
    // x a b    Closing `e`: on its left x sticks out past it (taller), and f below is wider;
    // x e e    above, a and b together cover its top edge: both grow down (the row line goes).
    // f f f
    const x = cell('x')
    const e = cell('e')
    const f = cell('f')
    const out = closeCell(layout(grid([[x, a, b], [x, e, e], [f, f, f]])), 'e')
    expect(picture(out)).toEqual(['x a b', 'f f f'])
    expectValid(out)
    // A single whole-edge neighbour still comes first: closing `e`, h below takes it alone
    //   c d d     (above, c and d wouldn't: d sticks out past e's right end).
    //   e e g
    //   h h g
    const g = cell('g')
    const h = cell('h')
    const out2 = closeCell(layout(grid([[c, d, d], [e, e, g], [h, h, g]])), 'e')
    expect(picture(out2)).toEqual(['c d d', 'h h g'])
  })

  it('a merge drops the line no cell edge lies on any more, adding the weights', () => {
    const a = cell('a')
    const b = cell('b')
    const base = layout(grid([[a, b]], { cols: [300, 700] }))
    const out = closeCell(base, 'b')
    expect(out.grid.columns).toEqual([{ id: 'c1', weight: 1000 }])
    expectValid(out)
  })
})

describe('closeTab / extractTab', () => {
  it('closing the active tab activates the left neighbour, then the right; the last tab closes the cell', () => {
    const a = cell('a', ['t1', 't2', 't3'])
    const b = cell('b')
    const base = layout(grid([[a, b]]))
    const one = closeTab(setActiveTab(base, 't2'), 't2')
    expect(one.cells[0]?.activeTabId).toBe('t1')
    expect(closeTab(base, 't1').cells[0]?.activeTabId).toBe('t2')
    expect(picture(closeTab(base, 'b-t'))).toEqual(['a'])
  })
})

describe('a collapsed row expands once no filled cell lies only in it (cr34 M8, W4)', () => {
  const [p, s, a, b, t1, t2, x] = ['p', 's', 'a', 'b', 't1', 't2', 'x'].map((id) => cell(id)) as [CellSpec, CellSpec, CellSpec, CellSpec, CellSpec, CellSpec, CellSpec]
  const collapsedRows = (body: LayoutBody) => body.grid.rows.map((t) => t.collapsed === true)

  it('a close or a merge that leaves a collapsed row with no cell of its own expands it (W2)', () => {
    // p  s
    // a  b    — Collapse row on `a`: the middle row folds (a and b)
    // t1 t2
    const base = collapseRow(layout(grid([[p, s], [a, b], [t1, t2]])), 'a')
    expect(collapsedRows(base)).toEqual([false, true, false])
    // Close t1: a, above it, takes its space and reaches into the last row. b still lies only in the folded row.
    const closed = closeCell(base, 't1')
    expect(picture(closed)).toEqual(['p s', 'a b', 'a t2'])
    expect(collapsedRows(closed)).toEqual([false, true, false])
    expect(isCellCollapsed(closed, 'b')).toBe(true)
    // Close b: s, above it, takes it. No cell lies only in the folded row any more: it expands.
    const out = closeCell(closed, 'b')
    expect(picture(out)).toEqual(['p s', 'a s', 'a t2'])
    expect(collapsedRows(out)).toEqual([false, false, false])
    expect(out.grid.rows.map((t) => t.weight)).toEqual([1000, 1000, 1000])
    expectValid(out)
    // Merge s with ▸ Below, the same.
    const merged = mergeCells(closed, 's', 'b')
    expect(picture(merged)).toEqual(['p s', 'a s', 'a t2'])
    expect(collapsedRows(merged)).toEqual([false, false, false])
    expectValid(merged)
    // Its lines can move again: both row lines have their dividers' stretches, none beside a collapsed track.
    expect(merged.grid.rows.map((_, i) => trackSizing(merged, 'rows', i).kind)).toEqual(['weighted', 'weighted', 'weighted'])
  })

  it('an empty cell left alone in a collapsed row: the row expands (W4)', () => {
    // a e    — `e` an empty cell (Split cell ▸ Right, then Collapse row on `a`)
    // x x
    const split = splitCell(layout(grid([[a], [x]])), 'a', 'right', ids('e'))
    const base = collapseRow(split.layout, 'a')
    expect(picture(base)).toEqual(['a e2', 'x x'])
    expect(collapsedRows(base)).toEqual([true, false])
    const closed = closeCell(base, 'a')
    expect(picture(closed)).toEqual(['e2', 'x'])
    expect(collapsedRows(closed)).toEqual([false, false])
    expectValid(closed)
    // Its tab moved to another cell: the same.
    const moved = moveTab(base, 'a-t', { kind: 'cell', cellId: 'x' }, ids())
    expect(picture(moved)).toEqual(['e2', 'x'])
    expect(collapsedRows(moved)).toEqual([false, false])
    expectValid(moved)
  })

  it('a pinwheel’s centre closed in its own collapsed row stays as an empty cell, the row expanded', () => {
    // p p s
    // a b s   — Collapse row on `b`: only it lies in the middle row
    // a x x
    const base = collapseRow(layout(grid([[p, p, s], [a, b, s], [a, x, x]])), 'b')
    expect(collapsedRows(base)).toEqual([false, true, false])
    const out = closeCell(base, 'b')
    expect(out.cells.find((c) => c.id === 'b')?.tabs).toEqual([])
    expect(collapsedRows(out)).toEqual([false, false, false])
    expectValid(out)
    expect(closeTab(base, 'b-t')).toEqual(out)
  })

  it('Expand row on one cell expands a row it leaves with nothing to expand it', () => {
    // a s
    // b s    — Collapse row on `s`: both its rows fold, and `a` with them; `b` reaches into the last row
    // b x
    const base = collapseRow(layout(grid([[a, s], [b, s], [b, x]])), 's')
    expect(collapsedRows(base)).toEqual([true, true, false])
    expect(orphanCollapsedTracks(base, 'rows')).toEqual([])
    // Expand row on `a`: `s` now reaches into an expanded row, and no cell lies only in the second.
    const out = expandRow(base, 'a')
    expect(collapsedRows(out)).toEqual([false, false, false])
    // With a filled cell of its own, the second row stays folded.
    const own = collapseRow(layout(grid([[a, s], [t1, s], [b, x]])), 's')
    expect(collapsedRows(expandRow(own, 'a'))).toEqual([false, true, false])
  })

  it('a collapsed row keeps its collapse while a filled cell lies only in collapsed rows over it', () => {
    // a b
    // a x    — both rows folded: `a` covers both and can expand them
    const both = collapseRow(layout(grid([[a, b], [a, x]])), 'a')
    expect(collapsedRows(closeCell(both, 'x'))).toEqual([true])
    expect(collapsedRows(both)).toEqual([true, true])
    expect(orphanCollapsedTracks(both, 'rows')).toEqual([])
    // A structural op elsewhere leaves a held collapse alone.
    const inserted = insertTrack(both, 'bottom', ids()).layout
    expect(collapsedRows(inserted)).toEqual([true, true, false])
  })
})

describe('moveTab', () => {
  const a = cell('a', ['t1', 't2'])
  const b = cell('b', ['t3'])
  const base = layout(grid([[a, b]]))

  it('reorders within its own cell by an index among the other tabs; no index is a no-op', () => {
    expect(tabIdsOf(moveTab(base, 't1', { kind: 'cell', cellId: 'a', index: 1 }, ids()), 'a')).toEqual(['t2', 't1'])
    expect(moveTab(base, 't1', { kind: 'cell', cellId: 'a' }, ids())).toBe(base)
    expect(moveTab(base, 't1', { kind: 'cell', cellId: 'a', index: 0 }, ids())).toBe(base)
  })

  it('joins another cell and becomes its active tab; the source re-picks its active tab', () => {
    const out = moveTab(base, 't1', { kind: 'cell', cellId: 'b' }, ids())
    expect(tabIdsOf(out, 'b')).toEqual(['t3', 't1'])
    expect(out.cells.find((c) => c.id === 'b')?.activeTabId).toBe('t1')
    expect(out.cells.find((c) => c.id === 'a')?.activeTabId).toBe('t2')
  })

  it('moving a cell’s only tab closes the cell by the absorb rule', () => {
    const out = moveTab(base, 't3', { kind: 'cell', cellId: 'a' }, ids())
    expect(picture(out)).toEqual(['a'])
    expectValid(out)
  })

  it('split and insert targets make a new cell for it', () => {
    const split = moveTab(base, 't2', { kind: 'split', cellId: 'b', side: 'bottom' }, ids())
    expect(picture(split)).toEqual(['a b', 'a n2'])
    expect(tabIdsOf(split, 'n2')).toEqual(['t2'])
    const inserted = moveTab(base, 't2', { kind: 'insert', edge: 'top' }, ids())
    expect(picture(inserted)).toEqual(['n2 n2', 'a b'])
    expectValid(inserted)
  })

  it('no-ops: its only tab onto its own side, or onto a place that puts it back where it was', () => {
    expect(moveTab(base, 't3', { kind: 'split', cellId: 'b', side: 'left' }, ids())).toBe(base)
    // b's only tab to a's right: b closes (a takes its place), a splits right → b's arrangement again.
    expect(moveTab(base, 't3', { kind: 'split', cellId: 'a', side: 'right' }, ids())).toBe(base)
    expect(moveTab(base, 't3', { kind: 'insert', edge: 'right' }, ids())).toBe(base)
    // Elsewhere it moves.
    expect(picture(moveTab(base, 't3', { kind: 'split', cellId: 'a', side: 'left' }, ids()))).toEqual(['n2 a'])
  })

  it('unknown tab or target → same layout', () => {
    expect(moveTab(base, 'zz', { kind: 'cell', cellId: 'b' }, ids())).toBe(base)
    expect(moveTab(base, 't1', { kind: 'cell', cellId: 'zz' }, ids())).toBe(base)
    expect(moveTab(base, 't1', { kind: 'split', cellId: 'zz', side: 'left' }, ids())).toBe(base)
  })
})

describe('movePanel', () => {
  const a = cell('a', ['t1', 't2'])
  const b = cell('b', ['t3'])
  const c = cell('c', ['t4'])

  it('merges its tabs into another cell, the first moved tab active; its place closes', () => {
    const base = layout(grid([[a, b], [c, c]]))
    const out = movePanel(base, 'a', { kind: 'cell', cellId: 'c' }, ids())
    expect(picture(out)).toEqual(['b', 'c'])
    expect(tabIdsOf(out, 'c')).toEqual(['t4', 't1', 't2'])
    expect(out.cells.find((x) => x.id === 'c')?.activeTabId).toBe('t1')
  })

  it('a split or insert makes a new cell keeping its active tab', () => {
    const base = layout(grid([[setActiveTab(layout(grid([[a]])), 't2').cells[0]!, b]]))
    const out = movePanel(base, 'a', { kind: 'insert', edge: 'bottom' }, ids())
    expect(picture(out)).toEqual(['b', 'n2'])
    expect(out.cells.find((x) => x.id === 'n2')?.activeTabId).toBe('t2')
    expectValid(out)
  })

  it('no-ops: onto itself, back where it is, an empty cell', () => {
    const base = layout(grid([[a, b]]))
    expect(movePanel(base, 'a', { kind: 'cell', cellId: 'a' }, ids())).toBe(base)
    expect(movePanel(base, 'a', { kind: 'split', cellId: 'a', side: 'top' }, ids())).toBe(base)
    expect(movePanel(base, 'b', { kind: 'split', cellId: 'a', side: 'right' }, ids())).toBe(base)
    const empty = closeCell(layout(grid([[a]])), 'a')
    expect(movePanel(empty, 'a', { kind: 'insert', edge: 'top' }, ids())).toBe(empty)
  })
})

describe('addTab', () => {
  it('joins a cell, splits one, inserts a track, or starts an empty layout', () => {
    const a = cell('a')
    const base = layout(grid([[a]]))
    const tab = createTab('notes', 'x')
    expect(tabIdsOf(addTab(base, tab, { kind: 'cell', cellId: 'a', index: 0 }, ids()), 'a')).toEqual(['x', 'a-t'])
    expect(picture(addTab(base, tab, { kind: 'split', cellId: 'a', side: 'right' }, ids()))).toEqual(['a n2'])
    expect(picture(addTab(layout(emptyBody()), tab, { kind: 'layout' }, ids()))).toEqual(['n1'])
    expect(addTab(base, createTab('notes', 'a-t'), { kind: 'cell', cellId: 'a' }, ids())).toBe(base)
  })
})

describe('moveEdge', () => {
  const a = cell('a')
  const b = cell('b')
  const c = cell('c')
  const d = cell('d')

  it('a whole line between its neighbouring lines reweights the two tracks (view state)', () => {
    const base = layout(grid([[a, b], [c, d]], { cols: [500, 500] }))
    const stretch = wholeLine(base, 'columns', 1)
    const out = moveEdge(base, stretch, 100, { sizes: [400, 400] }, ids())
    expect(out.grid.columns.map((t) => t.weight)).toEqual([625, 375])
    expect(layoutStructureEqual(out, base)).toBe(true)
  })

  it('a stretch holding every edge on its line reweights too, though cells cross the line elsewhere', () => {
    // a b
    // c c — a|b is the only edge on its line
    const parted = layout(grid([[a, b], [c, c]], { cols: [500, 500] }))
    const stretch = edgeBetween(parted, 'a', 'b')!
    expect(stretch).toEqual({ axis: 'columns', line: 1, from: 0, to: 1 })
    const out = moveEdge(parted, stretch, 200, { sizes: [400, 400] }, ids())
    expect(picture(out)).toEqual(['a b', 'c c'])
    expect(out.grid.columns.map((t) => t.weight)).toEqual([750, 250])
    expect(layoutStructureEqual(out, parted)).toBe(true)
  })

  it('part of a line splits the line: a new track, the cells crossing it gain a span', () => {
    // a b
    // c d — moving a|b right by 200 of 400 + 400 px leaves c|d where it is
    const base = layout(grid([[a, b], [c, d]], { cols: [500, 500] }))
    const stretch = { ...edgeBetween(base, 'a', 'b')!, to: 1 }
    const out = moveEdge(base, stretch, 200, { sizes: [400, 400] }, ids())
    expect(picture(out)).toEqual(['a a b', 'c d d'])
    expect(out.grid.columns.map((t) => t.weight)).toEqual([500, 250, 250])
    expect(layoutStructureEqual(out, base)).toBe(false)
    expectValid(out)
  })

  it('snaps onto another line within 8px; a part line snaps back onto its own line (no change)', () => {
    // a a b
    // c d d — moving a|b (cols 2) left by 195 of 3 × 200px snaps onto line 1 (c|d)
    const base = layout(grid([[a, a, b], [c, d, d]]))
    const stretch = edgeBetween(base, 'a', 'b')!
    const out = moveEdge(base, stretch, -195, { sizes: [200, 200, 200], minPx: () => 50 }, ids())
    expect(picture(out)).toEqual(['a b', 'c d'])
    expectValid(out)
    // A small move of a line holding only this stretch's edges is a reweight.
    const nudged = moveEdge(base, stretch, 5, { sizes: [200, 200, 200], minPx: () => 50 }, ids())
    expect(layoutStructureEqual(nudged, base)).toBe(true)
    expect(nudged.grid.columns.map((t) => t.weight)).toEqual([1000, 1025, 975])
    // A part line among other edges snaps back onto itself: no change.
    const e = cell('e')
    // a b b
    // c e e — line 1 holds a|b and c|e: a|b alone is part of it.
    const shared = layout(grid([[a, b, b], [c, e, e]]))
    const part = { ...edgeBetween(shared, 'a', 'b')!, to: 1 }
    expect(moveEdge(shared, part, 5, { sizes: [200, 200, 200], minPx: () => 50 }, ids())).toBe(shared)
  })

  it('keeps every cell on either side at its minimum', () => {
    const base = layout(grid([[a, b]]))
    const stretch = edgeBetween(base, 'a', 'b')!
    const out = moveEdge(base, stretch, 1000, { sizes: [400, 400] }, ids())
    // b keeps its 120px: a is 680 of 800.
    expect(out.grid.columns.map((t) => Math.round(t.weight ?? 0))).toEqual([1700, 300])
  })

  it('a fixed track keeps px; a bad stretch or no move changes nothing', () => {
    const base = layout(grid([[a], [b]], { rows: [1000, { px: 200 }] }))
    const stretch = edgeBetween(base, 'a', 'b')!
    const out = moveEdge(base, stretch, -50, { sizes: [500, 200], minPx: () => 64 }, ids())
    expect(out.grid.rows).toEqual([{ id: 'r1', weight: 1000 }, { id: 'r2', px: 250 }])
    expect(moveEdge(base, stretch, 0, { sizes: [500, 200] }, ids())).toBe(base)
    expect(moveEdge(base, { axis: 'rows', line: 5, from: 0, to: 1 }, 10, { sizes: [500, 200] }, ids())).toBe(base)
    expect(moveEdge(base, stretch, 10, { sizes: [500] }, ids())).toBe(base)
  })
})

describe('snapping and the "+" (D26 follow-ups, board BE)', () => {
  const a = cell('a')
  const b = cell('b')
  const c = cell('c')
  const d = cell('d')
  const minPx = () => 40
  // a c
  // a d   — the left column's line at 300px (b below a), the right's at 400px
  // b d
  const staggered = layout({
    ...grid([[a, c], [a, d], [b, d]], { cols: [500, 500], rows: [300, 100, 400] }),
  })
  const rowSizes = [300, 100, 400]

  it('a piece snaps onto a line only other cells lie on (another column\'s), within 8px, and re-joins it', () => {
    // c | d sits on row line 1 (300px); a | b on row line 2 (400px). Drag c | d down by 95px: within 8 of 400.
    const piece = edgeBetween(staggered, 'c', 'd')!
    expect(piece).toEqual({ axis: 'rows', line: 1, from: 1, to: 2 })
    expect(edgeSnap(staggered, piece, 95, { sizes: rowSizes, minPx })).toBe(2)
    expect(edgeSnapLine(staggered, piece, 95, { sizes: rowSizes, minPx })).toBe(2)
    const out = moveEdge(staggered, piece, 95, { sizes: rowSizes, minPx }, ids())
    // One row line again, through both columns: the two pieces meet at a "+".
    expect(picture(out)).toEqual(['a c', 'b d'])
    expect(lineCrossings(out)).toEqual([{ col: 1, row: 1 }])
    expectValid(out)
  })

  it('out of reach it doesn\'t snap: the piece makes a new line where it stops', () => {
    const piece = edgeBetween(staggered, 'c', 'd')!
    expect(edgeSnap(staggered, piece, 60, { sizes: rowSizes, minPx })).toBeNull()
    expect(edgeSnapLine(staggered, piece, 60, { sizes: rowSizes, minPx })).toBeNull()
    expect(moveEdge(staggered, piece, 60, { sizes: rowSizes, minPx }, ids()).grid.rows).toHaveLength(3)
  })

  it('part of a line snaps back onto its own line (no change); the guide only once it has moved', () => {
    const Q = layout(grid([[a, b], [c, d]]))
    const piece = edgeBetween(Q, 'a', 'c')!
    expect(piece).toEqual({ axis: 'rows', line: 1, from: 0, to: 1 })
    expect(moveEdge(Q, piece, 5, { sizes: [400, 400], minPx }, ids())).toBe(Q)
    expect(edgeSnapLine(Q, piece, 5, { sizes: [400, 400], minPx })).toBe(1)
    expect(edgeSnapLine(Q, piece, 0, { sizes: [400, 400], minPx })).toBeNull()
  })

  it('the crossing\'s lines move whole and snap home: a few px off stays put, a real move reweights', () => {
    const Q = layout(grid([[a, b], [c, d]], { cols: [500, 500], rows: [500, 500] }))
    const opts = { sizes: [400, 400], minPx, snapHome: true }
    const upright = wholeLine(Q, 'columns', 1)
    expect(moveEdge(Q, upright, 6, opts, ids())).toBe(Q)
    expect(edgeSnap(Q, upright, 6, opts)).toBe(1)
    const moved = moveEdge(Q, upright, 100, opts, ids())
    expect(moved.grid.columns.map((t) => t.weight)).toEqual([625, 375])
    expect(layoutStructureEqual(moved, Q)).toBe(true)
    // Without snapHome a whole line moves by any amount.
    expect(moveEdge(Q, upright, 6, { sizes: [400, 400], minPx }, ids()).grid.columns.map((t) => t.weight)).toEqual([507.5, 492.5])
  })
})

describe('a Numbers-only (fit) row\'s divider', () => {
  const n1 = spec('n1', [freshNumberTab('num1')])
  const n2 = spec('n2', [freshNumberTab('num2')])
  const l = cell('l')
  // n1 n2
  // l  l
  const body = layout(grid([[n1, n2], [l, l]], { rows: [1000, 1000] }))
  const sized = () => moveEdge(body, wholeLine(body, 'rows', 1), 40, { sizes: [76, 600] }, ids())

  it('dragging its line gives the fit row a height of its own (`fitPx`, view state), its weight kept, no px', () => {
    const out = sized()
    expect(out.grid.rows[0]).toEqual({ id: 'r1', weight: 1000, fitPx: 116 })
    expect(out.grid.rows[1]).toEqual({ id: 'r2', weight: 1000 })
    expect(layoutStructureEqual(out, body)).toBe(true)
    expect(trackSizing(out, 'rows', 0)).toEqual({ kind: 'fixed', px: 116 })
    expect(trackSizing(body, 'rows', 0)).toEqual({ kind: 'fit' })
    // Again from there: from its height, not the drawn size.
    const again = moveEdge(out, wholeLine(out, 'rows', 1), -20, { sizes: [116, 560] }, ids())
    expect(again.grid.rows[0]).toEqual({ id: 'r1', weight: 1000, fitPx: 96 })
  })

  it('its minimum is its fit height, 58px: a press, a jiggle or a drag up leaves a fitting row as it is (cr34 W3)', () => {
    const line = wholeLine(body, 'rows', 1)
    // The row as it fits (58px), the cells' own minimums (no `minPx`).
    const at58 = { sizes: [FIT_ROW_PX, 600] }
    for (const delta of [-16, -1, 0]) expect(moveEdge(body, line, delta, at58, ids())).toBe(body)
    expect(moveEdge(body, line, 1, at58, ids()).grid.rows[0]).toEqual({ id: 'r1', weight: 1000, fitPx: 59 })
    expect(moveEdge(body, line, 16, at58, ids()).grid.rows[0]).toEqual({ id: 'r1', weight: 1000, fitPx: 74 })
    // Given a height, it comes back down to 58px and no further.
    const tall = moveEdge(body, line, 16, at58, ids())
    expect(moveEdge(tall, wholeLine(tall, 'rows', 1), -100, { sizes: [74, 584] }, ids()).grid.rows[0]).toEqual({ id: 'r1', weight: 1000, fitPx: 58 })
    // Drawn a fraction under 58px (a zoomed page): the clamp never moves the line against the drag.
    const short = { sizes: [57.6, 600] }
    for (const delta of [-16, -1, 0]) expect(moveEdge(body, line, delta, short, ids())).toBe(body)
    expect(edgeSnap(body, line, -16, short)).toBeNull()
  })

  it('a cell already under its minimum keeps its size: a drag that would shrink it holds, one that grows it moves from where it is', () => {
    // A 40px band holding a list (minimum 112px) over a list.
    const band = layout(grid([[l], [cell('m')]], { rows: [{ px: 40 }, 1000] }))
    const line = wholeLine(band, 'rows', 1)
    expect(moveEdge(band, line, -10, { sizes: [40, 600] }, ids())).toBe(band)
    expect(moveEdge(band, line, 10, { sizes: [40, 600] }, ids()).grid.rows[0]).toEqual({ id: 'r1', px: 50 })
  })

  it('clearing its height lets it fit again', () => {
    const cleared = withoutTrackFitPx(sized(), 'r1')
    expect(cleared.grid.rows[0]).toEqual({ id: 'r1', weight: 1000 })
    expect(trackSizing(cleared, 'rows', 0)).toEqual({ kind: 'fit' })
    expect(withoutTrackFitPx(cleared, 'r1')).toBe(cleared)
  })

  it('a split’s halves don’t inherit it: two weighted halves, never two tiny fixed rows', () => {
    const { layout: split } = splitCell(sized(), 'n1', 'bottom', ids())
    expect(split.grid.rows).toHaveLength(3)
    expect(split.grid.rows.slice(0, 2).map((t) => [t.weight, t.px, t.fitPx])).toEqual([[500, undefined, undefined], [500, undefined, undefined]])
    expect(trackSizing(split, 'rows', 1).kind).toBe('weighted')
  })

  it('a row that stops being Numbers-only ignores it: weighted by its own weight; Numbers-only again, its height is back', () => {
    const out = sized()
    const list = replaceTab(out, 'num1-w', createTab('notes', 'num1-w'))
    expect(list.grid.rows[0]).toEqual({ id: 'r1', weight: 1000, fitPx: 116 })
    expect(trackSizing(list, 'rows', 0)).toEqual({ kind: 'weighted', weight: 1000 })
    const joined = addTab(out, createTab('notes', 'x1'), { kind: 'cell', cellId: 'n2' }, ids())
    expect(trackSizing(joined, 'rows', 0)).toEqual({ kind: 'weighted', weight: 1000 })
    expect(trackSizing(replaceTab(list, 'num1-w', freshNumberTab('num1')), 'rows', 0)).toEqual({ kind: 'fixed', px: 116 })
  })

  it('draws its cells at their small face while it fits, collapsed too; given a height, by their size', () => {
    expect(rowDrawsFitFaces(body, 0)).toBe(true)
    expect(rowDrawsFitFaces(setTrackCollapsed(body, 'r1', true), 0)).toBe(true)
    expect(rowDrawsFitFaces(setTrackCollapsed(sized(), 'r1', true), 0)).toBe(true)
    expect(rowDrawsFitFaces(sized(), 0)).toBe(false)
    expect(rowDrawsFitFaces(body, 1)).toBe(false)
    expect(rowDrawsFitFaces(setTrackCollapsed(body, 'r2', true), 1)).toBe(false)
  })

  it('a former band (a px row) of Numbers keeps its px: a drag sizes the px, no fitPx', () => {
    const band = layout(grid([[n1, n2], [l, l]], { rows: [{ px: 90 }, 1000] }))
    const out = moveEdge(band, wholeLine(band, 'rows', 1), 30, { sizes: [90, 600] }, ids())
    expect(out.grid.rows[0]).toEqual({ id: 'r1', px: 120 })
  })

  it('copySizes carries it as a size: onto the same tracks, and onto the same row among changed ones (set or cleared)', () => {
    const out = sized()
    expect(copySizes(body, out, ['rows']).grid.rows[0]).toEqual({ id: 'r1', weight: 1000, fitPx: 116 })
    // The source has a row the target hasn't (an unsaved insert): r1 is the same track in both.
    const inserted = insertTrack(out, 'bottom', ids()).layout
    expect(copySizes(body, inserted, ['rows']).grid.rows[0]).toEqual({ id: 'r1', weight: 1000, fitPx: 116 })
    expect(copySizes(out, withoutTrackFitPx(inserted, 'r1'), ['rows']).grid.rows[0]).toEqual({ id: 'r1', weight: 1000 })
  })
})

describe('only the dragged line moves (J14)', () => {
  const n1 = spec('n1', [freshNumberTab('num1')])
  const n2 = spec('n2', [freshNumberTab('num2')])
  const a = cell('a')
  const b = cell('b')
  const minPx = () => 40

  /**
   * The rows as the grid draws them in `total` px (no gaps): a fixed track
   * its px, a fit one `fit` px (its content), the rest shared by weight.
   */
  function drawn(body: LayoutBody, total: number, fit = 76): number[] {
    const sizings = body.grid.rows.map((_, i) => trackSizing(body, 'rows', i))
    const settled = sizings.map((s) => (s.kind === 'fixed' ? s.px : s.kind === 'fit' ? fit : null))
    const free = total - settled.reduce<number>((sum, px) => sum + (px ?? 0), 0)
    const weights = sizings.reduce((sum, s) => sum + (s.kind === 'weighted' ? s.weight : 0), 0)
    return sizings.map((s, i) => settled[i] ?? (s.kind === 'weighted' ? (s.weight / weights) * free : 0))
  }

  // a  a
  // n1 n2  — a fit row between two weighted rows, 300 + 76 + 300 px
  const sandwich = layout(grid([[a, a], [n1, n2], [b, b]], { rows: [1000, 1000, 1000] }))
  const sizes = drawn(sandwich, 676)

  it('a fit row\'s bottom line: the row below gives the px, the row above keeps its size', () => {
    expect(sizes).toEqual([300, 76, 300])
    const out = moveEdge(sandwich, wholeLine(sandwich, 'rows', 2), 60, { sizes, minPx }, ids())
    expect(out.grid.rows[1]).toEqual({ id: 'r2', weight: 1000, fitPx: 136 })
    expect(out.grid.rows[0]).toEqual({ id: 'r1', weight: 1000 })
    expect(drawn(out, 676).map(Math.round)).toEqual([300, 136, 240])
    // Back up: from those sizes, the same line only.
    const back = moveEdge(out, wholeLine(out, 'rows', 2), -100, { sizes: drawn(out, 676), minPx }, ids())
    // Clamped at the fit row's minimum (40px here).
    expect(drawn(back, 676).map(Math.round)).toEqual([300, 40, 336])
  })

  it('a fit row\'s top line: the row above gives the px, the row below keeps its size', () => {
    const out = moveEdge(sandwich, wholeLine(sandwich, 'rows', 1), -60, { sizes, minPx }, ids())
    expect(out.grid.rows[1]?.fitPx).toBe(136)
    expect(out.grid.rows[2]).toEqual({ id: 'r3', weight: 1000 })
    expect(drawn(out, 676).map(Math.round)).toEqual([240, 136, 300])
  })

  it('a fixed (px) row between weighted rows: either line moves alone', () => {
    const fixed = layout(grid([[a], [cell('f')], [b]], { rows: [600, { px: 160 }, 400] }))
    const s = drawn(fixed, 760)
    expect(s).toEqual([360, 160, 240])
    const down = moveEdge(fixed, wholeLine(fixed, 'rows', 2), 50, { sizes: s, minPx }, ids())
    expect(down.grid.rows[1]).toEqual({ id: 'r2', px: 210 })
    expect(drawn(down, 760).map(Math.round)).toEqual([360, 210, 190])
    const up = moveEdge(fixed, wholeLine(fixed, 'rows', 1), -50, { sizes: s, minPx }, ids())
    expect(drawn(up, 760).map(Math.round)).toEqual([310, 210, 240])
  })

  it('a fixed column beside weighted ones: the same on the other axis', () => {
    const cols = layout(grid([[a, cell('f'), b, cell('c')]], { cols: [1000, { px: 200 }, 1000, 1000] }))
    const s = [300, 200, 300, 300]
    const out = moveEdge(cols, wholeLine(cols, 'columns', 2), 90, { sizes: s, minPx }, ids())
    expect(out.grid.columns[1]).toEqual({ id: 'c2', px: 290 })
    const weights = out.grid.columns.map((t) => t.weight ?? 0)
    const free = 1100 - 290
    const total = (weights[0] ?? 0) + (weights[2] ?? 0) + (weights[3] ?? 0)
    expect([weights[0], weights[2], weights[3]].map((w) => Math.round(((w ?? 0) / total) * free))).toEqual([300, 210, 300])
  })

  it('two weighted tracks keep their summed weight: the other lines stay (unchanged behaviour)', () => {
    const three = layout(grid([[a], [b], [cell('c')]], { rows: [1000, 1000, 1000] }))
    const out = moveEdge(three, wholeLine(three, 'rows', 1), 60, { sizes: [200, 200, 200], minPx }, ids())
    expect(out.grid.rows.map((t) => t.weight)).toEqual([1300, 700, 1000])
  })

  it('a crossing\'s level line beside a fit row (a whole line with snapHome) moves alone too', () => {
    // a  c
    // n1 n2
    // b  d   — "+" crossings on both row lines
    const quad = layout(grid([[a, cell('c')], [n1, n2], [b, cell('d')]], { cols: [500, 500], rows: [1000, 1000, 1000] }))
    const out = moveEdge(quad, wholeLine(quad, 'rows', 2), 40, { sizes, minPx, snapHome: true }, ids())
    expect(drawn(out, 676).map(Math.round)).toEqual([300, 116, 260])
  })

  it('a double-click clearing the fit row\'s height: the row across the line takes it back (`withRowDrawnAt`)', () => {
    const given = moveEdge(sandwich, wholeLine(sandwich, 'rows', 2), 60, { sizes, minPx }, ids())
    const before = drawn(given, 676)
    const cleared = withoutTrackFitPx(given, 'r2')
    // Unaided, the free space would split among both weighted rows.
    expect(cleared.grid.rows.map((t) => t.weight)).toEqual([1000, 1000, 800])
    expect(drawn(cleared, 676).map(Math.round)).toEqual([333, 76, 267])
    const fixed = withRowDrawnAt(cleared, 2, (before[2] ?? 0) + (before[1] ?? 0) - 76, before)
    expect(drawn(fixed, 676).map(Math.round)).toEqual([300, 76, 300])
    // Nothing to re-weight: a fit or fixed track, or sizes that don't match.
    expect(withRowDrawnAt(cleared, 1, 100, before)).toBe(cleared)
    expect(withRowDrawnAt(cleared, 2, 300, [1, 2])).toBe(cleared)
  })
})

describe('a track held at its minimum: the divider still follows the pointer, no other line moves (cr34 W7)', () => {
  const a = cell('a')
  const b = cell('b')
  const c = cell('c')
  const n1 = spec('n1', [freshNumberTab('num1')])
  const WIDE = 2120
  /** The axis's tracks as the grid draws them in `total` px (no gaps), each cell at least its own minimum. */
  const drawn = (body: LayoutBody, axis: 'columns' | 'rows', total: number) => tableTrackSizes(body, axis, total, 0)
  /** Where each inner line is drawn. */
  const lines = (sizes: readonly number[]) => sizes.slice(0, -1).map((_, i) => sizes.slice(0, i + 1).reduce((sum, s) => sum + s, 0))

  // a | b | c — a's weight is next to nothing: it is drawn at its 120px minimum, not by its weight.
  const held = layout(grid([[a, b, c]], { cols: [1, 1000, 1000] }))
  const sizes = drawn(held, 'columns', WIDE)

  it('the fixture: the first column is held up by its minimum', () => {
    expect(sizes).toEqual([120, 1000, 1000])
    expect((WIDE * 1) / 2001).toBeLessThan(2)
  })

  it('a step of the line beside it moves that line by the step, and the far line stays', () => {
    const out = moveEdge(held, wholeLine(held, 'columns', 1), 16, { sizes }, ids())
    expect(layoutStructureEqual(out, held)).toBe(true)
    const after = drawn(out, 'columns', WIDE)
    expect(lines(after)[0]).toBeCloseTo(136, 6)
    expect(lines(after)[1]).toBeCloseTo(1120, 6)
    // The weights now say what is drawn: the next step starts from tracks drawn by their weights.
    const total = out.grid.columns.reduce((sum, t) => sum + (t.weight ?? 0), 0)
    expect(total).toBeCloseTo(2001, 6)
    expect(out.grid.columns.map((t) => ((t.weight ?? 0) / total) * WIDE)).toEqual(after.map((s) => expect.closeTo(s, 6)))
  })

  it('a step of the far line: the held column keeps its 120px, only that line moves', () => {
    const out = moveEdge(held, wholeLine(held, 'columns', 2), -40, { sizes }, ids())
    const after = drawn(out, 'columns', WIDE)
    expect(lines(after)[0]).toBeCloseTo(120, 6)
    expect(lines(after)[1]).toBeCloseTo(1080, 6)
  })

  it('beside a fit row: the weighted row gives the px, a row held at its minimum elsewhere stays', () => {
    // a  — weight next to nothing: held at 112px
    // n1 — a fit row (58px)
    // b
    // c
    const rows = layout(grid([[a], [n1], [b], [c]], { rows: [1, 1000, 1000, 1000] }))
    const before = tableTrackSizes(rows, 'rows', 1170, 0)
    expect(before).toEqual([112, 58, 500, 500])
    const out = moveEdge(rows, wholeLine(rows, 'rows', 2), 30, { sizes: before }, ids())
    expect(out.grid.rows[1]?.fitPx).toBe(88)
    const after = tableTrackSizes(out, 'rows', 1170, 0)
    expect(after.map((s) => Math.round(s * 1000) / 1000)).toEqual([112, 88, 470, 500])
  })

  it('a double-click clearing a fit row’s height (`withRowDrawnAt`): a row held at its minimum elsewhere stays too', () => {
    const rows = layout(grid([[a], [n1], [b], [c]], { rows: [1, { weight: 1000, fitPx: 88 }, 1000, 1000] }))
    const before = tableTrackSizes(rows, 'rows', 1170, 0)
    expect(before).toEqual([112, 88, 485, 485])
    const cleared = withoutTrackFitPx(rows, 'r2')
    // The row below the fit row takes the 30px back.
    const out = withRowDrawnAt(cleared, 2, 485 + 88 - 58, before)
    expect(tableTrackSizes(out, 'rows', 1170, 0).map((s) => Math.round(s * 1000) / 1000)).toEqual([112, 58, 515, 485])
  })

  it('tracks drawn by their weights are left alone: only the pair changes, exactly', () => {
    const three = layout(grid([[a, b, c]], { cols: [1000, 1000, 1000] }))
    // As a browser reports them: a hair off thirds.
    const out = moveEdge(three, wholeLine(three, 'columns', 1), 60, { sizes: [333.328, 333.344, 333.328] }, ids())
    expect(out.grid.columns[2]).toBe(three.grid.columns[2])
    expect((out.grid.columns[0]?.weight ?? 0) + (out.grid.columns[1]?.weight ?? 0)).toBe(2000)
  })
})

describe('a line’s place counts the gaps between tracks (cr34 W8)', () => {
  const [a, b, c, d, x, y] = ['a', 'b', 'c', 'd', 'x', 'y'].map((id) => cell(id)) as [CellSpec, CellSpec, CellSpec, CellSpec, CellSpec, CellSpec]
  const GAP = 6
  /** The axis's tracks as the grid draws them in the room `sizes` took (their sum and the gaps between them). */
  function redrawn(body: LayoutBody, axis: 'columns' | 'rows', sizes: readonly number[]): number[] {
    const room = sizes.reduce((sum, s) => sum + s, 0) + (sizes.length - 1) * GAP
    return tableTrackSizes(body, axis, room, GAP).map((s) => Math.round(s * 1000) / 1000)
  }

  it('part of a line made a new line in the track beside it: the gutter comes out of that track, the rest of the line stays', () => {
    // a c x
    // b c y — a|b is one part of the level line (x|y the other). Rows 300px each, drawn 6px apart.
    const body = layout(grid([[a, c, x], [b, c, y]], { rows: [1000, 1000] }))
    const sizes = [300, 300]
    const part = edgeBetween(body, 'a', 'b')!
    expect(part).toEqual({ axis: 'rows', line: 1, from: 0, to: 1 })
    // The pointer went 100px down: a is 400px high, its new line's gutter under it, then b.
    const out = moveEdge(body, part, 100, { sizes, gap: GAP }, ids())
    expect(picture(out)).toEqual(['a c x', 'a c y', 'b c y'])
    expect(redrawn(out, 'rows', sizes)).toEqual([300, 94, 200])
    expectValid(out)
    // Without the gap in the count the new gutter comes out of every row: x|y's line is pulled up 3px, a|b's drawn short of the pointer.
    expect(redrawn(moveEdge(body, part, 100, { sizes }, ids()), 'rows', sizes)).toEqual([297, 99, 198])
  })

  it('part of a line moved across another line lands where the pointer is; the crossed line stays, the line it left gives its gutter back', () => {
    // a a b
    // c d d — a|b on the second upright line, c|d on the first. Columns 400px each.
    const body = layout(grid([[a, a, b], [c, d, d]], { cols: [1000, 1000, 1000] }))
    const sizes = [400, 400, 400]
    const part = edgeBetween(body, 'a', 'b')!
    expect(part).toEqual({ axis: 'columns', line: 2, from: 0, to: 1 })
    // 556px left: over the middle track and c|d's gutter, 150px into the first track.
    const out = moveEdge(body, part, -556, { sizes, gap: GAP }, ids())
    expect(picture(out)).toEqual(['a b b', 'c c d'])
    // a is 250px, then its gutter, then b; c|d's line is still 400px in; the two last tracks are one, with their gutter.
    expect(redrawn(out, 'columns', sizes)).toEqual([250, 144, 806])
    expectValid(out)
    // Without the gap: a line 6px ahead of the pointer, and c|d's line moved.
    expect(redrawn(moveEdge(body, part, -556, { sizes }, ids()), 'columns', sizes)).not.toEqual([250, 144, 806])
  })

  it('a piece snapped onto another line: the line it left gives its gutter back, fixed tracks and all', () => {
    // a c
    // a d — the left column's line under the second row, the right's under the first; the middle row fixed (100px)
    // b d
    const body = layout(grid([[a, c], [a, d], [b, d]], { rows: [300, { px: 100 }, 400] }))
    const sizes = [300, 100, 400]
    const piece = edgeBetween(body, 'c', 'd')!
    // Drawn 6px apart the two lines are 106px apart: 100px down is within 8px of the other, 95px is not.
    expect(edgeSnap(body, piece, 100, { sizes, gap: GAP })).toBe(2)
    expect(edgeSnap(body, piece, 95, { sizes, gap: GAP })).toBeNull()
    expect(edgeSnap(body, piece, 95, { sizes })).toBe(2)
    const out = moveEdge(body, piece, 100, { sizes, gap: GAP }, ids())
    expect(picture(out)).toEqual(['a c', 'b d'])
    expect(redrawn(out, 'rows', sizes)).toEqual([406, 400])
  })

  it('the minimum counts a cell’s whole width, gaps and all', () => {
    // a a b
    // c d d — a spans two 200px tracks and the gutter between them: 406px. It may shrink to 120px.
    const body = layout(grid([[a, a, b], [c, d, d]], { cols: [1000, 1000, 2000] }))
    const sizes = [200, 200, 400]
    const out = moveEdge(body, edgeBetween(body, 'a', 'b')!, -500, { sizes, gap: GAP }, ids())
    expect(picture(out)).toEqual(['a b b', 'c c d'])
    expect(redrawn(out, 'columns', sizes)).toEqual([120, 74, 606])
  })

  it('a whole line between its two neighbours moves the same with or without the gap', () => {
    const body = layout(grid([[a, b], [x, y]], { cols: [500, 500] }))
    const line = wholeLine(body, 'columns', 1)
    expect(moveEdge(body, line, 100, { sizes: [400, 400], gap: GAP }, ids())).toEqual(moveEdge(body, line, 100, { sizes: [400, 400] }, ids()))
  })

  it('a double-click on part of a line evens its own cells exactly (`evenStretchDelta`)', () => {
    // a a b
    // c d d — a spans two tracks, b one: even is 303px each side of the new gutter.
    const body = layout(grid([[a, a, b], [c, d, d]]))
    const sizes = [200, 200, 200]
    const part = edgeBetween(body, 'a', 'b')!
    const delta = evenStretchDelta(body, part, sizes, GAP)
    expect(delta).toBe(-103)
    const out = moveEdge(body, part, delta ?? 0, { sizes, gap: GAP }, ids())
    // a: 200 + 6 + 97; b: the rest, 97 + 6 + 200 (the line it left is no edge any more: one track).
    expect(picture(out)).toEqual(['a a b', 'c d d'])
    expect(redrawn(out, 'columns', sizes)).toEqual([200, 97, 303])
  })
})

describe('evenStretchDelta (a divider double-click)', () => {
  it('part of a line goes midway between its own cells; a whole line has none', () => {
    const [a, b, e, c, d] = ['a', 'b', 'e', 'c', 'd'].map((id) => cell(id)) as [CellSpec, CellSpec, CellSpec, CellSpec, CellSpec]
    const body = layout(grid([[a, b], [e, e], [c, d]], { cols: [600, 400] }))
    const ab = edgeBetween(body, 'a', 'b')!
    expect(evenStretchDelta(body, ab, [600, 400])).toBe(-100)
    const moved = moveEdge(body, ab, -100, { sizes: [600, 400] }, ids())
    expect(picture(moved)).toEqual(['a b b', 'e e e', 'c c d'])
    expect(evenStretchDelta(body, ab, [600])).toBeNull()
    const whole = layout(grid([[a, b]]))
    expect(evenStretchDelta(whole, edgeBetween(whole, 'a', 'b')!, [500, 500])).toBeNull()
  })
})

describe('view state, config and sizes', () => {
  const a = cell('a', ['t1', 't2'])
  const b = cell('b')
  const base = layout(grid([[a], [b]]))

  it('collapses a row track; a cell is collapsed when every row track it covers is', () => {
    const out = setTrackCollapsed(base, 'r1', true)
    expect(out.grid.rows[0]).toEqual({ id: 'r1', weight: 1000, collapsed: true })
    expect(isCellCollapsed(out, 'a')).toBe(true)
    expect(isCellCollapsed(out, 'b')).toBe(false)
    expect(setTrackCollapsed(out, 'r1', true)).toBe(out)
    expect(setTrackCollapsed(base, 'zz', true)).toBe(base)
    expect(setTrackCollapsed(out, 'r1', false).grid.rows[0]).toEqual({ id: 'r1', weight: 1000 })
  })

  it('collapses a column track as a row’s, by id; its expand expands a column it leaves with nothing to expand it', () => {
    const p = cell('p')
    const q = cell('q')
    const s = cell('s')
    const side = layout(grid([[p, q], [p, s]]))
    const out = setTrackCollapsed(side, 'c2', true)
    expect(out.grid.columns[1]).toEqual({ id: 'c2', weight: 1000, collapsed: true })
    expect(out.grid.rows).toEqual(side.grid.rows)
    expect(setTrackCollapsed(out, 'c2', true)).toBe(out)
    expect(setTrackCollapsed(out, 'c2', false).grid.columns[1]).toEqual({ id: 'c2', weight: 1000 })
    // Both columns folded under a cell spanning them; expanding one leaves the other no cell lying only in folded columns.
    const wide = cell('w')
    const spanned = layout(grid([[wide, wide], [p, q]]))
    const both = setTrackCollapsed(setTrackCollapsed(spanned, 'c1', true), 'c2', true)
    expect(both.grid.columns.every((t) => t.collapsed === true)).toBe(true)
    const back = setTrackCollapsed(both, 'c1', false)
    expect(back.grid.columns.map((t) => t.collapsed === true)).toEqual([false, true])
    const lone = setTrackCollapsed(setTrackCollapsed(layout(grid([[wide, wide], [p, cell('e', [])]])), 'c1', true), 'c2', true)
    expect(setTrackCollapsed(lone, 'c1', false).grid.columns.some((t) => t.collapsed === true)).toBe(false)
  })

  it('a collapsed column is a strip’s width and a cell lying only in it that wide; a split beside it in the column expands it', () => {
    const p = cell('p')
    const q = cell('q')
    const folded = layout(grid([[p, q]], { cols: [1000, { weight: 1000, collapsed: true }] }))
    expect(trackSizing(folded, 'columns', 1)).toEqual({ kind: 'collapsed' })
    expect(cellMinPx(folded, folded.cells[1]!, 'columns')).toBe(34)
    expect(tableTrackSizes(folded, 'columns', 1006, 6)).toEqual([966, 34])
    // A new cell under q would lie in the folded column: it expands.
    const split = splitCell(folded, 'q', 'bottom', ids())
    expect(split.layout.grid.columns.some((t) => t.collapsed === true)).toBe(false)
    // A split beside p leaves q's column folded.
    const beside = splitCell(folded, 'p', 'right', ids())
    expect(beside.layout.grid.columns.at(-1)?.collapsed).toBe(true)
    expectValid(beside.layout)
  })

  it('normalizeGrid expands a collapsed column nothing can expand: its widget closed or moved away', () => {
    const p = cell('p')
    const q = cell('q')
    const folded = layout(grid([[p, q]], { cols: [1000, { weight: 1000, collapsed: true }] }))
    expect(orphanCollapsedTracks(folded, 'columns')).toEqual([])
    const closed = closeCell(folded, 'q')
    expect(closed.grid.columns.some((t) => t.collapsed === true)).toBe(false)
    const emptied = removeTabKeepCell(folded, 'q-t')
    expect(emptied.grid.columns.some((t) => t.collapsed === true)).toBe(false)
    expectValid(emptied)
  })

  it('sets the active tab; batched track sizes in their own unit; ignores bad sizes', () => {
    expect(setActiveTab(base, 't2').cells[0]?.activeTabId).toBe('t2')
    expect(setActiveTab(base, 't1')).toBe(base)
    const fixed = layout(grid([[a], [b]], { rows: [1000, { px: 160 }] }))
    const out = setTrackSizes(fixed, { r1: 700, r2: 199.6, c1: -1, zz: 5 })
    expect(out.grid.rows).toEqual([{ id: 'r1', weight: 700 }, { id: 'r2', px: 200 }])
    expect(setTrackSizes(fixed, { r1: 1000 })).toBe(fixed)
    expect(trackAxes(fixed, ['r2', 'c1'])).toEqual(['columns', 'rows'])
  })

  it('copies an axis’s sizes only where both have the same tracks', () => {
    const sized = setTrackSizes(base, { r1: 300, r2: 700, c1: 50 })
    const split = splitCell(base, 'a', 'right', ids()).layout
    const out = copySizes(split, sized, 'all')
    expect(out.grid.rows.map((t) => t.weight)).toEqual([300, 700])
    expect(out.grid.columns.map((t) => t.weight)).toEqual([500, 500])
    expect(copySizes(sized, sized, 'all')).toBe(sized)
  })

  it('patches a tab’s config / view state only for its kind; replaces a tab in place', () => {
    const cal = createTab('calendar', 'k')
    const withCal = layout(grid([[spec('a', [cal])]]))
    const patched = patchTabViewState(withCal, 'k', 'calendar', { view: 'month' })
    expect(getTab(patched, 'k')?.viewState).toEqual({ view: 'month' })
    expect(patchTabViewState(withCal, 'k', 'lens', { zoom: 'lines' })).toBe(withCal)
    expect(getTab(patchTabConfig(withCal, 'k', 'calendar', { dateTypes: { due: false, followup: true, plan: false } }), 'k')?.config).toEqual({ dateTypes: { due: false, followup: true, plan: false } })
    const swapped = replaceTab(base, 't1', createTab('calendar', 't1'))
    expect(getTab(swapped, 't1')?.kind).toBe('calendar')
    expect(replaceTab(base, 't1', createTab('calendar', 'b-t'))).toBe(base)
  })

  it('counts the tabs showing a list', () => {
    const lens: LayoutTab = { id: 'l', kind: 'lens', config: { listDefinitionId: 7 } }
    const other: LayoutTab = { id: 'o', kind: 'lens', config: { listDefinitionId: 7 } }
    const notes: LayoutTab = { id: 'n', kind: 'notes', config: {} }
    const body = layout(grid([[spec('a', [lens, other, notes])]]))
    expect(countListTabs(body, 7)).toBe(2)
    expect(countListTabs(body, 8)).toBe(0)
    expect(countListTabs(body, 7, new Set(['o']))).toBe(1)
  })
})

describe('queries and the structure key', () => {
  const a = cell('a', ['t1'])
  const b = cell('b', ['t2'])
  const base = layout(grid([[a, b]]))

  it('finds tabs and cells; every id is in layoutIds', () => {
    expect(findTab(base, 't2')).toEqual({ cellId: 'b', cellIdx: 1, tabIdx: 0 })
    expect(panelOfTab(base, 't2')?.id).toBe('b')
    expect([...layoutIds(base)].sort()).toEqual(['a', 'b', 'c1', 'c2', 'r1', 't1', 't2'])
  })

  it('ignores view state (sizes, collapse, active tab) but sees tracks, areas and tabs', () => {
    expect(layoutStructureEqual(base, setTrackSizes(base, { c1: 10 }))).toBe(true)
    expect(layoutStructureEqual(base, setTrackCollapsed(base, 'r1', true))).toBe(true)
    expect(layoutStructureEqual(base, mergeCells(base, 'a', 'b'))).toBe(false)
    expect(layoutStructureKey(base)).toBe(layoutStructureKey({ ...base, cells: [...base.cells] }))
  })
})

describe('random op sequences keep the table valid', () => {
  /** A deterministic generator (mulberry32). */
  function rng(seed: number): () => number {
    let s = seed >>> 0
    return () => {
      s = (s + 0x6d2b79f5) >>> 0
      let t = s
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  const SIDES: Side[] = ['left', 'top', 'right', 'bottom']
  const STEPS = 150
  /** The gap between tracks, as the view draws them. */
  const GAP = 6
  /** How many seeds run: 40 by default; `LAYOUT_FUZZ_SEEDS=3000 npx vitest run <this file> -t "random op"` for a long run. */
  const SEED_COUNT = Math.max(1, Number(process.env.LAYOUT_FUZZ_SEEDS) || 40)

  /** The tables a run starts from: one cell, a fixed (former band) row, a Numbers row, a fixed column. */
  function start(seed: number): WorkspaceLayout {
    const number = (id: string) => spec(id, [freshNumberTab(`${id}-t`)], { activeTabId: numberWidgetId(`${id}-t`) })
    switch (seed % 4) {
      case 1: return layout(grid([[cell('band'), cell('band')], [cell('sa'), cell('sb')]], { rows: [{ px: 160 }, 1000] }))
      case 2: return layout(grid([[number('sn1'), number('sn2')], [cell('sa'), cell('sa')]]))
      case 3: return layout(grid([[cell('sa'), cell('sf'), cell('sb')]], { cols: [1000, { px: 200 }, 1000] }))
      default: return layout(grid([[cell('start', ['x0'])]]))
    }
  }

  /** The axis's tracks as the view draws them: room for every cell's minimum and then some, a fit row at its 58px. */
  function drawnSizes(body: LayoutBody, axis: GridAxis): number[] {
    return tableTrackSizes(body, axis, body.grid[axis].length * 260 + 400, GAP)
  }

  /** Where each line of the axis is drawn (the start of the track after it; the gaps counted). */
  function linePositions(sizes: readonly number[]): number[] {
    const pos = [0]
    for (const s of sizes) pos.push((pos.at(-1) ?? 0) + s + GAP)
    return pos
  }

  /** The dividers the view draws: none beside a collapsed row; beside a Numbers-only row, the whole line. */
  function viewStretches(body: LayoutBody): EdgeStretch[] {
    const rowMoves = (line: number) => [line - 1, line].every((t) => trackSizing(body, 'rows', t).kind !== 'collapsed')
    const fitBeside = (line: number) => [line - 1, line].some((t) => body.grid.rows[t]?.collapsed !== true && isFitTrack(body, t))
    return edgeStretches(body)
      .filter((s) => s.axis === 'columns' || rowMoves(s.line))
      .map((s) => (s.axis === 'rows' && fitBeside(s.line) ? wholeLine(body, 'rows', s.line) : s))
  }

  /**
   * A resize that changed no structure moved only its own line (cr34 W7),
   * and never against the drag (W3): every other line is drawn where it
   * was — within a px, the rounding of a fixed track's px.
   */
  function expectOnlyLineMoved(before: LayoutBody, after: LayoutBody, axis: GridAxis, line: number, delta: number): void {
    const was = linePositions(drawnSizes(before, axis))
    const now = linePositions(drawnSizes(after, axis))
    for (let j = 0; j < was.length; j++) {
      if (j === line) continue
      expect(Math.abs((now[j] ?? 0) - (was[j] ?? 0)), `line ${j} of ${axis} moved with line ${line}`).toBeLessThanOrEqual(1.01)
    }
    const moved = (now[line] ?? 0) - (was[line] ?? 0)
    expect(moved * Math.sign(delta), `line ${line} of ${axis} moved against the drag`).toBeGreaterThanOrEqual(-0.51)
    expect(Math.abs(moved), `line ${line} of ${axis} moved further than the drag`).toBeLessThanOrEqual(Math.abs(delta) + 0.51)
  }

  /** What holds of every table, beyond the tiling: its view state is sound. */
  function expectSoundViewState(body: LayoutBody): void {
    // No collapsed row without a filled cell that can expand it (cr34 M8, W4).
    expect(orphanCollapsedTracks(body, 'rows')).toEqual([])
    for (const t of body.grid.columns) expect(t.collapsed === undefined && t.fitPx === undefined).toBe(true)
    for (const t of [...body.grid.columns, ...body.grid.rows]) {
      if (t.px != null) expect(Number.isInteger(t.px) && t.px >= 1).toBe(true)
      else expect(Number.isFinite(t.weight) && (t.weight ?? 0) > 0).toBe(true)
      if (t.fitPx != null) expect(Number.isInteger(t.fitPx) && t.fitPx >= 1).toBe(true)
    }
    for (const c of body.cells) {
      if (c.tabs.length === 0) expect(c.activeTabId).toBeUndefined()
      else expect(c.tabs.some((t) => t.id === c.activeTabId)).toBe(true)
    }
  }

  for (let seed = 1; seed <= SEED_COUNT; seed++) {
    it(`seed ${seed}`, () => {
      const rand = rng(seed)
      const pick = <T,>(xs: readonly T[]): T | undefined => xs[Math.floor(rand() * xs.length)]
      const genId = ids(`s${seed}-`)
      let tabN = 0
      /** A new tab: mostly Notes, a Number one time in four (fit rows), now and then a chart (a glance cell). */
      const newTab = (): LayoutTab => {
        const r = rand()
        const id = `x${++tabN}`
        return createTab(r < 0.65 ? 'notes' : r < 0.9 ? 'numbers' : 'breakdown', id, { numberItemId: `${id}-n` })
      }
      let body: WorkspaceLayout = start(seed)
      for (let step = 0; step < STEPS; step++) {
        const cellIds = body.cells.map((c) => c.id)
        const filledIds = body.cells.filter((c) => c.tabs.length > 0).map((c) => c.id)
        const tabIds = body.cells.flatMap((c) => c.tabs.map((t) => t.id))
        const target = (): LayoutDropTarget => {
          const r = rand()
          const id = pick(cellIds) ?? 'none'
          if (r < 0.4) return { kind: 'split', cellId: id, side: pick(SIDES) ?? 'right' }
          if (r < 0.6) return { kind: 'insert', edge: pick(SIDES) ?? 'right' }
          if (r < 0.9) return { kind: 'cell', cellId: id, index: Math.floor(rand() * 3) }
          return { kind: 'layout' }
        }
        const minPx = (c: LayoutCell, axis: GridAxis) => cellMinPx(body, c, axis)
        /** A drag's distance: a key step, a jiggle, or a long drag either way. */
        const delta = (): number => {
          const r = rand()
          if (r < 0.2) return rand() < 0.5 ? 16 : -16
          if (r < 0.3) return rand() < 0.5 ? 1 : -1
          return Math.round((rand() - 0.5) * 900)
        }
        const op = Math.floor(rand() * 19)
        const before = body
        let added: string | null = null
        let made: string | null = null
        switch (op) {
          case 0: {
            const out = splitCell(body, pick(cellIds) ?? '', pick(SIDES) ?? 'right', genId)
            body = out.layout
            made = out.cellId
            break
          }
          case 1: {
            const out = insertTrack(body, pick(SIDES) ?? 'top', genId)
            body = out.layout
            made = out.cellId
            break
          }
          case 2: body = mergeCells(body, pick(cellIds) ?? '', pick(cellIds) ?? ''); break
          case 3: body = closeCell(body, pick(cellIds) ?? ''); break
          case 4: body = moveTab(body, pick(tabIds) ?? '', target(), genId); break
          case 5: body = movePanel(body, pick(cellIds) ?? '', target(), genId); break
          case 6: {
            const tab = newTab()
            body = addTab(body, tab, target(), genId)
            if (body !== before) added = tab.id
            break
          }
          case 7: {
            // A divider, as the view draws and drags it.
            const stretch = pick(viewStretches(body))
            if (stretch) {
              const by = delta()
              body = moveEdge(body, stretch, by, { sizes: drawnSizes(body, stretch.axis), minPx, gap: GAP }, genId)
              if (body !== before && layoutStructureEqual(body, before)) expectOnlyLineMoved(before, body, stretch.axis, stretch.line, by)
            }
            break
          }
          case 8: body = closeTab(body, pick(tabIds) ?? ''); break
          // Collapse row / Expand row, as a cell's menu does them: every row track the cell covers.
          case 9: body = collapseRow(body, pick(filledIds) ?? ''); break
          case 10: body = expandRow(body, pick(filledIds.filter((id) => isCellCollapsed(body, id))) ?? ''); break
          case 11: {
            // A crossing handle: both whole lines, the upright one first, each snapping home.
            const crossing = pick(lineCrossings(body).filter((x) => [x.row - 1, x.row].every((t) => trackSizing(body, 'rows', t).kind !== 'collapsed')))
            if (crossing) {
              const cols = { sizes: drawnSizes(body, 'columns'), minPx, snapHome: true, gap: GAP }
              const rows = { sizes: drawnSizes(body, 'rows'), minPx, snapHome: true, gap: GAP }
              const dx = delta()
              const dy = delta()
              const afterColumns = moveEdge(body, wholeLine(body, 'columns', crossing.col), dx, cols, genId)
              if (afterColumns !== body && layoutStructureEqual(afterColumns, body)) expectOnlyLineMoved(body, afterColumns, 'columns', crossing.col, dx)
              const out = moveEdge(afterColumns, wholeLine(afterColumns, 'rows', crossing.row), dy, rows, genId)
              if (out !== afterColumns && layoutStructureEqual(out, afterColumns)) expectOnlyLineMoved(afterColumns, out, 'rows', crossing.row, dy)
              body = out
            }
            break
          }
          case 12: {
            // Change widget: a Notes tab a Number, or back — rows start and stop fitting.
            const id = pick(tabIds)
            const tab = id != null ? getTab(body, id) : undefined
            if (tab) body = replaceTab(body, tab.id, createTab(tab.kind === 'numbers' ? 'notes' : 'numbers', tab.id, { numberItemId: `${tab.id}-n` }))

            break
          }
          // The layout edit mode's rulers (E2): a "+" on any line, Remove row / column, a sliver's Merge into, Even all.
          case 13: {
            const axis: GridAxis = rand() < 0.5 ? 'columns' : 'rows'
            const out = insertTrackAt(body, axis, Math.floor(rand() * (body.grid[axis].length + 1)), genId)
            body = out.layout
            made = out.cellId
            break
          }
          case 14: {
            const axis: GridAxis = rand() < 0.5 ? 'columns' : 'rows'
            const count = body.grid[axis].length
            body = removeTrack(body, axis, Math.floor(rand() * count), genId)
            if (count < 2) expect(body).toBe(before)
            break
          }
          case 15: {
            const axis: GridAxis = rand() < 0.5 ? 'columns' : 'rows'
            const i = Math.floor(rand() * body.grid[axis].length)
            body = mergeTrackInto(body, axis, i, rand() < 0.5 ? i - 1 : i + 1, genId)
            break
          }
          case 16: body = evenTracks(body, rand() < 0.5 ? 'columns' : 'rows'); break
          // The layout edit mode's cards (E3): a card stretched / shrunk / moved onto an area, two cards swapped.
          case 17: {
            const id = pick(cellIds) ?? ''
            const cols = body.grid.columns.length
            const rows = body.grid.rows.length
            const col = Math.floor(rand() * cols)
            const row = Math.floor(rand() * rows)
            const area = { col, row, colSpan: 1 + Math.floor(rand() * (cols - col)), rowSpan: 1 + Math.floor(rand() * (rows - row)) }
            const fits = cellAreaFits(body, id, area)
            body = setCellArea(body, id, area, genId)
            if (!fits) expect(body).toBe(before)
            break
          }
          case 18: body = swapCells(body, pick(cellIds) ?? '', pick(cellIds) ?? ''); break
        }
        expectValid(body)
        expectSoundViewState(body)
        // A new cell (a split's, an insert's) never comes out collapsed.
        if (made != null) expect(isCellCollapsed(body, made)).toBe(false)
        // A close leaves an empty cell only where no side can take its space (a pinwheel's centre).
        if (op === 3 || op === 8) {
          for (const c of body.cells) {
            if (c.tabs.length > 0 || before.cells.some((p) => p.id === c.id && p.tabs.length === 0)) continue
            // Emptied by this close: closing it again finds no taker either.
            expect(closeCell(body, c.id)).toBe(body)
          }
        }
        // Every tab survives every op but a close; a merge, Remove row / column or a sliver's merge may gather
        // Numbers widgets into one, every Number kept.
        if (op === 2 || op === 14 || op === 15) {
          const numbers = (b: LayoutBody) => b.cells.flatMap((c) => c.tabs.flatMap((t) => (t.kind === 'numbers' ? t.config.items.map((i) => i.id) : [])))
          const others = (b: LayoutBody) => b.cells.flatMap((c) => c.tabs.filter((t) => t.kind !== 'numbers').map((t) => t.id))
          expect(numbers(body).sort()).toEqual(numbers(before).sort())
          expect(others(body).sort()).toEqual(others(before).sort())
        } else if (op !== 8 && op !== 3) {
          expect(body.cells.flatMap((c) => c.tabs.map((t) => t.id)).sort()).toEqual(
            [...before.cells.flatMap((c) => c.tabs.map((t) => t.id)), ...(added != null ? [added] : [])].sort(),
          )
        }
      }
    })
  }
})
