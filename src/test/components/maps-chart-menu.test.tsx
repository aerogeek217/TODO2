import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { MapChartBandsPopover } from '../../components/maps/MapChartBandsPopover'
import { CHART_PICKS, chartBarItems, chartMenuEntries, chartPickEntries } from '../../components/maps/map-chart-menu'
import type { MenuEntry } from '../../components/shared/MenuPopover'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useUndoStore } from '../../stores/undo-store'
import { kidsByParent } from '../../utils/maps/map-tables'
import { db } from '../../data/database'
import type { MapChart, MapChartBands, MapNode } from '../../models/maps/map-doc'
import { resetDb } from '../helpers'

/**
 * A chart's picks as its menu, its bar and its empty state offer them: what
 * each lists and checks, what a pick writes, and Bands › Other…'s two counts.
 */

const T0 = new Date('2026-12-01T09:00:00.000Z')
const RULES = { kind: 'rules' as const, rules: [{ test: 'atLeast' as const, value: '6', color: '#e07a9a' }] }

const NODES: MapNode[] = [
  { id: 'p', parentId: null, order: 0, role: 'part', text: 'Beds', at: { x: 0, y: 0 }, form: 'grid', columns: [
    { id: 'c1', name: 'Kind', options: ['Root', 'Leaf'], colors: { kind: 'rules', rules: [{ test: 'is', value: 'Root', color: '#4fb286' }] } },
    { id: 'c2', name: 'Rows' },
    { id: 'c3', name: 'Yield' },
    { id: 'c4', name: 'Load', formula: '=Rows * Yield', colors: RULES },
    { id: 'c5', name: 'Remark' },
  ] },
  { id: 'a', parentId: 'p', order: 0, role: 'item', text: 'Carrot', cells: { c1: 'Root', c2: '2', c3: '3', c5: 'early' } },
  { id: 'q', parentId: null, order: 1, role: 'part', text: '', at: { x: 500, y: 0 }, form: 'grid', columns: [{ id: 'd1', name: 'Width' }] },
  { id: 'l', parentId: null, order: 2, role: 'part', text: 'A list', at: { x: 900, y: 0 } },
]

async function seed(chart?: MapChart, reads: string | null = 'p') {
  await db.maps.add({
    id: 1,
    name: 'Garden',
    sortOrder: 0,
    view: 'canvas',
    nodes: [...NODES, { id: 'k', parentId: null, order: 3, role: 'chart', text: 'Chart', at: { x: 0, y: 400 }, ...(reads ? { reads } : {}), ...(chart ? { chart } : {}) }],
    links: [],
    createdAt: T0,
    modifiedAt: T0,
  })
  await useMapsStore.getState().load()
}

const mapNow = () => {
  const map = useMapsStore.getState().maps[0]
  if (!map) throw new Error('no map')
  return map
}
const chartNow = () => mapNow().nodes.find((n) => n.id === 'k') as MapNode
const steps = () => useUndoStore.getState().undoStack.map((e) => e.description)

type Item = Extract<MenuEntry, { kind: 'item' }>
const items = (entries: readonly MenuEntry[]) => entries.filter((e): e is Item => e.kind === 'item')
const rows = (pick: (typeof CHART_PICKS)[number]['pick'], other = () => {}, newTable = () => {}) => items(chartPickEntries(mapNow(), kidsByParent(mapNow()), chartNow(), pick, other, newTable))
const labels = (list: readonly Item[]) => list.map((e) => `${e.checked ? '✓ ' : ''}${e.label}${e.disabled ? ' (off)' : ''}`)
const select = (list: readonly Item[], label: string) => list.find((e) => e.label === label)?.onSelect?.()

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
})

describe('a chart’s menu', () => {
  it('has its picks and Axes… in order, each naming its choice', async () => {
    await seed({ x: 'c2', y: 'c3', colorBy: 'c1', bands: { x: 5, y: 5 }, shadeBy: 'c4' })
    const menu = items(chartMenuEntries(mapNow(), kidsByParent(mapNow()), chartNow(), () => {}, () => {}, () => {}, () => {}))
    expect(menu.map((e) => [e.label, e.note])).toEqual([['Table', 'Beds'], ['Across', 'Rows'], ['Up', 'Yield'], ['Axes…', 'Auto'], ['Color by', 'Kind'], ['Bands', '5 by 5'], ['Shade by', 'Load']])
    expect(menu.every((e) => !e.disabled && (e.label === 'Axes…' ? e.onSelect !== undefined : e.children !== undefined))).toBe(true)
  })

  it('with nothing picked: None, Box, and the columns waiting for a table', async () => {
    await seed(undefined, null)
    const menu = items(chartMenuEntries(mapNow(), kidsByParent(mapNow()), chartNow(), () => {}, () => {}, () => {}, () => {}))
    expect(menu.map((e) => [e.label, e.note, e.disabled === true])).toEqual([
      ['Table', 'None', false], ['Across', 'None', true], ['Up', 'None', true], ['Axes…', 'Auto', true], ['Color by', 'Box', true], ['Bands', 'None', false], ['Shade by', 'None', true],
    ])
  })

  it('Shade by waits for bands', async () => {
    await seed({ x: 'c2', y: 'c3' })
    const shade = items(chartMenuEntries(mapNow(), kidsByParent(mapNow()), chartNow(), () => {}, () => {}, () => {}, () => {})).find((e) => e.label === 'Shade by')
    expect([shade?.disabled, shade?.children]).toEqual([true, undefined])
  })

  it('at 2 by 2 has Corner names ›: a row per corner saying its name, which names that corner', async () => {
    await seed({ x: 'c2', y: 'c3', bands: { x: 2, y: 2 }, corners: ['', 'Deep beds', '', ''] })
    const named: number[] = []
    const entry = items(chartMenuEntries(mapNow(), kidsByParent(mapNow()), chartNow(), () => {}, () => {}, (i) => named.push(i), () => {})).at(-1)
    expect([entry?.label, entry?.disabled === true]).toEqual(['Corner names', false])
    const corners = items(entry?.children ?? [])
    expect(corners.map((e) => [e.label, e.note])).toEqual([['Top left', undefined], ['Top right', 'Deep beds'], ['Bottom left', undefined], ['Bottom right', undefined]])
    select(corners, 'Bottom left')
    expect(named).toEqual([2])
  })

  it('Corner names › names the corners as they are drawn: with an axis reversed a name is listed where it now sits', async () => {
    await seed({ x: 'c2', y: 'c3', bands: { x: 2, y: 2 }, corners: ['', 'Deep beds', '', ''], xAxis: { reverse: true } })
    const entry = items(chartMenuEntries(mapNow(), kidsByParent(mapNow()), chartNow(), () => {}, () => {}, () => {}, () => {})).at(-1)
    expect(items(entry?.children ?? []).map((e) => [e.label, e.note])).toEqual([['Top left', 'Deep beds'], ['Top right', undefined], ['Bottom left', undefined], ['Bottom right', undefined]])
  })

  it('Corner names is off while no plot is drawn, and not there at other bands', async () => {
    await seed({ bands: { x: 2, y: 2 } })
    const waiting = items(chartMenuEntries(mapNow(), kidsByParent(mapNow()), chartNow(), () => {}, () => {}, () => {}, () => {})).at(-1)
    expect([waiting?.label, waiting?.disabled, waiting?.children]).toEqual(['Corner names', true, undefined])
    useMapsStore.getState().setChartColumn('k', 'x', 'c2')
    useMapsStore.getState().setChartColumn('k', 'y', 'c3')
    useMapsStore.getState().setNodeFolded('k', true)
    const folded = items(chartMenuEntries(mapNow(), kidsByParent(mapNow()), chartNow(), () => {}, () => {}, () => {}, () => {})).at(-1)
    expect([folded?.label, folded?.disabled]).toEqual(['Corner names', true])
    useMapsStore.getState().setChartBands('k', { x: 3, y: 3 })
    expect(items(chartMenuEntries(mapNow(), kidsByParent(mapNow()), chartNow(), () => {}, () => {}, () => {}, () => {})).map((e) => e.label)).not.toContain('Corner names')
  })
})

describe('Table ›', () => {
  it('lists the map’s boxes shown as tables, the one read checked; a pick is one step', async () => {
    await seed({ x: 'c2', y: 'c3' })
    expect(labels(rows('table'))).toEqual(['✓ Beds', 'Box', 'New table'])
    select(rows('table'), 'Box')
    // The other table's columns were not this one's: they go, and it has no numbers to draw yet.
    expect(chartNow()).toEqual({ id: 'k', parentId: null, order: 3, role: 'chart', text: 'Chart', at: { x: 0, y: 400 }, reads: 'q' })
    expect(steps()).toEqual(['Changed the table of “Chart”'])
  })

  it('says so when the map has none', async () => {
    await db.maps.add({ id: 1, name: 'Bare', sortOrder: 0, view: 'canvas', nodes: [{ id: 'k', parentId: null, order: 0, role: 'chart', text: 'Chart', at: { x: 0, y: 0 } }], links: [], createdAt: T0, modifiedAt: T0 })
    await useMapsStore.getState().load()
    expect(labels(rows('table'))).toEqual(['No tables yet (off)', 'New table'])
    let asked = 0
    select(rows('table', () => {}, () => { asked += 1 }), 'New table')
    expect(asked).toBe(1)
  })
})

describe('Across › and Up ›', () => {
  it('list the columns of numbers or options, the one picked checked; a pick is one step', async () => {
    await seed({ x: 'c2', y: 'c3' })
    expect(labels(rows('x'))).toEqual(['Kind', '✓ Rows', 'Yield', 'Load'])
    expect(labels(rows('y'))).toEqual(['Kind', 'Rows', '✓ Yield', 'Load'])
    select(rows('x'), 'Kind')
    select(rows('y'), 'Load')
    expect(chartNow().chart).toEqual({ x: 'c1', y: 'c4' })
    expect(steps()).toEqual(['Changed what “Chart” draws across', 'Changed what “Chart” draws up'])
  })

  it('wait for a table, and say so when the table has no such column', async () => {
    await seed(undefined, null)
    expect(labels(rows('x'))).toEqual(['Pick a table first (off)'])
    useMapsStore.getState().setChartTable('k', 'q')
    expect(labels(rows('y'))).toEqual(['No columns of numbers or options (off)'])
  })
})

describe('Color by ›', () => {
  it('is Box or a column that has colors', async () => {
    await seed({ x: 'c2', y: 'c3' })
    expect(labels(rows('colorBy'))).toEqual(['✓ Box', 'Kind', 'Load'])
    select(rows('colorBy'), 'Kind')
    expect(labels(rows('colorBy'))).toEqual(['Box', '✓ Kind', 'Load'])
    select(rows('colorBy'), 'Box')
    expect(chartNow().chart).toEqual({ x: 'c2', y: 'c3' })
    expect(steps()).toEqual(['Changed what colors “Chart”', 'Changed what colors “Chart”'])
  })
})

describe('Bands ›', () => {
  it('is None, 2 by 2 to 5 by 5 and Other…, which names any other count', async () => {
    await seed({ x: 'c2', y: 'c3' })
    expect(labels(rows('bands'))).toEqual(['✓ None', '2 by 2', '3 by 3', '4 by 4', '5 by 5', 'Other…'])
    select(rows('bands'), '3 by 3')
    expect(labels(rows('bands'))).toEqual(['None', '2 by 2', '✓ 3 by 3', '4 by 4', '5 by 5', 'Other…'])
    useMapsStore.getState().setChartBands('k', { x: 3, y: 7 })
    const other = rows('bands').at(-1)
    expect([other?.checked, other?.note]).toEqual([true, '3 by 7'])
    useMapsStore.getState().setChartBands('k', { x: 8, y: 8 })
    expect(rows('bands').at(-1)?.note).toBe('8 by 8')
    select(rows('bands'), 'None')
    expect(chartNow().chart?.bands).toBeUndefined()
  })

  it('Other… opens the counts', async () => {
    await seed({ x: 'c2', y: 'c3' })
    const open = vi.fn()
    select(rows('bands', open), 'Other…')
    expect(open).toHaveBeenCalledTimes(1)
    expect(steps()).toEqual([])
  })
})

describe('Shade by ›', () => {
  it('is None or a column with colors and a formula of the two axes', async () => {
    await seed({ x: 'c2', y: 'c3', bands: { x: 3, y: 3 } })
    expect(labels(rows('shadeBy'))).toEqual(['✓ None', 'Load'])
    select(rows('shadeBy'), 'Load')
    expect(labels(rows('shadeBy'))).toEqual(['None', '✓ Load'])
    // Another column across: Load's formula no longer reads off the axes.
    useMapsStore.getState().setChartColumn('k', 'x', 'c1')
    expect(labels(rows('shadeBy'))).toEqual(['✓ None'])
    expect(chartNow().chart?.shadeBy).toBeUndefined()
  })
})

describe('the selected chart’s bar', () => {
  it('has a button per pick plus Axes…, the open one pressed', () => {
    const open = vi.fn()
    const openAxes = vi.fn()
    const bar = chartBarItems('bands', open, openAxes)
    expect(bar.map((b) => [b.id, b.label, b.popup, b.expanded])).toEqual([
      ['chart-table', 'Table', 'menu', false], ['chart-x', 'Across', 'menu', false], ['chart-y', 'Up', 'menu', false],
      ['chart-axes', 'Axes…', 'dialog', false], ['chart-colorBy', 'Color by', 'menu', false], ['chart-bands', 'Bands', 'menu', true], ['chart-shadeBy', 'Shade by', 'menu', false],
    ])
    const button = document.createElement('button')
    bar[2]?.onPress(button, false)
    expect(open).toHaveBeenCalledWith('y', button)
    bar[3]?.onPress(button, false)
    expect(openAxes).toHaveBeenCalledTimes(1)
  })
})

describe('Bands › Other…', () => {
  function open(bands?: MapChartBands) {
    const anchor = document.createElement('div')
    document.body.appendChild(anchor)
    const onClose = vi.fn()
    render(<MapChartBandsPopover mapId={1} chartId="k" bands={bands} findAnchor={() => anchor} onClose={onClose} />)
    return { across: screen.getByRole<HTMLInputElement>('textbox', { name: 'Across' }), up: screen.getByRole<HTMLInputElement>('textbox', { name: 'Up' }), onClose }
  }

  it('opens as a named dialog holding the chart’s counts, Across selected', async () => {
    await seed({ x: 'c2', y: 'c3', bands: { x: 3, y: 7 } })
    const { across, up } = open({ x: 3, y: 7 })
    expect(screen.getByRole('dialog', { name: 'Bands' })).toBeTruthy()
    expect([across.value, up.value]).toEqual(['3', '7'])
    expect(document.activeElement).toBe(across)
  })

  it('starts from 2 by 2 on a chart with no bands; Enter keeps the counts as one step', async () => {
    await seed({ x: 'c2', y: 'c3' })
    const { across, up, onClose } = open()
    expect([across.value, up.value]).toEqual(['2', '2'])
    fireEvent.change(across, { target: { value: '6' } })
    fireEvent.change(up, { target: { value: '12' } })
    fireEvent.keyDown(up, { key: 'Enter' })
    expect(chartNow().chart?.bands).toEqual({ x: 6, y: 12 })
    expect(steps()).toEqual(['Set the bands of “Chart”'])
    expect(onClose).toHaveBeenCalledWith(true)
  })

  it('a count that is no whole number from 2 to 12 marks its field and keeps the popover open', async () => {
    await seed({ x: 'c2', y: 'c3' })
    const { across, up, onClose } = open()
    for (const bad of ['1', '13', '2.5', 'six', '']) {
      fireEvent.change(across, { target: { value: bad } })
      fireEvent.keyDown(across, { key: 'Enter' })
      expect(across.getAttribute('aria-invalid'), bad).toBe('true')
    }
    expect(up.getAttribute('aria-invalid')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    expect(steps()).toEqual([])
    fireEvent.change(across, { target: { value: '4' } })
    expect(across.getAttribute('aria-invalid')).toBeNull()
  })

  it('Esc drops what was typed; a press elsewhere keeps counts that read', async () => {
    await seed({ x: 'c2', y: 'c3' })
    const first = open()
    fireEvent.change(first.across, { target: { value: '9' } })
    fireEvent.keyDown(first.across, { key: 'Escape' })
    expect(first.onClose).toHaveBeenCalledWith(true)
    expect(chartNow().chart?.bands).toBeUndefined()
    cleanup()
    const second = open()
    fireEvent.change(second.up, { target: { value: '4' } })
    fireEvent.pointerDown(document.body)
    expect(chartNow().chart?.bands).toEqual({ x: 2, y: 4 })
    expect(second.onClose).toHaveBeenCalledWith(false)
  })
})
